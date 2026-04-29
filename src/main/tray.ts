import { Tray, Menu, nativeImage, BrowserWindow, app, type MenuItemConstructorOptions } from 'electron'
import { DateTime } from 'luxon'
import { loadConfig } from './storage'
import { calendarIdForUrl, getEventsInRange, openDatabase } from './db'
import type { CalendarEvent } from '../shared/types'

const UPDATE_INTERVAL_MS = 30_000
const LOOKAHEAD_DAYS = 7
const TITLE_MAX_CHARS = 42

type WindowGetter = () => BrowserWindow | null

let tray: Tray | null = null
let updateTimer: ReturnType<typeof setInterval> | null = null
let getWindow: WindowGetter = () => null

export function setupTray(windowGetter: WindowGetter): void {
  if (process.platform !== 'darwin') return
  if (tray) return

  getWindow = windowGetter

  const icon = nativeImage.createFromDataURL(CALENDAR_TEMPLATE_DATA_URL)
  icon.setTemplateImage(true)

  tray = new Tray(icon)
  tray.setToolTip('Calendar')
  tray.setTitle('')

  tray.on('click', toggleWindow)

  void updateTrayNow()
  updateTimer = setInterval(() => void updateTrayNow(), UPDATE_INTERVAL_MS)
  const t = updateTimer as unknown as { unref?: () => void }
  t.unref?.()
}

export function destroyTray(): void {
  if (updateTimer) {
    clearInterval(updateTimer)
    updateTimer = null
  }
  if (tray) {
    tray.destroy()
    tray = null
  }
}

/** Force an immediate title + menu refresh. Call this after an ICS fetch. */
export async function updateTrayNow(): Promise<void> {
  if (!tray) return
  try {
    const data = await collectUpcoming()
    const title = renderTitle(data.current, data.next, data.now)
    tray.setTitle(title)
    tray.setContextMenu(buildMenu(data.upcoming, data.now))
  } catch {
    // Never let tray errors crash anything — just leave the last title.
  }
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

interface UpcomingData {
  now: DateTime
  current: CalendarEvent | null
  next: CalendarEvent | null
  upcoming: CalendarEvent[]
}

async function collectUpcoming(): Promise<UpcomingData> {
  const now = DateTime.local()
  const cfg = await loadConfig()
  if (!cfg) return { now, current: null, next: null, upcoming: [] }

  openDatabase()
  const calendarId = calendarIdForUrl(cfg.icsUrl)

  const fromIso = now.minus({ hours: 12 }).toUTC().toISO()!
  const toIso = now.plus({ days: LOOKAHEAD_DAYS }).toUTC().toISO()!
  const fromDate = now.minus({ days: 1 }).toISODate()!
  const toDate = now.plus({ days: LOOKAHEAD_DAYS + 1 }).toISODate()!

  const rows = getEventsInRange(calendarId, {
    startIso: fromIso,
    endIso: toIso,
    startDate: fromDate,
    endDate: toDate
  })

  const timed = rows.filter(e => !e.allDay)

  const current =
    timed.find(e => {
      const s = DateTime.fromISO(e.start)
      const en = DateTime.fromISO(e.end)
      return s <= now && en > now
    }) ?? null

  const next =
    timed
      .filter(e => DateTime.fromISO(e.start) > now)
      .sort((a, b) => a.start.localeCompare(b.start))[0] ?? null

  const upcoming = timed
    .filter(e => DateTime.fromISO(e.end) > now)
    .sort((a, b) => a.start.localeCompare(b.start))

  return { now, current, next, upcoming }
}

// ---------------------------------------------------------------------------
// Title rendering
// ---------------------------------------------------------------------------

function renderTitle(current: CalendarEvent | null, next: CalendarEvent | null, now: DateTime): string {
  if (current) {
    const end = DateTime.fromISO(current.end)
    const remaining = roundMin(end.diff(now).as('minutes'))
    return truncate(`${current.summary} · ${formatDuration(remaining)} left`, TITLE_MAX_CHARS)
  }

  if (next) {
    const start = DateTime.fromISO(next.start)
    const diffMin = roundMin(start.diff(now).as('minutes'))
    const title = next.summary || '(no title)'

    if (diffMin <= 60) {
      return truncate(`${title} in ${formatDuration(diffMin)}`, TITLE_MAX_CHARS)
    }
    if (start.hasSame(now, 'day')) {
      return truncate(`${title} · ${start.toFormat('h:mm a')}`, TITLE_MAX_CHARS)
    }
    return truncate(`${title} · ${start.toFormat('ccc h:mm a')}`, TITLE_MAX_CHARS)
  }

  return ''
}

function formatDuration(minutes: number): string {
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function roundMin(n: number): number {
  return Math.max(0, Math.round(n))
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  return `${s.slice(0, Math.max(0, max - 1))}…`
}

// ---------------------------------------------------------------------------
// Context menu
// ---------------------------------------------------------------------------

function buildMenu(upcoming: CalendarEvent[], now: DateTime): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: 'Open Calendar', click: showWindow, accelerator: 'CmdOrCtrl+Shift+C' },
    { type: 'separator' }
  ]

  const preview = upcoming.slice(0, 5)
  if (preview.length === 0) {
    items.push({ label: 'No upcoming events', enabled: false })
  } else {
    for (const e of preview) {
      const start = DateTime.fromISO(e.start)
      const isToday = start.hasSame(now, 'day')
      const timeLabel = isToday ? start.toFormat('h:mm a') : start.toFormat('ccc h:mm a')
      items.push({
        label: `${timeLabel}   ${truncate(e.summary || '(no title)', 48)}`,
        enabled: false
      })
    }
  }

  items.push(
    { type: 'separator' },
    { label: 'Refresh now', click: () => void updateTrayNow() },
    { type: 'separator' },
    { role: 'quit' }
  )

  return Menu.buildFromTemplate(items)
}

