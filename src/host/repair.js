/**
 * Convert a structural validation failure into a model-facing correction
 * instruction, and frame the one-shot repair request.
 */

function describeStructureViolation(payload, validation) {
  const expectedMarkers = payload.references?.map(reference => reference.marker) ?? []
  switch (validation.reason) {
    case 'command-prefix':
      return `Your response started with the slash command prefix "${validation.prefix}". Rewrite only the command arguments without any "${validation.prefix}" prefix.`
    case 'missing-marker': {
      const missing = validation.missing.join(', ')
      const details = (payload.references ?? [])
        .filter(reference => validation.missing.includes(reference.marker))
        .map(reference => `${reference.marker} (represents "${reference.clipboardText}" / "${reference.label}")`)
        .join('; ')
      const dupPart = validation.duplicated?.length > 0
        ? ` Also do not repeat: ${validation.duplicated.map(item => `${item.marker} (${item.count} times)`).join(', ')}.`
        : ''
      return `Your response omitted required reference marker(s): ${missing}. Keep every marker verbatim and do NOT replace it with its label or clipboardText: ${details}.${dupPart}`
    }
    case 'duplicate-marker': {
      const duplicates = validation.duplicated.map(item => `${item.marker} (${item.count} times)`).join(', ')
      return `Your response repeated reference marker(s): ${duplicates}. Each required marker (${expectedMarkers.join(', ')}) must appear EXACTLY ONCE in order. When mentioning the same target again in other sections, use plain wording or a pronoun instead of repeating the marker.`
    }
    case 'marker-order':
      return `Your response changed the order of reference markers. Keep them in this exact order: ${expectedMarkers.join(', ')}.`
    case 'invented-marker': {
      const extra = validation.invented.join(', ')
      const missingPart = validation.missing?.length > 0 ? ` Missing required marker(s): ${validation.missing.join(', ')}.` : ''
      return `Your response contained unexpected marker(s): ${extra}.${missingPart} Include ONLY the exact listed markers (${expectedMarkers.join(', ')}), each verbatim and exactly once in order.`
    }
    case 'malformed-marker':
      return `Your response contained a malformed reference marker. Include ONLY the exact listed markers (${expectedMarkers.join(', ')}), each verbatim and exactly once in order.`
    case 'empty-prose':
      return `Your response contained only reference markers with no prompt text. Include the rewritten prompt text around the required markers (${expectedMarkers.join(', ')}).`
    case 'reserved-character':
      return 'Your response contained a reserved control character. Return plain rewritten prompt text only.'
    default:
      return 'Your response did not satisfy the command or reference marker preservation rules.'
  }
}

export function buildRepairPayload(payload, previousOutput, validation) {
  return JSON.stringify({
    task: 'repair-previous-rewrite',
    originalPayload: payload,
    previousOutput,
    violation: describeStructureViolation(payload, validation),
    instruction: 'Revise previousOutput to preserve the improved prompt wording while strictly fixing the violation. Return ONLY the corrected plain-text prompt with no JSON wrapper, explanation, or Markdown code fence.',
  })
}
