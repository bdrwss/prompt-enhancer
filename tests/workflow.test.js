import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyEnhancedDraft, canRestoreEnhancement, canUndoEnhancement, createEnhancedSnapshot, createEnhancementRun,
  enhancementBlockReason, enhancementErrorKey, hasDraftText, restoreOriginalDraft, validateEnhancedStructure,
} from '../src/workflow.js'

const baseInput = (overrides = {}) => ({
  draft: 'Fix the login bug',
  draftRev: 7,
  phase: 'plain',
  occurrences: [],
  claim: undefined,
  ...overrides,
})

const occurrence = (clipboardText, offset, overrides = {}) => ({
  occurrenceId: 1,
  source: 'file',
  ref: 'src/report.ts',
  offset,
  length: clipboardText.length,
  label: clipboardText.slice(1),
  clipboardText,
  appearance: 'file',
  ...overrides,
})

const referenceInput = () => {
  const draft = '@report 分析这个文件是什么'
  return baseInput({ draft, occurrences: [occurrence('@report', 0)] })
}

const commandInput = () => baseInput({
  draft: '/goal 给我画一幅画',
  phase: 'claimed',
  claim: { name: 'goal', token: '/goal ' },
})

function detectProjection(input) {
  let text = ''
  let cursor = 0
  if (input.claim !== undefined) {
    text += '\uFFFC'
    cursor = input.claim.token.trimEnd().length
  }
  for (const reference of input.occurrences) {
    text += input.draft.slice(cursor, reference.offset) + '\uFFFC'
    cursor = reference.offset + reference.length
  }
  return text + input.draft.slice(cursor)
}

function actionSpy(insertResult = true, input = null) {
  const calls = []
  let rev = input?.draftRev ?? 7
  let detectText = input === null ? null : detectProjection(input)
  return {
    calls,
    get detectText() { return detectText },
    setDetectText(text) { detectText = text },
    insertText(text, span) {
      calls.push({ type: 'insertText', text, span })
      const allowed = typeof insertResult === 'function' ? insertResult(text, span) : insertResult
      if (!allowed || span.draftRev !== rev) return false
      if (detectText !== null) {
        if (span.start < 0 || span.end < span.start || span.end > detectText.length) return false
        detectText = detectText.slice(0, span.start) + text + detectText.slice(span.end)
      }
      rev += 1
      return true
    },
    captureInsertion() { return { start: 0, end: 0, draftRev: rev } },
    persistDraft() { calls.push({ type: 'persistDraft' }) },
    setDraft() { throw new Error('structured enhancement must never rebuild the draft') },
    submit() { throw new Error('enhancement must never auto-send') },
  }
}

test('plain, claimed-command, and reference drafts are admitted; empty and read-only drafts are not', () => {
  assert.equal(enhancementBlockReason(baseInput()), null)
  assert.equal(enhancementBlockReason(commandInput()), null)
  assert.equal(enhancementBlockReason(referenceInput()), null)
  assert.equal(enhancementBlockReason({ ...baseInput(), draft: '  \n' }), 'empty')
  assert.equal(enhancementBlockReason({ ...baseInput(), phase: 'sending' }), 'unavailable')
  assert.equal(enhancementBlockReason(baseInput(), true), 'unavailable')
  assert.equal(enhancementBlockReason({ ...baseInput(), draft: 'bad\uFFFCref' }), 'unsupported')
  assert.equal(enhancementBlockReason({ ...referenceInput(), occurrences: [{}] }), 'unsupported')
  assert.equal(enhancementBlockReason({ ...commandInput(), claim: { name: 'goal', token: '/other ' } }), 'unsupported')
})

test('only editable text makes the sparkle visible', () => {
  assert.equal(hasDraftText(baseInput()), true)
  assert.equal(hasDraftText(commandInput()), true)
  assert.equal(hasDraftText(referenceInput()), true)
  assert.equal(hasDraftText({ ...commandInput(), draft: '/goal ' }), false)
  assert.equal(hasDraftText({ ...referenceInput(), draft: '@report' }), false)
  assert.equal(hasDraftText({ ...baseInput(), draft: '  \n\t ' }), false)
  assert.equal(hasDraftText({ ...baseInput(), draft: '\uFFFC' }), false)
  assert.equal(hasDraftText(undefined), false)
})

