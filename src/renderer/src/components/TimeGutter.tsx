import type { JSX } from 'react'
import styles from './TimeGutter.module.css'

export interface TimeGutterProps {
  hourRowHeight: number
}

/** Format an hour 0..23 as a 12-hour label like "1 AM", "12 PM". */
function hourLabel(hour: number): string {
  const suffix = hour < 12 ? 'AM' : 'PM'
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h} ${suffix}`
}

export function TimeGutter(props: TimeGutterProps): JSX.Element {
  const { hourRowHeight } = props
  const hours = Array.from({ length: 24 }, (_, i) => i)

  return (
    <div
      className={styles.gutter}
      style={{ height: 24 * hourRowHeight }}
      aria-hidden="true"
    >
      {hours.map((h) => (
        <div
          key={h}
          className={styles.slot}
          style={{ top: h * hourRowHeight, height: hourRowHeight }}
        >
          {h === 0 ? null : <span className={styles.label}>{hourLabel(h)}</span>}
        </div>
      ))}
    </div>
  )
}
