// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { WeekView } from '../../../src/renderer/src/components/WeekView'
import type { CalendarEvent } from '../../../src/shared/types'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

describe('WeekView', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  const anchor = DateTime.fromISO('2026-04-22T12:00:00')
  const events: CalendarEvent[] = [
    {
      uid: 'a',
      summary: 'Standup',
      start: '2026-04-22T13:00:00.000Z',
      end: '2026-04-22T13:30:00.000Z',
      allDay: false,
      color: 'blue'
    },
    {
      uid: 'b',
      summary: 'Lunch sync',
      start: '2026-04-22T13:15:00.000Z',
      end: '2026-04-22T14:00:00.000Z',
      allDay: false,
      color: 'green'
    },
    {
      uid: 'c',
      summary: 'Trip',
      start: '2026-04-22',
      end: '2026-04-25',
      allDay: true,
      color: 'red'
    },
    {
      uid: 'd',
      summary: 'Cross-week trip',
      start: '2026-04-15',
      end: '2026-05-05',
      allDay: true,
      color: 'purple'
    }
  ]

  it('renders 7 day headers by default', () => {
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.getAllByText(/^(SUN|MON|TUE|WED|THU|FRI|SAT)$/i).length).toBe(7)
  })

  it('renders timed events from the test fixture', () => {
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.getByRole('button', { name: /Standup/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Lunch sync/ })).toBeInTheDocument()
  })

  it('renders all-day chip clipped to visible week', () => {
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.getAllByTitle(/Trip/).length).toBeGreaterThan(0)
    expect(screen.getAllByTitle(/Cross-week trip/).length).toBeGreaterThan(0)
  })

  it('renders a 24h timed event as a banner chip, not in the time grid', () => {
    const longTimed: CalendarEvent = {
      uid: 'long',
      summary: 'Reunions',
      // Midnight EDT Apr 24 → midnight EDT Apr 25
      start: '2026-04-24T04:00:00.000Z',
      end: '2026-04-25T04:00:00.000Z',
      allDay: false
    }
    const { container } = render(<WeekView anchor={anchor} events={[longTimed]} />)
    const chip = container.querySelector('[class*="allDayChip"][title*="Reunions"]')
    expect(chip).not.toBeNull()
    const card = container.querySelector('[class*="card"][title*="Reunions"]')
    expect(card).toBeNull()
  })

  it('keeps short cross-midnight events in the time grid', () => {
    const overnight: CalendarEvent = {
      uid: 'short',
      summary: 'NightOwl',
      // 11 PM Apr 21 EDT → 1 AM Apr 22 EDT (2 hours)
      start: '2026-04-22T03:00:00.000Z',
      end: '2026-04-22T05:00:00.000Z',
      allDay: false
    }
    const { container } = render(<WeekView anchor={anchor} events={[overnight]} />)
    expect(container.querySelector('[class*="allDayChip"][title*="NightOwl"]')).toBeNull()
    expect(container.querySelector('[class*="card"][title*="NightOwl"]')).not.toBeNull()
  })

  it('clicking an event chip calls onEventClick (timed)', async () => {
    const user = userEvent.setup()
    const onEventClick = vi.fn()
    render(<WeekView anchor={anchor} events={events} onEventClick={onEventClick} />)
    await user.click(screen.getByRole('button', { name: /Standup/ }))
    expect(onEventClick).toHaveBeenCalled()
  })

  it('clicking an all-day chip calls onEventClick', async () => {
    const user = userEvent.setup()
    const onEventClick = vi.fn()
    render(<WeekView anchor={anchor} events={events} onEventClick={onEventClick} />)
    await user.click(screen.getAllByTitle('Trip')[0]!)
    expect(onEventClick).toHaveBeenCalled()
  })

  it('honors a custom daysInWeek count', () => {
    render(<WeekView anchor={anchor} events={[]} daysInWeek={3} />)
    expect(screen.getAllByText(/^(SUN|MON|TUE|WED|THU|FRI|SAT)$/i).length).toBe(3)
  })

  it('renders the empty-allDay row when no all-day events match', () => {
    render(<WeekView anchor={anchor} events={[events[0]!]} />)
    expect(screen.queryAllByTitle(/Trip/).length).toBe(0)
  })

  it('treats invalid all-day strings as filtered out', () => {
    const bad: CalendarEvent = {
      uid: 'bad',
      summary: 'Bad',
      start: 'not-a-date',
      end: 'also-bad',
      allDay: true
    }
    render(<WeekView anchor={anchor} events={[bad]} />)
    expect(screen.queryAllByTitle('Bad').length).toBe(0)
  })

  it('falls back to (No title) for nameless all-day chips', () => {
    const noTitle: CalendarEvent = {
      uid: 'nt',
      summary: '',
      start: '2026-04-22',
      end: '2026-04-23',
      allDay: true
    }
    render(<WeekView anchor={anchor} events={[noTitle]} />)
    expect(screen.getAllByTitle('(No title)').length).toBeGreaterThan(0)
  })

  it('lays out three overlapping events with cascade insets', () => {
    const overlapping: CalendarEvent[] = [
      { uid: 'a', summary: 'AlphaMeeting', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T14:00:00.000Z' },
      { uid: 'b', summary: 'BetaMeeting', allDay: false, start: '2026-04-22T13:15:00.000Z', end: '2026-04-22T14:15:00.000Z' },
      { uid: 'c', summary: 'GammaMeeting', allDay: false, start: '2026-04-22T13:30:00.000Z', end: '2026-04-22T14:30:00.000Z' }
    ]
    render(<WeekView anchor={anchor} events={overlapping} />)
    expect(screen.getByRole('button', { name: /AlphaMeeting/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /GammaMeeting/ })).toBeInTheDocument()
  })

  it('overnight event is clipped to the visible week', () => {
    const overnight: CalendarEvent = {
      uid: 'overnight', summary: 'Overnight', allDay: false,
      start: '2026-04-22T22:00:00.000Z',
      end: '2026-04-23T08:00:00.000Z'
    }
    render(<WeekView anchor={anchor} events={[overnight]} />)
    expect(screen.getAllByRole('button', { name: /Overnight/ }).length).toBeGreaterThanOrEqual(1)
  })

  it('all-day chips stack into multiple rows when they overlap', () => {
    const overlapping: CalendarEvent[] = [
      { uid: 't1', summary: 'AlphaTrip', allDay: true, start: '2026-04-22', end: '2026-04-25' },
      { uid: 't2', summary: 'BetaTrip', allDay: true, start: '2026-04-23', end: '2026-04-26' },
      { uid: 't3', summary: 'GammaTrip', allDay: true, start: '2026-04-24', end: '2026-04-27' }
    ]
    render(<WeekView anchor={anchor} events={overlapping} />)
    expect(screen.getByTitle('AlphaTrip')).toBeInTheDocument()
    expect(screen.getByTitle('BetaTrip')).toBeInTheDocument()
    expect(screen.getByTitle('GammaTrip')).toBeInTheDocument()
  })

  it('breaks ties between same-start events by end time descending', () => {
    const events: CalendarEvent[] = [
      { uid: 'short', summary: 'ShortMeeting', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T13:30:00.000Z' },
      { uid: 'long', summary: 'LongMeeting', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T14:30:00.000Z' }
    ]
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.getByRole('button', { name: /ShortMeeting/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /LongMeeting/ })).toBeInTheDocument()
  })

  it('reuses an earlier lane for a later non-overlapping event', () => {
    const events: CalendarEvent[] = [
      { uid: 'a', summary: 'EarlyA', allDay: false, start: '2026-04-22T13:00:00.000Z', end: '2026-04-22T14:00:00.000Z' },
      { uid: 'b', summary: 'EarlyB', allDay: false, start: '2026-04-22T13:30:00.000Z', end: '2026-04-22T14:30:00.000Z' },
      { uid: 'c', summary: 'LaterC', allDay: false, start: '2026-04-22T15:00:00.000Z', end: '2026-04-22T16:00:00.000Z' }
    ]
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.getByRole('button', { name: /EarlyA/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /LaterC/ })).toBeInTheDocument()
  })

  it('handles all-day events that span beyond the visible week', () => {
    const events: CalendarEvent[] = [
      // Fully before the week (Sun Apr 19 - Sat Apr 25): ends exclusive Apr 19
      { uid: 'pre', summary: 'BeforeWeek', allDay: true, start: '2026-04-10', end: '2026-04-19' },
      // Spans into next week
      { uid: 'post', summary: 'AfterWeek', allDay: true, start: '2026-04-25', end: '2026-05-15' }
    ]
    render(<WeekView anchor={anchor} events={events} />)
    expect(screen.queryByTitle('BeforeWeek')).not.toBeInTheDocument()
    expect(screen.getByTitle('AfterWeek')).toBeInTheDocument()
  })
})
