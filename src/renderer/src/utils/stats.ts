import { DateTime, Interval } from 'luxon'
import type { CalendarEvent, EventAttendee } from '../../../shared/types'
import { eventStart, eventEnd } from './dates'
import { userRsvpStatus } from './rsvp'

export type StatsPeriod = '7d' | '30d' | '90d' | '1y'

export const PERIOD_OPTIONS: ReadonlyArray<{ value: StatsPeriod; label: string; days: number }> = [
  { value: '7d', label: 'Last 7 days', days: 7 },
  { value: '30d', label: 'Last 30 days', days: 30 },
  { value: '90d', label: 'Last 90 days', days: 90 },
  { value: '1y', label: 'Last 12 months', days: 365 }
]

/**
 * A meeting is any timed event the user took part in. There are three shapes:
 *
 *   - Self-block: nobody else is on the invite list (no attendees, or only the
 *     user is listed). These are time the user held on their calendar — focus
 *     blocks, lunch, "buy milk" reminders all count as self-blocks.
 *   - Internal: every other invitee shares the user's email domain.
 *   - External: at least one invitee on a different domain.
 *
 * All-day events are excluded (holidays, multi-day trips), and declined
 * meetings are excluded — the user didn't actually take them.
 */
export function isMeeting(event: CalendarEvent, userEmail: string | null): boolean {
  if (event.allDay) return false
  const rsvp = userRsvpStatus(event, userEmail)
  if (rsvp === 'declined') return false
  return true
}

export type MeetingType = 'self' | 'internal' | 'external'

const IGNORED_CALENDAR_EMAILS = new Set(['calendar-invite@lu.ma'])
const IGNORED_CALENDAR_DOMAINS = new Set([
  'group.calendar.google.com',
  'resource.calendar.google.com'
])

function normalizeEmail(email: string | undefined | null): string {
  return email?.trim().toLowerCase() ?? ''
}

function emailDomain(email: string | undefined | null): string {
  if (!email) return ''
  const at = email.indexOf('@')
  return at < 0 ? '' : email.slice(at + 1).toLowerCase()
}

function isIgnoredCalendarIdentity(email: string): boolean {
  if (IGNORED_CALENDAR_EMAILS.has(email)) return true
  return IGNORED_CALENDAR_DOMAINS.has(emailDomain(email))
}

/**
 * Classify a meeting by who else is invited.
 *
 *   - 'self'     : nobody besides the user is on the invite list
 *   - 'internal' : all other invitees share the user's email domain
 *   - 'external' : at least one invitee is on a different domain
 *
 * If we don't know the user's email (no `userEmail`) we can't tell internal
 * from external, so any event with other invitees falls back to 'external'.
 */
export function classifyMeeting(event: CalendarEvent, userEmail: string | null): MeetingType {
  const lowerSelf = normalizeEmail(userEmail)
  const userDomain = emailDomain(lowerSelf)

  const otherDomains = new Set<string>()
  let otherCount = 0
  const consider = (email: string | undefined | null): void => {
    const lower = normalizeEmail(email)
    if (!lower || lower === lowerSelf || isIgnoredCalendarIdentity(lower)) return
    otherCount += 1
    const dom = emailDomain(lower)
    if (dom) otherDomains.add(dom)
  }

  consider(event.organizer?.email)
  for (const a of event.attendees ?? []) consider(a.email)

  if (otherCount === 0) return 'self'
  if (!userDomain) return 'external'
  for (const dom of otherDomains) {
    if (dom !== userDomain) return 'external'
  }
  return 'internal'
}

/**
 * Filters and dedupes events by uid+start. Materialized recurrences from the
 * same series share a uid but differ on start. Same uid+start can show up in
 * the padded fetch range — keep only one.
 */
