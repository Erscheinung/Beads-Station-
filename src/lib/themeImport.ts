// Parse ghostty theme files into a ThemePalette.
//
// Ghostty format (subset we care about):
//   background = #hex
//   foreground = #hex
//   cursor-color = #hex
//   selection-background = #hex
//   selection-foreground = #hex
//   palette = 0=#hex  (0-15, ANSI colors)
//   cursor-text = #hex  (text under a block cursor; defaults to the background)
//
// Beads Station extras (ignored by Ghostty, which skips unknown keys):
//   bs-accent = #hex     interface accent; defaults to ANSI blue, lifted if it is hard to read
//   bs-orange = #hex     warm highlight; defaults to ANSI yellow
//   bs-cmd-color = #hex  default colour of typed shell commands; defaults to the accent
//
// The 16 ANSI slots: 0-7 normal, 8-15 bright.

export interface ThemePalette {
  name: string
  background: string
  foreground: string
  cursor: string
  selectionBackground?: string
  selectionForeground?: string
  /** Text colour under a block cursor. */
  cursorAccent: string
  /** Interface accent (links, selection, focus). Explicit so it never depends on which ANSI slot is blue. */
  accent: string
  /** Warm highlight used for "needs attention" chrome. */
  orange: string
  /** Default colour for typed shell commands ("Typed command colour: Theme default"). */
  cmdColor: string
  // ANSI 0-15
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  cyan: string
  magenta: string
  white: string
  brightBlack: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightCyan: string
  brightMagenta: string
  brightWhite: string
}

function parseGhosttyColor(val: string): string {
  const v = val.trim()
  if (v.startsWith('#')) return v
  // ghostty also allows rgb:rr/gg/bb — ignore for now, return as-is
  return v
}

/** Parse a ghostty-format theme file into a ThemePalette. */
export function parseGhosttyTheme(name: string, source: string): ThemePalette {
  const ansi: Record<number, string> = {}
  let background = '#1f2335'
  let foreground = '#c0caf5'
  let cursor = '#c0caf5'
  let selectionBackground: string | undefined
  let selectionForeground: string | undefined
  let cursorAccent: string | undefined
  let accent: string | undefined
  let orange: string | undefined
  let cmdColor: string | undefined

  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue

    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    const val = line.slice(eq + 1).trim()

    if (key === 'background') background = parseGhosttyColor(val)
    else if (key === 'foreground') foreground = parseGhosttyColor(val)
    else if (key === 'cursor-color') cursor = parseGhosttyColor(val)
    else if (key === 'selection-background') selectionBackground = parseGhosttyColor(val)
    else if (key === 'selection-foreground') selectionForeground = parseGhosttyColor(val)
    else if (key === 'cursor-text') cursorAccent = parseGhosttyColor(val)
    else if (key === 'bs-accent') accent = parseGhosttyColor(val)
    else if (key === 'bs-orange') orange = parseGhosttyColor(val)
    else if (key === 'bs-cmd-color') cmdColor = parseGhosttyColor(val)
    else if (key === 'palette') {
      const sep = val.indexOf('=')
      if (sep !== -1) {
        const idx = parseInt(val.slice(0, sep), 10)
        const color = parseGhosttyColor(val.slice(sep + 1))
        if (!isNaN(idx) && idx >= 0 && idx <= 15) ansi[idx] = color
      }
    }
  }

  const slot = (i: number, fallback: string) => ansi[i] ?? fallback
  const blue = slot(4, '#7aa2f7')
  const yellow = slot(3, '#e0af68')
  const resolvedAccent = accent ?? ensureContrast(blue, [background], 4.5)

  return {
    name,
    background,
    foreground,
    cursor,
    selectionBackground,
    selectionForeground,
    cursorAccent: cursorAccent ?? background,
    accent: resolvedAccent,
    orange: orange ?? yellow,
    cmdColor: cmdColor ?? resolvedAccent,
    black:         slot(0, '#414868'),
    red:           slot(1, '#f7768e'),
    green:         slot(2, '#9ece6a'),
    yellow,
    blue,
    magenta:       slot(5, '#bb9af7'),
    cyan:          slot(6, '#7dcfff'),
    white:         slot(7, '#a9b1d6'),
    brightBlack:   slot(8, '#414868'),
    brightRed:     slot(9, '#f7768e'),
    brightGreen:   slot(10, '#9ece6a'),
    brightYellow:  slot(11, '#e0af68'),
    brightBlue:    slot(12, '#7aa2f7'),
    brightMagenta: slot(13, '#bb9af7'),
    brightCyan:    slot(14, '#7dcfff'),
    brightWhite:   slot(15, '#c0caf5'),
  }
}

