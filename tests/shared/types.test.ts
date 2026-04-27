import { describe, it, expect } from 'vitest'
import { DEFAULT_PREFERENCES } from '../../src/shared/types'

describe('DEFAULT_PREFERENCES', () => {
  it('has expected defaults', () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      theme: 'dark',
      timeFormat: '12h',
      weekStartDay: 'sunday',
      defaultView: 'week',
      autoLaunch: false,
      userEmail: null
    })
  })
})
