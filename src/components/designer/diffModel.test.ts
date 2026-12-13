import { describe, expect, it } from 'vitest'
import { buildSplitRows, isSafeRasterImage, MAX_IMAGE_PREVIEW_BYTES, parseUnifiedDiff } from './diffModel'

const SAMPLE_DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -10,3 +10,4 @@',
  ' const a = 1',
  '-const b = 2',
  '+const b = 3',
  '+const c = 4',
  ' export { a, b }',
].join('\n')

describe('parseUnifiedDiff & buildSplitRows', () => {
  it('assigns old and new line numbers to context, deleted, and added lines', () => {
    const parsed = parseUnifiedDiff(SAMPLE_DIFF)
    const contentLines = parsed.filter(l => l.kind !== 'meta' && l.kind !== 'hunk')
    expect(contentLines.map(l => [l.kind, l.oldLine, l.newLine, l.raw])).toEqual([
      ['context', 10, 10, ' const a = 1'],
      ['del', 11, null, '-const b = 2'],
      ['add', null, 11, '+const b = 3'],
      ['add', null, 12, '+const c = 4'],
      ['context', 12, 13, ' export { a, b }'],
    ])
  })

  it('pairs contiguous deletions and additions into split rows', () => {
    const rows = buildSplitRows(parseUnifiedDiff(SAMPLE_DIFF))
    const pairs = rows.filter(r => r.kind === 'pair')
    expect(pairs).toHaveLength(4)
    // Line 11 del paired with line 11 add
    expect(pairs[1].left?.raw).toBe('-const b = 2')
    expect(pairs[1].right?.raw).toBe('+const b = 3')
    // Second addition has empty left cell
    expect(pairs[2].left).toBeUndefined()
    expect(pairs[2].right?.raw).toBe('+const c = 4')
  })
})

describe('isSafeRasterImage', () => {
  it('accepts bounded workspace-relative raster images', () => {
    expect(isSafeRasterImage('docs/images/shot.png', 20480)).toBe(true)
    expect(isSafeRasterImage('assets/hero.JPG', 1024)).toBe(true)
    expect(isSafeRasterImage('ui/preview.webp', MAX_IMAGE_PREVIEW_BYTES)).toBe(true)
  })

  it('rejects svg, html, oversized files, absolute paths, and traversal', () => {
    expect(isSafeRasterImage('logo.svg', 1024)).toBe(false)
    expect(isSafeRasterImage('page.html', 1024)).toBe(false)
    expect(isSafeRasterImage('docs/big.png', MAX_IMAGE_PREVIEW_BYTES + 1)).toBe(false)
    expect(isSafeRasterImage('docs/empty.png', 0)).toBe(false)
    expect(isSafeRasterImage('/etc/passwd.png', 100)).toBe(false)
    expect(isSafeRasterImage('../secret.png', 100)).toBe(false)
    expect(isSafeRasterImage('docs/../secret.png', 100)).toBe(false)
  })
})
