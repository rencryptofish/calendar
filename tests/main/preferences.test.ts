import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { electronMock, freshUserDataDir, getCurrentUserDataDir, resetUserDataDir } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModule(): Promise<typeof import('../../src/main/preferences')> {
  vi.resetModules()
  return await import('../../src/main/preferences')
}

describe('preferences', () => {
  beforeEach(() => {
    freshUserDataDir()
  })

  afterEach(() => {
    resetUserDataDir()
    vi.restoreAllMocks()
  })

  it('returns DEFAULT_PREFERENCES when no file exists', async () => {
    const { loadPreferences } = await freshModule()
    const prefs = await loadPreferences()
    expect(prefs).toEqual({
      theme: 'dark',
      timeFormat: '12h',
      weekStartDay: 'sunday',
      defaultView: 'week',
      autoLaunch: false,
      userEmail: null
    })
  })

  it('caches the loaded value across subsequent calls', async () => {
    const mod = await freshModule()
    const a = await mod.loadPreferences()
    const b = await mod.loadPreferences()
    expect(a).toBe(b)
  })

  it('reads and coerces an existing prefs file', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'preferences.json'),
      JSON.stringify({
        theme: 'light',
        timeFormat: '24h',
        weekStartDay: 'monday',
        defaultView: 'day',
        autoLaunch: true,
        userEmail: 'a@b.com'
      })
    )
    const { loadPreferences } = await freshModule()
    expect(await loadPreferences()).toEqual({
      theme: 'light',
      timeFormat: '24h',
      weekStartDay: 'monday',
      defaultView: 'day',
      autoLaunch: true,
      userEmail: 'a@b.com'
    })
  })

  it('falls back to defaults on bad JSON', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'preferences.json'), '{ not json')
    const { loadPreferences } = await freshModule()
    const prefs = await loadPreferences()
    expect(prefs.theme).toBe('dark')
  })

  it('ignores invalid field types in saved file', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'preferences.json'),
      JSON.stringify({
        theme: 'rainbow',
        timeFormat: 12,
        weekStartDay: null,
        defaultView: 'year',
        autoLaunch: 'yes',
        userEmail: 5
      })
    )
    const { loadPreferences } = await freshModule()
    const prefs = await loadPreferences()
    expect(prefs.theme).toBe('dark')
    expect(prefs.timeFormat).toBe('12h')
    expect(prefs.weekStartDay).toBe('sunday')
    expect(prefs.defaultView).toBe('week')
    expect(prefs.autoLaunch).toBe(false)
    expect(prefs.userEmail).toBeNull()
  })

  it('coerces non-object root to defaults', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'preferences.json'), '"a string"')
    const { loadPreferences } = await freshModule()
    const prefs = await loadPreferences()
    expect(prefs.theme).toBe('dark')
  })

  it('saves a partial update and persists to disk', async () => {
    const dir = getCurrentUserDataDir()
    const { savePreferences } = await freshModule()
    const updated = await savePreferences({ theme: 'light', timeFormat: '24h' })
    expect(updated.theme).toBe('light')
    expect(updated.timeFormat).toBe('24h')

    const onDisk = JSON.parse(readFileSync(join(dir, 'preferences.json'), 'utf8'))
    expect(onDisk.theme).toBe('light')
    expect(onDisk.timeFormat).toBe('24h')
    expect(readdirSync(dir).filter(name => name.endsWith('.tmp'))).toEqual([])
  })

  it('notifies subscribers on save', async () => {
    const { savePreferences, onPreferencesChanged } = await freshModule()
    const cb = vi.fn()
    const off = onPreferencesChanged(cb)
    await savePreferences({ theme: 'light' })
    expect(cb).toHaveBeenCalledTimes(1)
    expect(cb.mock.calls[0]![0]!.theme).toBe('light')
    off()
    await savePreferences({ theme: 'dark' })
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('coerces an explicit null userEmail through save', async () => {
    const { savePreferences } = await freshModule()
    const r = await savePreferences({ userEmail: null })
    expect(r.userEmail).toBeNull()
  })

  it('keeps an empty-string userEmail as null', async () => {
    const { savePreferences } = await freshModule()
    const r = await savePreferences({ userEmail: '' })
    expect(r.userEmail).toBeNull()
  })

  it('applyAutoLaunch is a no-op on linux', async () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    const setSpy = vi.spyOn(electronMock.app, 'setLoginItemSettings')
    const { applyAutoLaunch } = await freshModule()
    applyAutoLaunch(true)
    expect(setSpy).not.toHaveBeenCalled()
    Object.defineProperty(process, 'platform', original)
  })

  it('applyAutoLaunch swallows errors from setLoginItemSettings', async () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    const spy = vi.spyOn(electronMock.app, 'setLoginItemSettings').mockImplementationOnce(() => {
      throw new Error('boom')
    })
    const { applyAutoLaunch } = await freshModule()
    expect(() => applyAutoLaunch(true)).not.toThrow()
    expect(spy).toHaveBeenCalled()
    Object.defineProperty(process, 'platform', original)
  })

  it('applyAutoLaunch passes through to electron on darwin', async () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    const spy = vi.spyOn(electronMock.app, 'setLoginItemSettings')
    const { applyAutoLaunch } = await freshModule()
    applyAutoLaunch(true)
    expect(spy).toHaveBeenCalledWith({ openAtLogin: true })
    Object.defineProperty(process, 'platform', original)
  })

  it('uses cached prefs as the base for partial save', async () => {
    const { loadPreferences, savePreferences } = await freshModule()
    await loadPreferences()
    const updated = await savePreferences({ defaultView: 'month' })
    expect(updated.defaultView).toBe('month')
    // theme was never touched but should remain at default
    expect(updated.theme).toBe('dark')
  })

  it('does not throw when unsubscribing twice', async () => {
    const { onPreferencesChanged } = await freshModule()
    const off = onPreferencesChanged(() => {})
    off()
    expect(() => off()).not.toThrow()
  })

  it('savePreferences without a prior load loads from disk first', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'preferences.json'),
      JSON.stringify({ theme: 'light' })
    )
    const { savePreferences } = await freshModule()
    const r = await savePreferences({ timeFormat: '24h' })
    expect(r.theme).toBe('light')
    expect(r.timeFormat).toBe('24h')
  })

  it('writes the file in the userData dir created by app.getPath', async () => {
    const dir = getCurrentUserDataDir()
    const { savePreferences } = await freshModule()
    await savePreferences({})
    expect(existsSync(join(dir, 'preferences.json'))).toBe(true)
  })
})
