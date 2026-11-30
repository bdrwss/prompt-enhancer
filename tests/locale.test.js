import test from 'node:test'
import assert from 'node:assert/strict'
import { en, ja, ko, zh } from '../src/client/locale.js'

const dictionaries = { zh, en, ja, ko }

test('every supported locale exposes the same non-empty dictionary', () => {
  const reference = Object.keys(en).sort()
  assert.ok(reference.length >= 90, 'the dictionary should cover the whole settings surface')
  for (const [name, dictionary] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(dictionary).sort(), reference, `${name} must expose the same keys as en`)
    for (const [key, value] of Object.entries(dictionary)) {
      assert.equal(typeof value, 'string', `${name}.${key} must be a string`)
      assert.ok(value.trim() !== '', `${name}.${key} must not be empty`)
    }
  }
})

test('localized error keys match the composer error prefixes used at runtime', () => {
  for (const [name, dictionary] of Object.entries(dictionaries)) {
    for (const suffix of ['empty-input', 'input-too-large', 'unavailable', 'timeout', 'truncated', 'structure-mismatch', 'invalid-output', 'failed']) {
      assert.ok(dictionary[`error.${suffix}`], `${name} is missing error.${suffix}`)
    }
  }
})

test('template placeholders stay identical across locales', () => {
  const placeholders = value => (value.match(/\{[a-z]+\}/gu) ?? []).sort()
  for (const [name, dictionary] of Object.entries(dictionaries)) {
    assert.deepEqual(placeholders(dictionary.importedProfiles), ['{count}'], `${name} import count placeholder`)
  }
})