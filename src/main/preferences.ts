import { app } from 'electron'
import { readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFile } from './atomic-file'
import { DEFAULT_PREFERENCES, type Preferences } from '../shared/types'

function prefsDir(): string {
  return app.getPath('userData')
}

function prefsPath(): string {
  return join(prefsDir(), 'preferences.json')
}

let cached: Preferences | null = null
const listeners = new Set<(prefs: Preferences) => void>()

function coerce(raw: unknown): Preferences {
  const out: Preferences = { ...DEFAULT_PREFERENCES }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  if (r.theme === 'light' || r.theme === 'dark') out.theme = r.theme
  if (r.timeFormat === '12h' || r.timeFormat === '24h') out.timeFormat = r.timeFormat
  if (r.weekStartDay === 'sunday' || r.weekStartDay === 'monday') out.weekStartDay = r.weekStartDay
  if (r.defaultView === 'day' || r.defaultView === 'week' || r.defaultView === 'month') {
    out.defaultView = r.defaultView
  }
  if (typeof r.autoLaunch === 'boolean') out.autoLaunch = r.autoLaunch
  if (typeof r.userEmail === 'string' && r.userEmail.length > 0) {
    out.userEmail = r.userEmail
  } else if (r.userEmail === null) {
    out.userEmail = null
  }
  return out
}

export async function loadPreferences(): Promise<Preferences> {
  if (cached) return cached
  const path = prefsPath()
  if (!existsSync(path)) {
    cached = { ...DEFAULT_PREFERENCES }
    return cached
  }
  try {
    const text = await readFile(path, 'utf8')
    cached = coerce(JSON.parse(text))
    return cached
  } catch {
    cached = { ...DEFAULT_PREFERENCES }
    return cached
  }
}

export async function savePreferences(partial: Partial<Preferences>): Promise<Preferences> {
  const current = cached ?? (await loadPreferences())
  const next: Preferences = coerce({ ...current, ...partial })
  await mkdir(prefsDir(), { recursive: true })
  await atomicWriteFile(prefsPath(), JSON.stringify(next, null, 2), 'utf8')
  cached = next
  applyAutoLaunch(next.autoLaunch)
  for (const cb of listeners) cb(next)
  return next
}

export function onPreferencesChanged(cb: (prefs: Preferences) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/**
 * Reflect prefs.autoLaunch into the OS login-item registry. Supported on
 * macOS and Windows; silently no-op on Linux.
 */
export function applyAutoLaunch(enabled: boolean): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
  } catch {
    // Ignore — non-fatal; user can re-toggle later.
  }
}
