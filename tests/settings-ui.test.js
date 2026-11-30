import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import {
  createProfileDraftStore, createSettingsNavigation, ProfileSettingsPage, PromptSettingsRow,
  registerPromptSettings, settingsZh,
} from '../src/settings-page.js'
import { SYSTEM_PROMPT } from '../src/profiles.js'
import { serializeProfiles } from '../src/client/settings/transfer.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { act } = TestRenderer
const t = key => settingsZh[key] ?? key

const routes = [{
  provider: 'provider-a', providerName: 'Provider A', model: 'model-a', name: 'Model A',
  reasoningEfforts: [{ id: 'off', name: 'Off' }, { id: 'max', name: 'Maximum' }],
}, {
  provider: 'provider-b', providerName: 'Provider B', model: 'model-b', name: 'Model B',
  reasoningEfforts: [],
}]

const precise = {
  id: 'custom-1', name: 'Precise', provider: 'provider-a', model: 'model-a',
  temperature: 0, reasoningEffort: 'max', prompt: 'Precise custom prompt',
}

function createForm(initial, { status = 'ready', writable = true } = {}) {
  const source = structuredClone(initial)
  let snapshot = {
    status, value: status === 'ready' ? structuredClone(source) : undefined,
    base: undefined, user: undefined, revision: 1, writable,
  }
  const listeners = new Set()
  const emit = () => { for (const listener of [...listeners]) listener() }
  const mutations = []
  return {
    mutations,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async mutate(operations) {
      mutations.push(structuredClone(operations))
      const value = structuredClone(snapshot.value ?? source)
      if (snapshot.value === undefined) Object.assign(value, structuredClone(source))
      for (const operation of operations) {
        assert.equal(operation.op, 'set')
        value[operation.path[0]] = structuredClone(operation.value)
      }
      snapshot = { ...snapshot, status: 'ready', value, revision: snapshot.revision + 1 }
      emit()
      return true
    },
  }
}

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}

function findButton(root, label) {
  const buttons = root.findAllByType('button')
  const button = buttons.find(candidate => textOf(candidate) === label)
  assert.ok(button, `missing button: ${label}; present: ${buttons.map(textOf).join(' | ')}`)
  return button
}

/** Icon buttons carry their name on aria-label rather than as text content. */
function findButtonByLabel(root, label) {
  const button = queryButtonByLabel(root, label)
  assert.ok(button, `missing button: ${label}; labels: ${root.findAllByType('button').map(b => b.props['aria-label'] ?? textOf(b)).join(' | ')}`)
  return button
}

function queryButtonByLabel(root, label) {
  return root.findAllByType('button').find(candidate => candidate.props['aria-label'] === label) ?? null
}

function findProfileSelect(root) {
  return root.findByProps({ id: 'dsh-pe-profile-select' })
}

function findAddButton(root) {
  return root.findByProps({ id: 'dsh-pe-add-profile' })
}

/** The header edit (details / collapse) toggle is an icon button, so it is located by id. */
function findEditButton(root) {
  return root.findByProps({ id: 'dsh-pe-edit-profile' })
}

async function selectProfile(root, value) {
  await act(async () => {
    findProfileSelect(root).props.onChange({ target: { value } })
  })
}

async function openDetails(root) {
  await act(async () => {
    findEditButton(root).props.onClick()
  })
}

const mountedRenderers = new Set()

afterEach(async () => {
  for (const renderer of [...mountedRenderers]) {
    mountedRenderers.delete(renderer)
    await act(async () => {
      try { renderer.unmount() } catch {}
    })
  }
})

async function renderPage({ value, navigation, listModels, createNodeMock, draftStore, form: providedForm, preview } = {}) {
  const form = providedForm ?? createForm(value ?? { activeProfile: 'default', profiles: [precise] })
  const drafts = draftStore ?? createProfileDraftStore()
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(ProfileSettingsPage, {
      form,
      navigation: navigation ?? createSettingsNavigation(),
      listModels: listModels ?? (async () => ({ ok: true, value: { routes } })),
      draftStore: drafts,
      preview: preview ?? (async () => ({ ok: true, value: { text: 'Preview result' } })),
      t,
    }), createNodeMock === undefined ? undefined : { createNodeMock })
    await Promise.resolve()
  })
  mountedRenderers.add(renderer)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  return { renderer, form, draftStore: drafts }
}

test('panel header merges profile selection and + button without duplicate status badges', async () => {
  const profile001 = { ...precise, name: '001' }
  const { renderer } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [profile001] },
  })
  const select = findProfileSelect(renderer.root)
  const addButton = findAddButton(renderer.root)
  assert.equal(select.props.value, 'custom-1')
  assert.deepEqual(
    select.findAllByType('option').map(opt => [opt.props.value, textOf(opt)]),
    [['default', t('defaultProfile')], ['custom-1', '001']],
  )
  assert.equal(addButton.props['aria-label'], t('addProfile'))
  assert.equal(addButton.props.title, t('addProfile'))
  assert.equal(addButton.props.disabled, false)

  // Redundant chips, active summary pill, and editor header are gone.
  for (const removedClass of ['dsh-pe-active-summary', 'dsh-pe-profile-list', 'dsh-pe-profile-chip', 'dsh-pe-editor-head']) {
    assert.equal(renderer.root.findAll(node => node.props?.className?.includes(removedClass)).length, 0)
  }
  const pageText = textOf(renderer.root)
  for (const duplicate of ['当前生效', '当前使用', '使用此档位', '保存并使用']) {
    assert.equal(pageText.includes(duplicate), false, `unexpected duplicate status label: ${duplicate}`)
  }

  // Profile editor is collapsed by default; the header edit icon sits left of Delete and right of the select.
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.props?.id === 'dsh-pe-profile-name').length, 0)
  const summaryParagraph = renderer.root.findAllByType('p').find(p => textOf(p).includes(t('profileSummary')))
  assert.ok(summaryParagraph)
  assert.equal(textOf(summaryParagraph), t('profileSummary'))
  assert.equal(summaryParagraph.findAllByType('button').length, 0)
  const styles = textOf(renderer.root.findByType('style'))
  // The header renders the flat plugin mark inside a light rounded tile (same style as the plugin list).
  assert.ok(styles.includes('.dsh-pe-header-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:1px solid var(--dsw-alias-border-l2);border-radius:11px;'))
  const headerTile = renderer.root.findAll(node => node.props?.className === 'dsh-pe-header-icon')[0]
  assert.ok(headerTile, 'settings header renders the icon tile')
  const headerMark = headerTile.findAllByType('svg')[0]
  assert.ok(headerMark, 'header tile holds the flat SVG mark')
  assert.equal(headerMark.props.viewBox, '0 0 36 36')
  assert.equal(headerMark.findAllByType('rect').length, 4)

  // Header order is select → edit → delete → + (the pill buttons carry ids, the icon-only delete carries an aria-label).
  const controls = renderer.root.findByProps({ className: 'dsh-pe-panel-controls' })
  const headerButtons = controls.findAllByType('button').map(b => b.props.id ?? b.props['aria-label'] ?? textOf(b))
  assert.deepEqual(headerButtons, ['dsh-pe-export-profiles', 'dsh-pe-import-profiles', 'dsh-pe-edit-profile', t('deleteProfile'), 'dsh-pe-add-profile', 'dsh-pe-preview-toggle'])
  const detailsButton = findEditButton(renderer.root)
  assert.equal(detailsButton.props.className, 'dsh-pe-icon-btn')
  assert.equal(detailsButton.props['aria-label'], t('details'))
  assert.equal(detailsButton.props.title, t('details'))
  assert.equal(detailsButton.props['aria-expanded'], false)
  assert.equal(detailsButton.props['aria-controls'], 'dsh-pe-profile-editor')
  assert.equal(textOf(detailsButton), '')

  // Clicking the edit icon expands the editor and relabels it as "收起".
  await openDetails(renderer.root)
  assert.equal(queryButtonByLabel(renderer.root, t('details')), null)
  const collapseButton = findEditButton(renderer.root)
  assert.equal(collapseButton.props['aria-label'], t('collapseDetails'))
  assert.equal(collapseButton.props['aria-expanded'], true)
  assert.equal(collapseButton.props['aria-controls'], 'dsh-pe-profile-editor')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 1)

  // Unmodified saved custom profile hides Save and Discard; Delete now lives in the panel header
  // next to the select and + button, available without expanding the editor.
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('cancelCreate')), null)
  const headerDelete = findButtonByLabel(renderer.root, t('deleteProfile'))
  assert.ok(headerDelete)
  assert.equal(headerDelete.props.className.includes('dsh-pe-icon-btn-danger'), true)
  assert.equal(headerDelete.props.disabled, false)
  assert.equal(textOf(renderer.root).includes(t('unsaved')), false)
  assert.ok(styles.includes('.dsh-pe-actions{display:flex;align-items:center;justify-content:flex-end;'))
  assert.ok(styles.includes('.dsh-pe-btn-danger{border-color:var(--dsw-alias-state-error-primary,#dc2626);background:var(--dsw-alias-state-error-primary,#dc2626);color:#fff;'))
  assert.ok(styles.includes('.dsh-pe-btn-danger:hover:not(:disabled){'))
  assert.ok(styles.includes('.dsh-pe-btn-danger:active:not(:disabled){'))
  assert.equal(
    renderer.root.findAll(node => node.props?.className?.includes('dsh-pe-actions-note')).length,
    0,
  )
})

