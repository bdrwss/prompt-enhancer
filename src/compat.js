import { DEFAULT_PROFILE_ID } from './profiles.js'

/**
 * Compatibility helpers that keep the plugin degrading instead of crashing when
 * DSH changes the shape of an internal value between releases.
 */

/** Unwrap a live (volatile) config handle; plain values pass through. */
export function readLive(value) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.get === 'function') {
    try { return value.get() } catch { return undefined }
  }
  return value
}

function isProfile(value) {
  return value !== null && typeof value === 'object'
    && ['id', 'name', 'provider', 'model', 'prompt'].every(key => typeof value[key] === 'string' && value[key] !== '')
    && typeof value.temperature === 'number' && Number.isFinite(value.temperature)
}

/**
 * Read the profile selection from any supported config shape. Unreadable values
 * fall back to the built-in default profile and report why.
 */
export function readProfileConfig(config) {
  const issues = []
  const rawActive = readLive(config?.activeProfile)
  const rawProfiles = readLive(config?.profiles)
  let profiles = []
  if (rawProfiles !== undefined && rawProfiles !== null) {
    const list = Array.isArray(rawProfiles) ? rawProfiles
      : (typeof rawProfiles?.[Symbol.iterator] === 'function' ? [...rawProfiles] : null)
    if (list === null) issues.push('profiles has an unsupported shape')
    else {
      profiles = list.filter(isProfile).map(profile => ({
        ...profile, reasoningEffort: typeof profile.reasoningEffort === 'string' ? profile.reasoningEffort : '',
      }))
      if (profiles.length !== list.length) issues.push('some profiles were unreadable and were skipped')
    }
  }
  let activeProfile = DEFAULT_PROFILE_ID
  if (typeof rawActive === 'string' && rawActive !== '') activeProfile = rawActive
  else if (rawActive !== undefined && rawActive !== null) issues.push('activeProfile has an unsupported shape')
  return { activeProfile, profiles, issues }
}

/** Report which DSH capabilities the client half depends on are missing. */
export function missingClientCapabilities(ctx) {
  const missing = []
  if (typeof ctx?.slots?.inject !== 'function' || typeof ctx?.slots?.register !== 'function') missing.push('slots')
  if (typeof ctx?.slots?.entries !== 'function') missing.push('slots.entries')
  if (typeof ctx?.contextMenus?.register !== 'function') missing.push('contextMenus')
  if (typeof ctx?.configForms?.get !== 'function') missing.push('configForms')
  return missing
}
