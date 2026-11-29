import React, { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const h = React.createElement

/**
 * Floating label for the composer button. Positions above the anchor when
 * there is room, below otherwise, with a small arrow toward the anchor.
 */
export function Tooltip({ label, position, id }) {
  const elementRef = useRef(null)
  const [style, setStyle] = useState({ left: 0, top: 0, visibility: 'hidden' })
  const [below, setBelow] = useState(false)
  useLayoutEffect(() => {
    if (position === null || elementRef.current === null) return
    const rect = elementRef.current.getBoundingClientRect()
    const margin = 8
    const half = rect.width / 2
    const left = Math.max(margin + half, Math.min(position.left, window.innerWidth - margin - half))
    const above = position.top - rect.height >= margin
    setBelow(!above)
    setStyle({
      left,
      top: above ? position.top : position.bottom + 8,
      transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      visibility: 'visible',
    })
  }, [label, position])
  if (position === null) return null
  return createPortal(h('div', {
    ref: elementRef,
    id,
    role: 'tooltip',
    className: `dsh-pe-tooltip${below ? ' dsh-pe-tooltip--below' : ' dsh-pe-tooltip--above'}`,
    style,
  }, label), document.body)
}
