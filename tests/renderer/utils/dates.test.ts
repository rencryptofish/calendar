import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DateTime, Settings } from 'luxon'
import {
  bannerSpan,
  endOfWeek,
  eventEnd,
  eventStart,
  formatTimeOfDay,
  formatTitle,
  isBannerLike,
  isSameDay,
  minutesSinceMidnight,
  monthGridDays,
  navigate,
  rangeForView,
  startOfWeek,
  weekdayLetters,
  WEEKDAY_LETTERS_MON,
  WEEKDAY_LETTERS_SUN,
  WEEKDAY_SHORT_SUN,
  weekDays
} from '../../../src/renderer/src/utils/dates'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

describe('dates utils', () => {
  const originalZone = Settings.defaultZone

  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
  })

  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  describe('startOfWeek/endOfWeek', () => {
    it('uses Sunday as start by default', () => {
      const wed = DateTime.fromISO('2026-04-22T12:00:00') // Wed
      const start = startOfWeek(wed)
      expect(start.weekday).toBe(7) // Sunday is luxon weekday 7
      expect(start.toISODate()).toBe('2026-04-19') // Sunday before Wed Apr 22
    })

    it('supports Monday-start weeks', () => {
      const wed = DateTime.fromISO('2026-04-22T12:00:00')
      const start = startOfWeek(wed, 1)
      expect(start.toISODate()).toBe('2026-04-20') // Monday Apr 20
    })

    it('handles a Sunday anchor with Sunday-start', () => {
      const sun = DateTime.fromISO('2026-04-19T15:00:00') // Sun
      expect(startOfWeek(sun).toISODate()).toBe('2026-04-19')
    })

    it('handles a Sunday anchor with Monday-start (rolls back 6 days)', () => {
      const sun = DateTime.fromISO('2026-04-19T15:00:00')
      expect(startOfWeek(sun, 1).toISODate()).toBe('2026-04-13')
    })

    it('endOfWeek is six days after start, end-of-day', () => {
      const wed = DateTime.fromISO('2026-04-22T12:00:00')
      const end = endOfWeek(wed)
      expect(end.toISODate()).toBe('2026-04-25') // Saturday
      expect(end.hour).toBe(23)
      expect(end.minute).toBe(59)
    })
  })

  describe('weekDays', () => {
    it('returns 7 days starting at the weekStart', () => {
      const days = weekDays(DateTime.fromISO('2026-04-22T12:00:00'))
      expect(days).toHaveLength(7)
      expect(days[0]!.toISODate()).toBe('2026-04-19')
      expect(days[6]!.toISODate()).toBe('2026-04-25')
    })

    it('honors custom count', () => {
      const days = weekDays(DateTime.fromISO('2026-04-22T12:00:00'), 3)
      expect(days).toHaveLength(3)
    })
  })

  describe('monthGridDays', () => {
    it('returns a multi-of-7 day list spanning full weeks', () => {
      const days = monthGridDays(DateTime.fromISO('2026-04-15T12:00:00'))
      expect(days.length % 7).toBe(0)
      // First day should be a Sunday
      expect(days[0]!.weekday).toBe(7)
      // Should include Apr 1 and Apr 30
      const isos = days.map(d => d.toISODate())
      expect(isos).toContain('2026-04-01')
      expect(isos).toContain('2026-04-30')
    })

    it('handles a Monday-start grid', () => {
      const days = monthGridDays(DateTime.fromISO('2026-04-15T12:00:00'), 1)
      expect(days[0]!.weekday).toBe(1)
    })
  })

  describe('rangeForView', () => {
    const anchor = DateTime.fromISO('2026-04-22T12:00:00')
    it('day view = single day', () => {
      const r = rangeForView(anchor, 'day')
      expect(r.start.toISODate()).toBe('2026-04-22')
      expect(r.end.toISODate()).toBe('2026-04-22')
    })
    it('week view = full week', () => {
      const r = rangeForView(anchor, 'week')
      expect(r.start.toISODate()).toBe('2026-04-19')
      expect(r.end.toISODate()).toBe('2026-04-25')
    })
    it('week view honors daysInWeek', () => {
      const r = rangeForView(anchor, 'week', 3)
      expect(r.start.toISODate()).toBe('2026-04-19')
      expect(r.end.toISODate()).toBe('2026-04-21')
    })
    it('month view = padded weeks of the month', () => {
      const r = rangeForView(anchor, 'month')
      expect(r.start.weekday).toBe(7)
    })
  })

  describe('formatTitle', () => {
    it('renders day view as a long readable date', () => {
      const t = formatTitle(DateTime.fromISO('2026-04-22T12:00:00'), 'day')
      expect(t).toBe('Wednesday, April 22, 2026')
    })
    it('renders month view as month + year', () => {
      const t = formatTitle(DateTime.fromISO('2026-04-22T12:00:00'), 'month')
      expect(t).toBe('April 2026')
    })
    it('renders week view single-month case', () => {
      const t = formatTitle(DateTime.fromISO('2026-04-22T12:00:00'), 'week')
      expect(t).toBe('April 2026')
    })
    it('renders week view spanning two months in the same year', () => {
      const t = formatTitle(DateTime.fromISO('2026-04-29T12:00:00'), 'week')
      expect(t).toMatch(/Apr.*May 2026/)
    })
    it('renders week title using Monday-start weeks when requested', () => {
      const t = formatTitle(DateTime.fromISO('2026-03-01T12:00:00'), 'week', 1)
      expect(t).toMatch(/Feb.*Mar 2026/)
    })
    it('renders week view spanning two years', () => {
      const t = formatTitle(DateTime.fromISO('2026-12-30T12:00:00'), 'week')
      expect(t).toMatch(/Dec 2026.*Jan 2027/)
    })
  })

  describe('navigate', () => {
    const a = DateTime.fromISO('2026-04-22T12:00:00')
    it('day navigates by ±1 day', () => {
      expect(navigate(a, 'day', 1).toISODate()).toBe('2026-04-23')
      expect(navigate(a, 'day', -1).toISODate()).toBe('2026-04-21')
    })
    it('week navigates by ±daysInWeek days', () => {
      expect(navigate(a, 'week', 1).toISODate()).toBe('2026-04-29')
      expect(navigate(a, 'week', 1, 3).toISODate()).toBe('2026-04-25')
    })
    it('month navigates by ±1 month', () => {
      expect(navigate(a, 'month', 1).toISODate()).toBe('2026-05-22')
      expect(navigate(a, 'month', -1).toISODate()).toBe('2026-03-22')
    })
  })

  describe('isSameDay', () => {
    it('treats same calendar day as equal', () => {
      const a = DateTime.fromISO('2026-04-22T01:00:00')
      const b = DateTime.fromISO('2026-04-22T23:00:00')
      expect(isSameDay(a, b)).toBe(true)
    })
    it('different calendar days are not equal', () => {
      const a = DateTime.fromISO('2026-04-22T23:59:00')
      const b = DateTime.fromISO('2026-04-23T00:01:00')
      expect(isSameDay(a, b)).toBe(false)
    })
  })

  describe('minutesSinceMidnight', () => {
    it('computes minutes since midnight', () => {
      expect(minutesSinceMidnight(DateTime.fromISO('2026-04-22T00:00:00'))).toBe(0)
      expect(minutesSinceMidnight(DateTime.fromISO('2026-04-22T01:30:00'))).toBe(90)
      expect(minutesSinceMidnight(DateTime.fromISO('2026-04-22T23:59:00'))).toBe(23 * 60 + 59)
    })
  })

  describe('eventStart/eventEnd', () => {
    it('parses an all-day civil date as local midnight', () => {
      const dt = eventStart({ start: '2026-04-21', allDay: true })
      expect(dt.toISODate()).toBe('2026-04-21')
    })
    it('parses an all-day end as a civil date', () => {
      const dt = eventEnd({ end: '2026-04-22', allDay: true })
      expect(dt.toISODate()).toBe('2026-04-22')
    })
    it('parses a timed start as a UTC instant in local zone', () => {
      const dt = eventStart({ start: '2026-04-21T15:00:00.000Z', allDay: false })
      expect(dt.toUTC().toISO()).toBe('2026-04-21T15:00:00.000Z')
    })
    it('parses a timed end into local zone', () => {
      const dt = eventEnd({ end: '2026-04-21T16:00:00.000Z', allDay: false })
      expect(dt.toUTC().toISO()).toBe('2026-04-21T16:00:00.000Z')
    })
  })

  describe('weekday letters/labels', () => {
    it('exports both Sun- and Mon-first arrays', () => {
      expect(WEEKDAY_LETTERS_SUN[0]).toBe('S')
      expect(WEEKDAY_LETTERS_MON[0]).toBe('M')
      expect(WEEKDAY_SHORT_SUN[0]).toBe('Sun')
    })
    it('weekdayLetters returns the right array for each start', () => {
      expect(weekdayLetters(0)).toBe(WEEKDAY_LETTERS_SUN)
      expect(weekdayLetters(1)).toBe(WEEKDAY_LETTERS_MON)
    })
  })

  describe('isBannerLike', () => {
    it('returns true for true all-day events', () => {
      expect(
        isBannerLike({ start: '2026-04-22', end: '2026-04-23', allDay: true })
      ).toBe(true)
    })

    it('returns true for a 24h timed event', () => {
      // Midnight EDT Apr 22 → midnight EDT Apr 23
      expect(
        isBannerLike({
          start: '2026-04-22T04:00:00.000Z',
          end: '2026-04-23T04:00:00.000Z',
          allDay: false
        })
      ).toBe(true)
    })

    it('returns true for multi-day timed events', () => {
      expect(
        isBannerLike({
          start: '2026-04-22T04:00:00.000Z',
          end: '2026-04-25T04:00:00.000Z',
          allDay: false
        })
      ).toBe(true)
    })

    it('returns false for events shorter than 24 hours', () => {
      expect(
        isBannerLike({
          start: '2026-04-22T04:00:00.000Z',
          end: '2026-04-23T03:59:00.000Z',
          allDay: false
        })
      ).toBe(false)
    })

    it('returns false for short cross-midnight events', () => {
      // 11 PM Apr 21 EDT → 1 AM Apr 22 EDT (2 hours)
      expect(
        isBannerLike({
          start: '2026-04-22T03:00:00.000Z',
          end: '2026-04-22T05:00:00.000Z',
          allDay: false
        })
      ).toBe(false)
    })

    it('returns false for invalid inputs', () => {
      expect(
        isBannerLike({ start: 'not-a-date', end: 'also-not', allDay: false })
      ).toBe(false)
    })
  })

  describe('bannerSpan', () => {
    it('returns iCal-exclusive span for all-day events', () => {
      const span = bannerSpan({
        start: '2026-04-22',
        end: '2026-04-25',
        allDay: true
      })
      expect(span?.startDay.toISODate()).toBe('2026-04-22')
      expect(span?.endDayExcl.toISODate()).toBe('2026-04-25')
    })

    it('covers exactly one column for a 24h midnight-to-midnight timed event', () => {
      // EDT viewer: midnight Apr 22 → midnight Apr 23
      const span = bannerSpan({
        start: '2026-04-22T04:00:00.000Z',
        end: '2026-04-23T04:00:00.000Z',
        allDay: false
      })
      expect(span?.startDay.toISODate()).toBe('2026-04-22')
      expect(span?.endDayExcl.toISODate()).toBe('2026-04-23')
    })

    it('covers two columns for a 24h timed event ending mid-day', () => {
      // 4 PM EDT Apr 22 → 4 PM EDT Apr 23
      const span = bannerSpan({
        start: '2026-04-22T20:00:00.000Z',
        end: '2026-04-23T20:00:00.000Z',
        allDay: false
      })
      expect(span?.startDay.toISODate()).toBe('2026-04-22')
      expect(span?.endDayExcl.toISODate()).toBe('2026-04-24')
    })

    it('returns null for invalid input', () => {
      expect(
        bannerSpan({ start: 'not-a-date', end: 'also-not', allDay: false })
      ).toBe(null)
    })
  })

  describe('formatTimeOfDay', () => {
    it('uses 12-hour format on the hour ("2 PM")', () => {
      expect(formatTimeOfDay(DateTime.fromISO('2026-04-21T14:00:00'))).toBe('2 PM')
    })
    it('uses 12-hour format with minutes ("2:30 PM")', () => {
      expect(formatTimeOfDay(DateTime.fromISO('2026-04-21T14:30:00'))).toBe('2:30 PM')
    })
    it('switches to 24-hour when prefs say so', () => {
      setPrefsSnapshot({ ...DEFAULT_PREFERENCES, timeFormat: '24h' })
      expect(formatTimeOfDay(DateTime.fromISO('2026-04-21T14:30:00'))).toBe('14:30')
      expect(formatTimeOfDay(DateTime.fromISO('2026-04-21T09:05:00'))).toBe('09:05')
    })
  })
})
