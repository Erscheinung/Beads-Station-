import { describe, it, expect, vi } from 'vitest'
import { FRESH_VIEW_THEMES, initialViewThemes } from './themeDefaults'

const known = new Set(['fahrenheit', 'one-light', 'tokyonight-storm', 'gruvbox-dark', 'rose-pine', 'nord', 'ghostty:Saved One'])
const isValid = (id: unknown) => typeof id === 'string' && known.has(id)
const none = { view: {}, palette: null, mode: null }

describe('initial per-view themes', () => {
  it('gives a fresh install Fahrenheit in the terminal and One Light in the Designer', () => {
    expect(initialViewThemes(none, isValid)).toEqual({ terminal: 'fahrenheit', designer: 'one-light' })
    expect(FRESH_VIEW_THEMES).toEqual({ terminal: 'fahrenheit', designer: 'one-light' })
  })

  it('treats corrupt saved data as fresh', () => {
    expect(initialViewThemes({ view: 'oops', palette: null, mode: null }, isValid)).toEqual(FRESH_VIEW_THEMES)
    expect(initialViewThemes({ view: { terminal: 'gone', designer: 7 }, palette: null, mode: null }, isValid)).toEqual(FRESH_VIEW_THEMES)
  })

  it('keeps an existing user on their saved per-view choice', () => {
    expect(initialViewThemes({ view: { terminal: 'nord', designer: 'gruvbox-dark' }, palette: null, mode: null }, isValid)).toEqual({ terminal: 'nord', designer: 'gruvbox-dark' })
    expect(initialViewThemes({ view: { designer: 'ghostty:Saved One' }, palette: 'rose-pine', mode: 'dark' }, isValid)).toEqual({ terminal: 'rose-pine', designer: 'ghostty:Saved One' })
  })

  it('seeds both views from an older global choice so nothing changes on update', () => {
    expect(initialViewThemes({ view: {}, palette: 'gruvbox-dark', mode: null }, isValid)).toEqual({ terminal: 'gruvbox-dark', designer: 'gruvbox-dark' })
    expect(initialViewThemes({ view: {}, palette: 'gruvbox-dark', mode: 'light' }, isValid)).toEqual({ terminal: 'one-light', designer: 'one-light' })
    expect(initialViewThemes({ view: {}, palette: 'removed-theme', mode: 'dark' }, isValid)).toEqual({ terminal: 'tokyonight-storm', designer: 'tokyonight-storm' })
    expect(initialViewThemes({ view: {}, palette: null, mode: 'dark' }, isValid)).toEqual({ terminal: 'tokyonight-storm', designer: 'tokyonight-storm' })
  })
})

describe('theme store on load', () => {
  const load = async () => { vi.resetModules(); const t = await import('./theme'); const s = await import('./skin'); return { t, s } }

  it('applies the Fahrenheit palette to the page on a fresh install and One Light in the Designer', async () => {
    localStorage.clear()
    document.documentElement.removeAttribute('style')
    const { t, s } = await load()
    s.setSkin('terminal')
    expect(t.getThemePaletteId()).toBe('fahrenheit')
    expect(document.documentElement.style.getPropertyValue('--bs-bg')).toBe('#000000')
    s.setSkin('designer')
    expect(t.getThemePaletteId()).toBe('one-light')
    expect(t.getTheme()).toBe('light')
    s.setSkin('terminal')
  })

  it('does not turn the terminal light just because the Designer was opened on a fresh install', async () => {
    localStorage.clear()
    const first = await load()
    first.s.setSkin('designer')
    first.s.setSkin('terminal')
    const second = await load()
    second.s.setSkin('terminal')
    expect(second.t.getThemePaletteId()).toBe('fahrenheit')
    second.s.setSkin('designer')
    expect(second.t.getThemePaletteId()).toBe('one-light')
    second.s.setSkin('terminal')
  })

  it('leaves an existing install on its saved theme', async () => {
    localStorage.clear()
    localStorage.setItem('beads-station.themePaletteId', 'nord')
    const { t, s } = await load()
    s.setSkin('terminal')
    expect(t.getThemePaletteId()).toBe('nord')
    s.setSkin('designer')
    expect(t.getThemePaletteId()).toBe('nord')
    s.setSkin('terminal')
  })
})
