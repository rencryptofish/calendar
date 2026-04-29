import { app, safeStorage } from 'electron'
import { readFile, unlink, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFile } from './atomic-file'
import type { CalendarConfig } from '../shared/types'

function configDir(): string {
  return app.getPath('userData')
}

function configPath(): string {
  return join(configDir(), 'calendar-config.bin')
}

export async function loadConfig(): Promise<CalendarConfig | null> {
  const path = configPath()
  if (!existsSync(path)) return null
  try {
    const bytes = await readFile(path)
    if (safeStorage.isEncryptionAvailable()) {
      const json = safeStorage.decryptString(bytes)
      return JSON.parse(json) as CalendarConfig
    }
    return JSON.parse(bytes.toString('utf8')) as CalendarConfig
  } catch {
    return null
  }
}

export async function saveConfig(cfg: CalendarConfig): Promise<void> {
  await mkdir(configDir(), { recursive: true })
  const json = JSON.stringify(cfg)
  const out = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(json)
    : Buffer.from(json, 'utf8')
  await atomicWriteFile(configPath(), out)
}

export async function clearConfig(): Promise<void> {
  const path = configPath()
  if (existsSync(path)) await unlink(path)
}