test('collapsed panel shows titled summary rows for the selected profile that follow switches and saves', async () => {
  const second = {
    ...precise, id: 'custom-2', name: 'Creative', provider: 'provider-b', model: 'model-b',
    temperature: 1.4, reasoningEffort: '', prompt: 'Second custom prompt',
  }
  const { renderer } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise, second] },
  })
  const summaryOf = () => renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary')[0]
  const rowsOf = root => root
    .findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-pe-summary-row'))
    .map(node => ({
      key: node.props['data-line'],
      label: textOf(node.findAllByProps({ className: 'dsh-pe-summary-label' })[0]),
      value: textOf(node.findAllByProps({ className: 'dsh-pe-summary-value' })[0]),
    }))

  // Collapsed: each field renders its own title followed by the value.
  const summary = summaryOf()
  assert.ok(summary, 'summary card renders while the editor is collapsed')
  assert.deepEqual(rowsOf(summary), [
    { key: 'model', label: t('summaryModelLabel'), value: 'Model A · Provider A' },
    { key: 'temperature', label: t('temperature'), value: '0' },
    { key: 'reasoning', label: t('reasoning'), value: 'Maximum' },
    { key: 'prompt', label: t('prompt'), value: 'Precise custom prompt' },
  ])

  // Expanded: the editor replaces the summary.
  await openDetails(renderer.root)
  assert.equal(summaryOf(), undefined)
  await act(async () => { findButtonByLabel(renderer.root, t('collapseDetails')).props.onClick() })

  // Switching the profile refreshes the summary at once.
  await selectProfile(renderer.root, 'custom-2')
  assert.deepEqual(rowsOf(summaryOf()).map(row => row.value), [
    'Model B · Provider B',
    '1.4',
    t('reasoningDefault'),
    'Second custom prompt',
  ])

  // Saving an edit collapses the editor automatically and the summary shows the new value.
  await openDetails(renderer.root)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.onChange({ target: { value: '1.8' } })
  })
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(rowsOf(summaryOf())[1].value, '1.8')

  // The prompt value shows the complete prompt with its original line structure.
  const multiline = '第一行要求\n\n  缩进的一行\n最后一行'
  const multiPage = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [{ ...precise, prompt: multiline }] },
  })
  const multiSummary = multiPage.renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary')[0]
  const promptRow = multiSummary.findAll(node => node.props?.['data-line'] === 'prompt')[0]
  assert.equal(textOf(promptRow.findAllByProps({ className: 'dsh-pe-summary-value' })[0]), multiline)
  assert.equal(promptRow.props.className.includes('dsh-pe-summary-prompt'), true)

  // Long prompts are shown in full, never truncated.
  const longPrompt = 'x'.repeat(400)
  const longPage = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [{ ...precise, prompt: longPrompt }] },
  })
  const longSummary = longPage.renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary')[0]
  assert.equal(rowsOf(longSummary)[3].value, longPrompt)
})

