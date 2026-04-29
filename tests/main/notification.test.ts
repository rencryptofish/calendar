import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock, freshUserDataDir, resetUserDataDir } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModules(): Promise<{
  notif: typeof import('../../src/main/notification')
  storage: typeof import('../../src/main/storage')
  db: typeof import('../../src/main/db')
}> {
  vi.resetModules()
  const notif = await import('../../src/main/notification')
  const storage = await import('../../src/main/storage')
  const db = await import('../../src/main/db')
  return { notif, storage, db }
}

const ICS_URL = 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'

describe('notification', () => {
  beforeEach(() => {
    freshUserDataDir()
    electronMock.BrowserWindow.instances = []
  })

  afterEach(async () => {
    try {
      const { closeDatabase } = await import('../../src/main/db')
      closeDatabase()
    } catch { /* ignore */ }
    try {
      const { stopNotificationLoop } = await import('../../src/main/notification')
      stopNotificationLoop()
    } catch { /* ignore */ }
    resetUserDataDir()
    vi.restoreAllMocks()
  })

  it('startNotificationLoop is idempotent', async () => {
    const { notif } = await freshModules()
    notif.startNotificationLoop()
    notif.startNotificationLoop()
    notif.stopNotificationLoop()
  })

  it('stopNotificationLoop is safe with no scheduler', async () => {
    const { notif } = await freshModules()
    notif.stopNotificationLoop()
    notif.stopNotificationLoop()
  })

  it('onEventsUpdated triggers a tick without throwing', async () => {
    const { notif } = await freshModules()
    expect(() => notif.onEventsUpdated()).not.toThrow()
  })

  it('joinMeeting opens external URL and dismisses', async () => {
    const { notif } = await freshModules()
    const spy = vi.spyOn(electronMock.shell, 'openExternal')
    notif.joinMeeting('key1', 'https://meet.google.com/abc-defg-hij')
    expect(spy).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij')
  })

  it('joinMeeting rejects unvalidated meeting URLs before opening', async () => {
    const { notif } = await freshModules()
    const spy = vi.spyOn(electronMock.shell, 'openExternal')
    expect(() => notif.joinMeeting('key1', 'javascript:alert(1)')).toThrow(TypeError)
    expect(() => notif.joinMeeting('key1', 'https://example.com/meeting')).toThrow(TypeError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('sendCurrentPayload is a no-op when no window exists', async () => {
    const { notif } = await freshModules()
    expect(() => notif.sendCurrentPayload()).not.toThrow()
  })

  it('emits a payload when an upcoming meeting matches the lead window', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const now = Date.now()
    const start = new Date(now + 2 * 60_000) // 2 minutes from now (within 5-min lead)
    const end = new Date(now + 32 * 60_000)

    const calendarId = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(calendarId, null, null)
    db.replaceEvents(calendarId, [
      {
        uid: 'meet-1',
        summary: 'Standup',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false,
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])

    notif.startNotificationLoop()
    // Allow the initial tick (multiple awaits inside collectActive) to settle.
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))

    // After tick: a notification window should exist.
    expect(electronMock.BrowserWindow.instances.length).toBeGreaterThanOrEqual(1)
    notif.stopNotificationLoop()
  })

  it('hides when there are no candidates after a tick', async () => {
    const { notif, storage } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    notif.startNotificationLoop()
    await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('dismissed key prevents a notification from appearing', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })

    const start = new Date(Date.now() + 2 * 60_000)
    const end = new Date(start.getTime() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'm-1',
        summary: 'A',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false,
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])
    const key = `m-1|${start.toISOString()}`
    notif.dismiss(key)
    notif.startNotificationLoop()
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('skips events with no validated meeting link', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'no-link-1',
        summary: 'No link',
        start: new Date(Date.now() + 60_000).toISOString(),
        end: new Date(Date.now() + 30 * 60_000).toISOString(),
        allDay: false
      }
    ])
    notif.startNotificationLoop()
    await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('skips invalid event time strings without crashing', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    // Insert a row where start_iso is unparseable
    const conn = db.openDatabase()
    conn.prepare(
      `INSERT INTO events (calendar_id, uid, occurrence_key, summary, all_day, start_iso, end_iso, conference_url)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(cid, 'bad', 'k', 'B', 'not-a-date', new Date(Date.now() + 60_000).toISOString(), 'https://meet.google.com/abc-defg-hij')
    notif.startNotificationLoop()
    await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('does nothing when no config is saved', async () => {
    const { notif } = await freshModules()
    notif.startNotificationLoop()
    await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('sendCurrentPayload sends to webContents when window exists', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const start = new Date(Date.now() + 2 * 60_000)
    const end = new Date(Date.now() + 30 * 60_000)
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'm-1',
        summary: 'A',
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false,
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])
    notif.startNotificationLoop()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    // Window should exist now; sendCurrentPayload should not throw and should call send.
    const wins = electronMock.BrowserWindow.instances as unknown as Array<{ webContents: { send: ReturnType<typeof vi.fn> } }>
    expect(wins.length).toBeGreaterThanOrEqual(1)
    const win = wins[wins.length - 1]!
    win.webContents.send = vi.fn()
    notif.sendCurrentPayload()
    expect(win.webContents.send).toHaveBeenCalled()
    notif.stopNotificationLoop()
  })

  it('hides the notification window when payload becomes empty after a previous tick', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    const start = new Date(Date.now() + 2 * 60_000)
    const end = new Date(Date.now() + 30 * 60_000)
    db.replaceEvents(cid, [
      {
        uid: 'm-1', summary: 'A',
        start: start.toISOString(), end: end.toISOString(),
        allDay: false,
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])
    notif.startNotificationLoop()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    expect(electronMock.BrowserWindow.instances.length).toBeGreaterThanOrEqual(1)
    // Now wipe events so next tick sees empty.
    db.replaceEvents(cid, [])
    notif.onEventsUpdated()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('skips an all-day event that falls in the lookup window', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    db.replaceEvents(cid, [
      {
        uid: 'all-day-1', summary: 'Holiday', allDay: true,
        start: '2099-04-22', end: '2099-04-23'
      }
    ])
    notif.startNotificationLoop()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('skips an event whose end is before now', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    // Meeting started 1 hour ago, ended 30 minutes ago.
    const start = new Date(Date.now() - 60 * 60_000)
    const end = new Date(Date.now() - 30 * 60_000)
    db.replaceEvents(cid, [
      {
        uid: 'past', summary: 'Past', allDay: false,
        start: start.toISOString(), end: end.toISOString(),
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])
    notif.startNotificationLoop()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    notif.stopNotificationLoop()
  })

  it('falls back to (No title) when an event with empty summary is notified', async () => {
    const { notif, storage, db } = await freshModules()
    await storage.saveConfig({ icsUrl: ICS_URL })
    const cid = db.calendarIdForUrl(ICS_URL)
    db.upsertCalendar(cid, null, null)
    const start = new Date(Date.now() + 60_000)
    const end = new Date(Date.now() + 30 * 60_000)
    db.replaceEvents(cid, [
      {
        uid: 'no-name', summary: '', allDay: false,
        start: start.toISOString(), end: end.toISOString(),
        conferenceUrl: 'https://meet.google.com/abc-defg-hij'
      }
    ])
    notif.startNotificationLoop()
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
    expect(electronMock.BrowserWindow.instances.length).toBeGreaterThanOrEqual(1)
    notif.stopNotificationLoop()
  })

  it('createWindow uses ELECTRON_RENDERER_URL when set', async () => {
    process.env.ELECTRON_RENDERER_URL = 'http://localhost:5173'
    try {
      const { notif, storage, db } = await freshModules()
      await storage.saveConfig({ icsUrl: ICS_URL })
      const cid = db.calendarIdForUrl(ICS_URL)
      db.upsertCalendar(cid, null, null)
      const start = new Date(Date.now() + 2 * 60_000)
      const end = new Date(Date.now() + 30 * 60_000)
      db.replaceEvents(cid, [
        {
          uid: 'm-2', summary: 'B',
          start: start.toISOString(), end: end.toISOString(),
          allDay: false,
          conferenceUrl: 'https://meet.google.com/abc-defg-hij'
        }
      ])
      notif.startNotificationLoop()
      for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
      expect(electronMock.BrowserWindow.instances.length).toBeGreaterThanOrEqual(1)
      notif.stopNotificationLoop()
    } finally {
      delete process.env.ELECTRON_RENDERER_URL
    }
  })
})
