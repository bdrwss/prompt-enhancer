import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRepairPayload } from '../src/host/repair.js'

const payload = {
  prompt: '{{DSH_REF_1}} 分析这个文件',
  references: [{ marker: '{{DSH_REF_1}}', label: 'report', clipboardText: '@report' }],
}

function correction(validation) {
  const encoded = JSON.parse(buildRepairPayload(payload, 'previous', validation))
  return encoded.violation
}

test('repair corrections explain every structural violation', () => {
  assert.match(correction({ ok: false, reason: 'missing-marker', missing: ['{{DSH_REF_1}}'], duplicated: [] }), /omitted required reference marker/)
  assert.match(correction({ ok: false, reason: 'duplicate-marker', duplicated: [{ marker: '{{DSH_REF_1}}', count: 2 }] }), /repeated reference marker/)
  assert.match(correction({ ok: false, reason: 'marker-order' }), /changed the order of reference markers/)
  assert.match(correction({ ok: false, reason: 'invented-marker', invented: ['{{DSH_REF_9}}'], missing: ['{{DSH_REF_1}}'] }), /unexpected marker/)
  assert.match(correction({ ok: false, reason: 'invented-marker', invented: ['{{DSH_REF_9}}'], missing: [] }), /unexpected marker/)
  assert.match(correction({ ok: false, reason: 'malformed-marker' }), /malformed reference marker/)
  assert.match(correction({ ok: false, reason: 'empty-prose' }), /only reference markers/)
  assert.match(correction({ ok: false, reason: 'reserved-character' }), /reserved control character/)
  assert.match(correction({ ok: false, reason: 'unknown' }), /did not satisfy/)
})

test('repair payload carries the previous output and the request envelope', () => {
  const encoded = JSON.parse(buildRepairPayload(payload, 'previous output', { ok: false, reason: 'marker-order' }))
  assert.equal(encoded.task, 'repair-previous-rewrite')
  assert.deepEqual(encoded.originalPayload, payload)
  assert.equal(encoded.previousOutput, 'previous output')
  assert.match(encoded.violation, /changed the order of reference markers/)
  assert.match(encoded.instruction, /Return ONLY the corrected plain-text prompt/)
})