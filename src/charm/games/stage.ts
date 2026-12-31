import { classifySoundEvent } from '../../lib/sounds'
import type { CatCoat } from '../../state/charmPreferences'
import { subscribePaneEvents } from '../../state/charmSignals'
import { getPaneNotifications, showPane, subscribePaneNotifications } from '../../state/paneNotifications'
import { locatePane, paneTabNumber } from '../../state/termPanes'
import { Game, HZ, ROUND, type GameName } from './engine'
import { painter } from './paint'
import { snapshot } from './snapshot'

export type Card = { title: string; detail?: string; action: string; primary: () => void; resume?: () => void }
declare global {
  interface Window {
    __bsGame?: { name: GameName; readonly running: boolean; readonly score: number; step(n: number): void }
  }
}

function waitingFor(id: string, message: string) {
  const cli = locatePane(id)?.agentCli ?? /\b(Claude|Codex|Gemini|Qwen)\b/i.exec(message)?.[1]
  const name = cli ? cli[0].toUpperCase() + cli.slice(1).toLowerCase() : 'A pane'
  const tab = paneTabNumber(id)
  return `${name}${tab ? ' in tab ' + tab : ''} needs you. Enter to go there, Space to keep playing.`
}

export function startStage(root: HTMLElement, name: GameName, coat: CatCoat, card: (value: Card | null) => void, close: () => void) {
  const canvas = root.querySelector('canvas')!
  const score = root.querySelector<HTMLElement>('[data-score]')!
  const best = root.querySelector<HTMLElement>('[data-best]')!
  const lives = root.querySelector<HTMLElement>('[data-lives]')!
  const left = root.querySelector<HTMLElement>('[data-left]')!
  const previous = document.activeElement
  const run = name === 'Cat Run'
  const key = 'beads-station.game.best.' + name
  let high = 0
  try { high = Number(localStorage.getItem(key)) || 0 } catch { /* optional storage */ }
  const seed = Math.floor(Math.random() * 2 ** 31)
  const paint = painter(canvas, coat)
  let game = new Game(name, snapshot(seed))
  let pendingResize = false
  let paused = false, waiting = '', leaving = false
  let last = 0, elapsed = 0, raf = 0
  let lastScore = -1, lastLives = -1, lastLeft = -1
  const interval = 1000 / HZ
  const events = new AbortController()
  const signal = events.signal

  function save() {
    if (game.score <= high) return
    high = game.score
    try { localStorage.setItem(key, String(high)) } catch { /* optional storage */ }
  }

  function draw(alpha: number) {
    paint.draw(game, alpha)
    if (lastScore !== game.score) {
      lastScore = game.score
      score.textContent = String(lastScore)
      best.textContent = String(Math.max(high, lastScore))
    }
    if (lastLives !== game.lives) {
      lastLives = game.lives
      lives.textContent = String(lastLives)
    }
    const remaining = run ? Math.ceil((ROUND - game.ticks) / HZ) : 12 - game.drops
    if (lastLeft !== remaining) {
      lastLeft = remaining
      left.textContent = String(lastLeft)
    }
  }

  function stopClock() {
    cancelAnimationFrame(raf)
    raf = last = elapsed = 0
    game.held = false
  }
  function running() { return !paused && !game.finished && !document.hidden && !leaving }
  function wake() {
    // No ticking while the player is aiming a stationary bead.
    if (!raf && running() && (run || game.falling || game.ticks - game.lastCatch < 38)) raf = requestAnimationFrame(frame)
  }
  function resume() {
    waiting = ''
    paused = false
    card(null)
    root.focus({ preventScroll: true })
    wake()
  }
  function again() {
    game = new Game(name, game.level)
    draw(1)
    resume()
  }
  function finish() {
    stopClock()
    save()
    const title = run ? (game.lives ? 'Top of the page!' : 'Time for a catnap.') : `${game.caught} beads in the basket.`
    card({ title, detail: `Score ${game.score} · Best ${high} · Words visited ${game.words}`, action: 'Again (Space)', primary: again })
  }
  function go() {
    const samePane = locatePane(waiting)?.active
    leaving = showPane(waiting) && !samePane
    close()
  }
  function pause(id = '', message = '') {
    if (game.finished || leaving || (paused && !id)) return
    paused = true
    waiting = id
    stopClock()
    card(id ? { title: waitingFor(id, message), action: 'Go there', primary: go, resume }
      : { title: 'Paused', action: 'Keep playing (Space)', primary: resume })
  }
  function advance(n: number) {
    for (let i = 0; i < n && !game.finished; i++) game.step()
    if (game.finished) finish()
  }
  function frame(time: number) {
    raf = 0
    if (!running()) return
    elapsed += last ? Math.min(100, time - last) : 0
    last = time
    const steps = Math.floor(elapsed / interval)
    elapsed -= steps * interval
    advance(steps)
    draw(game.finished ? 1 : elapsed / interval)
    wake()
    if (!raf) last = elapsed = 0
  }
  function resize() {
    pendingResize = document.hidden
    if (pendingResize) return
    game = new Game(name, snapshot(seed), game)
    paint.prepare(game.level, run)
    draw(1)
    wake()
  }
  function keyEvent(e: KeyboardEvent) {
    if (e.key !== 'Escape' && (e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const jump = e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W'
    if (e.type === 'keyup') { if (jump) game.held = false; return }
    if (e.key === 'Escape') { close(); return }
    if (e.repeat && (run || paused || game.finished || !e.key.startsWith('Arrow'))) return
    if (e.key === 'Tab') {
      const buttons = root.querySelectorAll('button')
      const index = Array.prototype.indexOf.call(buttons, document.activeElement)
      buttons[(index + buttons.length + (e.shiftKey ? -1 : 1)) % buttons.length]?.focus()
      return
    }
    if (e.key === 'Enter' && document.activeElement instanceof HTMLButtonElement && root.contains(document.activeElement)) {
      document.activeElement.click()
      return
    }
    if (paused || game.finished) {
      if (waiting && e.key === 'Enter') go()
      else if (e.key === ' ') { if (paused) resume(); else again() }
      return
    }
    if (run) {
      if (jump) game.jump()
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') game.drop()
    } else {
      const direction = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (direction && !game.falling) game.aim(game.x + 16 * direction)
      else if (direction || (!game.falling && (e.key === ' ' || e.key === 'Enter'))) game.release(game.x + direction)
      draw(1)
      wake()
    }
  }
  function pointer(e: PointerEvent) {
    if (!running() || e.button !== 0) return
    if (run) game.jump()
    else game.release(e.clientX)
    wake()
  }
  function move(e: PointerEvent) {
    if (game.falling || !running()) return
    game.aim(e.clientX)
    if (!raf) raf = requestAnimationFrame(frame)
  }

  paint.prepare(game.level, run)
  root.focus({ preventScroll: true })
  draw(1)
  window.addEventListener('keydown', keyEvent, { signal, capture: true })
  window.addEventListener('keyup', keyEvent, { signal, capture: true })
  window.addEventListener('blur', () => pause(), { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
    else if (pendingResize) resize()
  }, { signal })
  window.addEventListener('resize', resize, { signal })
  canvas.addEventListener('pointerdown', pointer, { signal })
  window.addEventListener('pointerup', () => { game.held = false }, { signal })
  if (!run) canvas.addEventListener('pointermove', move, { signal })
  let seen = getPaneNotifications()
  const off = subscribePaneNotifications(() => {
    const current = getPaneNotifications()
    for (const [id, note] of current) {
      if (seen.get(id) === note) continue
      if (note.source === 'agent' || classifySoundEvent(note.source, note.message) === 'waiting') pause(id, note.message)
    }
    seen = current
  })
  // The focused pane reports waiting but never acquires a notification dot.
  const offActive = subscribePaneEvents(event => {
    if (event.kind === 'waiting' && locatePane(event.paneId)?.active) pause(event.paneId)
  })
  if (import.meta.env.DEV) {
    window.__bsGame = {
      name,
      get running() { return running() },
      get score() { return game.score },
      step(n) { if (running()) { advance(Math.min(n, ROUND)); draw(1); wake() } },
    }
  }
  if (document.hidden || !document.hasFocus()) pause()
  else wake()
  return () => {
    stopClock()
    events.abort()
    off()
    offActive()
    save()
    if (import.meta.env.DEV) delete window.__bsGame
    if (!leaving && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
  }
}
