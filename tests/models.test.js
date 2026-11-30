import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { useModelCatalog } from '../src/client/settings/models.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { act } = TestRenderer
const h = React.createElement

function Probe({ listModels, onState }) {
  onState(useModelCatalog(listModels))
  return null
}

async function mount(listModels) {
  const states = []
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(h(Probe, { listModels, onState: state => states.push(state) }))
    await Promise.resolve()
  })
  return { renderer, latest: () => states[states.length - 1] }
}

const routes = [{ provider: 'p', providerName: 'P', model: 'm', name: 'M', reasoningEfforts: [] }]

test('model catalog loads routes, reports refusals, and retries after an error', async () => {
  let attempt = 0
  const listModels = async () => {
    attempt += 1
    return attempt === 1 ? { ok: false } : { ok: true, value: { routes } }
  }
  const { renderer, latest } = await mount(listModels)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(latest().models.status, 'error')
  assert.deepEqual(latest().models.routes, [])

  await act(async () => {
    await latest().loadModels()
  })
  assert.equal(latest().models.status, 'ready')
  assert.deepEqual(latest().models.routes, routes)
  await act(async () => { renderer.unmount() })
})

test('model catalog surfaces thrown failures and aborts on unmount', async () => {
  let signal
  const failing = async (_request, _received) => { throw new Error('down') }
  const failed = await mount(failing)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(failed.latest().models.status, 'error')
  await act(async () => { failed.renderer.unmount() })

  const pending = (_request, received) => {
    signal = received
    return new Promise(() => {})
  }
  const mounted = await mount(pending)
  assert.equal(mounted.latest().models.status, 'loading')
  await act(async () => { mounted.renderer.unmount() })
  assert.equal(signal.aborted, true)
})