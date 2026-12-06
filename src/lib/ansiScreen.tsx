// Full-color ANSI screen serializer and safe React renderer.
//
// Captures real SGR colors and text styles (16-color theme palette, 256-color,
// 24-bit RGB truecolor, bold, dim, italic, underline, strikethrough, inverse)
// from an xterm.js buffer so restored/cached agent panes (Claude, Codex,
// Antigravity) preserve their original live formatting instead of monochrome text.
// Also shared by the headless agent watcher for live ANSI-formatted logs.

import { useMemo } from 'react'
import type { IBuffer, IBufferCell } from 'xterm'
import { getActivePalette } from '../state/theme'
import { usePanePalette } from './paneTheme'
import type { ThemePalette } from './themeImport'
import { useTerminalAppearance } from '../state/terminalAppearance'

export interface AnsiStyle {
  fg?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  inverse?: boolean
}

export interface AnsiSpan {
  text: string
  style: AnsiStyle
}

export interface PaletteColors {
  background: string
  foreground: string
  ansi: readonly string[]
}

const DEFAULT_ANSI = [
  '#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
  '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5',
] as const

/** Colours the saved-screen renderer needs from a theme (the app's, or a pane's own). */
export function paletteColorsFor(p: ThemePalette | undefined): PaletteColors {
  if (!p) return { background: '#1f2335', foreground: '#c0caf5', ansi: DEFAULT_ANSI }
  return {
    background: p.background ?? '#1f2335',
    foreground: p.foreground ?? '#c0caf5',
    ansi: [
      p.black ?? DEFAULT_ANSI[0],
      p.red ?? DEFAULT_ANSI[1],
      p.green ?? DEFAULT_ANSI[2],
      p.yellow ?? DEFAULT_ANSI[3],
      p.blue ?? DEFAULT_ANSI[4],
      p.magenta ?? DEFAULT_ANSI[5],
      p.cyan ?? DEFAULT_ANSI[6],
      p.white ?? DEFAULT_ANSI[7],
      p.brightBlack ?? DEFAULT_ANSI[8],
      p.brightRed ?? DEFAULT_ANSI[9],
      p.brightGreen ?? DEFAULT_ANSI[10],
      p.brightYellow ?? DEFAULT_ANSI[11],
      p.brightBlue ?? DEFAULT_ANSI[12],
      p.brightMagenta ?? DEFAULT_ANSI[13],
      p.brightCyan ?? DEFAULT_ANSI[14],
      p.brightWhite ?? DEFAULT_ANSI[15],
    ],
  }
}

/** Standard xterm 256-color index to CSS color. */
export function xterm256ToCss(index: number, ansi16: readonly string[] = DEFAULT_ANSI): string {
  if (index < 0 || index > 255) return ''
  if (index < 16) return ansi16[index] ?? DEFAULT_ANSI[index]
  if (index < 232) {
    const n = index - 16
    const r = Math.floor(n / 36)
    const g = Math.floor((n % 36) / 6)
    const b = n % 6
    const step = (v: number) => (v === 0 ? 0 : 55 + v * 40)
    return `rgb(${step(r)}, ${step(g)}, ${step(b)})`
  }
  const gray = 8 + (index - 232) * 10
  return `rgb(${gray}, ${gray}, ${gray})`
}

function cellSgrKey(cell: IBufferCell): string {
  const parts: string[] = []
  if (cell.isBold()) parts.push('1')
  if (cell.isDim()) parts.push('2')
  if (cell.isItalic()) parts.push('3')
  if (cell.isUnderline()) parts.push('4')
  if (cell.isInverse()) parts.push('7')
  if (cell.isStrikethrough()) parts.push('9')
  if (cell.isFgRGB()) {
    const c = cell.getFgColor()
    parts.push(`38;2;${(c >> 16) & 255};${(c >> 8) & 255};${c & 255}`)
  } else if (cell.isFgPalette()) {
    const idx = cell.getFgColor()
    if (idx >= 0 && idx < 8) parts.push(String(30 + idx))
    else if (idx >= 8 && idx < 16) parts.push(String(90 + (idx - 8)))
    else if (idx >= 16 && idx < 256) parts.push(`38;5;${idx}`)
  }
  if (cell.isBgRGB()) {
    const c = cell.getBgColor()
    parts.push(`48;2;${(c >> 16) & 255};${(c >> 8) & 255};${c & 255}`)
  } else if (cell.isBgPalette()) {
    const idx = cell.getBgColor()
    if (idx >= 0 && idx < 8) parts.push(String(40 + idx))
    else if (idx >= 8 && idx < 16) parts.push(String(100 + (idx - 8)))
    else if (idx >= 16 && idx < 256) parts.push(`48;5;${idx}`)
  }
  return parts.join(';')
}

