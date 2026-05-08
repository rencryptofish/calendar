import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { registerIpcHandlers } from './ipc'
import { closeDatabase } from './db'
import { setupTray, destroyTray } from './tray'
import { setupDockIcon, teardownDockIcon, reapplyDockIcon } from './dock'
import { startNotificationLoop, stopNotificationLoop } from './notification'
import { onCalendarSyncError, onCalendarUpdated, stopCalendarRefreshLoop } from './ics'
import { applyAutoLaunch, loadPreferences, onPreferencesChanged } from './preferences'

let mainWindow: BrowserWindow | null = null

function createWindow(): BrowserWindow {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1100,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 16 },
    backgroundColor: '#2F3438',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // macOS reverts app.dock.setIcon() to the bundle's default whenever the
  // window is minimized, hidden, or closed; re-push our cached calendar icon
  // on those state transitions so the dock keeps the day-of-month glyph.
  mainWindow.on('minimize', reapplyDockIcon)
  mainWindow.on('restore', reapplyDockIcon)
  mainWindow.on('show', reapplyDockIcon)
  mainWindow.on('hide', reapplyDockIcon)
  mainWindow.on('focus', reapplyDockIcon)
  mainWindow.on('close', reapplyDockIcon)

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(async () => {
  registerIpcHandlers()
  createWindow()
  setupTray(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return createWindow()
    return mainWindow
  })
  setupDockIcon()
  startNotificationLoop()

  // Reflect the persisted auto-launch preference into the OS login-item
  // registry on every boot, in case the user toggled it from outside the app.
  const prefs = await loadPreferences()
  applyAutoLaunch(prefs.autoLaunch)

  // Broadcast preference changes to the renderer so the UI reacts live
  // (theme switch, time-format toggle, etc.).
  onPreferencesChanged((updated) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('preferences:updated', updated)
    }
  })

  // Push a "data changed" signal to the renderer whenever ics.ts finishes a
  // fetch. Lets the renderer treat refresh as fire-and-forget and re-query
  // the DB when results actually land (including 30-min background refresh).
  onCalendarUpdated(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('calendar:updated')
    }
  })

  onCalendarSyncError((message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('calendar:syncError', message)
    }
  })

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Keep running on macOS so the menu bar widget stays live.
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  destroyTray()
  teardownDockIcon()
  stopNotificationLoop()
  stopCalendarRefreshLoop()
  closeDatabase()
})

export function isSafeExternalUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:'
}