test('collapsed panel summarises the built-in default profile with titled rows', async () => {
  const { renderer } = await renderPage({
    value: { activeProfile: 'default', profiles: [precise] },
  })
  const summary = renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary')[0]
  assert.ok(summary)
  const rows = summary
    .findAll(node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-pe-summary-row'))
    .map(node => ({
      label: textOf(node.findAllByProps({ className: 'dsh-pe-summary-label' })[0]),
      value: textOf(node.findAllByProps({ className: 'dsh-pe-summary-value' })[0]),
    }))
  assert.deepEqual(rows, [
    { label: t('summaryModelLabel'), value: t('defaultModel') },
    { label: t('temperature'), value: t('defaultTemperature') },
    { label: t('reasoning'), value: t('defaultReasoning') },
    { label: t('prompt'), value: t('defaultPrompt') },
  ])
})

test('default profile starts collapsed behind the header edit icon and toggles DefaultEditor with it', async () => {
  const { renderer } = await renderPage({
    value: { activeProfile: 'default', profiles: [precise] },
  })
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary').length, 1)
  // The collapsed summary is plain lines, not the editor's readonly grid.
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-readonly').length, 0)
  // The default profile can be edited (viewed) but never deleted, so Delete is absent from the header.
  const controls = renderer.root.findByProps({ className: 'dsh-pe-panel-controls' })
  assert.deepEqual(controls.findAllByType('button').map(b => b.props.id ?? textOf(b)), ['dsh-pe-export-profiles', 'dsh-pe-import-profiles', 'dsh-pe-edit-profile', 'dsh-pe-add-profile', 'dsh-pe-preview-toggle'])
  const detailsButton = findEditButton(renderer.root)
  assert.equal(detailsButton.props['aria-label'], t('details'))
  assert.equal(detailsButton.props['aria-expanded'], false)
  assert.equal(detailsButton.props['aria-controls'], 'dsh-pe-profile-editor')

  await openDetails(renderer.root)
  assert.equal(queryButtonByLabel(renderer.root, t('details')), null)
  const collapseButton = findEditButton(renderer.root)
  assert.equal(collapseButton.props['aria-label'], t('collapseDetails'))
  assert.equal(collapseButton.props['aria-expanded'], true)
  const editor = renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor')
  assert.equal(editor.length, 1)
  assert.equal(editor[0].props.id, 'dsh-pe-profile-editor')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-readonly').length, 1)
  assert.ok(textOf(renderer.root).includes(t('defaultModel')))
  assert.ok(textOf(renderer.root).includes(t('defaultPromptNote')))
  await act(async () => { findButton(renderer.root, t('showPrompt')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 1)

  // Clicking the icon again collapses the editor and prompt box and relabels it as "详情".
  await act(async () => { findButtonByLabel(renderer.root, t('collapseDetails')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.equal(queryButtonByLabel(renderer.root, t('collapseDetails')), null)
  const restoredDetails = findEditButton(renderer.root)
  assert.equal(restoredDetails.props['aria-label'], t('details'))
  assert.equal(restoredDetails.props['aria-expanded'], false)

  // Re-expanding via "详情" starts with prompt collapsed and preserves expanded state across profile switches.
  await openDetails(renderer.root)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  await selectProfile(renderer.root, 'custom-1')
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')
  assert.ok(findButtonByLabel(renderer.root, t('collapseDetails')))

  // Clicking "收起" on an existing custom profile also collapses back to "详情".
  await act(async () => { findButtonByLabel(renderer.root, t('collapseDetails')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))
})

test('deep link opens the settings page collapsed behind the header edit icon on the active custom profile', async () => {
  const navigation = createSettingsNavigation()
  navigation.request = 1
  navigation.profileId = 'custom-1'
  const { renderer } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
    navigation,
  })
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  const detailsButton = findEditButton(renderer.root)
  assert.equal(detailsButton.props['aria-label'], t('details'))
  assert.equal(detailsButton.props['aria-expanded'], false)

  // Clicking the edit icon expands the active custom profile editor with prompt collapsed until toggled.
  await openDetails(renderer.root)
  assert.equal(queryButtonByLabel(renderer.root, t('details')), null)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  await act(async () => { findButton(renderer.root, t('showPrompt')).props.onClick() })
  const textarea = renderer.root.findAll(node => node.type === 'textarea')
  assert.equal(textarea.length, 1)
  assert.equal(textarea[0].props.value, 'Precise custom prompt')
  assert.equal(textarea[0].props.readOnly, undefined)
})

test('a deep-link request is consumed once, stays collapsed, and does not silently alter activeProfile', async () => {
  const navigation = createSettingsNavigation()
  navigation.request = 1
  navigation.profileId = 'custom-1'
  const form = createForm({ activeProfile: 'default', profiles: [precise] })
  const first = await renderPage({ form, navigation })
  assert.equal(findProfileSelect(first.renderer.root).props.value, 'default')
  assert.equal(form.getSnapshot().value.activeProfile, 'default')
  assert.equal(first.renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(first.renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(first.renderer.root, t('details')))
  assert.equal(navigation.handled, 1)
  await act(async () => { first.renderer.unmount() })
  const second = await renderPage({ form, navigation })
  assert.equal(second.renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(second.renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(second.renderer.root, t('details')))
  assert.equal(findProfileSelect(second.renderer.root).props.value, 'default')
})

test('a deep link arriving before settings load stays collapsed with details link after ready', async () => {
  const form = createForm({ activeProfile: 'custom-1', profiles: [precise] }, { status: 'loading' })
  const navigation = createSettingsNavigation()
  navigation.request = 1
  navigation.profileId = 'custom-1'
  const { renderer } = await renderPage({ form, navigation })
  await act(async () => {
    await form.mutate([{ op: 'set', path: ['profiles'], value: [precise] }])
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))

  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')
})

test('switching the top-right selector persists activeProfile and keeps current profile on refusal', async () => {
  const { renderer, form } = await renderPage()
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  assert.equal(renderer.root.findAll(node => node.props.id === 'dsh-pe-profile-name').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))

  await selectProfile(renderer.root, 'custom-1')
  assert.equal(form.getSnapshot().value.activeProfile, 'custom-1')
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  // Switching without clicking "详情" keeps details collapsed.
  assert.equal(renderer.root.findAll(node => node.props.id === 'dsh-pe-profile-name').length, 0)
  assert.ok(textOf(renderer.root).includes(t('activeSaved')))
  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')

  const originalMutate = form.mutate
  form.mutate = async () => false
  await selectProfile(renderer.root, 'default')
  assert.equal(form.getSnapshot().value.activeProfile, 'custom-1')
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.ok(renderer.root.findAll(node => node.props.role === 'alert').some(node => textOf(node).includes(t('activateFailed'))))

  form.mutate = originalMutate
  await selectProfile(renderer.root, 'default')
  assert.equal(form.getSnapshot().value.activeProfile, 'default')
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  assert.equal(renderer.root.findAll(node => node.props.id === 'dsh-pe-profile-name').length, 0)
})

test('status notices render standalone in the success color below the profile panel without flickering and auto-dismiss after 1s', async testCtx => {
  const { renderer, form } = await renderPage()
  const styles = textOf(renderer.root.findByType('style'))
  assert.ok(styles.includes('.dsh-pe-notice-ok{color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 78%,'))

  const pageChildren = () => renderer.root.findByProps({ className: 'dsh-pe-settings-page' }).children
    .filter(child => child.type === 'div')
    .map(child => child.props.className)

  assert.deepEqual(pageChildren(), ['dsh-pe-header', 'dsh-pe-panel'])

  testCtx.mock.timers.enable({ apis: ['setTimeout'] })
  await selectProfile(renderer.root, 'custom-1')
  assert.deepEqual(pageChildren(), ['dsh-pe-header', 'dsh-pe-panel', 'dsh-pe-notices'])
  const header = renderer.root.findByProps({ className: 'dsh-pe-header' })
  const panel = renderer.root.findByProps({ className: 'dsh-pe-panel' })
  const notices = renderer.root.findByProps({ className: 'dsh-pe-notices' })
  assert.equal(header.findAll(node => String(node.props?.className ?? '').includes('dsh-pe-notice')).length, 0)
  assert.equal(panel.findAll(node => String(node.props?.className ?? '').includes('dsh-pe-notice')).length, 0)
  assert.equal(textOf(notices), t('activeSaved'))

  // Still visible just before 1s; consecutive switch resets the 1s timer without flickering.
  await act(async () => { testCtx.mock.timers.tick(999) })
  assert.deepEqual(pageChildren(), ['dsh-pe-header', 'dsh-pe-panel', 'dsh-pe-notices'])
  assert.equal(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })), t('activeSaved'))

  const originalMutate = form.mutate
  let resolveSwitch
  form.mutate = ops => new Promise(resolve => {
    resolveSwitch = async accepted => {
      if (accepted) await originalMutate(ops)
      resolve(accepted)
    }
  })
  let pendingSwitch
  await act(async () => {
    pendingSwitch = findProfileSelect(renderer.root).props.onChange({ target: { value: 'default' } })
  })
  assert.deepEqual(pageChildren(), ['dsh-pe-header', 'dsh-pe-panel', 'dsh-pe-notices'])
  assert.equal(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })), t('activeSaved'))
  await act(async () => {
    await resolveSwitch(true)
    await pendingSwitch
  })
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  assert.equal(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })), t('activeSaved'))

  // Timer restarted on second switch: still shown at 999ms and dismissed at 1000ms.
  await act(async () => { testCtx.mock.timers.tick(999) })
  assert.equal(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })), t('activeSaved'))
  await act(async () => { testCtx.mock.timers.tick(1) })
  assert.deepEqual(pageChildren(), ['dsh-pe-header', 'dsh-pe-panel'])

  // Refused switch clears success notice and displays the error notice standalone below the panel.
  form.mutate = async () => false
  await selectProfile(renderer.root, 'custom-1')
  const errorNotices = renderer.root.findByProps({ className: 'dsh-pe-notices' })
  assert.equal(textOf(errorNotices).includes(t('activeSaved')), false)
  assert.ok(textOf(errorNotices).includes(t('activateFailed')))
})

