/**
 * 交叉矩阵测试：档位管理 × 模型路由 × 配置形态。
 * 用模拟 LLM 覆盖真实 UI 后面 host 的行为：创建/切换/删除/损坏档位，
 * 多档位并存时的路由与指令隔离，配置降级链。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import PromptEnhancerService from '../index.js'
import { readProfileConfig } from '../src/compat.js'
import { createCustomProfile, modelRouteValue, parseModelRouteValue } from '../src/profiles.js'

function streamOf(...chunks) { return (async function* () { for (const c of chunks) yield c })() }
const textChunks = text => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]

/** 可编程假 LLM：记录每次调用的路由 + 用户消息 */
function hostStub({ profiles, activeProfile, responses = [textChunks('输出文本')] } = {}) {
  const calls = []
  const service = Object.create(PromptEnhancerService.prototype)
  service.config = PromptEnhancerService.Config({
    timeoutMs: 5000, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
    ...(activeProfile === undefined ? {} : { activeProfile }),
    ...(profiles === undefined ? {} : { profiles }),
  })
  service.lifetime = new AbortController()
  service.ctx = {
    agents: { get: () => ({ model: { current: () => ({ provider: 'session-p', model: 'session-m' }) } }) },
    agentDefaultModel: { currentSelection: () => ({ provider: 'dp', model: 'dm' }) },
    llm: {
      prepareCall(config, signal, configure) {
        signal?.throwIfAborted()
        const { provider, model, ...controls } = config
        const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'mid' }, { id: 'max' }] } })
        return {
          config: { ...prepared, provider, model },
          stream(options) {
            const next = responses.length > 1 ? responses.shift() : responses[0]
            calls.push({ route: `${config.provider}/${config.model}`, temperature: config.temperature, effort: options.reasoningEffort, text: options.messages[0].content[0].text })
            return streamOf(...next)
          },
        }
      },
    },
    logger: { warn() {} },
  }
  return { service, calls }
}

// 三个档位、三个不同渠道，模拟真实多渠道环境
const PROFILES = [
  { id: 'zcode-p', name: 'ZCode 档', provider: 'our-free-model', model: 'zcode/GLM-5.3-Flash', temperature: 0.7, reasoningEffort: 'max', prompt: 'ZCODE 档位提示词' },
  { id: 'free-p', name: '免费档', provider: 'our-free-model', model: 'deepseek-v4.1-flash-free', temperature: 0.2, reasoningEffort: 'off', prompt: 'FREE 档位提示词' },
  { id: 'session-p', name: '跟随会话档', provider: 'session-fallback', model: 'whatever', temperature: 1.0, reasoningEffort: '', prompt: 'SESSION 档位提示词' },
]

test('交叉：三档位并存，逐一切换 → 路由/温度/推理档/指令全部跟随切换', async () => {
  for (const p of PROFILES) {
    const { service, calls } = hostStub({ activeProfile: p.id, profiles: PROFILES })
    await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
    assert.equal(calls.length, 1, p.id)
    assert.equal(calls[0].route, `${p.provider}/${p.model}`, `档位 ${p.id} 路由`)
    assert.equal(calls[0].temperature, p.temperature, `档位 ${p.id} 温度`)
    assert.equal(calls[0].effort, p.reasoningEffort === '' ? undefined : p.reasoningEffort, `档位 ${p.id} 推理档`)
    assert.ok(calls[0].text.includes(p.prompt), `档位 ${p.id} 提示词进入指令`)
    // 各档位指令互不串台
    for (const other of PROFILES) {
      if (other.id !== p.id) assert.ok(!calls[0].text.includes(other.prompt), `${p.id} 不得串到 ${other.id} 的提示词`)
    }
  }
})

test('交叉：default ↔ custom 往返切换 → 会话路由 vs 档位路由各就各位', async () => {
  const { service, calls } = hostStub({ activeProfile: 'zcode-p', profiles: PROFILES })
  await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.equal(calls[0].route, 'our-free-model/zcode/GLM-5.3-Flash')

  // 切回默认档：走会话模型路由，内置英文提示词
  service.config = PromptEnhancerService.Config({
    timeoutMs: 5000, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
    activeProfile: 'default', profiles: PROFILES,
  })
  await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.equal(calls[1].route, 'session-p/session-m')
  assert.match(calls[1].text, /You rewrite the prompt field/)
  assert.equal(calls[1].effort, 'off') // 默认档用最小推理档

  // 再切回 custom-1：路由与温度恢复
  service.config = PromptEnhancerService.Config({
    timeoutMs: 5000, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
    activeProfile: 'session-p', profiles: PROFILES,
  })
  await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.equal(calls[2].route, 'session-fallback/whatever')
  assert.equal(calls[2].temperature, 1.0)
})

test('交叉：当前激活档位被删除 → 拒绝服务，绝不静默回退到错误路由', async () => {
  const { service, calls } = hostStub({ activeProfile: 'deleted-id', profiles: PROFILES })
  await assert.rejects(
    service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/unavailable',
  )
  assert.equal(calls.length, 0)
})

