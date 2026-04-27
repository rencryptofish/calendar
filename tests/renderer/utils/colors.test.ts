import { describe, expect, it } from 'vitest'
import { EVENT_COLORS, colorFromString, dotColor, eventStyleVars } from '../../../src/renderer/src/utils/colors'

describe('colors', () => {
  it('exports the full 8-color palette', () => {
    expect(EVENT_COLORS).toEqual([
      'default', 'blue', 'green', 'yellow', 'red', 'purple', 'pink', 'orange'
    ])
  })

  describe('colorFromString', () => {
    it('returns blue for an empty/undefined input', () => {
      expect(colorFromString(undefined)).toBe('blue')
      expect(colorFromString('')).toBe('blue')
    })

    it('returns the same color for the same input', () => {
      const a = colorFromString('event-uid-123')
      const b = colorFromString('event-uid-123')
      expect(a).toBe(b)
    })

    it('only ever returns palette colors (excluding default)', () => {
      const palette = ['blue', 'green', 'yellow', 'red', 'purple', 'pink', 'orange']
      for (let i = 0; i < 50; i++) {
        const c = colorFromString(`uid-${i}`)
        expect(palette).toContain(c)
      }
    })

    it('distributes inputs across multiple colors', () => {
      const seen = new Set<string>()
      for (let i = 0; i < 200; i++) seen.add(colorFromString(`u-${i}`))
      expect(seen.size).toBeGreaterThan(1)
    })
  })

  describe('eventStyleVars', () => {
    it('returns CSS variables keyed off the supplied color', () => {
      const vars = eventStyleVars('blue') as Record<string, string>
      expect(vars['--evt-bg']).toBe('var(--event-blue-bg)')
      expect(vars['--evt-border']).toBe('var(--event-blue-border)')
      expect(vars['--evt-text']).toBe('var(--event-blue-text)')
    })

    it('falls back to default when color is undefined', () => {
      const vars = eventStyleVars(undefined) as Record<string, string>
      expect(vars['--evt-bg']).toBe('var(--event-default-bg)')
    })
  })

  describe('dotColor', () => {
    it('uses the border var for the supplied color', () => {
      expect(dotColor('green')).toBe('var(--event-green-border)')
    })
    it('falls back to default when undefined', () => {
      expect(dotColor(undefined)).toBe('var(--event-default-border)')
    })
  })
})
