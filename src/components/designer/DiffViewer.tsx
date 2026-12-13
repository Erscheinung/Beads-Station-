// Rich diff & safe raster-image preview viewer shared by SessionView and
// ArtifactReview. Supports Unified and Split modes with tabular line numbers,
// theme-safe green/red hunk tinting, and strictly inert raster previews.

import { useMemo, useState } from 'react'
import { convertFileSrc } from '@tauri-apps/api/core'
import { buildSplitRows, isSafeRasterImage, MAX_IMAGE_PREVIEW_BYTES, parseUnifiedDiff, type DiffLine } from './diffModel'
import { formatBytes } from './sessionChanges'

export type DiffMode = 'unified' | 'split'

export function DiffViewer({
  diff,
  content,
  path,
  workspacePath,
  binary = false,
  size = 0,
  defaultMode = 'unified',
  actions,
}: {
  diff: string | null
  content?: string | null
  path?: string
  workspacePath?: string
  binary?: boolean
  size?: number
  defaultMode?: DiffMode
  actions?: React.ReactNode
}) {
  const [mode, setMode] = useState<DiffMode>(defaultMode)
  const [imgFailed, setImgFailed] = useState(false)

  const parsed = useMemo(() => (diff ? parseUnifiedDiff(diff) : []), [diff])
  const splitRows = useMemo(() => (mode === 'split' && diff ? buildSplitRows(parsed) : []), [mode, diff, parsed])

  if (binary) {
    const canPreviewRaster = path ? isSafeRasterImage(path, size) : false
    const isTooLarge = path && /\.(png|jpe?g|webp)$/i.test(path) && size > MAX_IMAGE_PREVIEW_BYTES
    const imgSrc = canPreviewRaster && workspacePath && path
      ? (() => { try { return convertFileSrc(`${workspacePath.replace(/\/+$/, '')}/${path}`) } catch { return null } })()
      : null

    return (
      <div className="du-diff" data-testid={canPreviewRaster ? 'raster-image-card' : 'binary-preview-card'}>
        {actions && <div className="du-diff__bar">{actions}</div>}
        {canPreviewRaster && imgSrc && !imgFailed ? (
          <div className="du-diff__image-wrap">
            <img
              src={imgSrc}
              alt={path ?? 'Changed image'}
              className="du-diff__image"
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
            <p className="du-diff__image-meta">{path} · {formatBytes(size)}</p>
          </div>
        ) : (
          <pre className="du-diff__pre du-diff__pre--plain">
            {canPreviewRaster
              ? `Raster image (${formatBytes(size)}). Preview available in the desktop app.`
              : isTooLarge
                ? `Image exceeds 4 MB preview limit (${formatBytes(size)}).`
                : `Binary file (${formatBytes(size)}). No text preview.`}
          </pre>
        )}
      </div>
    )
  }

  if (!diff) {
    return (
      <div className="du-diff">
        {actions && <div className="du-diff__bar">{actions}</div>}
        <pre className="du-diff__pre du-diff__pre--plain">{content ?? 'No preview for this file.'}</pre>
      </div>
    )
  }

  return (
    <div className="du-diff" data-testid="diff-viewer" data-mode={mode}>
      <div className="du-diff__bar">
        <div className="du-seg" role="group" aria-label="Diff view mode">
          <button type="button" aria-pressed={mode === 'unified'} onClick={() => setMode('unified')}>Unified</button>
          <button type="button" aria-pressed={mode === 'split'} onClick={() => setMode('split')}>Split</button>
        </div>
        {actions}
      </div>
      {mode === 'unified' ? (
        <pre className="du-diff__pre">
          {parsed.map((line, index) => (
            <span key={index} className={`du-diff__line du-diff__line--${line.kind}`}>
              <span className="du-diff__ln" aria-hidden>{line.oldLine ?? ''}</span>
              <span className="du-diff__ln" aria-hidden>{line.newLine ?? ''}</span>
              <span className="du-diff__code">{line.raw}</span>
            </span>
          ))}
        </pre>
      ) : (
        <pre className="du-diff__pre du-diff__pre--split">
          {splitRows.map((row, index) => {
            if (row.kind !== 'pair') {
              return (
                <span key={index} className={`du-diff__line du-diff__line--${row.kind}`}>
                  <span className="du-diff__code">{row.header}</span>
                </span>
              )
            }
            return (
              <span key={index} className="du-diff__split-row">
                <SplitCell line={row.left} side="left" />
                <SplitCell line={row.right} side="right" />
              </span>
            )
          })}
        </pre>
      )}
    </div>
  )
}

function SplitCell({ line, side }: { line?: DiffLine; side: 'left' | 'right' }) {
  if (!line) {
    return <span className="du-diff__split-cell du-diff__split-cell--empty"><span className="du-diff__ln" aria-hidden /><span className="du-diff__code" /></span>
  }
  const num = side === 'left' ? line.oldLine : line.newLine
  return (
    <span className={`du-diff__split-cell du-diff__line--${line.kind}`}>
      <span className="du-diff__ln" aria-hidden>{num ?? ''}</span>
      <span className="du-diff__code">{line.raw}</span>
    </span>
  )
}