export function dedupeEvents(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>()
  const out: CalendarEvent[] = []
  for (const e of events) {
    const k = `${e.uid}|${e.start}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(e)
  }
  return out
}

/** Duration of an event in minutes, clamped to 0. */
export function durationMinutes(event: CalendarEvent): number {
  const s = eventStart(event)
  const e = eventEnd(event)
  const ms = e.toMillis() - s.toMillis()
  return Math.max(0, Math.round(ms / 60000))
}

export interface StatsSummary {
  totalMeetings: number
  totalMinutes: number
  avgMinutes: number
  /** Average minutes-in-meetings per Mon–Fri weekday in the period. */
  avgMinutesPerWeekday: number
  /** Average meeting count per Mon–Fri weekday in the period. */
  avgMeetingsPerWeekday: number
  busiestDayLabel: string | null
  /** Total minutes on the busiest weekday (summed across every occurrence). */
  busiestDayMinutes: number
  /** Average minutes per single occurrence of the busiest weekday. */
  busiestDayAvgMinutes: number
  uniqueCollaborators: number
  /** Distinct collaborators normalized to per Mon–Fri weekday in the period. */
  avgPeoplePerWeekday: number
}

export interface WeekBucket {
  /** Monday-anchored start of the week, ISO date "YYYY-MM-DD". */
  weekStart: string
  shortLabel: string
  count: number
  minutes: number
  byType: TypeBreakdown
  /** Unique external (off-domain, non-self) email addresses on any meeting that week. */
  uniqueExternals: number
}

export interface DayBucket {
  /** 0 = Sunday … 6 = Saturday (matches luxon `weekday % 7`). */
  weekday: number
  label: string
  count: number
  minutes: number
  byType: TypeBreakdown
}

export interface HourBucket {
  /** 0..23 in the viewer's local zone. */
  hour: number
  count: number
}

export interface CollaboratorStat {
  email: string
  name?: string
  count: number
  minutes: number
}

export interface RsvpBreakdown {
  accepted: number
  tentative: number
  declined: number
  needsAction: number
  unknown: number
}

export interface TypeBucket {
  count: number
  minutes: number
}

export interface TypeBreakdown {
  self: TypeBucket
  internal: TypeBucket
  external: TypeBucket
}

export interface MeetingStats {
  summary: StatsSummary
  byWeek: WeekBucket[]
  byDayOfWeek: DayBucket[]
  byHour: HourBucket[]
  /** Top off-domain collaborators by minutes spent together. */
  topCollaborators: CollaboratorStat[]
  rsvp: RsvpBreakdown
  byType: TypeBreakdown
}

const SHORT_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function emptyTypeBreakdown(): TypeBreakdown {
  return {
    self: { count: 0, minutes: 0 },
    internal: { count: 0, minutes: 0 },
    external: { count: 0, minutes: 0 }
  }
}

/** Count Mon-Fri days in [start, end] inclusive (in the viewer's local zone). */
export function countWeekdaysInRange(start: DateTime, end: DateTime): number {
  let count = 0
  let cur = start.startOf('day')
  const stop = end.startOf('day')
  while (cur <= stop) {
    const wd = cur.weekday // luxon: 1=Mon..7=Sun
    if (wd >= 1 && wd <= 5) count += 1
    cur = cur.plus({ days: 1 })
  }
  return count
}

/**
 * How many times the given weekday (0=Sun..6=Sat per `dayBuckets`) occurred in
 * [start, end] inclusive.
 */
function countWeekdayOccurrences(
  start: DateTime,
  end: DateTime,
  weekdayIdx: number
): number {
  let count = 0
  let cur = start.startOf('day')
  const stop = end.startOf('day')
  while (cur <= stop) {
    if (cur.weekday % 7 === weekdayIdx) count += 1
    cur = cur.plus({ days: 1 })
  }
  return count
}

/**
 * Compute meeting metrics over a date range.
 *
 * `events` should already be filtered to overlap [rangeStart, rangeEnd]. We
 * still re-check membership using `eventStart` to catch padded extras and to
 * exclude future events (we report on what already happened).
 *
 * Self-blocks are included in the type breakdown (so the user can see how much
 * of their calendar is held time) but are excluded from the meeting-focused
 * aggregates (summary cards, weekly/day/hour charts, collaborators, RSVP).
 * They aren't really meetings — they're held time.
 */
export function computeMeetingStats(
  rawEvents: CalendarEvent[],
  rangeStart: DateTime,
  rangeEnd: DateTime,
  userEmail: string | null
): MeetingStats {
  const allKept = dedupeEvents(rawEvents).filter((e) => {
    if (!isMeeting(e, userEmail)) return false
    const s = eventStart(e)
    return s >= rangeStart && s <= rangeEnd
  })

  // Type breakdown is the only place self-blocks should still be counted.
  const byType: TypeBreakdown = emptyTypeBreakdown()
  for (const e of allKept) {
    const t = classifyMeeting(e, userEmail)
    byType[t].count += 1
    byType[t].minutes += durationMinutes(e)
  }

  // Everything below is "meetings with other people".
  const meetings = allKept.filter((e) => classifyMeeting(e, userEmail) !== 'self')

  // ---- summary
  let totalMinutes = 0
  for (const e of meetings) totalMinutes += durationMinutes(e)
  const totalMeetings = meetings.length
  const avgMinutes = totalMeetings > 0 ? Math.round(totalMinutes / totalMeetings) : 0

  // ---- by week (Mon-anchored, full coverage of range)
  const weeks = groupByWeek(meetings, rangeStart, rangeEnd, userEmail)

  // ---- by day of week
  const dayBuckets: DayBucket[] = SHORT_DAY.map((label, i) => ({
    weekday: i,
    label,
    count: 0,
    minutes: 0,
    byType: emptyTypeBreakdown()
  }))
  for (const e of meetings) {
    const s = eventStart(e)
    const idx = s.weekday % 7 // luxon: 1=Mon..7=Sun → 1..6,0
    const minutes = durationMinutes(e)
    const t = classifyMeeting(e, userEmail)
    const bucket = dayBuckets[idx]!
    bucket.count += 1
    bucket.minutes += minutes
    bucket.byType[t].count += 1
    bucket.byType[t].minutes += minutes
  }
  let busiestDay: DayBucket | null = null
  for (const b of dayBuckets) {
    if (b.count === 0) continue
    if (!busiestDay || b.minutes > busiestDay.minutes) busiestDay = b
  }

  // ---- by hour
  const hourBuckets: HourBucket[] = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }))
  for (const e of meetings) {
    const s = eventStart(e)
    hourBuckets[s.hour]!.count += 1
  }

  // ---- collaborators
  const collabMap = new Map<string, CollaboratorStat>()
  const externalCollabMap = new Map<string, CollaboratorStat>()
  const lowerSelf = normalizeEmail(userEmail)
  const userDomain = emailDomain(lowerSelf)
  for (const e of meetings) {
    const minutes = durationMinutes(e)
    const seen = new Set<string>()
    const consider = (a: EventAttendee | undefined): void => {
      if (!a?.email) return
      const lower = normalizeEmail(a.email)
      if (!lower || lower === lowerSelf || isIgnoredCalendarIdentity(lower)) return
      if (seen.has(lower)) return
      seen.add(lower)
      addCollaborator(collabMap, lower, a.name, minutes)
      if (isExternalCollaborator(lower, lowerSelf, userDomain)) {
        addCollaborator(externalCollabMap, lower, a.name, minutes)
      }
    }
    consider(e.organizer)
    for (const a of e.attendees ?? []) consider(a)
  }
  const topCollaborators = Array.from(externalCollabMap.values())
    .sort((a, b) => b.minutes - a.minutes || b.count - a.count)
    .slice(0, 8)
  const uniqueCollaborators = collabMap.size

  // ---- RSVP breakdown (over meetings only)
  const rsvp: RsvpBreakdown = {
    accepted: 0,
    tentative: 0,
    declined: 0,
    needsAction: 0,
    unknown: 0
  }
  for (const e of meetings) {
    const status = userRsvpStatus(e, userEmail)
    if (status === 'accepted') rsvp.accepted += 1
    else if (status === 'tentative') rsvp.tentative += 1
    else if (status === 'declined') rsvp.declined += 1
    else if (status === 'needs-action') rsvp.needsAction += 1
    else rsvp.unknown += 1
  }

  // ---- Per-weekday averages
  const weekdaysInRange = countWeekdaysInRange(rangeStart, rangeEnd)
  const safeWeekdays = Math.max(1, weekdaysInRange)
  const avgMinutesPerWeekday = totalMinutes / safeWeekdays
  const avgMeetingsPerWeekday = totalMeetings / safeWeekdays
  const avgPeoplePerWeekday = uniqueCollaborators / safeWeekdays

  let busiestDayAvgMinutes = 0
  if (busiestDay) {
    const occurrences = countWeekdayOccurrences(rangeStart, rangeEnd, busiestDay.weekday)
    busiestDayAvgMinutes = occurrences > 0 ? busiestDay.minutes / occurrences : 0
  }

  return {
    summary: {
      totalMeetings,
      totalMinutes,
      avgMinutes,
      avgMinutesPerWeekday,
      avgMeetingsPerWeekday,
      busiestDayLabel: busiestDay?.label ?? null,
      busiestDayMinutes: busiestDay?.minutes ?? 0,
      busiestDayAvgMinutes,
      uniqueCollaborators,
      avgPeoplePerWeekday
    },
    byWeek: weeks,
    byDayOfWeek: dayBuckets,
    byHour: hourBuckets,
    topCollaborators,
    rsvp,
    byType
  }
}

function addCollaborator(
  map: Map<string, CollaboratorStat>,
  email: string,
  name: string | undefined,
  minutes: number
): void {
  const existing = map.get(email)
  if (existing) {
    existing.count += 1
    existing.minutes += minutes
    if (!existing.name && name) existing.name = name
  } else {
    map.set(email, { email, name, count: 1, minutes })
  }
}

function isExternalCollaborator(email: string, lowerSelf: string, userDomain: string): boolean {
  if (!userDomain || email === lowerSelf || isIgnoredCalendarIdentity(email)) return false
  const dom = emailDomain(email)
  return dom.length > 0 && dom !== userDomain
}

function groupByWeek(
  events: CalendarEvent[],
  rangeStart: DateTime,
  rangeEnd: DateTime,
  userEmail: string | null
): WeekBucket[] {
  const startWeek = rangeStart.startOf('week') // luxon: Monday-anchored
  const endWeek = rangeEnd.startOf('week')
  const buckets: WeekBucket[] = []
  const interval = Interval.fromDateTimes(startWeek, endWeek.plus({ weeks: 1 }))
  if (!interval.isValid) return buckets
  let cur = startWeek
  while (cur <= endWeek) {
    buckets.push({
      weekStart: cur.toISODate() ?? '',
      shortLabel: cur.toFormat('LLL d'),
      count: 0,
      minutes: 0,
      byType: emptyTypeBreakdown(),
      uniqueExternals: 0
    })
    cur = cur.plus({ weeks: 1 })
  }
  // Per-week sets of off-domain emails so we can count unique externals later.
  const externalSets: Set<string>[] = buckets.map(() => new Set<string>())
  const lowerSelf = normalizeEmail(userEmail)
  const userDomain = emailDomain(lowerSelf)

  for (const e of events) {
    const s = eventStart(e).startOf('week')
    const idx = Math.round(s.diff(startWeek, 'weeks').weeks)
    if (idx < 0 || idx >= buckets.length) continue
    const minutes = durationMinutes(e)
    const t = classifyMeeting(e, userEmail)
    const bucket = buckets[idx]!
    bucket.count += 1
    bucket.minutes += minutes
    bucket.byType[t].count += 1
    bucket.byType[t].minutes += minutes
    if (userDomain) {
      const externals = externalSets[idx]!
      const considerExternal = (email: string | undefined | null): void => {
        const lower = normalizeEmail(email)
        if (!lower || lower === lowerSelf || isIgnoredCalendarIdentity(lower)) return
        const dom = emailDomain(lower)
        if (dom && dom !== userDomain) externals.add(lower)
      }
      considerExternal(e.organizer?.email)
      for (const a of e.attendees ?? []) considerExternal(a.email)
    }
  }
  for (let i = 0; i < buckets.length; i++) {
    buckets[i]!.uniqueExternals = externalSets[i]!.size
  }
  return buckets
}

/** Pretty "5h 30m" / "45m" / "0m" formatter. */
export function formatMinutes(min: number): string {
  if (min <= 0) return '0m'
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

/** Resolve a StatsPeriod into a [start, end] luxon window anchored at "now". */
export function rangeForPeriod(
  period: StatsPeriod,
  now: DateTime = DateTime.local()
): { start: DateTime; end: DateTime } {
  const def = PERIOD_OPTIONS.find((p) => p.value === period) ?? PERIOD_OPTIONS[1]!
  const end = now.endOf('day')
  const start = end.minus({ days: def.days - 1 }).startOf('day')
  return { start, end }
}
