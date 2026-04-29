import { open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function atomicWriteFile(
  path: string,
  data: string | Uint8Array,
  encoding?: BufferEncoding
): Promise<void> {
  const tmpPath = `${path}.${process.pid}.${Date.now()}.tmp`
  let committed = false

  try {
    const file = await open(tmpPath, 'w')
    try {
      if (typeof data === 'string') {
        await file.writeFile(data, encoding)
      } else {
        await file.writeFile(data)
      }
      await file.sync()
    } finally {
      await file.close()
    }

    await rename(tmpPath, path)
    committed = true
    await syncDirectory(dirname(path))
  } finally {
    if (!committed) {
      await rm(tmpPath, { force: true }).catch(() => {})
    }
  }
}

async function syncDirectory(path: string): Promise<void> {
  try {
    const dir = await open(path, 'r')
    try {
      await dir.sync()
    } finally {
      await dir.close()
    }
  } catch {
    // Directory fsync is best-effort across platforms/filesystems.
  }
}
