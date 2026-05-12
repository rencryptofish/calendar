import ICAL from 'ical.js'
import { DateTime } from 'luxon'
import { validateMeetingUrl } from './meeting-links'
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
const FETCH_TIMEOUT_MS = 30_000
// Google private iCal feeds include full calendar history; 10 MiB is too low
// for active calendars, but keeping a cap still protects the renderer from
// accidentally parsing unbounded data.
const MAX_ICS_BYTES = 100 * 1024 * 1024
/** Expand this many years of recurrences around "now" on each fetch. */
const EXPAND_YEARS_BACK = 2
const EXPAND_YEARS_FORWARD = 3
/** Safety cap to protect against pathological recurrence rules. */
const MAX_ITERATIONS = 50_000
const MAX_EXPANDED_EVENTS = 25_000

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
const inFlightFetches = new Map<string, Promise<void>>()

// ---------------------------------------------------------------------------
// Update broadcast — anyone (index.ts, notification scheduler) can subscribe
// to "a fetch just committed new data to the DB". Emitted after both 304s
// and actual changes; not emitted when the fetch throws. This lets the
// renderer treat `calendar:refresh` as fire-and-forget: it awaits this
// signal rather than the IPC call itself.
// ---------------------------------------------------------------------------

type UpdateListener = () => void
type SyncErrorListener = (message: string) => void
const updateListeners = new Set<UpdateListener>()
const syncErrorListeners = new Set<SyncErrorListener>()

export function onCalendarUpdated(cb: UpdateListener): () => void {
  updateListeners.add(cb)
  return () => {
    updateListeners.delete(cb)
  }
}

