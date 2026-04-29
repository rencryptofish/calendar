import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import type {
  Preferences,
  ThemeMode,
  TimeFormat,
  View,
  WeekStartDay
} from '../../../shared/types'
import styles from './Settings.module.css'

export interface SettingsProps {
  /** The currently saved preferences (used to seed local form state). */
  prefs: Preferences
  /** Currently configured iCal URL, displayed masked in the Calendar source row. */
  icsUrl?: string
  /** Close the panel without saving. Bound to Cancel button and Esc. */
  onClose: () => void
  /** Switch to the existing Setup form so the user can change calendar source. */
  onChangeSource: () => void
}

/**
 * Render an iCal URL with the long secret token in the middle replaced by an
 * ellipsis, e.g. `https://calendar.google.com/calendar/ical/.../basic.ics`.
 * Returns the original string if it doesn't match the Google prefix.
 */
function maskIcsUrl(url: string | undefined): string {
  if (!url) return ''
  const PREFIX = 'https://calendar.google.com/calendar/ical/'
  const SUFFIX = '/basic.ics'
  if (!url.startsWith(PREFIX) || !url.endsWith(SUFFIX)) return url
  return `${PREFIX}…${SUFFIX}`
}

interface SegmentOption<T extends string> {
  value: T
  label: string
}

interface SegmentedProps<T extends string> {
  ariaLabel: string
  value: T
  options: ReadonlyArray<SegmentOption<T>>
  onChange: (next: T) => void
}

