import { BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import { loadConfig } from './storage'
import { calendarIdForUrl, getEventsInRange, openDatabase } from './db'
import { findValidatedMeetingLink, validateMeetingUrl } from './meeting-links'
import type { CalendarEvent, MeetingNotification } from '../shared/types'

/**
 * Pre-meeting floating notification. A frameless, always-on-top BrowserWindow
 * pinned to the top-right corner of the primary display's work area — a small
 * "Join meeting" popup that appears just before a meeting starts.
 *
 * One window holds every currently-active notification; the renderer stacks
 * them vertically. When no notification is active the window is hidden (not
 * destroyed) so reappearance is instant.
 */

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** How often the scheduler scans the DB for new candidates. */
const TICK_MS = 5_000
/** Show a notification this long before event.start. */
const LEAD_SECONDS = 5 * 60
/** Auto-hide a notification this long after event.start. 0 = dismiss right as the meeting starts. */
const LINGER_AFTER_START_SECONDS = 0
/** How far ahead we look for upcoming events. */
const LOOKAHEAD_MINUTES = 15

const WINDOW_WIDTH = 340
/** Height when empty (hidden) or one card; updated dynamically per card count. */
const CARD_HEIGHT = 116
const CARD_GAP = 8
const WINDOW_PADDING_Y = 12
const EDGE_INSET = 12
const DISMISSED_RETENTION_MS = 24 * 60 * 60 * 1000

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let notificationWindow: BrowserWindow | null = null
let scheduler: ReturnType<typeof setInterval> | null = null
let lastPayload: MeetingNotification[] = []
const dismissed = new Map<string, number>()

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function startNotificationLoop(): void {
  if (scheduler) return
  void tick()
  scheduler = setInterval(() => void tick(), TICK_MS)
  const t = scheduler as unknown as { unref?: () => void }
  t.unref?.()
}

export function stopNotificationLoop(): void {
  if (scheduler) {
    clearInterval(scheduler)
    scheduler = null
  }
  if (notificationWindow) {
    notificationWindow.destroy()
    notificationWindow = null
  }
}

/** Run after every ICS fetch so freshly-added meetings show up without delay. */
export function onEventsUpdated(): void {
  void tick()
}

/** Re-validate the renderer-provided join URL before handing it to the OS. */
export function joinMeeting(key: string, url: string): void {
  const link = validateMeetingUrl(url)
  if (!link) throw new TypeError('Invalid meeting URL')
  void shell.openExternal(link.url)
  dismiss(key)
}

export function dismiss(key: string): void {
  dismissed.set(key, Date.now() + DISMISSED_RETENTION_MS)
  void tick()
}

/** Called by the notification renderer once its IPC listener is registered. */
export function sendCurrentPayload(): void {
  const win = notificationWindow
  if (!win || win.isDestroyed()) return
  win.webContents.send('notification:update', lastPayload)
}

// ---------------------------------------------------------------------------
// Core loop
// ---------------------------------------------------------------------------

async function tick(): Promise<void> {
  try {
    pruneDismissed(Date.now())
    const payload = await collectActive()
    applyPayload(payload)
  } catch {
    // Never let notification errors tear anything else down.
  }
}

function pruneDismissed(nowMs: number): void {
  for (const [key, expiresAt] of dismissed) {
    if (expiresAt <= nowMs) dismissed.delete(key)
  }
}

async function collectActive(): Promise<MeetingNotification[]> {
  const cfg = await loadConfig()
  if (!cfg) return []

  openDatabase()
  const calendarId = calendarIdForUrl(cfg.icsUrl)
  const now = DateTime.utc()

  // Look slightly behind so meetings that already started (within linger window)
  // keep their card up, and slightly ahead for upcoming ones.
  const fromIso = now.minus({ minutes: LINGER_AFTER_START_SECONDS / 60 + 1 }).toISO()!
  const toIso = now.plus({ minutes: LOOKAHEAD_MINUTES }).toISO()!
  const fromDate = now.minus({ days: 1 }).toISODate()!
  const toDate = now.plus({ days: 1 }).toISODate()!

  const events = getEventsInRange(calendarId, {
    startIso: fromIso,
    endIso: toIso,
    startDate: fromDate,
    endDate: toDate
  })

  const out: MeetingNotification[] = []
  for (const ev of events) {
    if (ev.allDay) continue
    const payload = toPayload(ev, now)
    if (payload) out.push(payload)
  }
  // Earliest first — matches visual stacking order (soonest at top).
  out.sort((a, b) => a.start.localeCompare(b.start))
  return out
}

function toPayload(ev: CalendarEvent, now: DateTime): MeetingNotification | null {
  const start = DateTime.fromISO(ev.start)
  if (!start.isValid) return null
  const end = DateTime.fromISO(ev.end)
  if (!end.isValid) return null

  const leadStart = start.minus({ seconds: LEAD_SECONDS })
  const autoHide = start.plus({ seconds: LINGER_AFTER_START_SECONDS })
  if (now < leadStart || now > autoHide) return null

  // Don't keep notifying past a meeting that already ended.
  if (now > end) return null

  const link = findValidatedMeetingLink(
    ev.conferenceUrl,
    ev.location,
    ev.description,
    ev.url
  )
  if (!link) return null

  const key = `${ev.uid}|${ev.start}`
  if (dismissed.has(key)) return null

  return {
    key,
    summary: ev.summary || '(No title)',
    start: start.toUTC().toISO()!,
    end: end.toUTC().toISO()!,
    provider: link.provider,
    joinUrl: link.url
  }
}

// ---------------------------------------------------------------------------
// Window management
// ---------------------------------------------------------------------------

function applyPayload(payload: MeetingNotification[]): void {
  if (payload.length === 0) {
    lastPayload = []
    if (notificationWindow && notificationWindow.isVisible()) {
      notificationWindow.hide()
    }
    return
  }

  if (!notificationWindow) notificationWindow = createWindow()
  const win = notificationWindow

  positionAndSize(win, payload.length)

  lastPayload = payload

  // Send latest data. If the renderer isn't ready yet, it will request the
  // current payload via `notification:ready` on mount — no races needed here.
  if (!win.webContents.isLoading()) {
    win.webContents.send('notification:update', payload)
  }

  if (!win.isVisible()) win.showInactive()
}

function createWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'

  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: CARD_HEIGHT + WINDOW_PADDING_Y * 2,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    backgroundColor: '#00000000',
    // macOS only: makes this an NSPanel with the non-activating style mask.
    // This is the piece that actually lets the window float over other apps'
    // full-screen windows — setAlwaysOnTop alone does not punch through
    // full-screen Spaces on modern macOS. Also means clicking Join won't
    // steal activation away from whatever the user is currently doing.
    ...(isMac ? { type: 'panel' as const } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Use the highest window level so we stack above any other always-on-top
  // app (password managers, conferencing HUDs). Must be re-asserted after
  // construction; the constructor option only enables plain always-on-top.
  win.setAlwaysOnTop(true, 'screen-saver', 1)
  // Follow the user across desktop Spaces and stay visible over full-screen
  // apps. `visibleOnFullScreen` pairs with `type: 'panel'` to actually render
  // the window on top of a Space-occupying full-screen window.
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/notification.html`)
  } else {
    win.loadFile(join(__dirname, '../renderer/notification.html'))
  }

  // If the user somehow closes it (shouldn't happen with no frame), recreate.
  win.on('closed', () => {
    notificationWindow = null
  })

  return win
}

function positionAndSize(win: BrowserWindow, count: number): void {
  const display = screen.getPrimaryDisplay()
  const { x: wx, y: wy, width: ww } = display.workArea

  const height = WINDOW_PADDING_Y * 2 + count * CARD_HEIGHT + (count - 1) * CARD_GAP
  const targetX = wx + ww - WINDOW_WIDTH - EDGE_INSET
  const targetY = wy + EDGE_INSET

  win.setBounds({ x: targetX, y: targetY, width: WINDOW_WIDTH, height })
}
