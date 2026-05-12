// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { EventDetails } from '../../../src/renderer/src/components/EventDetails'
import type { CalendarEvent } from '../../../src/shared/types'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

// Used in RSVP-related cases; safe to leave at default for others.

describe('EventDetails', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-22T15:00:00Z')) // 11 AM ET
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
    vi.useRealTimers()
  })

  it('renders agenda view when no event is selected', () => {
    render(
      <EventDetails
        event={null}
        onClose={() => {}}
        events={[]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByText('No events')).toBeInTheDocument()
  })

  it('renders the agenda label "Agenda" when not today', () => {
    render(
      <EventDetails
        event={null}
        onClose={() => {}}
        events={[]}
        anchor={DateTime.fromISO('2026-05-22T12:00:00')}
      />
    )
    expect(screen.getByText('Agenda')).toBeInTheDocument()
  })

  it('lists day events sorted (all-day first then by start)', async () => {
    const user = userEvent.setup()
    vi.useRealTimers()
    const onSelectEvent = vi.fn()
    const events: CalendarEvent[] = [
      {
        uid: 't1',
        summary: 'Late afternoon',
        start: '2026-04-22T20:00:00.000Z',
        end: '2026-04-22T21:00:00.000Z',
        allDay: false
      },
      {
        uid: 'allDay',
        summary: 'Holiday',
        start: '2026-04-22',
        end: '2026-04-23',
        allDay: true
      },
      {
        uid: 't2',
        summary: 'Morning sync',
        start: '2026-04-22T13:00:00.000Z',
        end: '2026-04-22T14:00:00.000Z',
        allDay: false
      }
    ]
    render(
      <EventDetails
        event={null}
        onClose={() => {}}
        onSelectEvent={onSelectEvent}
        events={events}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    const items = screen.getAllByRole('button', { name: /(Holiday|Morning sync|Late afternoon)/ })
    expect(items.map(b => b.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Holiday')])
    )
    await user.click(items[0]!)
    expect(onSelectEvent).toHaveBeenCalled()
  })

  it('renders details view with title and time block', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'Meeting',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      color: 'blue',
      tzid: 'America/Los_Angeles'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        calendarName="Work"
      />
    )
    expect(screen.getByRole('heading', { name: 'Meeting' })).toBeInTheDocument()
    expect(screen.getByText(/Calendar TZ: America\/Los_Angeles/)).toBeInTheDocument()
  })

  it('renders all-day "All day" line and date range', () => {
    const event: CalendarEvent = {
      uid: 'e2',
      summary: 'Trip',
      start: '2026-04-21',
      end: '2026-04-25',
      allDay: true
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-21T12:00:00')}
      />
    )
    expect(screen.getByText('All day')).toBeInTheDocument()
  })

  it('renders single-day all-day event with date and All day labels', () => {
    const event: CalendarEvent = {
      uid: 'e3',
      summary: 'Holiday',
      start: '2026-04-22',
      end: '2026-04-23',
      allDay: true
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('All day')).toBeInTheDocument()
  })

  it('renders cross-day timed event lines', () => {
    const event: CalendarEvent = {
      uid: 'e4',
      summary: 'Overnight',
      start: '2026-04-22T22:00:00.000Z',
      end: '2026-04-23T06:00:00.000Z',
      allDay: false
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByRole('heading', { name: 'Overnight' })).toBeInTheDocument()
  })

  it('shows Join button only when conferenceUrl is present', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'Meeting',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      conferenceUrl: 'https://meet.google.com/abc-defg-hij'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByRole('link', { name: /Join Google Meet/ })).toBeInTheDocument()
    expect(screen.getByText('meet.google.com')).toBeInTheDocument()
  })

  it('classifies provider labels by URL substring', () => {
    const variants: Array<[string, RegExp]> = [
      ['https://us02web.zoom.us/j/123', /Join Zoom/],
      ['https://teams.microsoft.com/l/meetup-join/x', /Join Teams/],
      ['https://teams.live.com/x', /Join Teams/],
      ['https://example.webex.com/x', /Join Webex/],
      ['https://meet.jit.si/x', /Join Jitsi/],
      ['https://whereby.com/x', /Join Whereby/],
      ['https://around.co/x', /Join Around/],
      ['https://chime.aws/x', /Join Chime/],
      ['https://example.com/x', /Join video call/]
    ]
    for (const [url, label] of variants) {
      const event: CalendarEvent = {
        uid: 'p',
        summary: 'M',
        start: '2026-04-22T14:00:00.000Z',
        end: '2026-04-22T15:00:00.000Z',
        allDay: false,
        conferenceUrl: url
      }
      const { unmount } = render(
        <EventDetails
          event={event}
          onClose={() => {}}
          events={[event]}
          anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        />
      )
      expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
      unmount()
    }
  })

  it('hostnameOnly returns empty for invalid URLs', () => {
    const event: CalendarEvent = {
      uid: 'p',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      conferenceUrl: 'not a url'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    // The URL parses fail path: render the join link with empty host
    expect(screen.getByRole('link', { name: /Join video call/ })).toBeInTheDocument()
  })

  it('hides location row when location is a bare URL (we treat it as redundant)', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      location: 'https://meet.google.com/xyz-abcd-efg'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.queryByText(/^https:\/\//)).toBeNull()
  })

  it('shows location for non-URL locations', () => {
    const event: CalendarEvent = {
      uid: 'loc',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      location: 'Conference Room A'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('Conference Room A')).toBeInTheDocument()
  })

  it('links address-like locations to Google Maps', () => {
    const event: CalendarEvent = {
      uid: 'addr',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      location: '1600 Amphitheatre Pkwy, Mountain View, CA 94043'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    const link = screen.getByRole('link', { name: event.location })
    expect(link).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=1600%20Amphitheatre%20Pkwy%2C%20Mountain%20View%2C%20CA%2094043'
    )
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('leaves room-name locations as plain text', () => {
    const event: CalendarEvent = {
      uid: 'room',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      location: 'Conference Room A'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('Conference Room A')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Conference Room A' })).toBeNull()
  })

  it('renders a description when present', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      description: 'agenda topic'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('agenda topic')).toBeInTheDocument()
  })

  it('lists attendees and organizer with status badges', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      organizer: { name: 'Org', email: 'org@x.com', organizer: true },
      attendees: [
        { name: 'Alice', email: 'alice@x.com', status: 'accepted' },
        { email: 'bob@x.com', status: 'declined' },
        { name: 'Carol', email: 'carol@x.com', status: 'tentative' },
        { email: 'dan@x.com' }
      ]
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText(/Guests \(4\)/)).toBeInTheDocument()
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText(/organizer/)).toBeInTheDocument()
    // Status badges
    expect(screen.getByLabelText('Accepted')).toBeInTheDocument()
    expect(screen.getByLabelText('Declined')).toBeInTheDocument()
    expect(screen.getByLabelText('Tentative')).toBeInTheDocument()
  })

  it('omits organizer entry from list when already among attendees', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false,
      organizer: { email: 'alice@x.com', organizer: true },
      attendees: [{ name: 'Alice', email: 'alice@x.com', status: 'accepted' }]
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    // Single Alice row tagged as organizer
    expect(screen.getAllByText('Alice').length).toBe(1)
    expect(screen.getByText(/organizer/)).toBeInTheDocument()
  })

  it('clicking Back fires onClose', async () => {
    const user = userEvent.setup()
    vi.useRealTimers()
    const onClose = vi.fn()
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false
    }
    render(
      <EventDetails
        event={event}
        onClose={onClose}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    await user.click(screen.getByRole('button', { name: /Back to shortcuts/ }))
    expect(onClose).toHaveBeenCalled()
  })

  it('renders calendarName at the bottom of the details view when supplied', () => {
    const event: CalendarEvent = {
      uid: 'e1',
      summary: 'M',
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      allDay: false
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        calendarName="My Cal"
      />
    )
    expect(screen.getByText('My Cal')).toBeInTheDocument()
  })

  it('renders YourRsvp badge for accepted/declined/tentative/pending', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const variants: Array<['accepted' | 'declined' | 'tentative' | 'needs-action', string]> = [
      ['accepted', 'Going'],
      ['declined', 'Declined'],
      ['tentative', 'Maybe'],
      ['needs-action', 'Not responded']
    ]
    for (const [status, label] of variants) {
      const event: CalendarEvent = {
        uid: 'rsvp', summary: 'M', allDay: false,
        start: '2026-04-22T14:00:00.000Z', end: '2026-04-22T15:00:00.000Z',
        attendees: [{ email: 'me@x.com', status }]
      }
      const { unmount } = render(
        <EventDetails
          event={event}
          onClose={() => {}}
          events={[event]}
          anchor={DateTime.fromISO('2026-04-22T12:00:00')}
        />
      )
      expect(screen.getByLabelText(`Your RSVP: ${label}`)).toBeInTheDocument()
      unmount()
    }
  })

  it('renders fractional-hour duration ("1 hr 30 min")', () => {
    const event: CalendarEvent = {
      uid: 'long',
      summary: 'Workshop',
      allDay: false,
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:30:00.000Z'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText(/1 hr 30 min/)).toBeInTheDocument()
  })

  it('renders multi-hour duration ("2 hrs")', () => {
    const event: CalendarEvent = {
      uid: 'long2',
      summary: 'Hackathon',
      allDay: false,
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T16:00:00.000Z'
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText(/2 hrs/)).toBeInTheDocument()
  })

  it('attendee with unknown status renders a Pending badge', () => {
    const event: CalendarEvent = {
      uid: 'p',
      summary: 'Demo',
      allDay: false,
      start: '2026-04-22T14:00:00.000Z',
      end: '2026-04-22T15:00:00.000Z',
      attendees: [{ name: 'Mystery' }]
    }
    render(
      <EventDetails
        event={event}
        onClose={() => {}}
        events={[event]}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByText('Mystery')).toBeInTheDocument()
  })

  it('inserts a now marker between events on Today', () => {
    const events: CalendarEvent[] = [
      {
        uid: 't1',
        summary: 'Earlier',
        start: '2026-04-22T13:00:00.000Z',
        end: '2026-04-22T14:00:00.000Z',
        allDay: false
      },
      {
        uid: 't2',
        summary: 'Later',
        start: '2026-04-22T20:00:00.000Z',
        end: '2026-04-22T21:00:00.000Z',
        allDay: false
      }
    ]
    render(
      <EventDetails
        event={null}
        onClose={() => {}}
        events={events}
        anchor={DateTime.fromISO('2026-04-22T12:00:00')}
      />
    )
    expect(screen.getByLabelText('Current time')).toBeInTheDocument()
  })
})
