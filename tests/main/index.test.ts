import { describe, expect, it, vi } from 'vitest'
import { electronMock } from '../electronMock'

vi.mock('electron', () => electronMock)

describe('main index external URL validation', () => {
  it('allows only safe external URL protocols', async () => {
    vi.resetModules()
    const { isSafeExternalUrl } = await import('../../src/main/index')
    expect(isSafeExternalUrl('https://example.com')).toBe(true)
    expect(isSafeExternalUrl('http://example.com')).toBe(true)
    expect(isSafeExternalUrl('mailto:user@example.com')).toBe(true)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('file:///tmp/a')).toBe(false)
    expect(isSafeExternalUrl('not a url')).toBe(false)
  })
})
