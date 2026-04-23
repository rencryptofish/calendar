import type { CSSProperties } from 'react'
import type { EventColor } from '../../../shared/types'

export const EVENT_COLORS: EventColor[] = [
  'default',
  'blue',
  'green',
  'yellow',
  'red',
  'purple',
  'pink',
  'orange'
]

const REAL_COLORS: EventColor[] = EVENT_COLORS.filter(c => c !== 'default')

/** Stable color mapping from a string (e.g. calendar id or event uid). */
export function colorFromString(s: string | undefined): EventColor {
  if (!s) return 'blue'
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i)
    h |= 0
  }
  return REAL_COLORS[Math.abs(h) % REAL_COLORS.length]
}

/** CSS custom properties to drop on an event element to style it with its color. */
export function eventStyleVars(color: EventColor | undefined): CSSProperties {
  const c = color ?? 'default'
  return {
    // Cast so TS accepts the custom property names
    ['--evt-bg' as string]: `var(--event-${c}-bg)`,
    ['--evt-border' as string]: `var(--event-${c}-border)`,
    ['--evt-text' as string]: `var(--event-${c}-text)`
  }
}

export function dotColor(color: EventColor | undefined): string {
  const c = color ?? 'default'
  return `var(--event-${c}-border)`
}
