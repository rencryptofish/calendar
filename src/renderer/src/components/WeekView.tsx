import { useEffect, useMemo, useRef, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { CalendarEvent } from '../../../shared/types'
import {
  weekDays,
  eventStart,
  eventEnd,
  minutesSinceMidnight,
  isSameDay
} from '../utils/dates'
import { eventStyleVars } from '../utils/colors'
import { userRsvpStatus, rsvpVisual } from '../utils/rsvp'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import { TimeGutter } from './TimeGutter'
import { NowIndicator } from './NowIndicator'
import { EventCard } from './EventCard'
import styles from './WeekView.module.css'

export interface WeekViewProps {
  anchor: DateTime
  events: CalendarEvent[]
  daysInWeek?: number
  weekStartsOn?: 0 | 1
  hourRowHeight?: number
  onEventClick?: (evt: CalendarEvent) => void
}

const DEFAULT_HOUR_ROW_HEIGHT = 48

interface LaidOutEvent {
  event: CalendarEvent
  top: number
  height: number
  /** Lane index within this event's overlap cluster (0-based). */
  laneIdx: number
  /** Number of events in this event's overlap cluster. */
  clusterSize: number
}

/**
 * Google-Calendar-style overlap layout:
 *   • Lane 0 events take the FULL column width (the "primary" stream).
 *   • Each subsequent lane renders as a right-inset overlay on top of lane 0.
 *     Lane 1 starts at 12% from the left, lane 2 at 24%, etc. All overlays
 *     extend flush to the right edge.
 *   • Later lanes render on top, so the left portion of the underlying event
 *     (where the title sits) stays visible — you get a "big block with small
 *     meetings layered in from the right" look instead of cramped half-columns.
 */
const OVERLAY_INSET_PCT = 12
const MAX_INSET_PCT = 60 // cap so deep overlays stay readable
const MIN_WIDTH_PCT = 20

function cascadeGeometry(laneIdx: number, _clusterSize: number): { leftPct: number; widthPct: number } {
  if (laneIdx === 0) return { leftPct: 0, widthPct: 100 }
  const leftPct = Math.min(laneIdx * OVERLAY_INSET_PCT, MAX_INSET_PCT)
  const widthPct = Math.max(MIN_WIDTH_PCT, 100 - leftPct)
  return { leftPct, widthPct }
}

interface AllDaySegment {
  event: CalendarEvent
  startCol: number // 0-based column index within visible days
  span: number     // number of columns spanned
}

/**
 * Pack timed events into lanes (greedy first-fit), then group them into overlap
 * clusters so each event's cascade width depends on *its* cluster's concurrency,
 * not the day's global max. Non-overlapping events later in the day stay full width.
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
  const placements: {
    laneIdx: number
    start: DateTime
    end: DateTime
    event: CalendarEvent
  }[] = []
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

  // Sweep placements in start order to find contiguous overlap clusters.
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
 * Build all-day segments for the visible week. Per event, clip to the visible
 * range and produce one segment with a startCol + span.
 * Note: iCal DTEND is EXCLUSIVE for all-day events.
 */
function buildAllDaySegments(
  events: CalendarEvent[],
  days: DateTime[]
): AllDaySegment[][] {
  const segments: AllDaySegment[] = []
  const dayStartMs = days.map((d) => d.startOf('day').toMillis())
  const firstDay = days[0].startOf('day')
  const lastDay = days[days.length - 1].startOf('day')
  const lastDayExclusive = lastDay.plus({ days: 1 })

  for (const e of events) {
    if (!e.allDay) continue
    const s = DateTime.fromISO(e.start).startOf('day')
    const endExclusive = DateTime.fromISO(e.end).startOf('day')
    if (!s.isValid || !endExclusive.isValid) continue
    if (endExclusive <= firstDay) continue
    if (s >= lastDayExclusive) continue

    const clippedStart = s < firstDay ? firstDay : s
    const clippedEndExcl = endExclusive > lastDayExclusive ? lastDayExclusive : endExclusive

    let startCol = dayStartMs.findIndex((ms) => ms === clippedStart.toMillis())
    if (startCol === -1) {
      // find first column whose start >= clippedStart
      startCol = dayStartMs.findIndex((ms) => ms >= clippedStart.toMillis())
      if (startCol === -1) continue
    }
    const endMs = clippedEndExcl.toMillis()
    let endColExcl = dayStartMs.findIndex((ms) => ms >= endMs)
    if (endColExcl === -1) endColExcl = days.length
    const span = Math.max(1, endColExcl - startCol)
    segments.push({ event: e, startCol, span })
  }

  // Stack into rows: each row holds non-overlapping segments.
  const rows: AllDaySegment[][] = []
  // Sort by startCol then by span desc (longer first = stabler visual)
  segments.sort((a, b) => a.startCol - b.startCol || b.span - a.span)
  for (const seg of segments) {
    let placed = false
    for (const row of rows) {
      const conflict = row.some(
        (s) => !(seg.startCol + seg.span <= s.startCol || s.startCol + s.span <= seg.startCol)
      )
      if (!conflict) {
        row.push(seg)
        placed = true
        break
      }
    }
    if (!placed) rows.push([seg])
  }
  return rows
}

export function WeekView(props: WeekViewProps): JSX.Element {
  const {
    anchor,
    events,
    daysInWeek = 7,
    weekStartsOn = 0,
    hourRowHeight = DEFAULT_HOUR_ROW_HEIGHT,
    onEventClick
  } = props

  const days = useMemo(
    () => weekDays(anchor, daysInWeek, weekStartsOn),
    [anchor, daysInWeek, weekStartsOn]
  )

  const today = useMemo(() => DateTime.local(), [])
  const todayColIdx = useMemo(() => days.findIndex((d) => isSameDay(d, today)), [days, today])

  const allDayRows = useMemo(() => buildAllDaySegments(events, days), [events, days])

  const perDayLaidOut = useMemo(
    () => days.map((d) => packDayEvents(events, d, hourRowHeight)),
    [events, days, hourRowHeight]
  )

  const gridRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    // Scroll to ~7:00 AM on mount (and when hourRowHeight changes).
    el.scrollTop = 7 * hourRowHeight
  }, [hourRowHeight])

  const totalGridHeight = 24 * hourRowHeight

  // Half-hour lines via repeating backgrounds drawn on the day column container.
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
      {/* ---- Weekday header (sticky) ---- */}
      <div className={styles.header}>
        <div className={styles.headerSpacer} />
        <div
          className={styles.headerDays}
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {days.map((d) => {
            const isToday = isSameDay(d, today)
            return (
              <div key={d.toISODate()} className={styles.headerCell}>
                <div className={styles.weekdayLabel}>
                  {d.toFormat('ccc').toUpperCase()}
                </div>
                <div
                  className={`${styles.dateNumeral} ${isToday ? styles.dateNumeralToday : ''}`}
                >
                  {d.day}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ---- All-day row (sticky) ---- */}
      <div className={styles.allDay}>
        <div className={styles.allDaySpacer} />
        <div
          className={styles.allDayGrid}
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {/* column separators */}
          {days.map((d, i) => (
            <div
              key={`sep-${d.toISODate()}`}
              className={styles.allDayCol}
              style={{ gridColumn: `${i + 1} / span 1`, gridRow: '1 / -1' }}
            />
          ))}
          {allDayRows.length === 0 ? (
            <div className={styles.allDayEmpty} style={{ gridColumn: `1 / -1`, gridRow: 1 }} />
          ) : (
            allDayRows.map((row, rowIdx) =>
              row.map((seg) => {
                const visual = rsvpVisual(
                  userRsvpStatus(seg.event, getPrefsSnapshot().userEmail)
                )
                const rsvpCls =
                  visual === 'declined'
                    ? styles.rsvpDeclined
                    : visual === 'tentative'
                      ? styles.rsvpTentative
                      : visual === 'pending'
                        ? styles.rsvpPending
                        : ''
                const cls = rsvpCls
                  ? `${styles.allDayChip} ${rsvpCls}`
                  : styles.allDayChip
                return (
                  <button
                    type="button"
                    key={`${seg.event.uid}-${rowIdx}-${seg.startCol}`}
                    className={cls}
                    style={{
                      ...eventStyleVars(seg.event.color),
                      gridColumn: `${seg.startCol + 1} / span ${seg.span}`,
                      gridRow: rowIdx + 1
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      onEventClick?.(seg.event)
                    }}
                    title={seg.event.summary || '(No title)'}
                  >
                    <span className={styles.allDayChipText}>
                      {seg.event.summary || '(No title)'}
                    </span>
                  </button>
                )
              })
            )
          )}
        </div>
      </div>

      {/* ---- Time grid (scrollable) ---- */}
      <div className={styles.grid} ref={gridRef}>
        <div className={styles.gridInner} style={{ height: totalGridHeight }}>
          <TimeGutter hourRowHeight={hourRowHeight} />
          <div
            className={styles.dayCols}
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          >
            {days.map((d, colIdx) => {
              const isToday = colIdx === todayColIdx
              const laid = perDayLaidOut[colIdx]
              return (
                <div
                  key={d.toISODate()}
                  className={styles.dayCol}
                  style={{ height: totalGridHeight, ...lineBgStyle }}
                >
                  {[...laid]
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
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
