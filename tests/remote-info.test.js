import test from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { createTypertRemoteInfo, isTypertRemoteMethod } from '../src/vendor/typert-remote-info.js'

const codec = (schema, extra = {}) => ({
  mode: 'strict',
  typeSymbol: 'test#Input',
  create: () => schema,
  jsonSchema: { type: 'object' },
  ...extra,
})

const result = (extra = {}) => ({
  mode: 'strict',
  typeSymbol: 'test#Result',
  description: 'A result',
  create: () => z.object({ text: z.string() }),
  jsonSchema: { type: 'object' },
  ...extra,
})

function method(overrides = {}) {
  return {
    service: 'demo',
    description: '',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: codec(z.object({ prompt: z.string() })), strictCodec: codec(z.strictObject({ prompt: z.string() })) }],
    cancellation: { parameter: 'signal' },
    result: result(),
    ...overrides,
  }
}

const infoFor = methods => createTypertRemoteInfo({ package: 'test#pkg', methods }, z)

test('remote info assembles descriptors, lazy inputs and optional parameters', () => {
  const info = infoFor({
    'demo/run': method({
      parameters: [
        { name: 'request', wire: 'request', source: 'json', codec: codec(z.object({ prompt: z.string() })), strictCodec: codec(z.strictObject({ prompt: z.string() })) },
        { name: 'flag', wire: 'flag', source: 'json', acceptsUndefined: true, codec: codec(z.boolean()), strictCodec: codec(z.boolean()) },
      ],
    }),
  })
  const descriptor = info.descriptors[0]
  assert.equal(descriptor.id, 'test#pkg#demo/run')
  assert.equal(descriptor.namespace, 'demo')
  assert.equal(descriptor.method, 'run')
  assert.equal(isTypertRemoteMethod(descriptor), true)
  assert.deepEqual(descriptor.input({ strict: true }).create().parse({ request: { prompt: 'x' } }), { request: { prompt: 'x' } })
  assert.equal(descriptor.input({ strict: true }), descriptor.input({ strict: true }))
  assert.equal(descriptor.input({}).jsonSchema.additionalProperties, false)
  assert.equal(typeof descriptor.input({}).jsonSchema.properties.request, 'object')

  const calls = []
  const remote = { demo: { run(...args) { calls.push(args); return 'done' } } }
  const signal = new AbortController().signal
  assert.equal(descriptor.invoke(remote, { request: { prompt: 'x' }, flag: true }, signal), 'done')
  assert.deepEqual(calls[0], [{ prompt: 'x' }, true, signal])
})

test('remote info handles methods without cancellation or JSON Schema', () => {
  const info = infoFor({
    'demo/nocancel': method({
      parameters: [],
      cancellation: undefined,
      inputLess: true,
      result: { mode: 'strict', typeSymbol: 'test#Result', create: () => z.object({ text: z.string() }) },
    }),
    'demo/broken': method({
      parameters: [{ name: 'request', source: 'json', codec: codec(z.object({}), { jsonSchema: undefined, jsonSchemaError: 'custom schema error' }) }],
    }),
  })
  const noCancel = info.descriptors[0]
  const calls = []
  noCancel.invoke({ demo: { nocancel(...args) { calls.push(args); return 'ok' } } }, {}, undefined)
  assert.deepEqual(calls[0], [])
  // A result without jsonSchema exposes undefined and keeps the error slot.
  assert.equal(noCancel.result.jsonSchema, undefined)
  assert.equal(noCancel.result.jsonSchemaError, undefined)
  // A parameter without any JSON Schema surfaces its error instead of a projection.
  assert.equal(info.descriptors[1].input({}).jsonSchemaError, 'custom schema error')
  assert.equal(info.descriptors[1].input({}).jsonSchema, undefined)
})

test('isTypertRemoteMethod rejects descriptors that are not direct strict calls', () => {
  const descriptor = infoFor({ 'demo/run': method() }).descriptors[0]
  assert.equal(isTypertRemoteMethod({ ...descriptor, invocation: { kind: 'event' } }), false)
  assert.equal(isTypertRemoteMethod({ ...descriptor, result: { ...descriptor.result, mode: 'loose' } }), false)
  const { input: _input, ...withoutInput } = descriptor
  assert.equal(isTypertRemoteMethod(withoutInput), false)
  const { invoke: _invoke, ...withoutInvoke } = descriptor
  assert.equal(isTypertRemoteMethod(withoutInvoke), false)
})