import { describe, it, expect } from 'vitest'
import {
  findValidatedMeetingLink,
  validateMeetingUrl
} from '../../src/main/meeting-links'

describe('validateMeetingUrl', () => {
  describe('Google Meet', () => {
    it('accepts a standard meet room URL', () => {
      expect(validateMeetingUrl('https://meet.google.com/abc-defg-hij')).toEqual({
        provider: 'meet',
        url: 'https://meet.google.com/abc-defg-hij'
      })
    })

    it('accepts a meet room URL with trailing slash', () => {
      expect(validateMeetingUrl('https://meet.google.com/abc-defg-hij/')).toEqual({
        provider: 'meet',
        url: 'https://meet.google.com/abc-defg-hij/'
      })
    })

    it('accepts a /lookup/ alias URL', () => {
      expect(validateMeetingUrl('https://meet.google.com/lookup/x_abc-123')).toEqual({
        provider: 'meet',
        url: 'https://meet.google.com/lookup/x_abc-123'
      })
    })

    it('is case-insensitive about hostname casing', () => {
      const r = validateMeetingUrl('https://Meet.Google.Com/abc-defg-hij')
      expect(r?.provider).toBe('meet')
    })

    it('rejects bare meet.google.com', () => {
      expect(validateMeetingUrl('https://meet.google.com/')).toBeNull()
    })

    it('rejects marketing pages on meet.google.com', () => {
      expect(validateMeetingUrl('https://meet.google.com/about')).toBeNull()
    })

    it('rejects malformed room codes', () => {
      expect(validateMeetingUrl('https://meet.google.com/abcd-efg-hij')).toBeNull()
      expect(validateMeetingUrl('https://meet.google.com/abc-defg')).toBeNull()
    })
  })

  describe('Zoom', () => {
    it('accepts /j/ join URLs', () => {
      expect(validateMeetingUrl('https://zoom.us/j/12345678')).toEqual({
        provider: 'zoom',
        url: 'https://zoom.us/j/12345678'
      })
    })

    it('accepts subdomain Zoom URLs', () => {
      expect(validateMeetingUrl('https://example.zoom.us/j/123456789012')?.provider).toBe('zoom')
    })

    it('accepts /w/ URLs', () => {
      expect(validateMeetingUrl('https://zoom.us/w/12345678')?.provider).toBe('zoom')
    })

    it('accepts /wc/join/ URLs', () => {
      expect(validateMeetingUrl('https://zoom.us/wc/join/12345678')?.provider).toBe('zoom')
    })

    it('accepts /wc/<id>/join URLs', () => {
      expect(validateMeetingUrl('https://zoom.us/wc/12345678/join')?.provider).toBe('zoom')
    })

    it('accepts /s/ URLs', () => {
      expect(validateMeetingUrl('https://zoom.us/s/12345678')?.provider).toBe('zoom')
    })

    it('accepts /my/ personal links', () => {
      expect(validateMeetingUrl('https://zoom.us/my/alice')?.provider).toBe('zoom')
    })

    it('accepts zoomgov hosts', () => {
      expect(validateMeetingUrl('https://zoomgov.com/j/12345678')?.provider).toBe('zoom')
      expect(validateMeetingUrl('https://my.zoomgov.com/j/12345678')?.provider).toBe('zoom')
    })

    it('rejects help and billing pages', () => {
      expect(validateMeetingUrl('https://zoom.us/support')).toBeNull()
      expect(validateMeetingUrl('https://zoom.us/billing')).toBeNull()
    })

    it('rejects non-zoom hosts', () => {
      expect(validateMeetingUrl('https://zoomers.com/j/12345678')).toBeNull()
    })

    it('rejects too-short meeting ids', () => {
      expect(validateMeetingUrl('https://zoom.us/j/123')).toBeNull()
    })
  })

  describe('protocol guard', () => {
    it('rejects http:// URLs', () => {
      expect(validateMeetingUrl('http://meet.google.com/abc-defg-hij')).toBeNull()
    })

    it('rejects garbage strings', () => {
      expect(validateMeetingUrl('not a url')).toBeNull()
      expect(validateMeetingUrl('')).toBeNull()
    })

    it('rejects unrelated services', () => {
      expect(validateMeetingUrl('https://teams.microsoft.com/l/meetup-join/x')).toBeNull()
      expect(validateMeetingUrl('https://example.com/zoom/j/12345678')).toBeNull()
    })
  })
})

describe('findValidatedMeetingLink', () => {
  it('returns null for empty haystacks', () => {
    expect(findValidatedMeetingLink()).toBeNull()
    expect(findValidatedMeetingLink(undefined, undefined)).toBeNull()
    expect(findValidatedMeetingLink('')).toBeNull()
  })

  it('matches a haystack that is itself a valid URL', () => {
    expect(
      findValidatedMeetingLink('https://meet.google.com/abc-defg-hij')
    )?.toEqual({ provider: 'meet', url: 'https://meet.google.com/abc-defg-hij' })
  })

  it('extracts a URL embedded in description text', () => {
    const text = 'Hi all, please join here: https://zoom.us/j/12345678 — see you!'
    const r = findValidatedMeetingLink(text)
    expect(r?.provider).toBe('zoom')
    expect(r?.url).toBe('https://zoom.us/j/12345678')
  })

  it('strips trailing punctuation from extracted URLs', () => {
    const text = 'Join: https://meet.google.com/abc-defg-hij.'
    const r = findValidatedMeetingLink(text)
    expect(r?.url).toBe('https://meet.google.com/abc-defg-hij')
  })

  it('skips a haystack with no URL match', () => {
    const r = findValidatedMeetingLink('no url here', 'https://zoom.us/j/12345678')
    expect(r?.provider).toBe('zoom')
  })

  it('returns the first valid match across haystacks', () => {
    const r = findValidatedMeetingLink(
      'invalid https://example.com/x',
      'valid https://meet.google.com/abc-defg-hij'
    )
    expect(r?.provider).toBe('meet')
  })

  it('returns null when nothing valid is found', () => {
    const r = findValidatedMeetingLink('look here', 'https://example.com/path')
    expect(r).toBeNull()
  })

  it('skips falsy haystacks but searches remaining ones', () => {
    const r = findValidatedMeetingLink(undefined, '', 'https://zoom.us/j/87654321')
    expect(r?.provider).toBe('zoom')
  })

  it('trims whitespace before direct match', () => {
    const r = findValidatedMeetingLink('  https://meet.google.com/abc-defg-hij  ')
    expect(r?.provider).toBe('meet')
  })
})
