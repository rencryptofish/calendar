import { app, BrowserWindow, nativeImage, powerMonitor, type NativeImage } from 'electron'

const ICON_SIZE = 512

let updateTimer: ReturnType<typeof setTimeout> | null = null
let resumeListener: (() => void) | null = null
let currentDay = 0
let currentIcon: NativeImage | null = null

export function setupDockIcon(): void {
  if (process.platform !== 'darwin' || !app.dock) return

  void refresh()
  scheduleMidnight()

  resumeListener = () => void refresh()
  powerMonitor.on('resume', resumeListener)
}

export function teardownDockIcon(): void {
  if (updateTimer) {
    clearTimeout(updateTimer)
    updateTimer = null
  }
  if (resumeListener) {
    powerMonitor.off('resume', resumeListener)
    resumeListener = null
  }
}

/**
 * Re-apply the most recently rendered dock icon. macOS reverts the dock to the
 * bundle's default icon when the main window is minimized, hidden, or closed
 * (with the app still running); call this from those window events to keep our
 * calendar glyph visible without re-rendering the canvas.
 */
export function reapplyDockIcon(): void {
  if (process.platform !== 'darwin' || !app.dock) return
  if (currentIcon) {
    app.dock.setIcon(currentIcon)
    return
  }
  void refresh()
}

async function refresh(): Promise<void> {
  const now = new Date()
  const day = now.getDate()
  if (day === currentDay && currentIcon) return
  try {
    const icon = await renderDayIcon(day, dayShortName(now))
    currentIcon = icon
    app.dock?.setIcon(icon)
    currentDay = day
  } catch {
    // Best-effort; leave the existing dock icon in place on failure.
  }
}

function scheduleMidnight(): void {
  const now = new Date()
  // Fire one second after midnight to avoid landing on the wrong day if the
  // timer wakes a hair early.
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0)
  updateTimer = setTimeout(() => {
    void refresh()
    scheduleMidnight()
  }, next.getTime() - now.getTime())
  const t = updateTimer as unknown as { unref?: () => void }
  t.unref?.()
}

function dayShortName(d: Date): string {
  return ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getDay()]
}

async function renderDayIcon(day: number, dayName: string): Promise<NativeImage> {
  const win = new BrowserWindow({
    width: ICON_SIZE,
    height: ICON_SIZE,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true
    }
  })

  try {
    await win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent('<!DOCTYPE html><html><body></body></html>')
    )
    const dataUrl: string = await win.webContents.executeJavaScript(
      buildScript(ICON_SIZE, day, dayName)
    )
    return nativeImage.createFromDataURL(dataUrl)
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

function buildScript(size: number, day: number, dayName: string): string {
  const args = JSON.stringify({ size, day, dayName })
  return `(() => {
    const { size, day, dayName } = ${args};
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const pad = Math.round(size * 0.05);
    const headerH = Math.round(size * 0.22);
    const radius = Math.round(size * 0.115);
    const w = size - pad * 2;
    const h = size - pad * 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = Math.round(size * 0.04);
    ctx.shadowOffsetY = Math.round(size * 0.012);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(pad, pad, w, h, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, w, h, radius);
    ctx.clip();
    ctx.fillStyle = '#e84a3a';
    ctx.fillRect(pad, pad, w, headerH);
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + Math.round(size * 0.10) + 'px -apple-system, "SF Pro Text", system-ui, sans-serif';
    ctx.fillText(dayName, size / 2, pad + headerH / 2 + Math.round(size * 0.008));

    const numFont = day < 10 ? Math.round(size * 0.50) : Math.round(size * 0.46);
    ctx.fillStyle = '#1d1d1f';
    ctx.font = '300 ' + numFont + 'px -apple-system, "SF Pro Display", system-ui, sans-serif';
    ctx.fillText(
      String(day),
      size / 2,
      pad + headerH + (h - headerH) / 2 + Math.round(size * 0.025)
    );

    return c.toDataURL('image/png');
  })()`
}
