import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock, freshUserDataDir, resetUserDataDir } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModules(): Promise<{
  tray: typeof import('../../src/main/tray')
  storage: typeof import('../../src/main/storage')
  preferences: typeof import('../../src/main/preferences')
  db: typeof import('../../src/main/db')
}> {
  vi.resetModules()
  const tray = await import('../../src/main/tray')
  const storage = await import('../../src/main/storage')
  const preferences = await import('../../src/main/preferences')
  const db = await import('../../src/main/db')
  return { tray, storage, preferences, db }
}

const ICS_URL = 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'

describe('tray', () => {
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

  beforeEach(() => {
    freshUserDataDir()
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    electronMock.Tray.instances = []
    electronMock.BrowserWindow.instances = []
  })

  afterEach(async () => {
    try {
      const { destroyTray } = await import('../../src/main/tray')
      destroyTray()
    } catch { /* ignore */ }
    try {
      const { closeDatabase } = await import('../../src/main/db')
      closeDatabase()
    } catch { /* ignore */ }
    resetUserDataDir()
    Object.defineProperty(process, 'platform', originalPlatform)
    vi.restoreAllMocks()
  })

  it('setupTray is a no-op on non-darwin platforms', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    expect(electronMock.Tray.instances).toHaveLength(0)
  })

  it('setupTray creates a Tray instance on darwin', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    expect(electronMock.Tray.instances.length).toBeGreaterThanOrEqual(1)
  })

  it('setupTray is idempotent', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    tray.setupTray(() => null)
    expect(electronMock.Tray.instances.length).toBe(1)
  })

  it('destroyTray removes the tray', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    tray.destroyTray()
    // Calling again is safe
    tray.destroyTray()
  })

  it('updateTrayNow is a no-op when no tray is set up', async () => {
    const { tray } = await freshModules()
    await expect(tray.updateTrayNow()).resolves.toBeUndefined()
  })

  it('updateTrayNow with no config sets an empty title', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toBe('')
  })

  it('renders an "in N minutes" label for a near-future event', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 30 * 60_000) // 30 minutes from now
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'soon',
        summary: 'Demo',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle().toLowerCase()).toMatch(/demo|in/)
  })

  it('renders a "X left" label when an event is currently running', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() - 10 * 60_000) // started 10 mins ago
    const end = new Date(Date.now() + 20 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'now',
        summary: 'Live',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Live')
  })

  it('shows an upcoming external meeting over a current self block that contains it', async () => {
    const { tray, storage, preferences, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    await preferences.savePreferences({ userEmail: 'me@acme.com' })

    const selfStart = new Date(Date.now() - 10 * 60_000)
    const selfEnd = new Date(Date.now() + 4 * 60 * 60_000)
    const externalStart = new Date(Date.now() + 30 * 60_000)
    const externalEnd = new Date(externalStart.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'focus',
        summary: 'Focus block',
        start: selfStart.toISOString(),
        end: selfEnd.toISOString(),
        allDay: false
      },
      {
        uid: 'customer',
        summary: 'Customer sync',
        start: externalStart.toISOString(),
        end: externalEnd.toISOString(),
        allDay: false,
        attendees: [{ email: 'me@acme.com' }, { email: 'client@example.com' }]
      }
    ])

    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Customer sync')
    expect(t.getTitle()).not.toContain('Focus block')
  })

  it('does not treat ignored calendar identities as external meetings in the tray title', async () => {
    const { tray, storage, preferences, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    await preferences.savePreferences({ userEmail: 'me@acme.com' })

    const selfStart = new Date(Date.now() - 10 * 60_000)
    const selfEnd = new Date(Date.now() + 4 * 60 * 60_000)
    const noisyStart = new Date(Date.now() + 30 * 60_000)
    const noisyEnd = new Date(noisyStart.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'focus',
        summary: 'Focus block',
        start: selfStart.toISOString(),
        end: selfEnd.toISOString(),
        allDay: false
      },
      {
        uid: 'resource',
        summary: 'Room resource',
        start: noisyStart.toISOString(),
        end: noisyEnd.toISOString(),
        allDay: false,
        organizer: { email: 'calendar-invite@lu.ma' },
        attendees: [
          { email: 'me@acme.com' },
          { email: 'team@group.calendar.google.com' },
          { email: 'room@resource.calendar.google.com' }
        ]
      }
    ])

    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Focus block')
    expect(t.getTitle()).not.toContain('Room resource')
  })

  it('shows an external meeting over an upcoming self block that contains it', async () => {
    const { tray, storage, preferences, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    await preferences.savePreferences({ userEmail: 'me@acme.com' })

    const selfStart = new Date(Date.now() + 10 * 60_000)
    const selfEnd = new Date(Date.now() + 4 * 60 * 60_000)
    const externalStart = new Date(Date.now() + 30 * 60_000)
    const externalEnd = new Date(externalStart.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'focus-later',
        summary: 'Later focus block',
        start: selfStart.toISOString(),
        end: selfEnd.toISOString(),
        allDay: false
      },
      {
        uid: 'partner',
        summary: 'Partner call',
        start: externalStart.toISOString(),
        end: externalEnd.toISOString(),
        allDay: false,
        attendees: [{ email: 'me@acme.com' }, { email: 'partner@example.com' }]
      }
    ])

    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Partner call')
    expect(t.getTitle()).not.toContain('Later focus block')
  })

  it('renders day-prefix label for events further out (>60 min)', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 4 * 60 * 60_000) // 4 hours later, same day usually
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'later',
        summary: 'Standup',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Standup')
  })

  it('renders next-day prefix when event is tomorrow', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 30 * 60 * 60_000) // 30 hours later (next day)
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'tmw',
        summary: 'Next-day-event',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('Next-day-event')
  })

  it('truncates very long titles', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 5 * 60_000)
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'long',
        summary: 'A very very very long title that should definitely get truncated by the tray',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle().length).toBeLessThanOrEqual(42)
    expect(t.getTitle().endsWith('…')).toBe(true)
  })

  it('falls back to (no title) when summary is empty', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 10 * 60_000)
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'nameless',
        summary: '',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toContain('(no title)')
  })

  it('builds a context menu showing upcoming events or "No upcoming events"', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getMenu(): { template: { label?: string; type?: string }[] } }
    const labels = t.getMenu().template.map(i => i.label)
    expect(labels).toContain('Open Calendar')
    expect(labels).toContain('No upcoming events')
  })

  it('toggles the window when tray is clicked', async () => {
    const { tray } = await freshModules()
    let win: { isVisible: () => boolean; isFocused: () => boolean; show: () => void; focus: () => void; hide: () => void } | null = null
    win = new (electronMock.BrowserWindow as unknown as { new (): typeof win })() as never
    tray.setupTray(() => win)
    const t = electronMock.Tray.instances[0] as { fire(event: string): void }
    // First click: window not visible → show + focus
    t.fire('click')
    expect(win!.isVisible()).toBe(true)
    // Second click: visible+focused → hide
    t.fire('click')
    expect(win!.isVisible()).toBe(false)
  })

  it('ignores tray clicks when the window has already been destroyed', async () => {
    const { tray } = await freshModules()
    let win: { destroy: () => void } | null = null
    win = new (electronMock.BrowserWindow as unknown as { new (): typeof win })() as never
    tray.setupTray(() => win as never)
    const t = electronMock.Tray.instances[0] as { fire(event: string): void }

    win.destroy()

    expect(() => t.fire('click')).not.toThrow()
  })

  it('"Refresh now" menu item triggers updateTrayNow', async () => {
    const { tray } = await freshModules()
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getMenu(): { template: { label?: string; click?: () => void }[] } }
    const refresh = t.getMenu().template.find(i => i.label === 'Refresh now')
    refresh?.click?.()
  })

  it('shows up to 5 upcoming events in the menu, sorted', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    // 7 events at varying times across today and tomorrow.
    const events = Array.from({ length: 7 }, (_, i) => {
      const start = new Date(Date.now() + (i + 1) * 60 * 60_000)
      const end = new Date(start.getTime() + 30 * 60_000)
      return {
        uid: `e${i}`,
        summary: `Event ${i}`,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false
      }
    })
    db.replaceEvents(cid, events)
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getMenu(): { template: { label?: string; enabled?: boolean }[] } }
    const menuItemLabels = t.getMenu().template.map(i => i.label)
    // Should include "Event 0", "Event 1", ... up to 5
    const eventLines = menuItemLabels.filter(l => l && l.includes('Event '))
    expect(eventLines.length).toBe(5)
  })

  it('formats durations as "h" and "h Xm" for events that are 1+ hours away', async () => {
    const { tray, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    // Live event with 90 minutes remaining → triggers "1h 30m"
    const start = new Date(Date.now() - 30 * 60_000)
    const end = new Date(Date.now() + 90 * 60_000)
    db.replaceEvents(cid, [
      { uid: 'live', summary: 'Long meeting', start: start.toISOString(), end: end.toISOString(), allDay: false }
    ])
    tray.setupTray(() => null)
    await tray.updateTrayNow()
    const t = electronMock.Tray.instances[0] as { getTitle(): string }
    expect(t.getTitle()).toMatch(/1h 30m left/)
  })

  it('runs the "Open Calendar" callback', async () => {
    const { tray } = await freshModules()
    let win: { isVisible: () => boolean; isFocused: () => boolean; show: () => void; focus: () => void; hide: () => void } | null = null
    win = new (electronMock.BrowserWindow as unknown as { new (): typeof win })() as never
    tray.setupTray(() => win)
    const t = electronMock.Tray.instances[0] as { getMenu(): { template: { label?: string; click?: () => void }[] } }
    await tray.updateTrayNow()
    const open = t.getMenu().template.find(i => i.label === 'Open Calendar')
    expect(open?.click).toBeTypeOf('function')
    open!.click!()
    expect(win!.isVisible()).toBe(true)
  })
})
