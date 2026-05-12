import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock, freshUserDataDir, resetUserDataDir } from '../electronMock'
import {
  ALL_DAY,
  ALL_DAY_NO_DTEND,
  ALL_DAY_SAME_END,
  ATTENDEE_WITHOUT_NAME_OR_EMAIL,
  NO_SUMMARY,
  ORPHAN_OVERRIDE_ONLY,
  RECURRING_DAILY,
  RECURRING_WITH_OVERRIDE,
  SIMPLE_TIMED,
  WITH_ATTENDEES_ORGANIZER,
  WITH_BAD_X_GOOGLE_CONFERENCE,
  WITH_VTIMEZONE,
  WITH_X_GOOGLE_CONFERENCE
} from '../fixtures/ics'

vi.mock('electron', () => electronMock)

async function freshModules(): Promise<{
  ics: typeof import('../../src/main/ics')
  storage: typeof import('../../src/main/storage')
  db: typeof import('../../src/main/db')
}> {
  vi.resetModules()
  const ics = await import('../../src/main/ics')
  const storage = await import('../../src/main/storage')
  const db = await import('../../src/main/db')
  return { ics, storage, db }
}

function mockFetchOnce(body: string, init: { status?: number; headers?: Record<string, string> } = {}): void {
  const status = init.status ?? 200
  const headers = new Headers(init.headers ?? {})
  // Status 304 disallows a non-null body in the Response constructor.
  const responseBody = status === 304 ? null : body
  vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () =>
    new Response(responseBody, { status, headers, statusText: status === 304 ? 'Not Modified' : 'OK' })
  )
}

const ICS_URL = 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'
const OTHER_ICS_URL = 'https://calendar.google.com/calendar/ical/other/private-y/basic.ics'

