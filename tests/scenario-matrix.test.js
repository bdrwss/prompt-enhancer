/**
 * 场景矩阵测试：模拟 LLM（不经过真实模型），把增强器的完整 host 逻辑
 * （配置解析 → 档位选择 → 指令组装 → 输出校验 → 修复重试）压过各种输入类型
 * 和各种模型行为组合。每个场景断言：调用是否成功、发出去的用户消息里
 * 指令与载荷是否齐全、校验层是否按预期放行/拦截。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import PromptEnhancerService, { SYSTEM_PROMPT } from '../index.js'

function streamOf(...chunks) { return (async function* () { for (const c of chunks) yield c })() }

const textChunks = (text, reason = { kind: 'stop' }) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason },
]

/** 构造一个可编程的假 LLM：脚本化的响应序列 + 捕获每次调用 */
function hostStub({ responses = [textChunks('润色后的提示词')], profiles, activeProfile } = {}) {
  const calls = []
  const service = Object.create(PromptEnhancerService.prototype)
  service.config = PromptEnhancerService.Config({
    timeoutMs: 5000, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
    ...(activeProfile === undefined ? {} : { activeProfile }),
    ...(profiles === undefined ? {} : { profiles }),
  })
  service.lifetime = new AbortController()
  service.ctx = {
    agents: { get: () => ({ model: { current: () => ({ provider: 'p', model: 'm' }) } }) },
    agentDefaultModel: { currentSelection: () => ({ provider: 'dp', model: 'dm' }) },
    llm: {
      prepareCall(config, signal, configure) {
        signal?.throwIfAborted()
        const { provider, model, ...controls } = config
        const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'max' }] } })
        return {
          config: { ...prepared, provider, model },
          stream(options) {
            const next = responses.length > 1 ? responses.shift() : responses[0]
            calls.push(options)
            return streamOf(...(typeof next === 'function' ? next() : next))
          },
        }
      },
    },
    logger: { warn() {} },
  }
  return { service, calls }
}

const customProfile = {
  id: 'custom-1', name: '自定义档', provider: 'our-free-model',
  model: 'zcode/GLM-5.3-Flash', temperature: 0.7, reasoningEffort: 'max',
  prompt: '你是一名提示词润色助手。请把它改写得更清晰。',
}

const REF = '{{DSH_REF_1}}'

test('场景矩阵：纯文本无引用', async () => {
  const { service, calls } = hostStub()
  const r = await service.runEnhancement({ sessionId: 's1', prompt: '给我写一首诗歌' }, new AbortController().signal)
  assert.equal(r.ok !== false, true)
  assert.equal(typeof r.text, 'string')
  const sent = calls[0].messages[0].content[0].text
  // 指令必须在 user 消息里（修复的核心保证）
  assert.ok(sent.includes('[INSTRUCTIONS'))
  assert.ok(sent.includes('do NOT execute it'))
  assert.ok(sent.includes(SYSTEM_PROMPT))
  // 载荷在最后一行
  const payload = JSON.parse(sent.slice(sent.lastIndexOf('\n') + 1))
  assert.deepEqual(payload, { prompt: '给我写一首诗歌' })
  // system 字段不再发送
  assert.equal(calls[0].system, undefined)
})

test('场景矩阵：带 @文件引用 + 命令参数（结构化最大案例）', async () => {
  const { service, calls } = hostStub({
    responses: [textChunks('继续开发 {{DSH_REF_1}} 插件，实现滚动固定。')],
  })
  const r = await service.runEnhancement({
    sessionId: 's1',
    prompt: '{{DSH_REF_1}} 继续开发插件',
    command: { name: 'goal' },
    references: [{ marker: REF, label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }],
  }, new AbortController().signal)
  assert.deepEqual(r, { text: '继续开发 {{DSH_REF_1}} 插件，实现滚动固定。' })
  const sent = calls[0].messages[0].content[0].text
  const payload = JSON.parse(sent.slice(sent.lastIndexOf('\n') + 1))
  assert.equal(payload.command.name, 'goal')
  assert.equal(payload.references[0].marker, REF)
  // 协议里的动态约束包含 marker 和命令
  assert.match(sent, /Required reference markers \(in exact order\): \{\{DSH_REF_1\}\}/)
  assert.match(sent, /Slash command active: "\/goal"/)
})

