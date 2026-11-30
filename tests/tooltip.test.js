import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { Tooltip, tooltipLayout } from '../src/client/composer/tooltip.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// The tooltip portals into document.body and measures the rendered node by id.
const originalDocument = globalThis.document
const originalWindow = globalThis.window
globalThis.document = {
  body: { nodeType: 1, children: [] },
  getElementById: id => (id === 'tooltip-1'
    ? { getBoundingClientRect: () => ({ width: 80, height: 28 }) }
    : null),
}
globalThis.window = { innerWidth: 1024 }

const { act } = TestRenderer
const h = React.createElement

test('tooltip keeps its default above-anchor layout when there is room', () => {
  const layout = tooltipLayout({ left: 500, top: 400, bottom: 420 }, { width: 80, height: 28 }, 1024)
  assert.deepEqual(layout, {
    below: false,
    left: 500,
    top: 400,
    transform: 'translate(-50%, -100%)',
  })
})

test('tooltip flips below near the top edge and clamps to the viewport margins', () => {
  const layout = tooltipLayout({ left: 2000, top: 10, bottom: 30 }, { width: 80, height: 28 }, 1024)
  assert.deepEqual(layout, {
    below: true,
    left: 976,
    top: 38,
    transform: 'translate(-50%, 0)',
  })
  // The left margin wins for an anchor pinned to the left edge.
  assert.equal(tooltipLayout({ left: 0, top: 400, bottom: 420 }, { width: 80, height: 28 }, 1024).left, 48)
})

test('tooltip applies the measured layout and renders nothing without a position', async () => {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(h(Tooltip, {
      label: 'Enhance prompt',
      position: { left: 500, top: 400, bottom: 420 },
      id: 'tooltip-1',
    }))
  })
  const tooltip = renderer.root.findByProps({ role: 'tooltip' })
  assert.equal(tooltip.props.id, 'tooltip-1')
  assert.equal(tooltip.props.className, 'dsh-pe-tooltip dsh-pe-tooltip--above')
  assert.equal(tooltip.props.style.visibility, 'visible')
  assert.equal(tooltip.props.style.top, 400)
  assert.equal(tooltip.props.style.left, 500)
  assert.equal(tooltip.props.style.transform, 'translate(-50%, -100%)')
  await act(async () => { renderer.unmount() })

  // An unknown id leaves the tooltip in its hidden initial state.
  await act(async () => {
    renderer = TestRenderer.create(h(Tooltip, { label: 'x', position: { left: 10, top: 10, bottom: 20 }, id: 'missing' }))
  })
  assert.equal(renderer.root.findByProps({ role: 'tooltip' }).props.style.visibility, 'hidden')
  await act(async () => { renderer.unmount() })

  await act(async () => {
    renderer = TestRenderer.create(h(Tooltip, { label: 'x', position: null, id: 'tooltip-2' }))
  })
  assert.equal(renderer.root.findAll(node => node.props?.role === 'tooltip').length, 0)
  await act(async () => { renderer.unmount() })
})

test.after(() => {
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
})