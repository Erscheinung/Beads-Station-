// Pure graph, grouping, filtering, sorting, and metrics logic for Board & Explorer.
//
// Dependency semantics follow src/components/designer/beadMap.ts:
//   - parent-child: grouping (epic containment / subtasks), never a blocker.
//   - blocks: ordering / blocking edge.
//   - anything else (relates-to, discovered-from, ...): informational only.
//
// Every graph pass is O(n + e) and memoized per (all, ready) snapshot pair so
// re-renders do not recompute dependency graphs.

import type { Issue } from '../../types/issue'
import { beadRelations, type BeadRelations } from '../designer/beadMap'
import type { BoardGroupBy, ExplorerFilter, ExplorerSort } from '../../state/boardPreferences'

export type BoardColumnId = 'ready' | 'in_progress' | 'blocked' | 'done'

/** Fine-grained status that separates true blockers from "Not ready". */
export type BoardItemKind =
  | 'ready'
  | 'in_progress'
  | 'blocked'
  | 'not_ready'
  | 'done'

export interface EpicProgress {
  epic: Issue
  done: number
  total: number
  percent: number
}

export interface NextUpItem {
  issue: Issue
  unblocksCount: number
  reason: string
}

export interface BoardGroupColumn {
  id: string
  title: string
  items: Issue[]
  columnId?: BoardColumnId
}

export interface EpicSwimlane {
  id: string
  epic: Issue | null
  title: string
  done: number
  total: number
  percent: number
  columns: Record<BoardColumnId, Issue[]>
}

export interface BoardGraph {
  all: Issue[]
  byId: Map<string, Issue>
  readyIds: Set<string>
  relations: Map<string, BeadRelations>
  /** Open issues (status !== 'closed') that directly block each issue. */
  openBlockersById: Map<string, Issue[]>
  /** Root epic issue id for a ticket, or null if standalone. */
  epicOfId: Map<string, string | null>
  /** Direct + nested non-epic descendants per epic id. */
  epicProgressById: Map<string, EpicProgress>
  /** Ordered list of top-level epics. */
  epics: Issue[]
  /** Cached transitive open unblocks lists (computed lazily, O(n+e) each). */
  unblocksCache: Map<string, Issue[]>
  /** Cached longest open blocker chain. */
  criticalPathCache: Issue[] | null
}

export const BOARD_COLUMNS: ReadonlyArray<{ id: BoardColumnId; title: string }> = [
  { id: 'ready', title: 'Ready' },
  { id: 'in_progress', title: 'In Progress' },
  { id: 'blocked', title: 'Blocked' },
  { id: 'done', title: 'Done' },
]

export const DONE_DEFAULT_LIMIT = 20
export const STALE_THRESHOLD_DAYS = 2
const MS_PER_DAY = 86_400_000

const PRIORITY_TITLES: Record<number, string> = {
  0: 'P0 · Critical',
  1: 'P1 · High',
  2: 'P2 · Medium',
  3: 'P3 · Low',
  4: 'P4 · Backlog',
}

// Two-level WeakMap memoization keyed by the snapshot's `all` and `ready` arrays.
const graphMemo = new WeakMap<Issue[], WeakMap<Issue[], BoardGraph>>()

/**
 * Filter issues to the active project if any issue carries a `project=<id|name>`
 * label; otherwise keep all issues in the repo (matches existing Board semantics).
 */
export function filterByProject(
  all: Issue[],
  ready: Issue[],
  projectId: string,
  projectName?: string,
): { all: Issue[]; ready: Issue[] } {
  const projectLabels = [`project=${projectId}`, ...(projectName ? [`project=${projectName}`] : [])]
  const matchesProject = (issue: Issue) =>
    projectLabels.some(label => (issue.labels ?? []).includes(label))
  const anyLabeled = all.some(matchesProject)
  if (!anyLabeled) return { all, ready }
  return {
    all: all.filter(matchesProject),
    ready: ready.filter(matchesProject),
  }
}

/**
 * Build the memoized O(n + e) board graph for a snapshot.
 */
