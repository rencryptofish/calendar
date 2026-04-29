import { useMemo, type JSX, type MouseEvent } from 'react'
import { DateTime } from 'luxon'
import type { CalendarEvent } from '../../../shared/types'
import {
  monthGridDays,
  eventStart,
  eventEnd,
  isSameDay,
  formatTimeOfDay,
  isBannerLike,
  WEEKDAY_SHORT_SUN
} from '../utils/dates'
import { dotColor } from '../utils/colors'
import { userRsvpStatus, rsvpVisual, type RsvpVisual } from '../utils/rsvp'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import styles from './MonthView.module.css'

export interface MonthViewProps {
  anchor: DateTime
  events: CalendarEvent[]
  weekStartsOn?: 0 | 1
  onSelectDate: (d: DateTime) => void
  onEventClick?: (evt: CalendarEvent) => void
}

const MAX_EVENTS_PER_CELL = 3

/** Weekday labels starting on the chosen weekday (0 = Sun, 1 = Mon). */
function weekdayShortLabels(weekStartsOn: 0 | 1): string[] {
  if (weekStartsOn === 0) return WEEKDAY_SHORT_SUN
  // Monday-first: rotate
  return [...WEEKDAY_SHORT_SUN.slice(1), WEEKDAY_SHORT_SUN[0]]
}

/**
 * For a given day, return the events overlapping that day,
 * sorted: all-day first, then timed events by start time.
 */
function eventsForDay(events: CalendarEvent[], day: DateTime): CalendarEvent[] {
  const dayStart = day.startOf('day')
  const nextDay = dayStart.plus({ days: 1 })
  const filtered = events.filter((e) => {
    if (e.allDay) {
      const s = DateTime.fromISO(e.start).startOf('day')
      const endExcl = DateTime.fromISO(e.end).startOf('day')
      if (!s.isValid || !endExcl.isValid) return false
      return endExcl > dayStart && s < nextDay
    }
    const s = eventStart(e)
    const en = eventEnd(e)
    return en > dayStart && s < nextDay
  })
  return filtered.sort((a, b) => {
    const aBanner = isBannerLike(a)
    const bBanner = isBannerLike(b)
    if (aBanner && !bBanner) return -1
    if (!aBanner && bBanner) return 1
    if (aBanner && bBanner) return (a.summary || '').localeCompare(b.summary || '')
    return eventStart(a).toMillis() - eventStart(b).toMillis()
  })
}

export function MonthView(props: MonthViewProps): JSX.Element {
  const { anchor, events, weekStartsOn = 0, onSelectDate, onEventClick } = props

  const days = useMemo(() => monthGridDays(anchor, weekStartsOn), [anchor, weekStartsOn])
  const today = useMemo(() => DateTime.local(), [])
  const currentMonth = anchor.month
  const weekdayLabels = useMemo(() => weekdayShortLabels(weekStartsOn), [weekStartsOn])

  const handleCellClick = (day: DateTime) => (): void => {
    onSelectDate(day)
  }

  const handleEventClick =
    (evt: CalendarEvent) =>
    (e: MouseEvent<HTMLButtonElement>): void => {
      e.stopPropagation()
      onEventClick?.(evt)
    }

  const handleMoreClick =
    (day: DateTime) =>
    (e: MouseEvent<HTMLButtonElement>): void => {
      e.stopPropagation()
      onSelectDate(day)
    }

  return (
    <div className={styles.root}>
      <div className={styles.weekdayHeader}>
        {weekdayLabels.map((label) => (
          <div key={label} className={styles.weekdayCell}>
            {label.toUpperCase()}
          </div>
        ))}
      </div>

      <div className={styles.grid}>
        {days.map((day, idx) => {
          const inMonth = day.month === currentMonth
          const isToday = isSameDay(day, today)
          const col = idx % 7
          const isLastCol = col === 6
          const isLastRow = idx >= days.length - 7
          const dayEvents = eventsForDay(events, day)
          const visible = dayEvents.slice(0, MAX_EVENTS_PER_CELL)
          const overflow = dayEvents.length - visible.length

          const cellClass = [
            styles.cell,
            !inMonth ? styles.otherMonth : '',
            isLastCol ? styles.cellLastCol : '',
            isLastRow ? styles.cellLastRow : ''
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <div
              key={day.toISODate() ?? `${idx}`}
              className={cellClass}
              onClick={handleCellClick(day)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDate(day)
                }
              }}
            >
              <div className={styles.cellHeader}>
                <span
                  className={`${styles.dateNumeral} ${isToday ? styles.dateNumeralToday : ''} ${
                    !inMonth ? styles.dateNumeralOther : ''
                  }`}
                >
                  {day.day}
                </span>
              </div>

              <div className={styles.eventList}>
                {visible.map((evt) => {
                  const visual: RsvpVisual = rsvpVisual(
                    userRsvpStatus(evt, getPrefsSnapshot().userEmail)
                  )
                  if (isBannerLike(evt)) {
                    const rsvpCls =
                      visual === 'declined'
                        ? styles.allDayRsvpDeclined
                        : visual === 'tentative'
                          ? styles.allDayRsvpTentative
                          : visual === 'pending'
                            ? styles.allDayRsvpPending
                            : ''
                    const cls = rsvpCls
                      ? `${styles.allDayChip} ${rsvpCls}`
                      : styles.allDayChip
                    return (
                      <button
                        type="button"
                        key={`${evt.uid}-${day.toISODate()}`}
                        className={cls}
                        style={{
                          backgroundColor: `var(--event-${evt.color ?? 'default'}-bg)`,
                          color: `var(--event-${evt.color ?? 'default'}-text)`
                        }}
                        onClick={handleEventClick(evt)}
                        title={evt.summary || '(No title)'}
                      >
                        <span className={styles.chipText}>
                          {evt.summary || '(No title)'}
                        </span>
                      </button>
                    )
                  }
                  const timedRsvpCls =
                    visual === 'declined'
                      ? styles.timedRsvpDeclined
                      : visual === 'tentative'
                        ? styles.timedRsvpTentative
                        : visual === 'pending'
                          ? styles.timedRsvpPending
                          : ''
                  const timedCls = timedRsvpCls
                    ? `${styles.timedChip} ${timedRsvpCls}`
                    : styles.timedChip
                  return (
                    <button
                      type="button"
                      key={`${evt.uid}-${day.toISODate()}`}
                      className={timedCls}
                      onClick={handleEventClick(evt)}
                      title={evt.summary || '(No title)'}
                    >
                      <span
                        className={styles.dot}
                        style={{ backgroundColor: dotColor(evt.color) }}
                        aria-hidden="true"
                      />
                      <span className={styles.chipTime}>
                        {formatTimeOfDay(eventStart(evt))}
                      </span>
                      <span className={styles.chipTitle}>
                        {evt.summary || '(No title)'}
                      </span>
                    </button>
                  )
                })}
                {overflow > 0 && (
                  <button
                    type="button"
                    className={styles.moreLink}
                    onClick={handleMoreClick(day)}
                  >
                    +{overflow} more
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
