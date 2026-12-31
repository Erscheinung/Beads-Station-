import { describe, expect, it } from 'vitest'
import { BUNDLED_THEMES } from './index'
import { SIGNATURE_THEMES } from './signature'
import { contrastRatio, deriveChrome, toHsl, type ChromeColors, type ThemePalette } from '../lib/themeImport'

const all = BUNDLED_THEMES.map(t => [t.name, t] as const)
const worst = (color: string, c: ChromeColors) => Math.min(contrastRatio(color, c.bg), contrastRatio(color, c.bgElev))

describe('interface colours in every bundled theme', () => {
  it.each(all)('%s: status and provider colours can be read as text', (_id, theme) => {
    const c = deriveChrome(theme)
    for (const key of ['red', 'green', 'yellow', 'cyan', 'magenta', 'info', 'orange', 'claude', 'codex', 'gemini', 'qwen'] as const) {
      expect(worst(c[key], c), key).toBeGreaterThanOrEqual(4.45)
    }
  })

  it.each(all)('%s: text on a filled button or badge can be read', (_id, theme) => {
    const c = deriveChrome(theme)
    for (const [fill, text] of [[c.accent, c.onAccent], [c.orange, c.onOrange], [c.red, c.onRed], [c.green, c.onGreen]]) {
      expect(contrastRatio(fill, text), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  // The complaint this guards: a theme whose "green" slot is brown made a passed check look like a warning.
  it.each(all)('%s: red reads as red and green as green', (_id, theme) => {
    const c = deriveChrome(theme)
    const [red] = toHsl(c.red), [green] = toHsl(c.green)
    expect(red >= 335 || red <= 26, `red ${c.red} has hue ${red.toFixed(0)}`).toBe(true)
    expect(green >= 68 && green <= 176, `green ${c.green} has hue ${green.toFixed(0)}`).toBe(true)
  })
})

describe('signature themes', () => {
  const ansi: Array<keyof ThemePalette> = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan']
  it.each(SIGNATURE_THEMES.map(t => t.id))('%s keeps every terminal colour readable', id => {
    const t = BUNDLED_THEMES.find(b => b.name === id)!
    for (const key of ansi) expect(contrastRatio(t[key] as string, t.background), key).toBeGreaterThanOrEqual(4.5)
    // Dim text (comments, hints) still has to be legible.
    expect(contrastRatio(t.brightBlack, t.background), 'dim').toBeGreaterThanOrEqual(4)
  })
})