/**
 * Serialize the newest lines of an xterm buffer into both plain text (`lines`)
 * and compact SGR-styled lines (`ansiLines`) bounded by byte budget.
 */
export function serializeBufferWithAnsi(
  buffer: IBuffer,
  maxLines = 200,
  maxPlainChars = 64 * 1024,
  maxAnsiChars = 140 * 1024,
): { lines: string[]; ansiLines: string[] } {
  const first = Math.max(0, buffer.length - maxLines)
  const lines: string[] = []
  const ansiLines: string[] = []
  const reusable = typeof buffer.getNullCell === 'function' ? buffer.getNullCell() : undefined
  let plainChars = 0
  let ansiChars = 0

  for (let y = first; y < buffer.length && plainChars < maxPlainChars; y++) {
    const line = buffer.getLine(y)
    const plain = (line?.translateToString(true) ?? '').slice(0, Math.max(0, maxPlainChars - plainChars))
    lines.push(plain)
    plainChars += plain.length

    if (!line || typeof line.getCell !== 'function' || ansiChars >= maxAnsiChars) {
      ansiLines.push(plain)
      continue
    }

    // Find the last non-empty or styled cell so trailing default spaces don't bloat storage.
    let lastCol = -1
    for (let x = line.length - 1; x >= 0; x--) {
      const cell = line.getCell(x, reusable)
      if (!cell) continue
      const ch = cell.getChars()
      const styledBg = !cell.isBgDefault() || cell.isInverse()
      if ((ch && ch !== ' ') || styledBg) {
        lastCol = x
        break
      }
    }

    if (lastCol < 0) {
      ansiLines.push('')
      continue
    }

    let out = ''
    let prevKey = ''
    for (let x = 0; x <= lastCol; x++) {
      const cell = line.getCell(x, reusable)
      if (!cell) continue
      const width = cell.getWidth()
      if (width === 0) continue // trailing half of a wide glyph
      const key = cellSgrKey(cell)
      if (key !== prevKey) {
        out += key ? `\u001b[0;${key}m` : '\u001b[0m'
        prevKey = key
      }
      const ch = cell.getChars()
      out += ch || ' '
    }
    if (prevKey) out += '\u001b[0m'
    if (ansiChars + out.length <= maxAnsiChars) {
      ansiLines.push(out)
      ansiChars += out.length
    } else {
      ansiLines.push(plain)
    }
  }

  return { lines, ansiLines }
}

/** Parse one ANSI SGR string into styled spans mapped against the active terminal palette. */
export function parseAnsiLine(line: string, palette: PaletteColors = paletteColorsFor(getActivePalette())): AnsiSpan[] {
  if (!line.includes('\u001b[')) {
    return line ? [{ text: line, style: {} }] : []
  }
  const spans: AnsiSpan[] = []
  let style: AnsiStyle = {}
  const re = /\u001b\[([0-9:;]*)m/g
  let cursor = 0
  let match: RegExpExecArray | null

  const pushText = (text: string) => {
    if (!text) return
    const prev = spans[spans.length - 1]
    if (prev && sameStyle(prev.style, style)) {
      prev.text += text
    } else {
      spans.push({ text, style: { ...style } })
    }
  }

  while ((match = re.exec(line)) !== null) {
    if (match.index > cursor) pushText(line.slice(cursor, match.index))
    cursor = match.index + match[0].length
    const raw = match[1]
    if (!raw) {
      style = {}
      continue
    }
    const tokens = raw.replace(/:/g, ';').split(';').map(v => (v === '' ? 0 : Number(v)))
    for (let i = 0; i < tokens.length; i++) {
      const code = tokens[i]
      if (!Number.isFinite(code)) continue
      if (code === 0) style = {}
      else if (code === 1) style = { ...style, bold: true }
      else if (code === 2) style = { ...style, dim: true }
      else if (code === 3) style = { ...style, italic: true }
      else if (code === 4) style = { ...style, underline: true }
      else if (code === 7) style = { ...style, inverse: true }
      else if (code === 9) style = { ...style, strikethrough: true }
      else if (code === 22) style = { ...style, bold: false, dim: false }
      else if (code === 23) style = { ...style, italic: false }
      else if (code === 24) style = { ...style, underline: false }
      else if (code === 27) style = { ...style, inverse: false }
      else if (code === 29) style = { ...style, strikethrough: false }
      else if (code >= 30 && code <= 37) style = { ...style, fg: palette.ansi[code - 30] }
      else if (code === 39) style = { ...style, fg: undefined }
      else if (code >= 90 && code <= 97) style = { ...style, fg: palette.ansi[8 + (code - 90)] }
      else if (code >= 40 && code <= 47) style = { ...style, bg: palette.ansi[code - 40] }
      else if (code === 49) style = { ...style, bg: undefined }
      else if (code >= 100 && code <= 107) style = { ...style, bg: palette.ansi[8 + (code - 100)] }
      else if ((code === 38 || code === 48) && tokens[i + 1] === 5 && tokens[i + 2] !== undefined) {
        const color = xterm256ToCss(tokens[i + 2], palette.ansi)
        style = code === 38 ? { ...style, fg: color } : { ...style, bg: color }
        i += 2
      } else if ((code === 38 || code === 48) && tokens[i + 1] === 2 && tokens[i + 4] !== undefined) {
        const r = Math.min(255, Math.max(0, tokens[i + 2]))
        const g = Math.min(255, Math.max(0, tokens[i + 3]))
        const b = Math.min(255, Math.max(0, tokens[i + 4]))
        const color = `rgb(${r}, ${g}, ${b})`
        style = code === 38 ? { ...style, fg: color } : { ...style, bg: color }
        i += 4
      }
    }
  }
  if (cursor < line.length) pushText(line.slice(cursor))
  return spans
}

function sameStyle(a: AnsiStyle, b: AnsiStyle): boolean {
  return (
    a.fg === b.fg
    && a.bg === b.bg
    && Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.dim) === Boolean(b.dim)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.strikethrough) === Boolean(b.strikethrough)
    && Boolean(a.inverse) === Boolean(b.inverse)
  )
}