function Segmented<T extends string>(props: SegmentedProps<T>): JSX.Element {
  const { ariaLabel, value, options, onChange } = props
  return (
    <div className={styles.segmented} role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => {
        const selected = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`${styles.segment} ${selected ? styles.segmentActive : ''} no-drag`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

const THEME_OPTIONS: ReadonlyArray<SegmentOption<ThemeMode>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

const TIME_FORMAT_OPTIONS: ReadonlyArray<SegmentOption<TimeFormat>> = [
  { value: '12h', label: '12-hour' },
  { value: '24h', label: '24-hour' }
]

const WEEK_START_OPTIONS: ReadonlyArray<SegmentOption<WeekStartDay>> = [
  { value: 'sunday', label: 'Sunday' },
  { value: 'monday', label: 'Monday' }
]

const DEFAULT_VIEW_OPTIONS: ReadonlyArray<SegmentOption<View>> = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' }
]

export function Settings(props: SettingsProps): JSX.Element {
  const { prefs, icsUrl, onClose, onChangeSource } = props

  // Local form state — only persisted on Save.
  const [theme, setTheme] = useState<ThemeMode>(prefs.theme)
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(prefs.timeFormat)
  const [weekStartDay, setWeekStartDay] = useState<WeekStartDay>(prefs.weekStartDay)
  const [defaultView, setDefaultView] = useState<View>(prefs.defaultView)
  const [autoLaunch, setAutoLaunch] = useState<boolean>(prefs.autoLaunch)
  const [emailInput, setEmailInput] = useState<string>(prefs.userEmail ?? '')
  const [saving, setSaving] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  // Esc closes (cancel without saving).
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [onClose])

  const maskedUrl = useMemo(() => maskIcsUrl(icsUrl), [icsUrl])

  const handleSave = useCallback(async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const trimmedEmail = emailInput.trim()
      const next: Preferences = {
        theme,
        timeFormat,
        weekStartDay,
        defaultView,
        autoLaunch,
        userEmail: trimmedEmail.length === 0 ? null : trimmedEmail
      }
      await window.preferences.set(next)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.')
    } finally {
      setSaving(false)
    }
  }, [theme, timeFormat, weekStartDay, defaultView, autoLaunch, emailInput, onClose])

  return (
    <div className={styles.root} role="dialog" aria-modal="true" aria-label="Settings">
      <div className={`${styles.dragRegion} drag`} aria-hidden="true" />
      <div
        className={styles.scrim}
        onClick={onClose}
        aria-hidden="true"
      />

      <div className={`${styles.panel} no-drag`} role="document">
        <header className={styles.header}>
          <h1 className={styles.heading}>Settings</h1>
          <button
            type="button"
            className={`${styles.closeBtn} no-drag`}
            onClick={onClose}
            aria-label="Close settings"
            title="Close"
          >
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
              <path d="M3.5 3.5l9 9" />
              <path d="M12.5 3.5l-9 9" />
            </svg>
          </button>
        </header>

        <div className={styles.body}>
          {/* ---- Appearance ---- */}
          <section className={styles.section}>
            <h2 className={styles.sectionHeading}>Appearance</h2>

            <div className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>Theme</span>
              </div>
              <div className={styles.rowControl}>
                <Segmented
                  ariaLabel="Theme"
                  value={theme}
                  options={THEME_OPTIONS}
                  onChange={setTheme}
                />
              </div>
            </div>

            <div className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>Time format</span>
              </div>
              <div className={styles.rowControl}>
                <Segmented
                  ariaLabel="Time format"
                  value={timeFormat}
                  options={TIME_FORMAT_OPTIONS}
                  onChange={setTimeFormat}
                />
              </div>
            </div>

            <div className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>Week starts on</span>
              </div>
              <div className={styles.rowControl}>
                <Segmented
                  ariaLabel="Week starts on"
                  value={weekStartDay}
                  options={WEEK_START_OPTIONS}
                  onChange={setWeekStartDay}
                />
              </div>
            </div>
          </section>

          {/* ---- Behavior ---- */}
          <section className={styles.section}>
            <h2 className={styles.sectionHeading}>Behavior</h2>

            <div className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>Default view</span>
              </div>
              <div className={styles.rowControl}>
                <Segmented
                  ariaLabel="Default view"
                  value={defaultView}
                  options={DEFAULT_VIEW_OPTIONS}
                  onChange={setDefaultView}
                />
              </div>
            </div>

            <div className={styles.row}>
              <div className={styles.rowMain}>
                <label htmlFor="settings-autolaunch" className={styles.rowLabel}>
                  Auto-launch on login
                </label>
                <span className={styles.rowHelp}>
                  Open this app when you sign in to your computer.
                </span>
              </div>
              <div className={styles.rowControl}>
                <label className={styles.toggle}>
                  <input
                    id="settings-autolaunch"
                    type="checkbox"
                    className={`${styles.toggleInput} no-drag`}
                    checked={autoLaunch}
                    onChange={(e) => setAutoLaunch(e.target.checked)}
                  />
                  <span className={styles.toggleTrack} aria-hidden="true">
                    <span className={styles.toggleThumb} />
                  </span>
                </label>
              </div>
            </div>
          </section>

          {/* ---- You ---- */}
          <section className={styles.section}>
            <h2 className={styles.sectionHeading}>You</h2>

            {prefs.userEmail === null && (
              <div className={styles.emailHint} role="note">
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
                  className={styles.emailHintIcon}
                >
                  <circle cx="8" cy="8" r="6.5" />
                  <path d="M8 7.25v3.75" />
                  <circle cx="8" cy="5.25" r="0.6" fill="currentColor" />
                </svg>
                <span>
                  Add your email to highlight your RSVP status (going, maybe, declined) on event invitations.
                </span>
              </div>
            )}

            <div className={styles.fieldBlock}>
              <label htmlFor="settings-email" className={styles.fieldLabel}>
                Email
              </label>
              <input
                id="settings-email"
                type="email"
                className={`${styles.input} no-drag`}
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                autoComplete="off"
                spellCheck={false}
              />
              <span className={styles.fieldHelp}>
                Matched against attendee email in your calendar feed.
              </span>
            </div>
          </section>

          {/* ---- Calendar source ---- */}
          <section className={styles.section}>
            <h2 className={styles.sectionHeading}>Calendar source</h2>

            <div className={styles.sourceBlock}>
              <span className={styles.sourceUrl} title={icsUrl ?? ''}>
                {maskedUrl || 'No calendar configured'}
              </span>
              <button
                type="button"
                className={`${styles.btnSecondary} no-drag`}
                onClick={onChangeSource}
              >
                Change calendar source
              </button>
            </div>
          </section>

          {error && (
            <div className={styles.submitError} role="alert">
              {error}
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={`${styles.btnSecondary} no-drag`}
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btnPrimary} no-drag`}
            onClick={() => {
              void handleSave()
            }}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </div>
    </div>
  )
}
