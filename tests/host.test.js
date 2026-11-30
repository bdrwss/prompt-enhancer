import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import PromptEnhancerService, { collectEnhancedText, createHostManifest, markRemote, normalizeEnhancedText, SYSTEM_PROMPT } from '../index.js'
import { validateTypertManifest } from '@deepseek-ai/dsh-typert-loader'

async function* streamOf(...chunks) {
  for (const chunk of chunks) yield chunk
}

const textChunks = (text, reason = { kind: 'stop' }) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason },
]

const collect = (chunks, maxOutputBytes = 1024) => collectEnhancedText(streamOf(...chunks), { maxOutputBytes })

test('plain JavaScript Remote decoration and Host manifest are valid', () => {
  const instance = Object.create(PromptEnhancerService.prototype)
  markRemote(instance, 'enhance')
  markRemote(instance, 'listModels')
  markRemote(instance, 'preview')
  const descriptor = PromptEnhancerService.prototype['@deepseek-ai/dsh-typert-protocol/remote-methods']
  assert.equal(descriptor.version, 1)
  assert.equal(descriptor.methods.length, 3)
  assert.equal(descriptor.methods[0].method, 'enhance')
  assert.equal(descriptor.methods[0].invocation.kind, 'direct')
  assert.equal(descriptor.methods[1].method, 'listModels')
  assert.equal(descriptor.methods[2].method, 'preview')
  const manifest = validateTypertManifest('@local/prompt-enhancer', createHostManifest())
  assert.equal(manifest.face, 'host')
  assert.equal(manifest.invocations.length, 3)
})

test('Host service activates with the current Cordis root protocol', async () => {
  const root = new Context()
  try {
    root.provide('typert', { register: () => () => {} })
    root.provide('llm', {})
    root.provide('agents', {})
    root.provide('agentDefaultModel', {})
    await root.plugin(PromptEnhancerService, {})
    assert.ok(root.promptEnhancer instanceof PromptEnhancerService)
  } finally {
    await root.fiber.dispose()
  }
})