test('clicking + opens an unsaved new-profile draft and saves atomically only when clicking Save', async () => {
  const { renderer, form } = await renderPage()
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  await act(async () => { findAddButton(renderer.root).props.onClick() })

  // Clicking + expands immediately without clicking "详情", switches to "收起", and does not persist yet.
  assert.equal(queryButtonByLabel(renderer.root, t('details')), null)
  assert.ok(findButtonByLabel(renderer.root, t('collapseDetails')))
  assert.equal(form.mutations.length, 0)
  assert.equal(form.getSnapshot().value.profiles.length, 1)
  assert.equal(form.getSnapshot().value.activeProfile, 'default')

  const select = findProfileSelect(renderer.root)
  assert.equal(select.props.value, '__dsh_pe_new_profile__')
  const defaultDraftName = `${t('customProfileName')} 1`
  assert.deepEqual(
    select.findAllByType('option').map(opt => [opt.props.value, textOf(opt)]),
    [
      ['default', t('defaultProfile')],
      ['custom-1', 'Precise'],
      ['__dsh_pe_new_profile__', `${defaultDraftName} · ${t('unsavedNew')}`],
    ],
  )
  const addButton = findAddButton(renderer.root)
  assert.equal(addButton.props.disabled, true)
  assert.equal(addButton.props.title, t('addProfilePending'))
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, defaultDraftName)
  const saveButton = findButtonByLabel(renderer.root, t('save'))
  const cancelButton = findButtonByLabel(renderer.root, t('cancelCreate'))
  assert.equal(saveButton.props.className, 'dsh-pe-icon-btn dsh-pe-icon-btn-primary')
  assert.equal(cancelButton.props.className, 'dsh-pe-icon-btn')
  const styles = textOf(renderer.root.findByType('style'))
  assert.ok(styles.includes('.dsh-pe-badge{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:32px;padding:5px 12px;'))
  assert.ok(styles.includes('.dsh-pe-actions .dsh-pe-badge{margin-right:auto}'))
  assert.ok(styles.includes('font-size:13px;line-height:20px;font-weight:500;white-space:nowrap}'))
  assert.ok(styles.includes('.dsh-pe-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 12px;'))
  assert.ok(styles.includes('.dsh-pe-btn-secondary{'))
  assert.ok(styles.includes('.dsh-pe-btn-secondary:hover:not(:disabled){'))
  assert.ok(styles.includes('.dsh-pe-btn-primary{border-color:transparent;background:linear-gradient(135deg,var(--dsw-alias-link,#2563eb),'))
  assert.ok(styles.includes('.dsh-pe-btn-primary:focus-visible{outline-color:var(--dsw-alias-link,#2563eb)}'))
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)

  // Clicking "收起" during new-profile creation collapses the editor without discarding the draft, and "详情" re-opens it.
  await act(async () => { findButtonByLabel(renderer.root, t('collapseDetails')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(findProfileSelect(renderer.root).props.value, '__dsh_pe_new_profile__')
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, defaultDraftName)
  assert.ok(findButtonByLabel(renderer.root, t('collapseDetails')))
  assert.equal(queryButtonByLabel(renderer.root, t('deleteProfile')), null)
  assert.ok(textOf(renderer.root).includes(t('unsavedNewBadge')))
  assert.equal(textOf(renderer.root).includes(t('deleteActiveNote')), false)

  // Editing the draft updates the temporary selector label in place.
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Fast draft' } })
  })
  assert.equal(
    textOf(findProfileSelect(renderer.root).findAllByType('option').at(-1)),
    `Fast draft · ${t('unsavedNew')}`,
  )

  // Clicking Save atomically writes profiles + activeProfile and returns to collapsed summary until "详情" is clicked.
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.equal(form.mutations.length, 1)
  assert.deepEqual(form.mutations[0].map(op => op.path[0]), ['profiles', 'activeProfile'])
  assert.equal(form.getSnapshot().value.profiles.length, 2)
  const created = form.getSnapshot().value.profiles[1]
  assert.equal(created.name, 'Fast draft')
  assert.equal(created.prompt, SYSTEM_PROMPT)
  assert.equal(form.getSnapshot().value.activeProfile, created.id)
  assert.equal(findProfileSelect(renderer.root).props.value, created.id)
  assert.ok(textOf(renderer.root).includes(t('profileCreated')))
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('cancelCreate')), null)
  assert.equal(findAddButton(renderer.root).props.disabled, false)
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)

  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Fast draft')
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.ok(findButtonByLabel(renderer.root, t('deleteProfile')))

  // Creating and saving a second profile while details were expanded also returns to collapsed with prompt closed.
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  await act(async () => { findButton(renderer.root, t('showPrompt')).props.onClick() })
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  await openDetails(renderer.root)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
})

test('editing an existing profile reveals Save and reverting, discarding, or saving hides it again', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  await openDetails(renderer.root)
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)

  // Typing a change reveals Save and Discard.
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Precise2' } })
  })
  assert.ok(findButtonByLabel(renderer.root, t('save')))
  assert.ok(findButtonByLabel(renderer.root, t('discard')))
  assert.ok(textOf(renderer.root).includes(t('unsaved')))

  // Manually reverting to the exact saved value hides Save and Discard again.
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Precise' } })
  })
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)
  assert.equal(textOf(renderer.root).includes(t('unsaved')), false)

  // Trailing whitespace keeps Save shown without swallowing the user's input; Discard collapses
  // back to the summary and restores the saved value.
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Precise ' } })
  })
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise ')
  assert.ok(findButtonByLabel(renderer.root, t('save')))
  await act(async () => { findButtonByLabel(renderer.root, t('discard')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)
  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')

  // Saving trimmed/numeric edits normalizes the values and collapses back to the summary.
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Precise ' } })
    renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.onChange({ target: { value: '0.70' } })
  })
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.value, '0.70')
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.equal(form.getSnapshot().value.profiles[0].name, 'Precise')
  assert.equal(form.getSnapshot().value.profiles[0].temperature, 0.7)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary').length, 1)
  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Precise')
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.value, '0.7')
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('discard')), null)
})

test('the save and discard actions render as icon buttons with accessible labels', async () => {
  const { renderer } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  await openDetails(renderer.root)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Changed' } })
  })

  const discardButton = findButtonByLabel(renderer.root, t('discard'))
  const saveButton = findButtonByLabel(renderer.root, t('save'))
  // Icon-only: no text content, the name lives on aria-label and title.
  assert.equal(textOf(discardButton), '')
  assert.equal(textOf(saveButton), '')
  assert.equal(discardButton.props.title, t('discard'))
  assert.equal(saveButton.props.title, t('save'))
  // Both use the icon-button shape, and save keeps primary emphasis.
  assert.equal(discardButton.props.className.includes('dsh-pe-icon-btn'), true)
  assert.equal(discardButton.props.className.includes('dsh-pe-icon-btn-primary'), false)
  assert.equal(saveButton.props.className.includes('dsh-pe-icon-btn'), true)
  assert.equal(saveButton.props.className.includes('dsh-pe-icon-btn-primary'), true)
  // Each renders exactly one SVG icon.
  assert.equal(discardButton.findAllByType('svg').length, 1)
  assert.equal(saveButton.findAllByType('svg').length, 1)
  // The badge keeps its text label next to the icons.
  assert.ok(textOf(renderer.root).includes(t('unsaved')))
})

test('discarding an edit collapses back to the summary and keeps the saved values', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  await openDetails(renderer.root)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Changed' } })
  })
  assert.ok(findButtonByLabel(renderer.root, t('save')))
  assert.ok(findButtonByLabel(renderer.root, t('discard')))

  await act(async () => { findButtonByLabel(renderer.root, t('discard')).props.onClick() })
  // Editor collapses, summary returns, and nothing was written.
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary').length, 1)
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(form.mutations.length, 0)
  const summary = renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary')[0]
  assert.equal(textOf(summary).includes('Precise'), true)
  assert.equal(textOf(summary).includes('Changed'), false)
})

