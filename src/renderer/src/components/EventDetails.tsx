import { Fragment, useEffect, useMemo, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { AttendeeStatus, CalendarEvent, EventAttendee } from '../../../shared/types'
import { eventStart, eventEnd, isSameDay, formatTimeOfDay } from '../utils/dates'
import { dotColor } from '../utils/colors'
import { userRsvpStatus, rsvpBadgeLabel } from '../utils/rsvp'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import styles from './EventDetails.module.css'

export interface EventDetailsProps {
  event: CalendarEvent | null
  onClose: () => void
  onSelectEvent?: (evt: CalendarEvent) => void
  events: CalendarEvent[]
  anchor: DateTime
  calendarName?: string
}

export function EventDetails(props: EventDetailsProps): JSX.Element {
  const { event, onClose, onSelectEvent, events, anchor, calendarName } = props

  return (
    <aside className={styles.panel} onClick={(e) => e.stopPropagation()}>
      {event ? (
        <DetailsView event={event} onClose={onClose} calendarName={calendarName} />
      ) : (
        <AgendaView events={events} anchor={anchor} onSelectEvent={onSelectEvent} />
      )}
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Details view (event selected)
// ---------------------------------------------------------------------------

function DetailsView({
  event,
  onClose,
  calendarName
}: {
  event: CalendarEvent
  onClose: () => void
  calendarName?: string
}): JSX.Element {
  const accent = event.color ?? 'default'
  const rsvp = userRsvpStatus(event, getPrefsSnapshot().userEmail)
  return (
    <>
      <div className={styles.accent} style={{ background: `var(--event-${accent}-border)` }} />
      <div className={styles.header}>
        <button
          type="button"
          className={styles.headerBtn}
          onClick={onClose}
          aria-label="Back to shortcuts"
          title="Clear selection"
        >
          <BackIcon />
        </button>
      </div>
      <div className={styles.body}>
        <YourRsvpBadge status={rsvp} />
        <h2 className={styles.title}>{event.summary || '(No title)'}</h2>

        <TimeBlock event={event} />

        {event.conferenceUrl && <JoinCallButton url={event.conferenceUrl} />}

        {event.location && !isUrlOnly(event.location) && (
          <div className={styles.row}>
            <PinIcon />
            <LocationValue location={event.location} />
          </div>
        )}

        {event.attendees && event.attendees.length > 0 && (
          <AttendeeList attendees={event.attendees} organizer={event.organizer} />
        )}

        {event.description && (
          <div className={styles.descriptionWrap}>
            <div className={styles.sectionLabel}>Description</div>
            <div className={styles.description}>{event.description}</div>
          </div>
        )}

        {calendarName && (
          <div className={styles.calendarRow}>
            <span
              className={styles.calDot}
              style={{ background: dotColor(event.color) }}
              aria-hidden="true"
            />
            <span>{calendarName}</span>
          </div>
        )}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Join-video-call button
// ---------------------------------------------------------------------------

function JoinCallButton({ url }: { url: string }): JSX.Element {
  const provider = providerLabel(url)
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className={styles.joinButton}
    >
      <VideoIcon />
      <span className={styles.joinLabel}>Join {provider}</span>
      <span className={styles.joinHost}>{hostnameOnly(url)}</span>
    </a>
  )
}

function providerLabel(url: string): string {
  const u = url.toLowerCase()
  if (u.includes('meet.google.com')) return 'Google Meet'
  if (u.includes('zoom.us')) return 'Zoom'
  if (u.includes('teams.microsoft.com') || u.includes('teams.live.com')) return 'Teams'
  if (u.includes('webex.com')) return 'Webex'
  if (u.includes('meet.jit.si')) return 'Jitsi'
  if (u.includes('whereby.com')) return 'Whereby'
  if (u.includes('around.co')) return 'Around'
  if (u.includes('chime.aws')) return 'Chime'
  return 'video call'
}

function hostnameOnly(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function isUrlOnly(s: string): boolean {
  const trimmed = s.trim()
  return /^https?:\/\/\S+$/i.test(trimmed)
}

function LocationValue({ location }: { location: string }): JSX.Element {
  const mapsUrl = googleMapsUrl(location)
  if (!mapsUrl) return <span className={styles.rowValue}>{location}</span>

  return (
    <a
      href={mapsUrl}
      target="_blank"
      rel="noreferrer noopener"
      className={`${styles.rowValue} ${styles.locationLink}`}
    >
      {location}
    </a>
  )
}

function googleMapsUrl(location: string): string | null {
  const normalized = location.trim().replace(/\s+/g, ' ')
  if (!isAddressLikeLocation(normalized)) return null
  const query = encodeURIComponent(normalized)
  return `https://www.google.com/maps/search/?api=1&query=${query}`
}

function isAddressLikeLocation(location: string): boolean {
  const streetAddress =
    /\b\d{1,6}\s+[A-Za-z0-9.'# -]+?\b(?:ave|avenue|blvd|boulevard|broadway|cir|circle|ct|court|dr|drive|hwy|highway|ln|lane|loop|pkwy|parkway|pl|place|plaza|rd|road|sq|square|st|street|ter|terrace|trail|trl|way)\b/i
  if (streetAddress.test(location)) return true

  const fullAddressWithState =
    /\b\d{1,6}\s+[^,\n]+,\s*[^,\n]+,\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?\b/
  return fullAddressWithState.test(location)
}

// ---------------------------------------------------------------------------
// Attendees
// ---------------------------------------------------------------------------

function AttendeeList({
  attendees,
  organizer
}: {
  attendees: EventAttendee[]
  organizer?: EventAttendee
}): JSX.Element {
  // Put the organizer at the top if they aren't already listed as an attendee;
  // otherwise just tag them via the same email match.
  const organizerKey = organizer?.email?.toLowerCase()
  const list: Array<EventAttendee & { _isOrganizer: boolean }> = []
  const seen = new Set<string>()
  if (organizer && organizerKey && !attendees.some((a) => a.email?.toLowerCase() === organizerKey)) {
    list.push({ ...organizer, _isOrganizer: true })
    seen.add(organizerKey)
  }
  for (const a of attendees) {
    const k = a.email?.toLowerCase() ?? a.name ?? Math.random().toString()
    if (seen.has(k)) continue
    seen.add(k)
    list.push({ ...a, _isOrganizer: a.email?.toLowerCase() === organizerKey })
  }

  const counts = summarizeStatus(attendees)

  return (
    <div className={styles.attendeesWrap}>
      <div className={styles.sectionLabel}>
        Guests ({attendees.length}){counts ? ` · ${counts}` : ''}
      </div>
      <ul className={styles.attendeeList}>
        {list.map((a, i) => (
          <li key={`${a.email ?? a.name ?? i}`} className={styles.attendeeRow}>
            <Avatar attendee={a} />
            <div className={styles.attendeeText}>
              <div className={styles.attendeeName} title={a.email}>
                {a.name ?? a.email ?? 'Unknown'}
                {a._isOrganizer && <span className={styles.attendeeBadge}>organizer</span>}
              </div>
              {a.name && a.email && <div className={styles.attendeeEmail}>{a.email}</div>}
            </div>
            <StatusBadge status={a.status} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function summarizeStatus(attendees: EventAttendee[]): string {
  const counts = { accepted: 0, declined: 0, tentative: 0, pending: 0 }
  for (const a of attendees) {
    if (a.status === 'accepted') counts.accepted++
    else if (a.status === 'declined') counts.declined++
    else if (a.status === 'tentative') counts.tentative++
    else counts.pending++
  }
  const parts: string[] = []
  if (counts.accepted) parts.push(`${counts.accepted} yes`)
  if (counts.declined) parts.push(`${counts.declined} no`)
  if (counts.tentative) parts.push(`${counts.tentative} maybe`)
  if (counts.pending) parts.push(`${counts.pending} pending`)
  return parts.join(', ')
}

function Avatar({ attendee }: { attendee: EventAttendee }): JSX.Element {
  const label = attendee.name ?? attendee.email ?? '?'
  const initial = label.trim().charAt(0).toUpperCase() || '?'
  // Deterministic background color per attendee key.
  const key = (attendee.email ?? attendee.name ?? '').toLowerCase()
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  const hue = Math.abs(h) % 360
  const bg = `hsl(${hue}, 45%, 38%)`
  const declined = attendee.status === 'declined'
  return (
    <span
      className={`${styles.avatar} ${declined ? styles.avatarDeclined : ''}`}
      style={{ background: bg }}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}

function StatusBadge({ status }: { status?: AttendeeStatus }): JSX.Element | null {
  if (!status || status === 'needs-action') {
    return <span className={styles.statusDot} title="Pending" />
  }
  const cls =
    status === 'accepted'
      ? styles.statusAccepted
      : status === 'declined'
        ? styles.statusDeclined
        : styles.statusTentative
  const icon =
    status === 'accepted' ? <CheckIcon /> : status === 'declined' ? <CrossIcon /> : <DotIcon />
  return (
    <span className={`${styles.statusBadge} ${cls}`} title={statusTitle(status)} aria-label={statusTitle(status)}>
      {icon}
    </span>
  )
}

function statusTitle(s: AttendeeStatus): string {
  switch (s) {
    case 'accepted': return 'Accepted'
    case 'declined': return 'Declined'
    case 'tentative': return 'Tentative'
    default: return 'Pending'
  }
}

// ---------------------------------------------------------------------------
// "Your RSVP" badge — shown above the title in DetailsView.
// ---------------------------------------------------------------------------

function YourRsvpBadge({ status }: { status: AttendeeStatus | null }): JSX.Element | null {
  const label = rsvpBadgeLabel(status)
  if (!label || !status) return null
  const cls =
    status === 'accepted'
      ? styles.yourRsvpAccepted
      : status === 'declined'
        ? styles.yourRsvpDeclined
        : status === 'tentative'
          ? styles.yourRsvpTentative
          : styles.yourRsvpPending
  return (
    <div className={`${styles.yourRsvp} ${cls}`} aria-label={`Your RSVP: ${label}`}>
      <span className={styles.yourRsvpDot} aria-hidden="true" />
      <span className={styles.yourRsvpLabel}>{label}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Default view (no event selected) — agenda for the anchor day
// ---------------------------------------------------------------------------

function AgendaView({
  events,
  anchor,
  onSelectEvent
}: {
  events: CalendarEvent[]
  anchor: DateTime
  onSelectEvent?: (evt: CalendarEvent) => void
}): JSX.Element {
  // Ticks every minute so the "now" marker slides down as events pass.
  const [now, setNow] = useState<DateTime>(() => DateTime.local())
  useEffect(() => {
    const id = setInterval(() => setNow(DateTime.local()), 60_000)
    return () => clearInterval(id)
  }, [])

  const isToday = isSameDay(anchor, now)
  const dayEvents = useMemo(() => filterAndSortDayEvents(events, anchor), [events, anchor])

  // Index where the "now" line should be inserted: just above the first timed
  // event that hasn't STARTED yet. Events that have already started (whether
  // finished or still ongoing) stay above the line — the line means "things
  // below haven't started yet". All-day events also stay above.
  const nowLineIdx = useMemo(() => {
    if (!isToday) return -1
    const idx = dayEvents.findIndex((e) => !e.allDay && eventStart(e) > now)
    return idx === -1 ? dayEvents.length : idx
  }, [dayEvents, isToday, now])

  return (
    <>
      <div className={styles.accent} style={{ background: 'transparent' }} />
      <div className={styles.header} />
      <div className={styles.body}>
        <div className={styles.sectionLabel}>{isToday ? 'Today' : 'Agenda'}</div>
        <div className={styles.agendaDate}>{anchor.toFormat('cccc, LLLL d')}</div>
        {dayEvents.length === 0 ? (
          <div className={styles.agendaEmpty}>
            {isToday ? <NowMarker now={now} standalone /> : null}
            <div>No events</div>
          </div>
        ) : (
          <ul className={styles.agendaList}>
            {dayEvents.map((evt, i) => {
              const declined =
                userRsvpStatus(evt, getPrefsSnapshot().userEmail) === 'declined'
              const itemCls = declined
                ? `${styles.agendaItem} ${styles.agendaItemDeclined}`
                : styles.agendaItem
              return (
                <Fragment key={`${evt.uid}-${evt.start}`}>
                  {isToday && i === nowLineIdx && <NowMarker now={now} />}
                  <li>
                    <button
                      type="button"
                      className={itemCls}
                      onClick={() => onSelectEvent?.(evt)}
                      title={evt.summary || '(No title)'}
                    >
                      <span
                        className={styles.agendaDot}
                        style={{ background: dotColor(evt.color) }}
                        aria-hidden="true"
                      />
                      <span className={styles.agendaTime}>
                        {evt.allDay ? 'All day' : formatTimeOfDay(eventStart(evt))}
                      </span>
                      <span className={styles.agendaTitle}>{evt.summary || '(No title)'}</span>
                    </button>
                  </li>
                </Fragment>
              )
            })}
            {isToday && nowLineIdx === dayEvents.length && <NowMarker now={now} />}
          </ul>
        )}
      </div>
    </>
  )
}

function NowMarker({ now, standalone }: { now: DateTime; standalone?: boolean }): JSX.Element {
  const content = (
    <div className={styles.nowRow} aria-label="Current time">
      <span className={styles.nowTime}>{formatTimeOfDay(now)}</span>
      <span className={styles.nowLine} aria-hidden="true" />
    </div>
  )
  return standalone ? content : <li className={styles.nowLi}>{content}</li>
}

function filterAndSortDayEvents(events: CalendarEvent[], anchor: DateTime): CalendarEvent[] {
  const dayStart = anchor.startOf('day')
  const dayEndExcl = dayStart.plus({ days: 1 })
  return events
    .filter((e) => {
      if (e.allDay) {
        const s = DateTime.fromISO(e.start).startOf('day')
        const endExcl = DateTime.fromISO(e.end).startOf('day')
        if (!s.isValid || !endExcl.isValid) return false
        return endExcl > dayStart && s < dayEndExcl
      }
      const s = eventStart(e)
      const en = eventEnd(e)
      return en > dayStart && s < dayEndExcl
    })
    .sort((a, b) => {
      if (a.allDay && !b.allDay) return -1
      if (!a.allDay && b.allDay) return 1
      return a.start.localeCompare(b.start)
    })
}

// ---------------------------------------------------------------------------
// Time block
// ---------------------------------------------------------------------------

function TimeBlock({ event }: { event: CalendarEvent }): JSX.Element {
  const start = eventStart(event)
  const end = eventEnd(event)
  const localZone = DateTime.local().zoneName
  const sourceTz = event.tzid

  const lines: string[] = []
  if (event.allDay) {
    const lastDay = end.minus({ days: 1 })
    if (start.hasSame(lastDay, 'day')) {
      lines.push(start.toFormat('cccc, LLLL d, yyyy'))
      lines.push('All day')
    } else {
      lines.push(`${start.toFormat('ccc, LLL d')}  –  ${lastDay.toFormat('ccc, LLL d, yyyy')}`)
      lines.push('All day')
    }
  } else if (start.hasSame(end, 'day')) {
    lines.push(start.toFormat('cccc, LLLL d'))
    lines.push(`${formatTimeOfDay(start)}  –  ${formatTimeOfDay(end)}`)
  } else {
    lines.push(`${start.toFormat('ccc LLL d')}, ${formatTimeOfDay(start)}  →`)
    lines.push(`${end.toFormat('ccc LLL d')}, ${formatTimeOfDay(end)}`)
  }

  const durationText = event.allDay ? null : formatDuration(start, end)
  const showSourceTz = sourceTz && localZone !== sourceTz && !event.allDay

  return (
    <div className={styles.timeBlock}>
      {lines.map((line, i) => (
        <div key={i} className={styles.timeLine}>{line}</div>
      ))}
      {durationText && <div className={styles.duration}>{durationText}</div>}
      {showSourceTz && <div className={styles.timeZone}>Calendar TZ: {sourceTz}</div>}
    </div>
  )
}

function formatDuration(start: DateTime, end: DateTime): string {
  const minutes = Math.max(0, Math.round(end.diff(start).as('minutes')))
  if (minutes === 0) return ''
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (m === 0) return `${h} hr${h === 1 ? '' : 's'}`
  return `${h} hr${h === 1 ? '' : 's'} ${m} min`
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

function BackIcon(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10 3 L5 8 L10 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function PinIcon(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 14 C 8 14 3 9.5 3 6.2 A 5 5 0 0 1 13 6.2 C 13 9.5 8 14 8 14 Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="8" cy="6" r="1.75" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

function VideoIcon(): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="4" width="9" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 7 L14.25 5 V11 L10.5 9 Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function CheckIcon(): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 6.5 L5 9 L9.5 3.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CrossIcon(): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

function DotIcon(): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="2" fill="currentColor" />
    </svg>
  )
}
