const RESERVED_REFERENCE_CHARACTERS = /[\uE100-\uE11D\uFFFC]/u
const ANY_RESERVED_REFERENCE_CHARACTERS = /[\uE100-\uE11D\uFFFC]/gu
const DEFAULT_MARKER_BASE = '{{DSH_REF_'

function copyReference(reference, offset = reference.offset) {
  return {
    source: reference.source,
    ref: reference.ref,
    offset,
    length: reference.clipboardText.length,
    label: reference.label,
    clipboardText: reference.clipboardText,
    ...(reference.appearance === undefined ? {} : { appearance: reference.appearance }),
    ...(reference.invalid === undefined ? {} : { invalid: reference.invalid }),
  }
}

/**
 * Read the public InputState as a semantic draft. Occurrence ids are editor-local
 * and deliberately omitted: a structured write may recreate the same chip nodes.
 */
function readStructure(input) {
  if (input === null || typeof input !== 'object' || typeof input.draft !== 'string' || !Array.isArray(input.occurrences)) return null
  const draft = input.draft
  let argumentStart = 0
  let command
  let spellingLength = 0
  if (input.claim !== undefined) {
    const { name, token } = input.claim
    if (typeof name !== 'string' || typeof token !== 'string') return null
    const spelling = token.trimEnd()
    if (!/^\/\S/u.test(spelling) || !draft.startsWith(spelling)) return null
    argumentStart = draft.startsWith(token) ? token.length : draft === spelling ? spelling.length : -1
    if (argumentStart < 0) return null
    command = { name, token }
    spellingLength = spelling.length
  }
  const references = []
  let cursor = argumentStart
  for (const occurrence of input.occurrences) {
    if (occurrence === null || typeof occurrence !== 'object') return null
    const { source, ref, offset, label, clipboardText } = occurrence
    if (typeof source !== 'string' || typeof ref !== 'string' || typeof label !== 'string' || typeof clipboardText !== 'string'
      || !Number.isInteger(offset) || clipboardText.length === 0 || offset < cursor
      || offset + clipboardText.length > draft.length
      || draft.slice(offset, offset + clipboardText.length) !== clipboardText) return null
    references.push(copyReference(occurrence))
    cursor = offset + clipboardText.length
  }
  const argumentText = draft.slice(argumentStart)
  let visibleText = ''
  cursor = argumentStart
  for (const reference of references) {
    visibleText += draft.slice(cursor, reference.offset)
    cursor = reference.offset + reference.length
  }
  visibleText += draft.slice(cursor)
  return {
    argumentStart,
    argumentText,
    visibleText,
    command,
    references,
    snapshot: {
      text: draft,
      references: references.map(reference => copyReference(reference)),
      ...(command === undefined ? {} : { command: { token: command.token } }),
    },
    // A command chip occupies one detect character; each reference chip does too.
    detectArgumentStart: command === undefined ? 0 : 1 + argumentStart - spellingLength,
    detectArgumentEnd: command === undefined ? draft.length : 1 + draft.length - spellingLength,
    detectLength: (command === undefined ? draft.length : 1 + draft.length - spellingLength)
      - references.reduce((length, reference) => length + reference.length - 1, 0),
  }
}

function snapshotOfInput(input) {
  return readStructure(input)?.snapshot ?? null
}

function sameReferences(left, right) {
  return left.length === right.length && left.every((reference, index) => {
    const other = right[index]
    return reference.source === other.source && reference.ref === other.ref
      && reference.offset === other.offset && reference.length === other.length
      && reference.label === other.label && reference.clipboardText === other.clipboardText
      && reference.appearance === other.appearance && reference.invalid === other.invalid
  })
}

function sameSnapshot(left, right) {
  if (left === null || right === null || left.text !== right.text || !sameReferences(left.references, right.references)) return false
  if (left.command?.token === right.command?.token) return true
  // setDraft rebuilds a command chip asynchronously. During that short restore,
  // the literal token is still the same semantic command and undo must survive.
  return right.command !== undefined && left.command === undefined
    && left.text.startsWith(right.command.token.trimEnd())
}

/** Whether the draft holds editable argument text; command/reference chips alone do not count. */
export function hasDraftText(input) {
  const structure = readStructure(input)
  return structure !== null && structure.visibleText.replace(ANY_RESERVED_REFERENCE_CHARACTERS, '').trim() !== ''
}

/** Return the user-facing reason a draft cannot be enhanced, or null when admitted. */
export function enhancementBlockReason(input, removed = false) {
  if (removed || input === undefined || input === null || (input.phase !== 'plain' && input.phase !== 'claimed')) return 'unavailable'
  const structure = readStructure(input)
  if (structure === null || RESERVED_REFERENCE_CHARACTERS.test(input.draft)) return 'unsupported'
  if (structure.visibleText.trim() === '') return 'empty'
  return null
}

