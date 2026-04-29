import { useEffect, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { EventColor } from '../../../shared/types'
import { dotColor } from '../utils/colors'
import { MiniCalendar } from './MiniCalendar'
import styles from './Sidebar.module.css'

export interface SidebarProps {
  selectedDate: DateTime
  onSelectDate: (d: DateTime) => void
  calendarName?: string
  calendarColor?: EventColor
  calendarVisible: boolean
  onToggleVisibility: () => void
  onRefresh: () => void
  refreshing: boolean
  lastSyncAt?: Date
  onOpenSettings?: () => void
  onOpenStats?: () => void
  weekStartsOn?: 0 | 1
}

function EyeIcon(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </svg>
  )
}

function EyeOffIcon(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3l10 10" />
      <path d="M6.5 4.1A7.2 7.2 0 0 1 8 4c4.1 0 6.5 4 6.5 4a12.2 12.2 0 0 1-2.1 2.6" />
      <path d="M11 11.4a7 7 0 0 1-3 .6C3.9 12 1.5 8 1.5 8a12.3 12.3 0 0 1 3-3.3" />
      <path d="M6.6 6.6a2 2 0 0 0 2.8 2.8" />
    </svg>
  )
}

function RefreshIcon(): JSX.Element {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 3v3.5H10.5" />
      <path d="M2 13V9.5h3.5" />
      <path d="M13.2 6.5A5.5 5.5 0 0 0 3.2 6" />
      <path d="M2.8 9.5a5.5 5.5 0 0 0 10 .5" />
    </svg>
  )
}

function SettingsIcon(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="1.8" />
      <path d="M12.8 9.6a1.2 1.2 0 0 0 .24 1.3l.04.04a1.4 1.4 0 1 1-2 2l-.04-.04a1.2 1.2 0 0 0-1.3-.24 1.2 1.2 0 0 0-.74 1.1V14a1.4 1.4 0 0 1-2.8 0v-.06a1.2 1.2 0 0 0-.78-1.1 1.2 1.2 0 0 0-1.3.24l-.04.04a1.4 1.4 0 1 1-2-2l.04-.04a1.2 1.2 0 0 0 .24-1.3 1.2 1.2 0 0 0-1.1-.74H2a1.4 1.4 0 0 1 0-2.8h.06a1.2 1.2 0 0 0 1.1-.78 1.2 1.2 0 0 0-.24-1.3l-.04-.04a1.4 1.4 0 1 1 2-2l.04.04a1.2 1.2 0 0 0 1.3.24h.04a1.2 1.2 0 0 0 .74-1.1V2a1.4 1.4 0 0 1 2.8 0v.06a1.2 1.2 0 0 0 .74 1.1 1.2 1.2 0 0 0 1.3-.24l.04-.04a1.4 1.4 0 1 1 2 2l-.04.04a1.2 1.2 0 0 0-.24 1.3v.04a1.2 1.2 0 0 0 1.1.74H14a1.4 1.4 0 0 1 0 2.8h-.06a1.2 1.2 0 0 0-1.1.74z" />
    </svg>
  )
}

function InsightsIcon(): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 13.5h11" />
      <rect x="3.5" y="8" width="2.5" height="5" rx="0.5" />
      <rect x="6.75" y="5" width="2.5" height="8" rx="0.5" />
      <rect x="10" y="2.5" width="2.5" height="10.5" rx="0.5" />
    </svg>
  )
}

/**
 * Formats the last sync time.
 *  - < 60s  → "Synced just now"
 *  - < 60m  → "Synced {n}m ago"
 *  - else   → "Synced at h:mm a"
 * Returns a fallback when no sync has happened yet.
 */
function formatSyncLabel(lastSyncAt: Date | undefined, nowMs: number): string {
  if (!lastSyncAt) return 'Not synced yet'
  const diffMs = nowMs - lastSyncAt.getTime()
  const diffSec = Math.max(0, Math.floor(diffMs / 1000))
  if (diffSec < 60) return 'Synced just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `Synced ${diffMin}m ago`
  return `Synced at ${DateTime.fromJSDate(lastSyncAt).toFormat('h:mm a')}`
}

export function Sidebar(props: SidebarProps): JSX.Element {
  const {
    selectedDate,
    onSelectDate,
    calendarName,
    calendarColor,
    calendarVisible,
    onToggleVisibility,
    onRefresh,
    refreshing,
    lastSyncAt,
    onOpenSettings,
    onOpenStats,
    weekStartsOn = 0
  } = props

  // Tick once a minute so "Synced Xm ago" stays fresh.
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  const displayName = calendarName ?? 'Calendar'
  const syncLabel = formatSyncLabel(lastSyncAt, nowMs)

  return (
    <aside className={styles.sidebar}>
      <div className={`${styles.dragRegion} drag`} aria-hidden="true" />

      <div className={styles.inner}>
        <div className={styles.workspace}>
          <span className={styles.workspaceName}>Calendar</span>
        </div>

        <div className={styles.miniCal}>
          <MiniCalendar
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            weekStartsOn={weekStartsOn}
          />
        </div>

        <div className={styles.sectionLabel}>My calendars</div>

        <ul className={styles.calendarList}>
          <li>
            <div className={styles.calendarRow}>
              <span
                className={`${styles.dot} ${!calendarVisible ? styles.dotHidden : ''}`}
                style={{
                  backgroundColor: calendarVisible ? dotColor(calendarColor) : 'transparent',
                  borderColor: dotColor(calendarColor)
                }}
                aria-hidden="true"
              />
              <span className={styles.calendarName} title={displayName}>
                {displayName}
              </span>
              <button
                type="button"
                className={`${styles.eyeBtn} no-drag`}
                onClick={onToggleVisibility}
                aria-label={calendarVisible ? 'Hide calendar' : 'Show calendar'}
                aria-pressed={!calendarVisible}
              >
                {calendarVisible ? <EyeIcon /> : <EyeOffIcon />}
              </button>
            </div>
          </li>
        </ul>

        <div className={styles.spacer} />

        <div className={styles.bottomRow}>
          <span className={styles.syncLabel}>{syncLabel}</span>
          <div className={styles.bottomActions}>
            {onOpenStats ? (
              <button
                type="button"
                className={`${styles.iconBtn} no-drag`}
                onClick={onOpenStats}
                aria-label="Open insights"
                title="Insights"
              >
                <InsightsIcon />
              </button>
            ) : null}
            {onOpenSettings ? (
              <button
                type="button"
                className={`${styles.iconBtn} no-drag`}
                onClick={onOpenSettings}
                aria-label="Open settings"
                title="Settings"
              >
                <SettingsIcon />
              </button>
            ) : null}
            <button
              type="button"
              className={`${styles.iconBtn} no-drag ${refreshing ? styles.spinning : ''}`}
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh calendar"
              title="Refresh"
            >
              <RefreshIcon />
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}
