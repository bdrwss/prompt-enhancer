import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import {
  applyEnhancedDraft, canRestoreEnhancement, canUndoEnhancement, createEnhancedSnapshot, createEnhancementRun,
  enhancementBlockReason, enhancementErrorKey, hasDraftText, restoreOriginalDraft,
} from '../../workflow.js'
import { SpinnerIcon, SparkleIcon, UndoIcon } from '../icons.js'
import { Styles } from '../styles.js'
import { Tooltip } from './tooltip.js'
import { Toast } from './toast.js'

const h = React.createElement

function runMatchesCurrentInput(run, current) {
  return current.sessionId === run.sessionId
    && current.input.draft === run.originalDraft
    && current.input.draftRev === run.draftRev
    && enhancementBlockReason(current.input, current.removed) === null
}

/**
 * The sparkle button in the composer tool row. Enhances the draft without
 * sending it, shows inline progress, supports cancellation, inline undo, a
 * right-click deep link into profile settings, and success/error toasts.
 */
export function EnhancePromptButton({ sessionId, useSession, useInput, inputActions, enhance, profileForm, useContextMenu, t }) {
  const input = useInput(state => state)
  const profileSnapshot = useSyncExternalStore(
    listener => profileForm.subscribe(listener),
    () => profileForm.getSnapshot(),
  )
  // Leave undefined while settings are still loading so right-click does not
  // prematurely force the default profile before the active custom profile loads.
  const profileId = typeof profileSnapshot.value?.activeProfile === 'string' && profileSnapshot.value.activeProfile !== ''
    ? profileSnapshot.value.activeProfile
    : undefined
  const { getTriggerProps } = useContextMenu()
  // The sparkle has nothing to enhance while the draft has no text; keep it out of the composer row.
  const visible = hasDraftText(input)
  const removed = useSession(state => state.removed) ?? false
  const [busy, setBusy] = useState(false)
  const [undoState, setUndoState] = useState(null)
  const [toast, setToast] = useState(null)
  const [toastPaused, setToastPaused] = useState(false)
  const [tooltip, setTooltip] = useState(null)
  const runRef = useRef(null)
  const buttonRef = useRef(null)
  const latest = useRef(null)
  const tooltipId = useId()
  const tooltipTimer = useRef(null)
  latest.current = { input, inputActions, sessionId, removed, profileId }

  const closeToast = useCallback(() => {
    setToast(null)
    setToastPaused(false)
  }, [])
  const setToastPausedCallback = useCallback(value => { setToastPaused(value) }, [])
  const showError = text => {
    setToastPaused(false)
    setToast({ kind: 'error', text, sessionId: latest.current.sessionId })
  }
  const showSuccess = text => {
    setToastPaused(false)
    setToast({ kind: 'success', text, sessionId: latest.current.sessionId })
  }
  const showInfo = text => {
    setToastPaused(false)
    setToast({ kind: 'info', text, sessionId: latest.current.sessionId })
  }

  useEffect(() => {
    setUndoState(null)
    setToast(null)
    setToastPaused(false)
    setTooltip(null)
  }, [sessionId])

  useEffect(() => {
    if (undoState === null || canUndoEnhancement(undoState, input, sessionId, removed)) return
    setUndoState(current => current === undoState ? null : current)
  }, [sessionId, input.draft, input.phase, input.claim, input.occurrences, removed, undoState])

  useEffect(() => {
    const active = runRef.current
    if (active === null || active.applying === true) return
    if (runMatchesCurrentInput(active, latest.current)) return
    runRef.current = null
    active.controller.abort()
    setBusy(false)
  }, [sessionId, input.draft, input.draftRev, input.phase, input.claim, input.occurrences, removed])

  useEffect(() => {
    if (!visible) setTooltip(null)
  }, [visible])

  useEffect(() => () => {
    runRef.current?.controller.abort()
    runRef.current = null
  }, [])

  const reason = busy ? null : enhancementBlockReason(input, removed)
  const undoAvailable = !busy && canUndoEnhancement(undoState, input, sessionId, removed)
  const label = busy ? t('cancel') : undoAvailable ? t('undo') : reason === null ? t('enhance') : t(reason)
  const unavailable = !busy && !undoAvailable && reason !== null

  const cancelEnhancement = () => {
    const active = runRef.current
    if (active === null || active.applying === true) return
    // Invalidate the run before aborting so its rejection cannot surface as a failure.
    runRef.current = null
    active.controller.abort()
    setBusy(false)
    showInfo(t('cancelled'))
  }

  const runEnhancement = async () => {
    if (runRef.current !== null) return
    const blockReason = enhancementBlockReason(input, removed)
    if (blockReason !== null) return
    const prepared = createEnhancementRun(input)
    if (prepared === null) return
    const controller = new AbortController()
    const run = {
      ...prepared,
      controller,
      sessionId,
    }
    runRef.current = run
    setUndoState(null)
    setToast(null)
    setToastPaused(false)
    setBusy(true)
    try {
      const result = await enhance({
        sessionId,
        prompt: run.prompt,
        ...(run.command === undefined ? {} : { command: { name: run.command.name } }),
        ...(run.requestReferences.length === 0 ? {} : { references: run.requestReferences }),
      }, controller.signal)
      if (runRef.current !== run) return
      const current = latest.current
      if (!runMatchesCurrentInput(run, current)) {
        // A rendered edit or Session change has already cancelled this run; fail quietly.
        runRef.current = null
        controller.abort()
        setBusy(false)
        return
      }
      if (!result.ok) {
        showError(t(enhancementErrorKey(result.error)))
        return
      }
      const enhancedSnapshot = createEnhancedSnapshot(run, result.value.text)
      if (enhancedSnapshot === null) {
        showError(t('error.structure-mismatch'))
        return
      }
      // The programmatic replacement changes draft/draftRev; it is not a user edit racing the request.
      run.applying = true
      if (!applyEnhancedDraft(current.inputActions, current.input, run, result.value.text)) {
        showError(t('conflict'))
        return
      }
      setUndoState({ sessionId, original: run.original, enhanced: enhancedSnapshot })
      showSuccess(t('applied'))
    } catch (_error) {
      if (runRef.current !== run) return
      if (!runMatchesCurrentInput(run, latest.current)) {
        runRef.current = null
        setBusy(false)
        return
      }
      showError(t('error.failed'))
    } finally {
      if (runRef.current === run) {
        runRef.current = null
        setBusy(false)
      }
    }
  }

  const undoEnhancement = () => {
    if (undoState === null || busy) return
    const undo = undoState
    const current = latest.current
    if (!canRestoreEnhancement(current.sessionId, undo.sessionId)) {
      setUndoState(null)
      return
    }
    if (!canUndoEnhancement(undo, current.input, current.sessionId, current.removed)
      || !restoreOriginalDraft(current.inputActions, current.input, undo.original, undo.enhanced)) {
      setUndoState(null)
      showError(t('conflict'))
      return
    }
    setUndoState(null)
    // The success toast promised an undo entry that no longer exists.
    setToast(current => (current?.kind === 'success' ? null : current))
    setToastPaused(false)
    // Pointer undo keeps editor focus; keyboard activation already leaves focus on this button.
  }

  const clearTooltipTimer = () => {
    if (tooltipTimer.current !== null) {
      clearTimeout(tooltipTimer.current)
      tooltipTimer.current = null
    }
  }
  const showTooltip = (event, immediate = false) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const show = () => {
      setTooltip({ left: rect.left + rect.width / 2, top: rect.top - 8, bottom: rect.bottom })
    }
    clearTooltipTimer()
    if (immediate) show()
    else tooltipTimer.current = setTimeout(show, 400)
  }
  const hideTooltip = () => {
    clearTooltipTimer()
    setTooltip(null)
  }
  useEffect(() => () => { clearTooltipTimer() }, [])
  // A stale tooltip must not survive scrolling or resizing under the anchor.
  useEffect(() => {
    if (tooltip === null) return undefined
    const hide = () => { setTooltip(null) }
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [tooltip])
  // Resolve at gesture time so switching profiles cannot leave a stale deep link.
  const contextMenuProps = getTriggerProps(() => ({
    kind: 'prompt-enhancer.button',
    value: { profileId: latest.current.profileId },
  }))

  const buttonClass = 'dsh-pe-button'
    + (busy ? ' dsh-pe-button--busy' : '')
    + (undoAvailable ? ' dsh-pe-button--undo' : '')

  const button = visible
    ? h('button', {
      ...contextMenuProps,
      ref: buttonRef,
      type: 'button',
      className: buttonClass,
      'aria-label': label,
      'aria-describedby': tooltip === null ? undefined : tooltipId,
      'aria-busy': busy,
      'aria-disabled': unavailable,
      onClick: () => {
        if (busy) cancelEnhancement()
        else if (undoAvailable) undoEnhancement()
        else if (reason !== null) showError(t(reason))
        else void runEnhancement()
      },
      onMouseDown: event => { if (event.button === 0) event.preventDefault() },
      onMouseEnter: event => { showTooltip(event) },
      onMouseLeave: hideTooltip,
      onFocus: event => { showTooltip(event, true) },
      onBlur: hideTooltip,
    }, h('span', { className: busy ? 'dsh-pe-spinner' : undefined, style: { display: 'inline-flex' } },
    h(busy ? SpinnerIcon : undoAvailable ? UndoIcon : SparkleIcon)))
    : null

  return h(React.Fragment, null,
    h(Styles),
    button,
    visible ? h(Tooltip, { label, position: tooltip, id: tooltipId }) : null,
    h(Toast, {
      toast: toast?.sessionId === sessionId ? toast : null,
      paused: toastPaused,
      onClose: closeToast,
      onPauseChange: setToastPausedCallback,
      // Short confirmations expire quickly; error messages stay readable longer.
      durationMs: toast?.kind === 'error' ? 7000 : 2000,
    }))
}
