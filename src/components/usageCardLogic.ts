import { pace, type DayUsage, type LimitWindow } from './designer/transcripts'

export interface MeterView {
  label: string
  /** Percent left, or null when the window has reset since the reading. */
  left: number | null
  /** Percent of the window's time still to go: an even burn leaves exactly this much. */
  even: number
  resets: string
  /** One plain clause, only when it helps you decide something. */
  note: string | null
  tone: 'ok' | 'low' | 'out'
}

export function meterView(label: string, window: LimitWindow, nowSeconds = Date.now() / 1000): MeterView {
  const reading = pace(window, nowSeconds)
  if (reading.status === 'reset') return { label, left: null, even: 0, resets: 'has reset since the last reading', note: null, tone: 'ok' }
  const left = Math.round(100 - reading.used)
  const even = Math.round(100 - reading.elapsed)
  let note: string | null = null
  if (reading.status === 'ahead' && reading.elapsed > 3) {
    // At this rate, when does it run out?
    const total = window.windowMinutes * 60
    const spentSeconds = (reading.elapsed / 100) * total
    const untilEmpty = spentSeconds * (left / Math.max(1, reading.used))
    if (untilEmpty < total - spentSeconds) note = `At this pace it runs out in ${roughly(untilEmpty)}`
  }
  return { label, left, even, resets: reading.resetsIn, note, tone: left <= 5 ? 'out' : left <= 20 ? 'low' : 'ok' }
}

export function roughly(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = minutes / 60
  return hours < 36 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`
}

export function readingAge(at: number | null, now = Date.now()): string | null {
  if (at === null) return null
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 48) return `${Math.round(minutes / 60)} h ago`
  return `${Math.round(minutes / 1440)} days ago`
}

/** New tokens, without what was read back from the cache. */
export const freshTokens = (day: DayUsage) => day.input + day.output + day.cacheCreate