test('complete text keeps inner whitespace, Unicode, and only trims the final result', async () => {
  const result = await collectEnhancedText(streamOf(
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '  目标：' },
    { type: 'text-delta', index: 0, text: ' 修复 🚀\n' },
    { type: 'text-delta', index: 0, text: '保留  空格  ' },
    { type: 'block-end', index: 0, block: { type: 'text', text: '  目标： 修复 🚀\n保留  空格  ' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ), { maxOutputBytes: 1024 })
  assert.equal(result, '目标： 修复 🚀\n保留  空格')
})

test('reasoning is ignored and a single complete outer fence is removed', async () => {
  const result = await collect([
    { type: 'block-start', index: 0, blockType: 'reasoning' },
    { type: 'reasoning-delta', index: 0, text: 'analysis' },
    { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'analysis' } },
    { type: 'block-start', index: 1, blockType: 'text' },
    { type: 'text-delta', index: 1, text: '```text\nImproved prompt\n```' },
    { type: 'block-end', index: 1, block: { type: 'text', text: '```text\nImproved prompt\n```' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assert.equal(result, 'Improved prompt')
  assert.equal(normalizeEnhancedText('  plain  '), 'plain')
})

test('empty, unterminated, truncated, error, and aborted responses never succeed', async () => {
  for (const chunks of [
    textChunks('   '),
    textChunks('partial').slice(0, -1),
    textChunks('partial', { kind: 'max-tokens' }),
    textChunks('partial', { kind: 'tool-calls' }),
    textChunks('partial', { kind: 'error', failure: { reason: 'failed' } }),
    textChunks('partial', { kind: 'aborted', failure: { reason: 'cancelled' } }),
  ]) await assert.rejects(collect(chunks), error => error.code?.startsWith('promptEnhancer/'))
})

test('tool calls and non-text blocks are rejected', async () => {
  await assert.rejects(collect([
    { type: 'tool-call-delta', index: 0, id: 'call', name: 'tool', argumentsDelta: '{}' },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]), error => error.code === 'promptEnhancer/invalid-output')
  await assert.rejects(collect([
    { type: 'block-start', index: 0, blockType: 'image' },
    { type: 'finish', reason: { kind: 'stop' } },
  ]), error => error.code === 'promptEnhancer/invalid-output')
})

test('output byte limit rejects both streamed and block-only text', async () => {
  await assert.rejects(collect(textChunks('123456789'), 8), error => error.code === 'promptEnhancer/invalid-output')
  await assert.rejects(collect([
    { type: 'block-end', index: 0, block: { type: 'text', text: '123456789' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ], 8), error => error.code === 'promptEnhancer/invalid-output')
})

test('already-cancelled collection cannot accept a result', async () => {
  const controller = new AbortController()
  controller.abort(new Error('cancelled'))
  await assert.rejects(collectEnhancedText(streamOf(...textChunks('done')), {
    maxOutputBytes: 1024,
    signal: controller.signal,
  }), /cancelled/)
})

function hostStub({
  chunks = textChunks('Improved'),
  route = { provider: 'session-provider', model: 'session-model', reasoningEffort: 'max' },
  timeoutMs = 60000,
  activeProfile,
  profiles,
} = {}) {
  const captured = {}
  const service = Object.create(PromptEnhancerService.prototype)
  service.config = PromptEnhancerService.Config({
    timeoutMs, maxInputBytes: 32768, maxOutputBytes: 65536, maxOutputTokens: 2048,
    ...(activeProfile === undefined ? {} : { activeProfile }),
    ...(profiles === undefined ? {} : { profiles }),
  })
  service.lifetime = new AbortController()
  service.ctx = {
    agents: {
      get(sessionId) {
        captured.sessionId = sessionId
        return { model: { current: () => route } }
      },
    },
    agentDefaultModel: { currentSelection: () => ({ provider: 'default-provider', model: 'default-model' }) },
    llm: {
      prepareCall(config, signal, configure) {
        signal?.throwIfAborted()
        captured.prepare = config
        captured.prepareSignal = signal
        const { provider, model, ...controls } = config
        const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'max' }] } })
        return {
          config: { ...prepared, provider, model },
          stream(options) {
            captured.options = options
            return streamOf(...chunks)
          },
        }
      },
    },
    logger: { warn() {} },
  }
  return { service, captured }
}

test('Host defaults allow slow reasoning routes to finish', () => {
  const config = PromptEnhancerService.Config({})
  assert.equal(config.timeoutMs, 180000)
  assert.equal(config.maxOutputTokens, 8192)
})

test('Host uses the session route, least reasoning effort, JSON framing, and no agent submission', async () => {
  const { service, captured } = hostStub()
  const controller = new AbortController()
  const result = await service.runEnhancement({ sessionId: 'session-1', prompt: 'Fix login' }, controller.signal)
  assert.deepEqual(result, { text: 'Improved' })
  assert.equal(captured.sessionId, 'session-1')
  assert.equal(captured.prepare.provider, 'session-provider')
  assert.equal(captured.prepare.model, 'session-model')
  assert.equal(captured.prepare.signal, undefined)
  assert.equal(typeof captured.prepareSignal.throwIfAborted, 'function')
  assert.equal(captured.prepareSignal, captured.options.signal)
  assert.equal(captured.options.reasoningEffort, 'off')
  assert.equal(captured.options.purpose, 'prompt-enhancer')
  assert.equal(captured.options.system, undefined)
  const turnText = captured.options.messages[0].content[0].text
  assert.ok(turnText.includes(SYSTEM_PROMPT))
  assert.deepEqual(JSON.parse(turnText.slice(turnText.lastIndexOf('\n') + 1)), { prompt: 'Fix login' })
  assert.equal('temperature' in captured.prepare, false)
  assert.equal(captured.options.messages[0].id, undefined)
  assert.equal(captured.options.messages[0].source, undefined)
})

test('Host frames command arguments and readable reference markers without editor-local identities', async () => {
  const { service, captured } = hostStub({ chunks: textChunks('请分析 {{DSH_REF_1}}，说明用途。') })
  const result = await service.runEnhancement({
    sessionId: 'session-1',
    prompt: '{{DSH_REF_1}} 分析这个文件',
    command: { name: 'goal' },
    references: [{ marker: '{{DSH_REF_1}}', label: 'report', clipboardText: '@report', appearance: 'file' }],
  }, new AbortController().signal)
  assert.deepEqual(result, { text: '请分析 {{DSH_REF_1}}，说明用途。' })
  assert.deepEqual(JSON.parse(captured.options.messages[0].content[0].text.slice(captured.options.messages[0].content[0].text.lastIndexOf('\n') + 1)), {
    prompt: '{{DSH_REF_1}} 分析这个文件',
    command: { name: 'goal' },
    references: [{ marker: '{{DSH_REF_1}}', label: 'report', clipboardText: '@report', appearance: 'file' }],
  })
  const structuredTurn = captured.options.messages[0].content[0].text
  assert.match(structuredTurn, /preserve each listed marker exactly once/)
  assert.match(structuredTurn, /may move a marker/)
})

const customProfiles = [{
  id: 'precise', name: 'Precise', provider: 'provider-a', model: 'model-a',
  temperature: 0, reasoningEffort: 'max', prompt: '第一套提示词\n保留 Unicode 🚀',
}, {
  id: 'creative', name: 'Creative', provider: 'provider-b', model: 'model-b',
  temperature: 1.4, reasoningEffort: '', prompt: 'Second custom prompt',
}]

test('custom profiles own their route, temperature, reasoning, and prompt across switches while enforcing protocol', async () => {
  const { service, captured } = hostStub({ activeProfile: 'precise', profiles: customProfiles })
  await service.runEnhancement({ sessionId: 'session-1', prompt: 'Fix login' }, new AbortController().signal)
  assert.equal(captured.sessionId, undefined)
  assert.equal(captured.prepare.provider, 'provider-a')
  assert.equal(captured.prepare.model, 'model-a')
  assert.equal(captured.prepare.temperature, 0)
  assert.equal(captured.options.reasoningEffort, 'max')
  assert.ok(captured.options.messages[0].content[0].text.includes(customProfiles[0].prompt))
  assert.match(captured.options.messages[0].content[0].text, /Mandatory Input\/Output & Chip Preservation Protocol/)

  service.config = PromptEnhancerService.Config({ activeProfile: 'creative', profiles: customProfiles })
  await service.runEnhancement({ sessionId: 'session-1', prompt: 'Fix login' }, new AbortController().signal)
  assert.equal(captured.prepare.provider, 'provider-b')
  assert.equal(captured.prepare.model, 'model-b')
  assert.equal(captured.prepare.temperature, 1.4)
  assert.equal('reasoningEffort' in captured.options, false)
  assert.ok(captured.options.messages[0].content[0].text.includes(customProfiles[1].prompt))
  assert.match(captured.options.messages[0].content[0].text, /Mandatory Input\/Output & Chip Preservation Protocol/)
})

test('an invalid active custom profile never falls back to the default route', async () => {
  const { service, captured } = hostStub({ activeProfile: 'deleted', profiles: customProfiles })
  await assert.rejects(
    service.runEnhancement({ sessionId: 'session-1', prompt: 'Fix login' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/unavailable',
  )
  assert.equal(captured.prepare, undefined)
  assert.equal(captured.sessionId, undefined)
})

test('profile config validates temperature, prompt size, and legacy defaults', () => {
  const legacy = PromptEnhancerService.Config({})
  const live = value => (typeof value?.get === 'function' ? value.get() : value)
  assert.equal(live(legacy.activeProfile), 'default')
  assert.deepEqual([...live(legacy.profiles)], [])
  assert.throws(() => PromptEnhancerService.Config({ profiles: [{ ...customProfiles[0], temperature: -0.1 }] }))
  assert.throws(() => PromptEnhancerService.Config({ profiles: [{ ...customProfiles[0], temperature: 2.1 }] }))
  assert.throws(() => PromptEnhancerService.Config({ profiles: [{ ...customProfiles[0], prompt: '' }] }))
  assert.throws(() => PromptEnhancerService.Config({ profiles: [{ ...customProfiles[0], prompt: 'x'.repeat(65537) }] }))
})

test('model catalog returns exact routes and model-specific reasoning efforts', async () => {
  const { service } = hostStub()
  service.ctx.llm.listProviders = async () => [{ id: 'provider-a', name: 'Provider A' }]
  service.ctx.llm.listModels = async provider => {
    assert.equal(provider, 'provider-a')
    return [{ id: 'model-a', name: 'Model A' }]
  }
  service.ctx.llm.resolveModelInfo = async (provider, model) => ({
    provider, id: model,
    reasoning: { efforts: [{ id: 'minimal', name: 'Minimal' }, { id: 'max', name: 'Maximum' }] },
  })
  assert.deepEqual(await service.listModels({}, new AbortController().signal), {
    routes: [{
      provider: 'provider-a', providerName: 'Provider A', model: 'model-a', name: 'Model A',
      reasoningEfforts: [{ id: 'minimal', name: 'Minimal' }, { id: 'max', name: 'Maximum' }],
    }],
  })
})

test('async prepareCall rejection is awaited and mapped instead of becoming unhandled', async () => {
  const { service } = hostStub()
  service.ctx.llm.prepareCall = async (config, signal) => {
    signal?.throwIfAborted()
    throw Object.assign(new Error('adapter is missing'), { code: 'NO_ADAPTER' })
  }
  await assert.rejects(
    service.runEnhancement({ sessionId: 'session-1', prompt: 'Fix login' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/unavailable',
  )
})

test('Host rejects blank, oversized, and unavailable drafts before calling a model', async () => {
  for (const prompt of ['', '   ', 'x'.repeat(40000)]) {
    const { service, captured } = hostStub()
    await assert.rejects(service.runEnhancement({ sessionId: 's', prompt }, new AbortController().signal))
    assert.equal(captured.prepare, undefined)
  }
  const { service, captured } = hostStub()
  service.ctx.agents.get = () => undefined
  await assert.rejects(service.runEnhancement({ sessionId: 'missing', prompt: 'valid' }, new AbortController().signal), error => error.code === 'promptEnhancer/unavailable')
  assert.equal(captured.prepare, undefined)
})

test('Host deadline aborts a stuck provider stream with a timeout error', async () => {
  const { service } = hostStub({ timeoutMs: 5 })
  service.ctx.llm.prepareCall = config => ({
    config,
    // eslint-disable-next-line require-yield -- a mock stream that only settles on abort
    async *stream(options) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 1000)
        options.signal.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(options.signal.reason)
        }, { once: true })
      })
    },
  })
  await assert.rejects(service.runEnhancement({ sessionId: 's', prompt: 'valid' }, new AbortController().signal), error => error.code === 'promptEnhancer/timeout')
})

