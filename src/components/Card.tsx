import { useCallback, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEventHandler, MouseEventHandler, PointerEventHandler } from 'react'
import { useDraggable } from '@dnd-kit/core'
import type { Issue } from '../types/issue'
import type { BoardItemKind } from './board/boardLogic'
import { PriorityBadge, TypeIcon } from './board/IssueBadges'

export interface CardProps {
  issue: Issue
  onOpen: (issue: Issue) => void
  compact?: boolean
  itemKind?: BoardItemKind
  waitingFor?: Issue[]
  unblocksList?: Issue[]
  epicTitle?: string | null
  staleLabel?: string | null
  isFocused?: boolean
  isHighlighted?: boolean
  isMoved?: boolean
  confirmingClose?: boolean
  tabIndex?: number
  onFocusCard?: (id: string) => void
  /** One click: show the ticket beside the board. */
  onRead?: (issue: Issue) => void
  /** Hand the ticket to an agent. Absent when it is blocked or already has a pane. */
  onGive?: (issue: Issue) => void
  agentName?: string
  paneState?: string | null
  paneLabel?: string
  onGoToPane?: () => void
  onRequestClose?: (issue: Issue) => void
  onConfirmClose?: (issue: Issue) => void
  onCancelClose?: () => void
  onJumpToIssue?: (id: string) => void
  onCopyId?: (id: string) => void
  cardRef?: (el: HTMLDivElement | null) => void
}

const PRIORITY_BARS: Record<number, string> = {
  0: 'var(--bs-red)',
  1: 'var(--bs-orange)',
  2: 'var(--bs-yellow)',
  3: 'var(--bs-info)',
  4: 'var(--bs-fg-faint)',
}

/**
 * Draggable issue card with roving keyboard focus, priority shape + text,
 * transitive unblock hover/focus list, blocker links, staleness, and quick actions.
 */
