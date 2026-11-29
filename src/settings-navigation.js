import { DEFAULT_PROFILE_ID } from './profiles.js'

export const SETTINGS_SECTION_ID = 'prompt-enhancer'

/** Shared navigation intent for the composer-to-settings deep link. */
export function createSettingsNavigation() {
  const listeners = new Set()
  return {
    request: 0,
    handled: 0,
    profileId: DEFAULT_PROFILE_ID,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    notify() {
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * Open a settings section through the shell's store action registered on the
 * sidebar slot. The shell owns modal visibility and section selection.
 *
 * The native shell store is registered lazily — DSH mounts it only once the
 * client's `settings/describe` remote access becomes available, which can
 * happen after this menu item is clicked. So when no store is present yet,
 * wait briefly for one to appear via the slot subscription instead of
 * failing immediately.
 */
export function openSettingsSection(ctx, sectionId = SETTINGS_SECTION_ID, { timeoutMs = 5000 } = {}) {
  const attempt = () => {
    const entries = ctx.slots.entries('sidebar.settings') ?? []
    for (const entry of entries) {
      for (const store of [entry?.store, entry?.options?.store]) {
        if (store === undefined || store === null) continue
        const candidates = [store]
        try { if (typeof store.create === 'function') candidates.unshift(store.create()) } catch {}
        for (const instance of candidates) {
          const action = instance?.actions?.openSection
          if (typeof action === 'function') {
            action(sectionId)
            return true
          }
        }
      }
    }
    return false
  }
  if (attempt()) return true
  return new Promise((resolve, reject) => {
    const unsubscribe = ctx.slots.subscribe?.('sidebar.settings', () => {
      if (attempt()) { cleanup(); resolve(true) }
    })
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Settings navigation is unavailable'))
    }, timeoutMs)
    function cleanup() {
      clearTimeout(timer)
      try { unsubscribe?.() } catch {}
    }
  })
}

/** Open the settings page and ask it to reveal one profile's prompt. */
export async function openPromptConfiguration(ctx, navigation, profileId) {
  const previousRequest = navigation.request
  const previousProfile = navigation.profileId
  navigation.request += 1
  navigation.profileId = typeof profileId === 'string' && profileId !== '' ? profileId : undefined
  try {
    const opened = await openSettingsSection(ctx, SETTINGS_SECTION_ID)
    navigation.notify?.()
    return opened
  } catch (error) {
    navigation.request = previousRequest
    navigation.profileId = previousProfile
    throw error
  }
}