test('command preparation sends only the arguments and keeps the command token local', () => {
  const input = commandInput()
  const run = createEnhancementRun(input)
  assert.equal(run.prompt, '给我画一幅画')
  assert.equal(run.originalDraft, input.draft)
  assert.deepEqual(run.command, { name: 'goal', token: '/goal ' })
  assert.deepEqual(run.original, {
    text: input.draft,
    references: [],
    command: { token: '/goal ' },
  })
  assert.deepEqual(createEnhancedSnapshot(run, '创作一幅主题明确的原创画作'), {
    text: '/goal 创作一幅主题明确的原创画作',
    references: [],
    command: { token: '/goal ' },
  })
  assert.equal(createEnhancedSnapshot(run, '/goal 重复命令'), null)
  assert.notEqual(createEnhancedSnapshot(run, '/goalkeeper 不是命令前缀'), null)
  assert.equal(createEnhancedSnapshot(run, '包含保留字符 \uFFFC'), null)
})

test('references become labelled markers and can move without losing their structure', () => {
  const input = referenceInput()
  const run = createEnhancementRun(input)
  assert.equal(run.prompt, '{{DSH_REF_1}} 分析这个文件是什么')
  assert.deepEqual(run.requestReferences, [{
    marker: '{{DSH_REF_1}}', label: 'report', clipboardText: '@report', appearance: 'file',
  }])
  const snapshot = createEnhancedSnapshot(run, '请分析我提供的这个文件 {{DSH_REF_1}}，识别其文件类型和格式。')
  const prefix = '请分析我提供的这个文件 '
  assert.equal(snapshot.text, `${prefix}@report，识别其文件类型和格式。`)
  assert.equal(snapshot.references.length, 1)
  assert.deepEqual(snapshot.references[0], {
    source: 'file', ref: 'src/report.ts', offset: prefix.length, length: 7,
    label: 'report', clipboardText: '@report', appearance: 'file',
  })
  assert.equal('occurrenceId' in snapshot.references[0], false)
})

test('multiple references keep their nodes and order alongside a protected command', () => {
  const draft = '/goal 比较 @one 和 @two'
  const first = draft.indexOf('@one')
  const second = draft.indexOf('@two')
  const input = baseInput({
    draft,
    phase: 'claimed',
    claim: { name: 'goal', token: '/goal ' },
    occurrences: [
      occurrence('@one', first, { occurrenceId: 1, ref: 'one' }),
      occurrence('@two', second, { occurrenceId: 2, ref: 'two' }),
    ],
  })
  const run = createEnhancementRun(input)
  assert.equal(run.prompt, '比较 {{DSH_REF_1}} 和 {{DSH_REF_2}}')
  assert.equal(createEnhancedSnapshot(run, '请用 {{DSH_REF_2}} 对照 {{DSH_REF_1}}'), null)
  const snapshot = createEnhancedSnapshot(run, '请对照 {{DSH_REF_1}} 与 {{DSH_REF_2}}，概括两者的差异。')
  assert.equal(snapshot.text, '/goal 请对照 @one 与 @two，概括两者的差异。')
  assert.deepEqual(snapshot.references.map(reference => reference.ref), ['one', 'two'])
  assert.equal(snapshot.command.token, '/goal ')
  for (const reference of snapshot.references) {
    assert.equal(snapshot.text.slice(reference.offset, reference.offset + reference.length), reference.clipboardText)
  }
})

test('missing, duplicated, malformed, invented, or text-only references fail closed', () => {
  const run = createEnhancementRun(referenceInput())
  for (const enhanced of [
    '请分析这个文件',
    '{{DSH_REF_1}} 和 {{DSH_REF_1}}',
    '{{DSH_REF_2}} 分析这个文件',
    '{{DSH_REF_1}} 分析并添加 {{DSH_REF_99}}',
    '@report 分析这个文件',
    '{{DSH_REF_1}}',
  ]) assert.equal(createEnhancedSnapshot(run, enhanced), null, enhanced)
})