export function buildBoardGraph(all: Issue[], ready: Issue[] = []): BoardGraph {
  let byReady = graphMemo.get(all)
  if (byReady) {
    const cached = byReady.get(ready)
    if (cached) return cached
  }

  const byId = new Map<string, Issue>()
  for (const issue of all) byId.set(issue.id, issue)

  const readyIds = new Set<string>()
  for (const issue of ready) {
    if (byId.has(issue.id)) readyIds.add(issue.id)
  }

  const relations = beadRelations(all)

  // Open direct blockers per issue (only `blocks` edges to open/in_progress/blocked issues).
  const openBlockersById = new Map<string, Issue[]>()
  for (const issue of all) {
    const rel = relations.get(issue.id)
    if (!rel || rel.blockedBy.length === 0) {
      openBlockersById.set(issue.id, [])
      continue
    }
    const blockers: Issue[] = []
    const seen = new Set<string>()
    for (const blockerId of rel.blockedBy) {
      if (seen.has(blockerId)) continue
      seen.add(blockerId)
      const blocker = byId.get(blockerId)
      if (blocker && blocker.status !== 'closed') blockers.push(blocker)
    }
    openBlockersById.set(issue.id, blockers)
  }

  // Resolve top-level epics: an issue with issue_type === 'epic' whose
  // ancestor chain contains no other epic.
  const epicOfId = new Map<string, string | null>()
  const resolveEpic = (id: string): string | null => {
    if (epicOfId.has(id)) return epicOfId.get(id)!
    const seen = new Set<string>([id])
    let cur = id
    let foundEpic: string | null = null
    // Walk up parent chain; the outermost epic ancestor owns the ticket.
    for (;;) {
      const issue = byId.get(cur)
      if (issue?.issue_type === 'epic') foundEpic = cur
      const parentId = relations.get(cur)?.parent
      if (!parentId || seen.has(parentId) || !byId.has(parentId)) break
      seen.add(parentId)
      cur = parentId
    }
    epicOfId.set(id, foundEpic)
    return foundEpic
  }

  const epicSet = new Set<string>()
  for (const issue of all) {
    const epicId = resolveEpic(issue.id)
    if (epicId) epicSet.add(epicId)
  }

  const epicCounts = new Map<string, { done: number; total: number }>()
  for (const epicId of epicSet) epicCounts.set(epicId, { done: 0, total: 0 })

  for (const issue of all) {
    const epicId = epicOfId.get(issue.id)
    if (!epicId || epicId === issue.id) continue
    const bucket = epicCounts.get(epicId)
    if (!bucket) continue
    bucket.total += 1
    if (issue.status === 'closed') bucket.done += 1
  }

  const epicProgressById = new Map<string, EpicProgress>()
  const epics: Issue[] = []
  for (const epicId of epicSet) {
    const epic = byId.get(epicId)
    if (!epic) continue
    epics.push(epic)
    const { done, total } = epicCounts.get(epicId) ?? { done: 0, total: 0 }
    epicProgressById.set(epicId, {
      epic,
      done,
      total,
      percent: total === 0 ? 0 : Math.round((done / total) * 100),
    })
  }

  epics.sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99) || a.id.localeCompare(b.id))

  const graph: BoardGraph = {
    all,
    byId,
    readyIds,
    relations,
    openBlockersById,
    epicOfId,
    epicProgressById,
    epics,
    unblocksCache: new Map(),
    criticalPathCache: null,
  }

  if (!byReady) {
    byReady = new WeakMap()
    graphMemo.set(all, byReady)
  }
  byReady.set(ready, graph)
  return graph
}

/**
 * Open issues transitively unblocked by `issue` along `blocks` edges,
 * with cycle safety. Excludes `issue` itself and closed issues.
 */
export function unblockedIssues(issue: Issue, graph: BoardGraph): Issue[] {
  const cached = graph.unblocksCache.get(issue.id)
  if (cached) return cached

  const direct = graph.relations.get(issue.id)?.blocks
  if (!direct || direct.length === 0) {
    graph.unblocksCache.set(issue.id, [])
    return []
  }

  const visited = new Set<string>([issue.id])
  const stack: string[] = [...direct]
  const result: Issue[] = []

  while (stack.length > 0) {
    const id = stack.pop()!
    if (visited.has(id)) continue
    visited.add(id)
    const target = graph.byId.get(id)
    if (!target || target.status === 'closed') continue
    result.push(target)
    const next = graph.relations.get(id)?.blocks
    if (next) {
      for (const child of next) {
        if (!visited.has(child)) stack.push(child)
      }
    }
  }

  result.sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99) || a.id.localeCompare(b.id))
  graph.unblocksCache.set(issue.id, result)
  return result
}

