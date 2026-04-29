/**
 * Reusable electron mock shared across main-process tests.
 *
 * `app.getPath('userData')` is redirected to a per-test tmp dir; everything
 * else returns benign no-ops. Tests opt in via `vi.mock('electron', ...)`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let currentDir: string | null = null

export function freshUserDataDir(prefix = 'cal-test-'): string {
  if (currentDir) {
    try { rmSync(currentDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
  currentDir = mkdtempSync(join(tmpdir(), prefix))
  return currentDir
}

export function getCurrentUserDataDir(): string {
  if (!currentDir) currentDir = freshUserDataDir()
  return currentDir
}

export function resetUserDataDir(): void {
  if (currentDir) {
    try { rmSync(currentDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
  currentDir = null
}

const safeStorageState = {
  available: true
}

export function setSafeStorageAvailable(v: boolean): void {
  safeStorageState.available = v
}

export const electronMock = {
  app: {
    getPath: (kind: string): string => {
      if (kind === 'userData') return getCurrentUserDataDir()
      return getCurrentUserDataDir()
    },
    setLoginItemSettings: (..._args: unknown[]): void => {
      /* no-op */
    },
    whenReady: () => Promise.resolve(),
    on: (..._args: unknown[]): void => { /* no-op */ },
    quit: (): void => { /* no-op */ },
    focus: (..._args: unknown[]): void => { /* no-op */ }
  },
  safeStorage: {
    isEncryptionAvailable: (): boolean => safeStorageState.available,
    encryptString: (s: string): Buffer => Buffer.from(`enc:${s}`, 'utf8'),
    decryptString: (b: Buffer): string => {
      const s = b.toString('utf8')
      if (!s.startsWith('enc:')) throw new Error('not encrypted')
      return s.slice(4)
    }
  },
  ipcMain: {
    handlers: new Map<string, (...args: unknown[]) => unknown>(),
    handle: function (channel: string, fn: (...args: unknown[]) => unknown): void {
      this.handlers.set(channel, fn)
    },
    invoke: function (channel: string, ...args: unknown[]): unknown {
      const fn = this.handlers.get(channel)
      if (!fn) throw new Error(`No handler for ${channel}`)
      return fn({} as unknown, ...args)
    },
    reset: function (): void {
      this.handlers.clear()
    }
  },
  shell: {
    openExternal: (..._args: unknown[]): Promise<void> => Promise.resolve()
  },
  BrowserWindow: class {
    static instances: unknown[] = []
    private _destroyed = false
    private _visible = false
    private _focused = false
    webContents = {
      send: (..._args: unknown[]): void => { /* no-op */ },
      isLoading: (): boolean => false,
      setWindowOpenHandler: (..._args: unknown[]): void => { /* no-op */ }
    }
    constructor(_opts?: unknown) {
      ;(this.constructor as typeof Object & { instances: unknown[] }).instances.push(this)
    }
    private assertAlive(): void {
      if (this._destroyed) throw new TypeError('Object has been destroyed')
    }
    setAlwaysOnTop(..._args: unknown[]): void { /* no-op */ }
    setVisibleOnAllWorkspaces(..._args: unknown[]): void { /* no-op */ }
    loadURL(..._args: unknown[]): void { /* no-op */ }
    loadFile(..._args: unknown[]): void { /* no-op */ }
    on(..._args: unknown[]): void { /* no-op */ }
    once(..._args: unknown[]): void { /* no-op */ }
    show(): void { this.assertAlive(); this._visible = true }
    showInactive(): void { this.assertAlive(); this._visible = true }
    hide(): void { this.assertAlive(); this._visible = false }
    focus(): void { this.assertAlive(); this._focused = true }
    isVisible(): boolean { this.assertAlive(); return this._visible }
    isFocused(): boolean { this.assertAlive(); return this._focused }
    isDestroyed(): boolean { return this._destroyed }
    destroy(): void { this._destroyed = true }
    setBounds(..._args: unknown[]): void { this.assertAlive() }
  },
  Tray: class {
    static instances: unknown[] = []
    private _title = ''
    private _menu: unknown = null
    private _listeners: Record<string, ((...a: unknown[]) => void)[]> = {}
    constructor(_icon?: unknown) {
      ;(this.constructor as typeof Object & { instances: unknown[] }).instances.push(this)
    }
    setToolTip(_t: string): void { /* no-op */ }
    setTitle(t: string): void { this._title = t }
    setContextMenu(menu: unknown): void { this._menu = menu }
    on(event: string, fn: (...a: unknown[]) => void): void {
      const arr = this._listeners[event] ?? []
      arr.push(fn)
      this._listeners[event] = arr
    }
    fire(event: string, ...args: unknown[]): void {
      for (const fn of this._listeners[event] ?? []) fn(...args)
    }
    destroy(): void { /* no-op */ }
    getTitle(): string { return this._title }
    getMenu(): unknown { return this._menu }
  },
  Menu: {
    buildFromTemplate: (template: unknown[]): { template: unknown[] } => ({ template })
  },
  nativeImage: {
    createFromDataURL: (_url: string): { setTemplateImage: (b: boolean) => void } => ({
      setTemplateImage: (_b: boolean): void => { /* no-op */ }
    })
  },
  screen: {
    getPrimaryDisplay: (): { workArea: { x: number; y: number; width: number; height: number } } => ({
      workArea: { x: 0, y: 0, width: 1440, height: 900 }
    })
  },
  contextBridge: {
    exposed: new Map<string, unknown>(),
    exposeInMainWorld: function (key: string, value: unknown): void {
      this.exposed.set(key, value)
    },
    reset: function (): void {
      this.exposed.clear()
    }
  },
  ipcRenderer: {
    listeners: new Map<string, ((...a: unknown[]) => void)[]>(),
    invokeImpl: null as null | ((channel: string, ...args: unknown[]) => unknown),
    invoke: function (channel: string, ...args: unknown[]): Promise<unknown> {
      if (this.invokeImpl) return Promise.resolve(this.invokeImpl(channel, ...args))
      return Promise.resolve()
    },
    on: function (channel: string, fn: (...a: unknown[]) => void): void {
      const arr = this.listeners.get(channel) ?? []
      arr.push(fn)
      this.listeners.set(channel, arr)
    },
    removeListener: function (channel: string, fn: (...a: unknown[]) => void): void {
      const arr = this.listeners.get(channel) ?? []
      this.listeners.set(channel, arr.filter(f => f !== fn))
    },
    fire: function (channel: string, ...args: unknown[]): void {
      const arr = this.listeners.get(channel) ?? []
      for (const fn of arr) fn(...args)
    },
    reset: function (): void {
      this.listeners.clear()
      this.invokeImpl = null
    }
  }
}
