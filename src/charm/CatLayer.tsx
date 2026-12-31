// The walking cat. The behaviour lives in cat.ts; this file only owns the
// timers and the DOM. Exactly one timer is live at a time: a requestAnimationFrame
// loop while the cat moves, or one setTimeout until its next change. Resting
// animations (breathing, grooming, floating z) are CSS.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { startPointerDrag } from '../lib/pointerDrag'
import { charmTimeScale, type CatCoat } from '../state/charmPreferences'
import { setCharmPreferences } from '../state/charmPreferences'
import { isHeavyOutput, subscribeCharmEvents, subscribeCommandEnds, subscribePaneEvents } from '../state/charmSignals'
import { CatMenu } from './CatMenu'
import type { GameName } from './games/engine'
import { getPaneNotifications, showPane } from '../state/paneNotifications'
import { getSkin } from '../state/skin'
import { locatePane } from '../state/termPanes'
import { isFailure } from '../lib/osc133'
import { getHeadlessRuns, subscribeHeadlessWatch } from '../state/headlessWatch'
import { activityCat, catConfig, createCat, dragCat, dropCat, hopDown, isAloft, isMoving, isVisible, napCat, nextWake, NO_WORLD, nudgeCat, oopsCat, petCat, startleCat, thankCat, tickCat, typingCat, type CatMood, type CatState, type CatTarget, type CatWorld } from './cat'
import { framePaths, framesFor, heartPath, SPRITE_HEIGHT, SPRITE_WIDTH } from './catSprites'
import { seededRng } from './rng'

const SPRITE_PX_WIDTH = SPRITE_WIDTH * 2
const BLUR_PAUSE_MS = 30_000
const RETRY_MS = 1800
const FRAME_MS = 150
// The strip sits 24px above the window bottom and the sprite 2px above the strip floor.
const FLOOR_OFFSET_PX = 26
const MAX_CLIMB_PX = 900

/**
 * Where the cat could climb: each vertical split seam (a thin, tall element),
 * as a strip fraction and a height from the floor to the panes' top edge.
 * Read only when the machine wakes, never per frame.
 */
function readWorld(width: number): CatWorld {
  const seams: CatWorld['seams'][number][] = []
  const span = Math.max(1, width - SPRITE_PX_WIDTH)
  document.querySelectorAll('[data-bs-split-seam]').forEach(element => {
    const rect = element.getBoundingClientRect()
    if (rect.width > 8 || rect.height < 80) return
    const height = Math.min(MAX_CLIMB_PX, window.innerHeight - FLOOR_OFFSET_PX - rect.top)
    const x = (rect.left + rect.width / 2 - SPRITE_PX_WIDTH / 2) / span
    if (x > 0.03 && x < 0.97) seams.push({ x, height })
  })
  return { seams }
}

const SPRITE_PX_HEIGHT = SPRITE_HEIGHT * 2
/** While nudging, look this often to see whether you went there (and whether the tab moved). */
const NUDGE_CHECK_MS = 1200
const NAP_MS = 60 * 60_000
/** Three failures this close together and the cat comes over to keep you company. */
const COMFORT_FAILURES = 3
const COMFORT_WINDOW_MS = 2 * 60_000

function shown(element: Element | null): DOMRect | null {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return null
  if (rect.bottom <= 0 || rect.top >= window.innerHeight) return null
  return getComputedStyle(element).visibility === 'hidden' ? null : rect
}

/** True when you are already looking at this pane: no need to point at it. */
function attended(paneId: string): boolean {
  return locatePane(paneId)?.active === true && getSkin() === 'terminal' && document.hasFocus()
}

/**
 * Where to point at a pane, as plain numbers for cat.ts:
 * - out of sight (another workspace or terminal tab): sit on that tab, top of the window;
 * - in a visible split: sit on the pane's top edge, near its right corner;
 * - the only pane, or the one you are using: the floor under it, as before.
 */