/**
 * Count of open issues transitively unblocked by `issue` (cycle-safe).
 * Accepts either a prebuilt BoardGraph or the full issue list.
 */
export function unblocks(issue: Issue, allOrGraph: Issue[] | BoardGraph): number {
  const graph = Array.isArray(allOrGraph) ? buildBoardGraph(allOrGraph) : allOrGraph
  return unblockedIssues(issue, graph).length
}

/**
 * Longest chain of open blockers (`blocks` edges between non-closed issues).
 * Uses Tarjan SCC condensation + topological DP so it runs in O(n + e) even
 * when dirty data contains dependency cycles. Returns [] when no open ticket
 * blocks another open ticket.
 */
export function criticalPath(allOrGraph: Issue[] | BoardGraph): Issue[] {
  const graph = Array.isArray(allOrGraph) ? buildBoardGraph(allOrGraph) : allOrGraph
  if (graph.criticalPathCache) return graph.criticalPathCache

  const openIds: string[] = []
  const openSet = new Set<string>()
  for (const issue of graph.all) {
    if (issue.status !== 'closed') {
      openIds.push(issue.id)
      openSet.add(issue.id)
    }
  }

  // Build deduplicated open-to-open adjacency list.
  const adj = new Map<string, string[]>()
  let edgeCount = 0
  for (const id of openIds) {
    const raw = graph.relations.get(id)?.blocks ?? []
    const next: string[] = []
    const seen = new Set<string>()
    for (const target of raw) {
      if (target === id || !openSet.has(target) || seen.has(target)) continue
      seen.add(target)
      next.push(target)
      edgeCount += 1
    }
    adj.set(id, next)
  }

  if (edgeCount === 0) {
    graph.criticalPathCache = []
    return []
  }

  // Tarjan's strongly connected components (iterative-safe recursion depth is
  // small for issue graphs, but written iteratively to avoid stack overflow on
  // pathological chains).
  let indexCounter = 0
  const indexMap = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const tarjanStack: string[] = []
  const compOf = new Map<string, number>()
  const components: string[][] = []

  for (const startId of openIds) {
    if (indexMap.has(startId)) continue
    const callStack: Array<{ id: string; edgeIdx: number }> = [{ id: startId, edgeIdx: 0 }]
    indexMap.set(startId, indexCounter)
    lowlink.set(startId, indexCounter)
    indexCounter += 1
    tarjanStack.push(startId)
    onStack.add(startId)

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1]
      const neighbors = adj.get(frame.id) ?? []
      if (frame.edgeIdx < neighbors.length) {
        const w = neighbors[frame.edgeIdx]
        frame.edgeIdx += 1
        if (!indexMap.has(w)) {
          indexMap.set(w, indexCounter)
          lowlink.set(w, indexCounter)
          indexCounter += 1
          tarjanStack.push(w)
          onStack.add(w)
          callStack.push({ id: w, edgeIdx: 0 })
        } else if (onStack.has(w)) {
          lowlink.set(frame.id, Math.min(lowlink.get(frame.id)!, indexMap.get(w)!))
        }
      } else {
        callStack.pop()
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1]
          lowlink.set(parent.id, Math.min(lowlink.get(parent.id)!, lowlink.get(frame.id)!))
        }
        if (lowlink.get(frame.id) === indexMap.get(frame.id)) {
          const compId = components.length
          const members: string[] = []
          for (;;) {
            const w = tarjanStack.pop()!
            onStack.delete(w)
            compOf.set(w, compId)
            members.push(w)
            if (w === frame.id) break
          }
          // Deterministic representative for any cyclic component.
          members.sort((a, b) => {
            const ia = graph.byId.get(a)!
            const ib = graph.byId.get(b)!
            return (ia.priority ?? 99) - (ib.priority ?? 99) || a.localeCompare(b)
          })
          components.push(members)
        }
      }
    }
  }

  // Condensation DAG edges. Note Tarjan outputs components in reverse
  // topological order (sinks first), so iterating comp = 0..components.length-1
  // visits every outgoing target before its source!
  const compCount = components.length
  const compAdj: number[][] = Array.from({ length: compCount }, () => [])
  for (let c = 0; c < compCount; c++) {
    const seen = new Set<number>()
    for (const member of components[c]) {
      for (const target of adj.get(member) ?? []) {
        const tc = compOf.get(target)!
        if (tc !== c && !seen.has(tc)) {
          seen.add(tc)
          compAdj[c].push(tc)
        }
      }
    }
  }

  const dp = new Array<number>(compCount).fill(1)
  const nextComp = new Array<number>(compCount).fill(-1)

  for (let c = 0; c < compCount; c++) {
    let bestLen = 1
    let bestNext = -1
    for (const tc of compAdj[c]) {
      const candidate = 1 + dp[tc]
      if (candidate > bestLen) {
        bestLen = candidate
        bestNext = tc
      } else if (candidate === bestLen && bestNext !== -1) {
        const curRep = graph.byId.get(components[bestNext][0])!
        const newRep = graph.byId.get(components[tc][0])!
        if (
          (newRep.priority ?? 99) < (curRep.priority ?? 99) ||
          ((newRep.priority ?? 99) === (curRep.priority ?? 99) && newRep.id < curRep.id)
        ) {
          bestNext = tc
        }
      }
    }
    dp[c] = bestLen
    nextComp[c] = bestNext
  }

  // Pick the best start component (longest chain; tie-break by priority then id).
  let bestStart = -1
  let bestTotal = 0
  for (let c = 0; c < compCount; c++) {
    // Only consider chains that contain at least one blocker edge (length >= 2,
    // or a multi-node cycle).
    const chainWeight = dp[c] > 1 ? dp[c] : components[c].length > 1 ? components[c].length : 0
    if (chainWeight === 0) continue
    if (chainWeight > bestTotal) {
      bestTotal = chainWeight
      bestStart = c
    } else if (chainWeight === bestTotal && bestStart !== -1) {
      const curRep = graph.byId.get(components[bestStart][0])!
      const newRep = graph.byId.get(components[c][0])!
      if (
        (newRep.priority ?? 99) < (curRep.priority ?? 99) ||
        ((newRep.priority ?? 99) === (curRep.priority ?? 99) && newRep.id < curRep.id)
      ) {
        bestStart = c
      }
    }
  }

  if (bestStart === -1) {
    graph.criticalPathCache = []
    return []
  }

  const path: Issue[] = []
  if (dp[bestStart] === 1 && components[bestStart].length > 1) {
    // Pure cycle with no external chain: return its non-repeating members.
    for (const id of components[bestStart]) path.push(graph.byId.get(id)!)
  } else {
    let cur = bestStart
    while (cur !== -1) {
      path.push(graph.byId.get(components[cur][0])!)
      cur = nextComp[cur]
    }
  }

  graph.criticalPathCache = path
  return path
}

