// A native web view laid over a browser pane (Code-d2o.3, Rust side in
// src-tauri/src/browser_view.rs).
//
// The pane renders an empty "hole" element; this hook asks the backend for a
// native view at the hole's position and keeps it there: on resize, layout
// changes and scrolling of ancestors. A native view always draws above the
// page, so it is hidden whenever the hole is not really visible (another tab,
// zero size, the Designer skin) or an overlay (dialog, palette, menu) is open.
//
// If the backend cannot make a view (the browser test harness, an older
// backend) the hook reports `failed` and the pane falls back to an iframe.

import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { paneTabNumber, subscribeTermPanes } from '../state/termPanes'

export interface Rect { x: number; y: number; width: number; height: number }

/** Things that draw over panes. While one is open the native view hides so it does not cover it. */
export const OVERLAY_SELECTOR = '[role="dialog"], [aria-modal="true"], [role="menu"], .bs-palette'

/** The hole's rectangle in window points, or null when it is not on screen. */
export function visibleRect(rect: Rect | null, viewport: { width: number; height: number }): Rect | null {
  if (!rect || rect.width < 4 || rect.height < 4) return null
  if (rect.x >= viewport.width || rect.y >= viewport.height || rect.x + rect.width <= 0 || rect.y + rect.height <= 0) return null
  return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
}

export function sameRect(a: Rect | null, b: Rect | null): boolean {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function overlayOpen(hole: HTMLElement): boolean {
  for (const element of document.querySelectorAll(OVERLAY_SELECTOR)) {
    // An overlay inside the pane itself (its own menu) is part of the pane chrome, above the hole.
    if (!hole.parentElement?.contains(element) && (element as HTMLElement).offsetParent !== null) return true
  }
  return false
}

function hidden(hole: HTMLElement): boolean {
  if (hole.offsetParent === null) return true
  for (let node: HTMLElement | null = hole; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.visibility === 'hidden' || style.display === 'none') return true
  }
  return false
}

export type NativeViewState = 'starting' | 'native' | 'failed'

/**
 * Drive the native view for one pane. `url` empty means nothing to show yet.
 * `generation` bumps force a reload. `onNavigated` gets links the user followed.
 */
export function useNativeBrowserView(paneId: string, url: string, generation: number, enabled: boolean, onNavigated: (url: string) => void): { hole: React.RefObject<HTMLDivElement | null>; state: NativeViewState } {
  const hole = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<NativeViewState>(enabled ? 'starting' : 'failed')
  const created = useRef(false)
  const last = useRef<{ rect: Rect | null; shown: boolean }>({ rect: null, shown: false })
  const reloaded = useRef(generation)
  const navigated = useRef(onNavigated)
  navigated.current = onNavigated

  // Create or navigate.
  useEffect(() => {
    if (!enabled) { setState('failed'); return }
    if (!url) return
    const element = hole.current
    const rect = element ? visibleRect(element.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }) : null
    let cancelled = false
    invoke('browser_view_open', { paneId, url, bounds: rect ?? { x: 0, y: 0, width: 1, height: 1 } })
      .then(() => {
        if (cancelled) return
        created.current = true
        last.current = { rect, shown: true }
        setState('native')
        if (!rect) void invoke('browser_view_visible', { paneId, visible: false }).catch(() => {})
        // Reload only for a new press of Reload/Go, not when a followed link changes the url.
        if (generation !== reloaded.current) { reloaded.current = generation; void invoke('browser_view_reload', { paneId }).catch(() => {}) }
      })
      .catch(() => { if (!cancelled) setState('failed') })
    return () => { cancelled = true }
  }, [paneId, url, generation, enabled])

  // Follow the hole: position, size, visibility.
  useEffect(() => {
    if (state !== 'native') return
    let frame = 0
    const sync = () => {
      frame = 0
      const element = hole.current
      if (!element || !created.current) return
      const rect = hidden(element) || overlayOpen(element) ? null : visibleRect(element.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight })
      const shown = rect !== null
      if (shown && !sameRect(rect, last.current.rect)) void invoke('browser_view_bounds', { paneId, bounds: rect }).catch(() => {})
      if (shown !== last.current.shown) void invoke('browser_view_visible', { paneId, visible: shown }).catch(() => {})
      last.current = { rect: rect ?? last.current.rect, shown }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    const resize = new ResizeObserver(schedule)
    if (hole.current) resize.observe(hole.current)
    resize.observe(document.body)
    // Overlays opening or closing, tabs switching, splits moving: all change the DOM.
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'open'] })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    const stopPanes = subscribeTermPanes(schedule)
    schedule()
    return () => {
      if (frame) cancelAnimationFrame(frame)
      resize.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      stopPanes()
    }
  }, [paneId, state])

  // Links followed inside the page update the pane's address.
  useEffect(() => {
    if (state !== 'native') return
    let stop: (() => void) | null = null
    let dropped = false
    void listen<{ paneId: string; url: string }>('browser-view-navigated', event => {
      if (event.payload?.paneId === paneId && typeof event.payload.url === 'string') navigated.current(event.payload.url)
    }).then(unlisten => { if (dropped) unlisten(); else stop = unlisten })
    return () => { dropped = true; stop?.() }
  }, [paneId, state])

  // Leaving the screen hides the view; a pane that no longer exists closes it.
  useEffect(() => () => {
    if (!created.current) return
    void invoke('browser_view_visible', { paneId, visible: false }).catch(() => {})
    window.setTimeout(() => {
      if (paneTabNumber(paneId) === null) {
        created.current = false
        void invoke('browser_view_close', { paneId }).catch(() => {})
      }
    }, 0)
  }, [paneId])

  return { hole, state }
}

/** Back or forward in the native view's own history. */
export function nativeHistory(paneId: string, forward: boolean): void {
  void invoke('browser_view_history', { paneId, forward }).catch(() => {})
}
