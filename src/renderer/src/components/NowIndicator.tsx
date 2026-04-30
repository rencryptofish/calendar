import { useEffect, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import { minutesSinceMidnight } from '../utils/dates'
import styles from './NowIndicator.module.css'

/**
 * Wall-clock-aligned "current time" hook. Re-syncs whenever the window regains
 * focus / becomes visible — Electron throttles setInterval when the window is
 * unfocused, so a plain setInterval drifts and looks frozen on return.
 */
export function useNow(): DateTime {
  const [now, setNow] = useState<DateTime>(() => DateTime.local())

  useEffect(() => {
    let cancelled = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const tick = (): void => {
      if (cancelled) return
      setNow(DateTime.local())
      const msToNextMinute = 60_000 - (Date.now() % 60_000)
      timeoutId = setTimeout(tick, msToNextMinute)
    }

    const resync = (): void => {
      if (cancelled) return
      setNow(DateTime.local())
      if (timeoutId !== null) clearTimeout(timeoutId)
      const msToNextMinute = 60_000 - (Date.now() % 60_000)
      timeoutId = setTimeout(tick, msToNextMinute)
    }

    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') resync()
    }

    resync()
    window.addEventListener('focus', resync)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      if (timeoutId !== null) clearTimeout(timeoutId)
      window.removeEventListener('focus', resync)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return now
}

export interface NowIndicatorProps {
  hourRowHeight: number
}

export function NowIndicator(props: NowIndicatorProps): JSX.Element {
  const { hourRowHeight } = props
  const now = useNow()

  const top = (minutesSinceMidnight(now) / 60) * hourRowHeight

  return (
    <div className={styles.wrap} style={{ top }} aria-hidden="true">
      <span className={styles.dot} />
      <span className={styles.line} />
    </div>
  )
}
