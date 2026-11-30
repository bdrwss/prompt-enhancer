/**
 * Portable profile exchange: one JSON document holds every custom profile the
 * user created, with no credentials and no runtime identity.
 *
 * Parsing is intentionally strict and bounded. An imported file is untrusted
 * input that ends up in the Host configuration, so the module re-checks every
 * field against the Host schema ranges (temperature 0–2, prompt ≤ 65 536 chars)
 * before the caller writes anything. Ids are never taken from the file: the
 * merge step assigns fresh ids and de-duplicates names, so an import can only
 * add profiles and can never overwrite or shadow an existing one.
 */

import { nextProfileId } from './helpers.js'

export const TRANSFER_FORMAT = 'promptcraft-profiles'
export const TRANSFER_VERSION = 1
export const MAX_IMPORT_PROFILES = 100
export const MAX_IMPORT_BYTES = 256 * 1024
const MAX_NAME_LENGTH = 120
const MAX_PROMPT_LENGTH = 65536

const IMPORT_ERROR_KEYS = {
  empty: 'importEmpty',
  'too-large': 'importTooLarge',
  'too-many': 'importTooMany',
  'invalid-json': 'importInvalid',
  'wrong-format': 'importInvalid',
  'wrong-version': 'importInvalid',
  'invalid-profile': 'importInvalid',
}

/** Locale key describing why an import file was rejected. */
export function importErrorMessage(reason, t) {
  return t(IMPORT_ERROR_KEYS[reason] ?? 'importInvalid')
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Serialize custom profiles into the exchange document.
 * @param profiles - persisted custom profiles in display order.
 * @returns pretty-printed JSON ending in one newline.
 */
export function serializeProfiles(profiles) {
  const document = {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    profiles: profiles.map(profile => ({
      name: profile.name,
      provider: profile.provider,
      model: profile.model,
      temperature: profile.temperature,
      reasoningEffort: profile.reasoningEffort ?? '',
      prompt: profile.prompt,
    })),
  }
  return `${JSON.stringify(document, null, 2)}\n`
}

/** Suggested download name for today's export. */
export function exportFilename(date = new Date()) {
  const year = String(date.getFullYear())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `promptcraft-profiles-${year}-${month}-${day}.json`
}

function normalizeProfile(raw) {
  if (!isRecord(raw)) return undefined
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (name === '' || name.length > MAX_NAME_LENGTH) return undefined
  const provider = typeof raw.provider === 'string' ? raw.provider.trim() : ''
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  if (provider === '' || model === '') return undefined
  const temperature = raw.temperature
  if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) return undefined
  const reasoningEffort = raw.reasoningEffort ?? ''
  if (typeof reasoningEffort !== 'string') return undefined
  const prompt = typeof raw.prompt === 'string' ? raw.prompt : ''
  if (prompt.trim() === '' || prompt.length > MAX_PROMPT_LENGTH) return undefined
  return { name, provider, model, temperature, reasoningEffort, prompt }
}

/**
 * Parse and validate an exchange document.
 * @param text - raw file contents.
 * @returns `{ ok: true, profiles }` with normalized profiles, or
 * `{ ok: false, reason }` where reason is an import error key suffix.
 */
export function parseProfilesFile(text) {
  if (typeof text !== 'string') return { ok: false, reason: 'invalid-json' }
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) return { ok: false, reason: 'too-large' }
  let document
  try {
    document = JSON.parse(trimmed)
  } catch {
    return { ok: false, reason: 'invalid-json' }
  }
  if (!isRecord(document) || document.format !== TRANSFER_FORMAT) return { ok: false, reason: 'wrong-format' }
  if (document.version !== TRANSFER_VERSION) return { ok: false, reason: 'wrong-version' }
  if (!Array.isArray(document.profiles)) return { ok: false, reason: 'invalid-json' }
  if (document.profiles.length === 0) return { ok: false, reason: 'no-profiles' }
  if (document.profiles.length > MAX_IMPORT_PROFILES) return { ok: false, reason: 'too-many' }
  const profiles = []
  for (const raw of document.profiles) {
    const normalized = normalizeProfile(raw)
    if (normalized === undefined) return { ok: false, reason: 'invalid-profile' }
    profiles.push(normalized)
  }
  return { ok: true, profiles }
}

function uniqueName(profiles, base) {
  if (!profiles.some(profile => profile.name === base)) return base
  let index = 2
  while (profiles.some(profile => profile.name === `${base} ${index}`)) index += 1
  return `${base} ${index}`
}

/**
 * Append imported profiles to the existing list with fresh ids and unique names.
 * @returns `{ profiles, added }` where `profiles` is the complete next list.
 */
export function mergeImportedProfiles(existing, incoming) {
  const profiles = [...existing]
  const added = []
  for (const profile of incoming) {
    const created = {
      ...profile,
      id: nextProfileId(profiles),
      name: uniqueName(profiles, profile.name),
    }
    profiles.push(created)
    added.push(created)
  }
  return { profiles, added }
}

/**
 * Hand a JSON document to the browser as a file download.
 * @returns false when no DOM is available (SSR or the node test runner).
 */
export function downloadTextFile(filename, text) {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return false
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.click()
  anchor.remove?.()
  setTimeout(() => { URL.revokeObjectURL(url) }, 0)
  return true
}