/**
 * Epic progress (closed descendants / all descendants) for a given epic id.
 */
export function epicProgress(
  epicId: string,
  allOrGraph: Issue[] | BoardGraph,
): { done: number; total: number; percent: number } {
  const graph = Array.isArray(allOrGraph) ? buildBoardGraph(allOrGraph) : allOrGraph
  const entry = graph.epicProgressById.get(epicId)
  if (entry) return { done: entry.done, total: entry.total, percent: entry.percent }
  return { done: 0, total: 0, percent: 0 }
}

/**
 * Whole days since `updated_at` while an issue is `in_progress`.
 * Returns null if the issue is not in progress or `updated_at` is invalid.
 */
export function stalenessDays(issue: Issue, nowMs: number = Date.now()): number | null {
  if (issue.status !== 'in_progress') return null
  if (!issue.updated_at) return null
  const updated = Date.parse(issue.updated_at)
  if (Number.isNaN(updated)) return null
  const diff = nowMs - updated
  if (diff <= 0) return 0
  return Math.floor(diff / MS_PER_DAY)
}

export function formatStaleness(days: number | null): string | null {
  if (days === null || days < STALE_THRESHOLD_DAYS) return null
  return days === 1 ? '1 day without an update' : `${days} days without an update`
}

/**
 * Classify an issue into its fine-grained board state, separating tickets
 * truly blocked by an open blocker from open tickets that are simply "Not ready".
 */