function deferredResponse(): {
  promise: Promise<Response>
  resolve: (response: Response) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (response: Response) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<Response>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function deferredTextResponse(): {
  response: Response
  resolveText: (text: string) => void
} {
  let resolveText!: (text: string) => void
  const textPromise = new Promise<string>(res => {
    resolveText = res
  })
  const response = {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers(),
    text: vi.fn(async () => textPromise)
  } as unknown as Response
  return { response, resolveText }
}

describe('ics', () => {
  beforeEach(() => {
    freshUserDataDir()
  })

  afterEach(async () => {
    try {
      const { closeDatabase } = await import('../../src/main/db')
      closeDatabase()
    } catch { /* ignore */ }
    try {
      const { stopCalendarRefreshLoop } = await import('../../src/main/ics')
      stopCalendarRefreshLoop()
    } catch { /* ignore */ }
    resetUserDataDir()
    vi.restoreAllMocks()
  })

  it('getEventsForRange returns [] when no config saved', async () => {
    const { ics } = await freshModules()
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(events).toEqual([])
  })

  it('first-run fetch parses a simple timed event end-to-end', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL, calendarName: 'Work' })
    mockFetchOnce(SIMPLE_TIMED, { headers: { etag: 'W/"abc"', 'last-modified': 'date1' } })

    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })

    expect(events).toHaveLength(1)
    const e = events[0]!
    expect(e.summary).toBe('Simple event')
    expect(e.location).toBe('Office')
    expect(e.description).toBe('Hello')
    expect(e.url).toBe('https://example.com/permalink')
    expect(e.allDay).toBe(false)
    expect(e.calendarName).toBe('Work')
    expect(e.tzid).toBe('UTC')
  })

  it('parses an all-day event with explicit DTEND', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(ALL_DAY)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.allDay).toBe(true)
    expect(events[0]!.start).toBe('2026-04-21')
    expect(events[0]!.end).toBe('2026-04-22')
  })

  it('parses an all-day event without DTEND, computing end = start + 1 day', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(ALL_DAY_NO_DTEND)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.start).toBe('2026-04-21')
    expect(events[0]!.end).toBe('2026-04-22')
  })

  it('expands a daily-recurring event into multiple occurrences', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(RECURRING_DAILY)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    // 5 occurrences from RRULE COUNT=5
    expect(events.length).toBeGreaterThanOrEqual(5)
    const summaries = new Set(events.map(e => e.summary))
    expect(summaries.has('Daily standup')).toBe(true)
    // Distinct starts
    const starts = events.map(e => e.start)
    expect(new Set(starts).size).toBe(events.length)
  })

  it('honors RECURRENCE-ID overrides', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(RECURRING_WITH_OVERRIDE)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    const rescheduled = events.find(e => e.summary === 'Standup (rescheduled)')
    expect(rescheduled).toBeDefined()
  })

  it('emits an orphan override (no master) when its time is in range', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(ORPHAN_OVERRIDE_ONLY)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.summary).toBe('Orphan exception')
  })

  it('extracts attendees, organizer, and normalizes statuses', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(WITH_ATTENDEES_ORGANIZER)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    const e = events[0]!
    expect(e.organizer).toEqual({
      name: 'Org Person',
      email: 'org@example.com',
      organizer: true
    })
    expect(e.attendees).toBeDefined()
    const byEmail = Object.fromEntries((e.attendees ?? []).map(a => [a.email, a]))
    expect(byEmail['alice@example.com']).toMatchObject({ name: 'Alice', status: 'accepted' })
    expect(byEmail['bob@example.com']).toMatchObject({ status: 'declined' })
    expect(byEmail['carol@example.com']).toMatchObject({ status: 'tentative' })
    expect(byEmail['dan@example.com']).toMatchObject({ status: 'needs-action' })
    // DELEGATED is not a normalized status — should be undefined
    expect(byEmail['erin@example.com']?.status).toBeUndefined()
  })

  it('only sets conferenceUrl from a valid X-GOOGLE-CONFERENCE meet URL', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(WITH_X_GOOGLE_CONFERENCE)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events[0]!.conferenceUrl).toBe('https://meet.google.com/abc-defg-hij')
  })

  it('rejects non-meet X-GOOGLE-CONFERENCE values', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(WITH_BAD_X_GOOGLE_CONFERENCE)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events[0]!.conferenceUrl).toBeUndefined()
  })

  it('registers an embedded VTIMEZONE without throwing', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(WITH_VTIMEZONE)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.tzid).toBe('America/Los_Angeles')
  })

  it('subsequent fetches honor a 304 by bumping fetched_at and re-using cache', async () => {
    const { ics, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(SIMPLE_TIMED, { headers: { etag: 'W/"v1"' } })
    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })

    mockFetchOnce('', { status: 304 })
    const cid = db.calendarIdForUrl(ICS_URL)
    const before = db.getCalendarMeta(cid)!.fetchedAt!
    await ics.forceRefresh()
    const after = db.getCalendarMeta(cid)!.fetchedAt!
    expect(after).toBeGreaterThanOrEqual(before)
  })

  it('forceRefresh propagates a fetch failure when no cache exists', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'))
    await expect(ics.forceRefresh()).rejects.toThrow(/offline/)
  })

  it('forceRefresh is a no-op when no config is saved', async () => {
    const { ics } = await freshModules()
    await expect(ics.forceRefresh()).resolves.toBeUndefined()
  })

  it('reports refresh failure while keeping stale cached data', async () => {
    const { ics, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(SIMPLE_TIMED, { headers: { etag: 'W/"v1"' } })
    const first = await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(first).toHaveLength(1)

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'))
    await expect(ics.forceRefresh()).rejects.toThrow(/network down/)
    // Cached data still queryable from DB
    const cid = db.calendarIdForUrl(ICS_URL)
    const meta = db.getCalendarMeta(cid)!
    expect(meta.fetchedAt).toBeTruthy()
    expect(db.getEventsInRange(cid, {
      startIso: '2026-04-01T00:00:00.000Z',
      endIso: '2026-05-01T00:00:00.000Z',
      startDate: '2026-04-01',
      endDate: '2026-05-01'
    })).toHaveLength(1)
  })

  it('throws when a non-OK HTTP response with no cached data', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce('Not found', { status: 404 })
    await expect(
      ics.getEventsForRange({
        rangeStart: '2026-04-01T00:00:00.000Z',
        rangeEnd: '2026-05-01T00:00:00.000Z'
      })
    ).rejects.toThrow(/HTTP 404/)
  })

  it('keeps stale data on non-OK with cache present', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(SIMPLE_TIMED, { headers: { etag: 'W/"v1"' } })
    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    mockFetchOnce('boom', { status: 500 })
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
  })

  it('rejects oversized feeds before reading the body when no cache exists', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('', {
        status: 200,
        headers: { 'content-length': String(101 * 1024 * 1024) }
      })
    )

    await expect(ics.forceRefresh()).rejects.toThrow(/too large/)
  })

  it('accepts feeds below the 100 MiB cap', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(SIMPLE_TIMED, {
        status: 200,
        headers: { 'content-length': String(99 * 1024 * 1024) }
      })
    )

    await expect(ics.forceRefresh()).resolves.toBeUndefined()
  })

  it('reports oversized refresh while keeping stale cached data', async () => {
    const { ics, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(SIMPLE_TIMED)
    await ics.forceRefresh()

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('', {
        status: 200,
        headers: { 'content-length': String(101 * 1024 * 1024) }
      })
    )

    await expect(ics.forceRefresh()).rejects.toThrow(/too large/)
    const cid = db.calendarIdForUrl(ICS_URL)
    expect(db.getEventsInRange(cid, {
      startIso: '2026-04-01T00:00:00.000Z',
      endIso: '2026-05-01T00:00:00.000Z',
      startDate: '2026-04-01',
      endDate: '2026-05-01'
    })).toHaveLength(1)
  })

  it('emits onCalendarSyncError when background refresh fails with cached data', async () => {
    vi.useFakeTimers()
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const syncError = vi.fn()
    ics.onCalendarSyncError(syncError)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(SIMPLE_TIMED, { status: 200 }))
      .mockRejectedValueOnce(new Error('offline'))

    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    await vi.waitFor(() => expect(syncError).toHaveBeenCalledWith(expect.stringMatching(/offline/)))
  })

  it('times out hung fetches and clears the in-flight fetch slot', async () => {
    vi.useFakeTimers()
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>(() => {})
    )

    const first = ics.forceRefresh()
    const firstError = first.catch(err => err)
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1))
    await vi.advanceTimersByTimeAsync(30_000)
    expect((await firstError) as Error).toHaveProperty('message', expect.stringMatching(/timed out/))

    fetchSpy.mockResolvedValueOnce(new Response(SIMPLE_TIMED, { status: 200 }))
    await expect(ics.forceRefresh()).resolves.toBeUndefined()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('background refresh reads the current saved config on each tick', async () => {
    vi.useFakeTimers()
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(SIMPLE_TIMED, { status: 200 })
    )

    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await storage.saveConfig({ icsUrl: OTHER_ICS_URL })
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2))

    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      ICS_URL,
      OTHER_ICS_URL
    ])
  })

  it('emits onCalendarUpdated after a successful fetch', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const cb = vi.fn()
    const off = ics.onCalendarUpdated(cb)
    mockFetchOnce(SIMPLE_TIMED)
    await ics.forceRefresh()
    // Wait a microtask for the .then(emitUpdated) to fire
    await Promise.resolve()
    expect(cb).toHaveBeenCalled()
    off()
    cb.mockClear()
    mockFetchOnce(SIMPLE_TIMED)
    await ics.forceRefresh()
    await Promise.resolve()
    expect(cb).not.toHaveBeenCalled()
  })

  it('does not emit onCalendarUpdated when fetch fails', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const cb = vi.fn()
    ics.onCalendarUpdated(cb)
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'))
    await expect(ics.forceRefresh()).rejects.toThrow()
    await Promise.resolve()
    expect(cb).not.toHaveBeenCalled()
  })

  it('a misbehaving update listener does not break subsequent listeners', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const good = vi.fn()
    ics.onCalendarUpdated(() => { throw new Error('listener boom') })
    ics.onCalendarUpdated(good)
    mockFetchOnce(SIMPLE_TIMED)
    await ics.forceRefresh()
    await Promise.resolve()
    expect(good).toHaveBeenCalled()
  })

  it('uses stored etag/last-modified as conditional headers on a non-clearing fetch', async () => {
    // getEventsForRange (unlike forceRefresh) doesn't clear validators, so the
    // second fetch should send If-None-Match / If-Modified-Since.
    const { ics, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    let calls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      calls++
      const headers = new Headers((init?.headers as Record<string, string>) ?? {})
      if (calls === 1) {
        return new Response(SIMPLE_TIMED, {
          status: 200,
          headers: { etag: 'W/"v9"', 'last-modified': 'Mon, 27 Apr 2026 12:00:00 GMT' }
        })
      }
      // Second call should carry validators
      expect(headers.get('If-None-Match')).toBe('W/"v9"')
      expect(headers.get('If-Modified-Since')).toBe('Mon, 27 Apr 2026 12:00:00 GMT')
      return new Response(null, { status: 304 })
    })

    // First fetch
    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    // Manually clear `fetchedAt` so the next call re-fetches (otherwise it would
    // just hit the DB cache).
    const cid = db.calendarIdForUrl(ICS_URL)
    const meta = db.getCalendarMeta(cid)!
    db.updateFetchMeta(cid, {
      etag: meta.etag,
      lastModified: meta.lastModified,
      fetchedAt: null as unknown as number,
      rawIcs: meta.rawIcs,
      expandedStart: meta.expandedStart,
      expandedEnd: meta.expandedEnd
    })
    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(calls).toBe(2)
  })

  it('forceRefresh bypasses stored validators on the next request', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const headers = new Headers((init?.headers as Record<string, string>) ?? {})
      if (fetchSpy.mock.calls.length === 1) {
        return new Response(SIMPLE_TIMED, {
          status: 200,
          headers: { etag: 'W/"v1"', 'last-modified': 'Mon, 27 Apr 2026 12:00:00 GMT' }
        })
      }
      expect(headers.get('If-None-Match')).toBeNull()
      expect(headers.get('If-Modified-Since')).toBeNull()
      return new Response(SIMPLE_TIMED, { status: 200 })
    })

    await ics.getEventsForRange({
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    await ics.forceRefresh()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('falls back to empty summary string when SUMMARY is missing', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(NO_SUMMARY)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.summary).toBe('')
  })

  it('drops attendees with no name and no email', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(ATTENDEE_WITHOUT_NAME_OR_EMAIL)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.attendees).toBeUndefined()
  })

  it('handles a non-Error rejection from fetch', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce('string-error')
    await expect(ics.forceRefresh()).rejects.toThrow(/string-error/)
  })

  it('handles all-day event whose DTEND equals DTSTART by adding one day', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    mockFetchOnce(ALL_DAY_SAME_END)
    const events = await ics.getEventsForRange({
      rangeStart: '2026-04-15T00:00:00.000Z',
      rangeEnd: '2026-04-30T00:00:00.000Z'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.start).toBe('2026-04-21')
    expect(events[0]!.end).toBe('2026-04-22')
  })

  it('coalesces concurrent fetches for the same calendar id', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const response = deferredTextResponse()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response.response)

    const first = ics.forceRefresh()
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1))

    const second = ics.forceRefresh()
    await new Promise(resolve => setTimeout(resolve, 25))
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    response.resolveText(SIMPLE_TIMED)
    await Promise.all([first, second])
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('does not coalesce concurrent fetches for different calendar ids', async () => {
    const { ics, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const firstResponse = deferredResponse()
    const secondResponse = deferredResponse()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (String(url) === ICS_URL) return firstResponse.promise
      if (String(url) === OTHER_ICS_URL) return secondResponse.promise
      throw new Error(`unexpected fetch URL: ${String(url)}`)
    })

    const first = ics.forceRefresh()
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1))

    await storage.saveConfig({ icsUrl: OTHER_ICS_URL })
    const second = ics.forceRefresh()
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2))

    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([ICS_URL, OTHER_ICS_URL])

    firstResponse.resolve(new Response(null, { status: 304, statusText: 'Not Modified' }))
    secondResponse.resolve(new Response(SIMPLE_TIMED, { status: 200 }))
    await Promise.all([first, second])
  })
})
