// Theme swatch cards: a tiny terminal per theme, grouped Dark and Light.
// Used by Settings, the pane theme menu and the full-catalogue browser.
import { useEffect, useMemo, useState } from 'react'
import './ThemePicker.css'
import { paletteAppearance, type ThemePalette } from '../lib/themeImport'
import { catalogueThemeId, loadCatalogue, paletteFromScheme, themeLabel, type Catalogue, type CompactScheme } from '../themes/catalogueLoader'
import { SIGNATURE_THEMES } from '../themes/signature'
import { BUNDLED_THEMES, setThemePreview } from '../state/theme'

const SIGNATURE_MOOD = new Map(SIGNATURE_THEMES.map(t => [t.id, t.mood]))

/** What a card needs to draw itself; cheap to build for a catalogue row without parsing a palette. */
export interface ThemeCardData {
  id: string
  label: string
  background: string
  foreground: string
  /** 16 ANSI colours. */
  ansi: readonly string[]
}

export function cardFromPalette(p: ThemePalette): ThemeCardData {
  return {
    id: p.name, label: themeLabel(p.name), background: p.background, foreground: p.foreground,
    ansi: [p.black, p.red, p.green, p.yellow, p.blue, p.magenta, p.cyan, p.white, p.brightBlack, p.brightRed, p.brightGreen, p.brightYellow, p.brightBlue, p.brightMagenta, p.brightCyan, p.brightWhite],
  }
}

export function cardFromScheme(name: string, row: CompactScheme, id = name): ThemeCardData {
  return { id, label: name, background: `#${row[0]}`, foreground: `#${row[1]}`, ansi: row.slice(5).map(c => `#${c}`) }
}

export function ThemeCard({ card, selected, onSelect, onDoubleClick }: {
  card: ThemeCardData
  selected: boolean
  onSelect: () => void
  onDoubleClick?: () => void
}) {
  const [black, red, green, yellow, blue, magenta, cyan] = card.ansi
  return <button type="button" className="bs-theme-card" aria-pressed={selected} onClick={onSelect} onDoubleClick={onDoubleClick} title={SIGNATURE_MOOD.get(card.id) ?? card.label}>
    <span className="bs-theme-card__screen" style={{ background: card.background, color: card.foreground }}>
      <span><span style={{ color: green }}>~</span> <span style={{ color: blue }}>ls</span> src</span>
      <span><span style={{ color: cyan }}>app</span> <span style={{ color: yellow }}>notes</span> <span style={{ color: red }}>fail</span></span>
      <span className="bs-theme-card__dots" aria-hidden>{[black, red, green, yellow, blue, magenta, cyan, card.ansi[15]].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
    </span>
    <span className="bs-theme-card__name">{card.label}{selected ? ' · selected' : ''}</span>
  </button>
}

/** The app's own themes, then Dark and Light groups of cards. `current` is highlighted. */
export function ThemeGrid({ cards, current, onPick, onUse }: {
  cards: ThemeCardData[]
  current: string | null
  onPick: (card: ThemeCardData) => void
  /** Double-click shortcut for "pick and use". */
  onUse?: (card: ThemeCardData) => void
}) {
  const groups = useMemo(() => {
    const own: ThemeCardData[] = []
    const dark: ThemeCardData[] = []
    const light: ThemeCardData[] = []
    for (const card of cards) if (SIGNATURE_MOOD.has(card.id)) own.push(card); else (paletteAppearance({ background: card.background }) === 'light' ? light : dark).push(card)
    return [['Beads Station', own], ['Dark', dark], ['Light', light]] as const
  }, [cards])
  return <>{groups.map(([title, group]) => group.length > 0 && <section key={title} className="bs-theme-group" aria-label={`${title} themes`}>
    <h5>{title}</h5>
    <div className="bs-theme-grid">{group.map(card => <ThemeCard key={card.id} card={card} selected={current === card.id} onSelect={() => onPick(card)} onDoubleClick={onUse ? () => onUse(card) : undefined} />)}</div>
  </section>)}</>
}

const PAGE = 60

/**
 * Every scheme of the iTerm2-Color-Schemes catalogue. The data is fetched only
 * when this component mounts. Clicking a card previews it (live, when
 * `livePreview`); "Use" saves it and hands the palette to `onUse`.
 */
export function ThemeBrowser({ onUse, onClose, livePreview = false, current = null }: {
  onUse: (palette: ThemePalette) => void
  onClose: () => void
  livePreview?: boolean
  current?: string | null
}) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'dark' | 'light'>('all')
  const [limit, setLimit] = useState(PAGE)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadCatalogue().then(c => { if (live) setCatalogue(c) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])
  // Leaving the browser always leaves the real theme in place.
  useEffect(() => () => { if (livePreview) setThemePreview(null) }, [livePreview])

  const bundledIds = useMemo(() => new Set(BUNDLED_THEMES.map(t => t.name)), [])
  const matches = useMemo(() => {
    if (!catalogue) return []
    const q = query.trim().toLowerCase()
    return Object.entries(catalogue).filter(([name, row]) => {
      if (q && !name.toLowerCase().includes(q)) return false
      if (filter === 'all') return true
      return paletteAppearance({ background: `#${row[0]}` }) === filter
    })
  }, [catalogue, query, filter])

  const pick = (name: string) => {
    setPicked(name)
    if (!livePreview || !catalogue) return
    try { setThemePreview(paletteFromScheme(catalogueThemeId(name, bundledIds), catalogue[name])) } catch { setThemePreview(null) }
  }
  const use = (name: string) => {
    if (!catalogue) return
    let palette: ThemePalette
    try { palette = paletteFromScheme(catalogueThemeId(name, bundledIds), catalogue[name]) } catch { return }
    onUse(palette)
  }

  return <div className="bs-theme-browser" role="region" aria-label="All themes">
    <div className="bs-theme-browser__bar">
      <input type="search" aria-label="Search all themes" placeholder={catalogue ? `Search ${Object.keys(catalogue).length} themes` : 'Loading themes...'} value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE) }} />
      <select aria-label="Filter themes by brightness" value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setLimit(PAGE) }}>
        <option value="all">Light and dark</option><option value="dark">Dark only</option><option value="light">Light only</option>
      </select>
      <button type="button" onClick={onClose}>Close browser</button>
    </div>
    {failed && <p className="bs-settings__note" role="alert">The theme list could not be loaded.</p>}
    {catalogue && <>
      <div className="bs-theme-grid">{matches.slice(0, limit).map(([name, row]) => {
        const id = catalogueThemeId(name, bundledIds)
        return <ThemeCard key={name} card={cardFromScheme(name, row, id)} selected={picked === name || (picked === null && current === id)} onSelect={() => pick(name)} onDoubleClick={() => use(name)} />
      })}</div>
      {matches.length === 0 && <p className="bs-settings__note">No theme matches "{query}".</p>}
      {matches.length > limit && <button type="button" onClick={() => setLimit(n => n + PAGE)}>Show more ({matches.length - limit} left)</button>}
      <div className="bs-theme-browser__use">
        <span>{picked ? <>{livePreview ? 'Previewing ' : 'Selected '}<strong>{picked}</strong></> : 'Click a theme to preview it.'}</span>
        <button type="button" disabled={!picked} onClick={() => picked && use(picked)}>Use this theme</button>
        {livePreview && <button type="button" disabled={!picked} onClick={() => { setPicked(null); setThemePreview(null) }}>Cancel preview</button>}
      </div>
    </>}
  </div>
}