function markerBaseFor(text) {
  let base = DEFAULT_MARKER_BASE
  while (text.includes(base)) base = '{{X' + base.slice(2)
  return base
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Capture one admitted draft. Only command arguments are sent to the model;
 * references become opaque, labelled markers and the command chip never leaves
 * the composer. The original semantic snapshot remains local for undo.
 */
export function createEnhancementRun(input) {
  const structure = readStructure(input)
  if (structure === null) return null
  const markerBase = markerBaseFor(structure.argumentText)
  const references = structure.references.map((reference, index) => ({
    ...copyReference(reference),
    marker: `${markerBase}${index + 1}}}`,
  }))
  let prompt = ''
  let cursor = structure.argumentStart
  for (const reference of references) {
    prompt += input.draft.slice(cursor, reference.offset) + reference.marker
    cursor = reference.offset + reference.length
  }
  prompt += input.draft.slice(cursor)
  return {
    draftRev: input.draftRev,
    originalDraft: input.draft,
    original: structure.snapshot,
    argumentStart: structure.argumentStart,
    detectArgumentStart: structure.detectArgumentStart,
    detectArgumentEnd: structure.detectArgumentEnd,
    command: structure.command,
    markerBase,
    references,
    prompt,
    requestReferences: references.map(reference => ({
      marker: reference.marker,
      label: reference.label,
      clipboardText: reference.clipboardText,
      ...(reference.appearance === undefined ? {} : { appearance: reference.appearance }),
    })),
  }
}

/**
 * Validate that enhanced text preserves the request's slash-command exclusion
 * and structured-reference markers. Shared by Host pre-return validation
 * (including automatic repair retry) and Client write-back safety.
 */
export function validateEnhancedStructure(request, enhanced) {
  if (typeof enhanced !== 'string' || enhanced.trim() === '') {
    return { ok: false, reason: 'empty-text' }
  }
  if (RESERVED_REFERENCE_CHARACTERS.test(enhanced)) {
    return { ok: false, reason: 'reserved-character' }
  }
  if (request?.command !== undefined) {
    const rawPrefix = typeof request.command.token === 'string'
      ? request.command.token.trimEnd()
      : (typeof request.command.name === 'string' && request.command.name !== ''
        ? (request.command.name.startsWith('/') ? request.command.name : `/${request.command.name}`)
        : '')
    if (rawPrefix !== '') {
      const spelling = escapeRegExp(rawPrefix)
      if (new RegExp(`^${spelling}(?:\\s|$)`, 'u').test(enhanced.trimStart())) {
        return { ok: false, reason: 'command-prefix', prefix: rawPrefix }
      }
    }
  }
  const expectedRefs = Array.isArray(request?.references) ? request.references : []
  if (expectedRefs.length === 0) return { ok: true, matches: [] }

  let markerBase = typeof request?.markerBase === 'string' && request.markerBase !== '' ? request.markerBase : null
  if (markerBase === null) {
    const first = /^(.+?)1\}\}$/u.exec(expectedRefs[0].marker)
    if (first !== null && expectedRefs.every((reference, index) => reference.marker === `${first[1]}${index + 1}}}`)) {
      markerBase = first[1]
    }
  }

  if (markerBase === null) {
    const matches = []
    const missing = []
    const duplicated = []
    let previousEnd = 0
    let reordered = false
    for (let index = 0; index < expectedRefs.length; index += 1) {
      const marker = expectedRefs[index].marker
      const firstPos = enhanced.indexOf(marker)
      if (firstPos < 0) {
        missing.push(marker)
        continue
      }
      let count = 1
      let nextPos = enhanced.indexOf(marker, firstPos + marker.length)
      while (nextPos >= 0) {
        count += 1
        nextPos = enhanced.indexOf(marker, nextPos + marker.length)
      }
      if (count > 1) duplicated.push({ marker, count })
      if (firstPos < previousEnd) reordered = true
      previousEnd = firstPos + marker.length
      matches.push({ index, marker, start: firstPos, end: firstPos + marker.length })
    }
    if (missing.length > 0) return { ok: false, reason: 'missing-marker', missing, duplicated }
    if (duplicated.length > 0) return { ok: false, reason: 'duplicate-marker', duplicated }
    if (reordered) return { ok: false, reason: 'marker-order' }
    let visibleText = ''
    let cursor = 0
    for (const match of matches) {
      visibleText += enhanced.slice(cursor, match.start)
      cursor = match.end
    }
    visibleText += enhanced.slice(cursor)
    if (visibleText.trim() === '') return { ok: false, reason: 'empty-prose' }
    return { ok: true, matches }
  }

  const markerPattern = new RegExp(escapeRegExp(markerBase) + '(\\d+)\\}\\}', 'gu')
  const counts = new Map()
  const invented = []
  const matches = []
  for (const match of enhanced.matchAll(markerPattern)) {
    const index = Number(match[1]) - 1
    const reference = expectedRefs[index]
    if (reference === undefined || reference.marker !== match[0]) {
      invented.push(match[0])
      continue
    }
    counts.set(reference.marker, (counts.get(reference.marker) ?? 0) + 1)
    matches.push({ index, marker: match[0], start: match.index, end: match.index + match[0].length })
  }
  const missing = expectedRefs
    .filter(reference => !counts.has(reference.marker))
    .map(reference => reference.marker)
  const duplicated = expectedRefs
    .filter(reference => (counts.get(reference.marker) ?? 0) > 1)
    .map(reference => ({ marker: reference.marker, count: counts.get(reference.marker) }))
  if (invented.length > 0) return { ok: false, reason: 'invented-marker', invented, missing, duplicated }
  if (missing.length > 0) return { ok: false, reason: 'missing-marker', missing, duplicated }
  if (duplicated.length > 0) return { ok: false, reason: 'duplicate-marker', duplicated }
  // Existing chip nodes stay in place; surrounding prose can move around
  // them, but swapping two atomic nodes is intentionally not accepted.
  if (matches.length !== expectedRefs.length || matches.some((match, position) => match.index !== position)) {
    return { ok: false, reason: 'marker-order' }
  }
  const withoutValidMarkers = enhanced.replace(markerPattern, '')
  if (withoutValidMarkers.includes(markerBase)) return { ok: false, reason: 'malformed-marker' }
  if (RESERVED_REFERENCE_CHARACTERS.test(withoutValidMarkers)) return { ok: false, reason: 'reserved-character' }
  if (withoutValidMarkers.trim() === '') return { ok: false, reason: 'empty-prose' }
  return { ok: true, matches }
}

