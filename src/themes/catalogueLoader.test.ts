import { describe, it, expect } from 'vitest'
import { CATALOGUE_ID_PREFIX, catalogueThemeId, loadCatalogue, paletteFromScheme, slugThemeName, themeLabel } from './catalogueLoader'
import { BUNDLED_THEMES } from './index'

describe('theme catalogue', () => {
  it('loads lazily, once, and every row parses into a complete palette', async () => {
    const first = loadCatalogue()
    expect(loadCatalogue()).toBe(first)
    const catalogue = await first
    const names = Object.keys(catalogue)
    expect(names.length).toBeGreaterThan(1000)
    for (const name of ['Dracula+', 'Catppuccin Latte', 'Fahrenheit']) expect(names).toContain(name)
    const hex = /^#[0-9a-f]{6}$/i
    for (const name of names) {
      const p = paletteFromScheme(CATALOGUE_ID_PREFIX + name, catalogue[name])
      for (const key of ['background', 'foreground', 'cursor', 'accent', 'orange', 'black', 'brightWhite'] as const) expect(p[key], `${name} ${key}`).toMatch(hex)
    }
  })

  it('keeps the compact row faithful to the scheme it came from', async () => {
    const catalogue = await loadCatalogue()
    const p = paletteFromScheme('x', catalogue['Catppuccin Latte'])
    expect(p.background).toBe('#eff1f5')
    expect(p.foreground).toBe('#4c4f69')
    expect(p.red).toBe('#d20f39')
    expect(p.brightWhite).toBe('#6c6f85')
  })

  it('rejects malformed rows instead of drawing garbage', () => {
    expect(() => paletteFromScheme('bad', ['000000', 'ffffff'])).toThrow()
    expect(() => paletteFromScheme('bad', ['zzzzzz', 'ffffff', '', '', '', ...Array(16).fill('000000')])).toThrow()
  })

  it('stores a picked scheme under its bundled twin when there is one', () => {
    const bundled = new Set(BUNDLED_THEMES.map(t => t.name))
    expect(slugThemeName('Rosé Pine Dawn')).toBe('rose-pine-dawn')
    expect(catalogueThemeId('Rose Pine Dawn', bundled)).toBe('rose-pine-dawn')
    expect(catalogueThemeId('Dracula+ High Contrast', bundled)).toBe('ghostty:Dracula+ High Contrast')
    expect(slugThemeName('Dracula+')).toBe('dracula-plus')
    expect(catalogueThemeId('Dracula+', bundled)).toBe('ghostty:Dracula+')
    expect(catalogueThemeId('Dracula', bundled)).toBe('dracula')
    expect(themeLabel('ghostty:Dracula+ High Contrast')).toBe('Dracula+ High Contrast')
    expect(themeLabel('rose-pine-dawn')).toBe('rose pine dawn')
  })
})
