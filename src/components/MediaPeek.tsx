// Peek: an image or video laid over the pane whose link was clicked (or the
// whole window when it came from the Explorer or the Designer).
//
// The file is read by the webview itself through Tauri's asset protocol, so no
// bytes cross IPC and video seeking works. The backend adds exactly this file
// to the protocol's scope first (`media_peek_allow`).

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { closePeek, usePeek } from '../state/mediaPeek'
import './MediaPeek.css'

interface MediaInfo { path: string; bytes: number; kind: 'image' | 'video'; src?: string }

const MIN_ZOOM = 1
const MAX_ZOOM = 16

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function MediaPeek() {
  const request = usePeek()
  if (!request) return null
  return <PeekBody key={`${request.paneId ?? ''}:${request.path}`} path={request.path} paneId={request.paneId ?? null} />
}

function PeekBody({ path, paneId }: { path: string; paneId: string | null }) {
  const root = useRef<HTMLDivElement>(null)
  const [info, setInfo] = useState<MediaInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [size, setSize] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [loop, setLoop] = useState(false)
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null)

  // Cover the pane the link was in; no pane means the whole window.
  useLayoutEffect(() => {
    const measure = () => {
      const pane = paneId ? document.querySelector(`[data-terminal-pane="${CSS.escape(paneId)}"]`) : null
      if (!pane) { setRect(null); return }
      const box = pane.getBoundingClientRect()
      setRect({ top: box.top, left: box.left, width: box.width, height: box.height })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [paneId])

  useEffect(() => {
    let live = true
    invoke<MediaInfo>('media_peek_allow', { path })
      .then(found => { if (live) setInfo(found) })
      .catch(reason => { if (live) setError(String(reason)) })
    return () => { live = false }
  }, [path])

  useEffect(() => { root.current?.focus() }, [])

  const setZoomAround = useCallback((next: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    setZoom(clamped)
    if (clamped === 1) setPan({ x: 0, y: 0 })
  }, [])

  const openWith = (action: 'preview' | 'quicklook' | 'reveal') => {
    invoke('media_open', { path: info?.path ?? path, action }).catch(reason => setError(String(reason)))
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const stop = () => { event.preventDefault(); event.stopPropagation() }
    if (event.key === 'Escape') { stop(); closePeek() }
    else if (event.key === '+' || event.key === '=') { stop(); setZoomAround(zoom * 1.5) }
    else if (event.key === '-' || event.key === '_') { stop(); setZoomAround(zoom / 1.5) }
    else if (event.key === '0') { stop(); setZoomAround(1) }
    else if (event.key === 'Tab') { /* keep the header buttons reachable */ }
    else if (!event.metaKey && !event.ctrlKey) event.stopPropagation()
  }

  const onWheel = (event: React.WheelEvent) => {
    // A trackpad pinch arrives as a wheel with ctrlKey set.
    if (event.ctrlKey) setZoomAround(zoom * Math.exp(-event.deltaY * 0.01))
    else if (zoom > 1) setPan(current => ({ x: current.x - event.deltaX, y: current.y - event.deltaY }))
  }

  const onPointerDown = (event: React.PointerEvent) => {
    drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y, moved: false }
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event: React.PointerEvent) => {
    const start = drag.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true
    if (start.moved && zoom > 1) setPan({ x: start.panX + dx, y: start.panY + dy })
  }
  const onPointerUp = () => {
    const start = drag.current
    drag.current = null
    // A click (not a drag) toggles between fit and 2x.
    if (start && !start.moved && info?.kind === 'image') setZoomAround(zoom > 1 ? 1 : 2)
  }

  const name = path.split('/').pop() ?? path
  const src = info ? info.src ?? convertFileSrc(info.path) : null
  const style = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : { top: 0, left: 0, right: 0, bottom: 0 }

  return createPortal(
    <div className="bs-peek" style={style} ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Preview of ${name}`} data-testid="media-peek"
      onKeyDown={onKeyDown} onMouseDown={event => { if (event.target === event.currentTarget) closePeek() }}>
      <div className="bs-peek-card" onMouseDown={event => event.stopPropagation()}>
        <header className="bs-peek-head">
          <div className="bs-peek-title">
            <strong title={info?.path ?? path}>{name}</strong>
            <span className="bs-peek-meta">{[size, info ? formatBytes(info.bytes) : null].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="bs-peek-actions">
            {info?.kind === 'image' && <>
              <button aria-label="Zoom out" onClick={() => setZoomAround(zoom / 1.5)}>−</button>
              <button aria-label="Fit" onClick={() => setZoomAround(1)}>{Math.round(zoom * 100)}%</button>
              <button aria-label="Zoom in" onClick={() => setZoomAround(zoom * 1.5)}>+</button>
            </>}
            {info?.kind === 'video' && <button aria-pressed={loop} onClick={() => setLoop(value => !value)}>Loop {loop ? 'on' : 'off'}</button>}
            <button onClick={() => openWith('preview')} disabled={!info}>{info?.kind === 'video' ? 'Open' : 'Open in Preview'}</button>
            <button onClick={() => openWith('quicklook')} disabled={!info}>Quick Look</button>
            <button onClick={() => openWith('reveal')} disabled={!info}>Reveal in Finder</button>
            <button aria-label="Close preview" onClick={closePeek}>Close</button>
          </div>
        </header>
        <div className="bs-peek-stage" onWheel={onWheel} onPointerDown={info?.kind === 'image' ? onPointerDown : undefined} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          style={{ cursor: info?.kind === 'image' ? (zoom > 1 ? 'grab' : 'zoom-in') : 'default' }}>
          {error && <p className="bs-peek-error" role="alert">{error}</p>}
          {!error && !info && <p className="bs-peek-note">Loading…</p>}
          {src && info?.kind === 'image' && <img src={src} alt={name} draggable={false} data-testid="media-peek-image"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            onLoad={event => setSize(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)}
            onError={() => setError('The image could not be read. Try Open in Preview.')} />}
          {src && info?.kind === 'video' && <video src={src} controls loop={loop} preload="metadata" data-testid="media-peek-video"
            onLoadedMetadata={event => setSize(`${event.currentTarget.videoWidth} × ${event.currentTarget.videoHeight}`)}
            onError={() => setError('The video could not be played here. Try Open or Quick Look.')} />}
        </div>
      </div>
    </div>,
    document.body,
  )
}