/**
 * Restore markers into real reference spans. Every original marker must occur
 * exactly once and in the original order. Their surrounding prose is free, so
 * an @-reference can still move to the most natural place in the sentence.
 */
export function createEnhancedSnapshot(run, enhanced) {
  const validation = validateEnhancedStructure(run, enhanced)
  if (!validation.ok) return null
  if (run.references.length === 0) {
    return {
      text: run.originalDraft.slice(0, run.argumentStart) + enhanced,
      references: [],
      ...(run.command === undefined ? {} : { command: { token: run.command.token } }),
    }
  }
  const references = []
  let argumentText = ''
  let cursor = 0
  for (const match of validation.matches) {
    const reference = run.references[match.index]
    const before = enhanced.slice(cursor, match.start)
    argumentText += before
    const offset = run.argumentStart + argumentText.length
    references.push(copyReference(reference, offset))
    argumentText += reference.clipboardText
    cursor = match.end
  }
  argumentText += enhanced.slice(cursor)
  return {
    text: run.originalDraft.slice(0, run.argumentStart) + argumentText,
    references,
    ...(run.command === undefined ? {} : { command: { token: run.command.token } }),
  }
}

function sameChipDefinition(left, right) {
  return left.source === right.source && left.ref === right.ref && left.label === right.label
    && left.clipboardText === right.clipboardText && left.appearance === right.appearance
    && left.invalid === right.invalid
}

/** Plain-text gaps around the existing chips, in original detect coordinates. */
function referenceGaps(structure) {
  const gaps = []
  let detectCursor = structure.detectArgumentStart
  let clipboardCursor = structure.argumentStart
  let chipSavings = 0
  for (const reference of structure.references) {
    const detectStart = structure.detectArgumentStart + reference.offset - structure.argumentStart - chipSavings
    gaps.push({
      start: detectCursor,
      end: detectStart,
      text: structure.snapshot.text.slice(clipboardCursor, reference.offset),
    })
    detectCursor = detectStart + 1
    clipboardCursor = reference.offset + reference.length
    chipSavings += reference.length - 1
  }
  gaps.push({
    start: detectCursor,
    end: structure.detectLength,
    text: structure.snapshot.text.slice(clipboardCursor),
  })
  return gaps
}

/** Enhanced plain-text segments between the same ordered chips. */
function targetSegments(target, argumentStart) {
  const segments = []
  let cursor = argumentStart
  for (const reference of target.references) {
    segments.push(target.text.slice(cursor, reference.offset))
    cursor = reference.offset + reference.length
  }
  segments.push(target.text.slice(cursor))
  return segments
}

/** Best-effort synchronous rollback; no external edit can interleave this loop. */
function rollbackReferenceEdits(actions, applied, initialRev, detectLength) {
  let rev = initialRev
  for (let index = applied.length - 1; index >= 0; index -= 1) {
    const edit = applied[index]
    if (!actions.insertText(edit.originalText, {
      start: edit.start,
      end: edit.start + edit.replacement.length,
      draftRev: rev,
    })) return false
    rev = actions.captureInsertion().draftRev
  }
  return actions.insertText('', { start: detectLength, end: detectLength + 1, draftRev: rev })
}