test('canceling or switching away from a new-profile draft leaves saved profiles untouched', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  // Click + then Cancel: zero writes, returns to collapsed custom-1 with "详情" visible.
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  await act(async () => { findButtonByLabel(renderer.root, t('cancelCreate')).props.onClick() })
  assert.equal(form.mutations.length, 0)
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)

  // Even after expanding details first, clicking + then Cancel returns to the collapsed state.
  await openDetails(renderer.root)
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  await act(async () => { findButtonByLabel(renderer.root, t('cancelCreate')).props.onClick() })
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)

  // Click + then choose the already-active profile in the dropdown: exits creation without mutating.
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  await selectProfile(renderer.root, 'custom-1')
  assert.equal(form.mutations.length, 0)
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)

  // Click + then switch to another profile while mutate is refused: keeps pending draft and shows error.
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Unsaved draft' } })
  })
  const originalMutate = form.mutate
  form.mutate = async () => false
  await selectProfile(renderer.root, 'default')
  assert.equal(findProfileSelect(renderer.root).props.value, '__dsh_pe_new_profile__')
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Unsaved draft')
  assert.ok(renderer.root.findAll(node => node.props.role === 'alert').some(node => textOf(node).includes(t('activateFailed'))))

  // Once mutate succeeds, switching to default persists only activeProfile and drops the pending draft.
  form.mutate = originalMutate
  await selectProfile(renderer.root, 'default')
  assert.equal(form.mutations.length, 1)
  assert.deepEqual(form.mutations[0], [{ op: 'set', path: ['activeProfile'], value: 'default' }])
  assert.equal(form.getSnapshot().value.profiles.length, 1)
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
})

test('pending new-profile draft survives reopen, validates duplicate names, and survives save refusal', async () => {
  const form = createForm({ activeProfile: 'default', profiles: [precise] })
  const draftStore = createProfileDraftStore()
  const first = await renderPage({ form, draftStore })
  await act(async () => { findAddButton(first.renderer.root).props.onClick() })
  await act(async () => {
    first.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Drafted New' } })
  })

  // Close and reopen settings: pending new draft and Save/Cancel buttons must still be present.
  await act(async () => { first.renderer.unmount() })
  const second = await renderPage({ form, draftStore })
  assert.equal(findProfileSelect(second.renderer.root).props.value, '__dsh_pe_new_profile__')
  assert.equal(second.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Drafted New')
  assert.ok(findButtonByLabel(second.renderer.root, t('save')))
  assert.ok(findButtonByLabel(second.renderer.root, t('cancelCreate')))

  // Duplicate name disables Save and surfaces nameTaken alert.
  await act(async () => {
    second.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Precise' } })
  })
  assert.equal(findButtonByLabel(second.renderer.root, t('save')).props.disabled, true)
  assert.ok(second.renderer.root.findAll(node => node.props.role === 'alert').some(node => textOf(node).includes(t('nameTaken'))))

  // Refused save keeps pending draft and Save button visible.
  await act(async () => {
    second.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'Drafted New' } })
  })
  form.mutate = async () => false
  await act(async () => { findButtonByLabel(second.renderer.root, t('save')).props.onClick() })
  assert.equal(findProfileSelect(second.renderer.root).props.value, '__dsh_pe_new_profile__')
  assert.equal(second.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Drafted New')
  assert.ok(findButtonByLabel(second.renderer.root, t('save')))
  assert.ok(second.renderer.root.findAll(node => node.props.role === 'alert').some(node => textOf(node).includes(t('saveFailed'))))
})

test('saving a new profile after invalid activeProfile recovers to the newly created profile', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'missing-id', profiles: [precise] },
  })
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  assert.ok(findButtonByLabel(renderer.root, t('save')))
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.equal(form.getSnapshot().value.profiles.length, 2)
  assert.equal(form.getSnapshot().value.activeProfile, 'custom-2')
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-2')
  assert.equal(textOf(renderer.root).includes(t('invalidActive')), false)
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
})

test('saving a new profile recomputes its id if an external write claimed the initial id', async () => {
  const form = createForm({ activeProfile: 'default', profiles: [precise] })
  const { renderer } = await renderPage({ form })
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  // External write inserts custom-2 while the pending draft also initially targeted custom-2.
  const external = { ...precise, id: 'custom-2', name: 'External' }
  await act(async () => {
    await form.mutate([{ op: 'set', path: ['profiles'], value: [precise, external] }])
  })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: 'No Conflict' } })
  })
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  const savedProfiles = form.getSnapshot().value.profiles
  assert.deepEqual(savedProfiles.map(p => p.id), ['custom-1', 'custom-2', 'custom-3'])
  assert.equal(savedProfiles[2].name, 'No Conflict')
  assert.equal(form.getSnapshot().value.activeProfile, 'custom-3')
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
})

test('unsaved drafts survive switching profiles and reopening settings, and save updates selector label', async () => {
  const form = createForm({ activeProfile: 'custom-1', profiles: [precise] })
  const draftStore = createProfileDraftStore()
  const first = await renderPage({ form, draftStore })
  await openDetails(first.renderer.root)
  findButton(first.renderer.root, t('showPrompt')).props.onClick()
  await act(async () => {})
  await act(async () => {
    first.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({
      target: { value: 'Renamed' },
    })
    first.renderer.root.findAll(node => node.type === 'textarea')[0].props.onChange({
      target: { value: 'Draft typed but not saved' },
    })
  })
  assert.ok(textOf(first.renderer.root).includes(t('unsaved')))
  assert.deepEqual(
    findProfileSelect(first.renderer.root).findAllByType('option').map(opt => textOf(opt)),
    [t('defaultProfile'), 'Precise'],
  )

  // Switch away to default and back to custom-1: draft must remain intact.
  await selectProfile(first.renderer.root, 'default')
  assert.equal(findProfileSelect(first.renderer.root).props.value, 'default')
  await selectProfile(first.renderer.root, 'custom-1')
  assert.equal(first.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Renamed')
  assert.ok(textOf(first.renderer.root).includes(t('unsaved')))

  // Close and reopen settings page: starts collapsed until "详情" is clicked, and draft survives intact.
  await act(async () => { first.renderer.unmount() })
  const second = await renderPage({ form, draftStore })
  assert.equal(second.renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  await openDetails(second.renderer.root)
  assert.equal(second.renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.value, 'Renamed')
  assert.ok(textOf(second.renderer.root).includes(t('unsaved')))
  findButton(second.renderer.root, t('showPrompt')).props.onClick()
  await act(async () => {})
  assert.equal(
    second.renderer.root.findAll(node => node.type === 'textarea')[0].props.value,
    'Draft typed but not saved',
  )

  // Save updates persisted profile, clears dirty indicator, hides Save, and updates top-right selector option.
  await act(async () => { findButtonByLabel(second.renderer.root, t('save')).props.onClick() })
  assert.equal(form.getSnapshot().value.profiles[0].name, 'Renamed')
  assert.equal(form.getSnapshot().value.profiles[0].prompt, 'Draft typed but not saved')
  assert.equal(textOf(second.renderer.root).includes(t('unsaved')), false)
  assert.equal(queryButtonByLabel(second.renderer.root, t('save')), null)
  assert.equal(queryButtonByLabel(second.renderer.root, t('discard')), null)
  assert.deepEqual(
    findProfileSelect(second.renderer.root).findAllByType('option').map(opt => textOf(opt)),
    [t('defaultProfile'), 'Renamed'],
  )
})

test('a read-only settings document locks the selector, + button, and every custom field', async () => {
  const form = createForm({ activeProfile: 'custom-1', profiles: [precise] }, { writable: false })
  const { renderer } = await renderPage({ form })
  assert.equal(findProfileSelect(renderer.root).props.disabled, true)
  const addButton = findAddButton(renderer.root)
  assert.equal(addButton.props.disabled, true)
  assert.equal(addButton.props.title, t('readOnly'))
  // "详情" remains clickable in read-only mode so users can inspect locked fields.
  await openDetails(renderer.root)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.disabled, true)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-model' }).props.disabled, true)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.disabled, true)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-reasoning' }).props.disabled, true)
  assert.equal(queryButtonByLabel(renderer.root, t('save')), null)
  assert.equal(findButtonByLabel(renderer.root, t('deleteProfile')).props.disabled, true)

  // Even when a pending draft exists in a read-only document, Save is disabled while Cancel still exits creation.
  const draftStore = createProfileDraftStore()
  draftStore.pending = { ...precise, id: 'custom-2', name: 'ReadOnly Pending' }
  const pendingView = await renderPage({ form, draftStore })
  assert.equal(findButtonByLabel(pendingView.renderer.root, t('save')).props.disabled, true)
  assert.equal(findButtonByLabel(pendingView.renderer.root, t('cancelCreate')).props.disabled, false)
  await act(async () => { findButtonByLabel(pendingView.renderer.root, t('cancelCreate')).props.onClick() })
  assert.equal(findProfileSelect(pendingView.renderer.root).props.value, 'custom-1')
  assert.equal(queryButtonByLabel(pendingView.renderer.root, t('save')), null)
})