test('marker-like user text cannot collide with generated reference markers', () => {
  const draft = '@report 保留字面量 {{DSH_REF_1}}'
  const run = createEnhancementRun(baseInput({ draft, occurrences: [occurrence('@report', 0)] }))
  assert.equal(run.prompt, '{{XDSH_REF_1}} 保留字面量 {{DSH_REF_1}}')
  const snapshot = createEnhancedSnapshot(run, '请分析 {{XDSH_REF_1}}，同时保留 {{DSH_REF_1}}')
  assert.equal(snapshot.text, '请分析 @report，同时保留 {{DSH_REF_1}}')
})

test('plain enhancement replaces the full text span once and never calls setDraft', () => {
  const actions = actionSpy()
  const input = baseInput()
  const run = createEnhancementRun(input)
  assert.equal(applyEnhancedDraft(actions, input, run, 'Improved prompt'), true)
  assert.deepEqual(actions.calls, [
    { type: 'insertText', text: 'Improved prompt', span: { start: 0, end: input.draft.length, draftRev: 7 } },
    { type: 'persistDraft' },
  ])
})

test('command-only enhancement replaces only arguments in detect coordinates', () => {
  const actions = actionSpy()
  const input = commandInput()
  const run = createEnhancementRun(input)
  assert.equal(applyEnhancedDraft(actions, input, run, '创作一幅原创画作'), true)
  assert.deepEqual(actions.calls, [
    {
      type: 'insertText', text: '创作一幅原创画作',
      span: { start: 2, end: input.draft.length - 4, draftRev: 7 },
    },
    { type: 'persistDraft' },
  ])
})

test('reference enhancement rewrites only surrounding text and preserves the original chip node', () => {
  const input = referenceInput()
  const actions = actionSpy(true, input)
  const run = createEnhancementRun(input)
  const enhanced = '请分析 {{DSH_REF_1}}，说明主要用途。'
  assert.equal(applyEnhancedDraft(actions, input, run, enhanced), true)
  const detectLength = detectProjection(input).length
  assert.deepEqual(actions.calls, [
    { type: 'insertText', text: ' ', span: { start: detectLength, end: detectLength, draftRev: 7 } },
    { type: 'insertText', text: '，说明主要用途。', span: { start: 1, end: detectLength + 1, draftRev: 8 } },
    { type: 'insertText', text: '请分析 ', span: { start: 0, end: 0, draftRev: 9 } },
    { type: 'persistDraft' },
  ])
  const snapshot = createEnhancedSnapshot(run, enhanced)
  assert.equal(actions.detectText, detectProjection({
    ...input,
    draft: snapshot.text,
    occurrences: snapshot.references.map(reference => ({ ...reference, occurrenceId: 1 })),
  }))
})

test('combined command and reference enhancement never rebuilds either chip', () => {
  const draft = '/goal @report 分析这个文件'
  const input = baseInput({
    draft,
    phase: 'claimed',
    claim: { name: 'goal', token: '/goal ' },
    occurrences: [occurrence('@report', 6)],
  })
  const actions = actionSpy(true, input)
  const run = createEnhancementRun(input)
  const enhanced = '请分析 {{DSH_REF_1}}，说明主要用途。'
  assert.equal(applyEnhancedDraft(actions, input, run, enhanced), true)
  const snapshot = createEnhancedSnapshot(run, enhanced)
  assert.equal(snapshot.text, '/goal 请分析 @report，说明主要用途。')
  assert.equal(actions.detectText, detectProjection({
    ...input,
    draft: snapshot.text,
    occurrences: snapshot.references.map(reference => ({ ...reference, occurrenceId: 1 })),
  }))
  assert.equal(actions.detectText.startsWith('\uFFFC'), true)
  assert.equal(actions.detectText.includes('/goal'), false)
  assert.equal(actions.calls.some(call => call.type === 'setDraft'), false)
})

test('an unknown atomic node fails the document-end guard before any gap is edited', () => {
  const input = referenceInput()
  const actions = actionSpy(true, input)
  actions.setDetectText('\uFFFC') // an atomic quote makes the real document shorter than its clipboard projection
  const run = createEnhancementRun(input)
  assert.equal(applyEnhancedDraft(actions, input, run, '分析 {{DSH_REF_1}}'), false)
  assert.equal(actions.calls.length, 1)
  assert.equal(actions.detectText, '\uFFFC')
})

