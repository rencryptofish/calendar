import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { DateTime } from 'luxon'
import type { CalendarConfig, CalendarEvent, Preferences, View } from '../../shared/types'
import { DEFAULT_PREFERENCES } from '../../shared/types'
import { Sidebar } from './components/Sidebar'
import { Toolbar } from './components/Toolbar'
import { WeekView } from './components/WeekView'
import { DayView } from './components/DayView'
import { MonthView } from './components/MonthView'
import { Setup } from './components/Setup'
import { Settings } from './components/Settings'
import { Stats } from './components/Stats'
import { EventDetails } from './components/EventDetails'
import { formatTitle, navigate, rangeForView } from './utils/dates'
import { setPrefsSnapshot } from './utils/prefsSnapshot'
import styles from './App.module.css'

const REFRESH_INTERVAL_MS = 5 * 60 * 1000

type ConfigState = 'loading' | 'missing' | CalendarConfig
type ErrorBannerState = {
  title: string
  message: string
}

function isConfig(s: ConfigState): s is CalendarConfig {
  return typeof s === 'object' && s !== null
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function App(): JSX.Element {
  const [configState, setConfigState] = useState<ConfigState>('loading')
  const [anchor, setAnchor] = useState<DateTime>(() => DateTime.local())
  const [view, setView] = useState<View>('week')
  const [daysInWeek, setDaysInWeek] = useState<number>(7)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState<Date | undefined>()
  const [calendarVisible, setCalendarVisible] = useState(true)
  const [error, setError] = useState<ErrorBannerState | null>(null)
  const [editingConfig, setEditingConfig] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES)

  /**
   * Tracks whether we've already synced the view from `prefs.defaultView` on
   * the initial prefs load. Once the user picks a view manually (via keyboard
   * or toolbar), subsequent prefs.onChange events should not stomp on that.
   */
  const appliedDefaultViewRef = useRef<boolean>(false)
  const fetchSeqRef = useRef<number>(0)

  const closeDetails = useCallback(() => setSelectedEvent(null), [])

  /** Manual view change — also locks out future "apply defaultView" syncs. */
  const handleViewChange = useCallback((next: View) => {
    setView(next)
    appliedDefaultViewRef.current = true
  }, [])

  useEffect(() => {
    window.calendar.getConfig().then(cfg => {
      setConfigState(cfg ?? 'missing')
    })
  }, [])

  // Load prefs once and subscribe to live updates from main.
  useEffect(() => {
    let mounted = true
    window.preferences.get().then(p => {
      if (!mounted) return
      setPrefs(p)
      setPrefsSnapshot(p)
      // First-time load: apply the user's chosen default view if they haven't
      // already navigated away. After this point the user's view selection wins.
      if (!appliedDefaultViewRef.current) {
        setView(p.defaultView)
        appliedDefaultViewRef.current = true
      }
    })
    const unsubscribe = window.preferences.onChange(p => {
      setPrefs(p)
      setPrefsSnapshot(p)
    })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  // Theme: drive the data attribute that the CSS keys off of.
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme
  }, [prefs.theme])

  /** DB-only read for the current view — cheap, non-blocking from the user's POV. */
  const fetchEvents = useCallback(async () => {
    if (!isConfig(configState)) return
    const seq = ++fetchSeqRef.current
    setError(null)

    const { start, end } = rangeForView(anchor, view, daysInWeek)
    const paddedStart = start.minus({ weeks: 2 }).startOf('day')
    const paddedEnd = end.plus({ weeks: 2 }).endOf('day')

    try {
      const evts = await window.calendar.getEvents({
        rangeStart: paddedStart.toUTC().toISO() ?? paddedStart.toISO()!,
        rangeEnd: paddedEnd.toUTC().toISO() ?? paddedEnd.toISO()!
      })
      if (seq !== fetchSeqRef.current) return
      setEvents(evts)
      setLastSyncAt(new Date())
    } catch (e) {
      if (seq !== fetchSeqRef.current) return
      setError({ title: "Couldn't load events", message: errorMessage(e) })
    }
  }, [configState, anchor, view, daysInWeek])

  /**
   * Kicks off a network refresh without awaiting it. The `calendar:updated`
   * subscription below re-queries the DB and clears the refreshing flag once
   * main actually finishes the fetch — the keystroke never blocks on HTTP.
   */
  const triggerRefresh = useCallback(() => {
    if (!isConfig(configState)) return
    setRefreshing(true)
    setError(null)
    void window.calendar.refresh().catch(e => {
      setError({ title: "Couldn't sync calendar", message: errorMessage(e) })
      setRefreshing(false)
    })
  }, [configState])

  useEffect(() => {
    fetchEvents()
  }, [fetchEvents])

  useEffect(() => {
    if (!isConfig(configState)) return
    const id = setInterval(() => fetchEvents(), REFRESH_INTERVAL_MS)
    return () => clearInterval(id)
  }, [configState, fetchEvents])

  useEffect(() => {
    const onFocus = (): void => {
      if (isConfig(configState)) fetchEvents()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [configState, fetchEvents])

  // Re-query the DB whenever main finishes a fetch (background 30-min,
  // force-refresh, or first-run). Also clears the spinner the keystroke set.
  useEffect(() => {
    return window.calendar.onUpdate(() => {
      void fetchEvents()
      setRefreshing(false)
    })
  }, [fetchEvents])

  useEffect(() => {
    return window.calendar.onSyncError((message) => {
      setError({ title: "Couldn't sync calendar", message })
      setRefreshing(false)
    })
  }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // Stats panel handles its own Esc; calendar shortcuts shouldn't fire underneath it.
      if (statsOpen) return

      const k = e.key
      if (k === 't' || k === 'T') {
        setAnchor(DateTime.local())
        e.preventDefault()
      } else if (k === 'd' || k === 'D') {
        setView('day')
        appliedDefaultViewRef.current = true
        e.preventDefault()
      } else if (k === 'w' || k === 'W') {
        setView('week')
        appliedDefaultViewRef.current = true
        e.preventDefault()
      } else if (k === 'm' || k === 'M') {
        setView('month')
        appliedDefaultViewRef.current = true
        e.preventDefault()
      } else if (k === 'j' || k === 'J' || k === 'ArrowRight') {
        setAnchor(a => navigate(a, view, 1, daysInWeek))
        e.preventDefault()
      } else if (k === 'k' || k === 'K' || k === 'ArrowLeft') {
        setAnchor(a => navigate(a, view, -1, daysInWeek))
        e.preventDefault()
      } else if (/^[1-9]$/.test(k)) {
        setView('week')
        setDaysInWeek(Number(k))
        appliedDefaultViewRef.current = true
        e.preventDefault()
      } else if (k === 'Escape') {
        if (selectedEvent) {
          closeDetails()
          e.preventDefault()
        } else if (settingsOpen) {
          setSettingsOpen(false)
          e.preventDefault()
        } else if (editingConfig) {
          setEditingConfig(false)
          e.preventDefault()
        }
      } else if (k === 'r' || k === 'R') {
        triggerRefresh()
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [view, daysInWeek, editingConfig, settingsOpen, statsOpen, triggerRefresh, selectedEvent, closeDetails])

  const weekStartsOn: 0 | 1 = prefs.weekStartDay === 'monday' ? 1 : 0
  const title = useMemo(() => formatTitle(anchor, view, weekStartsOn), [anchor, view, weekStartsOn])

  const handleSetupSubmit = useCallback(async (cfg: CalendarConfig) => {
    await window.calendar.setConfig(cfg)
    await window.calendar.refresh()
    setConfigState(cfg)
    setEditingConfig(false)
  }, [])

  if (configState === 'loading') {
    return (
      <div className={styles.loading}>
        <div className="drag" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 28 }} />
        Loading…
      </div>
    )
  }

  const showSetup = configState === 'missing' || editingConfig
  if (showSetup) {
    return (
      <div className={styles.setupRoot}>
        <div className={`drag ${styles.setupDragStrip}`} />
        <Setup
          initialConfig={isConfig(configState) ? configState : undefined}
          onSubmit={handleSetupSubmit}
          onCancel={isConfig(configState) ? () => setEditingConfig(false) : undefined}
        />
      </div>
    )
  }

  const cfg: CalendarConfig = configState
  const visibleEvents = calendarVisible ? events : []
  return (
    <div className={styles.app}>
      <Sidebar
        selectedDate={anchor}
        onSelectDate={setAnchor}
        calendarName={cfg.calendarName ?? 'My calendar'}
        calendarColor={cfg.color ?? 'blue'}
        calendarVisible={calendarVisible}
        onToggleVisibility={() => setCalendarVisible(v => !v)}
        onRefresh={triggerRefresh}
        refreshing={refreshing}
        lastSyncAt={lastSyncAt}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenStats={() => setStatsOpen(true)}
        weekStartsOn={weekStartsOn}
      />
      <div className={styles.main}>
        <Toolbar
          title={title}
          onToday={() => setAnchor(DateTime.local())}
          onPrev={() => setAnchor(a => navigate(a, view, -1, daysInWeek))}
          onNext={() => setAnchor(a => navigate(a, view, 1, daysInWeek))}
          view={view}
          onViewChange={handleViewChange}
        />
        {error && (
          <div className={styles.errorBanner}>
            <span>{error.title}: {error.message}</span>
            <button className="no-drag" onClick={triggerRefresh}>
              Retry
            </button>
          </div>
        )}
        <div className={styles.viewport} onClick={closeDetails}>
          {view === 'week' && (
            <WeekView
              anchor={anchor}
              events={visibleEvents}
              daysInWeek={daysInWeek}
              weekStartsOn={weekStartsOn}
              onEventClick={setSelectedEvent}
            />
          )}
          {view === 'day' && (
            <DayView
              anchor={anchor}
              events={visibleEvents}
              onEventClick={setSelectedEvent}
            />
          )}
          {view === 'month' && (
            <MonthView
              anchor={anchor}
              events={visibleEvents}
              weekStartsOn={weekStartsOn}
              onSelectDate={d => {
                setAnchor(d)
                handleViewChange('day')
              }}
              onEventClick={setSelectedEvent}
            />
          )}
        </div>
      </div>
      <EventDetails
        event={selectedEvent}
        onClose={closeDetails}
        onSelectEvent={setSelectedEvent}
        events={visibleEvents}
        anchor={anchor}
        calendarName={cfg.calendarName}
      />
      {settingsOpen && (
        <Settings
          prefs={prefs}
          icsUrl={cfg.icsUrl}
          onClose={() => setSettingsOpen(false)}
          onChangeSource={() => {
            setSettingsOpen(false)
            setEditingConfig(true)
          }}
        />
      )}
      {statsOpen && <Stats onClose={() => setStatsOpen(false)} />}
    </div>
  )
}
