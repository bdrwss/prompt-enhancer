import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import { EnhancePromptButton } from '../src/client/composer/button.js'
import { zh } from '../src/client/locale.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// react-test-renderer renders portals inline but commits them through the
// portal container's `children` array and requires a valid nodeType.
if (globalThis.document === undefined) globalThis.document = { body: { nodeType: 1, children: [] } }
if (globalThis.document.getElementById === undefined) {
  globalThis.document.getElementById = () => ({ getBoundingClientRect: () => ({ width: 80, height: 28 }) })
}
if (globalThis.window === undefined) {
  globalThis.window = {
    innerWidth: 1024,
    listeners: new Map(),
    addEventListener(type, listener) { this.listeners.set(type, listener) },
    removeEventListener(type) { this.listeners.delete(type) },
  }
}

const { act } = TestRenderer
const t = key => zh[key] ?? key

function createHarness({ draft = '请改进这句话', sessionId = 's1' } = {}) {
  const state = {
    sessionId,
    input: { draft, draftRev: 1, phase: 'plain', claim: undefined, occurrences: [] },
    removed: false,
  }
  const actions = {
    insertText(text, { start, end }) {
      state.input.draft = state.input.draft.slice(0, start) + text + state.input.draft.slice(end)
      state.input.draftRev += 1
      return true
    },
    captureInsertion() { return { draftRev: state.input.draftRev } },
    persistDraft() {},
  }
  const listeners = new Set()
  // useSyncExternalStore requires a stable snapshot reference; reusing one
  // object mirrors the real ConfigForm.
  const snapshot = { value: { activeProfile: 'default' } }
  const profileForm = {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
  return { state, actions, profileForm, snapshot }
}

function renderButton({ harness, enhance, useContextMenu }) {
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(EnhancePromptButton, {
      sessionId: harness.state.sessionId,
      useSession: select => select(harness.state),
      useInput: select => select(harness.state.input),
      inputActions: harness.actions,
      enhance,
      profileForm: harness.profileForm,
      useContextMenu: useContextMenu ?? (() => ({ getTriggerProps: () => () => ({}) })),
      t,
    }))
  })
  return { renderer }
}

function findToast(root) {
  return root.findAll(node => typeof node.type === 'string' && String(node.props?.className ?? '').includes('dsh-pe-toast'))
}

function findMainButton(root) {
  return root.findAllByType('button')
    .find(button => String(button.props?.className ?? '').split(/\s+/)[0] === 'dsh-pe-button')
}

test('the sparkle renders only while the draft has editable text', async () => {
  const visible = await renderButton({
    harness: createHarness(),
    enhance: async () => ({ ok: true, value: { text: 'x' } }),
  })
  assert.equal(visible.renderer.root.findAll(node => node.type === 'button').length, 1)
  await act(async () => { visible.renderer.unmount() })

  const hidden = await renderButton({
    harness: createHarness({ draft: '' }),
    enhance: async () => ({ ok: true, value: { text: 'x' } }),
  })
  assert.equal(hidden.renderer.root.findAll(node => node.type === 'button').length, 0)
  await act(async () => { hidden.renderer.unmount() })
})

test('a successful enhancement applies the draft and shows a success toast with the undo button', async () => {
  const harness = createHarness()
  const calls = []
  const enhance = async request => {
    calls.push(request)
    return { ok: true, value: { text: '改进后的内容' } }
  }
  const { renderer } = await renderButton({ harness, enhance })

  await act(async () => {
    findMainButton(renderer.root).props.onClick()
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].prompt, '请改进这句话')
  assert.equal(calls[0].sessionId, 's1')
  assert.equal(harness.state.input.draft, '改进后的内容')
  assert.equal(harness.actions, harness.actions)

  // Success toast, undo affordance, and the button's undo styling.
  const toast = renderer.root.findAll(node => node.props?.role === 'status')
  assert.ok(toast.length >= 1)
  const successToast = toast.find(node => String(node.props.className).includes('dsh-pe-toast-success'))
  assert.ok(successToast)
  assert.match(textOf(successToast), new RegExp(t('applied')))
  const button = findMainButton(renderer.root)
  assert.equal(button.props['aria-label'], t('undo'))
  assert.ok(String(button.props.className).includes('dsh-pe-button--undo'))

  // The stylesheet drives the new state colors from theme tokens.
  const styles = textOf(renderer.root.findByType('style'))
  assert.ok(styles.includes('.dsh-pe-button--undo{color:var(--dsw-alias-state-success-primary)}'))
  assert.ok(styles.includes('.dsh-pe-toast-success .dsh-pe-toast-icon{color:var(--dsw-alias-state-success-primary)}'))
  // The toast is buttonless: it expires by itself.
  assert.equal(styles.includes('.dsh-pe-toast-close'), false)
  await act(async () => { renderer.unmount() })
})

