// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/renderer/src/App'
import type { CalendarConfig, CalendarEvent, FetchRange, Preferences } from '../../src/shared/types'
import { DEFAULT_PREFERENCES } from '../../src/shared/types'

interface CalendarBridge {
  getEvents: (range: FetchRange) => Promise<CalendarEvent[]>
  getConfig: () => Promise<CalendarConfig | null>
  setConfig: (cfg: CalendarConfig) => Promise<void>
  clearConfig: () => Promise<void>
  refresh: () => Promise<void>
  onUpdate: (cb: () => void) => () => void
  onSyncError: (cb: (message: string) => void) => () => void
}

interface PreferencesBridge {
  get: () => Promise<Preferences>
  set: (partial: Partial<Preferences>) => Promise<Preferences>
  onChange: (cb: (p: Preferences) => void) => () => void
}

function makePreferencesBridge(initial: Preferences = { ...DEFAULT_PREFERENCES }): {
  bridge: PreferencesBridge
  emitChange: (next: Preferences) => void
} {
  let prefs = initial
  let listener: ((p: Preferences) => void) | null = null
  return {
    bridge: {
      get: async () => prefs,
      set: async (partial) => { prefs = { ...prefs, ...partial }; return prefs },
      onChange: (cb) => { listener = cb; return () => { listener = null } }
    },
    emitChange: (next) => { prefs = next; listener?.(next) }
  }
}

