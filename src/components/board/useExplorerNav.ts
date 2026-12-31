// Reactive cursor + expansion navigation over a prebuilt Explorer TreeNode[].
// Preserves user collapses across live snapshot refreshes, handles j/k/h/l and
// zR/zM, and emits repo-qualified `issue:open` events.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flattenVisible, type FlatRow, type TreeNode } from '../../state/tree'

export interface ExplorerNav {
  rows: FlatRow[]
  cursorIndex: number
  expanded: Set<string>
  move: (delta: number) => void
  jumpTo: (idx: number) => void
  toggle: (id: string) => void
  expandCurrent: () => void
  collapseCurrent: () => void
  openCurrent: () => void
  expandAll: () => void
  collapseAll: () => void
}

function collectExpandableIds(roots: TreeNode[]): string[] {
  const ids: string[] = []
  function walk(node: TreeNode) {
    if (node.kind !== 'issue' || node.children.length > 0) ids.push(node.id)
    for (const child of node.children) walk(child)
  }
  for (const root of roots) walk(root)
  return ids
}

export function useExplorerNav(roots: TreeNode[], repoPath: string): ExplorerNav {
  const expandableIds = useMemo(() => collectExpandableIds(roots), [roots])

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expandableIds))
  const knownIdsRef = useRef<Set<string>>(new Set(expandableIds))

  // Expand newly discovered groups/parents without undoing user collapses.
  useEffect(() => {
    const known = knownIdsRef.current
    const added = expandableIds.filter(id => !known.has(id))
    if (added.length === 0) return
    for (const id of added) known.add(id)
    setExpanded(prev => {
      const next = new Set(prev)
      for (const id of added) next.add(id)
      return next
    })
  }, [expandableIds])

  const rows = useMemo(() => flattenVisible(roots, expanded), [roots, expanded])
  const [cursorIndex, setCursorIndex] = useState(0)

  useEffect(() => {
    if (rows.length === 0) {
      if (cursorIndex !== 0) setCursorIndex(0)
      return
    }
    if (cursorIndex >= rows.length) setCursorIndex(rows.length - 1)
  }, [rows.length, cursorIndex])

  const move = useCallback(
    (delta: number) => {
      setCursorIndex(cur => {
        if (rows.length === 0) return 0
        return Math.max(0, Math.min(rows.length - 1, cur + delta))
      })
    },
    [rows.length],
  )

  const jumpTo = useCallback(
    (idx: number) => {
      setCursorIndex(() => {
        if (rows.length === 0) return 0
        return Math.max(0, Math.min(rows.length - 1, idx))
      })
    },
    [rows.length],
  )

  const toggle = useCallback((id: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const expandCurrent = useCallback(() => {
    const row = rows[cursorIndex]
    if (!row) return
    if (row.hasChildren && !row.expanded) {
      setExpanded(prev => {
        const next = new Set(prev)
        next.add(row.node.id)
        return next
      })
    } else if (row.hasChildren && row.expanded && cursorIndex + 1 < rows.length) {
      setCursorIndex(cursorIndex + 1)
    }
  }, [rows, cursorIndex])

  const collapseCurrent = useCallback(() => {
    const row = rows[cursorIndex]
    if (!row) return
    if (row.hasChildren && row.expanded) {
      setExpanded(prev => {
        const next = new Set(prev)
        next.delete(row.node.id)
        return next
      })
      return
    }
    // Jump to parent row when already collapsed or on a leaf.
    const parentId = row.ancestorPath.length >= 2 ? row.ancestorPath[row.ancestorPath.length - 2] : null
    if (!parentId) return
    const parentIdx = rows.findIndex(r => r.node.id === parentId)
    if (parentIdx !== -1) setCursorIndex(parentIdx)
  }, [rows, cursorIndex])

  const openCurrent = useCallback(() => {
    const row = rows[cursorIndex]
    if (!row) return
    if (row.node.kind === 'issue' && row.node.issue) {
      window.dispatchEvent(
        new CustomEvent('issue:open', { detail: { id: row.node.issue.id, repoPath } }),
      )
      return
    }
    toggle(row.node.id)
  }, [rows, cursorIndex, repoPath, toggle])

  const expandAll = useCallback(() => {
    setExpanded(new Set(expandableIds))
  }, [expandableIds])

  const collapseAll = useCallback(() => {
    setExpanded(new Set())
  }, [])

  return {
    rows,
    cursorIndex,
    expanded,
    move,
    jumpTo,
    toggle,
    expandCurrent,
    collapseCurrent,
    openCurrent,
    expandAll,
    collapseAll,
  }
}
