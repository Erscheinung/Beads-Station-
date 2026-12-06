import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { act } from 'react'
import {
  activeTabRoot, leavesOf, paneThemeId, restoreProjects, serializeProjects, setActiveProject, setPaneTheme, splitActive,
} from './termPanes'
import { applyCatalogueTheme, findPalette, getCustomThemes, resolvePanePalette, setThemePalette, setThemePreview, getActivePalette } from './theme'
import { paletteFromScheme } from '../themes/catalogueLoader'
import { AnsiScreen } from '../lib/ansiScreen'
import { PaneThemeContext } from '../lib/paneTheme'
import { setSkin } from './skin'

const paneIds = () => leavesOf(activeTabRoot()).map(l => l.paneId)

describe('per-pane theme', () => {
  beforeEach(() => {
    localStorage.clear()
    setSkin('terminal')
    setThemePalette('fahrenheit')
    setActiveProject('paneTheme', '~/pane-theme')
    splitActive('v')
  })

  it('a pane theme beats the app theme, and following the app removes it', () => {
    const [a, b] = paneIds()
    setPaneTheme(a, 'catppuccin-latte')
    expect(paneThemeId(a)).toBe('catppuccin-latte')
    expect(paneThemeId(b)).toBeNull()
    expect(resolvePanePalette(paneThemeId(a))?.name).toBe('catppuccin-latte')
    expect(resolvePanePalette(paneThemeId(b))?.name).toBe('fahrenheit')
    setPaneTheme(a, null)
    expect(paneThemeId(a)).toBeNull()
  })

  it('changing the app theme does not touch a pane that has its own', () => {
    const [a, b] = paneIds()
    setPaneTheme(a, 'dracula')
    setThemePalette('nord')
    expect(resolvePanePalette(paneThemeId(a))?.name).toBe('dracula')
    expect(resolvePanePalette(paneThemeId(b))?.name).toBe('nord')
    expect(paneThemeId(a)).toBe('dracula')
  })

  it('an unknown pane theme falls back to the app theme instead of breaking the pane', () => {
    const [a] = paneIds()
    setPaneTheme(a, 'theme-that-was-removed')
    expect(resolvePanePalette(paneThemeId(a))?.name).toBe('fahrenheit')
  })

  it('is saved with the layout, and old layouts without it load fine', () => {
    const [a, b] = paneIds()
    setPaneTheme(a, 'rose-pine-dawn')
    const json = serializeProjects()
    expect(json).toContain('rose-pine-dawn')
    setActiveProject('elsewhere', '~/else')
    restoreProjects(json)
    setActiveProject('paneTheme', '~/pane-theme')
    const restored = leavesOf(activeTabRoot())
    expect(restored.find(l => l.paneId === a)?.theme).toBe('rose-pine-dawn')
    expect(restored.find(l => l.paneId === b)?.theme).toBeUndefined()
    const legacy = JSON.stringify(JSON.parse(json), (key, value) => key === 'theme' ? undefined : value)
    expect(() => restoreProjects(legacy)).not.toThrow()
  })

  it('a catalogue theme is saved as a palette so a pane can use it after a restart', () => {
    const row = ['101820', 'e0e8f0', 'ffcc00', '', '', ...Array.from({ length: 16 }, (_, i) => (0x202020 + i * 0x0a0a0a).toString(16))]
    const palette = paletteFromScheme('ghostty:Test Scheme', row)
    applyCatalogueTheme(palette, 'terminal')
    expect(findPalette('ghostty:Test Scheme')?.background).toBe('#101820')
    expect(JSON.parse(localStorage.getItem('beads-station.custom-themes.v1')!)['ghostty:Test Scheme'].background).toBe('#101820')
    expect(JSON.parse(localStorage.getItem('beads-station.view-themes.v1')!).terminal).toBe('ghostty:Test Scheme')
    const [a] = paneIds()
    setPaneTheme(a, 'ghostty:Test Scheme')
    expect(resolvePanePalette(paneThemeId(a))?.accent).toBe(palette.accent)
    expect(Object.keys(getCustomThemes())).toContain('ghostty:Test Scheme')
  })

  it('a live preview changes what terminals draw with, and ends cleanly', () => {
    const preview = paletteFromScheme('ghostty:Preview', ['222222', 'dddddd', '', '', '', ...Array(16).fill('888888')])
    setThemePreview(preview)
    expect(getActivePalette()?.name).toBe('ghostty:Preview')
    setThemePreview(null)
    expect(getActivePalette()?.name).toBe('fahrenheit')
    expect(findPalette('ghostty:Preview')).toBeUndefined()
  })
})

describe('restored screen palette', () => {
  beforeEach(() => { localStorage.clear(); setSkin('terminal'); setThemePalette('fahrenheit') })
  const line = '\u001b[31mred text\u001b[0m'

  it('uses the app palette by default and the pane palette inside a themed pane', () => {
    const { rerender } = render(<AnsiScreen lines={[line]} />)
    expect(screen.getByTestId('ansi-saved-screen').style.background).toBe('rgb(0, 0, 0)')
    expect(screen.getByText('red text').style.color).toBe('rgb(205, 160, 116)')
    rerender(<PaneThemeContext.Provider value="catppuccin-latte"><AnsiScreen lines={[line]} /></PaneThemeContext.Provider>)
    expect(screen.getByTestId('ansi-saved-screen').style.background).toBe('rgb(239, 241, 245)')
    expect(screen.getByText('red text').style.color).toBe('rgb(210, 15, 57)')
  })

  it('keeps the pane palette when the app theme changes', () => {
    render(<PaneThemeContext.Provider value="catppuccin-latte"><AnsiScreen lines={[line]} /></PaneThemeContext.Provider>)
    act(() => setThemePalette('nord'))
    expect(screen.getByTestId('ansi-saved-screen').style.background).toBe('rgb(239, 241, 245)')
  })

  it('falls back to the app palette when the pane theme is unknown', () => {
    render(<PaneThemeContext.Provider value="vanished"><AnsiScreen lines={[line]} /></PaneThemeContext.Provider>)
    expect(screen.getByTestId('ansi-saved-screen').style.background).toBe('rgb(0, 0, 0)')
  })
})
