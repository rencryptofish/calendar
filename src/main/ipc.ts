import { ipcMain } from 'electron'
import { loadConfig, saveConfig, clearConfig } from './storage'
import { getEventsForRange, forceRefresh } from './ics'
import { updateTrayNow } from './tray'
import type { CalendarConfig, FetchRange } from '../shared/types'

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
    return events
  })

  ipcMain.handle('calendar:refresh', async () => {
    await forceRefresh()
    void updateTrayNow()
  })
}
