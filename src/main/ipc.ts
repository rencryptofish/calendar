import { ipcMain } from 'electron'
import { loadConfig, saveConfig, clearConfig } from './storage'
import { getEventsForRange, forceRefresh } from './ics'
import { updateTrayNow } from './tray'
import { dismiss, joinMeeting, onEventsUpdated, sendCurrentPayload } from './notification'
import { loadPreferences, savePreferences } from './preferences'
import type { CalendarConfig, FetchRange, Preferences } from '../shared/types'

export function registerIpcHandlers(): void {
  ipcMain.handle('calendar:getConfig', () => loadConfig())

  ipcMain.handle('calendar:setConfig', async (_e, cfg: CalendarConfig) => {
    await saveConfig(cfg)
  })

  ipcMain.handle('calendar:clearConfig', async () => {
    await clearConfig()
  })

  ipcMain.handle('calendar:getEvents', async (_e, range: FetchRange) => {
    const events = await getEventsForRange(range)
    void updateTrayNow()
    onEventsUpdated()
    return events
  })

  ipcMain.handle('calendar:refresh', async () => {
    await forceRefresh()
    void updateTrayNow()
    onEventsUpdated()
  })

  ipcMain.handle('notification:ready', () => {
    sendCurrentPayload()
  })

  ipcMain.handle('notification:dismiss', (_e, key: string) => {
    if (typeof key === 'string') dismiss(key)
  })

  ipcMain.handle('notification:join', (_e, key: string, url: string) => {
    if (typeof key === 'string' && typeof url === 'string') joinMeeting(key, url)
  })

  ipcMain.handle('preferences:get', () => loadPreferences())

  ipcMain.handle('preferences:set', async (_e, partial: Partial<Preferences>) => {
    return savePreferences(partial ?? {})
  })
}
