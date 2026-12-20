// Peek: an image or video laid over the pane whose link was clicked (or the
// whole window when it came from the Explorer or the Designer).
//
// The file is read by the webview itself through Tauri's asset protocol, so no
// bytes cross IPC and video seeking works. The backend adds exactly this file
// to the protocol's scope first (`media_peek_allow`).

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { closePeek, openPeek, usePeek } from '../state/mediaPeek'
import { peekPlatform, stepIndex } from './mediaPeekLogic'
import './MediaPeek.css'

interface MediaInfo { path: string; bytes: number; kind: 'image' | 'video'; src?: string }
interface HeadVersion { info: MediaInfo; unchanged: boolean }
type Compare = { state: 'off' } | { state: 'loading' } | { state: 'none' | 'same' } | { state: 'on'; head: MediaInfo }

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
  return <PeekBody key={`${request.paneId ?? ''}:${request.path}`} path={request.path} paneId={request.paneId ?? null} restoreFocus={request.restoreFocus} />
}

function PeekBody({ path, paneId, restoreFocus }: { path: string; paneId: string | null; restoreFocus?: () => void }) {
  const platform = peekPlatform()
  const [siblings, setSiblings] = useState<string[]>([])
  const [compare, setCompare] = useState<Compare>({ state: 'off' })
  const [split, setSplit] = useState(50)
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

  // 0.2.7: the other images and videos in this folder, for the arrow keys.
  useEffect(() => {
    if (!info) return
    let live = true
    invoke<string[]>('media_siblings', { path: info.path })
      .then(list => { if (live && Array.isArray(list)) setSiblings(list) })
      .catch(() => { /* stepping is a nicety; the peek still works */ })
    return () => { live = false }
  }, [info])
  const position = info ? siblings.indexOf(info.path) : -1
  const step = useCallback((by: 1 | -1) => {
    const next = stepIndex(position, siblings.length, by)
    if (next === null) return
    openPeek({ path: siblings[next], paneId, restoreFocus })
  }, [position, siblings, paneId, restoreFocus])

  const toggleCompare = () => {
    if (compare.state !== 'off') { setCompare({ state: 'off' }); return }
    setCompare({ state: 'loading' })
    invoke<HeadVersion | null>('media_head_version', { path: info?.path ?? path })
      .then(found => setCompare(!found ? { state: 'none' } : found.unchanged ? { state: 'same' } : { state: 'on', head: found.info }))
      .catch(reason => { setCompare({ state: 'off' }); setError(String(reason)) })
  }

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
    else if (event.key === 'ArrowRight' && !(event.target instanceof HTMLInputElement)) { stop(); step(1) }
    else if (event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)) { stop(); step(-1) }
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
            <span className="bs-peek-meta">{[size, info ? formatBytes(info.bytes) : null, siblings.length > 1 && position >= 0 ? `${position + 1} of ${siblings.length}` : null].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="bs-peek-actions">
            {info?.kind === 'image' && <>
              <button aria-label="Zoom out" onClick={() => setZoomAround(zoom / 1.5)}>−</button>
              <button aria-label="Fit" onClick={() => setZoomAround(1)}>{Math.round(zoom * 100)}%</button>
              <button aria-label="Zoom in" onClick={() => setZoomAround(zoom * 1.5)}>+</button>
            </>}
            {info?.kind === 'video' && <button aria-pressed={loop} onClick={() => setLoop(value => !value)}>Loop {loop ? 'on' : 'off'}</button>}
            {siblings.length > 1 && <>
              <button aria-label="Previous file" title="Previous in this folder (Left arrow)" onClick={() => step(-1)}>‹</button>
              <button aria-label="Next file" title="Next in this folder (Right arrow)" onClick={() => step(1)}>›</button>
            </>}
            {info?.kind === 'image' && <button aria-pressed={compare.state === 'on'} disabled={compare.state === 'loading'} onClick={toggleCompare}
              title="Swipe between this image and the version in the last commit">Compare with last commit</button>}
            <button onClick={() => openWith('preview')} disabled={!info}>{info?.kind === 'video' || platform !== 'mac' ? 'Open' : 'Open in Preview'}</button>
            {platform === 'mac' && <button onClick={() => openWith('quicklook')} disabled={!info}>Quick Look</button>}
            <button onClick={() => openWith('reveal')} disabled={!info}>{platform === 'mac' ? 'Reveal in Finder' : platform === 'windows' ? 'Show in Explorer' : 'Open folder'}</button>
            <button aria-label="Close preview" onClick={closePeek}>Close</button>
          </div>
        </header>
        <div className="bs-peek-stage" onWheel={onWheel} onPointerDown={info?.kind === 'image' ? onPointerDown : undefined} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          style={{ cursor: info?.kind === 'image' ? (zoom > 1 ? 'grab' : 'zoom-in') : 'default' }}>
          {error && <p className="bs-peek-error" role="alert">{error}</p>}
          {!error && !info && <p className="bs-peek-note">Loading…</p>}
          {(compare.state === 'none' || compare.state === 'same') && <p className="bs-peek-compare-note" role="status">{compare.state === 'none' ? 'This file is not in the last commit, so there is nothing to compare.' : 'Same as the last commit.'}</p>}
          {src && info?.kind === 'image' && compare.state === 'on' && <div className="bs-peek-compare" data-testid="media-peek-compare">
            <img src={src} alt={`${name} now`} draggable={false} />
            <img src={compare.head.src ?? convertFileSrc(compare.head.path)} alt={`${name} in the last commit`} draggable={false} data-testid="media-peek-head"
              style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
            <span className="bs-peek-compare-line" style={{ left: `${split}%` }} aria-hidden />
            <span className="bs-peek-compare-tag bs-peek-compare-tag--left">Last commit</span>
            <span className="bs-peek-compare-tag bs-peek-compare-tag--right">Now</span>
            <input type="range" min={0} max={100} value={split} aria-label="Compare position" onChange={event => setSplit(Number(event.target.value))} onPointerDown={event => event.stopPropagation()} />
          </div>}
          {src && info?.kind === 'image' && compare.state !== 'on' && <img src={src} alt={name} draggable={false} data-testid="media-peek-image"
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