test('undo restores the original draft and clears the success toast', async () => {
  const harness = createHarness()
  const { renderer } = await renderButton({
    harness,
    enhance: async () => ({ ok: true, value: { text: '改进后的内容' } }),
  })
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  assert.equal(harness.state.input.draft, '改进后的内容')
  const successToast = renderer.root.findAll(node => String(node.props?.className ?? '').includes('dsh-pe-toast-success'))
  assert.equal(successToast.length, 1)
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  assert.equal(harness.state.input.draft, '请改进这句话')
  // The success toast promised an undo entry that no longer exists.
  assert.equal(renderer.root.findAll(node => String(node.props?.className ?? '').includes('dsh-pe-toast-success')).length, 0)
  await act(async () => { renderer.unmount() })
})

test('a business error maps to a stable key and renders an error toast', async () => {
  const { renderer } = await renderButton({
    harness: createHarness(),
    enhance: async () => ({ ok: false, error: { code: 'promptEnhancer/timeout' } }),
  })
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  const errorToast = renderer.root.findAll(node => node.props?.role === 'alert')
    .find(node => String(node.props.className).includes('dsh-pe-toast-error'))
  assert.ok(errorToast)
  assert.match(textOf(errorToast), new RegExp(t('error.timeout')))
  assert.equal(findMainButton(renderer.root).props['aria-label'], t('enhance'))
  await act(async () => { renderer.unmount() })
})

test('a rejected request surfaces the generic failure key without provider details', async () => {
  const { renderer } = await renderButton({
    harness: createHarness(),
    enhance: async () => { throw new Error('AUTH') },
  })
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  const toast = findToast(renderer.root)[0]
  assert.match(textOf(toast), new RegExp(t('error.failed')))
  await act(async () => { renderer.unmount() })
})

test('clicking while busy aborts the in-flight request', async () => {
  const harness = createHarness()
  let aborted = false
  const enhance = (_request, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      aborted = true
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })
  const { renderer } = await renderButton({ harness, enhance })
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  assert.equal(findMainButton(renderer.root).props['aria-label'], t('cancel'))
  assert.ok(String(findMainButton(renderer.root).props.className).includes('dsh-pe-button--busy'))
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  assert.equal(aborted, true)
  assert.equal(findMainButton(renderer.root).props['aria-label'], t('enhance'))
  // Cancelling reports itself instead of failing silently.
  const infoToast = renderer.root.findAll(node => String(node.props?.className ?? '').includes('dsh-pe-toast-info'))
  assert.equal(infoToast.length, 1)
  assert.match(textOf(infoToast[0]), new RegExp(t('cancelled')))
  await act(async () => { renderer.unmount() })
})

test('the composer button shows a delayed tooltip and hides it on scroll', async () => {
  const { renderer } = await renderButton({
    harness: createHarness(),
    enhance: async () => ({ ok: true, value: { text: 'x' } }),
  })
  const button = () => findMainButton(renderer.root)
  const rect = { left: 100, top: 50, bottom: 70, width: 20, height: 20 }
  await act(async () => {
    button().props.onFocus({ currentTarget: { getBoundingClientRect: () => rect } })
  })
  assert.equal(renderer.root.findAll(node => node.props?.role === 'tooltip').length, 1)
  // A scroll under the anchor hides the stale tooltip.
  await act(async () => { globalThis.window.listeners.get('scroll')() })
  assert.equal(renderer.root.findAll(node => node.props?.role === 'tooltip').length, 0)
  // Hover opens it after the 400ms delay, and leaving hides it again.
  await act(async () => {
    button().props.onMouseEnter({ currentTarget: { getBoundingClientRect: () => rect } })
    await new Promise(resolve => setTimeout(resolve, 450))
  })
  assert.equal(renderer.root.findAll(node => node.props?.role === 'tooltip').length, 1)
  await act(async () => { button().props.onMouseLeave() })
  assert.equal(renderer.root.findAll(node => node.props?.role === 'tooltip').length, 0)
  await act(async () => { renderer.unmount() })
})

test('the context menu target resolves the current profile at gesture time', async () => {
  let resolveTarget
  const useContextMenu = () => ({
    getTriggerProps(resolver) {
      resolveTarget = resolver
      return () => ({})
    },
  })
  const harness = createHarness()
  harness.snapshot.value = { activeProfile: 'custom-1' }
  const { renderer } = await renderButton({
    harness,
    enhance: async () => ({ ok: true, value: { text: 'x' } }),
    useContextMenu,
  })
  assert.deepEqual(resolveTarget(), { kind: 'prompt-enhancer.button', value: { profileId: 'custom-1' } })
  await act(async () => { renderer.unmount() })
})

test('a refused write-back reports a conflict instead of claiming success', async () => {
  const harness = createHarness()
  harness.actions.insertText = () => false
  const { renderer } = await renderButton({
    harness,
    enhance: async () => ({ ok: true, value: { text: '改进后的内容' } }),
  })
  await act(async () => { findMainButton(renderer.root).props.onClick() })
  assert.match(textOf(findToast(renderer.root)[0]), new RegExp(t('conflict')))
  await act(async () => { renderer.unmount() })
})

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}
