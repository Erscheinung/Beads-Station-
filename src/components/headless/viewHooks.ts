import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { startPointerDrag } from '../../lib/pointerDrag'
import { getHeadlessRuns, subscribeHeadlessWatch } from '../../state/headlessWatch'

/** Mode changes stay synchronous. A burst of tail reports gets one paint. */
export function useViewerRuns(runId?: string) {
  const [runs, setRuns] = useState(getHeadlessRuns)
  useLayoutEffect(() => {
    let shown = getHeadlessRuns()
    let timer: number | undefined
    let last = performance.now()
    const flush = () => {
      window.clearTimeout(timer)
      timer = undefined
      if (document.hidden) return
      shown = getHeadlessRuns()
      last = performance.now()
      setRuns(shown)
    }
    const update = () => {
      if (document.hidden) return
      const next = getHeadlessRuns()
      if (runId && next.find(r => r.id === runId) === shown.find(r => r.id === runId)) return
      const layout = next.length !== shown.length || next.some((run, i) =>
        run.id !== shown[i].id || run.mode !== shown[i].mode || run.dismissed !== shown[i].dismissed)
      const wait = 80 - (performance.now() - last)
      if (layout || wait <= 0) flush()
      else if (timer === undefined) timer = window.setTimeout(flush, wait)
    }
    const off = subscribeHeadlessWatch(update)
    document.addEventListener('visibilitychange', flush)
    flush()
    return () => {
      off()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [runId])
  return runs
}

/** Retained terminal panes may be mounted but offscreen. */
export function useInView<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const element = ref.current
    // Zoom leaves siblings in the layout with visibility:hidden.
    const pane = element.closest<HTMLElement>('[data-pane-id]')
    let intersects = true
    const update = () => setVisible(intersects && pane?.style.visibility !== 'hidden')
    const observer = new IntersectionObserver(entries => {
      intersects = entries[entries.length - 1].isIntersecting
      update()
    })
    observer.observe(element)
    const zoom = pane && new MutationObserver(update)
    if (pane) zoom?.observe(pane, { attributes: true, attributeFilter: ['style'] })
    return () => {
      observer.disconnect()
      zoom?.disconnect()
    }
  }, [])
  return { ref, visible }
}

export function readSetting(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

export function remember(key: string, value: string) {
  try { sessionStorage.setItem(key, value) } catch { /* storage may be disabled */ }
}

const SIZE_KEY = 'bs.headless.size'
type Dimension = 'width' | 'height'
function storedSize(): Partial<Record<Dimension, number>> {
  try {
    const size = JSON.parse(readSetting(SIZE_KEY) || '{}')
    return {
      width: Number.isFinite(size.width) ? size.width : undefined,
      height: Number.isFinite(size.height) ? size.height : undefined,
    }
  } catch { return {} }
}

export function useFloatSize() {
  const [size, setSize] = useState(storedSize)
  const ref = useRef<HTMLDivElement>(null)
  function resize(dimension: Dimension, pixels: number) {
    const horizontal = dimension === 'width'
    const max = horizontal ? window.innerWidth - 32 : window.innerHeight - 54
    return { ...size, [dimension]: Math.min(max, Math.max(horizontal ? 300 : 280, pixels)) }
  }
  function drag(e: PointerEvent, dimension: Dimension) {
    if (e.button !== 0 || !ref.current) return
    e.preventDefault()
    const rect = ref.current.getBoundingClientRect()
    const horizontal = dimension === 'width'
    const start = horizontal ? e.clientX : e.clientY
    let next = size
    startPointerDrag({
      cursor: horizontal ? 'ew-resize' : 'ns-resize',
      onMove: move => {
        next = resize(dimension, rect[dimension] + start - (horizontal ? move.clientX : move.clientY))
        setSize(next)
      },
      onEnd: () => remember(SIZE_KEY, JSON.stringify(next)),
    })
  }
  function adjust(dimension: Dimension, delta: number) {
    if (!ref.current) return
    const next = resize(dimension, ref.current.getBoundingClientRect()[dimension] + delta)
    setSize(next)
    remember(SIZE_KEY, JSON.stringify(next))
  }
  return { size, ref, drag, adjust }
}