export function Card({
  issue,
  onOpen,
  compact = false,
  itemKind,
  waitingFor = [],
  unblocksList = [],
  epicTitle = null,
  staleLabel = null,
  isFocused = false,
  isHighlighted = false,
  isMoved = false,
  confirmingClose = false,
  tabIndex = 0,
  onFocusCard,
  onRead,
  onGive,
  agentName = 'an agent',
  paneState = null,
  paneLabel,
  onGoToPane,
  onRequestClose,
  onConfirmClose,
  onCancelClose,
  onJumpToIssue,
  onCopyId,
  cardRef,
}: CardProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: issue.id,
    data: { issue },
  })
  const pointerStart = useRef<{ x: number; y: number } | null>(null)
  const pointerDragged = useRef(false)
  const [copied, setCopied] = useState(false)

  // The board passes a new cardRef on every render; following it would register
  // every card again at each key press.
  const latestCardRef = useRef(cardRef)
  latestCardRef.current = cardRef
  const combinedRef = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node)
      latestCardRef.current?.(node)
    },
    [setNodeRef],
  )

  const handlePointerDown: PointerEventHandler<HTMLDivElement> = event => {
    pointerStart.current = { x: event.clientX, y: event.clientY }
    pointerDragged.current = false
    listeners?.onPointerDown?.(event)
  }

  const handlePointerMove: PointerEventHandler<HTMLDivElement> = event => {
    const start = pointerStart.current
    if (start && (event.buttons !== 0 || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4)) {
      pointerDragged.current = true
    }
    listeners?.onPointerMove?.(event)
  }

  const handlePointerUp: PointerEventHandler<HTMLDivElement> = event => {
    listeners?.onPointerUp?.(event)
    pointerStart.current = null
  }

  const activate = () => {
    if (!isDragging) onOpen(issue)
  }

  const handleKeyDown: KeyboardEventHandler<HTMLDivElement> = event => {
    // Ignore keys coming from inner interactive controls (buttons/inputs).
    if (event.target !== event.currentTarget) return
    if (confirmingClose) {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        onConfirmClose?.(issue)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCancelClose?.()
        return
      }
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    activate()
  }

  const stopInteractive: PointerEventHandler<HTMLElement> = event => {
    event.stopPropagation()
  }

  const stopClick: MouseEventHandler<HTMLElement> = event => {
    event.stopPropagation()
  }

  const handleCopy = () => {
    if (onCopyId) {
      onCopyId(issue.id)
    } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(issue.id).catch(() => {})
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const labels = issue.labels ?? []
  const visibleLabels = labels.slice(0, 2)
  const overflow = labels.length - visibleLabels.length
  const priorityColor = PRIORITY_BARS[issue.priority] ?? PRIORITY_BARS[3]

  const classes = [
    'bs-card',
    compact ? 'bs-card--compact' : '',
    isFocused ? 'bs-card--focused' : '',
    isHighlighted ? 'bs-card--highlighted' : '',
    isMoved ? 'bs-card--moved' : '',
    isDragging ? 'bs-card--dragging' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const style: CSSProperties = {
    ['--bs-card-bar' as string]: priorityColor,
  }

  const canDone = issue.status !== 'closed'
  const showBlockedReason = waitingFor.length > 0
  const showNotReady = !showBlockedReason && itemKind === 'not_ready'
  const showMarkedBlocked = !showBlockedReason && itemKind === 'blocked'

  return (
    <div
      ref={combinedRef}
      style={style}
      className={classes}
      data-card-id={issue.id}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={tabIndex}
      aria-label={`${issue.id}: ${issue.title}`}
      onFocus={() => onFocusCard?.(issue.id)}
      onClick={() => { onFocusCard?.(issue.id); if (!pointerDragged.current) onRead?.(issue) }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={event => {
        event.preventDefault()
        if (!pointerDragged.current) activate()
      }}
      onKeyDown={handleKeyDown}
    >
      {/* Title first (clamped to 2 lines) */}
      <div className="bs-card-title">{issue.title}</div>

      {/* Metadata: type icon, small mono id, priority (shape + text), epic chip */}
      <div className="bs-card-meta">
        <TypeIcon issueType={issue.issue_type} />
        <span className="bs-card-id">{issue.id}</span>
        <PriorityBadge priority={issue.priority} compact={compact} />
        {epicTitle && (
          <span className="bs-card-epic" title={`Epic: ${epicTitle}`}>
            {epicTitle}
          </span>
        )}
      </div>

      {/* An agent has a pane for this ticket. */}
      {paneState && onGoToPane && (
        <button type="button" className="bs-card-pane" data-work-state={paneState} aria-label={`${paneLabel}: go to the pane for ${issue.id}`}
          onPointerDown={stopInteractive} onDoubleClick={stopClick} onClick={event => { event.stopPropagation(); onGoToPane() }}>
          {paneLabel} · Go to pane
        </button>
      )}

      {/* Blocked reason: "Waiting for <ticket title>" clickable to jump */}
      {showBlockedReason && (
        <div className="bs-blocked-reason" onPointerDown={stopInteractive} onClick={stopClick}>
          <span>Waiting for</span>
          {waitingFor.slice(0, 2).map(blocker => (
            <button
              key={blocker.id}
              type="button"
              className="bs-blocker-link"
              aria-label={`Jump to blocker ${blocker.title}`}
              title={`Jump to ${blocker.id}: ${blocker.title}`}
              onClick={event => {
                event.stopPropagation()
                onJumpToIssue?.(blocker.id)
              }}
              onDoubleClick={stopClick}
            >
              {blocker.title}
            </button>
          ))}
          {waitingFor.length > 2 && (
            <span className="bs-card-id">+{waitingFor.length - 2}</span>
          )}
        </div>
      )}

      {/* Signals: Not ready, Marked blocked, Unblocks N popover, Stale indicator */}
      {(showNotReady || showMarkedBlocked || unblocksList.length > 0 || staleLabel) && (
        <div className="bs-card-signals">
          {showNotReady && (
            <span className="bs-not-ready-badge">Not ready</span>
          )}
          {showMarkedBlocked && (
            <span className="bs-not-ready-badge">Marked blocked</span>
          )}
          {unblocksList.length > 0 && (
            <span className="bs-unblocks-wrap" onPointerDown={stopInteractive}>
              <span
                className="bs-unblocks-badge"
                tabIndex={0}
                aria-label={`Unblocks ${unblocksList.length} ${unblocksList.length === 1 ? 'ticket' : 'tickets'}: ${unblocksList.map(i => i.title).join(', ')}`}
              >
                <span className="codicon codicon-arrow-right" aria-hidden="true" />
                Unblocks {unblocksList.length}
              </span>
              <span className="bs-unblocks-popover" role="tooltip">
                <div className="bs-unblocks-popover-title">Unblocks</div>
                <ul className="bs-unblocks-popover-list">
                  {unblocksList.slice(0, 8).map(dep => (
                    <li key={dep.id}>{dep.title}</li>
                  ))}
                  {unblocksList.length > 8 && <li>+{unblocksList.length - 8} more</li>}
                </ul>
              </span>
            </span>
          )}
          {staleLabel && (
            <span className="bs-stale-badge">
              <span className="codicon codicon-history" aria-hidden="true" />
              {staleLabel}
            </span>
          )}
        </div>
      )}

      {/* Labels (comfortable mode only) */}
      {!compact && labels.length > 0 && (
        <div className="bs-card-labels">
          {visibleLabels.map(label => (
            <span key={label} className="bs-card-label">
              {label}
            </span>
          ))}
          {overflow > 0 && (
            <span className="bs-card-id">+{overflow}</span>
          )}
        </div>
      )}

      {/* Inline close confirmation */}
      {confirmingClose && (
        <div
          className="bs-card-confirm"
          role="alert"
          onPointerDown={stopInteractive}
          onClick={stopClick}
          onDoubleClick={stopClick}
        >
          <span>Close {issue.id}? Enter / Esc</span>
          <button
            type="button"
            className="bs-card-confirm-btn"
            aria-label={`Confirm close ${issue.id}`}
            onClick={() => onConfirmClose?.(issue)}
          >
            Close
          </button>
          <button
            type="button"
            className="bs-card-confirm-cancel"
            aria-label={`Cancel close ${issue.id}`}
            onClick={() => onCancelClose?.()}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Quick actions float over the corner: showing them must not move the card, or a double-click would press one. */}
      {!confirmingClose && (
        <div
          className="bs-card-actions"
          onPointerDown={stopInteractive}
          onClick={stopClick}
          onDoubleClick={stopClick}
        >
          {onGive && (
            <button
              type="button"
              className="bs-card-action-btn bs-card-action-btn--primary"
              aria-label={`Give ${issue.id} to ${agentName}`}
              title={`Give to ${agentName}`}
              onClick={() => onGive(issue)}
            >
              <span className="codicon codicon-play" aria-hidden="true" />
            </button>
          )}
          {canDone && onRequestClose && (
            <button
              type="button"
              className="bs-card-action-btn bs-card-action-btn--done"
              aria-label={`Mark ${issue.id} done`}
              title="Done (x)"
              onClick={() => onRequestClose(issue)}
            >
              <span className="codicon codicon-check" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="bs-card-action-btn"
            aria-label={`Open ${issue.id}`}
              title="Open (Enter)"
            onClick={() => onOpen(issue)}
          >
            <span className="codicon codicon-link-external" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="bs-card-action-btn"
            aria-label={`Copy ID ${issue.id}`}
              title="Copy ID"
            onClick={handleCopy}
          >
            <span className="codicon codicon-copy" aria-hidden="true" hidden={copied} />
            {copied && 'Copied'}
          </button>
        </div>
      )}
    </div>
  )
}
