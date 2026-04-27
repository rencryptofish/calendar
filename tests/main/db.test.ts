import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock, freshUserDataDir, resetUserDataDir } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModule(): Promise<typeof import('../../src/main/db')> {
  vi.resetModules()
  return await import('../../src/main/db')
}

describe('db', () => {
  beforeEach(() => {
    freshUserDataDir()
  })

  afterEach(async () => {
    // Close any open instance from the in-progress test before nuking the dir.
    try {
      const { closeDatabase } = await import('../../src/main/db')
      closeDatabase()
    } catch { /* ignore */ }
    resetUserDataDir()
  })

  it('openDatabase returns a singleton across calls', async () => {
    const { openDatabase } = await freshModule()
    const a = openDatabase()
    const b = openDatabase()
    expect(a).toBe(b)
  })

  it('migrates to schema version 2 on first open', async () => {
    const mod = await freshModule()
    const conn = mod.openDatabase()
    const ver = conn.pragma('user_version', { simple: true }) as number
    expect(ver).toBe(2)
  })

  it('runs the v1 → v2 migration when starting from v1', async () => {
    // Manually create a "v1" DB shape: only the original columns, user_version=1.
    // Then re-import db.ts to trigger the migration.
    const mod = await freshModule()
    const conn = mod.openDatabase()
    // Reset the database to look like v1
    conn.exec(`
      DROP TABLE IF EXISTS events;
      DROP TABLE IF EXISTS calendars;
      CREATE TABLE calendars (
        id              TEXT PRIMARY KEY,
        name            TEXT,
        color           TEXT,
        etag            TEXT,
        last_modified   TEXT,
        fetched_at      INTEGER,
        raw_ics         TEXT,
        expanded_start  TEXT,
        expanded_end    TEXT
      );
      CREATE TABLE events (
        calendar_id     TEXT NOT NULL,
        uid             TEXT NOT NULL,
        occurrence_key  TEXT NOT NULL,
        summary         TEXT NOT NULL,
        location        TEXT,
        description     TEXT,
        all_day         INTEGER NOT NULL,
        start_iso       TEXT,
        end_iso         TEXT,
        start_date      TEXT,
        end_date        TEXT,
        tzid            TEXT,
        color           TEXT,
        PRIMARY KEY (calendar_id, uid, occurrence_key),
        FOREIGN KEY (calendar_id) REFERENCES calendars(id) ON DELETE CASCADE
      );
    `)
    conn.pragma('user_version = 1')
    // Insert a v1-shape row that should be wiped on migration
    conn.prepare('INSERT INTO calendars (id, etag) VALUES (?, ?)').run('cal1', 'old-etag')
    conn.prepare(
      `INSERT INTO events (calendar_id, uid, occurrence_key, summary, all_day, start_iso, end_iso)
       VALUES ('cal1','u1','k1','Old',0,'2026-01-01T00:00:00.000Z','2026-01-01T01:00:00.000Z')`
    ).run()
    mod.closeDatabase()

    const mod2 = await freshModule()
    const conn2 = mod2.openDatabase()
    expect(conn2.pragma('user_version', { simple: true })).toBe(2)
    // v2 wipes events and clears etag/last_modified
    const eventCount = conn2.prepare('SELECT COUNT(*) AS c FROM events').get() as { c: number }
    expect(eventCount.c).toBe(0)
    const cal = conn2.prepare('SELECT etag FROM calendars WHERE id = ?').get('cal1') as { etag: string | null }
    expect(cal.etag).toBeNull()
    // new columns exist
    const cols = conn2.prepare(`PRAGMA table_info(events)`).all() as Array<{ name: string }>
    const names = cols.map(c => c.name)
    expect(names).toContain('attendees_json')
    expect(names).toContain('organizer_json')
    expect(names).toContain('conference_url')
    expect(names).toContain('url')
  })

  it('calendarIdForUrl is a deterministic 16-char hex', async () => {
    const { calendarIdForUrl } = await freshModule()
    const a = calendarIdForUrl('https://example.com/x')
    const b = calendarIdForUrl('https://example.com/x')
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{16}$/)
    expect(calendarIdForUrl('https://example.com/y')).not.toBe(a)
  })

  it('upsert/getCalendarMeta round-trip', async () => {
    const { upsertCalendar, getCalendarMeta } = await freshModule()
    upsertCalendar('cal1', 'My calendar', 'blue')
    const meta = getCalendarMeta('cal1')
    expect(meta).toMatchObject({
      id: 'cal1',
      name: 'My calendar',
      color: 'blue',
      etag: null,
      lastModified: null,
      fetchedAt: null,
      rawIcs: null
    })
  })

  it('getCalendarMeta returns null when not found', async () => {
    const { getCalendarMeta } = await freshModule()
    expect(getCalendarMeta('does-not-exist')).toBeNull()
  })

  it('upsert overwrites name and color on conflict', async () => {
    const { upsertCalendar, getCalendarMeta } = await freshModule()
    upsertCalendar('cal1', 'A', 'blue')
    upsertCalendar('cal1', 'B', 'green')
    const meta = getCalendarMeta('cal1')
    expect(meta?.name).toBe('B')
    expect(meta?.color).toBe('green')
  })

  it('updateFetchMeta updates validators and clearValidators clears them', async () => {
    const { upsertCalendar, updateFetchMeta, getCalendarMeta, clearValidators } = await freshModule()
    upsertCalendar('cal1', null, null)
    updateFetchMeta('cal1', {
      etag: 'W/"abc"',
      lastModified: 'Mon, 27 Apr 2026 12:00:00 GMT',
      fetchedAt: 1000,
      rawIcs: 'BEGIN:VCALENDAR',
      expandedStart: '2024-01-01T00:00:00.000Z',
      expandedEnd: '2027-01-01T00:00:00.000Z'
    })
    const meta = getCalendarMeta('cal1')!
    expect(meta.etag).toBe('W/"abc"')
    expect(meta.fetchedAt).toBe(1000)
    expect(meta.rawIcs).toBe('BEGIN:VCALENDAR')

    clearValidators('cal1')
    const after = getCalendarMeta('cal1')!
    expect(after.etag).toBeNull()
    expect(after.lastModified).toBeNull()
    // fetched_at remains
    expect(after.fetchedAt).toBe(1000)
  })

  it('replaceEvents inserts events and getEventsInRange filters by range', async () => {
    const { upsertCalendar, replaceEvents, getEventsInRange } = await freshModule()
    upsertCalendar('cal1', null, null)
    replaceEvents('cal1', [
      {
        uid: 'a',
        summary: 'Timed event',
        start: '2026-04-21T15:00:00.000Z',
        end: '2026-04-21T16:00:00.000Z',
        allDay: false,
        tzid: 'America/Los_Angeles',
        color: 'blue',
        location: 'Office',
        description: 'desc',
        attendees: [{ email: 'a@b.com', status: 'accepted' }],
        organizer: { email: 'org@b.com', organizer: true },
        conferenceUrl: 'https://meet.google.com/abc-defg-hij',
        url: 'https://example.com/permalink'
      },
      {
        uid: 'b',
        summary: 'All day event',
        start: '2026-04-22',
        end: '2026-04-23',
        allDay: true
      },
      {
        uid: 'c',
        summary: 'Out of range',
        start: '2027-01-01T00:00:00.000Z',
        end: '2027-01-01T01:00:00.000Z',
        allDay: false
      }
    ])

    const events = getEventsInRange('cal1', {
      startIso: '2026-04-20T00:00:00.000Z',
      endIso: '2026-04-23T00:00:00.000Z',
      startDate: '2026-04-20',
      endDate: '2026-04-23'
    })

    const summaries = events.map(e => e.summary).sort()
    expect(summaries).toEqual(['All day event', 'Timed event'])
    const timed = events.find(e => e.uid === 'a')!
    expect(timed.attendees).toEqual([{ email: 'a@b.com', status: 'accepted' }])
    expect(timed.organizer).toEqual({ email: 'org@b.com', organizer: true })
    expect(timed.conferenceUrl).toBe('https://meet.google.com/abc-defg-hij')
    expect(timed.url).toBe('https://example.com/permalink')
    const allDay = events.find(e => e.uid === 'b')!
    expect(allDay.allDay).toBe(true)
    expect(allDay.start).toBe('2026-04-22')
    expect(allDay.end).toBe('2026-04-23')
  })

  it('replaceEvents wipes prior events for that calendar', async () => {
    const { upsertCalendar, replaceEvents, getEventsInRange } = await freshModule()
    upsertCalendar('cal1', null, null)
    replaceEvents('cal1', [
      { uid: 'a', summary: 'A', start: '2026-04-21T15:00:00.000Z', end: '2026-04-21T16:00:00.000Z', allDay: false }
    ])
    replaceEvents('cal1', [
      { uid: 'b', summary: 'B', start: '2026-04-21T15:00:00.000Z', end: '2026-04-21T16:00:00.000Z', allDay: false }
    ])
    const events = getEventsInRange('cal1', {
      startIso: '2026-04-20T00:00:00.000Z',
      endIso: '2026-04-22T00:00:00.000Z',
      startDate: '2026-04-20',
      endDate: '2026-04-22'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.uid).toBe('b')
  })

  it('getEventsInRange returns empty when range misses all events', async () => {
    const { upsertCalendar, replaceEvents, getEventsInRange } = await freshModule()
    upsertCalendar('cal1', null, null)
    replaceEvents('cal1', [
      { uid: 'a', summary: 'A', start: '2026-04-21T15:00:00.000Z', end: '2026-04-21T16:00:00.000Z', allDay: false }
    ])
    const events = getEventsInRange('cal1', {
      startIso: '2026-04-22T00:00:00.000Z',
      endIso: '2026-04-23T00:00:00.000Z',
      startDate: '2026-04-22',
      endDate: '2026-04-23'
    })
    expect(events).toEqual([])
  })

  it('filters out corrupted rows where range columns are NULL', async () => {
    const mod = await freshModule()
    mod.upsertCalendar('cal1', null, null)
    // Bypass replaceEvents so we can write a malformed row directly
    const conn = mod.openDatabase()
    conn.prepare(
      `INSERT INTO events (calendar_id, uid, occurrence_key, summary, all_day) VALUES (?, ?, ?, ?, ?)`
    ).run('cal1', 'bad', 'occ', 'Bad', 0)
    const events = mod.getEventsInRange('cal1', {
      startIso: '2026-01-01T00:00:00.000Z',
      endIso: '2027-01-01T00:00:00.000Z',
      startDate: '2026-01-01',
      endDate: '2027-01-01'
    })
    expect(events).toEqual([])
  })

  it('handles malformed JSON in attendees_json/organizer_json by skipping the field', async () => {
    const mod = await freshModule()
    mod.upsertCalendar('cal1', null, null)
    const conn = mod.openDatabase()
    conn.prepare(
      `INSERT INTO events (calendar_id, uid, occurrence_key, summary, all_day, start_iso, end_iso, attendees_json, organizer_json)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      'cal1', 'a', 'k', 'A',
      '2026-04-21T15:00:00.000Z', '2026-04-21T16:00:00.000Z',
      '{ not json }', '{ not json }'
    )
    const events = mod.getEventsInRange('cal1', {
      startIso: '2026-04-20T00:00:00.000Z',
      endIso: '2026-04-22T00:00:00.000Z',
      startDate: '2026-04-20',
      endDate: '2026-04-22'
    })
    expect(events).toHaveLength(1)
    expect(events[0]!.attendees).toBeUndefined()
    expect(events[0]!.organizer).toBeUndefined()
  })

  it('pruneOtherCalendars deletes other calendars and cascades to their events', async () => {
    const mod = await freshModule()
    mod.upsertCalendar('cal1', null, null)
    mod.upsertCalendar('cal2', null, null)
    mod.replaceEvents('cal2', [
      { uid: 'x', summary: 'X', start: '2026-04-21T15:00:00.000Z', end: '2026-04-21T16:00:00.000Z', allDay: false }
    ])
    mod.pruneOtherCalendars('cal1')
    expect(mod.getCalendarMeta('cal2')).toBeNull()
    const remaining = mod.getEventsInRange('cal2', {
      startIso: '2026-04-20T00:00:00.000Z',
      endIso: '2026-04-22T00:00:00.000Z',
      startDate: '2026-04-20',
      endDate: '2026-04-22'
    })
    expect(remaining).toEqual([])
  })

  it('closeDatabase is a no-op when no instance is open', async () => {
    const mod = await freshModule()
    mod.closeDatabase()
    expect(() => mod.closeDatabase()).not.toThrow()
  })

  it('closeDatabase closes the connection so future opens recreate it', async () => {
    const mod = await freshModule()
    const a = mod.openDatabase()
    mod.closeDatabase()
    const b = mod.openDatabase()
    expect(b).not.toBe(a)
  })
})
