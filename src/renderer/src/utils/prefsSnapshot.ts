import { DEFAULT_PREFERENCES, type Preferences } from '../../../shared/types'

/**
 * Module-level mirror of the user's preferences for use from non-React code
 * (date formatters, etc.). Updated by App after IPC fetches/subscriptions.
 *
 * Re-renders on change happen via React state in App; this snapshot just
 * lets utility functions read the current values synchronously without
 * threading prefs through every callsite.
 */
let snapshot: Preferences = { ...DEFAULT_PREFERENCES }

export function setPrefsSnapshot(next: Preferences): void {
  snapshot = next
}

export function getPrefsSnapshot(): Preferences {
  return snapshot
}
