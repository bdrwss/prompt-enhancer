import React, { useId } from 'react'

const h = React.createElement

/**
 * Shared SVG icon set. Artwork colors are fixed brand tones (allowed for
 * artwork); interactive surfaces inherit `currentColor` from their host.
 */

export function SparkleIcon() {
  const id = useId()
  const gradientId = `dsh-pe-sparkle-${id}`
  const glowId = `dsh-pe-sparkle-soft-${id}`
  return h('svg', {
    viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true, className: 'dsh-pe-icon-sparkle',
  },
  h('defs', null,
    h('linearGradient', { id: gradientId, x1: 2, y1: 2, x2: 14, y2: 13, gradientUnits: 'userSpaceOnUse' },
      h('stop', { stopColor: '#5B8DEF' }),
      h('stop', { offset: 1, stopColor: '#2563EB' })),
    h('linearGradient', { id: glowId, x1: 1, y1: 9, x2: 8, y2: 16, gradientUnits: 'userSpaceOnUse' },
      h('stop', { stopColor: '#8FB3FF' }),
      h('stop', { offset: 1, stopColor: '#3964FE' }))),
  h('path', {
    d: 'M8.2 1.4C8.7 4.9 10 6.2 13.5 6.7C10 7.2 8.7 8.5 8.2 12C7.7 8.5 6.4 7.2 2.9 6.7C6.4 6.2 7.7 4.9 8.2 1.4Z',
    fill: `url(#${gradientId})`,
  }),
  h('path', {
    d: 'M4.1 10.1C4.3 11.9 5 12.6 6.8 12.9C5 13.2 4.3 13.9 4.1 15.7C3.8 13.9 3.1 13.2 1.3 12.9C3.1 12.6 3.8 11.9 4.1 10.1Z',
    fill: `url(#${glowId})`,
  }))
}

export function SpinnerIcon() {
  return h('svg', {
    viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true,
    className: 'dsh-pe-icon-spinner',
  },
  h('circle', {
    cx: 8, cy: 8, r: 6, stroke: 'currentColor', strokeWidth: 2, strokeOpacity: 0.2,
  }),
  h('path', {
    d: 'M8 2a6 6 0 0 1 6 6', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
  }))
}

export function UndoIcon() {
  return h('svg', {
    viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true,
    className: 'dsh-pe-icon-undo',
  },
  h('path', {
    d: 'M2 8a6 6 0 1 0 1.76-4.24L2 5.5',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
  }),
  h('path', {
    d: 'M2 2v3.5h3.5',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
  }))
}

export function ChevronIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'm6 3 5 5-5 5', stroke: 'currentColor', strokeWidth: 1.6,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }))
}

export function ChevronDownIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'm3 6 5 5 5-5', stroke: 'currentColor', strokeWidth: 1.6,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }))
}

export function PlusIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M8 3.25v9.5M3.25 8h9.5', stroke: 'currentColor', strokeWidth: 1.75,
      strokeLinecap: 'round',
    }))
}

export function EditIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M11.3 2.4a1.6 1.6 0 0 1 2.3 2.3L5.9 12.4l-3.2.9.9-3.2 7.7-7.7Z',
      stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'm10 3.7 2.3 2.3', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }))
}

export function TrashIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M3.2 4.4h9.6M6.3 4.4V3.1a1 1 0 0 1 1-1h1.4a1 1 0 0 1 1 1v1.3',
      stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M4.4 4.4l.6 8.1a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.6-8.1',
      stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M6.6 7v3.6M9.4 7v3.6', stroke: 'currentColor', strokeWidth: 1.4,
      strokeLinecap: 'round',
    }))
}

export function DownloadIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M8 2.8v6.4M5.6 7l2.4 2.4L10.4 7', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M3.4 12.6h9.2', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round',
    }))
}

export function UploadIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M8 9.2V2.8M5.6 5.2 8 2.8l2.4 2.4', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M3.4 12.6h9.2', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round',
    }))
}