test('max-tokens truncation maps to promptEnhancer/truncated rather than structure mismatch', async () => {
  await assert.rejects(
    collect(textChunks('partial output', { kind: 'max-tokens' })),
    error => error.code === 'promptEnhancer/truncated',
  )
})

test('normalizeEnhancedText unwraps accidental JSON payload envelopes without touching literal JSON drafts', () => {
  assert.equal(
    normalizeEnhancedText('```json\n{"prompt": "继续开发 {{DSH_REF_1}} 插件", "references": [{"marker": "{{DSH_REF_1}}"}]}\n```', '继续开发 {{DSH_REF_1}} 插件'),
    '继续开发 {{DSH_REF_1}} 插件',
  )
  assert.equal(
    normalizeEnhancedText('{"prompt": "Improved prompt"}', 'Fix login'),
    'Improved prompt',
  )
  assert.equal(
    normalizeEnhancedText('{"prompt": "keep json"}', '{"prompt": "original json"}'),
    '{"prompt": "keep json"}',
  )
  assert.equal(
    normalizeEnhancedText('{"other": "value"}', 'Fix login'),
    '{"other": "value"}',
  )
})

test('Host repairs a single marker or command violation using a fresh prepared call', async () => {
  const responses = [
    textChunks('继续开发 @demo-plugin/ 插件，固定左侧栏头部区域。'),
    textChunks('继续开发 {{DSH_REF_1}} 插件，实现左侧栏滚动时固定顶部区域。'),
  ]
  const calls = []
  const { service } = hostStub({ activeProfile: 'precise', profiles: customProfiles })
  service.ctx.llm.prepareCall = (config, signal, configure) => {
    signal?.throwIfAborted()
    const { provider, model, ...controls } = config
    const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'max' }] } })
    let dispatched = false
    return {
      config: { ...prepared, provider, model },
      stream(options) {
        assert.equal(dispatched, false, 'each attempt must use its own one-shot prepared call')
        dispatched = true
        calls.push(options)
        return streamOf(...responses.shift())
      },
    }
  }
  const result = await service.runEnhancement({
    sessionId: 'session-1',
    prompt: '继续开发 {{DSH_REF_1}} 插件',
    references: [{ marker: '{{DSH_REF_1}}', label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }],
  }, new AbortController().signal)
  assert.deepEqual(result, { text: '继续开发 {{DSH_REF_1}} 插件，实现左侧栏滚动时固定顶部区域。' })
  assert.equal(calls.length, 2)
  assert.match(calls[0].messages[0].content[0].text, /\{\{DSH_REF_1\}\}/)
  const repairRequest = JSON.parse(calls[1].messages[0].content[0].text.slice(calls[1].messages[0].content[0].text.lastIndexOf('\n') + 1))
  assert.equal(repairRequest.task, 'repair-previous-rewrite')
  assert.match(repairRequest.violation, /omitted required reference marker/)
  assert.match(repairRequest.violation, /@demo-plugin\//)
})

