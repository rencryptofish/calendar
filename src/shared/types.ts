export type View = 'day' | 'week' | 'month'

export type EventColor =
  | 'default'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'red'
  | 'purple'
  | 'pink'
  | 'orange'

/**
 * A materialized calendar occurrence ready to render.
 *
 * - For timed events, `start`/`end` are ISO 8601 strings representing the UTC
 *   instant (e.g. `"2026-04-21T14:00:00.000Z"`). The source timezone is kept in
 *   `tzid` for display purposes only; rendering happens in the viewer's local zone.
 * - For all-day events, `allDay === true`, and `start`/`end` are civil dates in
 *   `"YYYY-MM-DD"` form. `end` is EXCLUSIVE (per iCal semantics): a single-day
 *   event has `start: "2026-04-21"`, `end: "2026-04-22"`.
 */
export type AttendeeStatus = 'accepted' | 'declined' | 'tentative' | 'needs-action'

export interface EventAttendee {
  name?: string
  email?: string
  status?: AttendeeStatus
  organizer?: boolean
  self?: boolean
}

export interface CalendarEvent {
  uid: string
  summary: string
  location?: string
  description?: string
  start: string
  end: string
  allDay: boolean
  tzid?: string
  color?: EventColor
  calendarName?: string
  attendees?: EventAttendee[]
  organizer?: EventAttendee
  /** A URL extracted from description/URL property that points to a video-call provider (meet/zoom/teams/etc.). */
  conferenceUrl?: string
  /** Generic URL property from the VEVENT (often a calendar permalink). */
  url?: string
}

export interface CalendarConfig {
  icsUrl: string
  calendarName?: string
  color?: EventColor
}

export interface FetchRange {
  /** ISO 8601 (e.g., 2026-04-01T00:00:00.000Z). Inclusive. */
  rangeStart: string
  /** ISO 8601. Exclusive. */
  rangeEnd: string
}

/**
 * Payload delivered from main → notification window. Only emitted for events
 * with a URL that strictly validates as Google Meet or Zoom (see
 * `meeting-links.ts`).
 */
export interface MeetingNotification {
  /** Stable key combining uid + occurrence start. */
  key: string
  summary: string
  /** ISO 8601 UTC instant. */
  start: string
  /** ISO 8601 UTC instant. */
  end: string
  provider: 'meet' | 'zoom'
  joinUrl: string
}

// ---------------------------------------------------------------------------
// User preferences
// ---------------------------------------------------------------------------

export type ThemeMode = 'light' | 'dark'
export type TimeFormat = '12h' | '24h'
export type WeekStartDay = 'sunday' | 'monday'

export interface Preferences {
  theme: ThemeMode
  timeFormat: TimeFormat
  weekStartDay: WeekStartDay
  defaultView: View
  /** Open the app on system login (macOS/Windows; no-op on Linux). */
  autoLaunch: boolean
  /**
   * The user's email address (e.g. for matching the user's PARTSTAT in
   * attendee lists so we can render their RSVP visually). Null means unset.
   */
  userEmail: string | null
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  timeFormat: '12h',
  weekStartDay: 'sunday',
  defaultView: 'week',
  autoLaunch: false,
  userEmail: null
}
