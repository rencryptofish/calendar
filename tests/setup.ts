/**
 * Global test setup. Loads jest-dom matchers when running in a DOM environment
 * and exposes a fresh tmp dir per test for code paths that hit `app.getPath`.
 */
import { afterEach, vi } from 'vitest'

// jsdom-specific extras: jest-dom matchers, scroll/intersect shims.
declare global {
  // eslint-disable-next-line no-var
  var __TEST_USERDATA__: string | undefined
}

if (typeof window !== 'undefined') {
  await import('@testing-library/jest-dom/vitest')

  // jsdom doesn't ship matchMedia or IntersectionObserver — components that
  // touch them via libraries would otherwise blow up. Our renderer code
  // doesn't currently use either, but adding lightweight stubs avoids
  // surprises if a transitive dep does.
  if (!window.matchMedia) {
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false
    })) as unknown as typeof window.matchMedia
  }
}

afterEach(() => {
  vi.useRealTimers()
})