test('model catalog failure disables + button and provides a retry control', async () => {
  let attempt = 0
  const listModels = async () => {
    attempt += 1
    return attempt === 1 ? { ok: false } : { ok: true, value: { routes } }
  }
  const { renderer } = await renderPage({ listModels })
  const addButton = findAddButton(renderer.root)
  assert.equal(addButton.props.disabled, true)
  assert.equal(addButton.props.title, t('addProfileDisabled'))
  assert.ok(textOf(renderer.root).includes(t('modelsFailed')))
  await act(async () => { findButton(renderer.root, t('retryModels')).props.onClick() })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(findAddButton(renderer.root).props.disabled, false)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-model-status').length, 0)
})

test('model, temperature, reasoning, and prompt fields persist independently', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  await openDetails(renderer.root)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-model' }).props.onChange({
      target: { value: JSON.stringify(['provider-b', 'model-b']) },
    })
  })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-temperature' }).props.onChange({ target: { value: '1.2' } })
  })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-reasoning' }).props.onChange({ target: { value: '' } })
  })
  findButton(renderer.root, t('showPrompt')).props.onClick()
  await act(async () => {})
  await act(async () => {
    renderer.root.findAll(node => node.type === 'textarea')[0].props.onChange({
      target: { value: 'Independent custom prompt' },
    })
  })
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.deepEqual(form.getSnapshot().value.profiles[0], {
    id: 'custom-1', name: 'Precise', provider: 'provider-b', model: 'model-b',
    temperature: 1.2, reasoningEffort: '', prompt: 'Independent custom prompt',
  })
  assert.equal(textOf(renderer.root).includes(t('unsaved')), false)
})

test('the delete action renders as a danger icon button with a two-step confirm state', async () => {
  const { renderer } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  const idle = findButtonByLabel(renderer.root, t('deleteProfile'))
  assert.equal(textOf(idle), '')
  assert.equal(idle.props.className.includes('dsh-pe-icon-btn'), true)
  assert.equal(idle.props.className.includes('dsh-pe-icon-btn-danger'), true)
  assert.equal(idle.props.className.includes('dsh-pe-icon-btn-danger-confirm'), false)
  assert.equal(idle.findAllByType('svg').length, 1)

  // First click only arms the confirm state; the label and styling switch.
  await act(async () => { idle.props.onClick() })
  const armed = findButtonByLabel(renderer.root, t('confirmDelete'))
  assert.equal(armed.props.className.includes('dsh-pe-icon-btn-danger-confirm'), true)
  assert.equal(armed.props.title, t('confirmDelete'))
  // The profile still exists while the confirm is pending.
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
})

test('deleting the active custom profile atomically returns to the default', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  const deleteBtn = findButtonByLabel(renderer.root, t('deleteProfile'))
  assert.equal(deleteBtn.props.className.includes('dsh-pe-icon-btn-danger-confirm'), false)
  await act(async () => { deleteBtn.props.onClick() })
  const confirmBtn = findButtonByLabel(renderer.root, t('confirmDelete'))
  assert.equal(confirmBtn.props.className.includes('dsh-pe-icon-btn-danger-confirm'), true)
  await act(async () => { confirmBtn.props.onClick() })
  assert.deepEqual(form.getSnapshot().value.profiles, [])
  assert.equal(form.getSnapshot().value.activeProfile, 'default')
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  assert.ok(findButtonByLabel(renderer.root, t('details')))
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
})

test('a refused save keeps the edit and displays an error', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
  })
  await openDetails(renderer.root)
  form.mutate = async () => false
  findButton(renderer.root, t('showPrompt')).props.onClick()
  await act(async () => {})
  const textarea = renderer.root.findAll(node => node.type === 'textarea')[0]
  await act(async () => { textarea.props.onChange({ target: { value: 'Must remain here' } }) })
  await act(async () => { findButtonByLabel(renderer.root, t('save')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.type === 'textarea')[0].props.value, 'Must remain here')
  assert.ok(renderer.root.findAll(node => node.props.role === 'alert').some(node => textOf(node).includes(t('saveFailed'))))
})

test('an invalid activeProfile shows a disabled placeholder option and recovers upon selection', async () => {
  const { renderer, form } = await renderPage({
    value: { activeProfile: 'missing-id', profiles: [precise] },
  })
  const select = findProfileSelect(renderer.root)
  assert.equal(select.props.value, 'missing-id')
  const options = select.findAllByType('option')
  assert.equal(options[0].props.value, 'missing-id')
  assert.equal(options[0].props.disabled, true)
  assert.equal(textOf(options[0]), t('invalidActiveOption'))
  assert.ok(textOf(renderer.root).includes(t('invalidActive')))
  assert.ok(textOf(renderer.root).includes(t('invalidActiveHint')))
  assert.equal(queryButtonByLabel(renderer.root, t('details')), null)
  assert.equal(queryButtonByLabel(renderer.root, t('collapseDetails')), null)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-readonly').length, 0)

  await selectProfile(renderer.root, 'default')
  assert.equal(form.getSnapshot().value.activeProfile, 'default')
  assert.equal(findProfileSelect(renderer.root).props.value, 'default')
  // The collapsed default profile shows the four-line summary card (no readonly grid).
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary').length, 1)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-readonly').length, 0)
  await openDetails(renderer.root)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-summary').length, 0)
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-readonly').length, 1)
})

