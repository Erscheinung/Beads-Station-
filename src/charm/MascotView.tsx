import { useEffect, useReducer, useRef } from 'react'
import { activeTerminalPaneId, useTermPanes } from '../state/termPanes'
import { usePaneUsage } from '../state/paneUsage'
import { lastAgentEvent, lastInputTime, lastOutputAtOf, subscribeOutputPulse, subscribePaneEvents } from '../state/charmSignals'
import { prefersReducedMotion } from '../state/charmPreferences'
import { deriveMascot, DONE_FACE_MS, ERROR_FACE_MS, faceAtStep, WORKING_FRAME_MS } from './mascot'
import './charm.css'

/** The agent-mood face. One interval runs only while the face shows "working" (or a countdown). */
export default function MascotView() {
  useTermPanes()
  const paneId = activeTerminalPaneId()
  const usage = usePaneUsage(paneId)
  const [step, advance] = useReducer((value: number) => value + 1, 0)

  const view = deriveMascot({
    hasAgent: usage !== null,
    lastOutputAt: lastOutputAtOf(paneId),
    lastInputAt: lastInputTime(),
    event: lastAgentEvent(paneId),
    usage,
    now: performance.now(),
    wallNow: Date.now(),
  })

  const moodRef = useRef(view.mood)
  moodRef.current = view.mood

  // Re-derive when something happens: output (at most once a second) or an event.
  useEffect(() => {
    const offPulse = subscribeOutputPulse(advance)
    const offEvents = subscribePaneEvents(advance)
    // Typing answers a waiting, done or error face; other keystrokes change nothing.
    const onKey = () => { if (moodRef.current === 'waiting' || moodRef.current === 'done' || moodRef.current === 'error') advance() }
    window.addEventListener('keydown', onKey, { capture: true, passive: true })
    return () => { offPulse(); offEvents(); window.removeEventListener('keydown', onKey, { capture: true }) }
  }, [])

  const animated = view.mood === 'working' && !prefersReducedMotion()
  const counting = view.mood === 'asleep'
  useEffect(() => {
    if (!animated && !counting) return
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') advance() }, counting ? 30_000 : WORKING_FRAME_MS)
    return () => window.clearInterval(id)
  }, [animated, counting])

  // A done or error face fades back to idle by itself: one timeout, no polling.
  const eventAt = lastAgentEvent(paneId)?.at ?? 0
  useEffect(() => {
    if (view.mood !== 'done' && view.mood !== 'error') return
    const limit = view.mood === 'done' ? DONE_FACE_MS : ERROR_FACE_MS
    const id = window.setTimeout(advance, Math.max(0, limit - (Date.now() - eventAt)) + 50)
    return () => window.clearTimeout(id)
  }, [view.mood, eventAt])

  return (
    <span className="bs-mascot" data-testid="charm-mascot" data-mood={view.mood} title={view.tip} aria-label={`Agent mood: ${view.tip}`}>
      {animated ? faceAtStep(view, step) : view.face}
    </span>
  )
}