export function targetFor(paneId: string, width: number): CatTarget {
  const span = Math.max(1, width - SPRITE_PX_WIDTH)
  const toX = (px: number) => (px - SPRITE_PX_WIDTH / 2) / span
  const floor = window.innerHeight - FLOOR_OFFSET_PX
  const above = (px: number) => Math.min(floor - SPRITE_PX_HEIGHT - 2, Math.max(0, floor - px))
  /** The rightmost free spot on a line for paws at `paws` (a page y), clear of every control there. */
  function freeSpot(strip: DOMRect, paws: number, owner?: Element | null): number | null {
    const left = Math.max(0, strip.left)
    let right = Math.min(width, strip.right)
    const taken: DOMRect[] = []
    // The toolbar immediately above a pane can be a sibling of the pane, so look everywhere.
    for (const control of document.querySelectorAll('button, [role="button"], [role="tab"], .bs-pane-notification')) {
      if (control === owner || control.closest('.bs-cat-strip')) continue
      const rect = control.getBoundingClientRect()
      if (rect.right <= left || rect.left >= right || rect.top >= paws || rect.bottom <= paws - SPRITE_PX_HEIGHT) continue
      if (rect.width && rect.height && getComputedStyle(control).visibility !== 'hidden') taken.push(rect)
    }
    for (const rect of taken.sort((a, b) => b.right - a.right)) {
      if (right - rect.right >= SPRITE_PX_WIDTH) break
      right = Math.min(right, rect.left)
    }
    return right - left >= SPRITE_PX_WIDTH ? Math.floor(right - SPRITE_PX_WIDTH) : null
  }
  function perch(strip: DOMRect, baseline: number, owner?: Element | null): CatTarget {
    // On the ledge; when controls fill it, just under it, where the end of a terminal line is usually empty.
    for (const line of [baseline, baseline + SPRITE_PX_HEIGHT + 4]) {
      const y = above(line)
      const spot = y > 0 ? freeSpot(strip, floor - y, owner) : null
      if (spot !== null) return { x: spot / span, y, paneId }
    }
    return { x: toX(strip.left + strip.width / 2), y: 0, paneId }
  }
  const pane = shown(document.querySelector(`[data-pane-id="${CSS.escape(paneId)}"]`))
  if (pane) {
    if (attended(paneId)) return { x: toX(pane.left + pane.width / 2), y: 0, paneId }
    const visiblePanes = [...document.querySelectorAll('[data-pane-id]')].filter(element => shown(element)).length
    if (visiblePanes >= 2) return perch(pane, pane.top)
    return { x: toX(pane.left + pane.width / 2), y: 0, paneId }
  }
  const location = locatePane(paneId)
  if (location) {
    for (const selector of [`[data-terminal-tab="${CSS.escape(location.tabId)}"]`, `[data-workspace-tab="${CSS.escape(location.projectId)}"]`]) {
      const element = document.querySelector(selector)
      const tab = shown(element)
      if (tab) return perch(tab, tab.bottom - 2, element)
    }
  }
  return { x: 0.5, y: 0, paneId }
}

function nudgeTitle(paneId: string | null): string {
  if (!paneId) return 'Pet the cat (drag to move it, right-click for more)'
  const message = getPaneNotifications().get(paneId)?.message
  return `${message ?? 'Something is ready'}. Click the cat to go there.`
}

function dialogOpen(): boolean {
  return document.querySelector('dialog[open], [role="dialog"]') !== null
}

interface View { mode: CatState['mode']; step: number; dir: 1 | -1; mood: CatMood; paused: boolean; nudgeFor: string | null }
interface Menu { x: number; y: number }

