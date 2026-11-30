import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractProfileId, isExactProfileMatch, nextProfileId, nextProfileName, readActiveProfileId,
  sameDraft, temperatureValue, validateDraft,
} from '../src/client/settings/helpers.js'

const t = key => key
const profile = (overrides = {}) => ({
  id: 'custom-1', name: 'Precise', provider: 'provider-a', model: 'model-a',
  temperature: 0.7, reasoningEffort: 'max', prompt: 'Rewrite it', ...overrides,
})

test('validateDraft rejects every invalid field with its locale key', () => {
  assert.deepEqual(validateDraft({ ...profile(), name: '   ' }, t), { ok: false, message: 'nameRequired' })
  // The same profile id may keep its own name.
  assert.equal(validateDraft(profile(), t, [profile()]).ok, true)
  // A different id with the same name is a duplicate.
  assert.equal(validateDraft(profile({ id: 'custom-2' }), t, [profile()]).message, 'nameTaken')
  assert.equal(validateDraft(profile({ provider: '' }), t).message, 'modelRequired')
  assert.equal(validateDraft(profile({ model: '' }), t).message, 'modelRequired')
  assert.equal(validateDraft(profile({ prompt: '  ' }), t).message, 'promptRequired')
  assert.equal(validateDraft(profile({ temperature: -1 }), t).message, 'temperatureInvalid')
  assert.equal(validateDraft(profile({ temperature: 2.5 }), t).message, 'temperatureInvalid')
  assert.equal(validateDraft(profile({ temperature: 'abc' }), t).message, 'temperatureInvalid')
  const parsed = validateDraft(profile({ name: '  Renamed  ', temperature: '1.25' }), t)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.value.name, 'Renamed')
  assert.equal(parsed.value.temperature, 1.25)
})

test('temperature and draft comparison helpers handle strings, blanks and drift', () => {
  assert.equal(temperatureValue(undefined), Number.NaN)
  assert.equal(temperatureValue({ temperature: 0.5 }), 0.5)
  assert.equal(temperatureValue({ temperature: ' 0.5 ' }), 0.5)
  assert.equal(Number.isNaN(temperatureValue({ temperature: '' })), true)
  assert.equal(sameDraft(profile({ temperature: '0.7' }), profile()), true)
  assert.equal(sameDraft(profile({ prompt: 'different' }), profile()), false)
  assert.equal(sameDraft(undefined, profile()), false)
  assert.equal(isExactProfileMatch(profile(), profile()), true)
  assert.equal(isExactProfileMatch(profile({ temperature: '0.7' }), profile()), true)
  assert.equal(isExactProfileMatch(profile({ name: 'Other' }), profile()), false)
  assert.equal(isExactProfileMatch(undefined, profile()), false)
  assert.equal(isExactProfileMatch(profile(), undefined), false)
})

test('id and name sequences skip occupied slots', () => {
  assert.equal(nextProfileId([]), 'custom-1')
  assert.equal(nextProfileId([profile(), profile({ id: 'custom-2' })]), 'custom-3')
  assert.equal(nextProfileName([], t), 'customProfileName 1')
  assert.equal(nextProfileName([profile({ name: 'customProfileName 1' })], t), 'customProfileName 2')
})

test('profile identity helpers tolerate the menu envelope shape', () => {
  assert.equal(extractProfileId({ profileId: 'p1' }), 'p1')
  assert.equal(extractProfileId({ value: { profileId: 'p2' } }), 'p2')
  assert.equal(extractProfileId({ value: { profileId: '' } }), undefined)
  assert.equal(extractProfileId(undefined), undefined)
  assert.equal(readActiveProfileId({ getSnapshot: () => ({ value: { activeProfile: 'custom-1' } }) }), 'custom-1')
  assert.equal(readActiveProfileId({ getSnapshot: () => ({ value: { activeProfile: '' } }) }), undefined)
  assert.equal(readActiveProfileId(undefined), undefined)
})