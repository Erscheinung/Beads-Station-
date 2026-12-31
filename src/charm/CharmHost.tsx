// The only charm code in the startup bundle: it waits for the first paint and
// an idle moment, and then loads the real thing as a separate chunk. An explicit
// request can also wake it, unless the master switch is off.

import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { charmEnabled, useCharmPreferences, SCENE_IDS, type SceneId } from '../state/charmPreferences'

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

export type CharmRequest = { kind: 'games' } | { kind: 'scene'; id?: SceneId }

/** Cat and idle scenes, mounted once at the app root. */
export function CharmHost() {
  const prefs = useCharmPreferences()
  const wanted = charmEnabled('cat', prefs) || charmEnabled('idle', prefs)
  const ready = useAfterFirstPaint(wanted)
  const [request, setRequest] = useState<CharmRequest | null>(null)
  useEffect(() => {
    if (prefs.reduceAll) { setRequest(null); return }
    const games = () => setRequest({ kind: 'games' })
    const scene = (event: Event) => {
      const detail = (event as CustomEvent).detail
      const id = typeof detail === 'string' ? detail : detail?.id
      setRequest({ kind: 'scene', id: SCENE_IDS.includes(id) ? id : undefined })
    }
    window.addEventListener('charm:games', games)
    window.addEventListener('charm:scene', scene)
    return () => {
      window.removeEventListener('charm:games', games)
      window.removeEventListener('charm:scene', scene)
    }
  }, [prefs.reduceAll])
  const dismiss = useCallback(() => setRequest(null), [])
  if (prefs.reduceAll || (!request && (!wanted || !ready))) return null
  return <Suspense fallback={null}><CharmLayer request={request} dismiss={dismiss} /></Suspense>
}

/** The status-bar face. */
export function CharmMascotSlot() {
  const prefs = useCharmPreferences()
  const wanted = charmEnabled('mascot', prefs)
  const ready = useAfterFirstPaint(wanted)
  if (!wanted || !ready) return null
  return <Suspense fallback={null}><MascotView /></Suspense>
}
