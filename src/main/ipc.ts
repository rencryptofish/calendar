import { ipcMain } from 'electron'
import { loadConfig, saveConfig, clearConfig } from './storage'
import { getEventsForRange, forceRefresh } from './ics'
import { updateTrayNow } from './tray'
import { dismiss, joinMeeting, onEventsUpdated, sendCurrentPayload } from './notification'
import { loadPreferences, savePreferences } from './preferences'
import type { CalendarConfig, FetchRange, Preferences } from '../shared/types'

export function registerIpcHandlers(): void {
  ipcMain.handle('calendar:getConfig', () => loadConfig())

  ipcMain.handle('calendar:setConfig', async (_e, cfg: unknown) => {
    await saveConfig(requireCalendarConfig(cfg))
  })

  ipcMain.handle('calendar:clearConfig', async () => {
    await clearConfig()
  })

  ipcMain.handle('calendar:getEvents', async (_e, range: unknown) => {
    const events = await getEventsForRange(requireFetchRange(range))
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

  ipcMain.handle('notification:dismiss', (_e, key: unknown) => {
    dismiss(requireNotificationKey(key))
  })

  ipcMain.handle('notification:join', (_e, key: unknown, url: unknown) => {
    joinMeeting(requireNotificationKey(key), requireString(url, 'notification url'))
  })

  ipcMain.handle('preferences:get', () => loadPreferences())

  ipcMain.handle('preferences:set', async (_e, partial: unknown) => {
    return savePreferences(requirePreferencePartial(partial))
  })
}

const EVENT_COLORS = new Set(['default', 'blue', 'green', 'yellow', 'red', 'purple', 'pink', 'orange'])
const VIEWS = new Set(['day', 'week', 'month'])

function requireCalendarConfig(value: unknown): CalendarConfig {
  const r = requirePlainObject(value, 'calendar config')
  const cfg: CalendarConfig = { icsUrl: requireString(r.icsUrl, 'calendar config icsUrl') }
  requireUrlWithProtocol(cfg.icsUrl, 'calendar config icsUrl', new Set(['http:', 'https:']))
  if (r.calendarName !== undefined) cfg.calendarName = requireString(r.calendarName, 'calendar config calendarName')
  if (r.color !== undefined) {
    if (typeof r.color !== 'string' || !EVENT_COLORS.has(r.color)) {
      throw new TypeError('Invalid calendar config color')
    }
    cfg.color = r.color as CalendarConfig['color']
  }
  return cfg
}

function requireFetchRange(value: unknown): FetchRange {
  const r = requirePlainObject(value, 'fetch range')
  const rangeStart = requireIsoInstant(r.rangeStart, 'fetch range rangeStart')
  const rangeEnd = requireIsoInstant(r.rangeEnd, 'fetch range rangeEnd')
  if (new Date(rangeStart).getTime() >= new Date(rangeEnd).getTime()) {
    throw new TypeError('Invalid fetch range order')
  }
  return { rangeStart, rangeEnd }
}

function requirePreferencePartial(value: unknown): Partial<Preferences> {
  if (value === undefined || value === null) return {}
  const r = requirePlainObject(value, 'preferences')
  const out: Partial<Preferences> = {}
  if (r.theme !== undefined) {
    if (r.theme !== 'light' && r.theme !== 'dark') throw new TypeError('Invalid preferences theme')
    out.theme = r.theme
  }
  if (r.timeFormat !== undefined) {
    if (r.timeFormat !== '12h' && r.timeFormat !== '24h') throw new TypeError('Invalid preferences timeFormat')
    out.timeFormat = r.timeFormat
  }
  if (r.weekStartDay !== undefined) {
    if (r.weekStartDay !== 'sunday' && r.weekStartDay !== 'monday') {
      throw new TypeError('Invalid preferences weekStartDay')
    }
    out.weekStartDay = r.weekStartDay
  }
  if (r.defaultView !== undefined) {
    if (typeof r.defaultView !== 'string' || !VIEWS.has(r.defaultView)) {
      throw new TypeError('Invalid preferences defaultView')
    }
    out.defaultView = r.defaultView as Preferences['defaultView']
  }
  if (r.autoLaunch !== undefined) {
    if (typeof r.autoLaunch !== 'boolean') throw new TypeError('Invalid preferences autoLaunch')
    out.autoLaunch = r.autoLaunch
  }
  if (r.userEmail !== undefined) {
    if (r.userEmail !== null && typeof r.userEmail !== 'string') {
      throw new TypeError('Invalid preferences userEmail')
    }
    out.userEmail = r.userEmail
  }
  return out
}

function requireNotificationKey(value: unknown): string {
  const key = requireString(value, 'notification key')
  if (key.length === 0) throw new TypeError('Invalid notification key')
  return key
}

function requirePlainObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`Invalid ${name}`)
  }
  return value as Record<string, unknown>
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new TypeError(`Invalid ${name}`)
  return value
}

function requireIsoInstant(value: unknown, name: string): string {
  const s = requireString(value, name)
  const d = new Date(s)
  if (!Number.isFinite(d.getTime()) || d.toISOString() !== s) throw new TypeError(`Invalid ${name}`)
  return s
}

function requireUrlWithProtocol(value: string, name: string, protocols: Set<string>): void {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new TypeError(`Invalid ${name}`)
  }
  if (!protocols.has(parsed.protocol)) throw new TypeError(`Invalid ${name} protocol`)
}
