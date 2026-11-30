/**
 * Settings-page preview runner: one enhancement of sample text through the
 * saved profile. It never touches the composer or the config document.
 *
 * The runner owns its AbortController so closing the panel, switching profiles
 * or unmounting the page cancels an in-flight request instead of letting a late
 * result overwrite the next one.
 */

import { useEffect, useRef, useState } from 'react'
import { enhancementErrorKey } from '../../workflow.js'

const IDLE = { status: 'idle' }

export function usePreviewRunner({ preview, t, resetKey }) {
  const [open, setOpen] = useState(false)
  const [sample, setSample] = useState('')
  const [state, setState] = useState(IDLE)
  const runRef = useRef(null)

  const abort = () => {
    const active = runRef.current
    if (active === null) return
    runRef.current = null
    active.abort()
  }

  // A profile switch invalidates the panel: the result may belong to the old prompt.
  useEffect(() => {
    abort()
    setOpen(false)
    setSample('')
    setState(IDLE)
  }, [resetKey])

  useEffect(() => () => { abort() }, [])

  const toggle = () => {
    if (open) {
      abort()
      setState(IDLE)
      setOpen(false)
      return
    }
    setOpen(true)
    setState(IDLE)
  }

  const cancel = () => {
    if (runRef.current === null) return
    abort()
    setState({ status: 'cancelled' })
  }

  const run = async () => {
    if (runRef.current !== null) return
    const prompt = sample.trim()
    if (prompt === '') {
      setState({ status: 'error', message: t('previewEmpty') })
      return
    }
    const controller = new AbortController()
    const current = { abort: () => { controller.abort() } }
    runRef.current = current
    setState({ status: 'running' })
    try {
      const result = await preview({ prompt }, controller.signal)
      if (runRef.current !== current) return
      runRef.current = null
      if (!result.ok) {
        setState({ status: 'error', message: t(enhancementErrorKey(result.error)) })
        return
      }
      setState({ status: 'done', text: result.value.text })
    } catch {
      if (runRef.current !== current) return
      runRef.current = null
      setState({ status: 'error', message: t('error.failed') })
    }
  }

  return {
    open,
    sample,
    setSample,
    state,
    running: state.status === 'running',
    toggle,
    run,
    cancel,
  }
}