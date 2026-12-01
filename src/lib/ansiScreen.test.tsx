import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AnsiScreen, parseAnsiLine, serializeBufferWithAnsi, stripAnsi, xterm256ToCss } from './ansiScreen'

describe('ansiScreen', () => {
  it('parses 16-color, 256-color, RGB truecolor, bold, dim, underline and inverse SGR sequences', () => {
    const line = '\u001b[1;38;2;122;162;247mPulseQuoteScheduler\u001b[0m \u001b[2mThought for 8s\u001b[0m \u001b[38;5;214m●\u001b[0m \u001b[7mNORMAL\u001b[0m'
    const spans = parseAnsiLine(line)
    expect(spans).toHaveLength(7)
    expect(spans[0].text).toBe('PulseQuoteScheduler')
    expect(spans[0].style.bold).toBe(true)
    expect(spans[0].style.fg).toBe('rgb(122, 162, 247)')
    expect(spans[2].text).toBe('Thought for 8s')
    expect(spans[2].style.dim).toBe(true)
    expect(spans[4].text).toBe('●')
    expect(spans[4].style.fg).toBe(xterm256ToCss(214))
    expect(spans[6].text).toBe('NORMAL')
    expect(spans[6].style.inverse).toBe(true)
    expect(stripAnsi(line)).toBe('PulseQuoteScheduler Thought for 8s ● NORMAL')
  })

  it('serializes styled cells from an xterm-like buffer', () => {
    const makeCell = (ch: string, rgbFg?: number, bold = false) => ({
      getChars: () => ch,
      getWidth: () => 1,
      isBold: () => bold,
      isDim: () => false,
      isItalic: () => false,
      isUnderline: () => false,
      isInverse: () => false,
      isStrikethrough: () => false,
      isFgRGB: () => rgbFg !== undefined,
      getFgColor: () => rgbFg ?? 0,
      isFgPalette: () => false,
      isBgRGB: () => false,
      getBgColor: () => 0,
      isBgPalette: () => false,
      isBgDefault: () => true,
    })
    const cells = [makeCell('H', 0x7aa2f7, true), makeCell('i', 0x7aa2f7, true), makeCell(' '), makeCell(' ')]
    const buffer = {
      length: 1,
      getNullCell: () => undefined,
      getLine: () => ({
        length: cells.length,
        translateToString: () => 'Hi',
        getCell: (x: number) => cells[x],
      }),
    }
    const { lines, ansiLines } = serializeBufferWithAnsi(buffer as never)
    expect(lines).toEqual(['Hi'])
    expect(ansiLines[0]).toContain('\u001b[0;1;38;2;122;162;247mHi\u001b[0m')
  })

  it('renders ANSI-colored spans inside AnsiScreen without losing formatting', () => {
    render(<AnsiScreen lines={['\u001b[32mUpdate installed\u001b[0m']} />)
    const pre = screen.getByTestId('ansi-saved-screen')
    expect(pre.textContent).toContain('Update installed')
    expect(pre.querySelector('span[style*="color"]')).not.toBeNull()
  })
})
