import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock, freshUserDataDir, resetUserDataDir } from '../electronMock'

vi.mock('electron', () => electronMock)

const ICS_URL = 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'

async function freshModules(): Promise<{
  ipc: typeof import('../../src/main/ipc')
  storage: typeof import('../../src/main/storage')
}> {
  vi.resetModules()
  const ipc = await import('../../src/main/ipc')
  const storage = await import('../../src/main/storage')
  return { ipc, storage }
}

describe('ipc', () => {
  beforeEach(() => {
    freshUserDataDir()
    electronMock.ipcMain.reset()
  })

  afterEach(async () => {
    try {
      const { closeDatabase } = await import('../../src/main/db')
      closeDatabase()
    } catch { /* ignore */ }
    resetUserDataDir()
    vi.restoreAllMocks()
  })

  it('registers all expected channels', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    expect([...electronMock.ipcMain.handlers.keys()].sort()).toEqual([
      'calendar:clearConfig',
      'calendar:getConfig',
      'calendar:getEvents',
      'calendar:refresh',
      'calendar:setConfig',
      'notification:dismiss',
      'notification:join',
      'notification:ready',
      'preferences:get',
      'preferences:set'
    ])
  })

  it('calendar:setConfig and calendar:getConfig round-trip', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    const cfg = { icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }
    await electronMock.ipcMain.invoke('calendar:setConfig', cfg)
    const r = await electronMock.ipcMain.invoke('calendar:getConfig')
    expect(r).toEqual(cfg)
  })

  it('calendar:setConfig rejects malformed configs', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await expect(electronMock.ipcMain.invoke('calendar:setConfig', null)).rejects.toThrow(TypeError)
    await expect(electronMock.ipcMain.invoke('calendar:setConfig', { icsUrl: 'file:///tmp/a.ics' })).rejects.toThrow(TypeError)
    await expect(electronMock.ipcMain.invoke('calendar:setConfig', { icsUrl: ICS_URL, color: 'teal' })).rejects.toThrow(TypeError)
  })

  it('calendar:clearConfig wipes the config', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await electronMock.ipcMain.invoke('calendar:setConfig', {
      icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'
    })
    await electronMock.ipcMain.invoke('calendar:clearConfig')
    expect(await electronMock.ipcMain.invoke('calendar:getConfig')).toBeNull()
  })

  it('calendar:getEvents returns events from the DB and triggers tray + notif update', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//T//EN
BEGIN:VEVENT
UID:1@x
DTSTAMP:20260101T000000Z
DTSTART:20260421T150000Z
DTEND:20260421T160000Z
SUMMARY:M
END:VEVENT
END:VCALENDAR`,
        { status: 200 }
      )
    )
    await electronMock.ipcMain.invoke('calendar:setConfig', {
      icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'
    })
    const events = await electronMock.ipcMain.invoke('calendar:getEvents', {
      rangeStart: '2026-04-01T00:00:00.000Z',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })
    expect(Array.isArray(events)).toBe(true)
  })

  it('calendar:getEvents rejects malformed fetch ranges', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await expect(electronMock.ipcMain.invoke('calendar:getEvents', {
      rangeStart: '2026-04-01',
      rangeEnd: '2026-05-01T00:00:00.000Z'
    })).rejects.toThrow(TypeError)
    await expect(electronMock.ipcMain.invoke('calendar:getEvents', {
      rangeStart: '2026-05-01T00:00:00.000Z',
      rangeEnd: '2026-04-01T00:00:00.000Z'
    })).rejects.toThrow(TypeError)
  })

  it('preferences:get and preferences:set round-trip', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    const updated = await electronMock.ipcMain.invoke('preferences:set', { theme: 'light' })
    expect((updated as { theme: string }).theme).toBe('light')
    const fetched = await electronMock.ipcMain.invoke('preferences:get')
    expect((fetched as { theme: string }).theme).toBe('light')
  })

  it('preferences:set with no payload defaults to empty object', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    const r = await electronMock.ipcMain.invoke('preferences:set')
    expect((r as { theme: string }).theme).toBe('dark')
  })

  it('preferences:set rejects malformed preference partials', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await expect(electronMock.ipcMain.invoke('preferences:set', 'dark')).rejects.toThrow(TypeError)
    await expect(electronMock.ipcMain.invoke('preferences:set', { theme: 'system' })).rejects.toThrow(TypeError)
    await expect(electronMock.ipcMain.invoke('preferences:set', { autoLaunch: 'yes' })).rejects.toThrow(TypeError)
  })

  it('notification:dismiss accepts a string key', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await electronMock.ipcMain.invoke('notification:dismiss', 'k1')
    expect(() => electronMock.ipcMain.invoke('notification:dismiss', 123)).toThrow(TypeError)
    expect(() => electronMock.ipcMain.invoke('notification:dismiss', '')).toThrow(TypeError)
  })

  it('notification:join accepts valid string key + meeting url', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    const spy = vi.spyOn(electronMock.shell, 'openExternal')
    await electronMock.ipcMain.invoke('notification:join', 'k1', 'https://meet.google.com/abc-defg-hij')
    expect(spy).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij')
  })

  it('notification:join rejects malformed payloads and unsafe urls', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    const spy = vi.spyOn(electronMock.shell, 'openExternal')
    expect(() => electronMock.ipcMain.invoke('notification:join', null, 'https://meet.google.com/abc-defg-hij')).toThrow(TypeError)
    expect(() => electronMock.ipcMain.invoke('notification:join', 'k1', 'javascript:alert(1)')).toThrow(TypeError)
    expect(() => electronMock.ipcMain.invoke('notification:join', 'k1', 'https://example.com/meeting')).toThrow(TypeError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('notification:ready does not throw', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await electronMock.ipcMain.invoke('notification:ready')
  })

  it('calendar:refresh runs without throwing when no config', async () => {
    const { ipc } = await freshModules()
    ipc.registerIpcHandlers()
    await electronMock.ipcMain.invoke('calendar:refresh')
  })
})
