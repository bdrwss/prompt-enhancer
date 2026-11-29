/**
 * Unsaved-edit store shared by every settings-page mount, so drafts survive
 * closing and reopening the settings panel within one page session.
 */
export function createProfileDraftStore() {
  return { drafts: Object.create(null), dirty: new Set(), pending: null }
}