test('a failed later gap rolls back earlier writes and the guard', () => {
  const input = referenceInput()
  let attempt = 0
  const actions = actionSpy(() => {
    attempt += 1
    return attempt !== 3
  }, input)
  const original = actions.detectText
  const run = createEnhancementRun(input)
  assert.equal(applyEnhancedDraft(actions, input, run, '请分析 {{DSH_REF_1}}，说明用途。'), false)
  assert.equal(actions.detectText, original)
  assert.equal(actions.calls.some(call => call.type === 'persistDraft'), false)
})

test('stale text, revision, phase, malformed output, or editor refusal never applies a partial edit', () => {
  const input = referenceInput()
  const run = createEnhancementRun(input)
  for (const current of [
    { ...input, draft: 'newer text' },
    { ...input, draftRev: 8 },
    { ...input, phase: 'sending' },
  ]) {
    const actions = actionSpy()
    assert.equal(applyEnhancedDraft(actions, current, run, '分析 {{DSH_REF_1}}'), false)
    assert.equal(actions.calls.length, 0)
  }
  const malformed = actionSpy()
  assert.equal(applyEnhancedDraft(malformed, input, run, '分析这个文件'), false)
  assert.equal(malformed.calls.length, 0)
  const refused = actionSpy(false)
  assert.equal(applyEnhancedDraft(refused, input, run, '分析 {{DSH_REF_1}}'), false)
  assert.deepEqual(refused.calls.map(call => call.type), ['insertText'])
})

test('a deferred result is rejected by the live editor even before React re-renders', () => {
  const input = referenceInput()
  const run = createEnhancementRun(input)
  const liveEditor = { rev: 8, phase: 'plain' }
  const actions = actionSpy(() => liveEditor.phase === 'plain' && liveEditor.rev === run.draftRev)
  assert.equal(applyEnhancedDraft(actions, input, run, '分析 {{DSH_REF_1}}'), false)
  assert.deepEqual(actions.calls.map(call => call.type), ['insertText'])
})

test('undo restores the original prose around the same reference chip', () => {
  const input = referenceInput()
  const run = createEnhancementRun(input)
  const enhanced = createEnhancedSnapshot(run, '请分析 {{DSH_REF_1}}，说明用途。')
  const current = {
    ...input,
    draft: enhanced.text,
    draftRev: 9,
    occurrences: enhanced.references.map(reference => ({ ...reference, occurrenceId: 99 })),
  }
  assert.equal(canUndoEnhancement({ sessionId: 'session-A', enhanced }, current, 'session-A'), true)
  const actions = actionSpy(true, current)
  assert.equal(restoreOriginalDraft(actions, current, run.original, enhanced), true)
  assert.equal(actions.detectText, detectProjection(input))
  assert.equal(actions.calls.some(call => call.type === 'setDraft'), false)
  assert.deepEqual(actions.calls.at(-1), { type: 'persistDraft' })
  assert.equal(restoreOriginalDraft(actionSpy(), { ...current, draft: 'newer edit' }, run.original, enhanced), false)
})

test('command undo replaces only the arguments and session identity is enforced', () => {
  const originalRun = createEnhancementRun(commandInput())
  const enhanced = createEnhancedSnapshot(originalRun, '创作一幅原创画作')
  const current = { ...commandInput(), draft: enhanced.text, draftRev: 9 }
  const actions = actionSpy(true, current)
  assert.equal(restoreOriginalDraft(actions, current, originalRun.original, enhanced), true)
  assert.equal(actions.calls[0].text, '给我画一幅画')
  assert.equal(actions.calls.some(call => call.type === 'setDraft'), false)
  assert.equal(canRestoreEnhancement('session-A', 'session-A'), true)
  assert.equal(canRestoreEnhancement('session-B', 'session-A'), false)
  assert.equal(canUndoEnhancement({ sessionId: 'session-B', enhanced }, current, 'session-A'), false)
})

