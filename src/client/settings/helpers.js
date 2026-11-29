import { DEFAULT_PROFILE_ID, modelRouteValue, parseModelRouteValue } from '../../profiles.js'

export { modelRouteValue, parseModelRouteValue }

export function profileName(profile) {
  return profile?.name ?? ''
}

export function activeProfileName(value, t) {
  const active = value?.activeProfile ?? DEFAULT_PROFILE_ID
  if (active === DEFAULT_PROFILE_ID) return t('defaultProfile')
  return profileName(value?.profiles?.find(profile => profile.id === active)) || t('invalidActiveOption')
}

export function sameRoute(route, profile) {
  return route.provider === profile.provider && route.model === profile.model
}

export function routeLabel(route) {
  return `${route.name} · ${route.providerName}`
}

export function nextProfileId(profiles) {
  let index = 1
  while (profiles.some(profile => profile.id === `custom-${index}`)) index += 1
  return `custom-${index}`
}

export function nextProfileName(profiles, t) {
  let index = 1
  while (profiles.some(profile => profile.name === `${t('customProfileName')} ${index}`)) index += 1
  return `${t('customProfileName')} ${index}`
}

export function temperatureValue(draft) {
  if (draft === undefined) return Number.NaN
  if (typeof draft.temperature === 'number') return draft.temperature
  const text = String(draft.temperature).trim()
  return text === '' ? Number.NaN : Number(text)
}

export function validateDraft(draft, t, profiles = [], id = draft.id) {
  if (draft.name.trim() === '') return { ok: false, message: t('nameRequired') }
  if (profiles.some(profile => profile.id !== id && profile.name === draft.name.trim())) {
    return { ok: false, message: t('nameTaken') }
  }
  if (draft.provider === '' || draft.model === '') return { ok: false, message: t('modelRequired') }
  if (draft.prompt.trim() === '') return { ok: false, message: t('promptRequired') }
  const temperature = temperatureValue(draft)
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    return { ok: false, message: t('temperatureInvalid') }
  }
  return {
    ok: true,
    value: {
      ...draft,
      name: draft.name.trim(),
      temperature,
      prompt: draft.prompt,
    },
  }
}

export function sameDraft(left, right) {
  return left !== undefined && right !== undefined
    && left.name.trim() === right.name && left.provider === right.provider && left.model === right.model
    && temperatureValue(left) === right.temperature && left.reasoningEffort === right.reasoningEffort
    && left.prompt === right.prompt
}

export function isExactProfileMatch(draft, profile) {
  return draft !== undefined && profile !== undefined
    && draft.name === profile.name
    && draft.provider === profile.provider
    && draft.model === profile.model
    && String(draft.temperature) === String(profile.temperature)
    && draft.reasoningEffort === profile.reasoningEffort
    && draft.prompt === profile.prompt
}

export function extractProfileId(target) {
  // DSH MenuRegistry unwraps target.value before calling resolve(value, signal);
  // also tolerate the outer { kind, value } envelope for callers or tests that pass it directly.
  if (typeof target?.profileId === 'string' && target.profileId !== '') return target.profileId
  if (typeof target?.value?.profileId === 'string' && target.value.profileId !== '') return target.value.profileId
  return undefined
}

export function readActiveProfileId(form) {
  const active = form?.getSnapshot?.()?.value?.activeProfile
  return typeof active === 'string' && active !== '' ? active : undefined
}
