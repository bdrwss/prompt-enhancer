import test from 'node:test'
import assert from 'node:assert/strict'
import { missingClientCapabilities, readLive, readProfileConfig } from '../src/compat.js'
import { openSettingsSection } from '../src/settings-navigation.js'
import { registerPromptSettings } from '../src/settings-page.js'

const profile = { id: 'p1', name: 'P', provider: 'a', model: 'b', temperature: 1, reasoningEffort: '', prompt: 'x' }

test('config reads plain values and live handles alike', () => {
  assert.deepEqual(readProfileConfig({ activeProfile: 'p1', profiles: [profile] }).profiles, [profile])
  const live = readProfileConfig({ activeProfile: { get: () => 'p1' }, profiles: { get: () => [profile] } })
  assert.equal(live.activeProfile, 'p1')
  assert.deepEqual(live.profiles, [profile])
  assert.equal(readLive({ get: () => { throw new Error('gone') } }), undefined)
})

test('unknown config shapes fall back to the default profile without throwing', () => {
  const result = readProfileConfig({ activeProfile: 42, profiles: { weird: true } })
  assert.equal(result.activeProfile, 'default')
  assert.deepEqual(result.profiles, [])
  assert.equal(result.issues.length, 2)
  assert.deepEqual(readProfileConfig(undefined).profiles, [])
  const partial = readProfileConfig({ profiles: [profile, { id: 'broken' }] })
  assert.equal(partial.profiles.length, 1)
})

test('capability check names what a future DSH removed', () => {
  assert.deepEqual(missingClientCapabilities({}), ['slots', 'slots.entries', 'contextMenus', 'configForms'])
})

test('settings navigation finds openSection on the entry store or its options', async () => {
  const calls = []
  const store = { actions: { openSection: id => calls.push(id) } }
  openSettingsSection({ slots: { entries: () => [{ store }] } }, 'a')
  openSettingsSection({ slots: { entries: () => [{ options: { store: { create: () => store } } }] } }, 'b')
  assert.deepEqual(calls, ['a', 'b'])
  await assert.rejects(
    () => openSettingsSection({ slots: { entries: () => [{ store: {} }] } }, 'c', { timeoutMs: 30 }),
    /unavailable/,
  )
})

test('a foreign settings shell without a store handle fails fast instead of waiting', async () => {
  let subscribed = false
  const started = Date.now()
  await assert.rejects(
    () => openSettingsSection({
      slots: {
        // DS Bot-shaped occupant: the seat is taken, but no store handle is published.
        entries: () => [{ options: { inject: () => ({ hooks: {} }) } }],
        subscribe: () => { subscribed = true; return () => {} },
      },
    }, 'prompt-enhancer', { timeoutMs: 5000 }),
    /settings/i,
  )
  assert.ok(Date.now() - started < 1000, 'rejects without waiting for the timeout')
  assert.equal(subscribed, false)
})

test('a missing context-menu API or throwing slot leaves other surfaces registered', () => {
  const registered = []
  const warn = console.warn
  console.warn = () => {}
  try {
    registerPromptSettings({
      locale: { bind: () => key => key },
      slots: {
        entries: () => [],
        register: options => { registered.push(options.name); return () => {} },
        inject: (name, callback) => {
          if (name === 'settings.section.icon') throw new Error('renamed')
          callback()
          return () => {}
        },
      },
      effect: () => {},
    }, { form: {}, navigation: {}, listModels: async () => ({ routes: [] }) })
  } finally { console.warn = warn }
  assert.deepEqual(registered, ['settings.general.item', 'settings.section'])
})
