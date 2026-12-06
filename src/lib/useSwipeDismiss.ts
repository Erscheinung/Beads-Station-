// Press, hold and flick a pill or overlay sideways (or down) to dismiss it.
// Built on startPointerDrag: HTML5 drag events never reach the page while native
// file drops are on, and iframes swallow pointer events.

import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { startPointerDrag } from './pointerDrag'
import { shouldDismissSwipe, swipeOpacity } from '../state/headlessPolicy'

const DRAG_START_PX = 5
const LEAVE_MS = 160

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface SwipeDismiss {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  style: CSSProperties
  dragging: boolean
  leaving: boolean
}

/** `onDismiss` runs after the slide-out (immediately with reduced motion). */
export function useSwipeDismiss(onDismiss: () => void): SwipeDismiss {
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    // Buttons and inputs inside the surface keep their own clicks.
    const target = event.target as HTMLElement
    if (target !== event.currentTarget && target.closest('button, a, input, summary, textarea') && !target.closest('[data-swipe-handle]')) return
    const startX = event.clientX
    const startY = event.clientY
    let moved = false
    let last = { x: 0, y: 0 }
    startPointerDrag({
      onMove: move => {
        const dx = move.clientX - startX
        const dy = Math.max(0, move.clientY - startY)
        if (!moved && Math.hypot(dx, dy) < DRAG_START_PX) return
        moved = true
        last = { x: dx, y: dy }
        setDragging(true)
        setOffset(last)
      },
      onEnd: () => {
        setDragging(false)
        if (!moved) return
        // The click that ends a drag must not also open the pill.
        const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault() }
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
        if (!shouldDismissSwipe(last.x, last.y)) {
          setOffset(null)
          return
        }
        if (prefersReducedMotion()) {
          dismissRef.current()
          return
        }
        setLeaving(true)
        // Keep going in the direction of the flick.
        setOffset(Math.abs(last.x) >= last.y ? { x: Math.sign(last.x || 1) * 220, y: 0 } : { x: 0, y: 120 })
        setTimeout(() => dismissRef.current(), LEAVE_MS)
      },
    })
  }, [])

  const style: CSSProperties = offset
    ? {
        transform: `translate(${offset.x}px, ${offset.y}px)`,
        opacity: leaving ? 0 : swipeOpacity(offset.x, offset.y),
        transition: dragging ? 'none' : prefersReducedMotion() ? 'none' : `transform ${LEAVE_MS}ms ease, opacity ${LEAVE_MS}ms ease`,
        touchAction: 'none',
      }
    : { touchAction: 'none' }
  return { onPointerDown, style, dragging, leaving }
}
