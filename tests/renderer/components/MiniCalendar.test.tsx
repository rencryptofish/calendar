// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { MiniCalendar } from '../../../src/renderer/src/components/MiniCalendar'

describe('MiniCalendar', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  function setup(opts?: { weekStartsOn?: 0 | 1; date?: string }) {
    const onSelectDate = vi.fn()
    const date = DateTime.fromISO(opts?.date ?? '2026-04-22T12:00:00')
    const utils = render(
      <MiniCalendar
        selectedDate={date}
        onSelectDate={onSelectDate}
        weekStartsOn={opts?.weekStartsOn ?? 0}
      />
    )
    return { ...utils, onSelectDate }
  }

  it('renders the month header and weekday letters', () => {
    setup()
    expect(screen.getByText('April 2026')).toBeInTheDocument()
    // 7 weekday letters
    const letters = screen.getAllByText(/^[SMTWF]$/, { selector: 'div' })
    expect(letters.length).toBeGreaterThanOrEqual(7)
  })

  it('selecting a day calls onSelectDate', async () => {
    const user = userEvent.setup()
    const { onSelectDate } = setup()
    // Click on day "23" to select Apr 23
    const dayBtn = screen.getByRole('button', { name: /Thursday, April 23, 2026/i })
    await user.click(dayBtn)
    expect(onSelectDate).toHaveBeenCalled()
  })

  it('navigates to previous and next months', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: /Previous month/i }))
    expect(screen.getByText('March 2026')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Next month/i }))
    await user.click(screen.getByRole('button', { name: /Next month/i }))
    expect(screen.getByText('May 2026')).toBeInTheDocument()
  })

  it('re-anchors month when selectedDate jumps to a different month', async () => {
    const onSelectDate = vi.fn()
    const { rerender } = render(
      <MiniCalendar
        selectedDate={DateTime.fromISO('2026-04-22T12:00:00')}
        onSelectDate={onSelectDate}
      />
    )
    expect(screen.getByText('April 2026')).toBeInTheDocument()
    rerender(
      <MiniCalendar
        selectedDate={DateTime.fromISO('2026-07-15T12:00:00')}
        onSelectDate={onSelectDate}
      />
    )
    expect(screen.getByText('July 2026')).toBeInTheDocument()
  })

  it('Monday-start grids show M as first weekday letter', () => {
    setup({ weekStartsOn: 1 })
    const headers = screen.getAllByText(/^[SMTWF]$/, { selector: 'div' })
    expect(headers[0]!.textContent).toBe('M')
  })
})
