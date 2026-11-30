// "Finished working" guess for panes that send no exact signal (Code-d2o.2).
//
// A pane counts as having worked when the user typed something real, then
// output ran for BUSY_MIN_MS with no gap over BUSY_GAP_MS, then QUIET_MS of
// silence followed. Output that is only echo, a redraw after a resize, or the
// answer to a terminal report is not work. A program that reports exactly
// (hooks, OSC 9/99/777) turns the guess off. Pure: the caller passes the clock.

export const BUSY_GAP_MS = 1500
export const BUSY_MIN_MS = 4000
export const QUIET_MS = 3000
// Output this soon after a keystroke is echo, not work.
export const ECHO_WINDOW_MS = 300
// A resize makes a TUI reprint itself; that output is not work either.
export const RESIZE_REDRAW_MS = 1000

export class QuietWorkTracker {
  private busySince = 0
  private lastOutputAt = 0
  private lastInputAt = 0
  private lastResizeAt = -Infinity
  private userInput = false
  /** True once an exact signal was seen: the guess must stay silent. */
  selfReporting = false

  /** Real typing (not a focus or device report). Arms the guess. */
  noteUserInput(now: number) {
    this.lastInputAt = now
    this.userInput = true
  }
  /** Any bytes sent to the program, including reports; only suppresses echo. */
  noteSent(now: number) {
    this.lastInputAt = now
  }
  noteResize(now: number) {
    this.lastResizeAt = now
  }
  /** Returns true when the output counts and a quiet check should be scheduled. */
  noteOutput(now: number): boolean {
    if (now - this.lastInputAt < ECHO_WINDOW_MS) return false
    if (now - this.lastResizeAt < RESIZE_REDRAW_MS) return false
    if (!this.userInput) return false
    if (now - this.lastOutputAt > BUSY_GAP_MS) this.busySince = now
    this.lastOutputAt = now
    return true
  }
  silence(now: number): number {
    return now - this.lastOutputAt
  }
  /** Call once silence reached QUIET_MS. True means announce "finished". */
  finish(running: boolean): boolean {
    const worked = this.lastOutputAt - this.busySince
    this.busySince = 0
    if (worked < BUSY_MIN_MS || !running || this.selfReporting || !this.userInput) return false
    // One announcement per piece of typing: the next needs new input.
    this.userInput = false
    return true
  }
}
