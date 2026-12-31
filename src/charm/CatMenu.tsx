import { useLayoutEffect, useRef, useState } from 'react'
import { CAT_COATS, SCENE_IDS, SCENE_LABEL, setCharmPreferences, type CatCoat } from '../state/charmPreferences'
import { openNotificationPanel } from '../state/notificationPanel'
import { usePaneNotifications } from '../state/paneNotifications'
import { framePaths } from './catSprites'
import type { GameName } from './games/engine'
import './catMenu.css'

type Play = (game: GameName) => void
type Point = { x: number; y: number }
type Action = 'go' | 'pet' | 'nap' | 'hide'

function usePopup(close: () => void, point?: Point, play?: Play, scenes?: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = ref.current!
    const previous = document.activeElement
    if (point) {
      root.style.left = Math.max(6, Math.min(point.x, window.innerWidth - root.offsetWidth - 6)) + 'px'
      root.style.top = Math.max(6, Math.min(point.y - root.offsetHeight, window.innerHeight - root.offsetHeight - 6)) + 'px'
    }
    const buttons = root.querySelectorAll('button')
    buttons[0]?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key !== 'Escape') return
      if (e.key === 'Escape') close()
      else if (play && (e.key === '1' || e.key === '2')) play(e.key === '1' ? 'Cat Run' : 'Bead Catch')
      else if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat && document.activeElement instanceof HTMLButtonElement && root.contains(document.activeElement)) document.activeElement.click()
      } else {
        const index = Array.prototype.indexOf.call(buttons, document.activeElement)
        const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)
        if (back || e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'Tab') {
          buttons[(index + buttons.length + (back ? -1 : 1)) % buttons.length]?.focus()
        } else if (e.key === 'Home') buttons[0]?.focus()
        else if (e.key === 'End') buttons[buttons.length - 1]?.focus()
      }
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    const outside = (e: PointerEvent) => { if (!root.contains(e.target as Node)) close() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', outside, true)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [close, point, play, scenes])
  return ref
}

const head = framePaths('sit')
function Head({ coat }: { coat: CatCoat }) {
  return <span className="bs-cat bs-coat-head" data-coat={coat} aria-hidden>
    <svg viewBox="9 0 13 11" width="26" height="22" shapeRendering="crispEdges">
      {Object.entries(head).map(([part, d]) => <path key={part} className={`bs-cat__${part}`} d={d} />)}
    </svg>
  </span>
}

export function CatMenu({ point, pointing, coat, close, action, play }: {
  point: Point; pointing: boolean; coat: CatCoat; close: () => void; action: (name: Action) => void; play?: Play
}) {
  const [scenes, setScenes] = useState(false)
  const count = usePaneNotifications().size
  const ref = usePopup(close, point, undefined, scenes)
  function item(label: string, run: () => void, icon: string, name = label) {
    return <button type="button" role="menuitem" key={label} aria-label={name} onClick={() => { close(); run() }}>
      <span aria-hidden className={`codicon codicon-${icon}`} />{label}
    </button>
  }
  return <div className="bs-cat-menu bs-cat-popup" role="menu" aria-label="Cat" data-testid="charm-cat-menu" ref={ref}>
    {scenes ? <>
      <button type="button" role="menuitem" onClick={() => setScenes(false)}>Back to cat</button>
      {SCENE_IDS.map(id => item(SCENE_LABEL[id], () => window.dispatchEvent(new CustomEvent('charm:scene', { detail: { id } })), 'play'))}
    </> : <>
      {pointing && item('Take me there', () => action('go'), 'arrow-right')}
      {item(`What needs you (${count})`, openNotificationPanel, 'bell', `What needs you (${count}) · Show waiting panes`)}
      {item('Pet', () => action('pet'), 'heart')}
      {item('Play Cat Run', () => play?.('Cat Run'), 'run')}
      {item('Play Bead Catch', () => play?.('Bead Catch'), 'circle-filled')}
      <button type="button" role="menuitem" aria-haspopup="menu" onClick={() => setScenes(true)}>
        <span aria-hidden className="codicon codicon-device-desktop" />Show a scene<span aria-hidden className="codicon codicon-chevron-right" />
      </button>
      <div role="group" aria-label="Coat" className="bs-cat-coats">
        {CAT_COATS.map(value => <button type="button" role="menuitemradio" key={value} aria-checked={coat === value}
          aria-label={value} title={value} onClick={() => setCharmPreferences({ coat: value })}><Head coat={value} /></button>)}
      </div>
      {item('Nap for an hour', () => action('nap'), 'clock')}
      {item('Hide the cat', () => action('hide'), 'eye-closed')}
    </>}
  </div>
}

export function GameChooser({ play, close, loading }: { play: Play; close: () => void; loading?: boolean }) {
  const ref = usePopup(close, undefined, play)
  return <div className="bs-game-veil">
    <div ref={ref} role="dialog" aria-label="Cat games" className="bs-game-card">
      <strong>{loading ? 'Getting ready…' : 'Cat games'}</strong>
      {!loading && <>
        <button type="button" onClick={() => play('Cat Run')}><kbd>1</kbd> Cat Run
          <small>Jump between words. Hold Space to climb. Avoid red lines.</small></button>
        <button type="button" onClick={() => play('Bead Catch')}><kbd>2</kbd> Bead Catch
          <small>Click to drop a bead. Click either side to nudge it home.</small></button>
      </>}
      <button type="button" onClick={close}>Close (Esc)</button>
    </div>
  </div>
}