test('settings registration fills slots and right-click deep-links the current profile', async () => {
  const opened = []
  const registrations = []
  const contributions = []
  const form = createForm({ activeProfile: 'custom-1', profiles: [precise] })
  const navigation = createSettingsNavigation()
  const ctx = {
    locale: { bind: () => t },
    slots: {
      inject(_name, register) { register(); return () => {} },
      register(options, component) { registrations.push({ options, component }); return () => {} },
      entries(name) {
        assert.equal(name, 'sidebar.settings')
        return [{ options: { store: { create: () => ({ actions: { openSection: id => opened.push(id) } }) } } }]
      },
    },
    effect(register) { register(); return () => {} },
    contextMenus: {
      register(contribution) { contributions.push(contribution); return () => {} },
    },
  }
  registerPromptSettings(ctx, { form, navigation, listModels: async () => ({ ok: true, value: { routes } }) })
  assert.deepEqual(registrations.map(entry => entry.options.id), ['prompt-enhancer', 'prompt-enhancer', 'prompt-enhancer'])
  assert.equal(registrations[0].options.name, 'settings.general.item')
  assert.equal(registrations[1].options.name, 'settings.section')
  assert.equal(contributions[0].target, 'prompt-enhancer.button')
  // DSH MenuRegistry unwraps target.value before calling resolve(value, signal).
  const unwrappedActions = await contributions[0].resolve({ profileId: 'custom-1' })
  assert.equal(unwrappedActions[0].label, t('configurePrompt'))
  unwrappedActions[0].run()
  assert.deepEqual(opened, ['prompt-enhancer'])
  assert.equal(navigation.profileId, 'custom-1')
  assert.equal(navigation.request, 1)

  // Outer envelope and empty/loading payload also resolve to the active custom profile.
  const wrappedActions = await contributions[0].resolve({ kind: 'prompt-enhancer.button', value: { profileId: 'custom-1' } })
  wrappedActions[0].run()
  assert.equal(navigation.profileId, 'custom-1')
  assert.equal(navigation.request, 2)

  const fallbackActions = await contributions[0].resolve({ profileId: undefined })
  fallbackActions[0].run()
  assert.equal(navigation.profileId, 'custom-1')
  assert.equal(navigation.request, 3)
})

test('right-click on active custom profile 001 shows 001 in top-right selector collapsed behind details link', async () => {
  const profile001 = { ...precise, name: '001', prompt: 'Custom 001 prompt' }
  const form = createForm({ activeProfile: 'custom-1', profiles: [profile001] })
  const navigation = createSettingsNavigation()
  const contributions = []
  const ctx = {
    locale: { bind: () => t },
    slots: {
      inject(_name, register) { register(); return () => {} },
      register() { return () => {} },
      entries: () => [{ store: { actions: { openSection: () => {} } } }],
    },
    effect(register) { register(); return () => {} },
    contextMenus: { register(c) { contributions.push(c); return () => {} } },
  }
  registerPromptSettings(ctx, { form, navigation, listModels: async () => ({ ok: true, value: { routes } }) })
  const actions = await contributions[0].resolve({ profileId: 'custom-1' })
  actions[0].run()

  const { renderer } = await renderPage({ form, navigation })
  const select = findProfileSelect(renderer.root)
  assert.equal(select.props.value, 'custom-1')
  assert.equal(
    textOf(select.findAllByType('option').find(opt => opt.props.value === 'custom-1')),
    '001',
  )
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))

  // Expanding via "详情" then re-triggering right-click jump while mounted returns to collapsed state with "详情".
  await openDetails(renderer.root)
  await act(async () => { findButton(renderer.root, t('showPrompt')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.type === 'textarea')[0].props.value, 'Custom 001 prompt')
  await act(async () => { actions[0].run() })
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))
})

test('deep link with unresolved target waits for settings load and shows active custom profile collapsed', async () => {
  const profile001 = { ...precise, name: '001', prompt: 'Loaded 001 prompt' }
  const form = createForm({ activeProfile: 'custom-1', profiles: [profile001] }, { status: 'loading' })
  const navigation = createSettingsNavigation()
  navigation.request = 1
  navigation.profileId = undefined
  const { renderer } = await renderPage({ form, navigation })
  await act(async () => {
    await form.mutate([{ op: 'set', path: ['activeProfile'], value: 'custom-1' }])
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.equal(renderer.root.findAll(node => node.props?.className === 'dsh-pe-editor').length, 0)
  assert.equal(renderer.root.findAll(node => node.type === 'textarea').length, 0)
  assert.ok(findButtonByLabel(renderer.root, t('details')))

  await openDetails(renderer.root)
  await act(async () => { findButton(renderer.root, t('showPrompt')).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.type === 'textarea')[0].props.value, 'Loaded 001 prompt')
})

test('the General settings row displays the active profile and opens its page', async () => {
  const form = createForm({ activeProfile: 'custom-1', profiles: [precise] })
  let opened = 0
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(PromptSettingsRow, {
      form, openPage: () => { opened += 1 }, t,
    }))
  })
  assert.match(textOf(renderer.root), /Precise/)
  await act(async () => { renderer.root.findByType('button').props.onClick() })
  assert.equal(opened, 1)
})

async function importProfileFile(renderer, text) {
  const input = renderer.root.findByProps({ id: 'dsh-pe-import-file' })
  const file = { size: text.length, text: async () => text }
  await act(async () => {
    input.props.onChange({ target: { files: [file], value: 'ignored' } })
    await new Promise(resolve => setTimeout(resolve, 10))
  })
}

test('import and export controls follow writability and profile availability', async () => {
  const { renderer } = await renderPage({ value: { activeProfile: 'default', profiles: [] } })
  const exportButton = renderer.root.findByProps({ id: 'dsh-pe-export-profiles' })
  const importButton = renderer.root.findByProps({ id: 'dsh-pe-import-profiles' })
  assert.equal(exportButton.props.disabled, true)
  assert.equal(exportButton.props.title, t('exportEmpty'))
  assert.equal(importButton.props.disabled, false)
  assert.equal(importButton.props['aria-label'], t('importProfiles'))
  const input = renderer.root.findByProps({ id: 'dsh-pe-import-file' })
  assert.equal(input.props.type, 'file')
  assert.equal(input.props.accept, 'application/json,.json')

  const readOnlyForm = createForm({ activeProfile: 'custom-1', profiles: [precise] }, { writable: false })
  const readOnly = await renderPage({ form: readOnlyForm })
  assert.equal(readOnly.renderer.root.findByProps({ id: 'dsh-pe-import-profiles' }).props.disabled, true)
  assert.equal(readOnly.renderer.root.findByProps({ id: 'dsh-pe-import-profiles' }).props.title, t('readOnly'))
  assert.equal(readOnly.renderer.root.findByProps({ id: 'dsh-pe-export-profiles' }).props.disabled, false)
})

test('exporting hands the exchange document to the browser without mutating settings', async () => {
  const { renderer, form } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-export-profiles' }).props.onClick() })
  assert.equal(form.mutations.length, 0)
})

test('importing an exported file appends profiles, keeps the active one, and reports the count', async () => {
  const payload = serializeProfiles([{
    name: 'Imported', provider: 'provider-b', model: 'model-b', temperature: 0.4, reasoningEffort: '', prompt: 'Imported prompt',
  }])
  const { renderer, form } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await importProfileFile(renderer, payload)
  assert.equal(form.mutations.length, 1)
  const [operation] = form.mutations[0]
  assert.equal(operation.op, 'set')
  assert.deepEqual(operation.path, ['profiles'])
  assert.equal(operation.value.length, 2)
  assert.equal(operation.value[1].name, 'Imported')
  assert.equal(operation.value[1].id, 'custom-2')
  assert.equal(findProfileSelect(renderer.root).props.value, 'custom-1')
  assert.ok(textOf(renderer.root).includes(t('importedProfiles').replace('{count}', '1')))
})

test('an invalid import file reports the error and writes nothing', async () => {
  const { renderer, form } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await importProfileFile(renderer, '{not json')
  assert.equal(form.mutations.length, 0)
  assert.ok(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })).includes(t('importInvalid')))
})

test('imported profiles with an existing name get a numbered name', async () => {
  const payload = serializeProfiles([{
    name: 'Precise', provider: 'provider-a', model: 'model-a', temperature: 0.7, reasoningEffort: '', prompt: 'different prompt',
  }])
  const { renderer, form } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await importProfileFile(renderer, payload)
  const profiles = form.getSnapshot().value.profiles
  assert.deepEqual(profiles.map(entry => entry.name), ['Precise', 'Precise 2'])
  assert.notEqual(profiles[1].id, profiles[0].id)
})

