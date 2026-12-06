import { useSyncExternalStore } from 'react'
import { type ThemePalette, applyPaletteToCSS, paletteAppearance } from '../lib/themeImport'
import { BUNDLED_THEMES, DEFAULT_LIGHT_THEME_ID, DEFAULT_DARK_THEME_ID, DEFAULT_TERMINAL_THEME_ID, DEFAULT_DESIGNER_THEME_ID } from '../themes/index'
import { initialViewThemes } from './themeDefaults'

import { getSkin, subscribeSkin, type Skin } from './skin'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'beads-station.theme'
const PALETTE_KEY = 'beads-station.themePaletteId'
const VIEW_KEY = 'beads-station.view-themes.v1'
const MATCH_KEY = 'beads-station.match-system-theme.v1'

/** "Match system appearance": follow prefers-color-scheme with a chosen light and dark theme. */
export interface MatchSystem { enabled: boolean; light: string; dark: string }

const CUSTOM_KEY = 'beads-station.custom-themes.v1'
let preview: ThemePalette | null = null

/**
 * Themes picked from the full catalogue, saved as parsed palettes so startup
 * never has to load the catalogue chunk. Bundled themes are never stored here.
 */
let customThemes: Record<string, ThemePalette> = {}
try {
  const saved = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}')
  for (const [id, p] of Object.entries(saved)) if (isStoredPalette(id, p)) customThemes[id] = p
} catch { /* optional storage */ }

function isStoredPalette(id: string, p: unknown): p is ThemePalette {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return o.name === id && !BUNDLED_THEMES.some(t => t.name === id)
    && ['background', 'foreground', 'cursor', 'accent', 'orange', 'red', 'green', 'blue', 'brightWhite'].every(k => typeof o[k] === 'string')
}

/** A bundled theme or a saved catalogue theme, by id. */
export function findPalette(id: string | null | undefined): ThemePalette | undefined {
  if (!id) return undefined
  return BUNDLED_THEMES.find(t => t.name === id) ?? customThemes[id]
}
const valid = (id: unknown): id is string => typeof id === 'string' && findPalette(id) !== undefined

function readJson(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) || '{}') } catch { return {} }
}
function readRaw(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
let viewThemes: Record<Skin, string> = initialViewThemes(
  { view: readJson(VIEW_KEY), palette: readRaw(PALETTE_KEY), mode: readRaw(STORAGE_KEY) },
  valid,
)
let matchSystem: MatchSystem = { enabled: false, light: DEFAULT_LIGHT_THEME_ID, dark: DEFAULT_DARK_THEME_ID }
try {
  const saved = JSON.parse(localStorage.getItem(MATCH_KEY) || '{}')
  if (typeof saved.enabled === 'boolean') matchSystem.enabled = saved.enabled
  if (valid(saved.light) && themeAppearance(saved.light) === 'light') matchSystem.light = saved.light
  if (valid(saved.dark) && themeAppearance(saved.dark) === 'dark') matchSystem.dark = saved.dark
} catch { /* optional storage */ }

function themeAppearance(id: string): Theme {
  const p = findPalette(id)
  return p ? paletteAppearance(p) : 'dark'
}

function systemPrefersDark(): boolean {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches } catch { return true }
}

/** The theme the view shows: the system pair while matching, otherwise its own choice. */
function effectiveId(skin: Skin): string {
  return matchSystem.enabled ? (systemPrefersDark() ? matchSystem.dark : matchSystem.light) : viewThemes[skin]
}

let paletteId = effectiveId(getSkin())
let state: Theme = themeAppearance(paletteId)

const listeners = new Set<() => void>()

function emit(): void {
  try {
    ;(window as unknown as { __bsTheme?: Theme; __bsThemePaletteId?: string }).__bsTheme = state
    ;(window as unknown as { __bsTheme?: Theme; __bsThemePaletteId?: string }).__bsThemePaletteId = paletteId
  } catch {
    /* non-browser */
  }
  listeners.forEach(l => l())
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): Theme {
  return state
}

function getPaletteIdSnapshot(): string {
  return paletteId
}

