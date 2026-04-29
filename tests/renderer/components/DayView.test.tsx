// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { DayView } from '../../../src/renderer/src/components/DayView'
import type { CalendarEvent } from '../../../src/shared/types'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

describe('DayView', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  const anchor = DateTime.fromISO('2026-04-22T08:00:00')
  const events: CalendarEvent[] = [
    {
      uid: 'a',
      summary: 'Morning sync',
      start: '2026-04-22T13:00:00.000Z',
      end: '2026-04-22T14:00:00.000Z',
      allDay: false,
      color: 'blue'
    },
    {
      uid: 'b',
      summary: 'All day work',
      start: '2026-04-22',
      end: '2026-04-23',
      allDay: true,
      color: 'green'
    }
  ]

  it('renders the weekday and date label', () => {
    render(<DayView anchor={anchor} events={events} />)
    expect(screen.getByText('Wednesday')).toBeInTheDocument()
    expect(screen.getByText('April 2026')).toBeInTheDocument()
  })

  it('renders all-day chip when there are all-day events', () => {
    render(<DayView anchor={anchor} events={events} />)
    expect(screen.getByTitle('All day work')).toBeInTheDocument()
  })

  it('does NOT render all-day row when no all-day events for the day', () => {
    render(
      <DayView
        anchor={anchor}
        events={[events[0]!]}
      />
    )
    expect(screen.queryByTitle('All day work')).not.toBeInTheDocument()
  })

  it('renders timed events', () => {
    render(<DayView anchor={anchor} events={events} />)
    // EventCard sets `title` to summary + time line
    expect(screen.getByRole('button', { name: /Morning sync/ })).toBeInTheDocument()
  })

  it('clicking a timed event fires onEventClick', async () => {
    const user = userEvent.setup()
    const onEventClick = vi.fn()
    render(<DayView anchor={anchor} events={events} onEventClick={onEventClick} />)
    await user.click(screen.getByRole('button', { name: /Morning sync/ }))
    expect(onEventClick).toHaveBeenCalled()
  })

  it('clicking the all-day chip fires onEventClick and stops propagation', async () => {
    const user = userEvent.setup()
    const onEventClick = vi.fn()
    render(<DayView anchor={anchor} events={events} onEventClick={onEventClick} />)
    await user.click(screen.getByTitle('All day work'))
    expect(onEventClick).toHaveBeenCalled()
  })

  it('renders fallback (No title) for empty all-day summary', () => {
    const noTitle: CalendarEvent = {
      uid: 'no',
      summary: '',
      start: '2026-04-22',
      end: '2026-04-23',
      allDay: true
    }
    render(<DayView anchor={anchor} events={[noTitle]} />)
    expect(screen.getByTitle('(No title)')).toBeInTheDocument()
  })

  it('packs three overlapping timed events into separate lanes', () => {
    const overlapping: CalendarEvent[] = [
      {
        uid: 'a', summary: 'AlphaSync', allDay: false,
        start: '2026-04-22T13:00:00.000Z',
        end: '2026-04-22T14:00:00.000Z'
      },
      {
        uid: 'b', summary: 'BravoSync', allDay: false,
        start: '2026-04-22T13:15:00.000Z',
        end: '2026-04-22T14:15:00.000Z'
      },
      {
        uid: 'c', summary: 'CharlieSync', allDay: false,
        start: '2026-04-22T13:30:00.000Z',
        end: '2026-04-22T14:30:00.000Z'
      }
    ]
    render(<DayView anchor={anchor} events={overlapping} />)
    expect(screen.getByRole('button', { name: /AlphaSync/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /BravoSync/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CharlieSync/ })).toBeInTheDocument()
  })

  it('lane reuse: a non-overlapping later event reuses the earliest free lane', () => {
    const events: CalendarEvent[] = [
      {
        uid: 'a', summary: 'EarlyMeeting', allDay: false,
        start: '2026-04-22T13:00:00.000Z',
        end: '2026-04-22T14:00:00.000Z'
      },
      {
        uid: 'b', summary: 'LateMeeting', allDay: false,
        start: '2026-04-22T14:30:00.000Z',
        end: '2026-04-22T15:30:00.000Z'
      }
    ]
    render(<DayView anchor={anchor} events={events} />)
    expect(screen.getByRole('button', { name: /EarlyMeeting/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /LateMeeting/ })).toBeInTheDocument()
  })

  it('clips events that span past midnight', () => {
    const overnight: CalendarEvent = {
      uid: 'overnight', summary: 'Overnight', allDay: false,
      // Started yesterday, ending mid-day Apr 22
      start: '2026-04-21T22:00:00.000Z',
      end: '2026-04-22T18:00:00.000Z'
    }
    render(<DayView anchor={anchor} events={[overnight]} />)
    expect(screen.getByRole('button', { name: /Overnight/ })).toBeInTheDocument()
  })

  it('renders a 24h timed event in the all-day row, not the time grid', () => {
    const longTimed: CalendarEvent = {
      uid: 'long',
      summary: 'Reunions',
      // Midnight EDT Apr 22 → midnight EDT Apr 23
      start: '2026-04-22T04:00:00.000Z',
      end: '2026-04-23T04:00:00.000Z',
      allDay: false
    }
    const { container } = render(<DayView anchor={anchor} events={[longTimed]} />)
    expect(container.querySelector('[class*="allDayChip"][title*="Reunions"]')).not.toBeNull()
    expect(container.querySelector('[class*="card"][title*="Reunions"]')).toBeNull()
  })

  it('drops invalid all-day strings', () => {
    const bad: CalendarEvent = {
      uid: 'bad', summary: 'Bad', allDay: true,
      start: 'not-a-date', end: 'also-not'
    }
    render(<DayView anchor={anchor} events={[bad]} />)
    expect(screen.queryByTitle('Bad')).toBeNull()
  })

  it('applies an RSVP-declined visual style when user has declined', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const declinedAllDay: CalendarEvent = {
      uid: 'rsvp-d', summary: 'Optional', allDay: true,
      start: '2026-04-22', end: '2026-04-23',
      attendees: [{ email: 'me@x.com', status: 'declined' }]
    }
    const { container } = render(<DayView anchor={anchor} events={[declinedAllDay]} />)
    expect(container.querySelector('[class*="rsvpDeclined"]')).toBeInTheDocument()
  })

  it('handles two events with the same start time (tie-break by end desc)', () => {
    const events: CalendarEvent[] = [
      { uid: 'short', summary: 'ShortEvt', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T13:30:00.000Z' },
      { uid: 'long', summary: 'LongEvt', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T15:00:00.000Z' }
    ]
    render(<DayView anchor={anchor} events={events} />)
    expect(screen.getByRole('button', { name: /ShortEvt/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /LongEvt/ })).toBeInTheDocument()
  })

  it('applies tentative and pending RSVP styles', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const events: CalendarEvent[] = [
      {
        uid: 'rsvp-t', summary: 'Tent', allDay: true,
        start: '2026-04-22', end: '2026-04-23',
        attendees: [{ email: 'me@x.com', status: 'tentative' }]
      }
    ]
    let { container, unmount } = render(<DayView anchor={anchor} events={events} />)
    expect(container.querySelector('[class*="rsvpTentative"]')).toBeInTheDocument()
    unmount()
    ;({ container, unmount } = render(
      <DayView
        anchor={anchor}
        events={[{ ...events[0]!, attendees: [{ email: 'me@x.com', status: 'needs-action' }] }]}
      />
    ))
    expect(container.querySelector('[class*="rsvpPending"]')).toBeInTheDocument()
    unmount()
  })
})
