import type { Issue } from '../../../types/issue'
import type { TranscriptSummary } from '../transcripts'

export function greetingSentence(conversations: number, files: number, attention: number): string {
  const facts: string[] = []
  if (conversations) facts.push(`${conversations} conversation${conversations === 1 ? '' : 's'} today`)
  if (files) facts.push(`${files} file${files === 1 ? '' : 's'} changed`)
  if (attention) facts.push(attention === 1 ? '1 thing needs you' : `${attention} things need you`)
  return facts.length ? facts.join(', ') + '.' : ''
}

type RibbonEvent = { kind: 'conversation'; summary: TranscriptSummary } | { kind: 'ticket'; issue: Issue }
export type RibbonSegment = RibbonEvent & { start: number; end: number; lane: number; at: number }

/** A short mark gets a wider click target, kept inside the day at both ends. */
export function ribbonTarget(start: number, end: number) {
  const width = Math.max(36, end - start)
  const left = Math.max(0, Math.min((start + end - width) / 2, 1440 - width))
  return { left, width }
}

function minuteOfDay(ms: number) {
  const date = new Date(ms)
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60
}

/** Local clock positions, including on days when the clocks change. Unknown starts are points. */
export function ribbonSegments(summaries: readonly TranscriptSummary[], issues: readonly Issue[], now: number) {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const segments: RibbonSegment[] = []
  for (const summary of summaries) {
    const at = summary.modifiedMs
    if (summary.parentId || !(at >= midnight && at <= now)) continue
    const end = minuteOfDay(at)
    const created = summary.createdMs
    const start = created && created > 0 && created <= at ? minuteOfDay(Math.max(midnight, created)) : end
    segments.push({ kind: 'conversation', summary, at, start: Math.min(start, end), end, lane: 0 })
  }
  for (const issue of issues) {
    if (issue.status !== 'closed' || !issue.closed_at) continue
    const at = Date.parse(issue.closed_at)
    if (!(at >= midnight && at <= now)) continue
    const start = minuteOfDay(at)
    segments.push({ kind: 'ticket', issue, at, start, end: start, lane: 0 })
  }
  // Reserve enough space for short sessions and ticks to stay independently selectable.
  const ends: number[] = []
  for (const segment of segments.sort((a, b) => a.start - b.start)) {
    const { left, width } = ribbonTarget(segment.start, segment.end)
    const free = ends.findIndex(end => end <= left)
    segment.lane = free === -1 ? ends.length : free
    ends[segment.lane] = left + width + 4
  }
  return segments
}

export interface HunkRange { start: number; end: number }

export function diffHunks(diff: string | null) {
  if (!diff) return []
  const headers = [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)]
  return headers.map((match, index) => {
    // A deletion can have no new lines. Refer to the original span in that case.
    const deleted = match[4] === '0'
    const start = Number(deleted ? match[1] : match[3])
    const count = Number((deleted ? match[2] : match[4]) ?? 1)
    const patch = diff.slice(match.index, headers[index + 1]?.index).replace(/\n$/, '')
    return { start, end: start + Math.max(0, count - 1), patch }
  })
}

export function lineLabel(range: HunkRange) {
  return range.start === range.end ? `line ${range.start}` : `lines ${range.start}-${range.end}`
}

export function composePrompt(path: string, words: string, range?: HunkRange): string {
  return words.trim() ? `In ${path}${range ? ', around ' + lineLabel(range) : ''}: ${words.trim()}` : ''
}