test('import is disabled while a new-profile draft is open', async () => {
  const { renderer } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await act(async () => { findAddButton(renderer.root).props.onClick() })
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-import-profiles' }).props.disabled, true)
})

test('preview opens, runs the saved profile, and shows the enhanced text', async () => {
  const calls = []
  const preview = async request => {
    calls.push(request)
    return { ok: true, value: { text: 'Enhanced sample' } }
  }
  const { renderer } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] }, preview })
  assert.equal(renderer.root.findAll(node => node.props?.id === 'dsh-pe-preview').length, 0)
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.disabled, false)

  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  assert.equal(renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props['aria-expanded'], true)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-preview-input' }).props.onChange({ target: { value: '  sample text  ' } })
  })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.deepEqual(calls, [{ prompt: 'sample text' }])
  const output = renderer.root.findByProps({ id: 'dsh-pe-preview-output' })
  assert.equal(output.props.value, 'Enhanced sample')
  assert.equal(output.props.readOnly, true)

  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  assert.equal(renderer.root.findAll(node => node.props?.id === 'dsh-pe-preview').length, 0)
})

test('preview reports an empty sample and maps Host failures to localized text', async () => {
  let calls = 0
  const preview = async () => {
    calls += 1
    return { ok: false, error: { code: 'promptEnhancer/unavailable' } }
  }
  const { renderer } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] }, preview })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick() })
  assert.ok(textOf(renderer.root.findByProps({ className: 'dsh-pe-preview' })).includes(t('previewEmpty')))
  assert.equal(calls, 0)

  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-preview-input' }).props.onChange({ target: { value: 'sample' } })
  })
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.equal(calls, 1)
  assert.ok(textOf(renderer.root.findByProps({ className: 'dsh-pe-preview' })).includes(t('error.unavailable')))
})

test('switching profiles closes the preview panel and preview is disabled while creating', async () => {
  const { renderer } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  assert.ok(renderer.root.findByProps({ id: 'dsh-pe-preview' }))
  await selectProfile(renderer.root, 'default')
  assert.equal(renderer.root.findAll(node => node.props?.id === 'dsh-pe-preview').length, 0)

  const creating = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await act(async () => { findAddButton(creating.renderer.root).props.onClick() })
  const toggle = creating.renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' })
  assert.equal(toggle.props.disabled, true)
  assert.equal(toggle.props.title, t('previewWhileEditing'))
})

test('preview can be cancelled, aborted by closing, and reports request failures', async () => {
  let signal
  const pendingPreview = (_request, received) => {
    signal = received
    return new Promise(() => {})
  }
  const { renderer } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] }, preview: pendingPreview })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-input' }).props.onChange({ target: { value: 'sample' } }) })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick() })
  assert.equal(textOf(renderer.root.findByProps({ id: 'dsh-pe-preview-run' })), t('cancel'))
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick() })
  assert.ok(textOf(renderer.root.findByProps({ className: 'dsh-pe-preview' })).includes(t('previewCancelled')))
  assert.equal(signal.aborted, true)

  // Restart and close the panel: the in-flight request aborts and the panel unmounts.
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick() })
  const second = signal
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  assert.equal(second.aborted, true)
  assert.equal(renderer.root.findAll(node => node.props?.id === 'dsh-pe-preview').length, 0)
  await act(async () => { renderer.unmount() })

  const failing = await renderPage({
    value: { activeProfile: 'custom-1', profiles: [precise] },
    preview: async () => { throw new Error('down') },
  })
  await act(async () => { failing.renderer.root.findByProps({ id: 'dsh-pe-preview-toggle' }).props.onClick() })
  await act(async () => { failing.renderer.root.findByProps({ id: 'dsh-pe-preview-input' }).props.onChange({ target: { value: 'sample' } }) })
  await act(async () => {
    failing.renderer.root.findByProps({ id: 'dsh-pe-preview-run' }).props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.ok(textOf(failing.renderer.root.findByProps({ className: 'dsh-pe-preview' })).includes(t('error.failed')))
  await act(async () => { failing.renderer.unmount() })
})

test('import reports read-only documents, in-progress drafts, and unreadable files', async () => {
  const payload = serializeProfiles([{ name: 'Imported', provider: 'provider-a', model: 'model-a', temperature: 0.5, reasoningEffort: '', prompt: 'p' }])
  const readOnly = await renderPage({ form: createForm({ activeProfile: 'custom-1', profiles: [precise] }, { writable: false }) })
  await importProfileFile(readOnly.renderer, payload)
  assert.ok(textOf(readOnly.renderer.root.findByProps({ className: 'dsh-pe-notices' })).includes(t('readOnly')))
  await act(async () => { readOnly.renderer.unmount() })

  const creating = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await act(async () => { findAddButton(creating.renderer.root).props.onClick() })
  await importProfileFile(creating.renderer, payload)
  assert.ok(textOf(creating.renderer.root.findByProps({ className: 'dsh-pe-notices' })).includes(t('importWhileEditing')))
  await act(async () => { creating.renderer.unmount() })

  const unreadable = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  const input = unreadable.renderer.root.findByProps({ id: 'dsh-pe-import-file' })
  await act(async () => {
    input.props.onChange({ target: { files: [{ size: 1, text: async () => { throw new Error('io') } }], value: '' } })
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.ok(textOf(unreadable.renderer.root.findByProps({ className: 'dsh-pe-notices' })).includes(t('importFailed')))
  await act(async () => { unreadable.renderer.unmount() })
})

test('saving an invalid draft shows the field error and writes nothing', async () => {
  const { renderer, form } = await renderPage({ value: { activeProfile: 'custom-1', profiles: [precise] } })
  await openDetails(renderer.root)
  await act(async () => {
    renderer.root.findByProps({ id: 'dsh-pe-profile-name' }).props.onChange({ target: { value: '   ' } })
  })
  const save = renderer.root.findAllByType('button').find(button => button.props['aria-label'] === t('save'))
  assert.ok(save)
  await act(async () => { save.props.onClick() })
  assert.equal(form.mutations.length, 0)
  assert.ok(textOf(renderer.root.findByProps({ className: 'dsh-pe-notices' })).includes(t('nameRequired')))
  await act(async () => { renderer.unmount() })
})

test('exporting without custom profiles is a no-op', async () => {
  const { renderer, form } = await renderPage({ value: { activeProfile: 'default', profiles: [] } })
  await act(async () => { renderer.root.findByProps({ id: 'dsh-pe-export-profiles' }).props.onClick() })
  assert.equal(form.mutations.length, 0)
  await act(async () => { renderer.unmount() })
})

test('the General settings row shows loading and reports open failures', async () => {
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(PromptSettingsRow, {
      form: createForm({}, { status: 'unavailable' }),
      openPage: () => {},
      t,
    }))
  })
  assert.ok(textOf(renderer.root).includes(t('loading')))
  await act(async () => { renderer.unmount() })

  const form = createForm({ activeProfile: 'default', profiles: [] })
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(PromptSettingsRow, {
      form,
      openPage: () => { throw new Error('nope') },
      t,
    }))
  })
  await act(async () => { renderer.root.findByType('button').props.onClick() })
  assert.ok(textOf(renderer.root).includes(t('openFailed')))
  await act(async () => { renderer.unmount() })

  await act(async () => {
    renderer = TestRenderer.create(React.createElement(PromptSettingsRow, {
      form,
      openPage: () => Promise.reject(new Error('nope')),
      t,
    }))
  })
  await act(async () => { renderer.root.findByType('button').props.onClick() })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.ok(textOf(renderer.root).includes(t('openFailed')))
  await act(async () => { renderer.unmount() })
})