try {
  ;(window as unknown as { __bsTheme?: Theme; __bsThemePaletteId?: string }).__bsTheme = state
  ;(window as unknown as { __bsTheme?: Theme; __bsThemePaletteId?: string }).__bsThemePaletteId = paletteId
} catch {
  /* noop */
}

// Always apply the effective palette on load: the stylesheet baseline is not any bundled theme.
{
  const p = findPalette(paletteId)
  if (p) {
    try { applyPaletteToCSS(p) } catch { /* non-browser */ }
  }
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getSnapshot, getSnapshot)
}

/** The palette in use right now (a preview counts). Stable between changes. */
export function useActivePalette(): ThemePalette | undefined {
  return useSyncExternalStore(subscribeTheme, getActivePalette, getActivePalette)
}

export function useThemePaletteId(): string {
  return useSyncExternalStore(subscribeTheme, getPaletteIdSnapshot, getPaletteIdSnapshot)
}

export function getTheme(): Theme {
  return state
}

export function getThemePaletteId(): string {
  return paletteId
}

export function getActivePalette(): ThemePalette | undefined {
  return preview ?? findPalette(paletteId)
}

/** The palette a pane draws with: its own theme when it has a usable one, otherwise the app's. */
export function resolvePanePalette(paneThemeId: string | null | undefined): ThemePalette | undefined {
  return findPalette(paneThemeId) ?? getActivePalette()
}

/** The default theme for a view, used by "Reset this view's theme". */
export function defaultThemeFor(skin: Skin): string {
  return skin === 'designer' ? DEFAULT_DESIGNER_THEME_ID : DEFAULT_TERMINAL_THEME_ID
}

/**
 * Show a catalogue theme live without saving it. Pass null to go back to the chosen theme.
 * Every terminal and the interface follow, because they all read `getActivePalette`.
 */
export function setThemePreview(p: ThemePalette | null): void {
  preview = p
  if (p) {
    state = paletteAppearance(p)
    try { applyPaletteToCSS(p) } catch { /* non-browser */ }
    emit()
  } else applyCurrentView()
}

/** Save a theme picked from the catalogue (or any palette not yet known) so it can be chosen and restored. */
export function registerTheme(p: ThemePalette): void {
  if (BUNDLED_THEMES.some(t => t.name === p.name) || customThemes[p.name]) return
  customThemes = { ...customThemes, [p.name]: p }
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customThemes)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(CUSTOM_KEY)
  emit()
}

export function getCustomThemes(): Record<string, ThemePalette> { return customThemes }
export function useCustomThemes(): Record<string, ThemePalette> {
  return useSyncExternalStore(subscribeTheme, getCustomThemes, getCustomThemes)
}

/** Register a catalogue palette and make it the theme of `skin`. */
export function applyCatalogueTheme(p: ThemePalette, skin: Skin = getSkin()): void {
  registerTheme(p)
  preview = null
  setThemePalette(p.name, skin)
}

export function setTheme(t: Theme): void {
  setThemePalette(t === 'light' ? matchSystem.light : matchSystem.dark)
}

/**
 * How "Toggle theme" moves on: through every bundled theme in list order, or
 * shuffled. Shuffle draws from a bag, so no theme repeats until all were shown.
 */
export type ThemeToggleMode = 'series' | 'shuffle'
const TOGGLE_KEY = 'beads-station.theme-toggle.v1'
let toggleMode: ThemeToggleMode = 'series'
let shuffleBag: string[] = []
try {
  const saved = JSON.parse(localStorage.getItem(TOGGLE_KEY) || '{}')
  if (saved.mode === 'shuffle' || saved.mode === 'series') toggleMode = saved.mode
  if (Array.isArray(saved.bag)) shuffleBag = saved.bag.filter(valid)
} catch { /* optional storage */ }
const toggleListeners = new Set<() => void>()

function saveToggle(): void {
  try { localStorage.setItem(TOGGLE_KEY, JSON.stringify({ mode: toggleMode, bag: shuffleBag })) } catch { /* optional storage */ }
  persistDurableUserConfigKey(TOGGLE_KEY)
  toggleListeners.forEach(fn => fn())
}

