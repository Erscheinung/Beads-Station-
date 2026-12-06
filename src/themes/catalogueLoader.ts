// The full scheme catalogue (src/themes/catalogue.json, built by
// scripts/build-theme-catalogue.mjs from iTerm2-Color-Schemes) is ~250 KB, so
// it is its own chunk and is only fetched when "Browse all themes" opens.
// A scheme the user picks is saved as a parsed palette, so startup never needs it.
import { parseGhosttyTheme, type ThemePalette } from '../lib/themeImport'

/** [background, foreground, cursor, selection bg, selection fg, ...16 ANSI], hex without '#', '' when absent. */
export type CompactScheme = readonly string[]
export type Catalogue = Record<string, CompactScheme>

/** Id prefix for a scheme picked from the catalogue (bundled themes use plain slugs). */
export const CATALOGUE_ID_PREFIX = 'ghostty:'

let loading: Promise<Catalogue> | null = null
/** Fetch the catalogue once; later calls share the same promise. */
export function loadCatalogue(): Promise<Catalogue> {
  loading ??= import('./catalogue.json').then(module => (module.default ?? module) as Catalogue).catch(error => { loading = null; throw error })
  return loading
}

/** "Rosé Pine" -> "rose-pine": the id bundled themes use for the same scheme. */
export function slugThemeName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\+/g, ' plus ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

const HEX6 = /^[0-9a-f]{6}$/i

/** Id a catalogue scheme is stored under: its bundled twin when there is one. */
export function catalogueThemeId(name: string, bundledIds: ReadonlySet<string>): string {
  const slug = slugThemeName(name)
  return bundledIds.has(slug) ? slug : CATALOGUE_ID_PREFIX + name
}

/** Turn one catalogue row into a full palette. Throws on a malformed row. */
export function paletteFromScheme(id: string, row: CompactScheme): ThemePalette {
  if (row.length !== 21 || ![row[0], row[1], ...row.slice(5)].every(c => HEX6.test(c))) throw new Error(`Malformed theme row for ${id}`)
  const lines = [`background = #${row[0]}`, `foreground = #${row[1]}`]
  if (HEX6.test(row[2])) lines.push(`cursor-color = #${row[2]}`)
  if (HEX6.test(row[3])) lines.push(`selection-background = #${row[3]}`)
  if (HEX6.test(row[4])) lines.push(`selection-foreground = #${row[4]}`)
  row.slice(5).forEach((c, i) => lines.push(`palette = ${i}=#${c}`))
  return parseGhosttyTheme(id, lines.join('\n'))
}

/** Human label for an id: "gruvbox-dark" -> "gruvbox dark", "ghostty:Ayu Mirage" -> "Ayu Mirage". */
export function themeLabel(id: string): string {
  return id.startsWith(CATALOGUE_ID_PREFIX) ? id.slice(CATALOGUE_ID_PREFIX.length) : id.replace(/-/g, ' ')
}
