import { contextBridge, ipcRenderer } from 'electron'
import type { CalendarConfig, CalendarEvent, FetchRange } from '../shared/types'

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
    ipcRenderer.invoke('calendar:refresh')
}

contextBridge.exposeInMainWorld('calendar', api)

export type CalendarApi = typeof api
