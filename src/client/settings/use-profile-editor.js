import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createCustomProfile, DEFAULT_PROFILE_ID } from '../../profiles.js'
import { useConfig } from './hooks.js'
import { useModelCatalog } from './models.js'
import {
  isExactProfileMatch, nextProfileId, nextProfileName,
  sameDraft, validateDraft,
} from './helpers.js'
import {
  exportFilename, importErrorMessage, mergeImportedProfiles, parseProfilesFile, serializeProfiles,
} from './transfer.js'

const EMPTY_PROFILES = []
export const PENDING_PROFILE_VALUE = '__dsh_pe_new_profile__'
const NOTICE_DURATION_MS = 1000

/**
 * Settings state machine for the Prompt enhancement section.
 *
 * Owns the config snapshot, the unsaved-draft state shared through
 * `draftStore`, the edit-session flags, the model catalog, and every
 * mutation action. Callers render the result; they never mutate settings
 * state directly.
 */
export function useProfileEditor({ form, navigation, draftStore, listModels, t }) {
  const snapshot = useConfig(form)
  const value = snapshot.value
  const active = value?.activeProfile ?? DEFAULT_PROFILE_ID
  const profiles = value?.profiles ?? EMPTY_PROFILES
  const activeProfile = active === DEFAULT_PROFILE_ID ? undefined : profiles.find(profile => profile.id === active)
  const activeExists = active === DEFAULT_PROFILE_ID || activeProfile !== undefined
  const [navVersion, setNavVersion] = useState(() => navigation?.request ?? 0)
  const [draftState, setDraftState] = useState(() => ({
    drafts: { ...(draftStore?.drafts ?? {}) },
    dirty: new Set(draftStore?.dirty ?? []),
  }))
  const [pendingProfile, setPendingProfile] = useState(() => (
    draftStore?.pending ? { ...draftStore.pending } : null
  ))
  const [detailsOpen, setDetailsOpen] = useState(() => Boolean(draftStore?.pending))
  const [promptOpen, setPromptOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(undefined)
  const [error, setError] = useState(undefined)
  const { models, loadModels } = useModelCatalog(listModels)
  const pendingRef = useRef(pendingProfile)
  pendingRef.current = pendingProfile
  const handledNavigation = useRef(navigation?.handled ?? 0)
  const noticeSeq = useRef(0)
  const isCreating = pendingProfile !== null

  useEffect(() => {
    if (notice === undefined) return undefined
    const timer = setTimeout(() => { setNotice(undefined) }, NOTICE_DURATION_MS)
    return () => { clearTimeout(timer) }
  }, [notice])

  useEffect(() => {
    if (typeof navigation?.subscribe !== 'function') return undefined
    return navigation.subscribe(() => { setNavVersion(navigation.request) })
  }, [navigation])

  useLayoutEffect(() => {
    if (navigation === undefined || navigation.request === handledNavigation.current) return
    handledNavigation.current = navigation.request
    navigation.handled = navigation.request
    setConfirmDelete(undefined)
    setNotice(undefined)
    setError(undefined)
    setDetailsOpen(false)
    setPromptOpen(false)
  }, [navigation, navVersion])

  useEffect(() => {
    if (value === undefined) return
    setDraftState(current => {
      const nextDrafts = {}
      const nextDirty = new Set()
      for (const profile of profiles) {
        const existing = current.drafts[profile.id]
        if (current.dirty.has(profile.id) && existing !== undefined && !isExactProfileMatch(existing, profile)) {
          nextDrafts[profile.id] = existing
          nextDirty.add(profile.id)
        } else {
          nextDrafts[profile.id] = { ...profile }
        }
      }
      return { drafts: nextDrafts, dirty: nextDirty }
    })
  }, [value, profiles])

  useEffect(() => {
    draftStore.drafts = draftState.drafts
    draftStore.dirty = draftState.dirty
    draftStore.pending = pendingProfile
  }, [draftStore, draftState, pendingProfile])

  const draft = isCreating
    ? pendingProfile
    : (active === DEFAULT_PROFILE_ID || !activeExists ? undefined : draftState.drafts[active] ?? activeProfile)
  const dirty = !isCreating && active !== DEFAULT_PROFILE_ID && activeExists && draftState.dirty.has(active)
  const writable = snapshot.writable === true && snapshot.status === 'ready'
  const validation = draft === undefined ? null : validateDraft(draft, t, profiles, isCreating ? null : draft.id)

  const write = async (ops, successMessage, failureMessage = t('saveFailed')) => {
    if (busy) return false
    setBusy(true)
    try {
      const accepted = await form.mutate(ops)
      if (!accepted) {
        setNotice(undefined)
        setError(failureMessage)
        return false
      }
      setError(undefined)
      setNotice(successMessage === undefined || successMessage === null || successMessage === ''
        ? undefined
        : { id: ++noticeSeq.current, text: successMessage })
      return true
    } catch {
      setNotice(undefined)
      setError(failureMessage)
      return false
    } finally {
      setBusy(false)
    }
  }

  const cancelCreate = () => {
    if (busy) return
    setPendingProfile(null)
    setDetailsOpen(false)
    setConfirmDelete(undefined)
    setPromptOpen(false)
    setError(undefined)
    setNotice(undefined)
  }

  const updateDraft = patch => {
    if (isCreating) {
      setPendingProfile(current => current === null ? null : { ...current, ...patch })
      return
    }
    if (active === DEFAULT_PROFILE_ID || activeProfile === undefined) return
    const id = active
    const persisted = activeProfile
    setDraftState(current => {
      const nextDraft = { ...(current.drafts[id] ?? persisted), ...patch }
      const nextDirty = new Set(current.dirty)
      if (isExactProfileMatch(nextDraft, persisted)) nextDirty.delete(id)
      else nextDirty.add(id)
      return {
        drafts: { ...current.drafts, [id]: nextDraft },
        dirty: nextDirty,
      }
    })
  }

  const selectProfile = async nextId => {
    if (nextId === PENDING_PROFILE_VALUE) return
    if (isCreating && nextId === active) {
      cancelCreate()
      return
    }
    if (nextId === active || !writable) return
    if (nextId !== DEFAULT_PROFILE_ID && !profiles.some(profile => profile.id === nextId)) return
    const accepted = await write(
      [{ op: 'set', path: ['activeProfile'], value: nextId }],
      t('activeSaved'),
      t('activateFailed'),
    )
    if (accepted) {
      setPendingProfile(null)
      if (isCreating) setDetailsOpen(false)
      setConfirmDelete(undefined)
      setPromptOpen(false)
    }
  }

  const save = async () => {
    if (draft === undefined || validation === null || !validation.ok) {
      if (validation !== null) {
        setNotice(undefined)
        setError(validation.message)
      }
      return
    }
    if (isCreating) {
      const createdId = profiles.some(profile => profile.id === validation.value.id)
        ? nextProfileId(profiles)
        : validation.value.id
      const created = { ...validation.value, id: createdId }
      const accepted = await write(
        [
          { op: 'set', path: ['profiles'], value: [...profiles, created] },
          { op: 'set', path: ['activeProfile'], value: created.id },
        ],
        t('profileCreated'),
      )
      if (!accepted) return
      const latestPending = pendingRef.current
      setPendingProfile(null)
      setDetailsOpen(false)
      setPromptOpen(false)
      if (latestPending !== null && !sameDraft(latestPending, created)) {
        const migrated = { ...latestPending, id: created.id }
        setDraftState(current => {
          const nextDirty = new Set(current.dirty)
          nextDirty.add(created.id)
          return {
            drafts: { ...current.drafts, [created.id]: migrated },
            dirty: nextDirty,
          }
        })
      }
      setConfirmDelete(undefined)
      return
    }
    const targetId = draft.id
    const savedProfile = validation.value
    const nextProfiles = profiles.map(profile => profile.id === targetId ? savedProfile : profile)
    const accepted = await write(
      [{ op: 'set', path: ['profiles'], value: nextProfiles }],
      t('saved'),
    )
    if (accepted) {
      setDraftState(current => {
        const latest = current.drafts[targetId]
        if (latest !== undefined && !sameDraft(latest, savedProfile)) return current
        const nextDirty = new Set(current.dirty)
        nextDirty.delete(targetId)
        return {
          drafts: { ...current.drafts, [targetId]: { ...savedProfile } },
          dirty: nextDirty,
        }
      })
      setConfirmDelete(undefined)
      // A completed save ends the edit session: collapse back to the summary view.
      setDetailsOpen(false)
      setPromptOpen(false)
    }
  }

  const addProfile = () => {
    if (busy || !writable || isCreating || models.status !== 'ready' || models.routes.length === 0) return
    const id = nextProfileId(profiles)
    let profile
    try {
      profile = createCustomProfile(models.routes, profiles, id, nextProfileName(profiles, t))
    } catch {
      setNotice(undefined)
      setError(t('modelsEmpty'))
      return
    }
    setPendingProfile(profile)
    setDetailsOpen(true)
    setConfirmDelete(undefined)
    setPromptOpen(false)
    setError(undefined)
    setNotice(undefined)
  }

  /** Payload for the export button, or undefined when there is nothing to export. */
  const exportProfiles = () => {
    if (profiles.length === 0) return undefined
    return { filename: exportFilename(), text: serializeProfiles(profiles) }
  }

  /** Validate one exchange file and append its profiles in a single write. */
  const importProfiles = async text => {
    if (busy) return false
    if (!writable) {
      setNotice(undefined)
      setError(t('readOnly'))
      return false
    }
    if (isCreating) {
      setNotice(undefined)
      setError(t('importWhileEditing'))
      return false
    }
    const parsed = parseProfilesFile(text)
    if (!parsed.ok) {
      setNotice(undefined)
      setError(importErrorMessage(parsed.reason, t))
      return false
    }
    const { profiles: merged, added } = mergeImportedProfiles(profiles, parsed.profiles)
    const accepted = await write(
      [{ op: 'set', path: ['profiles'], value: merged }],
      t('importedProfiles').replace('{count}', String(added.length)),
      t('importFailed'),
    )
    if (accepted) {
      setConfirmDelete(undefined)
      setPromptOpen(false)
    }
    return accepted
  }

  /** Surface a page-level failure, such as a file that could not be read. */
  const reportError = message => {
    setNotice(undefined)
    setError(message)
  }

  const discard = () => {
    if (isCreating || draft === undefined || activeProfile === undefined) return
    const id = draft.id
    setDraftState(current => {
      const nextDirty = new Set(current.dirty)
      nextDirty.delete(id)
      return {
        drafts: { ...current.drafts, [id]: { ...activeProfile } },
        dirty: nextDirty,
      }
    })
    setConfirmDelete(undefined)
    setError(undefined)
    setNotice(undefined)
    // Discarding ends the edit session: collapse back to the summary view.
    setDetailsOpen(false)
    setPromptOpen(false)
  }

  /** First click arms the inline confirm state; a second click deletes. */
  const requestDelete = async () => {
    if (isCreating || draft === undefined) return
    const id = draft.id
    if (confirmDelete !== id) {
      setConfirmDelete(id)
      return
    }
    const nextProfiles = profiles.filter(profile => profile.id !== id)
    const accepted = await write(
      [
        { op: 'set', path: ['profiles'], value: nextProfiles },
        { op: 'set', path: ['activeProfile'], value: DEFAULT_PROFILE_ID },
      ],
      t('saved'),
    )
    if (accepted) {
      setDraftState(current => {
        const nextDrafts = { ...current.drafts }
        delete nextDrafts[id]
        const nextDirty = new Set(current.dirty)
        nextDirty.delete(id)
        return { drafts: nextDrafts, dirty: nextDirty }
      })
      setDetailsOpen(false)
      setPromptOpen(false)
      setConfirmDelete(undefined)
    }
  }

  /** Expand or collapse the editor; collapsing also closes prompt and delete-confirm. */
  const toggleDetails = () => {
    if (detailsOpen) {
      setDetailsOpen(false)
      setPromptOpen(false)
      setConfirmDelete(undefined)
    } else {
      setDetailsOpen(true)
    }
  }

  const togglePrompt = () => { setPromptOpen(open => !open) }

  const addDisabled = busy || !writable || isCreating || models.status !== 'ready' || models.routes.length === 0
  const addTitle = !writable
    ? t('readOnly')
    : isCreating
      ? t('addProfilePending')
      : (models.status === 'ready' && models.routes.length > 0 ? t('addProfile') : t('addProfileDisabled'))
  const showModelStatus = models.status !== 'ready' || models.routes.length === 0
  const showDetailsToggle = isCreating || activeExists
  const readOnlyNotice = snapshot.status === 'ready' && !snapshot.writable
  const hasNotices = !activeExists || readOnlyNotice || error !== undefined || notice !== undefined
  const pendingLabel = pendingProfile === null
    ? ''
    : `${pendingProfile.name.trim() || t('newProfile')} · ${t('unsavedNew')}`

  return {
    snapshot,
    value,
    active,
    profiles,
    activeProfile,
    activeExists,
    models,
    loadModels,
    busy,
    notice,
    error,
    pendingProfile,
    detailsOpen,
    promptOpen,
    confirmDelete,
    draft,
    dirty,
    writable,
    validation,
    isCreating,
    addDisabled,
    addTitle,
    showModelStatus,
    showDetailsToggle,
    readOnlyNotice,
    hasNotices,
    pendingLabel,
    actions: {
      write,
      cancelCreate,
      updateDraft,
      selectProfile,
      save,
      addProfile,
      discard,
      requestDelete,
      toggleDetails,
      togglePrompt,
      exportProfiles,
      importProfiles,
      reportError,
    },
  }
}