export function CatLayer({ coat, hidden, play }: { coat: CatCoat; hidden?: boolean; play?: (game: GameName) => void }) {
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
  const worldRef = useRef<CatWorld>(NO_WORLD)
  const [view, setView] = useState<View>({ mode: 'away', step: 0, dir: -1, mood: null, paused: false, nudgeFor: null })
  const [menu, setMenu] = useState<Menu | null>(null)
  const napUntil = useRef(0)
  const failures = useRef<number[]>([])

  const place = useCallback(() => {
    const sprite = spriteRef.current
    if (!sprite) return
    const x = stateRef.current.x * Math.max(0, widthRef.current - SPRITE_PX_WIDTH)
    sprite.style.transform = `translate3d(${x.toFixed(1)}px,${(-stateRef.current.y).toFixed(1)}px,0)`
  }, [])

  const publish = useCallback((now: number, paused = false) => {
    const state = stateRef.current
    const step = isMoving(state) ? Math.floor(now / FRAME_MS) : 0
    const nudgeFor = state.nudgeFor ?? null
    setView(previous => previous.mode === state.mode && previous.step === step && previous.dir === state.dir && previous.mood === state.mood && previous.paused === paused && previous.nudgeFor === nudgeFor ? previous : { mode: state.mode, step, dir: state.dir, mood: state.mood, paused, nudgeFor })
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
    // Pointing at something: did you go there? Did the tab move (a new tab, a resize)?
    const nudging = stateRef.current.nudgeFor
    const headingUp = stateRef.current.mode === 'trot' && stateRef.current.goal?.then === 'leap'
    if (nudging && (stateRef.current.mode === 'nudge' || headingUp)) {
      if (!locatePane(nudging) || attended(nudging)) {
        stateRef.current = thankCat(stateRef.current, now, cfg)
      } else if (stateRef.current.mode === 'nudge') {
        const target = targetFor(nudging, widthRef.current)
        stateRef.current = target.y > 0 ? { ...stateRef.current, x: target.x, y: target.y } : hopDown(stateRef.current, now, cfg)
      }
    }
    // Catch the machine up (clamped inside tickCat) before deciding what to wait for.
    worldRef.current = readWorld(widthRef.current)
    stateRef.current = tickCat(stateRef.current, now, rng, cfg, worldRef.current)
    publish(now)
    const wake = nextWake(stateRef.current, cfg)
    if (wake.kind === 'frames') {
      const loop = () => {
        const frameNow = performance.now()
        if (document.hidden || dialogOpen() || isHeavyOutput(frameNow)) { schedule(); return }
        stateRef.current = tickCat(stateRef.current, frameNow, rng, cfg, worldRef.current)
        if (!isMoving(stateRef.current)) { schedule(); return }
        place()
        const step = Math.floor(frameNow / FRAME_MS)
        setView(previous => previous.step === step && previous.dir === stateRef.current.dir ? previous : { ...previous, step, dir: stateRef.current.dir })
        raf.current = requestAnimationFrame(loop)
      }
      raf.current = requestAnimationFrame(loop)
    } else if (wake.kind === 'at') {
      const at = stateRef.current.mode === 'nudge' ? Math.min(wake.at, now + NUDGE_CHECK_MS) : wake.at
      timer.current = window.setTimeout(schedule, Math.max(0, at - now))
    }
  }, [cfg, clearTimers, pauseReason, place, publish, rng])

  useEffect(() => {
    if (hidden) { setMenu(null); return }
    const onResize = () => {
      widthRef.current = window.innerWidth
      // The wall it is on may have moved: come down rather than hang in the air.
      if (isAloft(stateRef.current)) { stateRef.current = startleCat(stateRef.current, performance.now(), cfg); schedule() }
      place()
    }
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

    // The pane draws its own notice in answer to the same event. Look for a free
    // spot after that, or the cat would sit on the notice.
    let looking: number | undefined
    const react = (paneId: string, kind: 'waiting' | 'done') => {
      if (performance.now() < napUntil.current) return
      window.clearTimeout(looking)
      looking = window.setTimeout(() => {
        stateRef.current = nudgeCat(stateRef.current, kind, targetFor(paneId, widthRef.current), rng, performance.now(), cfg)
        schedule()
      }, 50)
    }
    // A command ended (OSC 133). Success is not news; a failure flattens the ears,
    // and a run of failures brings the cat over to sit with you.
    const offCommands = subscribeCommandEnds(event => {
      if (!isFailure(event) || performance.now() < napUntil.current) return
      const now = performance.now()
      failures.current = [...failures.current.filter(at => now - at < COMFORT_WINDOW_MS), now]
      if (failures.current.length >= COMFORT_FAILURES && stateRef.current.mode !== 'nudge') {
        failures.current = []
        stateRef.current = { ...nudgeCat(stateRef.current, 'done', { ...targetFor(event.paneId, widthRef.current), y: 0 }, rng, now, cfg), nudgeFor: null }
      } else {
        stateRef.current = oopsCat(stateRef.current, now, cfg)
      }
      schedule()
    })
    const offEvents = subscribePaneEvents(event => {
      // A pane that reports an error startles the cat; done and waiting call it over.
      if (event.kind === 'error') { stateRef.current = startleCat(stateRef.current, performance.now(), cfg); schedule() }
      else react(event.paneId, event.kind === 'done' ? 'done' : 'waiting')
    })
    // Typing bursts and panes being split or closed.
    const offCharm = subscribeCharmEvents(kind => {
      const now = performance.now()
      stateRef.current = kind === 'typing' ? typingCat(stateRef.current, now, cfg) : startleCat(stateRef.current, now, cfg)
      schedule()
    })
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
      window.clearTimeout(looking)
      clearTimers()
      if (blurTimer.current !== null) window.clearTimeout(blurTimer.current)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('keydown', onActivity, { capture: true })
      window.removeEventListener('pointerdown', onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
      offEvents(); offCharm(); offHeadless(); offCommands()
    }
  }, [cfg, clearTimers, place, rng, schedule, hidden])

  useEffect(() => { place() }, [view.mode, place])

  const activate = (x: number, y: number) => {
    const now = performance.now()
    const pane = stateRef.current.nudgeFor
    if (pane && locatePane(pane)) {
      showPane(pane)
      stateRef.current = thankCat(stateRef.current, now, cfg)
    } else {
      stateRef.current = petCat(stateRef.current, now, cfg)
      window.dispatchEvent(new CustomEvent('cat:clicked', { detail: { x, y } }))
    }
    schedule()
  }

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return
    // The cat is not a place to type; never let a click on it move focus off the terminal.
    event.preventDefault()
    const startX = event.clientX, startY = event.clientY
    let dragged = false
    startPointerDrag({
      cursor: 'grabbing',
      onMove: move => {
        if (!dragged && Math.hypot(move.clientX - startX, move.clientY - startY) < 5) return
        dragged = true
        clearTimers()
        stateRef.current = dragCat(stateRef.current, (move.clientX - SPRITE_PX_WIDTH / 2) / Math.max(1, widthRef.current - SPRITE_PX_WIDTH))
        publish(performance.now())
      },
      onEnd: () => {
        if (!dragged) { activate(startX, startY); return }
        stateRef.current = dropCat(stateRef.current, performance.now(), rng, cfg)
        schedule()
      },
    })
  }

  const closeMenu = useCallback(() => setMenu(null), [])
  useEffect(() => {
    if (hidden) return
    let last = -Infinity
    const clicked = (event: Event) => {
      const now = performance.now()
      if (now - last <= 2000) {
        setMenu((event as CustomEvent<Menu>).detail)
        last = -Infinity
      } else last = now
    }
    window.addEventListener('cat:clicked', clicked)
    return () => window.removeEventListener('cat:clicked', clicked)
  }, [hidden])

  const menuAction = (action: 'go' | 'pet' | 'nap' | 'hide') => {
    const now = performance.now()
    const pointingAt = stateRef.current.nudgeFor
    if (action === 'go' && pointingAt) { showPane(pointingAt); stateRef.current = thankCat(stateRef.current, now, cfg) }
    if (action === 'pet') stateRef.current = petCat(stateRef.current, now, cfg)
    if (action === 'nap') { napUntil.current = now + NAP_MS; stateRef.current = napCat(stateRef.current, now, napUntil.current) }
    if (action === 'hide') { setCharmPreferences({ cat: false }); return }
    schedule()
  }

  if (hidden) return null
  const visible = view.mode !== 'away'
  const { names, ms } = framesFor(view.mode, view.step, view.mood)
  const hearts = view.mode === 'purr' || ((view.mode === 'alert' || view.mode === 'nudge') && view.mood === 'heart')
  return (
    <div ref={stripRef} className="bs-cat-strip" data-testid="charm-cat-strip" data-paused={view.paused ? 'true' : undefined}>
      {visible && (
        <div ref={spriteRef} className={`bs-cat bs-cat--${view.mode}`} data-testid="charm-cat" data-mode={view.mode} data-mood={view.mood ?? undefined}
          data-coat={coat} role="button" tabIndex={view.paused ? -1 : 0} aria-label={nudgeTitle(view.nudgeFor)}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            const rect = event.currentTarget.getBoundingClientRect()
            activate(rect.left + rect.width / 2, rect.top)
          }}
          title={nudgeTitle(view.nudgeFor)} onPointerDown={onPointerDown} onMouseDown={event => event.preventDefault()}
          onContextMenu={event => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY }) }}>
          {/* Mirror with the `scale` property, not `transform`: the walk, groom and
              sleep animations animate `transform`, and an animation overrides an
              inline transform, which made the cat walk left facing right. */}
          <svg className="bs-cat__sprite" viewBox={`0 0 ${SPRITE_WIDTH} ${SPRITE_HEIGHT}`} width={SPRITE_PX_WIDTH} height={SPRITE_PX_HEIGHT} shapeRendering="crispEdges" style={{ scale: view.dir === -1 ? '-1 1' : undefined }} data-facing={view.dir === -1 ? 'left' : 'right'}>
            {names.map((name, index) => {
              const paths = framePaths(name)
              // Several frames are stacked and cycled by CSS (visibility), so a resting animation needs no timer.
              const cycled = names.length > 1
              return (
                <g key={`${name}-${index}`} className={cycled ? 'bs-cat__f' : undefined} data-n={cycled ? names.length : undefined} data-i={cycled ? index : undefined} style={cycled ? { '--i': index, '--ft': `${ms}ms` } as React.CSSProperties : undefined}>
                  <path className="bs-cat__fur" d={paths.fur} />
                  <path className="bs-cat__shade" d={paths.shade} />
                  <path className="bs-cat__muzzle" d={paths.muzzle} />
                  <path className="bs-cat__outline" d={paths.outline} />
                  <path className="bs-cat__eye" d={paths.eye} />
                  <path className="bs-cat__nose" d={paths.nose} />
                </g>
              )
            })}
          </svg>
          {view.mode === 'pounce' && <span className="bs-cat__toy" />}
          {view.mode === 'watch' && <span className="bs-cat__eyes">?</span>}
          {view.mode === 'yawn' && <span className="bs-cat__eyes">~</span>}
          {(view.mode === 'alert' || view.mode === 'nudge') && view.mood === 'alert' && <span className="bs-cat__bang">!</span>}
          {view.mode === 'oops' && <span className="bs-cat__oops">x</span>}
          {hearts && [0, 1, 2].map(index => (
            <svg key={index} className="bs-cat__heart" style={{ animationDelay: `${index * 0.45}s`, left: 10 + index * 8 }} viewBox="0 0 7 6" width="9" height="8" shapeRendering="crispEdges"><path d={heartPath()} /></svg>
          ))}
          {view.mode === 'sleep' && <><span className="bs-cat__z">z</span><span className="bs-cat__z bs-cat__z--b">Z</span></>}
        </div>
      )}
      {menu && <CatMenu point={menu} coat={coat} pointing={!!view.nudgeFor} action={menuAction} close={closeMenu} play={play} />}
    </div>
  )
}
