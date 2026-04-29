import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { electronMock, freshUserDataDir, getCurrentUserDataDir, resetUserDataDir, setSafeStorageAvailable } from '../electronMock'

vi.mock('electron', () => electronMock)

async function freshModule(): Promise<typeof import('../../src/main/storage')> {
  vi.resetModules()
  return await import('../../src/main/storage')
}

describe('storage', () => {
  beforeEach(() => {
    freshUserDataDir()
    setSafeStorageAvailable(true)
  })

  afterEach(() => {
    resetUserDataDir()
    setSafeStorageAvailable(true)
  })

  it('returns null when no config file exists', async () => {
    const { loadConfig } = await freshModule()
    expect(await loadConfig()).toBeNull()
  })

  it('saves and loads an encrypted config when safeStorage is available', async () => {
    const { saveConfig, loadConfig } = await freshModule()
    const cfg = {
      icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics',
      calendarName: 'Work',
      color: 'blue' as const
    }
    await saveConfig(cfg)
    const loaded = await loadConfig()
    expect(loaded).toEqual(cfg)
    // file should not be plain JSON when "encrypted"
    const bytes = readFileSync(join(getCurrentUserDataDir(), 'calendar-config.bin'))
    expect(bytes.toString('utf8').startsWith('enc:')).toBe(true)
    expect(readdirSync(getCurrentUserDataDir()).filter(name => name.endsWith('.tmp'))).toEqual([])
  })

  it('saves and loads plaintext when safeStorage is unavailable', async () => {
    setSafeStorageAvailable(false)
    const { saveConfig, loadConfig } = await freshModule()
    const cfg = {
      icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'
    }
    await saveConfig(cfg)
    const loaded = await loadConfig()
    expect(loaded).toEqual(cfg)

    const bytes = readFileSync(join(getCurrentUserDataDir(), 'calendar-config.bin'))
    expect(bytes.toString('utf8')).toBe(JSON.stringify(cfg))
  })

  it('returns null on read error / decrypt failure', async () => {
    const dir = getCurrentUserDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'calendar-config.bin'), 'plain text not encrypted')
    setSafeStorageAvailable(true) // forces decryptString path which throws

    const { loadConfig } = await freshModule()
    expect(await loadConfig()).toBeNull()
  })

  it('clearConfig removes the file', async () => {
    const { saveConfig, clearConfig } = await freshModule()
    await saveConfig({ icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' })
    expect(existsSync(join(getCurrentUserDataDir(), 'calendar-config.bin'))).toBe(true)
    await clearConfig()
    expect(existsSync(join(getCurrentUserDataDir(), 'calendar-config.bin'))).toBe(false)
  })

  it('clearConfig is a no-op when no file exists', async () => {
    const { clearConfig } = await freshModule()
    await expect(clearConfig()).resolves.toBeUndefined()
  })

  it('falls back from decryption to JSON parsing when safeStorage flips to unavailable', async () => {
    setSafeStorageAvailable(false)
    const { saveConfig } = await freshModule()
    await saveConfig({ icsUrl: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' })
    setSafeStorageAvailable(false)
    const { loadConfig } = await freshModule()
    const r = await loadConfig()
    expect(r?.icsUrl).toContain('basic.ics')
  })
})
