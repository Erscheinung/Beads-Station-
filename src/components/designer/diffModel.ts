// Pure unified/split diff parser and safe raster-image path validator for
// SessionView and ArtifactReview.

export type DiffLineKind = 'meta' | 'hunk' | 'context' | 'add' | 'del'

export interface DiffLine {
  kind: DiffLineKind
  oldLine: number | null
  newLine: number | null
  /** Raw text including leading '+', '-', ' ' for diff lines so copy/search sees exact diff markers. */
  raw: string
  /** Text without the leading diff sigil for split view. */
  text: string
}

export interface SplitDiffRow {
  kind: 'meta' | 'hunk' | 'pair'
  header?: string
  left?: DiffLine
  right?: DiffLine
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export function parseUnifiedDiff(diff: string): DiffLine[] {
  const lines = diff.split('\n')
  const result: DiffLine[] = []
  let oldNum = 0
  let newNum = 0
  let inHunk = false

  for (const line of lines) {
    const hunkMatch = HUNK_RE.exec(line)
    if (hunkMatch) {
      oldNum = Number(hunkMatch[1])
      newNum = Number(hunkMatch[2])
      inHunk = true
      result.push({ kind: 'hunk', oldLine: null, newLine: null, raw: line, text: line })
      continue
    }
    if (!inHunk) {
      if (line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('new file') || line.startsWith('deleted file')) {
        result.push({ kind: 'meta', oldLine: null, newLine: null, raw: line, text: line })
        continue
      }
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      result.push({ kind: 'add', oldLine: null, newLine: newNum++, raw: line, text: line.slice(1) })
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      result.push({ kind: 'del', oldLine: oldNum++, newLine: null, raw: line, text: line.slice(1) })
    } else if (line.startsWith('\\ No newline')) {
      result.push({ kind: 'meta', oldLine: null, newLine: null, raw: line, text: line })
    } else if (inHunk) {
      result.push({ kind: 'context', oldLine: oldNum++, newLine: newNum++, raw: line, text: line.startsWith(' ') ? line.slice(1) : line })
    } else {
      result.push({ kind: 'meta', oldLine: null, newLine: null, raw: line, text: line })
    }
  }
  return result
}

export function buildSplitRows(lines: readonly DiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.kind === 'meta' || line.kind === 'hunk') {
      rows.push({ kind: line.kind, header: line.raw })
      i++
      continue
    }
    if (line.kind === 'context') {
      rows.push({ kind: 'pair', left: line, right: line })
      i++
      continue
    }
    // Pair contiguous deletions with following additions side by side.
    const dels: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'del') { dels.push(lines[i]); i++ }
    const adds: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'add') { adds.push(lines[i]); i++ }
    const count = Math.max(dels.length, adds.length)
    for (let k = 0; k < count; k++) {
      rows.push({ kind: 'pair', left: dels[k], right: adds[k] })
    }
  }
  return rows
}

/** Strict 4 MiB bound for safe local raster previews. */
export const MAX_IMAGE_PREVIEW_BYTES = 4 * 1024 * 1024

const SAFE_RASTER_EXT = /\.(png|jpe?g|webp)$/i

/**
 * True only for relative, workspace-confined raster images (png/jpg/jpeg/webp)
 * within the 4 MiB safety bound. Explicitly rejects svg, html, absolute paths,
 * and path traversal segments.
 */
export function isSafeRasterImage(relativePath: string, sizeBytes: number): boolean {
  if (!relativePath || relativePath.startsWith('/') || relativePath.startsWith('\\')) return false
  if (relativePath.includes('\0')) return false
  const segments = relativePath.split(/[\\/]/)
  if (segments.some(seg => seg === '..' || seg === '.')) return false
  if (!SAFE_RASTER_EXT.test(relativePath)) return false
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_IMAGE_PREVIEW_BYTES) return false
  return true
}
