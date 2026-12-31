// Pure tree-shaping helpers for the Explorer sidebar tree.
//
// Grouping: Epics at the top (with progress, never duplicated as child rows),
// then "Without an epic" for standalone tickets. No "(unlabeled)" bucket.
// Keeps `kind: 'status'` on top-level group rows so useTreeNav.ts and existing
// tree-nav contracts continue working unchanged.

import type { Issue } from '../types/issue'
import type { ExplorerFilter, ExplorerSort } from './boardPreferences'
import {
  buildBoardGraph,
  filterIssues,
  matchesExplorerFilter,
  sortIssues,
  type BoardGraph,
} from '../components/board/boardLogic'

export type TreeNodeKind = 'project' | 'status' | 'issue' | 'dir' | 'file'

export interface TreeNode {
  kind: TreeNodeKind
  /**
   * Stable identifier used as React key and expansion-state key.
   * Epic groups use `epic:<epicId>`, standalone uses `group:standalone`,
   * and issue rows use the bd issue id.
   */
  id: string
  label: string
  depth: number
  children: TreeNode[]
  /** Present only on `kind === 'issue'`. */
  issue?: Issue
  /** Present on epic group rows (never duplicated as a child issue row). */
  epic?: Issue
  doneCount?: number
  totalCount?: number
  /** True on the "Without an epic" group row. */
  isStandalone?: boolean
}

export interface FlatRow {
  node: TreeNode
  depth: number
  hasChildren: boolean
  expanded: boolean
  /** Node id chain root..this (inclusive), computed inline during flattenVisible. */
  ancestorPath: string[]
}

export interface BuildTreeOptions {
  ready?: Issue[]
  graph?: BoardGraph
  filter?: ExplorerFilter
  query?: string
  sort?: ExplorerSort
  mineAssignee?: string | null
}

/** Build a parent->child issue forest inside one group (cycle-safe). */
function buildIssueForest(
  issues: Issue[],
  graph: BoardGraph,
  sort: ExplorerSort,
  parentDepth: number,
  excludedParentId?: string,
): TreeNode[] {
  const inGroup = new Set(issues.map(i => i.id))
  const childrenByParent = new Map<string, Issue[]>()
  const rootIssues: Issue[] = []

  for (const issue of issues) {
    const parentId = graph.relations.get(issue.id)?.parent ?? issue.parent ?? null
    if (parentId && parentId !== excludedParentId && parentId !== issue.id && inGroup.has(parentId)) {
      const list = childrenByParent.get(parentId)
      if (list) list.push(issue)
      else childrenByParent.set(parentId, [issue])
    } else {
      rootIssues.push(issue)
    }
  }

  const sortedRoots = sortIssues(rootIssues, sort, graph)

  function toNode(issue: Issue, depth: number, visited: Set<string>): TreeNode {
    const rawChildren = (childrenByParent.get(issue.id) ?? []).filter(c => !visited.has(c.id))
    const sortedChildren = sortIssues(rawChildren, sort, graph)
    const nextVisited = new Set(visited)
    nextVisited.add(issue.id)
    return {
      kind: 'issue',
      id: issue.id,
      label: issue.title,
      depth,
      issue,
      children: sortedChildren.map(child => toNode(child, depth + 1, nextVisited)),
    }
  }

  return sortedRoots.map(root => toNode(root, parentDepth, new Set()))
}

/**
 * Group issues into top-level Epic groups (with progress, never duplicated as
 * rows) followed by a "Without an epic" group for standalone issues.
 */
export function buildTree(issues: Issue[], options?: BuildTreeOptions): TreeNode[] {
  if (!issues || issues.length === 0) return []

  const graph = options?.graph ?? buildBoardGraph(issues, options?.ready ?? [])
  const filter = options?.filter ?? 'all'
  const query = options?.query ?? ''
  const sort = options?.sort ?? 'priority'
  const mineAssignee = options?.mineAssignee ?? null
  const isFiltered = filter !== 'all' || query.trim().length > 0

  // Apply text filter and chip filter.
  const queryMatched = new Set(filterIssues(issues, query, graph).map(i => i.id))
  const matches = (issue: Issue): boolean =>
    queryMatched.has(issue.id) && matchesExplorerFilter(issue, filter, graph, mineAssignee)

  // Bucket non-epic issues by their top-level epic (or standalone).
  const epicChildren = new Map<string, Issue[]>()
  const standaloneIssues: Issue[] = []

  for (const issue of issues) {
    const epicId = graph.epicOfId.get(issue.id)
    if (epicId && epicId === issue.id) {
      // Epics themselves are rendered as group headers, never duplicated as rows.
      continue
    }
    if (isFiltered && !matches(issue)) continue

    if (epicId) {
      const list = epicChildren.get(epicId)
      if (list) list.push(issue)
      else epicChildren.set(epicId, [issue])
    } else {
      standaloneIssues.push(issue)
    }
  }

  const roots: TreeNode[] = []

  for (const epic of graph.epics) {
    const members = epicChildren.get(epic.id) ?? []
    if (isFiltered && members.length === 0 && !matches(epic)) continue
    const progress = graph.epicProgressById.get(epic.id) ?? { done: 0, total: 0, percent: 0 }
    const children = buildIssueForest(members, graph, sort, 1, epic.id)
    roots.push({
      kind: 'status',
      id: `epic:${epic.id}`,
      label: epic.title,
      depth: 0,
      epic,
      doneCount: progress.done,
      totalCount: progress.total,
      children,
    })
  }

  if (standaloneIssues.length > 0) {
    const doneCount = standaloneIssues.filter(i => i.status === 'closed').length
    roots.push({
      kind: 'status',
      id: 'group:standalone',
      label: 'Without an epic',
      depth: 0,
      isStandalone: true,
      doneCount,
      totalCount: standaloneIssues.length,
      children: buildIssueForest(standaloneIssues, graph, sort, 1),
    })
  }

  return roots
}

/** DFS walk producing the visible flat-row list. Skips subtrees whose
 *  parent id is collapsed (not present in `expanded`). */
export function flattenVisible(
  roots: TreeNode[],
  expanded: Set<string>,
): FlatRow[] {
  const out: FlatRow[] = []

  function walk(node: TreeNode, depth: number, parentPath: string[]) {
    const path = [...parentPath, node.id]
    const hasChildren = node.children.length > 0
    const isExpanded = expanded.has(node.id)
    out.push({ node, depth, hasChildren, expanded: isExpanded, ancestorPath: path })
    if (hasChildren && isExpanded) {
      for (const child of node.children) {
        walk(child, depth + 1, path)
      }
    }
  }

  for (const root of roots) {
    walk(root, root.depth, [])
  }
  return out
}

/** First issue (leaf) id in the tree, in DFS order. */
export function firstIssueId(roots: TreeNode[]): string | null {
  for (const root of roots) {
    const found = firstIssueIn(root)
    if (found) return found
  }
  return null
}

function firstIssueIn(node: TreeNode): string | null {
  if (node.kind === 'issue') return node.id
  for (const child of node.children) {
    const found = firstIssueIn(child)
    if (found) return found
  }
  return null
}

/** Path of node ids from root -> target (inclusive). Returns [] if not found. */
export function idToPath(roots: TreeNode[], id: string): string[] {
  for (const root of roots) {
    const path = pathFrom(root, id, [])
    if (path) return path
  }
  return []
}

function pathFrom(node: TreeNode, target: string, acc: string[]): string[] | null {
  const next = [...acc, node.id]
  if (node.id === target) return next
  for (const child of node.children) {
    const found = pathFrom(child, target, next)
    if (found) return found
  }
  return null
}
