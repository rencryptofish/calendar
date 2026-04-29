import type { JSX } from 'react'
import type { View } from '../../../shared/types'
import styles from './Toolbar.module.css'

export interface ToolbarProps {
  title: string
  onToday: () => void
  onPrev: () => void
  onNext: () => void
  view: View
  onViewChange: (v: View) => void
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

const VIEWS: { value: View; label: string; shortcut: string }[] = [
  { value: 'day', label: 'Day', shortcut: 'd' },
  { value: 'week', label: 'Week', shortcut: 'w' },
  { value: 'month', label: 'Month', shortcut: 'm' }
]

export function Toolbar(props: ToolbarProps): JSX.Element {
  const { title, onToday, onPrev, onNext, view, onViewChange } = props

  return (
    <header className={`${styles.toolbar} drag`}>
      <div className={styles.left}>
        <button
          type="button"
          className={`${styles.todayBtn} no-drag`}
          onClick={onToday}
          aria-label="Today"
          aria-keyshortcuts="t"
        >
          Today <span className={styles.shortcut}>(t)</span>
        </button>
        <div className={styles.navGroup}>
          <button
            type="button"
            className={`${styles.navBtn} no-drag`}
            onClick={onPrev}
            aria-label="Previous"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className={`${styles.navBtn} no-drag`}
            onClick={onNext}
            aria-label="Next"
          >
            <ChevronRight />
          </button>
        </div>
        <h1 className={styles.title}>{title}</h1>
      </div>

      <div className={styles.spacer} />

      <div className={`${styles.viewSwitcher} no-drag`} role="tablist" aria-label="Calendar view">
        {VIEWS.map((v) => {
          const active = v.value === view
          return (
            <button
              key={v.value}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={v.label}
              aria-keyshortcuts={v.shortcut}
              className={`${styles.pill} ${active ? styles.pillActive : ''}`}
              onClick={() => onViewChange(v.value)}
            >
              {v.label} <span className={styles.shortcut}>({v.shortcut})</span>
            </button>
          )
        })}
      </div>
    </header>
  )
}
