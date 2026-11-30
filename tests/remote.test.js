import test from 'node:test'
import assert from 'node:assert/strict'
import remote from '../remote.js'

const descriptor = remote.descriptors[0]
const previewDescriptor = remote.descriptors[1]
const modelDescriptor = remote.descriptors[2]
const valid = { sessionId: 'session-1', prompt: 'Fix the login bug' }

test('Remote exposes cancellable strict enhancement and model catalog endpoints', () => {
  assert.equal(remote.package, '@local/prompt-enhancer')
  assert.equal(remote.descriptors.length, 3)
  assert.equal(descriptor.id, '@local/prompt-enhancer#promptEnhancer/enhance')
  assert.equal(descriptor.namespace, 'promptEnhancer')
  assert.equal(descriptor.method, 'enhance')
  assert.equal(descriptor.service, 'promptEnhancer')
  assert.equal(descriptor.invocation.kind, 'direct')
  assert.deepEqual(descriptor.cancellation, { parameter: 'signal' })
  assert.equal(descriptor.parameters.length, 1)
  assert.equal(descriptor.parameters[0].wire, 'request')
  assert.equal(previewDescriptor.id, '@local/prompt-enhancer#promptEnhancer/preview')
  assert.equal(previewDescriptor.method, 'preview')
  assert.deepEqual(previewDescriptor.cancellation, { parameter: 'signal' })
})

test('strict Remote input accepts a valid request and invokes with the caller signal', () => {
  const schema = descriptor.input({ strict: true }).create()
  assert.deepEqual(schema.parse({ request: valid }), { request: valid })
  const controller = new AbortController()
  let received
  const marker = Symbol('reply')
  const reply = descriptor.invoke({
    promptEnhancer: {
      enhance(...args) {
        received = args
        return marker
      },
    },
  }, { request: valid }, controller.signal)
  assert.equal(reply, marker)
  assert.deepEqual(received, [valid, controller.signal])
})

test('strict Remote input accepts protected command and reference metadata', () => {
  const schema = descriptor.input({ strict: true }).create()
  const structured = {
    sessionId: 'session-1',
    prompt: '{{DSH_REF_1}} 分析这个文件',
    command: { name: 'goal' },
    references: [{ marker: '{{DSH_REF_1}}', label: 'report', clipboardText: '@report', appearance: 'file' }],
  }
  assert.deepEqual(schema.parse({ request: structured }), { request: structured })
  assert.throws(() => schema.parse({ request: { ...structured, command: { name: 'goal', token: '/goal ' } } }))
  assert.throws(() => schema.parse({ request: { ...structured, references: [{ ...structured.references[0], ref: 'internal-id' }] } }))
})

test('strict Remote input rejects blank, missing, and additional fields', () => {
  const schema = descriptor.input({ strict: true }).create()
  for (const input of [
    {},
    { request: { sessionId: '', prompt: 'x' } },
    { request: { sessionId: 's', prompt: '' } },
    { request: { sessionId: 's' } },
    { request: { prompt: 'x' } },
    { request: { ...valid, extra: true } },
    { request: valid, extra: true },
  ]) assert.throws(() => schema.parse(input))
  assert.equal(descriptor.input({ strict: true }).jsonSchema.additionalProperties, false)
})

test('preview endpoint accepts only a sample prompt and invokes with the caller signal', () => {
  assert.equal(previewDescriptor.id, '@local/prompt-enhancer#promptEnhancer/preview')
  const schema = previewDescriptor.input({ strict: true }).create()
  assert.deepEqual(schema.parse({ request: { prompt: 'sample' } }), { request: { prompt: 'sample' } })
  for (const input of [{}, { request: {} }, { request: { prompt: '' } }, { request: { prompt: 'x', sessionId: 's' } }]) {
    assert.throws(() => schema.parse(input))
  }
  assert.equal(previewDescriptor.input({ strict: true }).jsonSchema.additionalProperties, false)
  assert.deepEqual(previewDescriptor.result.create().parse({ text: 'Previewed' }), { text: 'Previewed' })
  const controller = new AbortController()
  let received
  const marker = Symbol('preview')
  const reply = previewDescriptor.invoke({
    promptEnhancer: {
      preview(...args) {
        received = args
        return marker
      },
    },
  }, { request: { prompt: 'sample' } }, controller.signal)
  assert.equal(reply, marker)
  assert.deepEqual(received, [{ prompt: 'sample' }, controller.signal])
})

test('model catalog endpoint accepts only an empty request and returns typed routes', () => {
  assert.equal(modelDescriptor.id, '@local/prompt-enhancer#promptEnhancer/listModels')
  const schema = modelDescriptor.input({ strict: true }).create()
  assert.deepEqual(schema.parse({ request: {} }), { request: {} })
  assert.throws(() => schema.parse({ request: { provider: 'unexpected' } }))
  const result = {
    routes: [{
      provider: 'provider-a', providerName: 'Provider A', model: 'model-a', name: 'Model A',
      reasoningEfforts: [{ id: 'off', name: 'Off' }],
    }],
  }
  assert.deepEqual(modelDescriptor.result.create().parse(result), result)
  const controller = new AbortController()
  let received
  const marker = Symbol('routes')
  const reply = modelDescriptor.invoke({
    promptEnhancer: {
      listModels(...args) {
        received = args
        return marker
      },
    },
  }, { request: {} }, controller.signal)
  assert.equal(reply, marker)
  assert.deepEqual(received, [{}, controller.signal])
})

test('Remote result requires non-empty text', () => {
  assert.deepEqual(descriptor.result.create().parse({ text: 'Enhanced' }), { text: 'Enhanced' })
  assert.throws(() => descriptor.result.create().parse({ text: '' }))
  assert.throws(() => descriptor.result.create().parse({}))
})
