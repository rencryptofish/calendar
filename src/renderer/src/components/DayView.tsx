import { useEffect, useMemo, useRef, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { CalendarEvent } from '../../../shared/types'
import {
  eventStart,
  eventEnd,
  minutesSinceMidnight,
  isSameDay
} from '../utils/dates'
import { eventStyleVars } from '../utils/colors'
import { userRsvpStatus, rsvpVisual } from '../utils/rsvp'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import { EventCard } from './EventCard'
import { TimeGutter } from './TimeGutter'
import { NowIndicator } from './NowIndicator'
import styles from './DayView.module.css'

export interface DayViewProps {
  anchor: DateTime
  events: CalendarEvent[]
  hourRowHeight?: number
  onEventClick?: (evt: CalendarEvent) => void
}

const DEFAULT_HOUR_ROW_HEIGHT = 48

interface LaidOutEvent {
  event: CalendarEvent
  top: number
  height: number
  laneIdx: number
  clusterSize: number
}

const OVERLAY_INSET_PCT = 12
const MAX_INSET_PCT = 60
const MIN_WIDTH_PCT = 20

function cascadeGeometry(laneIdx: number, _clusterSize: number): { leftPct: number; widthPct: number } {
  if (laneIdx === 0) return { leftPct: 0, widthPct: 100 }
  const leftPct = Math.min(laneIdx * OVERLAY_INSET_PCT, MAX_INSET_PCT)
  const widthPct = Math.max(MIN_WIDTH_PCT, 100 - leftPct)
  return { leftPct, widthPct }
}

/**
 * Pack timed events for a single day into lanes with a naive greedy algorithm
 * (same shape as WeekView's packer, but for one column).
 */
function packDayEvents(
  events: CalendarEvent[],
  day: DateTime,
  hourRowHeight: number
): LaidOutEvent[] {
  const dayStart = day.startOf('day')
  const nextDayStart = dayStart.plus({ days: 1 })

  const timed = events
    .filter((e) => !e.allDay)
    .map((e) => {
      const s = eventStart(e)
      const en = eventEnd(e)
      if (en <= dayStart || s >= nextDayStart) return null
      const clippedStart = s < dayStart ? dayStart : s
      const clippedEnd = en > nextDayStart ? nextDayStart : en
      return { event: e, start: clippedStart, end: clippedEnd }
    })
    .filter((v): v is { event: CalendarEvent; start: DateTime; end: DateTime } => v !== null)
    .sort((a, b) => {
      const diff = a.start.toMillis() - b.start.toMillis()
      if (diff !== 0) return diff
      return b.end.toMillis() - a.end.toMillis()
    })

  const laneEnds: number[] = []
  const placements: { laneIdx: number; start: DateTime; end: DateTime; event: CalendarEvent }[] = []
  for (const item of timed) {
    let laneIdx = laneEnds.findIndex((endMs) => endMs <= item.start.toMillis())
    if (laneIdx === -1) {
      laneEnds.push(item.end.toMillis())
      laneIdx = laneEnds.length - 1
    } else {
      laneEnds[laneIdx] = item.end.toMillis()
    }
    placements.push({ laneIdx, start: item.start, end: item.end, event: item.event })
  }

  // Touching events (B.start === A.end) stay in the same cluster so the day's
  // column layout stays visually consistent when one meeting hands off to the
  // next — matches Google Calendar's behavior.
  const clusterIdx: number[] = new Array(placements.length)
  const clusterMaxLane: number[] = []
  let activeCluster = -1
  let activeEndMs = -Infinity
  placements.forEach((p, i) => {
    if (p.start.toMillis() > activeEndMs) {
      activeCluster++
      clusterMaxLane[activeCluster] = p.laneIdx
      activeEndMs = p.end.toMillis()
    } else {
      const prev = clusterMaxLane[activeCluster] ?? 0
      clusterMaxLane[activeCluster] = Math.max(prev, p.laneIdx)
      activeEndMs = Math.max(activeEndMs, p.end.toMillis())
    }
    clusterIdx[i] = activeCluster
  })

  return placements.map((p, i) => {
    const startMin = minutesSinceMidnight(p.start)
    const endMin =
      p.end.toMillis() >= nextDayStart.toMillis()
        ? 24 * 60
        : minutesSinceMidnight(p.end)
    const top = (startMin / 60) * hourRowHeight
    const height = Math.max(((endMin - startMin) / 60) * hourRowHeight, 0)
    const maxLane = clusterMaxLane[clusterIdx[i]!] ?? 0
    return {
      event: p.event,
      top,
      height,
      laneIdx: p.laneIdx,
      clusterSize: maxLane + 1
    }
  })
}

/**
 * Collect all-day events that intersect the given day.
 * iCal DTEND for all-day events is exclusive.
 */
function collectAllDayEvents(events: CalendarEvent[], day: DateTime): CalendarEvent[] {
  const dayStart = day.startOf('day')
  const dayEndExcl = dayStart.plus({ days: 1 })
  return events.filter((e) => {
    if (!e.allDay) return false
    const s = DateTime.fromISO(e.start).startOf('day')
    const endExcl = DateTime.fromISO(e.end).startOf('day')
    if (!s.isValid || !endExcl.isValid) return false
    return endExcl > dayStart && s < dayEndExcl
  })
}

export function DayView(props: DayViewProps): JSX.Element {
  const {
    anchor,
    events,
    hourRowHeight = DEFAULT_HOUR_ROW_HEIGHT,
    onEventClick
  } = props

  const today = useMemo(() => DateTime.local(), [])
  const isToday = isSameDay(anchor, today)

  const allDayEvents = useMemo(() => collectAllDayEvents(events, anchor), [events, anchor])
  const laidOut = useMemo(
    () => packDayEvents(events, anchor, hourRowHeight),
    [events, anchor, hourRowHeight]
  )

  const gridRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    el.scrollTop = 7 * hourRowHeight
  }, [hourRowHeight])

  const totalGridHeight = 24 * hourRowHeight

  const lineBgStyle = {
    backgroundImage: `
      linear-gradient(to bottom, var(--border-color) 1px, transparent 1px),
      linear-gradient(to bottom, var(--border-subtle) 1px, transparent 1px)
    `,
    backgroundSize: `
      100% ${hourRowHeight}px,
      100% ${hourRowHeight / 2}px
    `,
    backgroundPosition: '0 0, 0 0'
  } as const

  return (
    <div className={styles.root}>
      {/* ---- Day header ---- */}
      <div className={styles.header}>
        <div className={styles.headerSpacer} />
        <div className={styles.headerPanel}>
          <div className={styles.weekdayLabel}>{anchor.toFormat('cccc')}</div>
          <div className={styles.dateRow}>
            <div
              className={`${styles.dateNumeral} ${isToday ? styles.dateNumeralToday : ''}`}
            >
              {anchor.day}
            </div>
            <div className={styles.dateAbsolute}>{anchor.toFormat('LLLL yyyy')}</div>
          </div>
        </div>
      </div>

      {/* ---- All-day row (only if there are all-day events) ---- */}
      {allDayEvents.length > 0 && (
        <div className={styles.allDay}>
          <div className={styles.allDaySpacer} />
          <div className={styles.allDayCol}>
            {allDayEvents.map((evt) => {
              const visual = rsvpVisual(userRsvpStatus(evt, getPrefsSnapshot().userEmail))
              const rsvpCls =
                visual === 'declined'
                  ? styles.rsvpDeclined
                  : visual === 'tentative'
                    ? styles.rsvpTentative
                    : visual === 'pending'
                      ? styles.rsvpPending
                      : ''
              const cls = rsvpCls ? `${styles.allDayChip} ${rsvpCls}` : styles.allDayChip
              return (
                <button
                  type="button"
                  key={`${evt.uid}-allday`}
                  className={cls}
                  style={eventStyleVars(evt.color)}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEventClick?.(evt)
                  }}
                  title={evt.summary || '(No title)'}
                >
                  <span className={styles.allDayChipText}>
                    {evt.summary || '(No title)'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ---- Time grid (scrollable) ---- */}
      <div className={styles.grid} ref={gridRef}>
        <div className={styles.gridInner} style={{ height: totalGridHeight }}>
          <TimeGutter hourRowHeight={hourRowHeight} />
          <div
            className={styles.dayCol}
            style={{ height: totalGridHeight, ...lineBgStyle }}
          >
            {[...laidOut]
              .sort((a, b) => a.laneIdx - b.laneIdx)
              .map((p) => {
                const { leftPct, widthPct } = cascadeGeometry(p.laneIdx, p.clusterSize)
                return (
                  <EventCard
                    key={`${p.event.uid}-${p.top}`}
                    event={p.event}
                    top={p.top}
                    height={p.height}
                    left={`${leftPct}%`}
                    width={`${widthPct}%`}
                    onClick={() => onEventClick?.(p.event)}
                  />
                )
              })}
            {isToday && <NowIndicator hourRowHeight={hourRowHeight} />}
          </div>
        </div>
      </div>
    </div>
  )
}
