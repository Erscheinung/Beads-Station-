// The Needs Your Eye count in the Terminal top bar (0.2.7). The same items as
// the Designer inbox (src/state/attention.ts); a click opens a small popover
// and picking an item goes there. Hidden when nothing needs you, so the bar
// stays calm. Read-only: never starts a shell or an agent.
//
// TODO(you): the popover lists at most MAX_ROWS; a "Show all" row could open
// the waiting-panes panel (openNotificationPanel) for the rest.

import { useEffect, useRef, useState } from 'react'
import { openAttentionItem, useAttentionItems } from '../state/attention'
import { useProjects } from '../state/projects'
import type { AttentionKind } from './designer/needsYourEye'

const MAX_ROWS = 8
const KIND_LABEL: Record<AttentionKind, string> = { gate: 'Gate', review: 'Review', pane: 'Pane' }

export function NeedsYouChip() {
  const { projects, activeId } = useProjects()
  const active = projects.find(project => project.id === activeId) ?? projects[0] ?? null
  const items = useAttentionItems(active?.path ?? '', active?.id ?? null)
  const [open, setOpen] = useState(false)
  // Where the popover goes, from the chip's rect. It is position: fixed because
  // the top bar clips overflow, which would hide an absolutely placed popover.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false) } }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true) }
  }, [open])
  // The last item went away (you went there): fold the popover.
  useEffect(() => { if (items.length === 0) setOpen(false) }, [items.length])

  if (items.length === 0) return null
  return (
    <div className="bs-needs-you" ref={root}>
      <button
        type="button"
        className="bs-needs-you__chip"
        data-testid="topbar-needs-you"
        aria-expanded={open}
        aria-label={`Needs your eye: ${items.length}`}
        title="Waiting panes, open gates and work waiting for review"
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          setAnchor({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) })
          setOpen(value => !value)
        }}
      >
        <span className="codicon codicon-eye" aria-hidden /> {items.length}
      </button>
      {open && (
        <div className="bs-needs-you__popover" role="menu" aria-label="Needs your eye"
          style={anchor ? { top: anchor.top, right: anchor.right } : undefined}>
          {items.slice(0, MAX_ROWS).map(item => (
            <button key={item.id} type="button" role="menuitem" className="bs-needs-you__row" data-kind={item.kind}
              onClick={() => { setOpen(false); openAttentionItem(item) }}>
              <span className="bs-needs-you__kind">{KIND_LABEL[item.kind]}</span>
              <span className="bs-needs-you__label">{item.label}</span>
            </button>
          ))}
          {items.length > MAX_ROWS && <p className="bs-needs-you__more">and {items.length - MAX_ROWS} more</p>}
        </div>
      )}
    </div>
  )
}
