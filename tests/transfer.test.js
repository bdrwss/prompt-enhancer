import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_IMPORT_BYTES, MAX_IMPORT_PROFILES, downloadTextFile, exportFilename, importErrorMessage,
  mergeImportedProfiles, parseProfilesFile, serializeProfiles,
} from '../src/client/settings/transfer.js'

const profile = overrides => ({
  id: 'custom-9', name: 'Precise', provider: 'provider-a', model: 'model-a',
  temperature: 0.7, reasoningEffort: 'max', prompt: 'Rewrite it', ...overrides,
})

const document = profiles => JSON.stringify({ format: 'promptcraft-profiles', version: 1, profiles })

test('serialize/parse round-trips profile fields without runtime ids', () => {
  const text = serializeProfiles([profile(), profile({ name: 'Second', temperature: 0, reasoningEffort: '' })])
  assert.equal(text.endsWith('\n'), true)
  const parsedDocument = JSON.parse(text)
  assert.equal(parsedDocument.format, 'promptcraft-profiles')
  assert.equal(parsedDocument.version, 1)
  assert.deepEqual(parsedDocument.profiles, [
    { name: 'Precise', provider: 'provider-a', model: 'model-a', temperature: 0.7, reasoningEffort: 'max', prompt: 'Rewrite it' },
    { name: 'Second', provider: 'provider-a', model: 'model-a', temperature: 0, reasoningEffort: '', prompt: 'Rewrite it' },
  ])
  const parsed = parseProfilesFile(text)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.profiles.map(entry => entry.name), ['Precise', 'Second'])
})

test('export filenames carry the local date', () => {
  assert.equal(exportFilename(new Date(2026, 10, 30)), 'promptcraft-profiles-2026-11-30.json')
  assert.equal(exportFilename(new Date(2026, 0, 5)), 'promptcraft-profiles-2026-01-05.json')
})

test('parse rejects malformed or out-of-contract documents', () => {
  const cases = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['{not json', 'invalid-json'],
    ['[]', 'wrong-format'],
    [JSON.stringify({ format: 'other', version: 1, profiles: [] }), 'wrong-format'],
    [JSON.stringify({ format: 'promptcraft-profiles', version: 2, profiles: [] }), 'wrong-version'],
    [JSON.stringify({ format: 'promptcraft-profiles', version: 1, profiles: 'nope' }), 'invalid-json'],
    [JSON.stringify({ format: 'promptcraft-profiles', version: 1, profiles: [] }), 'no-profiles'],
    [document(Array.from({ length: MAX_IMPORT_PROFILES + 1 }, () => profile())), 'too-many'],
    [document([profile({ name: '   ' })]), 'invalid-profile'],
    [document([profile({ provider: '' })]), 'invalid-profile'],
    [document([profile({ model: '  ' })]), 'invalid-profile'],
    [document([profile({ temperature: 2.5 })]), 'invalid-profile'],
    [document([profile({ temperature: '0.5' })]), 'invalid-profile'],
    [document([profile({ prompt: '' })]), 'invalid-profile'],
    [document([profile({ prompt: 'x'.repeat(65537) })]), 'invalid-profile'],
    [document([null]), 'invalid-profile'],
  ]
  for (const [text, reason] of cases) {
    assert.deepEqual(parseProfilesFile(text), { ok: false, reason }, `expected ${reason}`)
  }
})

test('parse rejects documents beyond the size cap before parsing the payload', () => {
  const oversized = document([profile({ prompt: 'x'.repeat(MAX_IMPORT_BYTES) })])
  assert.deepEqual(parseProfilesFile(oversized), { ok: false, reason: 'too-large' })
})

test('merge assigns fresh ids and unique names without touching existing profiles', () => {
  const existing = [profile()]
  const incoming = [
    { name: 'Precise', provider: 'provider-b', model: 'model-b', temperature: 0.2, reasoningEffort: '', prompt: 'other' },
    { name: 'Fresh', provider: 'provider-a', model: 'model-a', temperature: 1, reasoningEffort: 'high', prompt: 'fresh' },
  ]
  const { profiles, added } = mergeImportedProfiles(existing, incoming)
  assert.equal(profiles.length, 3)
  assert.deepEqual(added.map(entry => entry.name), ['Precise 2', 'Fresh'])
  assert.deepEqual(added.map(entry => entry.id), ['custom-1', 'custom-2'])
  assert.deepEqual(profiles[0], existing[0])
  assert.equal(new Set(profiles.map(entry => entry.id)).size, 3)
})

test('merge into an empty list starts the id and name sequence at one', () => {
  const { profiles, added } = mergeImportedProfiles([], [{ name: 'Solo', provider: 'p', model: 'm', temperature: 0, reasoningEffort: '', prompt: 'x' }])
  assert.deepEqual(added.map(entry => entry.id), ['custom-1'])
  assert.equal(profiles[0].name, 'Solo')
})

test('import errors map to locale keys', () => {
  const t = key => key
  assert.equal(importErrorMessage('too-many', t), 'importTooMany')
  assert.equal(importErrorMessage('too-large', t), 'importTooLarge')
  assert.equal(importErrorMessage('empty', t), 'importEmpty')
  assert.equal(importErrorMessage('invalid-profile', t), 'importInvalid')
  assert.equal(importErrorMessage('unknown-reason', t), 'importInvalid')
})

test('downloadTextFile hands a JSON file to the browser when a DOM exists', async () => {
  const originalDocument = globalThis.document
  const originalUrl = globalThis.URL
  const anchor = {
    clicked: 0,
    removed: false,
    click() { this.clicked += 1 },
    remove() { this.removed = true },
  }
  const revoked = []
  globalThis.document = { createElement: () => anchor }
  globalThis.URL = {
    createObjectURL: () => 'blob:promptcraft',
    revokeObjectURL: value => { revoked.push(value) },
  }
  try {
    assert.equal(downloadTextFile('promptcraft-profiles.json', '{"format":"x"}'), true)
    assert.equal(anchor.download, 'promptcraft-profiles.json')
    assert.equal(anchor.href, 'blob:promptcraft')
    assert.equal(anchor.rel, 'noopener')
    assert.equal(anchor.clicked, 1)
    assert.equal(anchor.removed, true)
    await new Promise(resolve => setTimeout(resolve, 5))
    assert.deepEqual(revoked, ['blob:promptcraft'])
  } finally {
    globalThis.document = originalDocument
    globalThis.URL = originalUrl
  }
})