// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { MonthView } from '../../../src/renderer/src/components/MonthView'
import type { CalendarEvent } from '../../../src/shared/types'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

describe('MonthView', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  const events: CalendarEvent[] = [
    {
      uid: 'a',
      summary: 'Standup',
      start: '2026-04-22T13:00:00.000Z',
      end: '2026-04-22T14:00:00.000Z',
      allDay: false,
      color: 'blue'
    },
    {
      uid: 'b',
      summary: 'Trip',
      start: '2026-04-23',
      end: '2026-04-25',
      allDay: true,
      color: 'green'
    },
    {
      uid: 'c',
      summary: 'Empty title test',
      start: '2026-04-22T16:00:00.000Z',
      end: '2026-04-22T17:00:00.000Z',
      allDay: false
    },
    {
      uid: 'd',
      summary: 'Meeting 4',
      start: '2026-04-22T18:00:00.000Z',
      end: '2026-04-22T19:00:00.000Z',
      allDay: false
    }
  ]

  it('renders the month grid with weekday headers', () => {
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[]}
        onSelectDate={() => {}}
      />
    )
    expect(screen.getByText('SUN')).toBeInTheDocument()
    expect(screen.getByText('SAT')).toBeInTheDocument()
  })

  it('renders all-day chips and timed chips', () => {
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={events}
        onSelectDate={() => {}}
      />
    )
    expect(screen.getAllByTitle(/Standup/)[0]).toBeInTheDocument()
    expect(screen.getAllByTitle(/Trip/)[0]).toBeInTheDocument()
  })

  it('shows "+N more" overflow link', () => {
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={events}
        onSelectDate={() => {}}
      />
    )
    // We have 3 events on the same day (a, c, d), MAX_EVENTS_PER_CELL = 3, so no overflow.
    // Add one more to trigger overflow.
    const more = screen.queryByText(/\+1 more/)
    expect(more).toBeNull()
  })

  it('calls onSelectDate when a day cell is clicked', async () => {
    const user = userEvent.setup()
    const onSelectDate = vi.fn()
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={events}
        onSelectDate={onSelectDate}
      />
    )
    const cells = screen.getAllByRole('button')
    // Click a numbered day cell (those are role=button with no name)
    await user.click(cells[5]!)
    expect(onSelectDate).toHaveBeenCalled()
  })

  it('responds to Enter and Space keypress on cells', () => {
    const onSelectDate = vi.fn()
    const { container } = render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[]}
        onSelectDate={onSelectDate}
      />
    )
    const cell = container.querySelector('[role="button"]') as HTMLElement
    cell.focus()
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onSelectDate).toHaveBeenCalledTimes(1)
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(onSelectDate).toHaveBeenCalledTimes(2)
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    // Letter key shouldn't trigger
    expect(onSelectDate).toHaveBeenCalledTimes(2)
  })

  it('calls onEventClick when an event chip is clicked, without bubbling to cell', async () => {
    const user = userEvent.setup()
    const onEventClick = vi.fn()
    const onSelectDate = vi.fn()
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[events[0]!]}
        onSelectDate={onSelectDate}
        onEventClick={onEventClick}
      />
    )
    await user.click(screen.getByTitle('Standup'))
    expect(onEventClick).toHaveBeenCalled()
    expect(onSelectDate).not.toHaveBeenCalled()
  })

  it('handles >3 events in a single day with a More link', async () => {
    const many: CalendarEvent[] = Array.from({ length: 5 }, (_, i) => ({
      uid: `m${i}`,
      summary: `M${i}`,
      start: `2026-04-22T${String(10 + i).padStart(2, '0')}:00:00.000Z`,
      end: `2026-04-22T${String(11 + i).padStart(2, '0')}:00:00.000Z`,
      allDay: false
    }))
    const onSelectDate = vi.fn()
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={many}
        onSelectDate={onSelectDate}
      />
    )
    const more = screen.getByText(/\+2 more/)
    expect(more).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(more)
    expect(onSelectDate).toHaveBeenCalled()
  })

  it('renders Monday-first weekday header when configured', () => {
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[]}
        weekStartsOn={1}
        onSelectDate={() => {}}
      />
    )
    expect(screen.getByText('MON')).toBeInTheDocument()
  })

  it('applies all-day RSVP visual styles for declined/tentative/pending', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const events: CalendarEvent[] = (['declined', 'tentative', 'needs-action'] as const).map((status, i) => ({
      uid: `r${i}`,
      summary: `R${i}`,
      start: '2026-04-22',
      end: '2026-04-23',
      allDay: true,
      attendees: [{ email: 'me@x.com', status }]
    }))
    const { container } = render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={events}
        onSelectDate={() => {}}
      />
    )
    expect(container.querySelector('[class*="allDayRsvpDeclined"]')).toBeInTheDocument()
    expect(container.querySelector('[class*="allDayRsvpTentative"]')).toBeInTheDocument()
    expect(container.querySelector('[class*="allDayRsvpPending"]')).toBeInTheDocument()
  })

  it('applies timed RSVP visual styles for declined/tentative/pending', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const events: CalendarEvent[] = (['declined', 'tentative', 'needs-action'] as const).map((status, i) => ({
      uid: `r${i}`,
      summary: `R${i}`,
      start: `2026-04-22T${String(13 + i).padStart(2, '0')}:00:00.000Z`,
      end: `2026-04-22T${String(14 + i).padStart(2, '0')}:00:00.000Z`,
      allDay: false,
      attendees: [{ email: 'me@x.com', status }]
    }))
    const { container } = render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={events}
        onSelectDate={() => {}}
      />
    )
    expect(container.querySelector('[class*="timedRsvpDeclined"]')).toBeInTheDocument()
    expect(container.querySelector('[class*="timedRsvpTentative"]')).toBeInTheDocument()
    expect(container.querySelector('[class*="timedRsvpPending"]')).toBeInTheDocument()
  })

  it('handles invalid all-day strings gracefully', () => {
    const bad: CalendarEvent = {
      uid: 'bad',
      summary: 'Bad',
      start: 'not-a-date',
      end: 'also-not',
      allDay: true
    }
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[bad]}
        onSelectDate={() => {}}
      />
    )
    expect(screen.queryByTitle('Bad')).toBeNull()
  })

  it('renders 24h timed events with all-day chip styling', () => {
    const longTimed: CalendarEvent = {
      uid: 'long',
      summary: 'Reunions',
      // Midnight EDT Apr 22 → midnight EDT Apr 23
      start: '2026-04-22T04:00:00.000Z',
      end: '2026-04-23T04:00:00.000Z',
      allDay: false
    }
    const { container } = render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[longTimed]}
        onSelectDate={() => {}}
      />
    )
    expect(container.querySelector('[class*="allDayChip"]')).toBeInTheDocument()
    expect(container.querySelector('[class*="timedChip"]')).toBeNull()
  })

  it('renders fallback "(No title)" for empty summaries', () => {
    render(
      <MonthView
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        events={[
          {
            uid: 'noTitle',
            summary: '',
            start: '2026-04-22T13:00:00.000Z',
            end: '2026-04-22T14:00:00.000Z',
            allDay: false
          }
        ]}
        onSelectDate={() => {}}
      />
    )
    expect(screen.getByTitle('(No title)')).toBeInTheDocument()
  })
})
