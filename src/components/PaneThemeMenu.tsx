// "Pane theme": give one terminal pane its own theme, or let it follow the app again.
import { useEffect, useMemo, useRef, useState } from 'react'
import './ThemePicker.css'
import { BUNDLED_THEMES, registerTheme, useCustomThemes } from '../state/theme'
import { paneThemeId, setPaneTheme, useTermPanes } from '../state/termPanes'
import { closePaneThemeMenu, usePaneThemeMenu } from '../state/paneThemeMenu'
import { cardFromPalette, ThemeBrowser, ThemeGrid } from './ThemePicker'

export function PaneThemeMenu() {
  const menu = usePaneThemeMenu()
  return menu ? <OpenMenu key={menu.paneId} paneId={menu.paneId} x={menu.x} y={menu.y} /> : null
}

function OpenMenu({ paneId, x, y }: { paneId: string; x: number; y: number }) {
  useTermPanes() // re-read this pane's theme when the layout changes
  const customs = useCustomThemes()
  const [browsing, setBrowsing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const own = paneThemeId(paneId)
  const cards = useMemo(() => [...BUNDLED_THEMES, ...Object.values(customs)].map(cardFromPalette), [customs])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); closePaneThemeMenu() } }
    const onDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) closePaneThemeMenu() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onDown, true) }
  }, [])

  const left = Math.max(8, Math.min(x, window.innerWidth - 436))
  const top = Math.max(8, Math.min(y, window.innerHeight - 320))
  return <div ref={ref} className="bs-pane-theme-menu" role="dialog" aria-label="Pane theme" style={{ left, top }}>
    <header><strong>Pane theme</strong><span>{own ? 'This pane has its own theme.' : 'Following the app theme.'}</span></header>
    <div className="bs-pane-theme-menu__actions">
      <button type="button" aria-pressed={!own} onClick={() => { setPaneTheme(paneId, null); closePaneThemeMenu() }}>Follow app theme</button>
      <button type="button" aria-expanded={browsing} onClick={() => setBrowsing(b => !b)}>{browsing ? 'Hide all themes' : 'Browse all themes...'}</button>
      <button type="button" onClick={closePaneThemeMenu}>Close</button>
    </div>
    {browsing
      ? <ThemeBrowser current={own} onClose={() => setBrowsing(false)} onUse={palette => { registerTheme(palette); setPaneTheme(paneId, palette.name); closePaneThemeMenu() }} />
      : <ThemeGrid cards={cards} current={own} onPick={card => { setPaneTheme(paneId, card.id); closePaneThemeMenu() }} />}
  </div>
}
