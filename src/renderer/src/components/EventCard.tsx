import type { JSX, MouseEvent } from 'react'
import { DateTime } from 'luxon'
import type { CalendarEvent } from '../../../shared/types'
import { eventStart, eventEnd } from '../utils/dates'
import { eventStyleVars } from '../utils/colors'
import styles from './EventCard.module.css'

export interface EventCardProps {
  event: CalendarEvent
  top: number
  height: number
  left: string
  width: string
  onClick?: () => void
}

/** "2:30 PM"; on-the-hour times collapse to "2 PM". */
function formatTime(dt: DateTime): string {
  return dt.minute === 0 ? dt.toFormat('h a') : dt.toFormat('h:mm a')
}

const MIN_VISIBLE_HEIGHT = 18
const STACKED_THRESHOLD = 40

export function EventCard(props: EventCardProps): JSX.Element {
  const { event, top, height, left, width, onClick } = props

  const start = eventStart(event)
  const end = eventEnd(event)
  const timeLabel = `${formatTime(start)} – ${formatTime(end)}`

  const visibleHeight = Math.max(height, MIN_VISIBLE_HEIGHT)
  const stacked = visibleHeight >= STACKED_THRESHOLD

  const style = {
    ...eventStyleVars(event.color),
    top,
    height: visibleHeight,
    left,
    width
  }

  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation()
    onClick?.()
  }

  const title = event.summary || '(No title)'

  return (
    <button
      type="button"
      className={styles.card}
      style={style}
      onClick={handleClick}
      title={`${title}\n${timeLabel}`}
    >
      {stacked ? (
        <>
          <div className={styles.title}>{title}</div>
          <div className={styles.time}>{timeLabel}</div>
        </>
      ) : (
        <div className={styles.compact}>
          <span className={styles.compactTime}>{formatTime(start)}</span>
          <span className={styles.compactSep}> · </span>
          <span className={styles.compactTitle}>{title}</span>
        </div>
      )}
    </button>
  )
}