export function classifyBoardItem(issue: Issue, graph: BoardGraph): BoardItemKind {
  if (issue.status === 'closed') return 'done'
  if (issue.status === 'in_progress') return 'in_progress'
  if (issue.status === 'blocked') return 'blocked'
  if (graph.readyIds.has(issue.id)) return 'ready'
  const blockers = graph.openBlockersById.get(issue.id) ?? []
  if (blockers.length > 0) return 'blocked'
  // Open, not in ready, and no open blocker -> "Not ready" (never "blocked").
  return 'not_ready'
}

export function boardColumnOf(issue: Issue, graph: BoardGraph): BoardColumnId {
  const kind = classifyBoardItem(issue, graph)
  if (kind === 'not_ready') return 'blocked'
  return kind
}

/**
 * Up to `limit` ready tickets ranked by transitive unblocks desc, then priority
 * asc, then id asc. Returns [] when nothing is ready.
 */
export function nextUpIssues(
  issues: Issue[],
  graph: BoardGraph,
  limit = 3,
): NextUpItem[] {
  const ready = issues.filter(issue => classifyBoardItem(issue, graph) === 'ready')
  if (ready.length === 0) return []

  const scored = ready.map(issue => ({
    issue,
    unblocksCount: unblockedIssues(issue, graph).length,
  }))

  scored.sort((a, b) => {
    if (b.unblocksCount !== a.unblocksCount) return b.unblocksCount - a.unblocksCount
    const pa = a.issue.priority ?? 99
    const pb = b.issue.priority ?? 99
    if (pa !== pb) return pa - pb
    return a.issue.id.localeCompare(b.issue.id)
  })

  return scored.slice(0, limit).map(({ issue, unblocksCount }) => ({
    issue,
    unblocksCount,
    reason:
      unblocksCount === 1
        ? 'Unblocks 1 ticket'
        : unblocksCount > 1
          ? `Unblocks ${unblocksCount} tickets`
          : `Ready · P${issue.priority}`,
  }))
}

/**
 * Case-insensitive text filter across id, title, description, assignee, labels,
 * issue_type, and parent epic title.
 */
export function filterIssues(
  issues: Issue[],
  query: string,
  graph?: BoardGraph,
): Issue[] {
  const q = query.trim().toLowerCase()
  if (!q) return issues
  return issues.filter(issue => {
    if (issue.id.toLowerCase().includes(q)) return true
    if (issue.title.toLowerCase().includes(q)) return true
    if (issue.issue_type?.toLowerCase().includes(q)) return true
    if (issue.assignee?.toLowerCase().includes(q)) return true
    if (issue.description?.toLowerCase().includes(q)) return true
    if (issue.labels?.some(label => label.toLowerCase().includes(q))) return true
    if (graph) {
      const epicId = graph.epicOfId.get(issue.id)
      if (epicId && epicId !== issue.id) {
        const epic = graph.byId.get(epicId)
        if (epic && epic.title.toLowerCase().includes(q)) return true
      }
    }
    return false
  })
}

