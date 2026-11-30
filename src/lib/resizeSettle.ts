// Settles terminal resizes into one native PTY resize (Code-d2o.2, Code-xni.6).
//
// A drag reports many intermediate sizes and each PTY resize is a SIGWINCH
// that makes Claude/Codex reprint. So the size is sent once, after the layout
// stops changing. The size is measured again when the timer fires, so the PTY
// always gets what xterm ended on, never an intermediate size. A collapsed
// element (0 or 1 column) is never sent: that is a hidden pane, not a layout.

export const MIN_NATIVE_COLS = 2
export const MIN_NATIVE_ROWS = 2

export interface Size { cols: number; rows: number }

export class ResizeSettler {
  private timer: ReturnType<typeof setTimeout> | null = null
  private sent = ''

  constructor(
    private readonly settleMs: number,
    /** Refit xterm to its host and return its size; null while hidden or unmounted. */
    private readonly measure: () => Size | null,
    /** Send to the PTY; false when it cannot take it yet (not running). */
    private readonly send: (size: Size) => boolean,
  ) {}

  /** The size the PTY was started with. */
  markSent(size: Size) { this.sent = key(size) }

  /** A layout change happened; send the final size once it stops. */
  request() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.timer = null; this.flush() }, this.settleMs)
  }

  /** Send now if the size differs from what the PTY has. */
  flush() {
    const size = this.measure()
    if (!size || size.cols < MIN_NATIVE_COLS || size.rows < MIN_NATIVE_ROWS) return
    if (key(size) === this.sent) return
    if (this.send(size)) this.sent = key(size)
  }

  dispose() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}

const key = (size: Size) => `${size.cols}:${size.rows}`
