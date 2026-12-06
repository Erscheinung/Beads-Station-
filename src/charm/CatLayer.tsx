// The walking cat. The behaviour lives in cat.ts; this file only owns the
// timers and the DOM. Exactly one timer is live at a time: a requestAnimationFrame
// loop while the cat moves, or one setTimeout until its next change. Resting
// animations (breathing, grooming, floating z) are CSS.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { startPointerDrag } from '../lib/pointerDrag'
import { charmTimeScale } from '../state/charmPreferences'
import { isHeavyOutput, subscribePaneEvents } from '../state/charmSignals'
import { getHeadlessRuns, subscribeHeadlessWatch } from '../state/headlessWatch'
import { activityCat, catConfig, createCat, dragCat, dropCat, isMoving, isVisible, nextWake, notifyCat, petCat, tickCat, type CatMood, type CatState } from './cat'
import { frameFor, framePaths, heartPath, SPRITE_HEIGHT, SPRITE_WIDTH } from './catSprites'
import { seededRng } from './rng'

const SPRITE_PX_WIDTH = 38
const BLUR_PAUSE_MS = 30_000
const RETRY_MS = 1800
const FRAME_MS = 150

function dialogOpen(): boolean {
  return document.querySelector('dialog[open], [role="dialog"]') !== null
}

interface View { mode: CatState['mode']; step: number; dir: 1 | -1; mood: CatMood; paused: boolean }

