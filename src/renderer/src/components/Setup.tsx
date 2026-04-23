import { useCallback, useMemo, useState, type FormEvent, type JSX } from 'react'
import type { CalendarConfig, EventColor } from '../../../shared/types'
import { EVENT_COLORS } from '../utils/colors'
import styles from './Setup.module.css'

export interface SetupProps {
  initialConfig?: CalendarConfig | null
  onSubmit: (cfg: CalendarConfig) => Promise<void> | void
  onCancel?: () => void
}

const ICS_PREFIX = 'https://calendar.google.com/calendar/ical/'
const ICS_SUFFIX = '/basic.ics'

function validateIcsUrl(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return 'Please paste your secret iCal URL.'
  if (!trimmed.startsWith(ICS_PREFIX)) {
    return 'URL must start with https://calendar.google.com/calendar/ical/'
  }
  if (!trimmed.endsWith(ICS_SUFFIX)) {
    return 'URL must end with /basic.ics'
  }
  return null
}

function CaretIcon({ open }: { open: boolean }): JSX.Element {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
        transition: 'transform 120ms ease'
      }}
    >
      <polyline points="6 3 11 8 6 13" />
    </svg>
  )
}

function WarningIcon(): JSX.Element {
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
      <path d="M8 1.5L15 14H1L8 1.5z" />
      <path d="M8 6v3.5" />
      <circle cx="8" cy="11.5" r="0.6" fill="currentColor" />
    </svg>
  )
}

export function Setup(props: SetupProps): JSX.Element {
  const { initialConfig, onSubmit, onCancel } = props

  const [url, setUrl] = useState<string>(initialConfig?.icsUrl ?? '')
  const [name, setName] = useState<string>(initialConfig?.calendarName ?? '')
  const [color, setColor] = useState<EventColor>(initialConfig?.color ?? 'blue')
  const [touched, setTouched] = useState<boolean>(false)
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [helpOpen, setHelpOpen] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const validationError = useMemo(() => validateIcsUrl(url), [url])
  const showValidationError = touched && validationError !== null
  const isValid = validationError === null
  const canSubmit = isValid && !submitting

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>): Promise<void> => {
      e.preventDefault()
      setTouched(true)
      if (!isValid) return
      setSubmitting(true)
      setError(null)
      try {
        await onSubmit({
          icsUrl: url.trim(),
          calendarName: name.trim() || undefined,
          color
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to connect. Please try again.')
      } finally {
        setSubmitting(false)
      }
    },
    [isValid, url, name, color, onSubmit]
  )

  return (
    <div className={styles.root}>
      <div className={`${styles.dragRegion} drag`} aria-hidden="true" />

      <div className={styles.cardWrap}>
        <div className={styles.card}>
          <h1 className={styles.heading}>Connect your Google Calendar</h1>
          <p className={styles.subhead}>
            Paste the secret iCal address from your calendar&apos;s settings.
          </p>

          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            <div className={styles.field}>
              <label htmlFor="setup-ics-url" className={styles.label}>
                Secret iCal URL
              </label>
              <input
                id="setup-ics-url"
                type="url"
                className={`${styles.input} ${showValidationError ? styles.inputInvalid : ''}`}
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  if (!touched) setTouched(true)
                }}
                onBlur={() => setTouched(true)}
                placeholder="https://calendar.google.com/calendar/ical/.../private-.../basic.ics"
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
              />
              {showValidationError && (
                <div className={styles.fieldError}>{validationError}</div>
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor="setup-cal-name" className={styles.label}>
                Calendar name
              </label>
              <input
                id="setup-cal-name"
                type="text"
                className={styles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My calendar"
                autoComplete="off"
                disabled={submitting}
              />
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Color</span>
              <div className={styles.swatches} role="radiogroup" aria-label="Calendar color">
                {EVENT_COLORS.map((c) => {
                  const selected = c === color
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={c}
                      className={`${styles.swatch} ${selected ? styles.swatchSelected : ''}`}
                      style={{ backgroundColor: `var(--event-${c}-border)` }}
                      onClick={() => setColor(c)}
                      disabled={submitting}
                    />
                  )
                })}
              </div>
            </div>

            <div className={styles.help}>
              <button
                type="button"
                className={styles.helpToggle}
                onClick={() => setHelpOpen((v) => !v)}
                aria-expanded={helpOpen}
              >
                <CaretIcon open={helpOpen} />
                <span>How do I find this URL?</span>
              </button>
              {helpOpen && (
                <div className={styles.helpBody}>
                  <ol className={styles.steps}>
                    <li>Open Google Calendar</li>
                    <li>
                      Hover the calendar name → click the <strong>⋮</strong> menu →{' '}
                      <strong>Settings and sharing</strong>
                    </li>
                    <li>
                      Scroll to <strong>Integrate calendar</strong>
                    </li>
                    <li>
                      Copy <strong>Secret address in iCal format</strong>
                    </li>
                    <li>Paste it above</li>
                  </ol>
                  <div className={styles.warning}>
                    <span className={styles.warningIcon} aria-hidden="true">
                      <WarningIcon />
                    </span>
                    <span>
                      Anyone with this URL can read your calendar. Treat it like a password.
                      If it leaks, reset it in Google Calendar settings.
                    </span>
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className={styles.submitError} role="alert">
                {error}
              </div>
            )}

            <div className={styles.actions}>
              {onCancel && (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={onCancel}
                  disabled={submitting}
                >
                  Back
                </button>
              )}
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={!canSubmit}
              >
                {submitting ? 'Connecting…' : 'Connect'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
