import type { JSX, MouseEvent } from 'react'
import type { CalendarEvent } from '../../../shared/types'
import { eventStart, eventEnd, formatTimeOfDay } from '../utils/dates'
import { eventStyleVars } from '../utils/colors'
import { userRsvpStatus, rsvpVisual } from '../utils/rsvp'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import styles from './EventCard.module.css'

export interface EventCardProps {
  event: CalendarEvent
  top: number
  height: number
  left: string
  width: string
  onClick?: () => void
}

const MIN_VISIBLE_HEIGHT = 18
const STACKED_THRESHOLD = 40

export function EventCard(props: EventCardProps): JSX.Element {
  const { event, top, height, left, width, onClick } = props

  const start = eventStart(event)
  const end = eventEnd(event)
  const timeLabel = `${formatTimeOfDay(start)} – ${formatTimeOfDay(end)}`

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

  const visual = rsvpVisual(userRsvpStatus(event, getPrefsSnapshot().userEmail))
  const rsvpCls =
    visual === 'declined'
      ? styles.rsvpDeclined
      : visual === 'tentative'
        ? styles.rsvpTentative
        : visual === 'pending'
          ? styles.rsvpPending
          : ''
  const cardClassName = rsvpCls ? `${styles.card} ${rsvpCls}` : styles.card

  return (
    <button
      type="button"
      className={cardClassName}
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
          <span className={styles.compactTime}>{formatTimeOfDay(start)}</span>
          <span className={styles.compactSep}> · </span>
          <span className={styles.compactTitle}>{title}</span>
        </div>
      )}
    </button>
  )
}