function timestampOf(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * Sort issues by priority (default), recently updated, or unblocks most.
 */
export function sortIssues(
  issues: Issue[],
  sort: ExplorerSort,
  graph: BoardGraph,
): Issue[] {
  const copy = [...issues]
  copy.sort((a, b) => {
    if (sort === 'updated') {
      const ta = timestampOf(a.updated_at || a.created_at)
      const tb = timestampOf(b.updated_at || b.created_at)
      if (tb !== ta) return tb - ta
    } else if (sort === 'unblocks') {
      const ua = unblockedIssues(a, graph).length
      const ub = unblockedIssues(b, graph).length
      if (ub !== ua) return ub - ua
    }
    const pa = a.priority ?? 99
    const pb = b.priority ?? 99
    if (pa !== pb) return pa - pb
    return a.id.localeCompare(b.id)
  })
  return copy
}

/** Sort closed tickets newest-first so "newest 20" surfaces recent completions. */
export function sortClosedNewest(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => {
    const ta = timestampOf(a.closed_at || a.updated_at || a.created_at)
    const tb = timestampOf(b.closed_at || b.updated_at || b.created_at)
    if (tb !== ta) return tb - ta
    return a.id.localeCompare(b.id)
  })
}

/** Sort open/in-progress/blocked board cards: priority asc, unblocks desc, id asc. */
export function sortBoardCards(issues: Issue[], graph: BoardGraph): Issue[] {
  return [...issues].sort((a, b) => {
    const pa = a.priority ?? 99
    const pb = b.priority ?? 99
    if (pa !== pb) return pa - pb
    const ua = unblockedIssues(a, graph).length
    const ub = unblockedIssues(b, graph).length
    if (ub !== ua) return ub - ua
    return a.id.localeCompare(b.id)
  })
}

/**
 * Partition issues into 4 status columns (`ready`, `in_progress`, `blocked`, `done`).
 */
export function partitionByStatus(
  issues: Issue[],
  graph: BoardGraph,
): Record<BoardColumnId, Issue[]> {
  const cols: Record<BoardColumnId, Issue[]> = {
    ready: [],
    in_progress: [],
    blocked: [],
    done: [],
  }
  for (const issue of issues) {
    cols[boardColumnOf(issue, graph)].push(issue)
  }
  cols.ready = sortBoardCards(cols.ready, graph)
  cols.in_progress = sortBoardCards(cols.in_progress, graph)
  cols.blocked = sortBoardCards(cols.blocked, graph)
  cols.done = sortClosedNewest(cols.done)
  return cols
}

/**
 * Build epic swimlanes: one lane per epic (with progress over its full family)
 * and a final "Without an epic" lane for standalone tickets. Epic issues
 * themselves serve as lane headers and are not duplicated as child cards.
 */
export function buildEpicSwimlanes(
  visibleIssues: Issue[],
  graph: BoardGraph,
  hideDone: boolean,
): EpicSwimlane[] {
  const byLane = new Map<string, Issue[]>()
  const standaloneKey = '__standalone__'

  for (const issue of visibleIssues) {
    if (hideDone && issue.status === 'closed') continue
    const epicId = graph.epicOfId.get(issue.id)
    // Skip the epic itself as a card inside its own lane; it is the lane header.
    if (epicId && epicId === issue.id) continue
    const laneKey = epicId ?? standaloneKey
    const arr = byLane.get(laneKey)
    if (arr) arr.push(issue)
    else byLane.set(laneKey, [issue])
  }

  const lanes: EpicSwimlane[] = []
  const visibleIds = new Set(visibleIssues.map(i => i.id))

  for (const epic of graph.epics) {
    const members = byLane.get(epic.id) ?? []
    // Keep the epic lane if it has visible children OR if the epic itself matches
    // the current filter (and is not hidden as done).
    if (members.length === 0 && (!visibleIds.has(epic.id) || (hideDone && epic.status === 'closed'))) {
      continue
    }
    const progress = graph.epicProgressById.get(epic.id) ?? { done: 0, total: 0, percent: 0 }
    lanes.push({
      id: epic.id,
      epic,
      title: epic.title,
      done: progress.done,
      total: progress.total,
      percent: progress.percent,
      columns: partitionByStatus(members, graph),
    })
  }

  const standalone = byLane.get(standaloneKey) ?? []
  if (standalone.length > 0) {
    const done = standalone.filter(i => i.status === 'closed').length
    lanes.push({
      id: standaloneKey,
      epic: null,
      title: 'Without an epic',
      done,
      total: standalone.length,
      percent: standalone.length === 0 ? 0 : Math.round((done / standalone.length) * 100),
      columns: partitionByStatus(standalone, graph),
    })
  }

  return lanes
}