export function PlayIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M6 3.9 12 8l-6 4.1V3.9Z', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinejoin: 'round',
    }))
}

export function CheckIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'm3.5 8.5 3 3 6-7', stroke: 'currentColor', strokeWidth: 1.8,
      strokeLinecap: 'round', strokeLinejoin: 'round',
    }))
}

export function ErrorIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('circle', { cx: 8, cy: 8, r: 6.25, stroke: 'currentColor', strokeWidth: 1.5 }),
    h('path', { d: 'M8 4.8v3.6', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
    h('circle', { cx: 8, cy: 11.1, r: 0.9, fill: 'currentColor' }))
}

export function WarnIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M8 1.9 14.6 13H1.4L8 1.9Z', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinejoin: 'round',
    }),
    h('path', { d: 'M8 6.4v3', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
    h('circle', { cx: 8, cy: 11.3, r: 0.9, fill: 'currentColor' }))
}

export function CloseIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'm4 4 8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.6,
      strokeLinecap: 'round',
    }))
}

export function InfoIcon() {
  return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
    h('circle', { cx: 8, cy: 8, r: 6.25, stroke: 'currentColor', strokeWidth: 1.5 }),
    h('path', { d: 'M8 7.2v3.4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
    h('circle', { cx: 8, cy: 5.2, r: 0.9, fill: 'currentColor' }))
}

export function SlidersIcon({ size = 16 }) {
  return h('svg', {
    viewBox: '0 0 16 16', width: size, height: size, fill: 'none', 'aria-hidden': true,
  },
  h('path', {
    d: 'M2 4.5h12M2 8h12M2 11.5h12', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
  }),
  h('circle', { cx: 6, cy: 4.5, r: 1.4, fill: 'currentColor' }),
  h('circle', { cx: 11, cy: 8, r: 1.4, fill: 'currentColor' }),
  h('circle', { cx: 7.5, cy: 11.5, r: 1.4, fill: 'currentColor' }))
}

/**
 * Line-art mark for the settings navigation: an outlined sparkle over a prompt
 * line. Stroke-only so it sits beside the other monochrome sidebar icons.
 */
export function PromptMarkIcon({ size = 16 }) {
  return h('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M8 2.3c.36 2.36 1.34 3.34 3.7 3.7-2.36.36-3.34 1.34-3.7 3.7-.36-2.36-1.34-3.34-3.7-3.7 2.36-.36 3.34-1.34 3.7-3.7Z',
      stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round',
    }),
    h('path', {
      d: 'M3.3 12.5h9.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
    }))
}

/**
 * Flat plugin mark: two stacked prompt cards with a sparkle, in the same soft
 * two-tone palette as the other plugin tiles in the plugin list. The geometry
 * is identical to icon.svg, which is what the manifest exposes.
 */
export function PromptLogoIcon({ size = 28 }) {
  return h('svg', {
    viewBox: '0 0 36 36', width: size, height: size, fill: 'none', 'aria-hidden': true,
  },
  h('rect', { x: 6.5, y: 4.5, width: 16, height: 21, rx: 4, fill: '#AEC8F7' }),
  h('rect', { x: 13.5, y: 10.5, width: 16.5, height: 21, rx: 4, fill: '#5B8DEF' }),
  h('rect', { x: 17.5, y: 16, width: 9, height: 2.3, rx: 1.15, fill: '#FFFFFF', fillOpacity: 0.95 }),
  h('rect', { x: 17.5, y: 20.4, width: 6.2, height: 2.3, rx: 1.15, fill: '#FFFFFF', fillOpacity: 0.75 }),
  h('path', {
    d: 'M26.4 7.4c.5 2.66 1.64 3.8 4.3 4.3-2.66.5-3.8 1.64-4.3 4.3-.5-2.66-1.64-3.8-4.3-4.3 2.66-.5 3.8-1.64 4.3-4.3Z',
    fill: '#3D7BEA',
  }))
}