function spanCss(style: AnsiStyle, palette: PaletteColors): React.CSSProperties | undefined {
  const fg = style.inverse ? (style.bg ?? palette.background) : style.fg
  const bg = style.inverse ? (style.fg ?? palette.foreground) : style.bg
  const deco = [style.underline ? 'underline' : '', style.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ')
  if (!fg && !bg && !style.bold && !style.dim && !style.italic && !deco) return undefined
  return {
    color: fg,
    backgroundColor: bg,
    fontWeight: style.bold ? 600 : undefined,
    opacity: style.dim ? 0.65 : undefined,
    fontStyle: style.italic ? 'italic' : undefined,
    textDecoration: deco || undefined,
  }
}

/** One ANSI-styled line (reused by RestoredPane and HeadlessWatcher). */
export function AnsiLine({ text, palette }: { text: string; palette?: PaletteColors }) {
  const panePalette = usePanePalette()
  const fallback = useMemo(() => paletteColorsFor(panePalette), [panePalette])
  const pal = palette ?? fallback
  const spans = useMemo(() => parseAnsiLine(text, pal), [text, pal])
  if (spans.length === 0) return <>{'\n'}</>
  return <>
    {spans.map((span, idx) => {
      const css = spanCss(span.style, pal)
      return css ? <span key={idx} style={css}>{span.text}</span> : <span key={idx}>{span.text}</span>
    })}
    {'\n'}
  </>
}

/** Full-color terminal screen renderer matching the user's live terminal theme and font. */
export function AnsiScreen({ lines, ariaLabel = 'Saved terminal screen', emptyText }: {
  lines: string[]
  ariaLabel?: string
  emptyText?: string
}) {
  const appearance = useTerminalAppearance()
  const panePalette = usePanePalette()
  const palette = useMemo(() => paletteColorsFor(panePalette), [panePalette])
  const fontFamily = `${/^[\w-]+$/.test(appearance.fontFamily) ? appearance.fontFamily : `'${appearance.fontFamily}'`}, 'JetBrainsMono Nerd Font', monospace`

  if (!lines.length || lines.every(l => l.length === 0)) {
    return (
      <pre
        aria-label={ariaLabel}
        className="bs-ansi-screen"
        style={{
          background: palette.background,
          color: palette.foreground,
          fontFamily,
          fontSize: appearance.fontSize,
          lineHeight: appearance.lineHeight,
        }}
      >
        {emptyText ?? 'No terminal screen was captured before the app stopped.'}
      </pre>
    )
  }

  return (
    <pre
      aria-label={ariaLabel}
      data-testid="ansi-saved-screen"
      className="bs-ansi-screen"
      style={{
        background: palette.background,
        color: palette.foreground,
        fontFamily,
        fontSize: appearance.fontSize,
        lineHeight: appearance.lineHeight,
      }}
    >
      {lines.map((line, index) => (
        <AnsiLine key={index} text={line} palette={palette} />
      ))}
    </pre>
  )
}

/** Strip ANSI escape sequences for plain-text comparisons/tests. */
export function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9:;]*m/g, '')
}