/**
 * Group visible issues into columns for Priority or Assignee view.
 * (Status uses partitionByStatus; Epic uses buildEpicSwimlanes.)
 */
export function groupBoardColumns(
  visibleIssues: Issue[],
  graph: BoardGraph,
  groupBy: Exclude<BoardGroupBy, 'epic'>,
  hideDone: boolean,
): BoardGroupColumn[] {
  // An epic is finished by finishing its tickets, so it is a lane (Epic view) and
  // a label on each card, not a card that waits in a column.
  const filtered = visibleIssues.filter(i =>
    !(hideDone && i.status === 'closed') && !(graph.epicProgressById.get(i.id)?.total))

  if (groupBy === 'status') {
    const parts = partitionByStatus(filtered, graph)
    return BOARD_COLUMNS
      .filter(col => !(hideDone && col.id === 'done'))
      .map(col => ({
        id: col.id,
        title: col.title,
        items: parts[col.id],
        columnId: col.id,
      }))
  }

  if (groupBy === 'priority') {
    const buckets = new Map<number, Issue[]>()
    for (const issue of filtered) {
      const p = Math.max(0, Math.min(4, Number.isFinite(issue.priority) ? issue.priority : 4))
      const arr = buckets.get(p)
      if (arr) arr.push(issue)
      else buckets.set(p, [issue])
    }
    const priorities = [0, 1, 2, 3, 4].filter(p => (buckets.get(p)?.length ?? 0) > 0)
    const keys = priorities.length > 0 ? priorities : [0, 1, 2, 3]
    return keys.map(p => ({
      id: `priority:${p}`,
      title: PRIORITY_TITLES[p] ?? `P${p}`,
      items: sortBoardCards(buckets.get(p) ?? [], graph),
    }))
  }

  // Assignee grouping: named assignees alphabetically, Unassigned last.
  const buckets = new Map<string, Issue[]>()
  for (const issue of filtered) {
    const key = issue.assignee?.trim() || ''
    const arr = buckets.get(key)
    if (arr) arr.push(issue)
    else buckets.set(key, [issue])
  }
  const names = Array.from(buckets.keys()).sort((a, b) => {
    if (!a && b) return 1
    if (a && !b) return -1
    return a.localeCompare(b)
  })
  return names.map(name => ({
    id: name ? `assignee:${name}` : 'assignee:unassigned',
    title: name ? `@${name}` : 'Unassigned',
    items: sortBoardCards(buckets.get(name) ?? [], graph),
  }))
}

/**
 * Determine whether an issue matches an Explorer chip filter.
 */
export function matchesExplorerFilter(
  issue: Issue,
  filter: ExplorerFilter,
  graph: BoardGraph,
  mineAssignee: string | null,
): boolean {
  if (filter === 'all') return true
  const kind = classifyBoardItem(issue, graph)
  if (filter === 'ready') return kind === 'ready'
  if (filter === 'in_progress') return kind === 'in_progress'
  if (filter === 'blocked') return kind === 'blocked'
  if (filter === 'mine') {
    if (!mineAssignee) return false
    return issue.assignee?.trim() === mineAssignee
  }
  return true
}

/**
 * Infer a known assignee from the snapshot without inventing one:
 * prefer the assignee of an in-progress ticket, else the most frequent
 * non-empty assignee. Returns null when no issue has an assignee.
 */
export function knownAssignee(issues: Issue[]): string | null {
  const inProgressCounts = new Map<string, number>()
  const allCounts = new Map<string, number>()
  for (const issue of issues) {
    const a = issue.assignee?.trim()
    if (!a) continue
    allCounts.set(a, (allCounts.get(a) ?? 0) + 1)
    if (issue.status === 'in_progress') {
      inProgressCounts.set(a, (inProgressCounts.get(a) ?? 0) + 1)
    }
  }
  const pickTop = (counts: Map<string, number>): string | null => {
    let best: string | null = null
    let bestCount = 0
    for (const [name, count] of counts) {
      if (count > bestCount || (count === bestCount && best !== null && name < best)) {
        best = name
        bestCount = count
      }
    }
    return best
  }
  return pickTop(inProgressCounts) ?? pickTop(allCounts)
}
