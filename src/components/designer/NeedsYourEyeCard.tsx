// Calm "Needs Your Eye" inbox card at the top of the Designer left column.
// Aggregates open human gates, unapproved runs, and waiting terminal panes.
// Read-only: never starts an agent or shell.

import { useMemo } from 'react'
import type { Gate } from '../../lib/gateBridge'
import { showPane, usePaneNotifications } from '../../state/paneNotifications'
import { useAllNativeRuns } from './nativeRuns'
import { buildAttentionItems, type AttentionItem, type AttentionKind } from './needsYourEye'

const KIND_COLOR: Record<AttentionKind, string> = {
  gate: 'var(--bs-orange)',
  review: 'var(--bs-yellow)',
  pane: 'var(--bs-blue)',
}

const MAX_VISIBLE = 5

export function NeedsYourEyeCard({
  gates,
  activeWorkspaceId,
  onOpenGate,
  onOpenTicket,
  style,
  labelStyle,
}: {
  gates: readonly Gate[]
  activeWorkspaceId: string | null
  onOpenGate: () => void
  onOpenTicket: (ticketId: string) => void
  style: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const runs = useAllNativeRuns()
  const paneNotifications = usePaneNotifications()

  const items = useMemo(
    () => buildAttentionItems({ gates, runs: runs.values(), activeWorkspaceId, paneNotifications }),
    [gates, runs, activeWorkspaceId, paneNotifications],
  )

  const handleClick = (item: AttentionItem) => {
    if (item.kind === 'gate') onOpenGate()
    else if (item.kind === 'review') onOpenTicket(item.targetId)
    else showPane(item.targetId)
  }

  const visible = items.slice(0, MAX_VISIBLE)
  const overflow = items.length - visible.length

  return (
    <section style={style} data-testid="designer-needs-eye" aria-label="Needs your eye">
      <div style={cardStyles.head}>
        <p style={labelStyle}>NEEDS YOUR EYE</p>
        <span
          data-testid="designer-needs-eye-count"
          style={{
            ...cardStyles.pill,
            ...(items.length > 0 ? cardStyles.pillActive : cardStyles.pillQuiet),
          }}
        >
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p style={cardStyles.empty}>All clear. Waiting panes, open gates, and finished runs show up here.</p>
      ) : (
        <ul style={cardStyles.list}>
          {visible.map(item => (
            <li key={item.id}>
              <button
                type="button"
                style={cardStyles.item}
                onClick={() => handleClick(item)}
                title={`${item.detail}: ${item.label}`}
              >
                <span style={{ ...cardStyles.dot, background: KIND_COLOR[item.kind] }} aria-hidden />
                <span style={cardStyles.text}>
                  <span style={cardStyles.label}>{item.label}</span>
                  <span style={cardStyles.detail}>{item.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {overflow > 0 && <p style={cardStyles.more}>+{overflow} more</p>}
    </section>
  )
}

const cardStyles: Record<string, React.CSSProperties> = {
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  pill: {
    fontSize: 10,
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    padding: '1px 6px',
    borderRadius: 999,
    lineHeight: 1.4,
  },
  pillActive: { background: 'var(--bs-orange)', color: 'var(--bs-on-orange)' },
  pillQuiet: { background: 'var(--bs-bg-elev)', color: 'var(--bs-fg-faint)' },
  empty: { margin: '2px 0 0', fontSize: 11.5, color: 'var(--bs-fg-muted)', lineHeight: 1.4 },
  list: { listStyle: 'none', margin: '4px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  item: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 7,
    width: '100%',
    padding: '5px 6px',
    border: 'none',
    borderRadius: 6,
    background: 'transparent',
    color: 'var(--bs-fg)',
    textAlign: 'left',
    cursor: 'pointer',
    fontSize: 12,
  },
  dot: { width: 7, height: 7, borderRadius: '50%', marginTop: 4, flexShrink: 0 },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 },
  label: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500, fontSize: 12 },
  detail: { fontSize: 10.5, color: 'var(--bs-fg-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  more: { margin: '2px 0 0 6px', fontSize: 11, color: 'var(--bs-fg-faint)' },
}