export function onCalendarSyncError(cb: SyncErrorListener): () => void {
  syncErrorListeners.add(cb)
  return () => {
    syncErrorListeners.delete(cb)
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

function emitSyncError(message: string): void {
  for (const cb of syncErrorListeners) {
    try {
      cb(message)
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

  ensureBackgroundRefresh()
  const calendarId = ensureCalendarRow(cfg)

  const meta = getCalendarMeta(calendarId)
  if (!meta?.fetchedAt) {
    // First fetch for this URL — block until we have events to show.
    await fetchAndStore(cfg.icsUrl, calendarId, cfg.color)
  }

  const events = getEventsInRange(calendarId, toRangeQuery(range))
  if (cfg.calendarName) {
    for (const ev of events) ev.calendarName = cfg.calendarName
  }
  return events
}

export async function forceRefresh(): Promise<void> {
  const cfg = await loadConfig()
  if (!cfg) return
  ensureBackgroundRefresh()
  const calendarId = ensureCalendarRow(cfg)
  clearValidators(calendarId)
  await fetchAndStore(cfg.icsUrl, calendarId, cfg.color)
}

export function stopCalendarRefreshLoop(): void {
  if (!refreshTimer) return
  clearInterval(refreshTimer)
  refreshTimer = null
}

// ---------------------------------------------------------------------------
// Fetch + expand + store
// ---------------------------------------------------------------------------

function fetchAndStore(url: string, calendarId: string, color: EventColor | undefined): Promise<void> {
  const inFlightFetch = inFlightFetches.get(calendarId)
  if (inFlightFetch) return inFlightFetch

  const task = doFetchAndStore(url, calendarId, color)
  // Broadcast only on success — callers of the returned promise still
  // receive any rejection through the normal channel.
  task.then(emitUpdated, () => {})
  const trackedFetch = task.finally(() => {
    if (inFlightFetches.get(calendarId) === trackedFetch) {
      inFlightFetches.delete(calendarId)
    }
  })
  inFlightFetches.set(calendarId, trackedFetch)
  return trackedFetch
}

async function doFetchAndStore(
  url: string,
  calendarId: string,
  color: EventColor | undefined
): Promise<void> {
  const meta = getCalendarMeta(calendarId)
  const headers: Record<string, string> = {
    Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.1',
    'User-Agent': 'ical-calendar-viewer/0.1.0 (+https://github.com/rencryptofish/calendar)'
  }
  if (meta?.etag) headers['If-None-Match'] = meta.etag
  if (meta?.lastModified) headers['If-Modified-Since'] = meta.lastModified

  let res: Response
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    res = await raceWithAbort(
      fetch(url, { headers, redirect: 'follow', signal: controller.signal }),
      controller.signal,
      'ICS fetch'
    )
  } catch (err) {
    clearTimeout(timeout)
    if (controller.signal.aborted) {
      if (meta?.fetchedAt) {
        throw new Error(`ICS fetch timed out after ${FETCH_TIMEOUT_MS}ms; showing cached events.`)
      }
      throw new Error(`ICS fetch timed out after ${FETCH_TIMEOUT_MS}ms`)
    }
    const msg = err instanceof Error ? err.message : String(err)
    // Network down — DB holds last successful fetch; leave it in place, but
    // still report that the latest sync did not land.
    if (meta?.fetchedAt) {
      throw new Error(`ICS fetch failed; showing cached events: ${msg}`)
    }
    throw new Error(`ICS fetch failed and no cached data available: ${msg}`)
  }

  if (res.status === 304) {
    clearTimeout(timeout)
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
    clearTimeout(timeout)
    if (meta?.fetchedAt) {
      throw new Error(`ICS fetch failed: HTTP ${res.status} ${res.statusText}; showing cached events.`)
    }
    throw new Error(`ICS fetch failed: HTTP ${res.status} ${res.statusText}`)
  }

  const now = DateTime.utc()
  const expandStart = now.minus({ years: EXPAND_YEARS_BACK }).startOf('year')
  const expandEnd = now.plus({ years: EXPAND_YEARS_FORWARD }).endOf('year')

  let text: string
  let events: CalendarEvent[]
  try {
    text = await readLimitedText(res, controller.signal)
    events = expand(text, expandStart.toISO()!, expandEnd.toISO()!, color)
  } catch (err) {
    if (meta?.fetchedAt) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`ICS feed refresh failed; showing cached events: ${msg}`)
    }
    throw err
  } finally {
    clearTimeout(timeout)
  }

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

function ensureBackgroundRefresh(): void {
  if (refreshTimer) return
  refreshTimer = setInterval(() => {
    refreshConfiguredCalendar().catch((err) => {
      emitSyncError(errorMessage(err))
    })
  }, REFRESH_MS)
  const t = refreshTimer as unknown as { unref?: () => void }
  if (typeof t.unref === 'function') t.unref()
}

async function refreshConfiguredCalendar(): Promise<void> {
  const cfg = await loadConfig()
  if (!cfg) return
  const calendarId = ensureCalendarRow(cfg)
  await fetchAndStore(cfg.icsUrl, calendarId, cfg.color)
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function readLimitedText(res: Response, signal: AbortSignal): Promise<string> {
  const contentLength = res.headers.get('content-length')
  if (contentLength) {
    const bytes = Number(contentLength)
    if (Number.isFinite(bytes) && bytes > MAX_ICS_BYTES) {
      throw new Error(`ICS feed is too large (${formatBytes(bytes)}, max ${formatBytes(MAX_ICS_BYTES)})`)
    }
  }

  if (!res.body) {
    const text = await raceWithAbort(res.text(), signal, 'ICS body read')
    const bytes = Buffer.byteLength(text, 'utf8')
    if (bytes > MAX_ICS_BYTES) {
      throw new Error(`ICS feed is too large (${formatBytes(bytes)}, max ${formatBytes(MAX_ICS_BYTES)})`)
    }
    return text
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''

  try {
    while (true) {
      const { done, value } = await raceWithAbort(reader.read(), signal, 'ICS body read')
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_ICS_BYTES) {
        await reader.cancel().catch(() => {})
        throw new Error(`ICS feed is too large (${formatBytes(bytes)}, max ${formatBytes(MAX_ICS_BYTES)})`)
      }
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    if (signal.aborted) {
      await reader.cancel().catch(() => {})
    }
    try {
      reader.releaseLock()
    } catch {
      /* stream may still be settling after an abort */
    }
  }
}

function formatBytes(bytes: number): string {
  const mib = bytes / (1024 * 1024)
  if (mib >= 1) return `${mib.toFixed(mib >= 10 ? 0 : 1)} MiB`
  const kib = bytes / 1024
  if (kib >= 1) return `${kib.toFixed(kib >= 10 ? 0 : 1)} KiB`
  return `${bytes} bytes`
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal, label: string): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new Error(`${label} timed out after ${FETCH_TIMEOUT_MS}ms`))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error(`${label} timed out after ${FETCH_TIMEOUT_MS}ms`))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort)
    })
  })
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
    if (out.length >= MAX_EXPANDED_EVENTS) {
      throw new Error(`ICS expansion exceeded ${MAX_EXPANDED_EVENTS} events`)
    }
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

  // Only trust Google's dedicated X-GOOGLE-CONFERENCE property — never scrape
  // description/location, since those are attacker-controllable free text.
  const xGoogle = readStringProp(ev.component, 'x-google-conference')
  const direct = xGoogle ? validateMeetingUrl(xGoogle.trim()) : null
  if (direct?.provider === 'meet') base.conferenceUrl = direct.url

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
