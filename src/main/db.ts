import Database from 'better-sqlite3'
import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { CalendarEvent, EventColor } from '../shared/types'

type DB = InstanceType<typeof Database>

const SCHEMA_VERSION = 2

let instance: DB | null = null

function dbPath(): string {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'calendar.db')
}

export function openDatabase(): DB {
  if (instance) return instance
  const conn = new Database(dbPath())
  conn.pragma('journal_mode = WAL')
  conn.pragma('foreign_keys = ON')
  migrate(conn)
  instance = conn
  return instance
}

export function closeDatabase(): void {
  if (!instance) return
  instance.close()
  instance = null
}

function migrate(conn: DB): void {
  const currentRaw = conn.pragma('user_version', { simple: true }) as unknown
  const current = typeof currentRaw === 'number' ? currentRaw : 0

  if (current < 1) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS calendars (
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

      CREATE TABLE IF NOT EXISTS events (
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

      CREATE INDEX IF NOT EXISTS idx_events_timed
        ON events (calendar_id, start_iso, end_iso)
        WHERE all_day = 0;

      CREATE INDEX IF NOT EXISTS idx_events_allday
        ON events (calendar_id, start_date, end_date)
        WHERE all_day = 1;
    `)
  }

  if (current < 2) {
    // Attendees + video-call URL + organizer + URL columns.
    // Drop cached expansions so events re-materialize with the new fields on next fetch.
    conn.exec(`
      ALTER TABLE events ADD COLUMN attendees_json TEXT;
      ALTER TABLE events ADD COLUMN organizer_json TEXT;
      ALTER TABLE events ADD COLUMN conference_url TEXT;
      ALTER TABLE events ADD COLUMN url TEXT;
      DELETE FROM events;
      UPDATE calendars SET etag = NULL, last_modified = NULL, expanded_start = NULL, expanded_end = NULL;
    `)
  }

  if (current < SCHEMA_VERSION) {
    conn.pragma(`user_version = ${SCHEMA_VERSION}`)
  }
}

// ---------------------------------------------------------------------------
// Calendar identity
// ---------------------------------------------------------------------------

export function calendarIdForUrl(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16)
}

// ---------------------------------------------------------------------------
// Calendar metadata
// ---------------------------------------------------------------------------

export interface CalendarMeta {
  id: string
  name: string | null
  color: string | null
  etag: string | null
  lastModified: string | null
  fetchedAt: number | null
  rawIcs: string | null
  expandedStart: string | null
  expandedEnd: string | null
}

interface CalendarRow {
  id: string
  name: string | null
  color: string | null
  etag: string | null
  last_modified: string | null
  fetched_at: number | null
  raw_ics: string | null
  expanded_start: string | null
  expanded_end: string | null
}

export function upsertCalendar(id: string, name: string | null, color: string | null): void {
  openDatabase()
    .prepare(
      `INSERT INTO calendars (id, name, color) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color`
    )
    .run(id, name, color)
}

export function getCalendarMeta(id: string): CalendarMeta | null {
  const row = openDatabase()
    .prepare(`SELECT * FROM calendars WHERE id = ?`)
    .get(id) as CalendarRow | undefined
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    etag: row.etag,
    lastModified: row.last_modified,
    fetchedAt: row.fetched_at,
    rawIcs: row.raw_ics,
    expandedStart: row.expanded_start,
    expandedEnd: row.expanded_end
  }
}

export interface FetchMetaUpdate {
  etag: string | null
  lastModified: string | null
  fetchedAt: number
  rawIcs: string | null
  expandedStart: string | null
  expandedEnd: string | null
}

export function updateFetchMeta(id: string, m: FetchMetaUpdate): void {
  openDatabase()
    .prepare(
      `UPDATE calendars SET
         etag = ?, last_modified = ?, fetched_at = ?,
         raw_ics = ?, expanded_start = ?, expanded_end = ?
       WHERE id = ?`
    )
    .run(
      m.etag,
      m.lastModified,
      m.fetchedAt,
      m.rawIcs,
      m.expandedStart,
      m.expandedEnd,
      id
    )
}

export function clearValidators(id: string): void {
  openDatabase()
    .prepare(`UPDATE calendars SET etag = NULL, last_modified = NULL WHERE id = ?`)
    .run(id)
}

// ---------------------------------------------------------------------------
// Events — bulk replace + range query
// ---------------------------------------------------------------------------

interface EventRow {
  uid: string
  summary: string
  location: string | null
  description: string | null
  all_day: number
  start_iso: string | null
  end_iso: string | null
  start_date: string | null
  end_date: string | null
  tzid: string | null
  color: string | null
  attendees_json: string | null
  organizer_json: string | null
  conference_url: string | null
  url: string | null
}

export function replaceEvents(calendarId: string, events: CalendarEvent[]): void {
  const conn = openDatabase()
  const del = conn.prepare(`DELETE FROM events WHERE calendar_id = ?`)
  const ins = conn.prepare(
    `INSERT OR REPLACE INTO events (
       calendar_id, uid, occurrence_key, summary, location, description,
       all_day, start_iso, end_iso, start_date, end_date, tzid, color,
       attendees_json, organizer_json, conference_url, url
     ) VALUES (
       @calendar_id, @uid, @occurrence_key, @summary, @location, @description,
       @all_day, @start_iso, @end_iso, @start_date, @end_date, @tzid, @color,
       @attendees_json, @organizer_json, @conference_url, @url
     )`
  )
  const tx = conn.transaction((list: CalendarEvent[]) => {
    del.run(calendarId)
    for (const e of list) {
      ins.run({
        calendar_id: calendarId,
        uid: e.uid,
        occurrence_key: e.start,
        summary: e.summary,
        location: e.location ?? null,
        description: e.description ?? null,
        all_day: e.allDay ? 1 : 0,
        start_iso: e.allDay ? null : e.start,
        end_iso: e.allDay ? null : e.end,
        start_date: e.allDay ? e.start : null,
        end_date: e.allDay ? e.end : null,
        tzid: e.tzid ?? null,
        color: e.color ?? null,
        attendees_json: e.attendees && e.attendees.length > 0 ? JSON.stringify(e.attendees) : null,
        organizer_json: e.organizer ? JSON.stringify(e.organizer) : null,
        conference_url: e.conferenceUrl ?? null,
        url: e.url ?? null
      })
    }
  })
  tx(events)
}

export interface RangeQuery {
  /** Inclusive ISO 8601 UTC instant. */
  startIso: string
  /** Exclusive ISO 8601 UTC instant. */
  endIso: string
  /** Inclusive civil date `YYYY-MM-DD`. */
  startDate: string
  /** Exclusive civil date `YYYY-MM-DD`. */
  endDate: string
}

export function getEventsInRange(calendarId: string, q: RangeQuery): CalendarEvent[] {
  const rows = openDatabase()
    .prepare(
      `SELECT uid, summary, location, description, all_day,
              start_iso, end_iso, start_date, end_date, tzid, color,
              attendees_json, organizer_json, conference_url, url
         FROM events
        WHERE calendar_id = ?
          AND (
            (all_day = 0 AND end_iso > ? AND start_iso < ?)
            OR
            (all_day = 1 AND end_date > ? AND start_date < ?)
          )
        ORDER BY COALESCE(start_iso, start_date)`
    )
    .all(calendarId, q.startIso, q.endIso, q.startDate, q.endDate) as EventRow[]

  return rows.map((r): CalendarEvent => {
    const allDay = r.all_day === 1
    const start = allDay ? r.start_date : r.start_iso
    const end = allDay ? r.end_date : r.end_iso
    if (!start || !end) {
      throw new Error(`Corrupted event row for uid=${r.uid} (all_day=${r.all_day})`)
    }
    const out: CalendarEvent = {
      uid: r.uid,
      summary: r.summary,
      allDay,
      start,
      end
    }
    if (r.location) out.location = r.location
    if (r.description) out.description = r.description
    if (r.tzid) out.tzid = r.tzid
    if (r.color) out.color = r.color as EventColor
    if (r.attendees_json) {
      try { out.attendees = JSON.parse(r.attendees_json) } catch { /* ignore */ }
    }
    if (r.organizer_json) {
      try { out.organizer = JSON.parse(r.organizer_json) } catch { /* ignore */ }
    }
    if (r.conference_url) out.conferenceUrl = r.conference_url
    if (r.url) out.url = r.url
    return out
  })
}

/** Delete all calendars + events not matching the given id. Keeps the DB lean when the user changes URLs. */
export function pruneOtherCalendars(keepId: string): void {
  openDatabase().prepare(`DELETE FROM calendars WHERE id != ?`).run(keepId)
}