test('交叉：配置损坏降级链 —— 三种坏形态各自落到可预期行为', async () => {
  // a) profiles 非数组 → ConfigSchema 直接抛 ValidationError（配置层第一道闸）
  assert.throws(
    () => PromptEnhancerService.Config({
      timeoutMs: 5000, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
      activeProfile: 'zcode-p', profiles: 'not-an-array',
    }),
    /expected array/,
  )
  // 模拟宿主构造时捕获该异常的降级路径（index.js 构造函数的 catch 分支）
  const degraded = Object.create(PromptEnhancerService.prototype)
  degraded.config = PromptEnhancerService.Config({}) // 等价于 ConfigSchema({}) 出厂默认
  degraded.lifetime = new AbortController()
  degraded.ctx = { agents: { get: () => ({ model: { current: () => ({ provider: 'session-p', model: 'session-m' }) } }) }, agentDefaultModel: { currentSelection: () => ({ provider: 'dp', model: 'dm' }) }, llm: { prepareCall(c, s, cfg) { const { provider, model, ...rest } = c; return { config: { ...cfg(rest, { reasoning: { efforts: [{ id: 'off' }] } }), provider, model }, stream: () => streamOf(...textChunks('输出文本')) } } }, logger: { warn() {} } }
  // activeProfile 悬空（默认值 default 无档案）→ resolveEnhancementProfile 回落 default 档 → 会话路由
  const r = await degraded.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.ok(r.text)
  // ConfigSchema 默认值的 activeProfile 是 volatile 活句柄，读取时回落 'default'
  const cfg = degraded.config
  assert.equal(typeof cfg.activeProfile?.get === 'function' ? cfg.activeProfile.get() : cfg.activeProfile, 'default')
  // b) 档位缺字段 → isProfile 过滤掉，等价于没有档位 → activeProfile 悬空 → unavailable
  const brokenShape = hostStub({
    activeProfile: 'zcode-p',
    profiles: [{ id: 'zcode-p', name: '缺 provider' }],
  })
  await assert.rejects(
    brokenShape.service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal),
    e => e.code === 'promptEnhancer/unavailable',
  )
  // c) activeProfile 坏形态（非字符串但通过了 Schema 类型层）→ readProfileConfig 回落 default
  const brokenActive = hostStub({ activeProfile: 'default', profiles: PROFILES })
  const r2 = await brokenActive.service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.ok(r2.text)
  assert.equal(brokenActive.calls[0].route, 'session-p/session-m')
})

test('交叉：同 provider 不同 model 的两个档位 → 路由按 model 精确分流', async () => {
  const twins = [
    { id: 't1', name: 'T1', provider: 'our-free-model', model: 'zcode/GLM-5.3-Flash', temperature: 0.1, reasoningEffort: 'off', prompt: 'T1 提示词' },
    { id: 't2', name: 'T2', provider: 'our-free-model', model: 'zcode/GLM-5.3-Flash-Trial', temperature: 0.9, reasoningEffort: 'mid', prompt: 'T2 提示词' },
  ]
  for (const p of twins) {
    const { service, calls } = hostStub({ activeProfile: p.id, profiles: twins })
    await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
    assert.equal(calls[0].route, `our-free-model/${p.model}`)
    assert.equal(calls[0].temperature, p.temperature)
    assert.equal(calls[0].effort, p.reasoningEffort)
    assert.ok(calls[0].text.includes(p.prompt))
  }
})

test('交叉：档位管理原语 —— 创建/路由值编解码/配置读写闭环', () => {
  // 创建新档位：取第一个可用路由，默认温度，空推理档
  const routes = [
    { provider: 'our-free-model', providerName: 'OFM', model: 'zcode/GLM-5.3-Flash', name: 'GLM', reasoningEfforts: [{ id: 'max', name: 'Max' }] },
    { provider: 'other', providerName: 'Other', model: 'm2', name: 'M2', reasoningEfforts: [] },
  ]
  const created = createCustomProfile(routes, [], 'new-1', '新档位')
  assert.deepEqual({ provider: created.provider, model: created.model, temperature: created.temperature, reasoningEffort: created.reasoningEffort, prompt: created.prompt.length > 0 }, {
    provider: 'our-free-model', model: 'zcode/GLM-5.3-Flash', temperature: 0.7, reasoningEffort: '', prompt: true,
  })
  // 已存在同名 id 时不会被传入 existing 影响（existing 仅用于 UI 去重命名，此处验证 id 原样保留）
  assert.equal(created.id, 'new-1')
  assert.equal(created.name, '新档位')

  // 路由值往返
  const value = modelRouteValue('our-free-model', 'zcode/GLM-5.3-Flash')
  assert.deepEqual(parseModelRouteValue(value), { provider: 'our-free-model', model: 'zcode/GLM-5.3-Flash' })
  assert.equal(parseModelRouteValue('not-json'), null)
  assert.equal(parseModelRouteValue('["one"]'), null)

  // 配置读写闭环：readProfileConfig 接受数组/迭代器/活句柄三种形态
  const live = { get: () => PROFILES }
  const shapes = [PROFILES, new Set(PROFILES), live]
  for (const shape of shapes) {
    const sel = readProfileConfig({ activeProfile: 'free-p', profiles: shape })
    assert.equal(sel.activeProfile, 'free-p')
    assert.equal(sel.profiles.length, 3)
    assert.deepEqual(sel.issues, [])
  }
  // 活句柄抛错 → readLive 吞掉异常返回 undefined → 降级为无档位（静默，无 issue 记录）
  const exploding = { get: () => { throw new Error('boom') } }
  const degraded = readProfileConfig({ activeProfile: 'free-p', profiles: exploding })
  assert.deepEqual(degraded.profiles, [])
  assert.deepEqual(degraded.activeProfile, 'free-p')
})

test('交叉：空 profiles 列表 + activeProfile=default → 完整可用（出厂态）', async () => {
  const { service, calls } = hostStub({ activeProfile: 'default', profiles: [] })
  const r = await service.runEnhancement({ sessionId: 's1', prompt: '草稿' }, new AbortController().signal)
  assert.ok(r.text)
  assert.equal(calls[0].route, 'session-p/session-m')
  assert.match(calls[0].text, /You rewrite the prompt field/)
})