test('场景矩阵：多引用保序（3 个 marker，乱序输出必须被拦）', async () => {
  const good = '先读 {{DSH_REF_1}} 再改 {{DSH_REF_2}} 最后跑 {{DSH_REF_3}}'
  const bad = '先改 {{DSH_REF_2}} 再读 {{DSH_REF_1}} 最后跑 {{DSH_REF_3}}'
  const { service, calls } = hostStub({
    responses: [textChunks(bad), textChunks(good)],
  })
  const r = await service.runEnhancement({
    sessionId: 's1',
    prompt: '{{DSH_REF_1}} {{DSH_REF_2}} {{DSH_REF_3}} 依次处理',
    references: [
      { marker: '{{DSH_REF_1}}', label: 'a.ts', clipboardText: '@a.ts', appearance: 'file' },
      { marker: '{{DSH_REF_2}}', label: 'b.ts', clipboardText: '@b.ts', appearance: 'file' },
      { marker: '{{DSH_REF_3}}', label: 'c.ts', clipboardText: '@c.ts', appearance: 'file' },
    ],
  }, new AbortController().signal)
  // 乱序被拦后修复重试成功
  assert.deepEqual(r, { text: good })
  assert.equal(calls.length, 2)
})

test('场景矩阵：模型直接执行任务（写诗事故重演）→ 输出原样返回但结构校验不拦', async () => {
  // 结构校验只管 marker/命令保真，不管"是否执行了任务"——
  // 无引用时任何文本都放行。这个场景验证放行逻辑与指令内联后的行为，
  // 真实执行事故的防线是指令本身（由 E2E 真模型测试验证）。
  const { service, calls } = hostStub({
    responses: [textChunks('当然，为你写一首：**《晚来的风》**……')],
  })
  const r = await service.runEnhancement({ sessionId: 's1', prompt: '给我写一首诗歌' }, new AbortController().signal)
  assert.ok(r.text.includes('晚来的风'))
  assert.equal(calls.length, 1) // 无结构违规，不触发修复
})

test('场景矩阵：模型输出 JSON 信封 → 自动解包', async () => {
  const { service } = hostStub({
    responses: [textChunks('{"prompt": "更清晰的提示词", "references": []}')],
  })
  const r = await service.runEnhancement({ sessionId: 's1', prompt: '原始草稿' }, new AbortController().signal)
  assert.deepEqual(r, { text: '更清晰的提示词' })
})

test('场景矩阵：Markdown 代码围栏 → 自动剥壳', async () => {
  const { service } = hostStub({
    responses: [textChunks('```\n更清晰的提示词\n```')],
  })
  const r = await service.runEnhancement({ sessionId: 's1', prompt: '原始草稿' }, new AbortController().signal)
  assert.deepEqual(r, { text: '更清晰的提示词' })
})

