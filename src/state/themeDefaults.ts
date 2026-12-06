// Which theme each view starts with. Pure, so fresh and existing installs can be tested.
import type { Skin } from './skin'
import { DEFAULT_DESIGNER_THEME_ID, DEFAULT_LIGHT_THEME_ID, DEFAULT_TERMINAL_THEME_ID, DEFAULT_THEME_ID } from '../themes/index'

export interface SavedThemeInputs {
  /** Parsed `beads-station.view-themes.v1`, or anything when absent or corrupt. */
  view: unknown
  /** `beads-station.themePaletteId`, the pre-per-view choice. */
  palette: string | null
  /** `beads-station.theme`, the oldest light/dark flag. */
  mode: string | null
}

/** The per-skin defaults a brand-new install gets. */
export const FRESH_VIEW_THEMES: Readonly<Record<Skin, string>> = {
  terminal: DEFAULT_TERMINAL_THEME_ID,
  designer: DEFAULT_DESIGNER_THEME_ID,
}

/**
 * A saved per-view choice wins. Otherwise an older global choice seeds both views, so nobody's
 * theme changes on update. With nothing saved at all (fresh install) each view gets its own default.
 */
export function initialViewThemes(saved: SavedThemeInputs, isValid: (id: unknown) => boolean): Record<Skin, string> {
  const hadLegacy = saved.palette !== null || saved.mode !== null
  let seed: Record<Skin, string> = { ...FRESH_VIEW_THEMES }
  if (hadLegacy) {
    const legacy = saved.mode === 'light' ? DEFAULT_LIGHT_THEME_ID : (saved.palette ?? DEFAULT_THEME_ID)
    const id = isValid(legacy) ? legacy : DEFAULT_THEME_ID
    seed = { terminal: id, designer: id }
  }
  const view = (saved.view && typeof saved.view === 'object' ? saved.view : {}) as Record<string, unknown>
  for (const skin of ['terminal', 'designer'] as const) {
    const id = view[skin]
    if (isValid(id)) seed[skin] = id as string
  }
  return seed
}
