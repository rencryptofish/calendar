import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DateTime, Settings } from 'luxon'
import {
  classifyMeeting,
  computeMeetingStats,
  countWeekdaysInRange,
  dedupeEvents,
  durationMinutes,
  formatMinutes,
  isMeeting,
  rangeForPeriod
} from '../../../src/renderer/src/utils/stats'
import type { CalendarEvent } from '../../../src/shared/types'

function timed(
  uid: string,
  start: string,
  end: string,
  extra: Partial<CalendarEvent> = {}
): CalendarEvent {
  return {
    uid,
    summary: extra.summary ?? `Event ${uid}`,
    start,
    end,
    allDay: false,
    ...extra
  }
}

describe('stats utils', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    // Pin the renderer's "local" zone so day-of-week / hour bucketing is deterministic.
    Settings.defaultZone = 'America/New_York'
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  describe('isMeeting', () => {
    it('flags multi-attendee timed events as meetings', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [{ email: 'me@x.com' }, { email: 'them@x.com' }]
      })
      expect(isMeeting(e, 'me@x.com')).toBe(true)
    })

    it('counts video calls even when attendee list is missing', () => {
      const e = timed('b', '2026-04-20T14:00:00.000Z', '2026-04-20T14:30:00.000Z', {
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      })
      expect(isMeeting(e, null)).toBe(true)
    })

    it('counts events with no attendees as self-block meetings', () => {
      const e = timed('c', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z')
      expect(isMeeting(e, null)).toBe(true)
      expect(classifyMeeting(e, 'me@x.com')).toBe('self')
    })

    it('counts self-blocks (only the user as an invitee) as meetings', () => {
      const e = timed('selfblock', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [{ email: 'me@x.com' }]
      })
      expect(isMeeting(e, 'me@x.com')).toBe(true)
    })

    it('excludes all-day events', () => {
      const e: CalendarEvent = {
        uid: 'd',
        summary: 'Holiday',
        start: '2026-04-20',
        end: '2026-04-21',
        allDay: true,
        attendees: [{ email: 'me@x.com' }, { email: 'them@x.com' }]
      }
      expect(isMeeting(e, 'me@x.com')).toBe(false)
    })

    it('excludes meetings the user declined', () => {
      const e = timed('e', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [
          { email: 'me@x.com', status: 'declined' },
          { email: 'them@x.com' }
        ]
      })
      expect(isMeeting(e, 'me@x.com')).toBe(false)
    })
  })

  describe('classifyMeeting', () => {
    it('returns "self" when only the user is on the invite list', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [{ email: 'me@acme.com' }]
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('self')
    })

    it('returns "self" when there are no other invitees and no organizer', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        conferenceUrl: 'https://meet.google.com/xyz'
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('self')
    })

    it('returns "internal" when every other invitee shares the user domain', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [
          { email: 'me@acme.com' },
          { email: 'alice@acme.com' },
          { email: 'bob@acme.com' }
        ]
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('internal')
    })

    it('returns "external" when at least one invitee is on a different domain', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [
          { email: 'me@acme.com' },
          { email: 'alice@acme.com' },
          { email: 'guest@vendor.com' }
        ]
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('external')
    })

    it('considers the organizer email when classifying', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        organizer: { email: 'host@vendor.com' },
        attendees: [{ email: 'me@acme.com' }]
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('external')
    })

    it('falls back to "external" when the user email is unknown', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [{ email: 'alice@acme.com' }, { email: 'bob@acme.com' }]
      })
      expect(classifyMeeting(e, null)).toBe('external')
    })

    it('matches domain comparisons case-insensitively', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        attendees: [{ email: 'Alice@ACME.com' }, { email: 'me@acme.com' }]
      })
      expect(classifyMeeting(e, 'ME@acme.com')).toBe('internal')
    })

    it('ignores calendar system, group, and resource identities when classifying', () => {
      const e = timed('noise', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z', {
        organizer: { email: 'calendar-invite@lu.ma' },
        attendees: [
          { email: 'me@acme.com' },
          { email: 'team@group.calendar.google.com' },
          { email: 'room@resource.calendar.google.com' }
        ]
      })
      expect(classifyMeeting(e, 'me@acme.com')).toBe('self')
    })
  })

  describe('dedupeEvents', () => {
    it('drops duplicate uid+start pairs but keeps recurring siblings', () => {
      const a = timed('series', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z')
      const b = timed('series', '2026-04-21T14:00:00.000Z', '2026-04-21T15:00:00.000Z')
      const dupOfA = timed('series', '2026-04-20T14:00:00.000Z', '2026-04-20T15:00:00.000Z')
      expect(dedupeEvents([a, b, dupOfA])).toEqual([a, b])
    })
  })

  describe('durationMinutes', () => {
    it('returns the wall-clock minute difference', () => {
      const e = timed('a', '2026-04-20T14:00:00.000Z', '2026-04-20T15:30:00.000Z')
      expect(durationMinutes(e)).toBe(90)
    })
    it('clamps to zero for inverted ranges', () => {
      const e = timed('a', '2026-04-20T15:00:00.000Z', '2026-04-20T14:00:00.000Z')
      expect(durationMinutes(e)).toBe(0)
    })
  })

  describe('formatMinutes', () => {
    it('formats hours+minutes', () => {
      expect(formatMinutes(0)).toBe('0m')
      expect(formatMinutes(45)).toBe('45m')
      expect(formatMinutes(60)).toBe('1h')
      expect(formatMinutes(90)).toBe('1h 30m')
      expect(formatMinutes(125)).toBe('2h 5m')
    })
  })

  describe('countWeekdaysInRange', () => {
    it('counts Mon-Fri days in a one-week window', () => {
      const start = DateTime.fromISO('2026-04-20T00:00:00', { zone: 'America/New_York' }) // Mon
      const end = DateTime.fromISO('2026-04-26T23:59:59', { zone: 'America/New_York' }) // Sun
      expect(countWeekdaysInRange(start, end)).toBe(5)
    })

    it('handles partial weeks', () => {
      const start = DateTime.fromISO('2026-04-25T00:00:00', { zone: 'America/New_York' }) // Sat
      const end = DateTime.fromISO('2026-04-28T23:59:59', { zone: 'America/New_York' }) // Tue
      expect(countWeekdaysInRange(start, end)).toBe(2) // Mon + Tue
    })
  })

  describe('rangeForPeriod', () => {
    it('30d window covers 30 calendar days back from now', () => {
      const now = DateTime.fromISO('2026-04-29T12:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('30d', now)
      // End-inclusive range: [now-29d 00:00, now 23:59:59]
      expect(end.toISODate()).toBe('2026-04-29')
      expect(start.toISODate()).toBe('2026-03-31')
    })
  })

  describe('computeMeetingStats', () => {
    it('summarizes meetings, hours, busiest day, collaborators', () => {
      // Pretend "now" is Wed Apr 29, 2026 (matches today's CLAUDE.md context).
      const now = DateTime.fromISO('2026-04-29T17:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('30d', now)

      const events: CalendarEvent[] = [
        // Mon Apr 27, 60m, with Alice → internal
        timed('m1', '2026-04-27T13:00:00.000Z', '2026-04-27T14:00:00.000Z', {
          attendees: [
            { email: 'me@x.com' },
            { email: 'alice@x.com', name: 'Alice A' }
          ]
        }),
        // Mon Apr 27, 30m, with Alice + Bob → internal
        timed('m2', '2026-04-27T18:00:00.000Z', '2026-04-27T18:30:00.000Z', {
          attendees: [
            { email: 'me@x.com' },
            { email: 'alice@x.com', name: 'Alice A' },
            { email: 'bob@x.com', name: 'Bob B' }
          ]
        }),
        // Wed Apr 29, 45m, video-only → self (no attendees)
        timed('m3', '2026-04-29T15:00:00.000Z', '2026-04-29T15:45:00.000Z', {
          conferenceUrl: 'https://meet.google.com/xyz'
        }),
        // Declined — excluded
        timed('mdec', '2026-04-28T13:00:00.000Z', '2026-04-28T14:00:00.000Z', {
          attendees: [
            { email: 'me@x.com', status: 'declined' },
            { email: 'alice@x.com' }
          ]
        }),
        // Tue Apr 28, 60m, no attendees → self-block
        timed('mfocus', '2026-04-28T19:00:00.000Z', '2026-04-28T20:00:00.000Z'),
        // All-day — excluded
        {
          uid: 'mday',
          summary: 'Conf',
          start: '2026-04-28',
          end: '2026-04-29',
          allDay: true,
          attendees: [{ email: 'me@x.com' }, { email: 'them@x.com' }]
        }
      ]

      const stats = computeMeetingStats(events, start, end, 'me@x.com')

      // Summary, charts, RSVP, and collaborator counts all use meetings *with others*
      // — self-blocks (m3, mfocus) are excluded from these aggregates.
      expect(stats.summary.totalMeetings).toBe(2)
      expect(stats.summary.totalMinutes).toBe(60 + 30)
      expect(stats.summary.avgMinutes).toBe(45)
      expect(stats.summary.busiestDayLabel).toBe('Mon')
      expect(stats.summary.uniqueCollaborators).toBe(2)

      // Per-weekday averages: 30d window starting Mar 31 → Apr 29 has 22 weekdays.
      const weekdays = countWeekdaysInRange(start, end)
      expect(weekdays).toBe(22)
      expect(stats.summary.avgMinutesPerWeekday).toBeCloseTo(90 / 22, 5)
      expect(stats.summary.avgMeetingsPerWeekday).toBeCloseTo(2 / 22, 5)
      expect(stats.summary.avgPeoplePerWeekday).toBeCloseTo(2 / 22, 5)
      // Busiest weekday is Monday: 4 Mondays in the range, 90m total → 22.5m avg.
      expect(stats.summary.busiestDayAvgMinutes).toBeCloseTo(22.5, 5)

      // Top collaborators only includes off-domain collaborators.
      expect(stats.topCollaborators).toEqual([])

      // Hour bucketing: meeting m1 starts 09:00 NY local (= 13:00 UTC).
      const nineAm = stats.byHour.find((h) => h.hour === 9)
      expect(nineAm?.count).toBe(1)

      // RSVP: only the two with-others meetings land here, both unknown.
      expect(stats.rsvp.unknown).toBe(2)
      expect(stats.rsvp.needsAction).toBe(0)
      expect(stats.rsvp.declined).toBe(0)

      // The byType breakdown is the only place self-blocks still get counted.
      expect(stats.byType.internal).toEqual({ count: 2, minutes: 90 })
      expect(stats.byType.self).toEqual({ count: 2, minutes: 105 })
      expect(stats.byType.external).toEqual({ count: 0, minutes: 0 })

      // Per-day buckets reflect with-others only.
      const mon = stats.byDayOfWeek.find((d) => d.label === 'Mon')!
      expect(mon.byType.internal).toEqual({ count: 2, minutes: 90 })
      expect(mon.byType.self).toEqual({ count: 0, minutes: 0 })
      const tue = stats.byDayOfWeek.find((d) => d.label === 'Tue')!
      expect(tue.byType.self).toEqual({ count: 0, minutes: 0 })
      expect(tue.count).toBe(0)
      const wed = stats.byDayOfWeek.find((d) => d.label === 'Wed')!
      expect(wed.byType.self).toEqual({ count: 0, minutes: 0 })
      expect(wed.count).toBe(0)

      // Per-week buckets do too.
      const apr27Week = stats.byWeek.find((w) => w.weekStart === '2026-04-27')!
      expect(apr27Week.byType.internal).toEqual({ count: 2, minutes: 90 })
      expect(apr27Week.byType.self).toEqual({ count: 0, minutes: 0 })
      expect(apr27Week.count).toBe(2)
    })

    it('returns zeroed summary when there are no meetings', () => {
      const now = DateTime.fromISO('2026-04-29T12:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('7d', now)
      const stats = computeMeetingStats([], start, end, null)
      expect(stats.summary.totalMeetings).toBe(0)
      expect(stats.summary.totalMinutes).toBe(0)
      expect(stats.summary.avgMinutes).toBe(0)
      expect(stats.summary.busiestDayLabel).toBeNull()
      expect(stats.topCollaborators).toEqual([])
      expect(stats.byType).toEqual({
        self: { count: 0, minutes: 0 },
        internal: { count: 0, minutes: 0 },
        external: { count: 0, minutes: 0 }
      })
    })

    it('counts unique external collaborators per week', () => {
      const now = DateTime.fromISO('2026-04-29T17:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('30d', now)
      const events: CalendarEvent[] = [
        // Week of Apr 27: alice@vendor.com once, bob@vendor.com twice (still 2 unique)
        timed('w1a', '2026-04-27T13:00:00.000Z', '2026-04-27T14:00:00.000Z', {
          attendees: [{ email: 'me@acme.com' }, { email: 'alice@vendor.com' }]
        }),
        timed('w1b', '2026-04-28T13:00:00.000Z', '2026-04-28T14:00:00.000Z', {
          attendees: [{ email: 'me@acme.com' }, { email: 'bob@vendor.com' }]
        }),
        timed('w1c', '2026-04-29T13:00:00.000Z', '2026-04-29T14:00:00.000Z', {
          attendees: [{ email: 'me@acme.com' }, { email: 'BOB@vendor.com' }]
        }),
        // Week of Apr 20: only colleagues — should land at 0 externals
        timed('w0', '2026-04-22T13:00:00.000Z', '2026-04-22T14:00:00.000Z', {
          attendees: [{ email: 'me@acme.com' }, { email: 'alice@acme.com' }]
        })
      ]
      const stats = computeMeetingStats(events, start, end, 'me@acme.com')
      const apr27 = stats.byWeek.find((w) => w.weekStart === '2026-04-27')!
      expect(apr27.uniqueExternals).toBe(2) // alice + bob (case-insensitive)
      const apr20 = stats.byWeek.find((w) => w.weekStart === '2026-04-20')!
      expect(apr20.uniqueExternals).toBe(0)
    })

    it('lists only external collaborators in top collaborators', () => {
      const now = DateTime.fromISO('2026-04-29T17:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('30d', now)
      const events: CalendarEvent[] = [
        timed('mixed1', '2026-04-27T13:00:00.000Z', '2026-04-27T14:00:00.000Z', {
          attendees: [
            { email: 'me@acme.com' },
            { email: 'alice@acme.com', name: 'Alice Internal' },
            { email: 'eve@vendor.com', name: 'Eve External' },
            { email: 'calendar-invite@lu.ma' }
          ]
        }),
        timed('mixed2', '2026-04-28T13:00:00.000Z', '2026-04-28T13:30:00.000Z', {
          organizer: { email: 'host@partner.com', name: 'Host External' },
          attendees: [
            { email: 'me@acme.com' },
            { email: 'alice@acme.com', name: 'Alice Internal' },
            { email: 'EVE@vendor.com' },
            { email: 'team@group.calendar.google.com' },
            { email: 'room@resource.calendar.google.com' }
          ]
        }),
        timed('ignored-only', '2026-04-29T13:00:00.000Z', '2026-04-29T13:30:00.000Z', {
          attendees: [
            { email: 'me@acme.com' },
            { email: 'calendar-invite@lu.ma' },
            { email: 'team@group.calendar.google.com' },
            { email: 'room@resource.calendar.google.com' }
          ]
        })
      ]
      const stats = computeMeetingStats(events, start, end, 'me@acme.com')

      expect(stats.summary.uniqueCollaborators).toBe(3)
      const apr27 = stats.byWeek.find((w) => w.weekStart === '2026-04-27')!
      expect(apr27.uniqueExternals).toBe(2)
      expect(stats.byType.self).toEqual({ count: 1, minutes: 30 })
      expect(stats.topCollaborators.map((c) => c.email)).toEqual([
        'eve@vendor.com',
        'host@partner.com'
      ])
      expect(stats.topCollaborators[0]).toMatchObject({
        name: 'Eve External',
        count: 2,
        minutes: 90
      })
    })

    it('reports 0 externals when the user email is unknown', () => {
      const now = DateTime.fromISO('2026-04-29T12:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('7d', now)
      const events: CalendarEvent[] = [
        timed('a', '2026-04-28T13:00:00.000Z', '2026-04-28T14:00:00.000Z', {
          attendees: [{ email: 'alice@acme.com' }, { email: 'bob@vendor.com' }]
        })
      ]
      const stats = computeMeetingStats(events, start, end, null)
      for (const w of stats.byWeek) expect(w.uniqueExternals).toBe(0)
    })

    it('classifies a self-block + an external meeting correctly', () => {
      const now = DateTime.fromISO('2026-04-29T17:00:00', { zone: 'America/New_York' })
      const { start, end } = rangeForPeriod('7d', now)
      const events: CalendarEvent[] = [
        // Self-block: 30m — counted in byType but not in summary/charts
        timed('selfblk', '2026-04-28T17:00:00.000Z', '2026-04-28T17:30:00.000Z', {
          attendees: [{ email: 'me@acme.com' }]
        }),
        // External: 60m, vendor on the other side
        timed('ext', '2026-04-28T18:00:00.000Z', '2026-04-28T19:00:00.000Z', {
          attendees: [
            { email: 'me@acme.com' },
            { email: 'alice@acme.com' },
            { email: 'guest@vendor.com' }
          ]
        })
      ]
      const stats = computeMeetingStats(events, start, end, 'me@acme.com')
      // Summary excludes self-blocks → only the external meeting counts.
      expect(stats.summary.totalMeetings).toBe(1)
      expect(stats.summary.totalMinutes).toBe(60)
      // Type breakdown still tracks both.
      expect(stats.byType.self).toEqual({ count: 1, minutes: 30 })
      expect(stats.byType.external).toEqual({ count: 1, minutes: 60 })
      expect(stats.byType.internal).toEqual({ count: 0, minutes: 0 })
    })
  })
})