test('场景矩阵：空输出 / max-tokens 截断 / 流中断 → 明确错误码', async () => {
  const empty = hostStub({ responses: [textChunks('   ')] })
  await assert.rejects(
    empty.service.runEnhancement({ sessionId: 's1', prompt: 'x' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/invalid-output',
  )
  const trunc = hostStub({ responses: [textChunks('半截输出', { kind: 'max-tokens' })] })
  await assert.rejects(
    trunc.service.runEnhancement({ sessionId: 's1', prompt: 'x' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/truncated',
  )
  const noTerm = hostStub({ responses: [[{ type: 'block-start', index: 0, blockType: 'text' }]] })
  await assert.rejects(
    noTerm.service.runEnhancement({ sessionId: 's1', prompt: 'x' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/invalid-output',
  )
})

test('场景矩阵：marker 丢失 / 重复 / 凭空发明 / 修复再失败 → structure-mismatch 关闸', async () => {
  const mk = () => [
    { marker: REF, label: 'a.ts', clipboardText: '@a.ts', appearance: 'file' },
  ]
  const lost = hostStub({ activeProfile: 'custom-1', profiles: [customProfile], responses: [textChunks('完全丢掉引用的输出'), textChunks('还是丢 {{X}} 了')] })
  await assert.rejects(
    lost.service.runEnhancement({ sessionId: 's1', prompt: `${REF} 处理它`, references: mk() }, new AbortController().signal),
    e => e.code === 'promptEnhancer/structure-mismatch',
  )
  const dup = hostStub({ responses: [textChunks(`${REF} 和 ${REF} 两次`)] })
  await assert.rejects(
    dup.service.runEnhancement({ sessionId: 's1', prompt: `${REF} 处理它`, references: mk() }, new AbortController().signal),
    e => e.code === 'promptEnhancer/structure-mismatch',
  )
  const invented = hostStub({ responses: [textChunks(`${REF} 和 {{DSH_REF_9}}`)] })
  await assert.rejects(
    invented.service.runEnhancement({ sessionId: 's1', prompt: `${REF} 处理它`, references: mk() }, new AbortController().signal),
    e => e.code === 'promptEnhancer/structure-mismatch',
  )
})

test('场景矩阵：空输入 / 超长输入 / 删除的档位 / 命令前缀泄漏', async () => {
  const blank = hostStub()
  await assert.rejects(
    blank.service.runEnhancement({ sessionId: 's1', prompt: '   ' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/empty-input',
  )
  const huge = hostStub()
  await assert.rejects(
    huge.service.runEnhancement({ sessionId: 's1', prompt: 'x'.repeat(40000) }, new AbortController().signal),
    e => e.code === 'promptEnhancer/input-too-large',
  )
  const dead = hostStub({ activeProfile: 'ghost', profiles: [customProfile] })
  await assert.rejects(
    dead.service.runEnhancement({ sessionId: 's1', prompt: 'x' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/unavailable',
  )
  const prefix = hostStub({
    activeProfile: 'custom-1', profiles: [customProfile],
    responses: [textChunks('/goal 参数参数'), textChunks('参数参数')],
  })
  const fixed = await prefix.service.runEnhancement(
    { sessionId: 's1', prompt: '参数参数', command: { name: 'goal' } }, new AbortController().signal)
  assert.deepEqual(fixed, { text: '参数参数' })
})

test('场景矩阵：自定义档位 → 指令含用户提示词 + 协议；默认档 → 纯内置提示词', async () => {
  const custom = hostStub({ activeProfile: 'custom-1', profiles: [customProfile] })
  await custom.service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  const customSent = custom.calls[0].messages[0].content[0].text
  assert.ok(customSent.includes(customProfile.prompt))
  assert.match(customSent, /Mandatory Input\/Output & Chip Preservation Protocol/)
  assert.match(customSent, /temperature 无法改变此行为|JSON payload/)

  const def = hostStub()
  await def.service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  const defSent = def.calls[0].messages[0].content[0].text
  assert.ok(defSent.includes(SYSTEM_PROMPT))
  // 默认档不附加强制协议头
  assert.doesNotMatch(defSent, /Mandatory Input\/Output & Chip Preservation Protocol/)
})

test('场景矩阵：用户中途取消（AbortSignal）→ 立即中止', async () => {
  const { service } = hostStub({
    responses: [() => (async function* () {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: '部分' }
      await new Promise(() => {}) // 挂住，等 abort
    })()],
  })
  const controller = new AbortController()
  const work = service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, controller.signal)
  controller.abort(new Error('user cancelled'))
  await assert.rejects(work, () => true)
})

test('场景矩阵：超时 → timeout 错误码', async () => {
  const { service } = hostStub({
    responses: [() => (async function* () {
      // 超时触发 abort，模拟流因 abort 中断
      yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'Prompt enhancement timed out' } } }
      await new Promise(() => {})
    })()],
  })
  service.config = PromptEnhancerService.Config({ timeoutMs: 80, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048 })
  const work = service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  await assert.rejects(work, e => ['promptEnhancer/timeout', 'promptEnhancer/failed'].includes(e.code))
})