test('errors map to stable localized keys without provider details', () => {
  for (const code of ['empty-input', 'input-too-large', 'unavailable', 'timeout', 'truncated', 'structure-mismatch', 'invalid-output']) {
    assert.equal(enhancementErrorKey({ code: `promptEnhancer/${code}` }), `error.${code}`)
  }
  assert.equal(enhancementErrorKey({ code: 'promptEnhancer/failed' }), 'error.failed')
  assert.equal(enhancementErrorKey({ code: 'gateway/internal' }), 'error.failed')
  assert.equal(enhancementErrorKey(undefined), 'error.failed')
})

test('validateEnhancedStructure reports exact structural failure reasons shared with Host', () => {
  const ref = { marker: '{{DSH_REF_1}}', label: 'demo-plugin/', clipboardText: '@demo-plugin/', appearance: 'folder' }
  const ref2 = { marker: '{{DSH_REF_2}}', label: 'client.js', clipboardText: '@client.js', appearance: 'file' }
  assert.equal(validateEnhancedStructure({ references: [ref] }, '继续开发 {{DSH_REF_1}} 插件').ok, true)
  assert.equal(validateEnhancedStructure({ command: { name: 'goal' } }, '/goal 重复命令').reason, 'command-prefix')
  assert.equal(validateEnhancedStructure({ command: { name: 'goal' } }, '/goalkeeper 正常参数').ok, true)
  assert.deepEqual(
    validateEnhancedStructure({ references: [ref] }, '继续开发 @demo-plugin/ 插件'),
    { ok: false, reason: 'missing-marker', missing: ['{{DSH_REF_1}}'], duplicated: [] },
  )
  assert.deepEqual(
    validateEnhancedStructure({ references: [ref] }, '背景：{{DSH_REF_1}}\n验收：{{DSH_REF_1}}'),
    { ok: false, reason: 'duplicate-marker', duplicated: [{ marker: '{{DSH_REF_1}}', count: 2 }] },
  )
  assert.equal(validateEnhancedStructure({ references: [ref, ref2] }, '对比 {{DSH_REF_2}} 和 {{DSH_REF_1}}').reason, 'marker-order')
  assert.equal(validateEnhancedStructure({ references: [ref] }, '分析 {{DSH_REF_1}} 和 {{DSH_REF_9}}').reason, 'invented-marker')
  assert.equal(validateEnhancedStructure({ references: [ref] }, '分析 {{DSH_REF_1}} 与 {{DSH_REF_bad}}').reason, 'malformed-marker')
  assert.equal(validateEnhancedStructure({ references: [ref] }, '  {{DSH_REF_1}}  ').reason, 'empty-prose')
  assert.equal(validateEnhancedStructure({ references: [ref] }, '包含保留符 \uFFFC {{DSH_REF_1}}').reason, 'reserved-character')
  assert.equal(
    validateEnhancedStructure(
      { references: [{ marker: '{{XDSH_REF_1}}', label: 'report', clipboardText: '@report' }] },
      '请分析 {{XDSH_REF_1}}，保留字面量 {{DSH_REF_1}}',
    ).ok,
    true,
  )
})

test('validateEnhancedStructure handles markers that share no numbered base', () => {
  const request = {
    references: [
      { marker: '{{ALPHA}}', label: 'alpha', clipboardText: '@alpha' },
      { marker: '{{BETA}}', label: 'beta', clipboardText: '@beta' },
    ],
  }
  const ok = validateEnhancedStructure(request, '请分析 {{ALPHA}} 与 {{BETA}}')
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.matches.map(match => match.index), [0, 1])
  assert.deepEqual(
    validateEnhancedStructure(request, '只有 {{ALPHA}}'),
    { ok: false, reason: 'missing-marker', missing: ['{{BETA}}'], duplicated: [] },
  )
  assert.deepEqual(
    validateEnhancedStructure(request, '{{ALPHA}} {{ALPHA}} {{BETA}}'),
    { ok: false, reason: 'duplicate-marker', duplicated: [{ marker: '{{ALPHA}}', count: 2 }] },
  )
  assert.equal(validateEnhancedStructure(request, '{{BETA}} 然后 {{ALPHA}}').reason, 'marker-order')
  assert.equal(validateEnhancedStructure(request, '{{ALPHA}}{{BETA}}').reason, 'empty-prose')
  assert.equal(validateEnhancedStructure(request, '   ').reason, 'empty-text')
})
