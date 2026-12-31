// Shared visual primitives for Board, Explorer, and IssueDetail.
// Uses codicons and simple inline SVGs (never emoji glyphs) and CSS variables
// only so every mark reads clearly across all light and dark themes.

import type { BoardItemKind } from './boardLogic'

const TYPE_CODICON: Record<string, { icon: string; label: string }> = {
  epic: { icon: 'codicon-milestone', label: 'Epic' },
  feature: { icon: 'codicon-sparkle', label: 'Feature' },
  task: { icon: 'codicon-checklist', label: 'Task' },
  bug: { icon: 'codicon-bug', label: 'Bug' },
  chore: { icon: 'codicon-wrench', label: 'Chore' },
}

export function TypeIcon({ issueType }: { issueType: string }) {
  const key = issueType || 'task'
  const entry = TYPE_CODICON[key] ?? { icon: 'codicon-layers', label: key }
  return (
    <span
      className={`bs-type-icon bs-type-icon--${key}`}
      title={entry.label}
      aria-label={`Type: ${entry.label}`}
    >
      <span className={`codicon ${entry.icon}`} aria-hidden="true" />
    </span>
  )
}

/**
 * Priority indicator encoded by both geometric shape and explicit P0..P4 text,
 * never by colour alone.
 */
export function PriorityBadge({ priority, compact = false }: { priority: number; compact?: boolean }) {
  const clamped = Math.max(0, Math.min(4, Number.isFinite(priority) ? priority : 3))
  const label = `P${clamped}`
  const names = ['Critical', 'High', 'Medium', 'Low', 'Backlog']

  return (
    <span
      className={`bs-prio bs-prio--p${clamped}${compact ? ' bs-prio--compact' : ''}`}
      title={`Priority ${label} (${names[clamped]})`}
      aria-label={`Priority ${label} ${names[clamped]}`}
    >
      <PriorityShape level={clamped} />
      <span>{label}</span>
    </span>
  )
}

function PriorityShape({ level }: { level: number }) {
  // Distinct 10x10 SVG silhouette per priority level:
  // P0 diamond, P1 upward triangle, P2 square, P3 circle, P4 hollow bar.
  if (level === 0) {
    return (
      <svg className="bs-prio-shape" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
        <polygon points="5,0.5 9.5,5 5,9.5 0.5,5" fill="currentColor" />
      </svg>
    )
  }
  if (level === 1) {
    return (
      <svg className="bs-prio-shape" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
        <polygon points="5,1 9.5,9 0.5,9" fill="currentColor" />
      </svg>
    )
  }
  if (level === 2) {
    return (
      <svg className="bs-prio-shape" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
        <rect x="1.5" y="1.5" width="7" height="7" rx="1" fill="currentColor" />
      </svg>
    )
  }
  if (level === 3) {
    return (
      <svg className="bs-prio-shape" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
        <circle cx="5" cy="5" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    )
  }
  return (
    <svg className="bs-prio-shape" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
      <line x1="1.5" y1="5" x2="8.5" y2="5" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 1.5" />
    </svg>
  )
}

export function StatusGlyph({
  kind,
  title,
}: {
  kind: BoardItemKind
  title?: string
}) {
  const map: Record<BoardItemKind, { icon: string; label: string }> = {
    ready: { icon: 'codicon-circle-outline', label: 'Ready' },
    in_progress: { icon: 'codicon-play', label: 'In progress' },
    blocked: { icon: 'codicon-circle-slash', label: 'Blocked' },
    not_ready: { icon: 'codicon-record', label: 'Not ready' },
    done: { icon: 'codicon-pass-filled', label: 'Done' },
  }
  const entry = map[kind]
  return (
    <span
      className={`bs-state-glyph bs-state-glyph--${kind}`}
      title={title ?? entry.label}
      aria-label={`Status: ${entry.label}`}
    >
      <span className={`codicon ${entry.icon}`} aria-hidden="true" />
    </span>
  )
}

export function statusLabelText(status: string, kind?: BoardItemKind): string {
  if (kind === 'not_ready') return 'Not ready'
  if (kind === 'ready') return 'Ready'
  if (status === 'in_progress') return 'In progress'
  if (status === 'closed') return 'Done'
  if (status === 'blocked') return 'Blocked'
  return status || 'Open'
}
