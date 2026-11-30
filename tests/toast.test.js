import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { Toast } from '../src/client/composer/toast.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// react-test-renderer portals into document.body.
const originalDocument = globalThis.document
globalThis.document = { body: { nodeType: 1, children: [] } }

const { act } = TestRenderer
const h = React.createElement

test('toast auto-dismisses unless paused, and renders nothing when empty', async () => {
  let closed = 0
  let paused = null
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(h(Toast, {
      toast: { kind: 'success', text: 'Applied' },
      paused: false,
      onClose: () => { closed += 1 },
      onPauseChange: value => { paused = value },
      durationMs: 5,
    }))
  })
  const node = renderer.root.findByProps({ role: 'status' })
  assert.equal(node.props['aria-atomic'], true)
  assert.equal(node.props.className, 'dsh-pe-toast dsh-pe-toast-success')
  await new Promise(resolve => setTimeout(resolve, 20))
  await act(async () => {})
  assert.equal(closed, 1)

  // Hovering pauses the timer; leaving the surface resumes it.
  await act(async () => { node.props.onMouseEnter() })
  assert.equal(paused, true)
  await act(async () => { node.props.onMouseLeave() })
  assert.equal(paused, false)
  // Focus inside the toast pauses the timer; focus leaving the toast resumes it.
  await act(async () => { node.props.onFocusCapture() })
  assert.equal(paused, true)
  await act(async () => { node.props.onBlurCapture({ currentTarget: { contains: () => true }, relatedTarget: {} }) })
  assert.equal(paused, true)
  await act(async () => { node.props.onBlurCapture({ currentTarget: { contains: () => false }, relatedTarget: {} }) })
  assert.equal(paused, false)
  await act(async () => { renderer.unmount() })

  await act(async () => {
    renderer = TestRenderer.create(h(Toast, { toast: null, paused: false, onClose: () => {}, onPauseChange: () => {} }))
  })
  assert.equal(renderer.root.findAll(node2 => node2.props?.role === 'status').length, 0)
  await act(async () => { renderer.unmount() })
})

test('an explicit error kind renders as an alert', async () => {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(h(Toast, { toast: { text: 'failed' }, paused: true, onClose: () => {}, onPauseChange: () => {} }))
  })
  const alert = renderer.root.findByProps({ role: 'alert' })
  assert.equal(alert.props.className, 'dsh-pe-toast dsh-pe-toast-error')
  await act(async () => { renderer.unmount() })
})

test.after(() => {
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
})