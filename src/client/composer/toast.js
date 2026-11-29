import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { CheckIcon, ErrorIcon, InfoIcon } from '../icons.js'

const h = React.createElement

const KIND_ICONS = {
  error: ErrorIcon,
  success: CheckIcon,
  info: InfoIcon,
}

/**
 * Bottom-center floating notice with a state icon. Auto-dismisses after
 * `durationMs` unless hovered or focused; used for errors, the success
 * confirmation after an enhancement is applied, and neutral confirmations.
 * There is no close button — short notices simply expire.
 */
export function Toast({ toast, paused, onClose, onPauseChange, durationMs = 2000 }) {
  useEffect(() => {
    if (toast === null || paused) return undefined
    const timer = setTimeout(() => {
      onClose()
    }, durationMs)
    return () => { clearTimeout(timer) }
  }, [toast, paused, durationMs, onClose])
  if (toast === null) return null
  const kind = toast.kind ?? 'error'
  const Icon = KIND_ICONS[kind] ?? ErrorIcon
  const pause = () => { onPauseChange(true) }
  const resume = () => { onPauseChange(false) }
  return createPortal(h('div', {
    className: `dsh-pe-toast dsh-pe-toast-${kind}`,
    role: kind === 'error' ? 'alert' : 'status',
    'aria-atomic': true,
    onMouseEnter: pause,
    onMouseLeave: resume,
    onFocusCapture: pause,
    onBlurCapture: event => {
      if (!event.currentTarget.contains(event.relatedTarget)) resume()
    },
  },
  h('span', { className: 'dsh-pe-toast-icon', 'aria-hidden': true }, h(Icon)),
  h('span', { className: 'dsh-pe-toast-text' }, toast.text)), document.body)
}
