import { BlockAssembler } from '@deepseek-ai/dsh-llm'
import { failure } from './errors.js'
import { PAYLOAD_ENVELOPE_KEYS } from './schema.js'

function unwrapJsonPromptEnvelope(text, originalPrompt) {
  if (typeof originalPrompt === 'string' && originalPrompt.trimStart().startsWith('{')) return text
  if (!text.startsWith('{') || !text.endsWith('}')) return text
  try {
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return text
    const keys = Object.keys(parsed)
    if (keys.length === 0 || !keys.every(key => PAYLOAD_ENVELOPE_KEYS.has(key))) return text
    if (typeof parsed.prompt === 'string' && parsed.prompt.trim() !== '') return parsed.prompt.trim()
  } catch { /* Not a JSON payload envelope; keep the text verbatim. */ }
  return text
}

/** Trim only the completed response; never trim individual deltas. */
export function normalizeEnhancedText(raw, originalPrompt = '') {
  let text = raw.trim()
  const fenced = /^```[^\r\n]*\r?\n([\s\S]*?)\r?\n```$/.exec(text)
  if (fenced) text = fenced[1].trim()
  text = unwrapJsonPromptEnvelope(text, originalPrompt)
  if (text === '') throw failure('invalid-output', 'The model returned an empty prompt')
  return text
}

/**
 * Aggregate one model stream, accepting only an explicit normal stop and text/reasoning blocks.
 * Exported for deterministic stream tests.
 */
export async function collectEnhancedText(chunks, { maxOutputBytes, signal, originalPrompt = '' }) {
  const assembler = new BlockAssembler()
  const deltaBytes = new Map()
  let outputBytes = 0
  let terminal
  for await (const chunk of chunks) {
    signal?.throwIfAborted()
    if (chunk.type === 'block-start' && chunk.blockType !== 'text' && chunk.blockType !== 'reasoning') {
      throw failure('invalid-output', 'The model returned unsupported content')
    }
    if (chunk.type === 'block-end' && chunk.block.type !== 'text' && chunk.block.type !== 'reasoning') {
      throw failure('invalid-output', 'The model returned unsupported content')
    }
    if (chunk.type === 'tool-call-delta') {
      throw failure('invalid-output', 'The model returned a tool call instead of a prompt')
    }
    if (chunk.type === 'text-delta') {
      const bytes = Buffer.byteLength(chunk.text, 'utf8')
      deltaBytes.set(chunk.index, (deltaBytes.get(chunk.index) ?? 0) + bytes)
      outputBytes += bytes
    }
    if (chunk.type === 'block-end' && chunk.block.type === 'text' && !deltaBytes.has(chunk.index)) {
      outputBytes += Buffer.byteLength(chunk.block.text, 'utf8')
    }
    if (outputBytes > maxOutputBytes) throw failure('invalid-output', 'The enhanced prompt is too large')
    if (chunk.type === 'finish') terminal = chunk.reason
    assembler.push(chunk)
  }
  signal?.throwIfAborted()
  if (terminal === undefined) throw failure('invalid-output', 'The model response had no terminal state')
  if (terminal.kind === 'error' || terminal.kind === 'aborted') {
    throw failure('failed', 'The model request did not complete')
  }
  if (terminal.kind === 'max-tokens') {
    throw failure('truncated', 'The model response was truncated at the token limit')
  }
  if (terminal.kind !== 'stop') throw failure('invalid-output', 'The model response was incomplete')
  const raw = assembler.blocks().filter(block => block.type === 'text').map(block => block.text).join('')
  const text = normalizeEnhancedText(raw, originalPrompt)
  if (Buffer.byteLength(text, 'utf8') > maxOutputBytes) {
    throw failure('invalid-output', 'The enhanced prompt is too large')
  }
  return text
}
