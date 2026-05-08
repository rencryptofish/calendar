import { contextBridge, ipcRenderer } from 'electron'
import type {
  CalendarConfig,
  CalendarEvent,
  FetchRange,
  MeetingNotification,
  Preferences
} from '../shared/types'

const api = {
  getEvents: (range: FetchRange): Promise<CalendarEvent[]> =>
    ipcRenderer.invoke('calendar:getEvents', range),
  getConfig: (): Promise<CalendarConfig | null> =>
    ipcRenderer.invoke('calendar:getConfig'),
  setConfig: (cfg: CalendarConfig): Promise<void> =>
    ipcRenderer.invoke('calendar:setConfig', cfg),
  clearConfig: (): Promise<void> =>
    ipcRenderer.invoke('calendar:clearConfig'),
  refresh: (): Promise<void> =>
    ipcRenderer.invoke('calendar:refresh'),
  /** Subscribe to "a fetch just committed data to the DB". */
  onUpdate: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('calendar:updated', listener)
    return () => ipcRenderer.removeListener('calendar:updated', listener)
  },
  /** Subscribe to background sync failures while cached events remain available. */
  onSyncError: (cb: (message: string) => void): (() => void) => {
    const listener = (_e: unknown, message: string): void => cb(message)
    ipcRenderer.on('calendar:syncError', listener)
    return () => ipcRenderer.removeListener('calendar:syncError', listener)
  }
}

const notifications = {
  onUpdate: (cb: (list: MeetingNotification[]) => void): (() => void) => {
    const listener = (_e: unknown, list: MeetingNotification[]): void => cb(list)
    ipcRenderer.on('notification:update', listener)
    return () => ipcRenderer.removeListener('notification:update', listener)
  },
  /** Signal the main process that the renderer is subscribed and wants the current list. */
  ready: (): Promise<void> =>
    ipcRenderer.invoke('notification:ready'),
  dismiss: (key: string): Promise<void> =>
    ipcRenderer.invoke('notification:dismiss', key),
  join: (key: string, url: string): Promise<void> =>
    ipcRenderer.invoke('notification:join', key, url)
}

const preferences = {
  get: (): Promise<Preferences> => ipcRenderer.invoke('preferences:get'),
  set: (partial: Partial<Preferences>): Promise<Preferences> =>
    ipcRenderer.invoke('preferences:set', partial),
  /** Subscribe to preference updates (returns unsubscribe). */
  onChange: (cb: (prefs: Preferences) => void): (() => void) => {
    const listener = (_e: unknown, prefs: Preferences): void => cb(prefs)
    ipcRenderer.on('preferences:updated', listener)
    return () => ipcRenderer.removeListener('preferences:updated', listener)
  }
}

contextBridge.exposeInMainWorld('calendar', api)
contextBridge.exposeInMainWorld('notifications', notifications)
contextBridge.exposeInMainWorld('preferences', preferences)

export type CalendarApi = typeof api
export type NotificationsApi = typeof notifications
export type PreferencesApi = typeof preferences