// ---------------------------------------------------------------------------
// Window toggle
// ---------------------------------------------------------------------------

function toggleWindow(): void {
  const win = getUsableWindow()
  if (!win) return
  if (win.isVisible() && win.isFocused()) {
    win.hide()
  } else {
    if (!win.isVisible()) win.show()
    win.focus()
    app.focus({ steal: true })
  }
}

function showWindow(): void {
  const win = getUsableWindow()
  if (!win) return
  if (!win.isVisible()) win.show()
  win.focus()
  app.focus({ steal: true })
}

function getUsableWindow(): BrowserWindow | null {
  const win = getWindow()
  if (!win || win.isDestroyed()) return null
  return win
}

// ---------------------------------------------------------------------------
// Template icon — small calendar glyph, black with transparency. macOS tints
// template images to match the menu bar (light/dark). Keep this tiny; a 22x22
// image is conventional for the menu bar.
// ---------------------------------------------------------------------------

// 22x22 PNG template, black silhouette of a calendar icon.
const CALENDAR_TEMPLATE_DATA_URL =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAABYAAAAWCAQAAABuvaSwAAABAklEQVR4Ae3WsUoDQRSF4b' +
  'NDYhErC8VGSGGVysJGGwsbH8DKx7CxsvEBLH0BwcZO0EILG1EQLGwsbCwULSSFiJI9YyFk' +
  'mdmZze7OgvAXF4Z7vztw7gIAWoAjHKOHPs7Ri1XsAhjgFg7sYoJbPDSAdQzRRRtNdLGHAW' +
  '7Qqhu+QDrCGS7QxBJ2cIkxNuqGT/KA0/yw4gAjbNYFXxQ+ygPL2MYIF3XB/RK4uLyH0EMU' +
  'xuVFYDZAOeOyIrDYwAiD8iKwGKDMcVkRxPfLCgGRO0Gg6o+QrxDQ+hl2qvwIFRH7ReC+5C' +
  'nQxTFucYg1NOuCaxlVv1UH/qsfAmMcoVMXXMpk4W2s4Ar3Of0AX8xgM4k5ltPZAAAAAElF' +
  'TkSuQmCC'
