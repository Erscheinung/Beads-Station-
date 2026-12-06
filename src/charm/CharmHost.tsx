// The only charm code in the startup bundle: it waits for the first paint and
// an idle moment, and then loads the real thing as a separate chunk. With the
// charm switched off, nothing is ever fetched.

import { lazy, Suspense, useEffect, useState } from 'react'
import { charmEnabled, useCharmPreferences } from '../state/charmPreferences'

const CharmLayer = lazy(() => import('./CharmLayer'))
const MascotView = lazy(() => import('./MascotView'))

type IdleWindow = Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (handle: number) => void }

/** True once the page has painted and gone quiet for a moment. */
function useAfterFirstPaint(wanted: boolean): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!wanted || ready) return
    const w = window as IdleWindow
    if (w.requestIdleCallback) {
      const handle = w.requestIdleCallback(() => setReady(true), { timeout: 3000 })
      return () => w.cancelIdleCallback?.(handle)
    }
    const handle = window.setTimeout(() => setReady(true), 1500)
    return () => window.clearTimeout(handle)
  }, [wanted, ready])
  return ready
}

/** Cat and idle scenes, mounted once at the app root. */
export function CharmHost() {
  const prefs = useCharmPreferences()
  const wanted = charmEnabled('cat', prefs) || charmEnabled('idle', prefs)
  const ready = useAfterFirstPaint(wanted)
  if (!wanted || !ready) return null
  return <Suspense fallback={null}><CharmLayer /></Suspense>
}

/** The status-bar face. */
export function CharmMascotSlot() {
  const prefs = useCharmPreferences()
  const wanted = charmEnabled('mascot', prefs)
  const ready = useAfterFirstPaint(wanted)
  if (!wanted || !ready) return null
  return <Suspense fallback={null}><MascotView /></Suspense>
}
