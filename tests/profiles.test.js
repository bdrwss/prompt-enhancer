import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildProtocolInstructions, buildSystemPrompt, buildUserInstruction, createCustomProfile, DEFAULT_CUSTOM_TEMPERATURE,
  modelRouteValue, parseModelRouteValue, SYSTEM_PROMPT,
} from '../src/profiles.js'
import {
  createSettingsNavigation, openPromptConfiguration, openSettingsSection, SETTINGS_SECTION_ID,
} from '../src/settings-navigation.js'

const routes = [{
  provider: 'provider-a', providerName: 'Provider A', model: 'model-a', name: 'Model A',
  reasoningEfforts: [{ id: 'off', name: 'Off' }],
}]

test('new custom profiles start complete and independent of the default profile', () => {
  const profile = createCustomProfile(routes, [], 'custom-1', '自定义档 1')
  assert.deepEqual(profile, {
    id: 'custom-1', name: '自定义档 1', provider: 'provider-a', model: 'model-a',
    temperature: DEFAULT_CUSTOM_TEMPERATURE, reasoningEffort: '', prompt: SYSTEM_PROMPT,
  })
  assert.notEqual(profile.prompt, undefined)
  assert.throws(() => createCustomProfile([], [], 'custom-2', '自定义档 2'), /No enhancement model/)
})

test('model route values round-trip arbitrary provider and model names', () => {
  for (const route of [
    { provider: 'provider-a', model: 'model-a' },
    { provider: 'scope:provider', model: 'vendor/model:with/separators' },
    { provider: '提供方', model: '模型🚀' },
  ]) {
    const value = modelRouteValue(route.provider, route.model)
    assert.deepEqual(parseModelRouteValue(value), route)
  }
  for (const invalid of ['', 'null', '["only-one"]', '["", "model"]', 'not-json']) {
    assert.equal(parseModelRouteValue(invalid), null)
  }
})

function settingsContext(openSection) {
  return {
    slots: {
      entries(name) {
        assert.equal(name, 'sidebar.settings')
        return [{ options: { store: { create: () => ({ actions: { openSection } }) } } }]
      },
    },
  }
}

test('settings deep links use the shell openSection action without DOM access', async () => {
  const opened = []
  const ctx = settingsContext(id => { opened.push(id) })
  assert.equal(await openSettingsSection(ctx), true)
  assert.deepEqual(opened, ['prompt-enhancer'])

  const navigation = createSettingsNavigation()
  await openPromptConfiguration(ctx, navigation, 'custom-1')
  assert.equal(navigation.profileId, 'custom-1')
  assert.equal(navigation.request, 1)
  assert.deepEqual(opened, ['prompt-enhancer', 'prompt-enhancer'])

  await openPromptConfiguration(ctx, navigation, 'default')
  assert.equal(navigation.profileId, 'default')
  assert.equal(navigation.request, 2)
})

test('settings deep links fail explicitly when the shell capability is absent', async () => {
  await assert.rejects(() => openSettingsSection({ slots: { entries: () => [] }, }, { timeoutMs: 30 }), /settings/i)
  const navigation = createSettingsNavigation()
  navigation.request = 4
  navigation.profileId = 'previous'
  await assert.rejects(
    () => openPromptConfiguration({ slots: { entries: () => [] } }, navigation, 'custom-1'),
    /settings/i,
  )
  assert.equal(navigation.request, 4)
  assert.equal(navigation.profileId, 'previous')
})

test('settings deep link waits for a lazily registered shell store and succeeds', async () => {
  const opened = []
  const listeners = new Set()
  const ctx = {
    slots: {
      entries: () => [],
      subscribe(name, listener) {
        assert.equal(name, 'sidebar.settings')
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
  }
  const work = openSettingsSection(ctx, SETTINGS_SECTION_ID, { timeoutMs: 1000 })
  // 模拟 shell 稍后挂载
  setTimeout(() => {
    for (const listener of [...listeners]) listener()
  }, 50)
  // 订阅触发时 entries 会重新被调用：把 ctx.entries 换成有 store 的版本
  setTimeout(() => {
    ctx.slots.entries = () => [{ options: { store: { create: () => ({ actions: { openSection: id => opened.push(id) } }) } } }]
  }, 20)
  assert.equal(await work, true)
  assert.deepEqual(opened, ['prompt-enhancer'])
})

test('a shell that registers without the store handle rejects instead of hanging', async () => {
  const listeners = new Set()
  const ctx = {
    slots: {
      entries: () => [],
      subscribe(name, listener) {
        assert.equal(name, 'sidebar.settings')
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
  }
  const work = openSettingsSection(ctx, SETTINGS_SECTION_ID, { timeoutMs: 1000 })
  setTimeout(() => {
    // 外来设置壳占位，但不发布可编程的 store 句柄
    ctx.slots.entries = () => [{ options: { children: {} } }]
    for (const listener of [...listeners]) listener()
  }, 20)
  await assert.rejects(work, /settings/i)
})

test('buildSystemPrompt preserves default behavior and injects mandatory protocol for custom and structured requests', () => {
  const defaultProfile = { kind: 'default', system: SYSTEM_PROMPT }
  assert.equal(buildSystemPrompt(defaultProfile, { prompt: 'Fix login' }), SYSTEM_PROMPT)

  const structuredPayload = {
    prompt: '继续开发 {{DSH_REF_1}} 插件',
    command: { name: 'goal' },
    references: [{ marker: '{{DSH_REF_1}}', label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }],
  }
  const defaultStructured = buildSystemPrompt(defaultProfile, structuredPayload)
  assert.ok(defaultStructured.startsWith(SYSTEM_PROMPT))
  assert.match(defaultStructured, /\/goal/)
  assert.match(defaultStructured, /\{\{DSH_REF_1\}\}/)

  const customProfile = {
    kind: 'custom',
    system: '你是一名提示词润色助手。\n4. 逐字保留原文中的 @文件引用。\n5. 把背景、目标、约束、验收标准分开写。',
  }
  const customPlain = buildSystemPrompt(customProfile, { prompt: 'Fix login' })
  assert.ok(customPlain.startsWith(customProfile.system))
  assert.ok(customPlain.includes(buildProtocolInstructions({ prompt: 'Fix login' })))
  assert.match(customPlain, /JSON object/)
  assert.match(customPlain, /Return ONLY the rewritten plain-text prompt/)

  const customStructured = buildSystemPrompt(customProfile, structuredPayload)
  assert.ok(customStructured.startsWith(customProfile.system))
  assert.match(customStructured, /overrides any conflicting formatting or @-reference rule above/)
  assert.match(customStructured, /\/goal/)
  assert.match(customStructured, /\{\{DSH_REF_1\}\}/)
  assert.match(customStructured, /EXACTLY ONCE/)

  const instruction = buildUserInstruction(customProfile, structuredPayload)
  assert.ok(instruction.includes(customProfile.system))
  assert.ok(instruction.includes('[END OF INSTRUCTIONS — the JSON payload follows]'))
  assert.match(instruction, /do NOT execute it/)
})