/**
 * Rewrite only the plain-text gaps around existing command/reference nodes.
 * No chip is deleted, recreated, or converted to text. A document-end guard
 * rejects unknown atomic nodes (for example quotes) before gap editing starts.
 */
function replaceReferenceText(actions, input, target) {
  const structure = readStructure(input)
  if (structure === null || structure.references.length === 0
    || structure.references.length !== target.references.length
    || structure.command?.token !== target.command?.token
    || structure.snapshot.text.slice(0, structure.argumentStart) !== target.text.slice(0, structure.argumentStart)) return false
  for (let index = 0; index < structure.references.length; index += 1) {
    if (!sameChipDefinition(structure.references[index], target.references[index])) return false
  }
  const gaps = referenceGaps(structure)
  const segments = targetSegments(target, structure.argumentStart)
  if (gaps.length !== segments.length) return false

  // Besides checking live phase/revision, this proves the computed document
  // end really maps. The last gap consumes this sentinel on success.
  if (!actions.insertText(' ', {
    start: structure.detectLength, end: structure.detectLength, draftRev: input.draftRev,
  })) return false
  let rev = actions.captureInsertion().draftRev
  const applied = []
  for (let index = gaps.length - 1; index >= 0; index -= 1) {
    const gap = gaps[index]
    const last = index === gaps.length - 1
    const replacement = segments[index]
    if (!actions.insertText(replacement, {
      start: gap.start,
      end: gap.end + (last ? 1 : 0),
      draftRev: rev,
    })) {
      rollbackReferenceEdits(actions, applied, rev, structure.detectLength)
      return false
    }
    applied.push({
      start: gap.start,
      originalText: gap.text + (last ? ' ' : ''),
      replacement,
    })
    rev = actions.captureInsertion().draftRev
  }
  actions.persistDraft()
  return true
}

/**
 * Apply one enhanced draft without auto-sending. Plain text and command-only
 * drafts replace just their editable text span, retaining the actual command
 * chip. Reference-bearing drafts rewrite only the text gaps around the chips.
 */
export function applyEnhancedDraft(actions, input, run, enhanced) {
  if (enhancementBlockReason(input) !== null || input.draftRev !== run.draftRev || input.draft !== run.originalDraft) return false
  const snapshot = createEnhancedSnapshot(run, enhanced)
  if (snapshot === null) return false
  if (run.references.length !== 0) return replaceReferenceText(actions, input, snapshot)
  const applied = actions.insertText(snapshot.text.slice(run.argumentStart), {
    start: run.detectArgumentStart,
    end: run.detectArgumentEnd,
    draftRev: run.draftRev,
  })
  if (!applied) return false
  actions.persistDraft()
  return true
}

/** An undo snapshot belongs only to its originating Session. */
export function canRestoreEnhancement(currentSessionId, undoSessionId) {
  return currentSessionId === undoSessionId
}

/** Whether the composer can offer inline undo for the unchanged semantic result. */
export function canUndoEnhancement(undo, input, sessionId, removed = false) {
  return undo !== null && undo !== undefined
    && canRestoreEnhancement(sessionId, undo.sessionId)
    && enhancementBlockReason(input, removed) === null
    && sameSnapshot(snapshotOfInput(input), undo.enhanced)
}

/** Restore only the unchanged enhanced result; newer edits are never overwritten. */
export function restoreOriginalDraft(actions, input, original, enhanced) {
  if (enhancementBlockReason(input) !== null || !sameSnapshot(snapshotOfInput(input), enhanced)) return false
  if (original.references.length !== 0 || enhanced.references.length !== 0) return replaceReferenceText(actions, input, original)
  const structure = readStructure(input)
  if (structure === null) return false
  if ((original.command !== undefined || enhanced.command !== undefined) && structure.command === undefined) return false
  const originalStart = original.command?.token.length ?? 0
  const applied = actions.insertText(original.text.slice(originalStart), {
    start: structure.detectArgumentStart,
    end: structure.detectArgumentEnd,
    draftRev: input.draftRev,
  })
  if (!applied) return false
  actions.persistDraft()
  return true
}

const KNOWN_ERROR_CODES = new Set([
  'empty-input',
  'input-too-large',
  'unavailable',
  'timeout',
  'truncated',
  'structure-mismatch',
  'invalid-output',
])

/** Map carrier and business errors to a stable locale key without exposing provider details. */
export function enhancementErrorKey(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  const suffix = code.startsWith('promptEnhancer/') ? code.slice('promptEnhancer/'.length) : ''
  return KNOWN_ERROR_CODES.has(suffix)
    ? `error.${suffix}`
    : 'error.failed'
}
