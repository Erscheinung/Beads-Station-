import { useRef, type ReactNode } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { useVirtualizer } from '@tanstack/react-virtual'

export const VIRTUALIZE_THRESHOLD = 60

interface ColumnProps<T = unknown> {
  id: string
  title: string
  count: number
  children?: ReactNode
  /** Optional virtualized mode: when items.length > 60, renders via @tanstack/react-virtual. */
  items?: readonly T[]
  renderItem?: (item: T, index: number) => ReactNode
  estimatedItemHeight?: number
  headerAction?: ReactNode
  topSlot?: ReactNode
  footerSlot?: ReactNode
  emptyText?: string
  droppableDisabled?: boolean
}

/**
 * Droppable board column. Virtualizes its list with @tanstack/react-virtual
 * when holding more than 60 cards; renders directly below that threshold.
 */
export function Column<T = unknown>({
  id,
  title,
  count,
  children,
  items,
  renderItem,
  estimatedItemHeight = 96,
  headerAction,
  topSlot,
  footerSlot,
  emptyText,
  droppableDisabled = false,
}: ColumnProps<T>) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: droppableDisabled })
  const scrollRef = useRef<HTMLDivElement>(null)
  const shouldVirtualize = Boolean(items && renderItem && items.length > VIRTUALIZE_THRESHOLD)

  const virtualizer = useVirtualizer({
    count: shouldVirtualize && items ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimatedItemHeight,
    overscan: 6,
    enabled: shouldVirtualize,
  })

  return (
    <div
      ref={setNodeRef}
      className={`bs-column${isOver ? ' bs-column--over' : ''}`}
      data-column-id={id}
      aria-label={`${title} column, ${count} ${count === 1 ? 'ticket' : 'tickets'}`}
    >
      <div className="bs-column-header">
        <span className="bs-column-title">{title}</span>
        <span className="bs-column-count">{count}</span>
        {headerAction && <span className="bs-column-header-right">{headerAction}</span>}
      </div>
      {topSlot}
      <div ref={scrollRef} className="bs-column-body">
        {shouldVirtualize && items && renderItem ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map(vi => (
              <div
                key={vi.key}
                data-index={vi.index}
                ref={virtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${vi.start}px)`,
                }}
              >
                {renderItem(items[vi.index], vi.index)}
              </div>
            ))}
          </div>
        ) : items && renderItem ? (
          items.length === 0 && emptyText ? (
            <div className="bs-column-empty">{emptyText}</div>
          ) : (
            items.map((item, idx) => renderItem(item, idx))
          )
        ) : (
          children
        )}
        {footerSlot}
      </div>
    </div>
  )
}
