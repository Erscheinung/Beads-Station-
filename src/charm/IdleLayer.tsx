// The idle scene: after a quiet spell, an opaque layer with an ASCII scene over
// the whole window. It never takes input. Any key or pointer use dismisses it,
// and that event is only observed (capture phase, never stopped or prevented),
// so the keystroke that wakes the app still reaches the terminal.

import { useEffect, useRef, useState } from 'react'
import { charmTimeScale, SCENE_LABEL, type CharmPreferences, type IdleArea, type SceneId } from '../state/charmPreferences'
import { isHeavyOutput, lastAnyOutputAt, subscribeOutputPulse } from '../state/charmSignals'
import { getHeadlessRuns } from '../state/headlessWatch'
import { activePaneId } from '../state/termPanes'
import type { CharmRequest } from './CharmHost'
import { createIdle, dismissesIdle, idleActivity, idleTick, nextIdleCheck, pickRegion, setThreshold, type IdleContext, type IdleState, type Region } from './idle'
import { chooseScene, createScene, frameHtml, SCENE_FPS, type Scene } from './scenes'

const BUSY_OUTPUT_MS = 15_000
const CHAR_WIDTH_PX = 8.4
const LINE_HEIGHT_PX = 17

let appearances = 0

function context(): IdleContext {
  const now = performance.now()
  const output = lastAnyOutputAt()
  return {
    busy: (output > 0 && now - output < BUSY_OUTPUT_MS / charmTimeScale()) || isHeavyOutput(now) || getHeadlessRuns().some(run => run.alive),
    modalOpen: document.querySelector('dialog[open], [role="dialog"]') !== null,
    hidden: document.hidden,
  }
}

const rectOf = (element: Element | null | undefined): Region | null => {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null
}

/** Reads the pane layout once, when a scene is about to appear. */
function regionFor(area: IdleArea): Region | null | 'none' {
  if (area === 'full') return null
  const panes = Array.from(document.querySelectorAll('[data-pane-id]'))
  const focusedElement = document.activeElement?.closest('[data-pane-id]') ?? panes.find(pane => pane.getAttribute('data-pane-id') === activePaneId())
  const focused = rectOf(focusedElement)
  const others = panes.filter(pane => pane !== focusedElement).map(rectOf).filter((rect): rect is Region => rect !== null)
  return pickRegion(area, { width: window.innerWidth, height: window.innerHeight }, focused, others)
}