test('Host fails closed with promptEnhancer/structure-mismatch if repair retry still violates structure', async () => {
  const responses = [
    textChunks('背景：{{DSH_REF_1}}\n目标：{{DSH_REF_1}}'),
    textChunks('背景：{{DSH_REF_1}}\n验收：{{DSH_REF_1}}'),
  ]
  let attempts = 0
  const { service } = hostStub({ activeProfile: 'precise', profiles: customProfiles })
  service.ctx.llm.prepareCall = (config, signal, configure) => {
    signal?.throwIfAborted()
    const { provider, model, ...controls } = config
    const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'max' }] } })
    return {
      config: { ...prepared, provider, model },
      stream() {
        attempts += 1
        return streamOf(...responses.shift())
      },
    }
  }
  await assert.rejects(
    service.runEnhancement({
      sessionId: 'session-1',
      prompt: '继续开发 {{DSH_REF_1}} 插件',
      references: [{ marker: '{{DSH_REF_1}}', label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }],
    }, new AbortController().signal),
    error => error.code === 'promptEnhancer/structure-mismatch',
  )
  assert.equal(attempts, 2)
})

test('Host repairs slash-command prefix violations and accepts JSON-wrapped responses in one call', async () => {
  const { service: jsonService } = hostStub({
    activeProfile: 'precise',
    profiles: customProfiles,
    chunks: textChunks('{"prompt": "继续开发 {{DSH_REF_1}} 插件，固定侧栏顶部区域。", "references": [{"marker": "{{DSH_REF_1}}"}]}'),
  })
  const unwrapped = await jsonService.runEnhancement({
    sessionId: 'session-1',
    prompt: '继续开发 {{DSH_REF_1}} 插件',
    references: [{ marker: '{{DSH_REF_1}}', label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }],
  }, new AbortController().signal)
  assert.deepEqual(unwrapped, { text: '继续开发 {{DSH_REF_1}} 插件，固定侧栏顶部区域。' })

  const responses = [
    textChunks('/goal 创作一幅主题明确的画作'),
    textChunks('创作一幅主题明确的画作'),
  ]
  const calls = []
  const { service } = hostStub({ activeProfile: 'precise', profiles: customProfiles })
  service.ctx.llm.prepareCall = (config, signal, configure) => {
    signal?.throwIfAborted()
    const { provider, model, ...controls } = config
    const prepared = configure(controls, { reasoning: { efforts: [{ id: 'off' }, { id: 'max' }] } })
    return {
      config: { ...prepared, provider, model },
      stream(options) {
        calls.push(options)
        return streamOf(...responses.shift())
      },
    }
  }
  const repaired = await service.runEnhancement({
    sessionId: 'session-1',
    prompt: '给我画一幅画',
    command: { name: 'goal' },
  }, new AbortController().signal)
  assert.deepEqual(repaired, { text: '创作一幅主题明确的画作' })
  assert.equal(calls.length, 2)
  const repairRequest = JSON.parse(calls[1].messages[0].content[0].text.slice(calls[1].messages[0].content[0].text.lastIndexOf('\n') + 1))
  assert.match(repairRequest.violation, /slash command prefix "\/goal"/)
})