export function CatLayer() {
  const cfg = useMemo(() => catConfig(charmTimeScale()), [])
  const rng = useMemo(() => seededRng(Math.floor(Math.random() * 2 ** 31)), [])
  const stateRef = useRef<CatState>(createCat(performance.now(), rng, cfg))
  const stripRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | null>(null)
  const raf = useRef<number | null>(null)
  const blurTimer = useRef<number | null>(null)
  const blurred = useRef(false)
  const widthRef = useRef(window.innerWidth)
  const [view, setView] = useState<View>({ mode: 'away', step: 0, dir: -1, mood: null, paused: false })

  const place = useCallback(() => {
    const sprite = spriteRef.current
    if (!sprite) return
    const x = stateRef.current.x * Math.max(0, widthRef.current - SPRITE_PX_WIDTH)
    sprite.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`
  }, [])

  const publish = useCallback((now: number, paused = false) => {
    const state = stateRef.current
    const step = isMoving(state) ? Math.floor(now / FRAME_MS) : 0
    setView(previous => previous.mode === state.mode && previous.step === step && previous.dir === state.dir && previous.mood === state.mood && previous.paused === paused ? previous : { mode: state.mode, step, dir: state.dir, mood: state.mood, paused })
    place()
  }, [place])

  const clearTimers = useCallback(() => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null }
    if (raf.current !== null) { cancelAnimationFrame(raf.current); raf.current = null }
  }, [])

  // Why the cat must stand still right now, or null.
  const pauseReason = useCallback((now: number): 'hidden' | 'blurred' | 'dialog' | 'busy' | null => {
    if (document.hidden) return 'hidden'
    if (blurred.current) return 'blurred'
    if (dialogOpen()) return 'dialog'
    if (isHeavyOutput(now)) return 'busy'
    return null
  }, [])

  const schedule = useCallback(() => {
    clearTimers()
    const now = performance.now()
    const reason = pauseReason(now)
    if (reason) {
      if (isVisible(stateRef.current)) publish(now, true)
      // Hidden and blurred wait for their own events; a dialog or a busy terminal is polled slowly, once.
      if (reason === 'dialog' || reason === 'busy') timer.current = window.setTimeout(schedule, RETRY_MS)
      return
    }
    // Catch the machine up (clamped inside tickCat) before deciding what to wait for.
    stateRef.current = tickCat(stateRef.current, now, rng, cfg)
    publish(now)
    const wake = nextWake(stateRef.current, cfg)
    if (wake.kind === 'frames') {
      const loop = () => {
        const frameNow = performance.now()
        if (document.hidden || dialogOpen() || isHeavyOutput(frameNow)) { schedule(); return }
        stateRef.current = tickCat(stateRef.current, frameNow, rng, cfg)
        if (!isMoving(stateRef.current)) { schedule(); return }
        place()
        const step = Math.floor(frameNow / FRAME_MS)
        setView(previous => previous.step === step && previous.dir === stateRef.current.dir ? previous : { ...previous, step, dir: stateRef.current.dir })
        raf.current = requestAnimationFrame(loop)
      }
      raf.current = requestAnimationFrame(loop)
    } else if (wake.kind === 'at') {
      timer.current = window.setTimeout(schedule, Math.max(0, wake.at - now))
    }
  }, [cfg, clearTimers, pauseReason, place, publish, rng])

  useEffect(() => {
    const onResize = () => { widthRef.current = window.innerWidth; place() }
    const onVisibility = () => { if (document.hidden) clearTimers(); else schedule() }
    const onBlur = () => {
      if (blurTimer.current !== null) window.clearTimeout(blurTimer.current)
      blurTimer.current = window.setTimeout(() => { blurred.current = true; schedule() }, BLUR_PAUSE_MS)
    }
    const onFocus = () => {
      if (blurTimer.current !== null) { window.clearTimeout(blurTimer.current); blurTimer.current = null }
      if (blurred.current) { blurred.current = false; schedule() }
    }
    const onActivity = () => {
      const now = performance.now()
      if (stateRef.current.mode === 'sleep') { stateRef.current = activityCat(stateRef.current, now, cfg); schedule() }
      else stateRef.current.lastActivityAt = now
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    window.addEventListener('keydown', onActivity, { capture: true, passive: true })
    window.addEventListener('pointerdown', onActivity, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onVisibility)

    const react = (paneId: string, kind: 'waiting' | 'done') => {
      const pane = document.querySelector(`[data-pane-id="${CSS.escape(paneId)}"]`)
      const rect = pane?.getBoundingClientRect()
      const target = rect && rect.width > 0 ? (rect.left + rect.width / 2) / window.innerWidth : 0.5
      stateRef.current = notifyCat(stateRef.current, kind, target, rng)
      schedule()
    }
    const offEvents = subscribePaneEvents(event => react(event.paneId, event.kind === 'done' ? 'done' : 'waiting'))
    // A headless agent run that just ended counts as a finished piece of work.
    const alive = new Map(getHeadlessRuns().map(run => [run.id, run.alive]))
    const offHeadless = subscribeHeadlessWatch(() => {
      for (const run of getHeadlessRuns()) {
        if (alive.get(run.id) && !run.alive) react(run.parentPaneId, 'done')
        alive.set(run.id, run.alive)
      }
    })
    schedule()
    return () => {
      clearTimers()
      if (blurTimer.current !== null) window.clearTimeout(blurTimer.current)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('keydown', onActivity, { capture: true })
      window.removeEventListener('pointerdown', onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
      offEvents(); offHeadless()
    }
  }, [cfg, clearTimers, place, rng, schedule])

  useEffect(() => { place() }, [view.mode, place])

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return
    // The cat is not a place to type; never let a click on it move focus off the terminal.
    event.preventDefault()
    const startX = event.clientX
    let dragged = false
    startPointerDrag({
      cursor: 'grabbing',
      onMove: move => {
        if (!dragged && Math.abs(move.clientX - startX) < 5) return
        dragged = true
        clearTimers()
        stateRef.current = dragCat(stateRef.current, (move.clientX - SPRITE_PX_WIDTH / 2) / Math.max(1, widthRef.current - SPRITE_PX_WIDTH))
        publish(performance.now())
      },
      onEnd: () => {
        const now = performance.now()
        stateRef.current = dragged ? dropCat(stateRef.current, now, rng, cfg) : petCat(stateRef.current, now, cfg)
        schedule()
      },
    })
  }

  const visible = view.mode !== 'away'
  const frame = frameFor(view.mode, view.step, view.mood)
  const paths = framePaths(frame)
  const hearts = view.mode === 'purr' || (view.mode === 'alert' && view.mood === 'heart')
  return (
    <div ref={stripRef} className="bs-cat-strip" aria-hidden data-testid="charm-cat-strip" data-paused={view.paused ? 'true' : undefined}>
      {visible && (
        <div ref={spriteRef} className={`bs-cat bs-cat--${view.mode}`} data-testid="charm-cat" data-mode={view.mode} data-mood={view.mood ?? undefined}
          title="Pet the cat (drag to move it)" onPointerDown={onPointerDown} onMouseDown={event => event.preventDefault()}>
          <svg className="bs-cat__sprite" viewBox={`0 0 ${SPRITE_WIDTH} ${SPRITE_HEIGHT}`} width={SPRITE_PX_WIDTH} height={SPRITE_PX_WIDTH * SPRITE_HEIGHT / SPRITE_WIDTH} shapeRendering="crispEdges" style={{ transform: view.dir === -1 ? 'scaleX(-1)' : undefined }}>
            <path className="bs-cat__fur" d={paths.fur} />
            <path className="bs-cat__dark" d={paths.dark} />
            <path className="bs-cat__eye" d={paths.eye} />
            <path className="bs-cat__nose" d={paths.nose} />
          </svg>
          {view.mode === 'alert' && view.mood === 'alert' && <span className="bs-cat__bang">!</span>}
          {hearts && [0, 1, 2].map(index => (
            <svg key={index} className="bs-cat__heart" style={{ animationDelay: `${index * 0.45}s`, left: 10 + index * 8 }} viewBox="0 0 7 6" width="9" height="8" shapeRendering="crispEdges"><path d={heartPath()} /></svg>
          ))}
          {view.mode === 'sleep' && <><span className="bs-cat__z">z</span><span className="bs-cat__z bs-cat__z--b">Z</span></>}
        </div>
      )}
    </div>
  )
}