export function getThemeToggleMode(): ThemeToggleMode { return toggleMode }
export function setThemeToggleMode(mode: ThemeToggleMode): void {
  toggleMode = mode
  shuffleBag = []
  saveToggle()
}
export function useThemeToggleMode(): ThemeToggleMode {
  return useSyncExternalStore(fn => { toggleListeners.add(fn); return () => { toggleListeners.delete(fn) } }, () => toggleMode, () => toggleMode)
}

/** Pure: the theme after `current`. Exported for tests. */
export function nextThemeId(
  ids: readonly string[], current: string, mode: ThemeToggleMode, bag: string[], random: () => number = Math.random,
): { id: string; bag: string[] } {
  if (ids.length < 2) return { id: current, bag: [] }
  if (mode === 'series') {
    const at = ids.indexOf(current)
    return { id: ids[(at + 1) % ids.length], bag: [] }
  }
  let rest = bag.filter(id => ids.includes(id) && id !== current)
  if (rest.length === 0) rest = ids.filter(id => id !== current)
  const pick = rest[Math.floor(random() * rest.length) % rest.length]
  return { id: pick, bag: rest.filter(id => id !== pick) }
}

export function toggleTheme(): void {
  const ids = BUNDLED_THEMES.map(t => t.name)
  const { id, bag } = nextThemeId(ids, effectiveId(getSkin()), toggleMode, shuffleBag)
  shuffleBag = bag
  saveToggle()
  // A manual pick ends "match system", otherwise the toggle would be undone.
  if (matchSystem.enabled) setMatchSystem({ enabled: false })
  setThemePalette(id)
}

/** A palette command changes only the currently displayed view. */
export function setThemePalette(id: string, skin: Skin = getSkin()): void {
  if (!valid(id)) return
  viewThemes = { ...viewThemes, [skin]: id }
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewThemes)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(VIEW_KEY)
  applyCurrentView()
}

export function useViewThemes(): Record<Skin, string> {
  return useSyncExternalStore(subscribeTheme, () => viewThemes, () => viewThemes)
}

function applyCurrentView(): void {
  preview = null
  paletteId = effectiveId(getSkin())
  state = themeAppearance(paletteId)
  try {
    // Keep legacy readers compatible; view-themes is authoritative on reload.
    localStorage.setItem(PALETTE_KEY, paletteId)
    localStorage.setItem(STORAGE_KEY, state)
    // The legacy keys above would make the next launch read as an older install that
    // wants one theme for both views, so the per-view choice is written alongside them.
    localStorage.setItem(VIEW_KEY, JSON.stringify(viewThemes))
    persistDurableUserConfigKey(VIEW_KEY)
    persistDurableUserConfigKey(PALETTE_KEY)
    persistDurableUserConfigKey(STORAGE_KEY)
  } catch { /* optional storage */ }
  try { applyPaletteToCSS(findPalette(paletteId)!) } catch { /* non-browser */ }
  emit()
}
const releaseSkin = subscribeSkin(applyCurrentView)
if (import.meta.hot) import.meta.hot.dispose(releaseSkin)

export function getMatchSystem(): MatchSystem {
  return matchSystem
}

export function useMatchSystem(): MatchSystem {
  return useSyncExternalStore(subscribeTheme, getMatchSystem, getMatchSystem)
}

/** Change the system-following settings. A light slot only takes a light theme, a dark slot a dark one. */
export function setMatchSystem(next: Partial<MatchSystem>): void {
  const merged = { ...matchSystem }
  if (typeof next.enabled === 'boolean') merged.enabled = next.enabled
  if (next.light && valid(next.light) && themeAppearance(next.light) === 'light') merged.light = next.light
  if (next.dark && valid(next.dark) && themeAppearance(next.dark) === 'dark') merged.dark = next.dark
  matchSystem = merged
  try { localStorage.setItem(MATCH_KEY, JSON.stringify(matchSystem)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(MATCH_KEY)
  applyCurrentView()
}

// Follow the system live while matching. Re-evaluated on every change event.
try {
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const onSystemChange = () => { if (matchSystem.enabled) applyCurrentView() }
  query.addEventListener('change', onSystemChange)
  if (import.meta.hot) import.meta.hot.dispose(() => query.removeEventListener('change', onSystemChange))
} catch { /* no matchMedia (tests) */ }

export { BUNDLED_THEMES }
