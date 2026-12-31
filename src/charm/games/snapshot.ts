import { findTerminalSession } from '../../lib/terminalSessions'
import { buildLevel, type Edge, type TextRow, type Wall } from './level'

function redInk(value: number, palette: boolean) {
  if (palette) {
    if (value < 16 || value >= 232) return value === 1 || value === 9
    const cube = value - 16
    return Math.floor(cube / 36) >= 3 && Math.floor(cube / 6) % 6 <= 1 && cube % 6 <= 1
  }
  const red = value >> 16
  return red > 100 && red > ((value >> 8) & 255) * 1.5 && red > (value & 255) * 1.5
}

export function snapshot(seed: number) {
  const width = window.innerWidth, height = window.innerHeight
  const rows: TextRow[] = [], edges: Edge[] = [], walls: Wall[] = []
  for (const element of document.querySelectorAll<HTMLElement>('[data-pane-id], [data-bs-split-seam], [role="tablist"], [data-terminal-tab], .bs-app-statusline')) {
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height || rect.right <= 0 || rect.left >= width || rect.bottom <= 0 || rect.top >= height ||
      getComputedStyle(element).visibility === 'hidden') continue
    const x = Math.max(0, rect.left), end = Math.min(width, rect.right)
    if (element.hasAttribute('data-bs-split-seam') && rect.height > rect.width) {
      walls.push({ x: (x + end) / 2, top: rect.top, bottom: rect.bottom })
      continue
    }
    edges.push({ x, end, y: rect.top })
    const id = element.dataset.paneId
    if (!id) continue
    edges.push({ x, end, y: rect.bottom })
    for (const side of [x, end]) {
      if (side > 24 && side < width - 24) walls.push({ x: side, top: rect.top, bottom: rect.bottom })
    }
    const terminal = findTerminalSession(id)?.terminal
    const screen = element.querySelector('.xterm-screen')?.getBoundingClientRect()
    if (!terminal || !screen?.width || !screen.height) continue
    const buffer = terminal.buffer.active
    const cell = screen.width / terminal.cols, lineHeight = screen.height / terminal.rows
    const reuse = buffer.getNullCell()
    for (let row = 0; row < terminal.rows; row++) {
      const y = screen.top + (row + 1) * lineHeight
      const line = buffer.getLine(buffer.viewportY + row)
      if (!line || y > rect.bottom + 1 || y <= rect.top) continue
      let text = '', red = false
      for (let col = 0; col < terminal.cols; col++) {
        const c = line.getCell(col, reuse)
        const chars = c?.getChars()
        if (!c || c.isInvisible() || screen.left + col * cell < x - 1 || screen.left + col * cell >= end) text += ' '
        else if (!c.getWidth()) text += '_'
        else if (!chars?.trim()) text += ' '
        else {
          text += chars.length === 1 ? chars : '_'
          if (!c.isFgDefault() && redInk(c.getFgColor(), c.isFgPalette())) red = true
        }
      }
      if (text.trim()) rows.push({ left: screen.left, y, cell, text, red })
    }
  }
  return buildLevel(width, height, rows, edges, walls, seed)
}
