// A pane can carry its own theme. Everything drawn inside a pane (restored
// screen, headless view) reads it here instead of the app-wide palette.
import { createContext, useContext, type CSSProperties } from 'react'
import { findPalette, useActivePalette, useCustomThemes } from '../state/theme'
import { paletteCssVars, type ThemePalette } from './themeImport'

/** Theme id of the pane being rendered; null means "follow the app theme". */
export const PaneThemeContext = createContext<string | null>(null)

/** The palette for the pane around this component: its own theme, else the app's. */
export function usePanePalette(): ThemePalette | undefined {
  const own = findPalette(useContext(PaneThemeContext))
  const app = useActivePalette()
  return own ?? app
}

/** Style that scopes the interface colours to one pane, from its own palette. Empty when it follows the app. */
export function panePaletteStyle(p: ThemePalette | undefined): CSSProperties {
  if (!p) return {}
  const vars = paletteCssVars(p)
  const style: Record<string, string> = { colorScheme: vars['color-scheme'], background: p.background }
  for (const [name, value] of Object.entries(vars)) if (name.startsWith('--')) style[name] = value
  return style as CSSProperties
}

/** A pane's own palette, kept current when a catalogue theme is saved. */
export function useOwnPalette(id: string | null | undefined): ThemePalette | undefined {
  useCustomThemes()
  return findPalette(id)
}
