import { describe, expect, it } from 'vitest'
import { rsvpBadgeLabel, rsvpVisual, userRsvpStatus } from '../../../src/renderer/src/utils/rsvp'
import type { CalendarEvent } from '../../../src/shared/types'

const baseEvent: CalendarEvent = {
  uid: 'e1',
  summary: 'Meeting',
  start: '2026-04-22T15:00:00.000Z',
  end: '2026-04-22T16:00:00.000Z',
  allDay: false
}

describe('userRsvpStatus', () => {
  it('returns null when no email is configured', () => {
    expect(userRsvpStatus(baseEvent, null)).toBeNull()
    expect(userRsvpStatus(baseEvent, '   ')).toBeNull()
  })

  it('returns "accepted" when user is the organizer', () => {
    const ev: CalendarEvent = {
      ...baseEvent,
      organizer: { email: 'me@x.com', organizer: true }
    }
    expect(userRsvpStatus(ev, 'me@x.com')).toBe('accepted')
    expect(userRsvpStatus(ev, 'ME@X.COM')).toBe('accepted')
  })

  it('returns the matched attendee status', () => {
    const ev: CalendarEvent = {
      ...baseEvent,
      attendees: [
        { email: 'me@x.com', status: 'tentative' },
        { email: 'other@x.com', status: 'accepted' }
      ]
    }
    expect(userRsvpStatus(ev, 'me@x.com')).toBe('tentative')
  })

  it('returns null when user is not in attendees and not organizer', () => {
    expect(userRsvpStatus(baseEvent, 'me@x.com')).toBeNull()
  })

  it('returns null when matched attendee has no status', () => {
    const ev: CalendarEvent = {
      ...baseEvent,
      attendees: [{ email: 'me@x.com' }]
    }
    expect(userRsvpStatus(ev, 'me@x.com')).toBeNull()
  })
})

describe('rsvpVisual', () => {
  it('maps statuses to visual keys', () => {
    expect(rsvpVisual('declined')).toBe('declined')
    expect(rsvpVisual('tentative')).toBe('tentative')
    expect(rsvpVisual('needs-action')).toBe('pending')
    expect(rsvpVisual('accepted')).toBeNull()
    expect(rsvpVisual(null)).toBeNull()
  })
})

describe('rsvpBadgeLabel', () => {
  it('returns human labels for each status', () => {
    expect(rsvpBadgeLabel('accepted')).toBe('Going')
    expect(rsvpBadgeLabel('tentative')).toBe('Maybe')
    expect(rsvpBadgeLabel('declined')).toBe('Declined')
    expect(rsvpBadgeLabel('needs-action')).toBe('Not responded')
    expect(rsvpBadgeLabel(null)).toBeNull()
  })
})