export function IdleLayer({ minutes, choice, area = 'full', request, dismiss }: {
  minutes: number; choice: CharmPreferences['scene']; area?: IdleArea
  request?: Extract<CharmRequest, { kind: 'scene' }>; dismiss?: () => void
}) {
  const thresholdMs = (minutes * 60_000) / charmTimeScale()
  const stateRef = useRef<IdleState>(createIdle(performance.now(), thresholdMs))
  const timer = useRef<number | null>(null)
  const [shown, setShown] = useState<{ id: SceneId; region: Region | null | 'none' } | null>(null)
  const scene = shown?.id ?? null
  const setScene = (value: SceneId | null) => setShown(value === null ? null : { id: value, region: regionFor(areaRef.current) })
  const preRef = useRef<HTMLPreElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const armRef = useRef<(() => void) | null>(null)
  const choiceRef = useRef(choice)
  choiceRef.current = choice
  const areaRef = useRef(area)
  areaRef.current = area

  // An explicit request also works without an empty pane or an idle timer.
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss
  useEffect(() => {
    if (!request) return
    stateRef.current.showing = true
    setShown({ id: request.id ?? chooseScene(choiceRef.current, appearances++), region: null })
  }, [request])

  // Keep the threshold current without losing the last-activity time.
  useEffect(() => { stateRef.current = setThreshold(stateRef.current, thresholdMs) }, [thresholdMs])

  useEffect(() => {
    let lastX = -1, lastY = -1
    const clear = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null } }
    const arm = () => {
      clear()
      if (document.hidden) return
      const at = nextIdleCheck(stateRef.current, performance.now(), context())
      if (at === null) return
      timer.current = window.setTimeout(() => {
        timer.current = null
        const now = performance.now()
        stateRef.current = idleTick(stateRef.current, now, context())
        if (stateRef.current.showing) setScene(chooseScene(choiceRef.current, appearances++))
        else arm()
      }, Math.max(0, at - performance.now()))
    }
    armRef.current = arm
    const onInput = (event: Event) => {
      const now = performance.now()
      let moved = Infinity
      if (event.type === 'pointermove') {
        const pointer = event as PointerEvent
        moved = lastX < 0 ? 0 : Math.hypot(pointer.clientX - lastX, pointer.clientY - lastY)
        if (!stateRef.current.showing || moved >= 3) { lastX = pointer.clientX; lastY = pointer.clientY }
        if (!stateRef.current.showing) { stateRef.current.lastActivityAt = now; return }
      }
      if (stateRef.current.showing && !dismissesIdle(event.type, moved)) return
      const result = idleActivity(stateRef.current, now)
      stateRef.current = result.state
      if (result.dismissed) { setScene(null); dismissRef.current?.(); arm() }
    }
    const onVisibility = () => {
      if (!document.hidden) { arm(); return }
      clear()
      if (stateRef.current.showing) {
        stateRef.current = idleActivity(stateRef.current, performance.now()).state
        setScene(null)
        dismissRef.current?.()
      }
    }
    // Listeners observe only: no preventDefault, no stopPropagation.
    const types = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const
    for (const type of types) window.addEventListener(type, onInput, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    arm()
    return () => {
      clear()
      for (const type of types) window.removeEventListener(type, onInput, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // While a scene is up: one rAF loop at ~12 fps, and a watch for work starting.
  useEffect(() => {
    if (!scene) return
    const pre = preRef.current, layer = layerRef.current
    if (!pre || !layer) return
    const region = shown?.region
    const cols = Math.floor((region && region !== 'none' ? region.width : window.innerWidth) / CHAR_WIDTH_PX)
    const rows = Math.floor((region && region !== 'none' ? region.height : window.innerHeight) / LINE_HEIGHT_PX)
    const generator: Scene = createScene(scene, cols, rows, Math.floor(Math.random() * 2 ** 31))
    const paint = () => { pre.innerHTML = frameHtml(generator.render(), generator.tones()) }
    paint()
    let raf = 0, last = 0, accumulated = 0
    const interval = 1000 / SCENE_FPS
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) { last = 0; return }
      accumulated += last ? time - last : 0
      last = time
      if (accumulated < interval) return
      const steps = Math.min(3, Math.floor(accumulated / interval))
      accumulated = 0
      for (let i = 0; i < steps; i++) generator.step()
      paint()
      layer.classList.toggle('bs-idle--flash', generator.flash)
    }
    raf = requestAnimationFrame(loop)
    // Output or a dialog arriving means the user's work matters more than the scene.
    const check = () => {
      const next = idleTick(stateRef.current, performance.now(), context())
      if (!next.showing) { stateRef.current = next; setScene(null); dismissRef.current?.() }
    }
    const offPulse = subscribeOutputPulse(check)
    const dialogWatch = window.setInterval(check, 3000)
    return () => { cancelAnimationFrame(raf); offPulse(); window.clearInterval(dialogWatch) }
  }, [scene])

  // A scene dismissed because work arrived (not input) starts the wait again.
  useEffect(() => { if (scene === null) armRef.current?.() }, [scene])

  if (!shown || shown.region === 'none') return null
  const region = shown.region
  return (
    <div ref={layerRef} className={`bs-idle${region ? ' bs-idle--region' : ''}`} data-testid="charm-idle" data-scene={scene ?? undefined} data-area={region ? 'region' : 'full'}
      style={region ? { left: region.left, top: region.top, width: region.width, height: region.height } : undefined} aria-hidden>
      <pre ref={preRef} className="bs-idle__scene" />
      <span className="bs-idle__label">{SCENE_LABEL[shown.id]} - move the mouse or press a key</span>
    </div>
  )
}
