import React, { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const h = React.createElement

/**
 * Geometry for the floating label: above the anchor when there is room, below
 * otherwise, clamped inside the viewport with an 8px margin. Pure so the
 * layout rules can be tested without a DOM.
 * @param position - anchor box in viewport coordinates.
 * @param rect - rendered tooltip box.
 * @param viewportWidth - current viewport width.
 */
export function tooltipLayout(position, rect, viewportWidth) {
  const margin = 8
  const half = rect.width / 2
  const left = Math.max(margin + half, Math.min(position.left, viewportWidth - margin - half))
  const above = position.top - rect.height >= margin
  return {
    below: !above,
    left,
    top: above ? position.top : position.bottom + 8,
    transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
  }
}

/**
 * Floating label for the composer button. Positions above the anchor when
 * there is room, below otherwise, with a small arrow toward the anchor.
 */
export function Tooltip({ label, position, id }) {
  const [style, setStyle] = useState({ left: 0, top: 0, visibility: 'hidden' })
  const [below, setBelow] = useState(false)
  useLayoutEffect(() => {
    if (position === null || typeof document.getElementById !== 'function') return
    const element = document.getElementById(id)
    if (element === null) return
    const layout = tooltipLayout(position, element.getBoundingClientRect(), window.innerWidth)
    setBelow(layout.below)
    setStyle({
      left: layout.left,
      top: layout.top,
      transform: layout.transform,
      visibility: 'visible',
    })
  }, [id, label, position])
  if (position === null) return null
  return createPortal(h('div', {
    id,
    role: 'tooltip',
    className: `dsh-pe-tooltip${below ? ' dsh-pe-tooltip--below' : ' dsh-pe-tooltip--above'}`,
    style,
  }, label), document.body)
}