/** Apply a ThemePalette to the document's CSS custom properties. */
export function mixColor(background: string, foreground: string, amount: number): string {
  const b = background.replace('#', ''), f = foreground.replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(b) || !/^[0-9a-f]{6}$/i.test(f)) return foreground
  return '#' + [0, 2, 4].map(i => Math.round(parseInt(b.slice(i, i + 2), 16) * (1 - amount) + parseInt(f.slice(i, i + 2), 16) * amount).toString(16).padStart(2, '0')).join('')
}
export function relativeLuminance(c: string): number {
  const rgb = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722
}
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a), y = relativeLuminance(b)
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05)
}
/** Light or dark, from the background's luminance rather than a theme id. */
export function paletteAppearance(p: Pick<ThemePalette, 'background'>): 'light' | 'dark' {
  return contrastRatio(p.background, '#000000') > contrastRatio(p.background, '#ffffff') ? 'light' : 'dark'
}
/**
 * Move `color` away from the backgrounds (toward white on dark ones, black on
 * light ones) until it reaches `min` contrast on every one of them. A colour
 * that already passes is returned untouched.
 */
export function ensureContrast(color: string, backgrounds: string[], min: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color
  const worst = (c: string) => Math.min(...backgrounds.map(bg => contrastRatio(c, bg)))
  if (worst(color) >= min) return color
  const target = backgrounds.every(bg => paletteAppearance({ background: bg }) === 'light') ? '#000000' : '#ffffff'
  for (let step = 1; step <= 20; step++) {
    const candidate = mixColor(color, target, step / 20)
    if (worst(candidate) >= min) return candidate
  }
  return target
}
/** `#rrggbb` to hue (0-360), saturation and lightness (0-1). */
export function toHsl(color: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (d === 0) return [0, 0, l]
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l]
}
export function fromHsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0') }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

/** The hue band a colour must sit in to be read as its meaning, and the hue used when it does not. */
const MEANING = {
  red: { from: 340, to: 22, hue: 4 },
  yellow: { from: 30, to: 66, hue: 44 },
  green: { from: 72, to: 172, hue: 105 },
  cyan: { from: 165, to: 215, hue: 186 },
  blue: { from: 195, to: 262, hue: 214 },
} as const
const inBand = (h: number, from: number, to: number) => from <= to ? h >= from && h <= to : h >= from || h <= to

/**
 * A status colour that reads as what it means. Some themes (Fahrenheit) fill
 * the green ANSI slot with brown: right for the terminal, wrong for a
 * "passed" mark. The slot is used when its hue fits, then its bright twin;
 * otherwise a hue is mixed at the theme's own strength, so it still belongs.
 */