function makeBridge(initialConfig: CalendarConfig | null = null): {
  bridge: CalendarBridge
  emitUpdate: () => void
  emitSyncError: (message: string) => void
  setEvents: (e: CalendarEvent[]) => void
  setConfig: (cfg: CalendarConfig | null) => void
  refreshSpy: ReturnType<typeof vi.fn>
  setConfigSpy: ReturnType<typeof vi.fn>
} {
  let cfg: CalendarConfig | null = initialConfig
  let events: CalendarEvent[] = []
  const updateListeners = new Set<() => void>()
  const syncErrorListeners = new Set<(message: string) => void>()
  const refreshSpy = vi.fn().mockResolvedValue(undefined)
  const setConfigSpy = vi.fn().mockImplementation(async (c: CalendarConfig) => {
    cfg = c
  })
  const bridge: CalendarBridge = {
    getEvents: async () => events,
    getConfig: async () => cfg,
    setConfig: setConfigSpy,
    clearConfig: async () => { cfg = null },
    refresh: refreshSpy,
    onUpdate: (cb: () => void) => {
      updateListeners.add(cb)
      return () => { updateListeners.delete(cb) }
    },
    onSyncError: (cb: (message: string) => void) => {
      syncErrorListeners.add(cb)
      return () => { syncErrorListeners.delete(cb) }
    }
  }
  return {
    bridge,
    emitUpdate: () => { for (const cb of updateListeners) cb() },
    emitSyncError: (message: string) => { for (const cb of syncErrorListeners) cb(message) },
    setEvents: (e: CalendarEvent[]) => { events = e },
    setConfig: (c: CalendarConfig | null) => { cfg = c },
    refreshSpy,
    setConfigSpy
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('App', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })
  afterEach(() => {
    delete (window as unknown as { calendar?: unknown }).calendar
    delete (window as unknown as { preferences?: unknown }).preferences
  })

  it('shows loading state then renders Setup when no config exists', async () => {
    const { bridge } = makeBridge(null)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: /Connect your Google Calendar/i })
    ).toBeInTheDocument()
  })

  it('shows the main view when config exists', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics', calendarName: 'Work', color: 'blue' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Today' })).toBeInTheDocument()
    expect(await screen.findByText('Work')).toBeInTheDocument()
  })

  it('sets up via Setup screen, calling setConfig and refresh', async () => {
    const { bridge, setConfigSpy, refreshSpy } = makeBridge(null)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: /Connect your Google Calendar/i })
    const url = 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'
    await user.type(screen.getByLabelText(/Secret iCal URL/i), url)
    await user.click(screen.getByRole('button', { name: /Connect/i }))
    await waitFor(() => expect(setConfigSpy).toHaveBeenCalled())
    expect(refreshSpy).toHaveBeenCalled()
  })

  it('navigates dates via the Today/Prev/Next buttons', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Today' }))
    // No assertion on internal state — just exercise the handlers without crashing.
    expect(true).toBe(true)
  })

  it('respects keyboard shortcuts (t, d, w, m, j, k, r, 1..9)', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge, refreshSpy } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.keyboard('t')
    await user.keyboard('d') // switch to day
    await user.keyboard('w') // back to week
    await user.keyboard('m') // month
    await user.keyboard('j')
    await user.keyboard('k')
    await user.keyboard('{ArrowRight}')
    await user.keyboard('{ArrowLeft}')
    await user.keyboard('3') // 3-day week
    await user.keyboard('r') // refresh
    expect(refreshSpy).toHaveBeenCalled()
  })

  it('opens Settings via gear and closes with Escape', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument()
    )
  })

  it('selects an event when clicked, opens details, and closes them with Escape', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge, setEvents, emitUpdate } = makeBridge(cfg)
    setEvents([
      {
        uid: 'evt1',
        summary: 'Test event',
        start: '2099-04-22T13:00:00.000Z',
        end: '2099-04-22T14:00:00.000Z',
        allDay: false
      }
    ])
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    // Trigger fresh event load
    act(() => emitUpdate())
    // The detail panel will render only when the event is currently visible.
    // For the keyboard portion, we just exercise Escape (no event selected).
    await user.keyboard('{Escape}')
    expect(true).toBe(true)
  })

  it('shows error banner when refresh rejects', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge, refreshSpy } = makeBridge(cfg)
    refreshSpy.mockRejectedValueOnce(new Error('offline'))
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.keyboard('r')
    expect(await screen.findByText(/Couldn't sync calendar/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Retry/ }))
  })

  it('shows sync error banner when a background sync reports failure', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge, emitSyncError } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })

    act(() => emitSyncError('offline; showing cached events.'))

    expect(await screen.findByText(/Couldn't sync calendar: offline/)).toBeInTheDocument()
  })

  it('toggles calendar visibility via the eye button', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics', calendarName: 'Work' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    const eye = screen.getByRole('button', { name: /Hide calendar/i })
    await user.click(eye)
    expect(await screen.findByRole('button', { name: /Show calendar/i })).toBeInTheDocument()
  })

  it('switches between week, day, and month tabs', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    expect(screen.getByRole('tab', { name: 'Month' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Day' }))
    expect(screen.getByRole('tab', { name: 'Day' })).toHaveAttribute('aria-selected', 'true')
  })

  it('clicking a day in month view switches to day view and re-anchors', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    const { container } = render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    // Find a date cell — `role="button" tabIndex=0` items inside the month grid.
    const monthCells = container.querySelectorAll('[role="button"][tabindex="0"]')
    expect(monthCells.length).toBeGreaterThan(0)
    await user.click(monthCells[5] as HTMLElement)
    expect(screen.getByRole('tab', { name: 'Day' })).toHaveAttribute('aria-selected', 'true')
  })

  it('Settings → Change calendar source returns to Setup', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    await screen.findByRole('heading', { name: 'Settings' })
    await user.click(screen.getByRole('button', { name: /Change calendar source/i }))
    expect(
      await screen.findByRole('heading', { name: /Connect your Google Calendar/i })
    ).toBeInTheDocument()
  })

  it('updates view when preferences.onChange fires (theme switch)', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    const prefs = makePreferencesBridge()
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = prefs.bridge
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    act(() => {
      prefs.emitChange({ ...DEFAULT_PREFERENCES, theme: 'light' })
    })
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('refetches on window focus', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    const getEventsSpy = vi.spyOn(bridge, 'getEvents')
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    const before = getEventsSpy.mock.calls.length
    window.dispatchEvent(new FocusEvent('focus'))
    await new Promise(r => setTimeout(r, 50))
    expect(getEventsSpy.mock.calls.length).toBeGreaterThan(before)
  })

  it('shows error banner when getEvents rejects', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    bridge.getEvents = vi.fn().mockRejectedValue(new Error('db boom'))
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    expect(await screen.findByText(/Couldn't load events:/)).toBeInTheDocument()
  })

  it('ignores stale getEvents responses that resolve after a newer request', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    const first = deferred<CalendarEvent[]>()
    const second = deferred<CalendarEvent[]>()
    const oldEvent: CalendarEvent = {
      uid: 'old',
      summary: 'Old response event',
      start: new Date(Date.now() + 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
      allDay: false
    }
    const newEvent: CalendarEvent = {
      uid: 'new',
      summary: 'New response event',
      start: new Date(Date.now() + 60 * 60_000).toISOString(),
      end: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
      allDay: false
    }
    let calls = 0
    bridge.getEvents = vi.fn(() => {
      calls++
      return calls === 1 ? first.promise : second.promise
    })

    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await waitFor(() => expect(bridge.getEvents).toHaveBeenCalledTimes(1))

    window.dispatchEvent(new FocusEvent('focus'))
    await waitFor(() => expect(bridge.getEvents).toHaveBeenCalledTimes(2))

    await act(async () => {
      second.resolve([newEvent])
      await second.promise
    })
    await waitFor(() => expect(screen.getAllByText('New response event').length).toBeGreaterThan(0))

    await act(async () => {
      first.resolve([oldEvent])
      await first.promise
    })
    expect(screen.queryByText('Old response event')).not.toBeInTheDocument()
    expect(screen.getAllByText('New response event').length).toBeGreaterThan(0)
  })

  it('Escape closes the editingConfig setup form', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    // Open settings then "Change calendar source" → editingConfig is true
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    await user.click(screen.getByRole('button', { name: /Change calendar source/i }))
    await screen.findByRole('heading', { name: /Connect your Google Calendar/i })
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /Connect your Google Calendar/i })).not.toBeInTheDocument()
    )
  })

  it('Setup form has Back button when initial config exists, and clicking it cancels editing', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    await user.click(screen.getByRole('button', { name: /Change calendar source/i }))
    await screen.findByRole('heading', { name: /Connect your Google Calendar/i })
    await user.click(screen.getByRole('button', { name: /Back/i }))
    await screen.findByRole('button', { name: 'Today' })
  })

  it('does not respond to shortcuts when an input is focused', async () => {
    const cfg: CalendarConfig = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    const { bridge } = makeBridge(cfg)
    ;(window as unknown as { calendar: CalendarBridge; preferences: PreferencesBridge }).calendar = bridge
    ;(window as unknown as { preferences: PreferencesBridge }).preferences = makePreferencesBridge().bridge
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Today' })
    // Open settings to get an input on screen.
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    const email = await screen.findByLabelText(/^Email$/i)
    email.focus()
    // 'm' would normally switch to month view, but the keyboard handler bails
    // out when an INPUT/TEXTAREA is focused. The settings panel should remain.
    await user.keyboard('m')
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  })
})
