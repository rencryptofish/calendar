// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { electronMock } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModule(): Promise<typeof import('../../src/preload/index')> {
  vi.resetModules()
  return await import('../../src/preload/index')
}

interface Bridges {
  calendar: {
    getEvents: (r: unknown) => Promise<unknown>
    getConfig: () => Promise<unknown>
    setConfig: (c: unknown) => Promise<unknown>
    clearConfig: () => Promise<unknown>
    refresh: () => Promise<unknown>
    onUpdate: (cb: () => void) => () => void
    onSyncError: (cb: (message: string) => void) => () => void
  }
  notifications: {
    onUpdate: (cb: (l: unknown) => void) => () => void
    ready: () => Promise<unknown>
    dismiss: (k: string) => Promise<unknown>
    join: (k: string, u: string) => Promise<unknown>
  }
  preferences: {
    get: () => Promise<unknown>
    set: (p: unknown) => Promise<unknown>
    onChange: (cb: (p: unknown) => void) => () => void
  }
}

describe('preload bridge', () => {
  beforeEach(() => {
    electronMock.contextBridge.reset()
    electronMock.ipcRenderer.reset()
  })
  afterEach(() => {
    electronMock.contextBridge.reset()
    electronMock.ipcRenderer.reset()
  })

  it('exposes calendar/notifications/preferences APIs', async () => {
    await freshModule()
    expect(electronMock.contextBridge.exposed.has('calendar')).toBe(true)
    expect(electronMock.contextBridge.exposed.has('notifications')).toBe(true)
    expect(electronMock.contextBridge.exposed.has('preferences')).toBe(true)
  })

  it('calendar bridge methods invoke the right IPC channels', async () => {
    const calls: Array<{ channel: string; args: unknown[] }> = []
    electronMock.ipcRenderer.invokeImpl = (channel, ...args) => {
      calls.push({ channel, args })
      return 'ok'
    }
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['calendar']>
    const cal = bridges.get('calendar')!
    await cal.getEvents({ rangeStart: 'a', rangeEnd: 'b' })
    await cal.getConfig()
    await cal.setConfig({ icsUrl: 'x' })
    await cal.clearConfig()
    await cal.refresh()
    expect(calls.map(c => c.channel)).toEqual([
      'calendar:getEvents',
      'calendar:getConfig',
      'calendar:setConfig',
      'calendar:clearConfig',
      'calendar:refresh'
    ])
  })

  it('calendar.onUpdate registers and unregisters listeners', async () => {
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['calendar']>
    const cal = bridges.get('calendar')!
    const cb = vi.fn()
    const off = cal.onUpdate(cb)
    electronMock.ipcRenderer.fire('calendar:updated')
    expect(cb).toHaveBeenCalled()
    cb.mockClear()
    off()
    electronMock.ipcRenderer.fire('calendar:updated')
    expect(cb).not.toHaveBeenCalled()
  })

  it('calendar.onSyncError registers and unregisters listeners', async () => {
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['calendar']>
    const cal = bridges.get('calendar')!
    const cb = vi.fn()
    const off = cal.onSyncError(cb)
    electronMock.ipcRenderer.fire('calendar:syncError', null, 'offline')
    expect(cb).toHaveBeenCalledWith('offline')
    cb.mockClear()
    off()
    electronMock.ipcRenderer.fire('calendar:syncError', null, 'still offline')
    expect(cb).not.toHaveBeenCalled()
  })

  it('notifications bridge wires through ipc', async () => {
    const calls: Array<{ channel: string; args: unknown[] }> = []
    electronMock.ipcRenderer.invokeImpl = (channel, ...args) => {
      calls.push({ channel, args })
      return undefined
    }
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['notifications']>
    const n = bridges.get('notifications')!
    await n.ready()
    await n.dismiss('k')
    await n.join('k', 'https://meet.google.com/abc-defg-hij')
    expect(calls.map(c => c.channel)).toEqual([
      'notification:ready',
      'notification:dismiss',
      'notification:join'
    ])
    expect(calls[2]!.args).toEqual(['k', 'https://meet.google.com/abc-defg-hij'])
  })

  it('notifications.onUpdate fires and unsubscribes', async () => {
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['notifications']>
    const n = bridges.get('notifications')!
    const cb = vi.fn()
    const off = n.onUpdate(cb)
    electronMock.ipcRenderer.fire('notification:update', null, ['payload'])
    expect(cb).toHaveBeenCalledWith(['payload'])
    cb.mockClear()
    off()
    electronMock.ipcRenderer.fire('notification:update', null, [])
    expect(cb).not.toHaveBeenCalled()
  })

  it('preferences bridge exposes get/set/onChange', async () => {
    const calls: Array<{ channel: string; args: unknown[] }> = []
    electronMock.ipcRenderer.invokeImpl = (channel, ...args) => {
      calls.push({ channel, args })
      return { theme: 'dark' }
    }
    await freshModule()
    const bridges = electronMock.contextBridge.exposed as Map<string, Bridges['preferences']>
    const p = bridges.get('preferences')!
    await p.get()
    await p.set({ theme: 'light' })
    expect(calls.map(c => c.channel)).toEqual(['preferences:get', 'preferences:set'])

    const cb = vi.fn()
    const off = p.onChange(cb)
    electronMock.ipcRenderer.fire('preferences:updated', null, { theme: 'light' })
    expect(cb).toHaveBeenCalledWith({ theme: 'light' })
    off()
    cb.mockClear()
    electronMock.ipcRenderer.fire('preferences:updated', null, { theme: 'dark' })
    expect(cb).not.toHaveBeenCalled()
  })
})
