import { useEffect, useMemo, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { CalendarEvent } from '../../../shared/types'
import {
  PERIOD_OPTIONS,
  classifyMeeting,
  computeMeetingStats,
  durationMinutes,
  formatMinutes,
  isMeeting,
  rangeForPeriod,
  type CollaboratorStat,
  type DayBucket,
  type HourBucket,
  type MeetingStats,
  type MeetingType,
  type RsvpBreakdown,
  type StatsPeriod,
  type TypeBreakdown,
  type WeekBucket
} from '../utils/stats'
import { eventStart, eventEnd } from '../utils/dates'
import { getPrefsSnapshot } from '../utils/prefsSnapshot'
import styles from './Stats.module.css'

export interface StatsProps {
  onClose: () => void
}

const DEFAULT_PERIOD: StatsPeriod = '30d'

/**
 * Full-page meeting insights overlay. Pulls events for the selected window
 * directly from the main process (cache-backed, no extra fetches), filters
 * down to actual meetings, and renders summary + breakdowns.
 */
export function Stats({ onClose }: StatsProps): JSX.Element {
  const [period, setPeriod] = useState<StatsPeriod>(DEFAULT_PERIOD)
  const [events, setEvents] = useState<CalendarEvent[] | null>(null)
  const [thisWeekEvents, setThisWeekEvents] = useState<CalendarEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState<DateTime>(() => DateTime.local())
  const userEmail = getPrefsSnapshot().userEmail

  // Esc closes the panel.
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

  // Refetch whenever the window changes. Pull a hair past `now` so the
  // selected day always has a chance to land in the [start,end] range and
  // we don't miss earlier-today events that already happened.
  useEffect(() => {
    let cancelled = false
    setEvents(null)
    setError(null)
    const { start, end } = rangeForPeriod(period, now)
    void window.calendar
      .getEvents({
        rangeStart: start.toUTC().toISO() ?? start.toISO()!,
        rangeEnd: end.toUTC().toISO() ?? end.toISO()!
      })
      .then((evts) => {
        if (cancelled) return
        setEvents(evts)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [period, now])

  const stats = useMemo<MeetingStats | null>(() => {
    if (!events) return null
    const { start, end } = rangeForPeriod(period, now)
    return computeMeetingStats(events, start, end, userEmail)
  }, [events, period, now, userEmail])

  // Independent fetch for the debug review table: the current week always.
  useEffect(() => {
    let cancelled = false
    const start = now.startOf('week') // luxon: Monday-anchored
    const end = start.plus({ weeks: 1 }).minus({ milliseconds: 1 })
    void window.calendar
      .getEvents({
        rangeStart: start.toUTC().toISO() ?? start.toISO()!,
        rangeEnd: end.toUTC().toISO() ?? end.toISO()!
      })
      .then((evts) => {
        if (cancelled) return
        setThisWeekEvents(evts)
      })
      .catch(() => {
        // Non-critical: the rest of the page still works without the debug table.
        if (cancelled) return
        setThisWeekEvents([])
      })
    return () => {
      cancelled = true
    }
  }, [now])

  return (
    <div className={styles.root} role="dialog" aria-modal="true" aria-label="Meeting insights">
      <div className={`${styles.dragRegion} drag`} aria-hidden="true" />
      <header className={`${styles.header} drag`}>
        <div className={styles.titleGroup}>
          <h1 className={styles.heading}>Insights</h1>
          <span className={styles.subheading}>
            {PERIOD_OPTIONS.find((p) => p.value === period)?.label ?? 'Meetings'}
          </span>
        </div>

        <div className={styles.spacer} />

        <div className={`${styles.periodGroup} no-drag`} role="tablist" aria-label="Time period">
          {PERIOD_OPTIONS.map((opt) => {
            const active = opt.value === period
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.periodPill} ${active ? styles.periodPillActive : ''}`}
                onClick={() => {
                  setPeriod(opt.value)
                  setNow(DateTime.local())
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          className={`${styles.closeBtn} no-drag`}
          onClick={onClose}
          aria-label="Close insights"
          title="Close (Esc)"
        >
          <svg
            width="16"
            height="16"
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
        {error && <div className={styles.errorState}>Couldn't load events: {error}</div>}
        {!error && !stats && <div className={styles.loadingState}>Loading insights…</div>}
        {!error && stats && totalKept(stats) === 0 && (
          <div className={styles.emptyState}>
            Nothing to show for this period. Try a longer window.
          </div>
        )}
        {!error && stats && totalKept(stats) > 0 && (
          <>
            <SummarySection stats={stats} />
            <MeetingTypesSection byType={stats.byType} />
            <WeeklyTrendSection weeks={stats.byWeek} />
            <ExternalsTrendSection weeks={stats.byWeek} />
            <div className={styles.twoCol}>
              <DayOfWeekSection days={stats.byDayOfWeek} />
              <HourSection hours={stats.byHour} />
            </div>
            <div className={styles.twoCol}>
              <CollaboratorsSection collaborators={stats.topCollaborators} />
              <RsvpSection rsvp={stats.rsvp} total={stats.summary.totalMeetings} />
            </div>
          </>
        )}
        {!error && thisWeekEvents && (
          <ThisWeekDebugSection events={thisWeekEvents} userEmail={userEmail} now={now} />
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

/** Count of all kept events including self-blocks; gates the loaded vs empty state. */
function totalKept(stats: MeetingStats): number {
  return stats.byType.self.count + stats.byType.internal.count + stats.byType.external.count
}

function SummarySection({ stats }: { stats: MeetingStats }): JSX.Element {
  const { summary } = stats
  return (
    <div className={styles.summaryGrid}>
      <Card
        label="Meetings"
        value={String(summary.totalMeetings)}
        sub={`(${formatPerWeekday(summary.avgMeetingsPerWeekday)} per weekday)`}
      />
      <Card
        label="Time in meetings"
        value={formatMinutes(summary.totalMinutes)}
        sub={`(${formatMinutes(Math.round(summary.avgMinutesPerWeekday))} per weekday)`}
      />
      <Card
        label="Busiest day"
        value={summary.busiestDayLabel ?? '—'}
        sub={
          summary.busiestDayLabel
            ? `(${formatMinutes(Math.round(summary.busiestDayAvgMinutes))} avg)`
            : 'no signal'
        }
      />
      <Card
        label="People"
        value={String(summary.uniqueCollaborators)}
        sub={`(${formatPerWeekday(summary.avgPeoplePerWeekday)} per weekday)`}
      />
    </div>
  )
}

/** Format a small count-per-weekday number: integer when round-ish, else 1 decimal. */
function formatPerWeekday(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (Math.abs(n - Math.round(n)) < 0.05) return String(Math.round(n))
  return n.toFixed(1)
}

function Card(props: { label: string; value: string; sub?: string }): JSX.Element {
  return (
    <div className={styles.card}>
      <span className={styles.cardLabel}>{props.label}</span>
      <span className={styles.cardValue} title={props.value}>
        {props.value}
      </span>
      {props.sub && <span className={styles.cardSub}>{props.sub}</span>}
    </div>
  )
}

const TYPE_META: ReadonlyArray<{
  key: keyof TypeBreakdown
  label: string
  description: string
  color: string
}> = [
  {
    key: 'self',
    label: 'Self-blocks',
    description: 'Time held only for you',
    color: 'var(--text-tertiary)'
  },
  {
    key: 'internal',
    label: 'Internal',
    description: 'Same email domain only',
    color: 'var(--event-blue-border)'
  },
  {
    key: 'external',
    label: 'External',
    description: 'At least one outside guest',
    color: 'var(--event-orange-border)'
  }
]

function MeetingTypesSection({ byType }: { byType: TypeBreakdown }): JSX.Element {
  const totalCount = byType.self.count + byType.internal.count + byType.external.count
  const totalMinutes = byType.self.minutes + byType.internal.minutes + byType.external.minutes
  const visible = TYPE_META.filter((t) => byType[t.key].count > 0)
  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>Meeting types</h2>
      <p className={styles.sectionDescription}>
        Self-blocks are time held only for you (no one else invited). Internal
        vs external is based on the email domains of other invitees.
      </p>
      {visible.length === 0 ? (
        <div className={styles.sectionEmpty}>
          Nothing to break down for this period.
        </div>
      ) : (
        <>
          <div className={styles.rsvpBar} role="img" aria-label="Meeting type breakdown">
            {visible.map((t) => (
              <div
                key={t.key}
                className={styles.rsvpSeg}
                style={{
                  width: `${(byType[t.key].minutes / Math.max(1, totalMinutes)) * 100}%`,
                  background: t.color
                }}
                title={`${t.label}: ${byType[t.key].count} (${formatMinutes(byType[t.key].minutes)})`}
              />
            ))}
          </div>
          <div className={styles.typeGrid}>
            {TYPE_META.map((t) => {
              const bucket = byType[t.key]
              const pct = totalCount > 0 ? Math.round((bucket.count / totalCount) * 100) : 0
              const noun = t.key === 'self' ? 'self-block' : 'meeting'
              return (
                <div className={styles.typeCard} key={t.key}>
                  <span className={styles.typeDot} style={{ background: t.color }} />
                  <div className={styles.typeBody}>
                    <span className={styles.typeLabel}>{t.label}</span>
                    <span className={styles.typeDesc}>{t.description}</span>
                    <span className={styles.typeStat}>
                      {bucket.count} {bucket.count === 1 ? noun : `${noun}s`}
                      {' · '}
                      {formatMinutes(bucket.minutes)}
                      {bucket.count > 0 && totalCount > 0 && ` · ${pct}%`}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/** Charts only show internal/external — self-blocks are excluded from those aggregates. */
const CHART_TYPE_META = TYPE_META.filter((t) => t.key !== 'self')

function TypeLegend(): JSX.Element {
  return (
    <div className={styles.typeLegend} aria-hidden="true">
      {CHART_TYPE_META.map((t) => (
        <div className={styles.typeLegendItem} key={t.key}>
          <span className={styles.typeLegendDot} style={{ background: t.color }} />
          <span>{t.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * Render a single column as a vertical stack of self/internal/external segments
 * sized proportionally to a shared maximum. The whole column is positioned at
 * `(value / max) * 100%` of the available height; segments inside divide that
 * height by their share of the column's total. An optional `valueLabel` sits
 * just above the top of the bar so the user can read the amount without hovering.
 */
function StackedBar({
  byType,
  total,
  max,
  title,
  valueLabel
}: {
  byType: TypeBreakdown
  total: number
  max: number
  title: string
  valueLabel?: string
}): JSX.Element {
  const heightPct = max > 0 ? (total / max) * 100 : 0
  const renderedHeight = Math.max(total === 0 ? 2 : 4, heightPct)
  return (
    <>
      {valueLabel && total > 0 && (
        <span className={styles.barValue} style={{ bottom: `${renderedHeight}%` }}>
          {valueLabel}
        </span>
      )}
      <div
        className={`${styles.bar} ${styles.barStack} ${total === 0 ? styles.barEmpty : ''}`}
        style={{ height: `${renderedHeight}%` }}
        title={title}
      >
        {total > 0 &&
          CHART_TYPE_META.map((t) => {
            const seg = byType[t.key].minutes
            if (seg === 0) return null
            return (
              <div
                key={t.key}
                className={styles.barSeg}
                style={{
                  flexBasis: `${(seg / total) * 100}%`,
                  background: t.color
                }}
              />
            )
          })}
      </div>
    </>
  )
}

/** Compact "Xh" / "Xm" label for time-amount bars. Returns undefined for zero. */
function formatHoursLabel(min: number): string | undefined {
  if (min <= 0) return undefined
  if (min < 60) return `${min}m`
  return `${Math.round(min / 60)}h`
}

function WeeklyTrendSection({ weeks }: { weeks: WeekBucket[] }): JSX.Element {
  const max = Math.max(1, ...weeks.map((w) => w.minutes))
  // For very long windows, sample down so labels don't smear together.
  const stride = Math.max(1, Math.ceil(weeks.length / 24))
  return (
    <div className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Time in meetings per week</h2>
        <TypeLegend />
      </div>
      <p className={styles.sectionDescription}>
        Each bar is a Monday-anchored week, stacked by meeting type.
      </p>
      <div className={`${styles.barChart} ${styles.barChartTall}`} aria-hidden="true">
        {weeks.map((w) => (
          <div className={styles.barCol} key={w.weekStart}>
            <div className={styles.barWrap}>
              <StackedBar
                byType={w.byType}
                total={w.minutes}
                max={max}
                title={`${w.shortLabel}: ${w.count} meetings — ${formatTypeBreakdown(w.byType)}`}
                valueLabel={formatHoursLabel(w.minutes)}
              />
            </div>
          </div>
        ))}
      </div>
      <div className={styles.barAxis}>
        {weeks.map((w, i) => (
          <span className={styles.barAxisLabel} key={w.weekStart}>
            {i % stride === 0 ? w.shortLabel : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

function DayOfWeekSection({ days }: { days: DayBucket[] }): JSX.Element {
  const max = Math.max(1, ...days.map((d) => d.minutes))
  return (
    <div className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>By day of week</h2>
        <TypeLegend />
      </div>
      <p className={styles.sectionDescription}>
        Total meeting time across each weekday, stacked by type.
      </p>
      <div className={styles.barChart} aria-hidden="true">
        {days.map((d) => (
          <div className={styles.barCol} key={d.weekday}>
            <div className={styles.barWrap}>
              <StackedBar
                byType={d.byType}
                total={d.minutes}
                max={max}
                title={`${d.label}: ${d.count} meetings — ${formatTypeBreakdown(d.byType)}`}
                valueLabel={formatHoursLabel(d.minutes)}
              />
            </div>
          </div>
        ))}
      </div>
      <div className={styles.barAxis}>
        {days.map((d) => (
          <span className={styles.barAxisLabel} key={d.weekday}>
            {d.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function ExternalsTrendSection({ weeks }: { weeks: WeekBucket[] }): JSX.Element {
  const max = Math.max(1, ...weeks.map((w) => w.uniqueExternals))
  const totalUnique = weeks.reduce((acc, w) => acc + w.uniqueExternals, 0)
  const stride = Math.max(1, Math.ceil(weeks.length / 24))
  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>Unique external collaborators per week</h2>
      <p className={styles.sectionDescription}>
        Distinct off-domain email addresses on any meeting invite that week. Set
        your email in Settings if these all read 0.
      </p>
      <div className={`${styles.barChart} ${styles.barChartTall}`} aria-hidden="true">
        {weeks.map((w) => {
          const value = w.uniqueExternals
          const heightPct = max > 0 ? (value / max) * 100 : 0
          const rendered = Math.max(value === 0 ? 2 : 4, heightPct)
          return (
            <div className={styles.barCol} key={w.weekStart}>
              <div className={styles.barWrap}>
                {value > 0 && (
                  <span className={styles.barValue} style={{ bottom: `${rendered}%` }}>
                    {value}
                  </span>
                )}
                <div
                  className={`${styles.bar} ${styles.barExt} ${value === 0 ? styles.barEmpty : ''}`}
                  style={{ height: `${rendered}%` }}
                  title={`${w.shortLabel}: ${value} unique external${value === 1 ? '' : 's'}`}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div className={styles.barAxis}>
        {weeks.map((w, i) => (
          <span className={styles.barAxisLabel} key={w.weekStart}>
            {i % stride === 0 ? w.shortLabel : ''}
          </span>
        ))}
      </div>
      {totalUnique === 0 && (
        <div className={styles.sectionEmpty}>
          No off-domain attendees seen in this period.
        </div>
      )}
    </div>
  )
}

/** Build "1h 30m internal · 0m external" tooltip text (charts hide self-blocks). */
function formatTypeBreakdown(byType: TypeBreakdown): string {
  return CHART_TYPE_META.map(
    (t) => `${formatMinutes(byType[t.key].minutes)} ${t.label.toLowerCase()}`
  ).join(' · ')
}

function HourSection({ hours }: { hours: HourBucket[] }): JSX.Element {
  const max = Math.max(1, ...hours.map((h) => h.count))
  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>By hour of day</h2>
      <p className={styles.sectionDescription}>
        When meetings tend to start (your local time).
      </p>
      <div className={styles.hourStrip} aria-hidden="true">
        {hours.map((h) => {
          const intensity = h.count === 0 ? 0.08 : 0.25 + (h.count / max) * 0.75
          return (
            <div
              className={styles.hourCell}
              key={h.hour}
              style={{ opacity: intensity }}
              title={`${formatHourLabel(h.hour)}: ${h.count} meetings`}
            />
          )
        })}
      </div>
      <div className={styles.hourAxis}>
        {hours.map((h) => (
          <span
            key={h.hour}
            className={`${styles.hourAxisLabel} ${
              h.hour % 3 === 0 ? '' : styles.hourAxisDim
            }`}
          >
            {formatHourLabel(h.hour)}
          </span>
        ))}
      </div>
    </div>
  )
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12a'
  if (hour === 12) return '12p'
  return hour < 12 ? `${hour}a` : `${hour - 12}p`
}

function CollaboratorsSection({
  collaborators
}: {
  collaborators: CollaboratorStat[]
}): JSX.Element {
  if (collaborators.length === 0) {
    return (
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Top external collaborators</h2>
        <div className={styles.sectionEmpty}>
          No external attendee info on these meetings.
        </div>
      </div>
    )
  }
  const max = collaborators[0]?.minutes ?? 1
  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>Top external collaborators</h2>
      <p className={styles.sectionDescription}>
        Outside people you spent the most time with in meetings.
      </p>
      <ul className={styles.collabList}>
        {collaborators.map((c) => {
          const display = c.name?.trim() || c.email
          const pct = max > 0 ? Math.max(2, (c.minutes / max) * 100) : 0
          return (
            <li key={c.email}>
              <div className={styles.collabRow}>
                <span className={styles.avatar} aria-hidden="true">
                  {initials(display)}
                </span>
                <div className={styles.collabMain}>
                  <span className={styles.collabName} title={display}>
                    {display}
                  </span>
                  {display !== c.email && (
                    <span className={styles.collabEmail} title={c.email}>
                      {c.email}
                    </span>
                  )}
                </div>
                <span className={styles.collabStat}>
                  {c.count}× · {formatMinutes(c.minutes)}
                </span>
              </div>
              <div className={styles.collabBarTrack} aria-hidden="true">
                <div className={styles.collabBarFill} style={{ width: `${pct}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function initials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const atIndex = trimmed.indexOf('@')
  const base = atIndex > 0 ? trimmed.slice(0, atIndex) : trimmed
  const parts = base.split(/[\s.\-_]+/).filter(Boolean)
  if (parts.length === 0) return base.charAt(0).toUpperCase()
  if (parts.length === 1) return parts[0]!.charAt(0).toUpperCase()
  return (parts[0]!.charAt(0) + parts[parts.length - 1]!.charAt(0)).toUpperCase()
}

// ---------------------------------------------------------------------------
// Debug — this week's events with their classification
// ---------------------------------------------------------------------------

interface DebugRow {
  uid: string
  whenLabel: string
  startSort: number
  summary: string
  durationMin: number
  attendeeCount: number
  domains: string
  meeting: boolean
  type: MeetingType | '—'
  reason: string
}

function ThisWeekDebugSection({
  events,
  userEmail,
  now
}: {
  events: CalendarEvent[]
  userEmail: string | null
  now: DateTime
}): JSX.Element {
  const weekStart = now.startOf('week') // Monday-anchored
  const weekEnd = weekStart.plus({ weeks: 1 })

  const rows: DebugRow[] = events
    .filter((e) => {
      const s = eventStart(e)
      return s >= weekStart && s < weekEnd
    })
    .map<DebugRow>((e) => {
      const s = eventStart(e)
      const en = eventEnd(e)
      const others = (e.attendees ?? []).filter(
        (a) => a.email && a.email.toLowerCase() !== (userEmail?.toLowerCase() ?? '')
      )
      const domainSet = new Set<string>()
      for (const a of e.attendees ?? []) {
        const at = a.email?.indexOf('@') ?? -1
        if (a.email && at > 0) domainSet.add(a.email.slice(at + 1).toLowerCase())
      }
      const orgAt = e.organizer?.email?.indexOf('@') ?? -1
      if (e.organizer?.email && orgAt > 0) {
        domainSet.add(e.organizer.email.slice(orgAt + 1).toLowerCase())
      }
      const meeting = isMeeting(e, userEmail)
      const type: MeetingType | '—' = meeting ? classifyMeeting(e, userEmail) : '—'
      const reason = describeFilter(e, userEmail, meeting)
      const whenLabel = e.allDay
        ? `${s.toFormat('ccc LLL d')} (all-day)`
        : `${s.toFormat('ccc LLL d, h:mm a')} – ${en.toFormat('h:mm a')}`
      return {
        uid: `${e.uid}|${e.start}`,
        whenLabel,
        startSort: s.toMillis(),
        summary: e.summary || '(No title)',
        durationMin: durationMinutes(e),
        attendeeCount: others.length,
        domains: Array.from(domainSet).sort().join(', '),
        meeting,
        type,
        reason
      }
    })
    .sort((a, b) => a.startSort - b.startSort)

  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>
        This week — classification review (debug)
      </h2>
      <p className={styles.sectionDescription}>
        Mon {weekStart.toFormat('LLL d')} – Sun {weekStart.plus({ days: 6 }).toFormat('LLL d')}
        {' · '}
        {rows.length} event{rows.length === 1 ? '' : 's'} on calendar.
      </p>
      {rows.length === 0 ? (
        <div className={styles.sectionEmpty}>No events scheduled this week.</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.debugTable}>
            <thead>
              <tr>
                <th>When</th>
                <th>Title</th>
                <th>Dur</th>
                <th>Others</th>
                <th>Domains</th>
                <th>Counted?</th>
                <th>Type</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.uid} className={r.meeting ? '' : styles.debugRowSkipped}>
                  <td className={styles.debugWhen}>{r.whenLabel}</td>
                  <td className={styles.debugTitle} title={r.summary}>
                    {r.summary}
                  </td>
                  <td className={styles.debugNum}>{formatMinutes(r.durationMin)}</td>
                  <td className={styles.debugNum}>{r.attendeeCount}</td>
                  <td className={styles.debugDomains} title={r.domains}>
                    {r.domains || '—'}
                  </td>
                  <td>
                    {r.meeting ? (
                      <span className={styles.debugBadgeYes}>yes</span>
                    ) : (
                      <span className={styles.debugBadgeNo}>no</span>
                    )}
                  </td>
                  <td>
                    {r.type !== '—' && (
                      <span
                        className={styles.debugType}
                        style={{ background: typeColor(r.type) }}
                      >
                        {r.type}
                      </span>
                    )}
                    {r.type === '—' && <span className={styles.debugType}>—</span>}
                  </td>
                  <td className={styles.debugReason}>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function typeColor(t: MeetingType): string {
  return TYPE_META.find((m) => m.key === t)?.color ?? 'var(--text-tertiary)'
}

/** Human-readable note on why an event was kept or dropped from meeting stats. */
function describeFilter(
  event: CalendarEvent,
  userEmail: string | null,
  meeting: boolean
): string {
  if (event.allDay) return 'all-day'
  const attendees = event.attendees ?? []
  const lowerSelf = userEmail?.trim().toLowerCase() ?? ''
  const userAttendee = lowerSelf
    ? attendees.find((a) => a.email?.toLowerCase() === lowerSelf)
    : undefined
  if (userAttendee?.status === 'declined') return 'you declined'
  if (!meeting) return 'skipped'
  if (attendees.length === 0) return 'no attendees → self-block'
  if (attendees.length === 1 && userAttendee) return 'only you invited → self-block'
  return `${attendees.length} attendee${attendees.length === 1 ? '' : 's'}`
}

function RsvpSection({
  rsvp,
  total
}: {
  rsvp: RsvpBreakdown
  total: number
}): JSX.Element {
  const segments: { key: keyof RsvpBreakdown; label: string; color: string; count: number }[] = [
    { key: 'accepted', label: 'Going', color: 'var(--event-green-border)', count: rsvp.accepted },
    {
      key: 'tentative',
      label: 'Maybe',
      color: 'var(--event-yellow-border)',
      count: rsvp.tentative
    },
    {
      key: 'needsAction',
      label: 'No response',
      color: 'var(--event-blue-border)',
      count: rsvp.needsAction
    },
    {
      key: 'declined',
      label: 'Declined',
      color: 'var(--event-red-border)',
      count: rsvp.declined
    },
    {
      key: 'unknown',
      label: 'Unknown',
      color: 'var(--text-tertiary)',
      count: rsvp.unknown
    }
  ]
  const visibleSegments = segments.filter((s) => s.count > 0)

  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>Your RSVPs</h2>
      <p className={styles.sectionDescription}>
        How you responded across these meetings.
      </p>
      {visibleSegments.length === 0 ? (
        <div className={styles.sectionEmpty}>
          Add your email in Settings to see your RSVP breakdown.
        </div>
      ) : (
        <>
          <div
            className={styles.rsvpBar}
            role="img"
            aria-label="RSVP breakdown"
          >
            {visibleSegments.map((s) => (
              <div
                key={s.key}
                className={styles.rsvpSeg}
                style={{
                  width: `${(s.count / total) * 100}%`,
                  background: s.color
                }}
                title={`${s.label}: ${s.count}`}
              />
            ))}
          </div>
          <div className={styles.rsvpLegend}>
            {segments.map((s) => (
              <div className={styles.rsvpLegendRow} key={s.key}>
                <span className={styles.rsvpDot} style={{ background: s.color }} />
                <span className={styles.rsvpLegendLabel}>{s.label}</span>
                <span className={styles.rsvpLegendValue}>{s.count}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
