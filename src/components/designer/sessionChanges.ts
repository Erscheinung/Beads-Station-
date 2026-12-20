// The "ink spill" of a live Designer session: which files the workspace has
// changed, how much, and each file's own slice of the diff.

import type { ArtifactRevision } from './artifacts'

export interface FileChange {
  path: string
  /** new | edited | gone */
  kind: 'new' | 'edited' | 'gone'
  added: number
  removed: number
  /** This file's section of the unified diff, when git produced one. */
  diff: string | null
  /** Full text of a file git does not track yet. */
  content: string | null
  /** An image, archive or other non-text file: listed with its size, never previewed. */
  binary: boolean
  size: number
}

function kindOf(status: string): FileChange['kind'] {
  if (status.includes('D')) return 'gone'
  if (status.includes('?') || status.includes('A')) return 'new'
  return 'edited'
}

/** Split a unified diff into one section per file, keyed by the new path. */
export function diffSections(diff: string): Map<string, string> {
  const sections = new Map<string, string>()
  const starts = [...diff.matchAll(/^diff --git a\/.+? b\/(.+)$/gm)]
  starts.forEach((match, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : diff.length
    sections.set(match[1], diff.slice(match.index, end).trimEnd())
  })
  return sections
}

function countLines(section: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const line of section.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) added++
    else if (line.startsWith('-') && !line.startsWith('---')) removed++
  }
  return { added, removed }
}

export function fileChanges(revision: Pick<ArtifactRevision, 'files' | 'diff'>): FileChange[] {
  const sections = diffSections(revision.diff ?? '')
  return revision.files.map(file => {
    const binary = Boolean(file.binary)
    // git prints "Binary files differ" for these; that is not a diff to show.
    const diff = binary ? null : sections.get(file.path) ?? null
    const kind = kindOf(file.status)
    const content = diff === null && !binary ? file.content ?? null : null
    const counts = binary ? { added: 0, removed: 0 } : diff !== null
      ? countLines(diff)
      : { added: content ? content.split('\n').length - (content.endsWith('\n') ? 1 : 0) : 0, removed: 0 }
    return { path: file.path, kind, ...counts, diff, content, binary, size: file.size }
  })
}

/** One line that starts an agent CLI on a ticket; short so the shell never wraps a quoted block. */
export function ticketPrompt(issue: { id: string; title: string }): string {
  const title = issue.title.replace(/\s+/g, ' ').trim()
  return `Work on ticket ${issue.id}: ${title}. Read it with "bd show ${issue.id}" first. Keep the work scoped to this ticket, run the relevant checks, and do not close the ticket: I review the result in Beads Station.`
}

/** "12 KB" style size for the binary-file label. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// ---- 0.2.7: filter and "changed since the last capture" ----

/** What a file looks like for comparison: its diff section, else its full text. */
function signature(diff: string | null | undefined, content: string | null | undefined, hash?: string): string | null {
  return diff ?? content ?? hash ?? null
}

/**
 * Paths whose change differs from the last capture: new to the list, or a
 * different diff (or text) than was captured. With no capture there is no
 * baseline, so nothing is marked.
 */
export function changedSinceCapture(changes: readonly FileChange[], capture: Pick<ArtifactRevision, 'files' | 'diff'> | null): Set<string> {
  const marked = new Set<string>()
  if (!capture) return marked
  const sections = diffSections(capture.diff ?? '')
  const captured = new Map(capture.files.map(file => [file.path, signature(sections.get(file.path), file.content, file.binary ? file.contentHash : undefined)]))
  for (const change of changes) {
    if (!captured.has(change.path)) { marked.add(change.path); continue }
    const then = captured.get(change.path)
    const now = signature(change.diff, change.content)
    // Binary files carry no text to compare; only their presence counts.
    if (!change.binary && then !== now) marked.add(change.path)
  }
  return marked
}

/** Case-insensitive path filter; every space-separated word must appear. */
export function filterChanges(changes: readonly FileChange[], query: string): FileChange[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...changes]
  return changes.filter(change => words.every(word => change.path.toLowerCase().includes(word)))
}
