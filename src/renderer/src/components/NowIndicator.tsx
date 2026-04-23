import { useEffect, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import { minutesSinceMidnight } from '../utils/dates'
import styles from './NowIndicator.module.css'

export interface NowIndicatorProps {
  hourRowHeight: number
}

export function NowIndicator(props: NowIndicatorProps): JSX.Element {
  const { hourRowHeight } = props
  const [now, setNow] = useState<DateTime>(() => DateTime.local())

  useEffect(() => {
    const id = setInterval(() => {
      setNow(DateTime.local())
    }, 60_000)
    return () => clearInterval(id)
  }, [])

  const top = (minutesSinceMidnight(now) / 60) * hourRowHeight

  return (
    <div className={styles.wrap} style={{ top }} aria-hidden="true">
      <span className={styles.dot} />
      <span className={styles.line} />
    </div>
  )
}
