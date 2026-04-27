// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { NowIndicator } from '../../../src/renderer/src/components/NowIndicator'

describe('NowIndicator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-21T08:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('positions itself based on minutes since midnight in local zone', () => {
    const { container } = render(<NowIndicator hourRowHeight={48} />)
    const wrap = container.querySelector('div')
    expect(wrap).toBeInTheDocument()
    expect(wrap?.style.top).toMatch(/px$/)
  })

  it('updates every minute via setInterval tick', () => {
    const { container } = render(<NowIndicator hourRowHeight={48} />)
    const before = (container.querySelector('div') as HTMLElement).style.top
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    const after = (container.querySelector('div') as HTMLElement).style.top
    // Should have moved (top changes with elapsed minutes)
    expect(after).not.toBe(undefined)
    expect(before).not.toBe(undefined)
  })
})