export function meaningColor(meaning: keyof typeof MEANING, candidates: string[], surfaces: string[], min = 4.5): string {
  const { from, to, hue } = MEANING[meaning]
  const usable = candidates.filter(c => /^#[0-9a-f]{6}$/i.test(c))
  const fits = usable.find(c => { const [h, s] = toHsl(c); return s > .12 && inBand(h, from, to) })
  if (fits) return ensureContrast(fits, surfaces, min)
  const base = usable[0] ? toHsl(usable[0]) : [0, .5, .6]
  const light = paletteAppearance({ background: surfaces[0] }) === 'light'
  return ensureContrast(fromHsl(hue, Math.min(.72, Math.max(.42, base[1])), light ? .34 : .62), surfaces, min)
}

/** Readable text for a filled button or badge: the theme's own dark or light first, plain black or white as a last resort. */
export function textOn(fill: string, p: Pick<ThemePalette, 'background' | 'foreground'>): string {
  if (!/^#[0-9a-f]{6}$/i.test(fill)) return p.background
  const own = [p.background, p.foreground].filter(c => /^#[0-9a-f]{6}$/i.test(c)).sort((a, b) => contrastRatio(b, fill) - contrastRatio(a, fill))[0]
  if (own && contrastRatio(own, fill) >= 4.5) return own
  return contrastRatio('#000000', fill) >= contrastRatio('#ffffff', fill) ? '#000000' : '#ffffff'
}

/** Provider marks keep one recognisable hue in every theme; only the lightness follows the background. */
const PROVIDER_HUE = { claude: '#d97757', codex: '#19b38a', gemini: '#5b8def', qwen: '#a78bfa' } as const

export interface ChromeColors {
  bg: string; fg: string; bgElev: string; bgFloat: string; bgSunken: string; border: string; borderFaint: string
  fgMuted: string; fgFaint: string; accent: string; orange: string
  red: string; green: string; yellow: string; cyan: string; magenta: string; info: string
  onAccent: string; onOrange: string; onRed: string; onGreen: string
  claude: string; codex: string; gemini: string; qwen: string
}
/** Interface colours derived from a palette; every text colour reaches 4.5:1 on the surfaces it sits on. */
export function deriveChrome(p: ThemePalette): ChromeColors {
  const bgElev = mixColor(p.background, p.foreground, .055)
  const bgFloat = mixColor(p.background, p.foreground, .035)
  const surfaces = [p.background, bgElev]
  const fg = ensureContrast(p.foreground, surfaces, 4.5)
  const accent = ensureContrast(p.accent, surfaces, 4.5)
  const orange = ensureContrast(p.orange, surfaces, 4.5)
  const red = meaningColor('red', [p.red, p.brightRed], surfaces)
  const green = meaningColor('green', [p.green, p.brightGreen], surfaces)
  const provider = (hue: string) => ensureContrast(hue, surfaces, 4.5)
  return {
    bg: p.background,
    fg,
    bgElev,
    bgFloat,
    // One step away from the text: wells, rails and the stage behind cards.
    bgSunken: mixColor(p.background, '#000000', paletteAppearance(p) === 'light' ? .035 : .22),
    red,
    green,
    yellow: meaningColor('yellow', [p.yellow, p.brightYellow], surfaces),
    cyan: ensureContrast(p.cyan, surfaces, 4.5),
    magenta: ensureContrast(p.magenta, surfaces, 4.5),
    info: meaningColor('blue', [p.blue, p.brightBlue, p.cyan], surfaces),
    onAccent: textOn(accent, p),
    onOrange: textOn(orange, p),
    onRed: textOn(red, p),
    onGreen: textOn(green, p),
    claude: provider(PROVIDER_HUE.claude),
    codex: provider(PROVIDER_HUE.codex),
    gemini: provider(PROVIDER_HUE.gemini),
    qwen: provider(PROVIDER_HUE.qwen),
    border: mixColor(p.background, p.foreground, .18),
    borderFaint: mixColor(p.background, p.foreground, .09),
    fgMuted: ensureContrast(mixColor(p.background, fg, .78), surfaces, 4.5),
    fgFaint: ensureContrast(mixColor(p.background, fg, .62), surfaces, 4.5),
    accent,
    orange,
  }
}
/** The interface custom properties a palette produces, by name. Used page-wide and per pane. */
export function paletteCssVars(p: ThemePalette): Record<string, string> {
  const c = deriveChrome(p)
  return {
    '--bs-bg': c.bg,
    '--bs-bg-dark': c.bg,
    '--bs-fg': c.fg,
    '--bs-bg-elev': c.bgElev,
    '--bs-bg-float': c.bgFloat,
    '--bs-border': c.border,
    '--bs-border-faint': c.borderFaint,
    '--bs-fg-muted': c.fgMuted,
    '--bs-fg-faint': c.fgFaint,
    '--bs-bg-sunken': c.bgSunken,
    '--bs-red': c.red,
    '--bs-green': c.green,
    '--bs-yellow': c.yellow,
    '--bs-cyan': c.cyan,
    '--bs-magenta': c.magenta,
    '--bs-purple': c.magenta,
    '--bs-info': c.info,
    '--bs-on-accent': c.onAccent,
    '--bs-on-orange': c.onOrange,
    '--bs-on-red': c.onRed,
    '--bs-on-green': c.onGreen,
    '--bs-claude': c.claude,
    '--bs-codex': c.codex,
    '--bs-gemini': c.gemini,
    '--bs-qwen': c.qwen,
    '--bs-blue': c.accent,
    '--bs-accent': c.accent,
    'color-scheme': paletteAppearance(p),
    '--bs-orange': c.orange,
  }
}
export function applyPaletteToCSS(p: ThemePalette): void {
  const r = document.documentElement.style
  for (const [name, value] of Object.entries(paletteCssVars(p))) r.setProperty(name, value)
}

/** Every property `paletteCssVars` sets; read from a real palette so the two can never drift. */
const CHROME_VARS = Object.keys(paletteCssVars(parseGhosttyTheme('reset', '')))

/** Reset CSS custom properties to stylesheet defaults (empty string). */
export function resetPaletteCSS(): void {
  const r = document.documentElement.style
  for (const prop of CHROME_VARS) r.removeProperty(prop)
}
