import { useEffect, useState, type JSX } from 'react'
import type { MeetingNotification } from '../../../shared/types'
import styles from './NotificationApp.module.css'

export function NotificationApp(): JSX.Element {
  const [list, setList] = useState<MeetingNotification[]>([])
  const [now, setNow] = useState<number>(() => Date.now())

  useEffect(() => {
    const off = window.notifications.onUpdate((next) => {
      setList(next)
      if (next.length > 0) setNow(Date.now())
    })
    void window.notifications.ready()
    return off
  }, [])

  useEffect(() => {
    if (list.length === 0) return undefined
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      clearInterval(tick)
    }
  }, [list.length])

  if (list.length === 0) return <div className={styles.root} aria-hidden="true" />

  return (
    <div className={styles.root}>
      {list.map((n) => (
        <Card key={n.key} n={n} now={now} />
      ))}
    </div>
  )
}

function Card({ n, now }: { n: MeetingNotification; now: number }): JSX.Element {
  const startMs = new Date(n.start).getTime()
  const diffSec = Math.round((startMs - now) / 1000)
  const countdown = formatCountdown(diffSec)

  const onJoin = (): void => {
    void window.notifications.join(n.key, n.joinUrl)
  }
  const onDismiss = (): void => {
    void window.notifications.dismiss(n.key)
  }

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <span className={styles.dot} aria-hidden="true" />
        <span className={styles.countdown}>{countdown}</span>
        <button
          type="button"
          className={styles.close}
          aria-label="Dismiss"
          title="Dismiss"
          onClick={onDismiss}
        >
          <CloseIcon />
        </button>
      </div>
      <div className={styles.title} title={n.summary}>
        {n.summary}
      </div>
      <button
        type="button"
        className={styles.joinBtn}
        onClick={onJoin}
        title={n.joinUrl}
      >
        <VideoIcon />
        <span>Join {providerLabel(n.provider)}</span>
      </button>
    </div>
  )
}

function providerLabel(p: MeetingNotification['provider']): string {
  return p === 'meet' ? 'Google Meet' : 'Zoom'
}

function formatCountdown(diffSec: number): string {
  if (diffSec <= 0) {
    const elapsed = Math.abs(diffSec)
    if (elapsed < 60) return 'Starting now'
    const m = Math.floor(elapsed / 60)
    return `Started ${m} min ago`
  }
  if (diffSec < 60) return `Starts in ${diffSec}s`
  const m = Math.floor(diffSec / 60)
  const s = diffSec % 60
  if (m < 2 && s !== 0) return `Starts in ${m}m ${s}s`
  return `Starts in ${m} min`
}

function CloseIcon(): JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path
        d="M3 3 L9 9 M9 3 L3 9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

function VideoIcon(): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="4" width="9" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10.5 7 L14.25 5 V11 L10.5 9 Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  )
}
