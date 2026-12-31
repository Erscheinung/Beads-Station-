export class Grid {
  readonly cells: string[][]
  readonly toneCells: string[][]
  private readonly lines: string[]
  constructor(readonly cols: number, readonly rows: number) {
    this.lines = new Array<string>(rows)
    this.cells = Array.from({ length: rows }, () => Array<string>(cols).fill(' '))
    this.toneCells = Array.from({ length: rows }, () => Array<string>(cols).fill(' '))
  }
  clear() { for (const row of this.cells) row.fill(' '); for (const row of this.toneCells) row.fill(' ') }
  put(x: number, y: number, ch: string, tone = ' ') {
    const column = Math.round(x), row = Math.round(y)
    if (column >= 0 && column < this.cols && row >= 0 && row < this.rows) { this.cells[row][column] = ch; this.toneCells[row][column] = tone }
  }
  text(x: number, y: number, text: string, tone = ' ') { for (let i = 0; i < text.length; i++) this.put(x + i, y, text[i], tone) }
  private serialize(grid: string[][]) {
    for (let y = 0; y < this.rows; y++) this.lines[y] = grid[y].join('')
    return this.lines.join('\n')
  }
  toString() { return this.serialize(this.cells) }
  toneString() { return this.serialize(this.toneCells) }
}
