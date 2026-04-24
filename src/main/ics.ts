import ICAL from 'ical.js'
import { DateTime } from 'luxon'
import { loadConfig } from './storage'
import {
  calendarIdForUrl,
  clearValidators,
  getCalendarMeta,
  getEventsInRange,
  openDatabase,
  pruneOtherCalendars,
  replaceEvents,
  updateFetchMeta,
  upsertCalendar
} from './db'
import type {
  AttendeeStatus,
  CalendarConfig,
  CalendarEvent,
  EventAttendee,
  EventColor,
  FetchRange
} from '../shared/types'

/**
 * Ensure the `calendars` row exists before any event writes. Called from every
 * entry point that may end up inserting events — `replaceEvents` enforces a FK
 * back to this row and will fail if it's missing (which happens on first-run
 * Connect when setConfig → refresh fires before any getEventsForRange).
 */
function ensureCalendarRow(cfg: CalendarConfig): string {
  openDatabase()
  const calendarId = calendarIdForUrl(cfg.icsUrl)
  upsertCalendar(calendarId, cfg.calendarName ?? null, cfg.color ?? null)
  pruneOtherCalendars(calendarId)
  return calendarId
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const REFRESH_MS = 30 * 60 * 1000
/** Expand this many years of recurrences around "now" on each fetch. */
const EXPAND_YEARS_BACK = 2
const EXPAND_YEARS_FORWARD = 3
/** Safety cap to protect against pathological recurrence rules. */
const MAX_ITERATIONS = 50_000

/** Colors assigned deterministically per-uid. */
const COLORS: EventColor[] = [
  'blue',
  'green',
  'yellow',
  'red',
  'purple',
  'pink',
  'orange'
]

/** VTIMEZONEs we've already registered globally with ICAL.TimezoneService so we don't re-register them every call. */
const registeredTzids = new Set<string>()

let refreshTimer: ReturnType<typeof setInterval> | null = null
let inFlightFetch: Promise<void> | null = null

// ---------------------------------------------------------------------------
// Update broadcast — anyone (index.ts, notification scheduler) can subscribe
// to "a fetch just committed new data to the DB". Emitted after both 304s
// and actual changes; not emitted when the fetch throws. This lets the
// renderer treat `calendar:refresh` as fire-and-forget: it awaits this
// signal rather than the IPC call itself.
// ---------------------------------------------------------------------------

type UpdateListener = () => void
const updateListeners = new Set<UpdateListener>()

export function onCalendarUpdated(cb: UpdateListener): () => void {
  updateListeners.add(cb)
  return () => {
    updateListeners.delete(cb)
  }
}

function emitUpdated(): void {
  for (const cb of updateListeners) {
    try {
      cb()
    } catch {
      /* never let a misbehaving listener kill the loop */
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getEventsForRange(range: FetchRange): Promise<CalendarEvent[]> {
  const cfg = await loadConfig()
  if (!cfg) return []

  const calendarId = ensureCalendarRow(cfg)

  const meta = getCalendarMeta(calendarId)
  if (!meta?.fetchedAt) {
    // First fetch for this URL — block until we have events to show.
    await fetchAndStore(cfg.icsUrl, calendarId, cfg.color)
  }

  ensureBackgroundRefresh(cfg.icsUrl, calendarId, cfg.color)

  const events = getEventsInRange(calendarId, toRangeQuery(range))
  if (cfg.calendarName) {
    for (const ev of events) ev.calendarName = cfg.calendarName
  }
  return events
}

export async function forceRefresh(): Promise<void> {
  const cfg = await loadConfig()
  if (!cfg) return
  const calendarId = ensureCalendarRow(cfg)
  clearValidators(calendarId)
  await fetchAndStore(cfg.icsUrl, calendarId, cfg.color)
}

// ---------------------------------------------------------------------------
// Fetch + expand + store
// ---------------------------------------------------------------------------

function fetchAndStore(url: string, calendarId: string, color: EventColor | undefined): Promise<void> {
  if (inFlightFetch) return inFlightFetch
  const task = doFetchAndStore(url, calendarId, color)
  // Broadcast only on success — callers of the returned promise still
  // receive any rejection through the normal channel.
  task.then(emitUpdated, () => {})
  inFlightFetch = task.finally(() => {
    inFlightFetch = null
  })
  return inFlightFetch
}

async function doFetchAndStore(
  url: string,
  calendarId: string,
  color: EventColor | undefined
): Promise<void> {
  const meta = getCalendarMeta(calendarId)
  const headers: Record<string, string> = {
    Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.1'
  }
  if (meta?.etag) headers['If-None-Match'] = meta.etag
  if (meta?.lastModified) headers['If-Modified-Since'] = meta.lastModified

  let res: Response
  try {
    res = await fetch(url, { headers, redirect: 'follow' })
  } catch (err) {
    // Network down — DB holds last successful fetch; leave it in place.
    if (meta?.fetchedAt) return
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`ICS fetch failed and no cached data available: ${msg}`)
  }

  if (res.status === 304) {
    // Feed unchanged — bump fetched_at so we don't hammer it every query.
    updateFetchMeta(calendarId, {
      etag: meta?.etag ?? null,
      lastModified: meta?.lastModified ?? null,
      fetchedAt: Date.now(),
      rawIcs: meta?.rawIcs ?? null,
      expandedStart: meta?.expandedStart ?? null,
      expandedEnd: meta?.expandedEnd ?? null
    })
    return
  }

  if (!res.ok) {
    if (meta?.fetchedAt) return // keep stale data
    throw new Error(`ICS fetch failed: HTTP ${res.status} ${res.statusText}`)
  }

  const text = await res.text()
  const now = DateTime.utc()
  const expandStart = now.minus({ years: EXPAND_YEARS_BACK }).startOf('year')
  const expandEnd = now.plus({ years: EXPAND_YEARS_FORWARD }).endOf('year')

  const events = expand(text, expandStart.toISO()!, expandEnd.toISO()!, color)

  replaceEvents(calendarId, events)
  updateFetchMeta(calendarId, {
    etag: res.headers.get('etag'),
    lastModified: res.headers.get('last-modified'),
    fetchedAt: Date.now(),
    rawIcs: text,
    expandedStart: expandStart.toISO(),
    expandedEnd: expandEnd.toISO()
  })
}

function ensureBackgroundRefresh(
  url: string,
  calendarId: string,
  color: EventColor | undefined
): void {
  if (refreshTimer) return
  refreshTimer = setInterval(() => {
    fetchAndStore(url, calendarId, color).catch(() => {
      /* swallow — next query will surface errors if persistent */
    })
  }, REFRESH_MS)
  const t = refreshTimer as unknown as { unref?: () => void }
  if (typeof t.unref === 'function') t.unref()
}

function toRangeQuery(range: FetchRange): {
  startIso: string
  endIso: string
  startDate: string
  endDate: string
} {
  return {
    startIso: range.rangeStart,
    endIso: range.rangeEnd,
    startDate: shiftCivilDate(range.rangeStart, -1),
    endDate: shiftCivilDate(range.rangeEnd, 1)
  }
}

function shiftCivilDate(iso: string, days: number): string {
  const d = new Date(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// ical.js type surface — v2's shipped typings are thin for the few fields we
// actually touch. We describe them precisely here.
// ---------------------------------------------------------------------------

interface IcalTimeLike {
  isDate: boolean
  year: number
  month: number
  day: number
  hour?: number
  minute?: number
  second?: number
  zone?: { tzid?: string } | null
  toJSDate: () => Date
  compare: (other: IcalTimeLike) => number
}

interface IcalProperty {
  getFirstValue: () => unknown
  getParameter: (name: string) => unknown
}

interface IcalComponent {
  getAllProperties: (name: string) => IcalProperty[]
  getFirstProperty: (name: string) => IcalProperty | null
  getFirstPropertyValue: (name: string) => unknown
}

interface IcalEventLike {
  uid: string
  summary: string
  description?: string
  location?: string
  startDate: IcalTimeLike
  endDate: IcalTimeLike
  isRecurring: () => boolean
  iterator: () => { next: () => IcalTimeLike | null }
  getOccurrenceDetails: (
    time: IcalTimeLike
  ) => { startDate: IcalTimeLike; endDate: IcalTimeLike; item: IcalEventLike }
  component: IcalComponent
  relateException?: (ex: IcalEventLike) => void
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

function expand(
  icsText: string,
  rangeStartIso: string,
  rangeEndIso: string,
  defaultColor: EventColor | undefined
): CalendarEvent[] {
  const jcal = ICAL.parse(icsText)
  const comp = new ICAL.Component(jcal as unknown as never)

  registerEmbeddedTimezones(comp)

  const rangeStart = ICAL.Time.fromJSDate(new Date(rangeStartIso), true) as unknown as IcalTimeLike
  const rangeEnd = ICAL.Time.fromJSDate(new Date(rangeEndIso), true) as unknown as IcalTimeLike

  const vevents = (comp as unknown as {
    getAllSubcomponents: (n: string) => unknown[]
  }).getAllSubcomponents('vevent') as unknown[]

  const masters: IcalEventLike[] = []
  const overrides: IcalEventLike[] = []
  for (const ve of vevents) {
    const ev = new (ICAL as unknown as {
      Event: new (c: unknown) => IcalEventLike
    }).Event(ve)
    const hasRecurrenceId = !!(ve as {
      getFirstPropertyValue?: (n: string) => unknown
    }).getFirstPropertyValue?.('recurrence-id')
    if (hasRecurrenceId) overrides.push(ev)
    else masters.push(ev)
  }

  const overridesByUid = new Map<string, IcalEventLike[]>()
  for (const ov of overrides) {
    const list = overridesByUid.get(ov.uid) ?? []
    list.push(ov)
    overridesByUid.set(ov.uid, list)
  }
  for (const master of masters) {
    const exs = overridesByUid.get(master.uid)
    if (!exs) continue
    for (const ex of exs) {
      try {
        master.relateException?.(ex)
      } catch {
        /* ical.js rejects mismatched exceptions — ignore */
      }
    }
  }

  const out: CalendarEvent[] = []
  const emittedKeys = new Set<string>()

  const emit = (ev: IcalEventLike, startDate: IcalTimeLike, endDate: IcalTimeLike): void => {
    const key = `${ev.uid}|${stableStartKey(startDate)}`
    if (emittedKeys.has(key)) return
    emittedKeys.add(key)
    out.push(materialize(ev, startDate, endDate, defaultColor))
  }

  for (const master of masters) {
    if (!master.isRecurring()) {
      if (
        master.endDate.compare(rangeStart) >= 0 &&
        master.startDate.compare(rangeEnd) <= 0
      ) {
        emit(master, master.startDate, master.endDate)
      }
      continue
    }

    const iter = master.iterator()
    let count = 0
    let next: IcalTimeLike | null
    while ((next = iter.next())) {
      if (++count > MAX_ITERATIONS) break
      if (next.compare(rangeEnd) > 0) break
      let details: {
        startDate: IcalTimeLike
        endDate: IcalTimeLike
        item: IcalEventLike
      }
      try {
        details = master.getOccurrenceDetails(next)
      } catch {
        continue
      }
      if (details.endDate.compare(rangeStart) < 0) continue
      emit(details.item, details.startDate, details.endDate)
    }
  }

  for (const [uid, exs] of overridesByUid) {
    if (masters.some((m) => m.uid === uid)) continue
    for (const ex of exs) {
      if (
        ex.endDate.compare(rangeStart) >= 0 &&
        ex.startDate.compare(rangeEnd) <= 0
      ) {
        emit(ex, ex.startDate, ex.endDate)
      }
    }
  }

  return out
}

function stableStartKey(t: IcalTimeLike): string {
  if (t.isDate) return `${t.year}-${pad2(t.month)}-${pad2(t.day)}`
  return String(t.toJSDate().getTime())
}

function registerEmbeddedTimezones(comp: unknown): void {
  const vtimezones = (comp as {
    getAllSubcomponents: (n: string) => unknown[]
  }).getAllSubcomponents('vtimezone')
  const tzService = (ICAL as unknown as {
    TimezoneService: {
      has: (id: string) => boolean
      register: (id: string, tz: unknown) => void
    }
    Timezone: new (opts: { component: unknown; tzid: string }) => unknown
  }).TimezoneService
  for (const vtz of vtimezones) {
    const tzid = (vtz as {
      getFirstPropertyValue: (n: string) => unknown
    }).getFirstPropertyValue('tzid') as string | null
    if (!tzid) continue
    if (registeredTzids.has(tzid) || tzService.has(tzid)) continue
    try {
      const tz = new (ICAL as unknown as {
        Timezone: new (opts: { component: unknown; tzid: string }) => unknown
      }).Timezone({ component: vtz, tzid })
      tzService.register(tzid, tz)
      registeredTzids.add(tzid)
    } catch {
      /* skip malformed VTIMEZONE */
    }
  }
}

// ---------------------------------------------------------------------------
// Materialize ICAL occurrence -> CalendarEvent
// ---------------------------------------------------------------------------

function materialize(
  ev: IcalEventLike,
  start: IcalTimeLike,
  end: IcalTimeLike,
  defaultColor: EventColor | undefined
): CalendarEvent {
  const allDay = start.isDate === true
  const uid = ev.uid
  const summary = ev.summary ?? ''
  const base: CalendarEvent = {
    uid,
    summary,
    start: formatStart(start, allDay),
    end: formatEnd(start, end, allDay),
    allDay,
    color: defaultColor ?? pickColor(uid)
  }
  if (!allDay) base.tzid = start.zone?.tzid || 'UTC'
  if (ev.location) base.location = ev.location
  if (ev.description) base.description = ev.description

  const attendees = extractAttendees(ev.component)
  if (attendees.length > 0) base.attendees = attendees

  const organizer = extractOrganizer(ev.component)
  if (organizer) base.organizer = organizer

  const url = readStringProp(ev.component, 'url')
  if (url) base.url = url

  const confUrl = findConferenceUrl(ev.description, ev.location, url)
  if (confUrl) base.conferenceUrl = confUrl

  return base
}

// ---------------------------------------------------------------------------
// Attendee / organizer extraction
// ---------------------------------------------------------------------------

function extractAttendees(comp: IcalComponent): EventAttendee[] {
  try {
    const props = comp.getAllProperties('attendee')
    const out: EventAttendee[] = []
    for (const p of props) {
      const a = attendeeFromProperty(p)
      if (a) out.push(a)
    }
    return out
  } catch {
    return []
  }
}

function extractOrganizer(comp: IcalComponent): EventAttendee | undefined {
  try {
    const p = comp.getFirstProperty('organizer')
    if (!p) return undefined
    const a = attendeeFromProperty(p)
    if (!a) return undefined
    return { ...a, organizer: true }
  } catch {
    return undefined
  }
}

function attendeeFromProperty(p: IcalProperty): EventAttendee | null {
  const raw = p.getFirstValue()
  const uri = typeof raw === 'string' ? raw : ''
  const email = uri.toLowerCase().startsWith('mailto:') ? uri.slice(7) : uri || undefined
  const cnParam = p.getParameter('cn')
  const name = typeof cnParam === 'string' ? cnParam : undefined
  const partstat = p.getParameter('partstat')
  const status = normalizeStatus(typeof partstat === 'string' ? partstat : undefined)
  if (!name && !email) return null
  const a: EventAttendee = {}
  if (name) a.name = name
  if (email) a.email = email
  if (status) a.status = status
  return a
}

function normalizeStatus(raw: string | undefined): AttendeeStatus | undefined {
  if (!raw) return undefined
  switch (raw.toUpperCase()) {
    case 'ACCEPTED': return 'accepted'
    case 'DECLINED': return 'declined'
    case 'TENTATIVE': return 'tentative'
    case 'NEEDS-ACTION': return 'needs-action'
    default: return undefined
  }
}

function readStringProp(comp: IcalComponent, name: string): string | undefined {
  try {
    const v = comp.getFirstPropertyValue(name)
    return typeof v === 'string' && v.length > 0 ? v : undefined
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Video-call URL detection
// ---------------------------------------------------------------------------

const CONFERENCE_HOST = /(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|meet\.jit\.si|whereby\.com|around\.co|chime\.aws)/i
const URL_RE = /https?:\/\/[^\s<>"')]+/g

function findConferenceUrl(
  description: string | undefined,
  location: string | undefined,
  url: string | undefined
): string | undefined {
  if (url && CONFERENCE_HOST.test(url)) return stripTrailing(url)
  if (location && CONFERENCE_HOST.test(location)) {
    const m = location.match(URL_RE)
    if (m) for (const u of m) if (CONFERENCE_HOST.test(u)) return stripTrailing(u)
  }
  if (description) {
    const m = description.match(URL_RE)
    if (m) for (const u of m) if (CONFERENCE_HOST.test(u)) return stripTrailing(u)
  }
  return undefined
}

function stripTrailing(url: string): string {
  // ICS description URLs sometimes get punctuation appended; strip common trailing chars.
  return url.replace(/[.,;:!?)\]}>]+$/, '')
}

function formatStart(t: IcalTimeLike, allDay: boolean): string {
  if (allDay) return civilDate(t)
  return t.toJSDate().toISOString()
}

function formatEnd(start: IcalTimeLike, end: IcalTimeLike, allDay: boolean): string {
  if (allDay) {
    const endStr = civilDate(end)
    const startStr = civilDate(start)
    if (endStr > startStr) return endStr
    return addOneDay(startStr)
  }
  return end.toJSDate().toISOString()
}

function civilDate(t: IcalTimeLike): string {
  return `${t.year}-${pad2(t.month)}-${pad2(t.day)}`
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function addOneDay(ymd: string): string {
  const [yStr, mStr, dStr] = ymd.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  const d = Number(dStr)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + 1)
  const yy = dt.getUTCFullYear()
  const mm = pad2(dt.getUTCMonth() + 1)
  const dd = pad2(dt.getUTCDate())
  return `${yy}-${mm}-${dd}`
}

function pickColor(uid: string): EventColor {
  let hash = 0
  for (let i = 0; i < uid.length; i++) {
    hash = (hash + uid.charCodeAt(i)) | 0
  }
  const idx = Math.abs(hash) % COLORS.length
  return COLORS[idx]!
}
