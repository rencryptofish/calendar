import { useEffect, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import { monthGridDays, weekdayLetters, isSameDay, startOfWeek } from '../utils/dates'
import styles from './MiniCalendar.module.css'

export interface MiniCalendarProps {
  selectedDate: DateTime
  onSelectDate: (d: DateTime) => void
  weekStartsOn?: 0 | 1
}

function ChevronLeft(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="10 3 5 8 10 13" />
    </svg>
  )
}

function ChevronRight(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 3 11 8 6 13" />
    </svg>
  )
}

export function MiniCalendar(props: MiniCalendarProps): JSX.Element {
  const { selectedDate, onSelectDate, weekStartsOn = 0 } = props
  const [viewedMonth, setViewedMonth] = useState<DateTime>(() => selectedDate.startOf('month'))

  // If selectedDate jumps to a different month (e.g. via toolbar), re-anchor viewedMonth.
  useEffect(() => {
    if (!selectedDate.hasSame(viewedMonth, 'month') || !selectedDate.hasSame(viewedMonth, 'year')) {
      setViewedMonth(selectedDate.startOf('month'))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate.year, selectedDate.month])

  const days = monthGridDays(viewedMonth, weekStartsOn)
  const headers = weekdayLetters(weekStartsOn)
  const today = DateTime.local()
  const selectedWeekStart = startOfWeek(selectedDate, weekStartsOn)

  const handlePrev = (): void => {
    setViewedMonth(viewedMonth.minus({ months: 1 }))
  }
  const handleNext = (): void => {
    setViewedMonth(viewedMonth.plus({ months: 1 }))
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <span className={styles.title}>{viewedMonth.toFormat('LLLL yyyy')}</span>
        <div className={styles.navGroup}>
          <button
            type="button"
            className={`${styles.navBtn} no-drag`}
            onClick={handlePrev}
            aria-label="Previous month"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className={`${styles.navBtn} no-drag`}
            onClick={handleNext}
            aria-label="Next month"
          >
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className={styles.weekdays} aria-hidden="true">
        {headers.map((letter, i) => (
          <div key={i} className={styles.weekday}>
            {letter}
          </div>
        ))}
      </div>

      <div className={styles.grid}>
        {days.map((day, idx) => {
          const inMonth = day.hasSame(viewedMonth, 'month')
          const isToday = isSameDay(day, today)
          const isSelected = isSameDay(day, selectedDate)
          const dayWeekStart = startOfWeek(day, weekStartsOn)
          const inSelectedWeek = isSameDay(dayWeekStart, selectedWeekStart)
          const col = idx % 7

          const cellClass = [
            styles.cell,
            !inMonth && styles.otherMonth,
            isToday && styles.today,
            isSelected && styles.selected,
            inSelectedWeek && styles.inSelectedWeek,
            inSelectedWeek && col === 0 && styles.weekStart,
            inSelectedWeek && col === 6 && styles.weekEnd
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <button
              key={day.toISODate() ?? idx}
              type="button"
              className={`${cellClass} no-drag`}
              onClick={() => onSelectDate(day)}
              aria-label={day.toFormat('cccc, LLLL d, yyyy')}
              aria-pressed={isSelected}
            >
              <span className={styles.dayNumber}>{day.day}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
