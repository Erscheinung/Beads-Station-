// Small pure helpers for Peek (0.2.7), kept apart so they are easy to test.

export type PeekPlatform = 'mac' | 'windows' | 'linux'

/**
 * Which desktop the app runs on, for button labels: Quick Look exists only on
 * macOS. The browser test harness has no Tauri and counts as macOS (the app's
 * home), unless a test sets `window.__bsPlatform`.
 */
export function peekPlatform(): PeekPlatform {
  const forced = (window as { __bsPlatform?: PeekPlatform }).__bsPlatform
  if (forced) return forced
  // The mock IPC harness defines Tauri's internals too, so check for it explicitly.
  if (import.meta.env.VITE_LIVE_MOCK || !('__TAURI_INTERNALS__' in window)) return 'mac'
  const agent = navigator.userAgent
  if (/Mac/i.test(agent)) return 'mac'
  if (/Windows/i.test(agent)) return 'windows'
  return 'linux'
}

/** The next index when stepping through `count` files, wrapping around; null when there is nowhere to go. */
export function stepIndex(position: number, count: number, by: 1 | -1): number | null {
  if (count < 2 || position < 0) return null
  return (position + by + count) % count
}
