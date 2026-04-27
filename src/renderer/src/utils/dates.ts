import { DateTime } from 'luxon'
import type { View } from '../../../shared/types'
import { getPrefsSnapshot } from './prefsSnapshot'

/** 0 = Sunday start, 1 = Monday start. Default Sunday; could be made configurable later. */
export type WeekStart = 0 | 1

export function startOfWeek(d: DateTime, weekStartsOn: WeekStart = 0): DateTime {
  // luxon weekday: 1=Mon..7=Sun
  const mondayBased = d.weekday // 1..7
  const sundayBased = mondayBased % 7 // Mon=1..Sat=6, Sun=0
  const offset = weekStartsOn === 0 ? sundayBased : (sundayBased + 6) % 7
  return d.startOf('day').minus({ days: offset })
}

export function endOfWeek(d: DateTime, weekStartsOn: WeekStart = 0): DateTime {
  return startOfWeek(d, weekStartsOn).plus({ days: 6 }).endOf('day')
}

export function weekDays(anchor: DateTime, count: number = 7, weekStartsOn: WeekStart = 0): DateTime[] {
  const s = startOfWeek(anchor, weekStartsOn)
  const out: DateTime[] = []
  for (let i = 0; i < count; i++) out.push(s.plus({ days: i }))
  return out
}

export function monthGridDays(anchor: DateTime, weekStartsOn: WeekStart = 0): DateTime[] {
  const firstOfMonth = anchor.startOf('month')
  const gridStart = startOfWeek(firstOfMonth, weekStartsOn)
  const lastOfMonth = anchor.endOf('month')
  const gridEnd = endOfWeek(lastOfMonth, weekStartsOn)
  const out: DateTime[] = []
  let cur = gridStart
  while (cur <= gridEnd) {
    out.push(cur)
    cur = cur.plus({ days: 1 })
  }
  return out
}

export function rangeForView(
  anchor: DateTime,
  view: View,
  daysInWeek = 7,
  weekStartsOn: WeekStart = 0
): { start: DateTime; end: DateTime } {
  if (view === 'day') {
    return { start: anchor.startOf('day'), end: anchor.endOf('day') }
  }
  if (view === 'week') {
    const s = startOfWeek(anchor, weekStartsOn)
    return { start: s, end: s.plus({ days: daysInWeek - 1 }).endOf('day') }
  }
  const firstOfMonth = anchor.startOf('month')
  const lastOfMonth = anchor.endOf('month')
  return {
    start: startOfWeek(firstOfMonth, weekStartsOn),
    end: endOfWeek(lastOfMonth, weekStartsOn)
  }
}

export function formatTitle(anchor: DateTime, view: View): string {
  if (view === 'day') return anchor.toFormat('cccc, LLLL d, yyyy')
  if (view === 'month') return anchor.toFormat('LLLL yyyy')
  const s = startOfWeek(anchor)
  const e = s.plus({ days: 6 })
  if (s.month === e.month) return s.toFormat('LLLL yyyy')
  if (s.year === e.year) return `${s.toFormat('LLL')} – ${e.toFormat('LLL yyyy')}`
  return `${s.toFormat('LLL yyyy')} – ${e.toFormat('LLL yyyy')}`
}

export function navigate(anchor: DateTime, view: View, direction: 1 | -1, daysInWeek = 7): DateTime {
  if (view === 'day') return anchor.plus({ days: direction })
  if (view === 'week') return anchor.plus({ days: direction * daysInWeek })
  return anchor.plus({ months: direction })
}

export function isSameDay(a: DateTime, b: DateTime): boolean {
  return a.hasSame(b, 'day')
}

export function minutesSinceMidnight(d: DateTime): number {
  return d.hour * 60 + d.minute
}

/** Parse a CalendarEvent's start/end string into a Luxon DateTime in the viewer's local zone. */
export function eventStart(e: { start: string; allDay: boolean }): DateTime {
  if (e.allDay) {
    // Civil date "YYYY-MM-DD": parse as local midnight
    return DateTime.fromISO(e.start)
  }
  // ISO with Z or offset → local zone
  return DateTime.fromISO(e.start).setZone(DateTime.local().zoneName)
}

export function eventEnd(e: { end: string; allDay: boolean }): DateTime {
  if (e.allDay) return DateTime.fromISO(e.end)
  return DateTime.fromISO(e.end).setZone(DateTime.local().zoneName)
}

/** Weekday single-letter headers: S M T W T F S. */
export const WEEKDAY_LETTERS_SUN = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
export const WEEKDAY_LETTERS_MON = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
export const WEEKDAY_SHORT_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function weekdayLetters(weekStartsOn: WeekStart = 0): string[] {
  return weekStartsOn === 0 ? WEEKDAY_LETTERS_SUN : WEEKDAY_LETTERS_MON
}

/**
 * Format a time-of-day according to the user's `timeFormat` preference.
 * 12h: "2 PM" / "2:30 PM" (drops minutes when on the hour).
 * 24h: "14:00" / "14:30".
 */
export function formatTimeOfDay(dt: DateTime): string {
  const fmt = getPrefsSnapshot().timeFormat
  if (fmt === '24h') {
    return dt.toFormat('HH:mm')
  }
  return dt.minute === 0 ? dt.toFormat('h a') : dt.toFormat('h:mm a')
}
