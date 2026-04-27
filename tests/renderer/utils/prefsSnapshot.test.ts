import { describe, expect, it } from 'vitest'
import { getPrefsSnapshot, setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

describe('prefsSnapshot', () => {
  it('starts with DEFAULT_PREFERENCES', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
    expect(getPrefsSnapshot()).toEqual(DEFAULT_PREFERENCES)
  })

  it('sets and reads the snapshot', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, theme: 'light' })
    expect(getPrefsSnapshot().theme).toBe('light')
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES })
  })
})