test('tracked enhance and preview calls drain from the pending set', async () => {
  const { service } = hostStub()
  service.pending = new Set()
  assert.deepEqual(await service.enhance({ sessionId: 's1', prompt: 'hello' }, new AbortController().signal), { text: 'Improved' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(service.pending.size, 0)
  assert.deepEqual(await service.preview({ prompt: 'sample' }, new AbortController().signal), { text: 'Improved' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(service.pending.size, 0)
})

test('model catalog degrades a failing provider and rethrows an aborted listing', async () => {
  const service = Object.create(PromptEnhancerService.prototype)
  service.ctx = {
    llm: {
      listProviders: async () => [{ id: 'provider-a', name: 'Provider A' }],
      listModels: async () => { throw new Error('provider down') },
    },
  }
  assert.deepEqual(await service.listModels({}), { routes: [] })
  const controller = new AbortController()
  controller.abort(new Error('cancelled'))
  await assert.rejects(service.listModels({}, controller.signal), /provider down/)
})

test('enhance rejects when the session or its route is missing', async () => {
  const { service } = hostStub()
  service.ctx.agents = { get: () => undefined }
  await assert.rejects(
    service.runEnhancement({ sessionId: 'missing', prompt: 'x' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/unavailable',
  )
  service.ctx.agents = { get: () => ({ model: { current: () => undefined } }) }
  service.ctx.agentDefaultModel = { currentSelection: () => undefined }
  await assert.rejects(
    service.runEnhancement({ sessionId: 's1', prompt: 'x' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/unavailable',
  )
})

test('preview uses the active custom profile route and rewrites only the sample', async () => {
  const { service, captured } = hostStub({
    chunks: textChunks('Rewritten sample'),
    activeProfile: 'precise',
    profiles: customProfiles,
  })
  const result = await service.runPreview({ prompt: '  fix login  ' }, new AbortController().signal)
  assert.deepEqual(result, { text: 'Rewritten sample' })
  // No Session lookup happens for a settings preview.
  assert.equal(captured.sessionId, undefined)
  assert.equal(captured.prepare.provider, 'provider-a')
  assert.equal(captured.prepare.model, 'model-a')
  assert.equal(captured.prepare.temperature, 0)
  assert.equal(captured.options.reasoningEffort, 'max')
  const turnText = captured.options.messages[0].content[0].text
  assert.ok(turnText.includes('第一套提示词'))
  assert.deepEqual(JSON.parse(turnText.slice(turnText.lastIndexOf('\n') + 1)), { prompt: 'fix login' })
})

test('preview of the default profile falls back to the configured agent route', async () => {
  const { service, captured } = hostStub({ activeProfile: 'default' })
  const result = await service.runPreview({ prompt: 'hello' }, new AbortController().signal)
  assert.deepEqual(result, { text: 'Improved' })
  assert.equal(captured.sessionId, undefined)
  assert.equal(captured.prepare.provider, 'default-provider')
  assert.equal(captured.prepare.model, 'default-model')
  // The default profile keeps the legacy least-reasoning behavior.
  assert.equal(captured.options.reasoningEffort, 'off')
  assert.equal('temperature' in captured.prepare, false)
})

test('preview rejects an empty sample, an oversized sample, and a missing default route', async () => {
  const { service } = hostStub({ activeProfile: 'default' })
  await assert.rejects(
    service.runPreview({ prompt: '   ' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/empty-input',
  )
  await assert.rejects(
    service.runPreview({ prompt: 'x'.repeat(40000) }, new AbortController().signal),
    error => error.code === 'promptEnhancer/input-too-large',
  )
  const { service: noRoute } = hostStub({ activeProfile: 'default' })
  noRoute.ctx.agentDefaultModel = { currentSelection: () => undefined }
  await assert.rejects(
    noRoute.runPreview({ prompt: 'hello' }, new AbortController().signal),
    error => error.code === 'promptEnhancer/unavailable',
  )
})
