// Beads Station — RV1: multiplexed terminal panes (cmux parity).
//
// A tiny external store (mirror the vim.ts useSyncExternalStore pattern —
// no zustand). Model: TABS, each tab a binary SPLIT TREE of shell leaves.
// That's cmux's mental model and the simplest to reason about.
//
//   Leaf = { paneId, ptyId, cwd }            — one shell
//   Split = { split:'h'|'v', a, b }          — two child nodes
//   Tab  = { id, root:Node, activePaneId }    — one tab = one split tree
//   Store = { tabs, activeTabId }
//
// PTY LIFECYCLE IS LIFTED HERE (the whole point of persistence): the store
// owns { paneId -> ptyId }. A <Terminal> leaf is keyed by paneId (NOT the
// active project id), so a split/tab reflow re-parents the same DOM subtree
// instead of unmounting — the shell survives. The store only kills a pty in
// closePane().
//
// getSnapshot MUST be cached (return a stable ref, rebuild only on mutation).
// The R3.5 render-loop was an uncached getSnapshot; do not repeat it.

import { noteAgentSessionEnded } from './agentSessionEnds'
import { useSyncExternalStore } from 'react'
import { noteLayoutEvent } from './charmSignals'
import { isOpenableWebUrl } from '../lib/terminalLinks'
import { shouldKeepTerminalsRunning, shouldRestoreContextOnLaunch, type ObservedProvider } from './sessionPreferences'
import { agentResumeCommand, isAgentSessionId, type AgentCli } from './agentHooks'
export type { AgentCli }

export type SplitDir = 'h' | 'v'
export type PaneDirection = 'left' | 'right' | 'up' | 'down'
const RESIZE_STEP = 0.05
const MIN_SPLIT_RATIO = 0.05
const MAX_SPLIT_RATIO = 0.95

export interface Leaf {
  kind: 'leaf'
  paneId: string
  ptyId: number | null
  cwd: string
  /** Deserialized process-backed panes are inert until the user explicitly starts them. */
  restored?: boolean
  /** Bounded display-only evidence. It is never replayed as shell input. */
  savedScreen?: SavedTerminalScreen
  /** Agent CLI last seen in this shell's foreground. Only used to offer an
   *  explicit resume on a restored pane; nothing is launched from it. */
  agentCli?: AgentCli
  /** That CLI's session, when the pane has learned it (a Claude Code hook, or
   *  Codex's open session file). Lets a resume reopen this exact conversation. */
  agentSessionId?: string
  /** Names this pane's shell in the terminal host, so a later launch can
   *  attach to the same running process. Random; never derived from anything. */
  hostKey?: string
  /** This pane's own theme id (bundled or saved catalogue theme). Absent => follows the app theme. */
  theme?: string
  /** 0.2.7: the ticket this shell was opened for ("Open terminal here" on a Request). A label only. */
  ticket?: string
  /** 0.3.0: what an agent started from the Board was asked to do, in a few words. A label only. */
  task?: string
  /**
   * RV2 — additive agent-pane payload. Absent/undefined => legacy shell leaf.
   * Present => this leaf hosts a Claude agent session (ClaudeChat) instead of
   * an xterm shell. Kept as an OPTIONAL field on the same `kind:'leaf'` so all
   * tree helpers (leavesOf/findLeaf/mapLeaf/removeLeaf/layout/moveFocus/
   * cyclePane) stay untouched — they only match on `kind`. Shell leaves have
   * ptyId; agent leaves keep ptyId:null and carry a bridgeId instead.
   */
  agent?: {
    /** pane-scoped identity == claude event namespace + all FE state keys. */
    bridgeId: string
    /** the bd project this agent targets (for label + project RPCs). */
    projectId: string
    /** claude --session-id (uuid). */
    sessionId: string
    permissionMode?: 'acceptEdits' | 'default' | 'plan'
    provider?: ObservedProvider
    configurationId?: string
  }
  /**
   * RV3-B — additive file-nav payload, mirroring `agent?`. Absent => shell or
   * agent leaf; present => this leaf hosts a read-only FileTree rooted at
   * rootPath (ptyId stays null, no bridgeId). Same optional-field discipline
   * so the 7 tree helpers stay untouched (they only match on `kind`).
   */
  fileNav?: {
    rootPath: string
  }
  /** A web page pane. No process: it is restored as it was. */
  browser?: {
    url: string
  }
  /** Read-only live watcher for a headless child agent (`codex exec`, `claude -p`, `agy -p`). */
  headlessWatch?: {
    runId: string
    provider: 'claude' | 'codex' | 'gemini'
    parentPaneId: string
  }
}


export interface SavedTerminalScreen {
  lines: string[]
  /** Full-color ANSI SGR lines captured from xterm cells; optional for backward compatibility. */
  ansiLines?: string[]
  cols: number
  rows: number
  buffer: 'normal' | 'alternate'
  cursorX: number
  cursorY: number
  capturedAt: number
}

/** Named guard for call-site readability (G5). */
export function isAgentLeaf(l: Leaf): boolean {
  return l.agent != null
}

/** RV3-B — file-nav leaf guard, mirrors isAgentLeaf. */
export function isFileNavLeaf(l: Leaf): boolean {
  return l.fileNav != null
}

export interface Split {
  kind: 'split'
  /** Stable identity so the renderer can key wrapper divs across reflows
   *  (Code-bqz: without it React matches wrappers by position and a keyed
   *  pane changing siblings/ratio remounts its whole subtree). */
  splitId: string
  dir: SplitDir
  /** ratio of `a` (0..1); b takes the rest. */
  ratio: number
  a: Node
  b: Node
}

export type Node = Leaf | Split

export interface Tab {
  id: string
  root: Node
  activePaneId: string
}

export interface TermPanesState {
  tabs: Tab[]
  activeTabId: string
  /** true == focused pane accepts typing (xterm owns keys); false == pane-op mode. */
  insert: boolean
}

let _seq = 0
function uid(prefix: string): string {
  _seq += 1
  return `${prefix}${_seq}`
}

/**
 * Code-mkv — advance `_seq` past the largest numeric suffix among `ids` so that
 * ids minted after a restore never collide with rehydrated ones. `_seq` resets
 * to 0 every reload; a persisted tree carrying `pane7`/`split3`/`agent2` would
 * otherwise get `pane1`… on the next split, and the tree helpers match by exact
 * string — a duplicate id would mutate/remove the wrong leaf.
 */
function bumpSeqPast(ids: string[]): void {
  let max = _seq
  for (const id of ids) {
    const m = /(\d+)$/.exec(id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  _seq = max
}

/** All ids (paneId/splitId/agent bridgeId) in a subtree, for bumpSeqPast. */
function idsOf(node: Node): string[] {
  if (node.kind === 'leaf') {
    return node.agent ? [node.paneId, node.agent.bridgeId] : [node.paneId]
  }
  return [node.splitId, ...idsOf(node.a), ...idsOf(node.b)]
}

function newLeaf(cwd: string): Leaf {
  return { kind: 'leaf', paneId: uid('pane'), ptyId: null, cwd }
}

/**
 * RV2 — construct an agent leaf. bridgeId uses the same monotonic seq as
 * paneId/tabId (`agent1`, `agent2`, …) so it's collision-free AND distinct
 * from any projectId, guaranteeing two panes on the SAME project get separate
 * event namespaces. cwd is the PICKED PROJECT path (caller passes it), NOT the
 * active shell's cwd (G3).
 */
function newAgentLeaf(
  cwd: string,
  projectId: string,
  sessionId: string,
  permissionMode?: 'acceptEdits' | 'default' | 'plan',
): Leaf {
  return {
    kind: 'leaf',
    paneId: uid('pane'),
    ptyId: null,
    cwd,
    agent: {
      bridgeId: uid('agent'), projectId, sessionId, permissionMode,
      provider: 'claude', configurationId: `native:claude:${permissionMode ?? 'acceptEdits'}`,
    },
  }
}

/** RV3-B — construct a file-nav leaf rooted at a project path. */
function newFileNavLeaf(rootPath: string): Leaf {
  return {
    kind: 'leaf',
    paneId: uid('pane'),
    ptyId: null,
    cwd: rootPath,
    fileNav: { rootPath },
  }
}

// ---- initial state: one tab, one leaf, no pty yet ----------------------

function makeInitialTab(cwd: string): Tab {
  const leaf = newLeaf(cwd)
  return { id: uid('tab'), root: leaf, activePaneId: leaf.paneId }
}

function makeInitialState(cwd: string): TermPanesState {
  const tab = makeInitialTab(cwd)
  return { tabs: [tab], activeTabId: tab.id, insert: false }
}

// Code-x8p — the pane surface is now keyed by PROJECT. Each project owns its
// own pane/tab/split tree; switching project swaps the whole visible surface so
// a project's shells + agent panes are its own and never bleed across a switch
// (the old design shared one global tree, so a Bug-Bash tab could show a
// Beads-Station shell = "everything gone" to the user).
//
// `state` remains the ACTIVE project's TermPanesState — every mutation below
// still operates on `state` unchanged. On a project switch we stash the current
// `state` back into PROJECTS under the outgoing id and load (or lazily create)
// the incoming project's state. In-memory only, matching the prior model (the
// tree was never persisted across a full reload; only activeProjectId is).
const BOOT_PROJECT = ''
let activeProjectId = BOOT_PROJECT
const PROJECTS = new Map<string, TermPanesState>()

/** One-time migration from the old basename project keys. */
export function migrateProjectSurface(oldId: string, newId: string): void {
  const previous = PROJECTS.get(oldId)
  if (!previous || PROJECTS.has(newId)) return
  const migrate = (node: Node): Node => node.kind === 'split'
    ? { ...node, a: migrate(node.a), b: migrate(node.b) }
    : { ...node, ...(node.agent ? { agent: { ...node.agent, projectId: newId } } : {}) }
  PROJECTS.set(newId, { ...previous, tabs: previous.tabs.map(t => ({ ...t, root: migrate(t.root) })) })
  PROJECTS.delete(oldId)
  schedulePersist()
}

/** Remove a closed workspace and return its resources for the caller to stop. */
export function removeProjectSurface(projectId: string): { ptyIds: number[]; bridgeIds: string[] } {
  const previous = projectId === activeProjectId ? state : PROJECTS.get(projectId)
  const leaves = previous?.tabs.flatMap(t => leavesOf(t.root)) ?? []
  for (const leaf of leaves) window.dispatchEvent(new CustomEvent('terminal:dispose', { detail: { paneId: leaf.paneId } }))
  releaseHostKeys(leaves)
  PROJECTS.delete(projectId)
  if (projectId === activeProjectId) {
    activeProjectId = BOOT_PROJECT
    state = makeInitialState('')
  }
  emit()
  return {
    ptyIds: leaves.flatMap(l => l.ptyId === null ? [] : [l.ptyId]),
    bridgeIds: leaves.flatMap(l => l.agent ? [l.agent.bridgeId] : []),
  }
}

let _zoomed: string | null = null
const zoomListeners = new Set<() => void>()
let state: TermPanesState = makeInitialState('')
PROJECTS.set(BOOT_PROJECT, state)

// ---- persistence (Code-mkv) --------------------------------------------
//
// The whole per-project pane surface (tab/split tree incl. ratios, cwds, agent
// + file-nav leaves) is serialized to localStorage so a reload restores each
// project's layout. Volatile handles are stripped: ptyId (the shell respawns
// fresh on mount — Terminal ignores an incoming id), so it's reset to null.
// Agent bridgeId IS kept: it's the resume key (bs.claude.session:<bridgeId>),
// so a rehydrated agent leaf resumes its claude session on remount.
//
// Writes are debounced on emit() (a focus/insert burst -> one stringify). The
// BOOT_PROJECT surface is never persisted (it's the pre-project scratch leaf).

const PERSIST_KEY = 'beads-station.termPanes'
const PERSIST_VERSION = 2
const PERSIST_MS = 150
const SCREEN_PERSIST_MS = 2_000

// Cache serialized JSON per immutable TermPanesState so updating one workspace
// (e.g. a pane screen checkpoint) does not re-sanitize or stringify every
// unchanged workspace.
const serializedProjectCache = new WeakMap<TermPanesState, string>()

/** Deep-copy a node, resetting every leaf's ptyId to null (stale after reload). */
function sanitizeNode(node: Node): Node {
  if (node.kind === 'leaf') {
    return {
      ...node,
      ptyId: null,
      // File navigation is read-only and has no process/provider side effect.
      // A plain shell is not an agent launch either: it simply starts again.
      // Panes that hosted an agent (chat pane, or an agent CLI in the shell)
      // stay inert until the user asks, so nothing is resumed unprompted.
      restored: node.fileNav || node.browser || (!node.agent && !node.agentCli) ? undefined : true,
      ...(node.agent ? { agent: {
        ...node.agent,
        provider: node.agent.provider ?? 'claude',
        configurationId: node.agent.configurationId ?? `native:${node.agent.provider ?? 'claude'}:${node.agent.permissionMode ?? 'acceptEdits'}`,
      } } : {}),
    }
  }
  return { ...node, a: sanitizeNode(node.a), b: sanitizeNode(node.b) }
}

/** Strip ephemeral headless watcher splits before persisting or after reloading. */
function pruneHeadlessNodes(node: Node): Node | null {
  if (node.kind === 'leaf') return node.headlessWatch ? null : node
  const a = pruneHeadlessNodes(node.a)
  const b = pruneHeadlessNodes(node.b)
  if (!a) return b
  if (!b) return a
  return { ...node, a, b }
}

function sanitizeState(s: TermPanesState): TermPanesState {
  const tabs = s.tabs.map(t => {
    const pruned = pruneHeadlessNodes(t.root)
    const root = sanitizeNode(pruned ?? newLeaf(''))
    const leaves = leavesOf(root)
    const activePaneId = leaves.some(l => l.paneId === t.activePaneId) ? t.activePaneId : (leaves[0]?.paneId ?? t.activePaneId)
    return { ...t, root, activePaneId }
  })
  return {
    ...s,
    tabs,
    insert: false,
  }
}

function serializeOneProject(s: TermPanesState): string {
  let cached = serializedProjectCache.get(s)
  if (cached === undefined) {
    cached = JSON.stringify(sanitizeState(s))
    serializedProjectCache.set(s, cached)
  }
  return cached
}

export function serializeProjects(): string {
  // Snapshot every project surface EXCEPT the boot scratch. The live `state`
  // is the active project's surface; the stashed copy in PROJECTS may be stale,
  // so overwrite the active entry with `state` before reading the map.
  const snapshot = new Map(PROJECTS)
  if (activeProjectId !== BOOT_PROJECT) snapshot.set(activeProjectId, state)
  const parts: string[] = []
  for (const [pid, s] of snapshot) {
    if (pid === BOOT_PROJECT) continue
    parts.push(`${JSON.stringify(pid)}:${serializeOneProject(s)}`)
  }
  return `{"v":${PERSIST_VERSION},"projects":{${parts.join(',')}}}`
}

/**
 * A terminal belongs to a pane id, so two workspaces with the same id would
 * show one shell. Layouts saved before 0.3.2 can hold such a pair: the later
 * one gets new ids.
 */
function ownIds(s: TermPanesState, taken: Set<string>): TermPanesState {
  let tabsChanged = false
  const tabs = s.tabs.map(tab => {
    let next = tab
    for (const leaf of leavesOf(tab.root)) {
      if (taken.has(leaf.paneId)) {
        const paneId = uid('pane')
        next = { ...next, root: mapLeaf(next.root, leaf.paneId, found => ({ ...found, paneId })), activePaneId: next.activePaneId === leaf.paneId ? paneId : next.activePaneId }
        taken.add(paneId)
      } else taken.add(leaf.paneId)
    }
    if (next !== tab) tabsChanged = true
    return next
  })
  return tabsChanged ? { ...s, tabs } : s
}

export function restoreProjects(json: string | null): void {
  if (!json) return
  try {
    const parsed = JSON.parse(json) as { v?: number; projects?: Record<string, TermPanesState> }
    if ((parsed.v !== 1 && parsed.v !== PERSIST_VERSION) || !parsed.projects) return
    const saved = Object.entries(parsed.projects).filter(([, s]) => s?.tabs?.length)
    // Before anything new is made, so no new pane gets a saved pane's id.
    bumpSeqPast(saved.flatMap(([, s]) => s.tabs.flatMap(t => [t.id, ...idsOf(t.root)])))
    const taken = new Set<string>()
    for (const [pid, s] of saved) PROJECTS.set(pid, ownIds(sanitizeState(s), taken))
    // The empty surface made at load counted from one, like the saved ones did.
    if (activeProjectId === BOOT_PROJECT && isPristine(state)) {
      state = makeInitialState('')
      PROJECTS.set(BOOT_PROJECT, state)
    }
  } catch {
    /* corrupt payload — ignore, start fresh */
  }
}

let _persistTimer: ReturnType<typeof setTimeout> | null = null
let _persistDueAt = 0
let _persistDirty = false

function writePersistedProjects(): void {
  if (_persistTimer !== null) {
    clearTimeout(_persistTimer)
    _persistTimer = null
  }
  _persistDueAt = 0
  _persistDirty = false
  const layout = serializeProjects()
  try {
    localStorage.setItem(PERSIST_KEY, layout)
  } catch {
    // Storage is full. Pictures of old screens are the bulk of it and the least
    // of it: keep the panes, their sessions and the keys of kept terminals.
    try {
      localStorage.setItem(PERSIST_KEY, JSON.stringify(JSON.parse(layout), (key, value) => key === 'savedScreen' ? undefined : value))
    } catch { /* still too much, or not a browser */ }
  }
}

function schedulePersist(delayMs = PERSIST_MS): void {
  _persistDirty = true
  const dueAt = Date.now() + delayMs
  if (_persistTimer !== null && _persistDueAt <= dueAt) return
  if (_persistTimer !== null) clearTimeout(_persistTimer)
  _persistDueAt = dueAt
  _persistTimer = setTimeout(writePersistedProjects, delayMs)
}

try {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && _persistDirty) flushTermPanePersistence()
    })
  }
  if (typeof window !== 'undefined') {
    const flushIfDirty = () => { if (_persistDirty) flushTermPanePersistence() }
    window.addEventListener('pagehide', flushIfDirty)
    window.addEventListener('beforeunload', flushIfDirty)
  }
} catch {
  /* non-browser — ignore */
}

// Rehydrate persisted surfaces BEFORE any project switch. restore only fills
// PROJECTS (not the live `state`), and setActiveProject prefers an existing
// PROJECTS entry over adopting the boot leaf, so a restored project wins.
try {
  if (shouldRestoreContextOnLaunch()) restoreProjects(localStorage.getItem(PERSIST_KEY))
} catch {
  /* non-browser — ignore */
}

/** True when a state is a pristine boot surface (one empty, un-spawned leaf). */
function isPristine(s: TermPanesState): boolean {
  if (s.tabs.length !== 1) return false
  const leaves = leavesOf(s.tabs[0].root)
  return leaves.length === 1 && leaves[0].ptyId === null && leaves[0].cwd === '' && !leaves[0].agent && !leaves[0].fileNav && !leaves[0].browser
}

/**
 * Code-x8p — make `projectId` the active pane surface. Stashes the current
 * surface under the outgoing id and restores (or lazily creates) this one.
 * On the very first switch away from the boot surface, if the boot surface is
 * still pristine it is ADOPTED as this project's initial state (seeded to cwd)
 * so the boot terminal becomes the first project's terminal rather than being
 * discarded. No-op if already active.
 */
export function setActiveProject(projectId: string, cwd: string): void {
  if (projectId === activeProjectId) return
  // Stash the outgoing surface.
  PROJECTS.set(activeProjectId, state)

  let next = PROJECTS.get(projectId)
  if (!next) {
    // Adopt a pristine boot surface for the first real project switch.
    if (activeProjectId === BOOT_PROJECT && isPristine(state)) {
      const bootTab = state.tabs[0]
      const seeded: TermPanesState = {
        ...state,
        tabs: [{ ...bootTab, root: mapLeaf(bootTab.root, bootTab.activePaneId, l => ({ ...l, cwd })) }],
      }
      next = seeded
      PROJECTS.delete(BOOT_PROJECT)
    } else {
      next = makeInitialState(cwd)
    }
    PROJECTS.set(projectId, next)
  }

  activeProjectId = projectId
  state = next
  _lastCwd = cwd
  if (_pendingReveal) {
    const paneId = _pendingReveal
    _pendingReveal = null
    const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (tab) state = { ...replaceTab(state, tab.id, { ...tab, activePaneId: paneId }), activeTabId: tab.id, insert: true }
  }
  emit()
}

const listeners = new Set<() => void>()

// Code-aod — reconcile signature. App.tsx only subscribes to the pane store to
// re-run the debounced claude_reconcile effect, which cares about ONE slice:
// the set of live agent bridges. Subscribing to the whole state re-rendered App
// (and its whole tree: Board, TerminalPanes, ClaudeChat, Statusline) on every
// focusPane/setInsert/registerPty emit. Instead we maintain a cached signature
// string of the reconcile-relevant slice and let App subscribe to THAT via
// useTermPanesSignature; useSyncExternalStore bails the render when the string
// is === unchanged, so pure focus/insert churn (which doesn't touch the bridge
// set) no longer re-renders App. Recomputed only inside emit() (and seeded at
// module load) so getSig returns a stable ref between mutations (the R3.5
// render-loop lesson: getSnapshot must not build a fresh value each call).
let _sig = ''
function computeSig(): string {
  // allAgentBridges() spans every project's surface; the active tab id +
  // paneCount round out the slice the reconcile effect keys on. Sorted so a
  // reorder that doesn't change membership stays stable.
  const bridges = allAgentBridges().slice().sort().join(',')
  return `${activeProjectId}|${state.activeTabId}|${bridges}`
}

// The pane that was active before the current one, for "back to the last pane".
// Kept per workspace: a visit to another one is not a pane change in this one.
const currentPane = new Map<string, string | null>()
const lastPane = new Map<string, string | null>()

function emit(): void {
  const nowActive = activeTab(state)?.activePaneId ?? null
  const before = currentPane.get(activeProjectId) ?? null
  if (nowActive !== before) { lastPane.set(activeProjectId, before); currentPane.set(activeProjectId, nowActive) }
  if (_zoomed && _zoomed !== activeTab(state).activePaneId) {
    _zoomed = null
    zoomListeners.forEach(l => l())
  }
  // Mirror the pane-op-relevant bits onto window for the non-reactive
  // keymap reader in useVimNav (avoids a stale closure / extra subscribe).
  try {
    const tab = state.tabs.find(t => t.id === state.activeTabId) ?? state.tabs[0]
    const activeLeaf = tab ? findLeaf(tab.root, tab.activePaneId) : null
    ;(window as unknown as {
      __bsTerm?: {
        insert: boolean
        paneCount: number
        activeIsAgent: boolean
        activeAgentBridgeId: string | null
        activeIsFileNav: boolean
      }
    }).__bsTerm = {
      insert: state.insert,
      paneCount: tab ? leavesOf(tab.root).length : 0,
      // RV2 — lets useVimNav branch focus routing (agent input vs xterm)
      // without subscribing to the store. Status is NOT mirrored here (it
      // changes every frame — would churn); read it via useClaudeStatus.
      activeIsAgent: activeLeaf?.agent != null,
      // The active agent's bridgeId — used to focus the RIGHT pane's input.
      activeAgentBridgeId: activeLeaf?.agent?.bridgeId ?? null,
      // RV3-B — active pane is a file-nav tree; useVimNav must not route keys
      // to xterm, the FileTree handles j/k/h/l/Enter on its own focused root.
      activeIsFileNav: activeLeaf?.fileNav != null,
    }
  } catch {
    /* SSR / non-browser — ignore */
  }
  _sig = computeSig()
  schedulePersist()
  listeners.forEach(l => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Cached snapshot: `state` is only ever REPLACED (never mutated in place),
// so returning it directly is a stable ref between mutations.
function getSnapshot(): TermPanesState {
  return state
}

export function useTermPanes(): TermPanesState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Non-React subscription for stores that derive from the pane tree. */
export function subscribeTermPanes(listener: () => void): () => void {
  return subscribe(listener)
}

export interface PaneLocation {
  projectId: string
  tabId: string
  /** True when this is the selected pane of the visible tab of the visible workspace. */
  active: boolean
  agentBridgeId: string | null
  /** The agent in this pane: its chat provider, or the CLI last seen in its shell. */
  agentCli: AgentCli | null
}

function eachSurface(visit: (projectId: string, surface: TermPanesState) => boolean | void): void {
  if (visit(activeProjectId, state)) return
  for (const [projectId, surface] of PROJECTS) {
    if (projectId === activeProjectId) continue
    if (visit(projectId, surface)) return
  }
}

/** Find a pane in any workspace's surface, including hidden ones. */
export function locatePane(paneId: string): PaneLocation | null {
  let found: PaneLocation | null = null
  eachSurface((projectId, surface) => {
    for (const tab of surface.tabs) {
      const leaf = findLeaf(tab.root, paneId)
      if (!leaf) continue
      found = {
        projectId,
        tabId: tab.id,
        active: projectId === activeProjectId && tab.id === surface.activeTabId && tab.activePaneId === paneId,
        agentBridgeId: leaf.agent?.bridgeId ?? null,
        agentCli: leaf.agent ? leaf.agent.provider ?? 'claude' : leaf.agentCli ?? null,
      }
      return true
    }
  })
  return found
}

/** 1-based position of the terminal tab holding a pane, in its own workspace. */
export function paneTabNumber(paneId: string): number | null {
  let position: number | null = null
  eachSurface((_projectId, surface) => {
    const index = surface.tabs.findIndex(tab => findLeaf(tab.root, paneId))
    if (index >= 0) { position = index + 1; return true }
  })
  return position
}

/** The pane hosting an agent bridge, in any workspace. */
export function paneForAgentBridge(bridgeId: string): string | null {
  let paneId: string | null = null
  eachSurface((_projectId, surface) => {
    for (const tab of surface.tabs) {
      const leaf = leavesOf(tab.root).find(candidate => candidate.agent?.bridgeId === bridgeId)
      if (leaf) { paneId = leaf.paneId; return true }
    }
  })
  return paneId
}

let _pendingReveal: string | null = null

/**
 * Select a pane's tab and focus it. When the pane belongs to another
 * workspace the selection is applied on the next setActiveProject, and that
 * workspace's id is returned so the caller can activate it.
 */
export function revealPane(paneId: string): string | null {
  const location = locatePane(paneId)
  if (!location) return null
  if (location.projectId !== activeProjectId) {
    _pendingReveal = paneId
    return location.projectId
  }
  const tab = state.tabs.find(candidate => candidate.id === location.tabId)!
  state = { ...replaceTab(state, tab.id, { ...tab, activePaneId: paneId }), activeTabId: tab.id, insert: true }
  emit()
  return null
}

// Code-aod — reconcile-slice signature (see computeSig / _sig above). Returns a
// primitive string, so useSyncExternalStore skips the render whenever the slice
// is unchanged. App subscribes to this instead of useTermPanes so focus/insert
// churn no longer re-renders the whole tree.
function getSig(): string {
  return _sig
}

export function useTermPanesSignature(): string {
  return useSyncExternalStore(subscribe, getSig, getSig)
}

/** Non-hook read of the current reconcile signature (Code-1cs test probe). */
export function termPanesSignature(): string {
  return _sig
}

/** Non-hook read of the active tab's root node (Code-mkv test probe — the tree
 *  isn't otherwise exported; used to assert setRatio / restore in unit tests). */
export function activeTabRoot(): Node {
  return activeTab(state).root
}

// Seed the window mirror once at module load so useVimNav can read termMode
// before any component subscribes.
try {
  ;(window as unknown as {
    __bsTerm?: {
      insert: boolean
      paneCount: number
      activeIsAgent: boolean
      activeAgentBridgeId: string | null
    }
  }).__bsTerm = {
    insert: state.insert,
    paneCount: 1,
    activeIsAgent: false,
    activeAgentBridgeId: null,
  }
} catch {
  /* noop */
}
// Seed the reconcile signature so useTermPanesSignature has a stable value
// before the first emit (getSig must not build a fresh string per call).
_sig = computeSig()

// ---- tree helpers (pure) ----------------------------------------------

/** All leaves of a subtree, left-to-right. */
export function leavesOf(node: Node): Leaf[] {
  if (node.kind === 'leaf') return [node]
  return [...leavesOf(node.a), ...leavesOf(node.b)]
}

/**
 * RV3-C — resolve the agent pane to send a file path to. Preference:
 *   1. the currently-active pane, if it's an agent (user's focus intent)
 *   2. otherwise the sole agent pane, if exactly one exists
 *   3. otherwise null (ambiguous with 2+ agents and none focused, or none).
 * Returns the target bridgeId. Scoped to the active tab.
 */
export function resolveTargetAgentBridge(): string | null {
  const tab = activeTab(state)
  const agents = leavesOf(tab.root).filter(l => l.agent != null)
  if (agents.length === 0) return null
  const active = findLeaf(tab.root, tab.activePaneId)
  if (active?.agent != null) return active.agent.bridgeId
  if (agents.length === 1) return agents[0].agent!.bridgeId
  return null // ambiguous — caller should hint the user to focus an agent
}

/**
 * RV3.7 (Code-uu5) — every agent bridgeId live across ALL tabs (not just the
 * active one). The FE reconciler passes this to the backend claude_reconcile
 * so any SESSIONS entry whose bridge is no longer in the tree gets reaped;
 * without it, an agent leaf discarded by a tab reset (not via closeActivePane)
 * leaks its claude child until app exit.
 *
 * Code-x8p — now the pane surface is per-project, so an agent living in a
 * NON-active project's surface must still count as live, or switching projects
 * would reap every hidden project's agents. Walk ALL projects' states plus the
 * in-hand `state` (the active one, which is stashed lazily on switch).
 */
export function allAgentBridges(): string[] {
  const out: string[] = []
  const seen = new Set<TermPanesState>()
  const collect = (s: TermPanesState) => {
    if (seen.has(s)) return
    seen.add(s)
    for (const tab of s.tabs) {
      for (const leaf of leavesOf(tab.root)) {
        if (leaf.agent != null) out.push(leaf.agent.bridgeId)
      }
    }
  }
  collect(state)
  for (const s of PROJECTS.values()) collect(s)
  return out
}

/** Return the ptyId of the active shell pane, or null if active pane is an agent/filenav. */
export function resolveActiveShellPtyId(): number | null {
  const tab = activeTab(state)
  const active = findLeaf(tab.root, tab.activePaneId)
  if (active == null || active.agent != null || active.fileNav != null || active.browser != null) return null
  return active.ptyId ?? null
}

function findLeaf(node: Node, paneId: string): Leaf | null {
  if (node.kind === 'leaf') return node.paneId === paneId ? node : null
  return findLeaf(node.a, paneId) ?? findLeaf(node.b, paneId)
}

/** Return a new tree with `paneId`'s leaf replaced by `replacer(leaf)`. */
function mapLeaf(node: Node, paneId: string, replacer: (l: Leaf) => Node): Node {
  if (node.kind === 'leaf') {
    return node.paneId === paneId ? replacer(node) : node
  }
  return { ...node, a: mapLeaf(node.a, paneId, replacer), b: mapLeaf(node.b, paneId, replacer) }
}

/** Return a new tree with `splitId`'s Split node replaced by `replacer(split)`.
 *  Ref-preserving: returns the same node when nothing in the subtree changed. */
function mapSplit(node: Node, splitId: string, replacer: (s: Split) => Split): Node {
  if (node.kind === 'leaf') return node
  const self = node.splitId === splitId ? replacer(node) : node
  const a = mapSplit(self.a, splitId, replacer)
  const b = mapSplit(self.b, splitId, replacer)
  if (self === node && a === node.a && b === node.b) return node
  return { ...self, a, b }
}

/**
 * Remove `paneId`'s leaf, collapsing the parent split into the sibling.
 * Returns the new root, or null if the removed leaf was the whole tree.
 */
function removeLeaf(node: Node, paneId: string): Node | null {
  if (node.kind === 'leaf') return node.paneId === paneId ? null : node
  const a = removeLeaf(node.a, paneId)
  const b = removeLeaf(node.b, paneId)
  if (a === null) return b // sibling promoted
  if (b === null) return a
  return { ...node, a, b }
}

const activeTab = (s: TermPanesState): Tab =>
  s.tabs.find(t => t.id === s.activeTabId) ?? s.tabs[0]

function replaceTab(s: TermPanesState, tabId: string, next: Tab): TermPanesState {
  return { ...s, tabs: s.tabs.map(t => (t.id === tabId ? next : t)) }
}

// ---- pty lifecycle registration (lifted out of Terminal) ---------------

/** Called by a <Terminal> leaf once it has spawned its pty. */
export function registerPty(paneId: string, ptyId: number): void {
  const tab = state.tabs.find(t => findLeaf(t.root, paneId))
  if (!tab) {
    // Spawn can complete after switching projects. Register with its owner,
    // rather than losing the handle and leaking the process on workspace close.
    for (const [projectId, project] of PROJECTS) {
      const owner = project.tabs.find(t => findLeaf(t.root, paneId))
      if (!owner) continue
      const next = { ...owner, root: mapLeaf(owner.root, paneId, l => ({ ...l, ptyId, restored: undefined })) }
      PROJECTS.set(projectId, replaceTab(project, owner.id, next))
      emit()
      return
    }
    return
  }
  const next = { ...tab, root: mapLeaf(tab.root, paneId, l => ({ ...l, ptyId, restored: undefined })) }
  state = replaceTab(state, tab.id, next)
  emit()
}

/** Store a bounded display snapshot without notifying React subscribers. */
/**
 * What a plain shell showed before the app stopped, to print above its new
 * prompt. Null for a pane that hosted an agent (that one shows its
 * conversation instead) and for a full-screen program, whose drawing means
 * nothing without the program.
 */
export function screenBefore(paneId: string): { lines: string[]; at: number | null } | null {
  const leaf = state.tabs.map(tab => findLeaf(tab.root, paneId)).find(Boolean)
  const saved = leaf?.savedScreen
  if (!leaf || !saved || leaf.agent || leaf.agentCli || saved.buffer !== 'normal') return null
  const lines = (saved.ansiLines ?? saved.lines).slice()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  // Restarted twice: keep what came after the last mark, not a stack of marks.
  const mark = lines.findIndex(line => line.includes(BEFORE_MARK))
  const kept = mark >= 0 && mark < lines.length - 2 ? lines.slice(mark + 1) : lines
  return kept.some(line => line.trim() && !line.includes(BEFORE_MARK)) ? { lines: kept, at: saved.capturedAt ?? null } : null
}
export const BEFORE_MARK = 'new shell below'

export function updatePaneScreen(paneId: string, savedScreen: SavedTerminalScreen): void {
  const update = (source: TermPanesState): TermPanesState => {
    const tab = source.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (!tab) return source
    return replaceTab(source, tab.id, {
      ...tab,
      root: mapLeaf(tab.root, paneId, leaf => ({ ...leaf, savedScreen })),
    })
  }
  const before = state
  state = update(state)
  if (state !== before) {
    PROJECTS.set(activeProjectId, state)
    schedulePersist(SCREEN_PERSIST_MS)
    return
  }
  for (const [projectId, project] of PROJECTS) {
    if (projectId === activeProjectId) continue
    const next = update(project)
    if (next !== project) {
      PROJECTS.set(projectId, next)
      schedulePersist(SCREEN_PERSIST_MS)
      return
    }
  }
}

/** Record which agent CLI, if any, owns the foreground of a shell pane. */
export function setPaneAgentCli(paneId: string, agentCli: AgentCli | null): void {
  const update = (source: TermPanesState): TermPanesState => {
    const tab = source.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (!tab) return source
    const leaf = findLeaf(tab.root, paneId)!
    if ((leaf.agentCli ?? null) === agentCli) return source
    // 0.2.7: the agent left the foreground; whoever cares (the Todoist offer) hears once.
    if (leaf.agentCli && agentCli === null && !leaf.restored) {
      noteAgentSessionEnded({ paneId, cli: leaf.agentCli, sessionId: leaf.agentSessionId ?? null, cwd: leaf.cwd, reason: 'exited' })
    }
    return replaceTab(source, tab.id, {
      ...tab,
      // A session id belongs to the CLI that reported it.
      root: mapLeaf(tab.root, paneId, existing => ({ ...existing, agentCli: agentCli ?? undefined, agentSessionId: undefined })),
    })
  }
  const before = state
  state = update(state)
  if (state !== before) { emit(); return }
  for (const [projectId, project] of PROJECTS) {
    if (projectId === activeProjectId) continue
    const next = update(project)
    if (next !== project) { PROJECTS.set(projectId, next); schedulePersist(); return }
  }
}

/** Give one pane its own theme, or null to follow the app theme again. Saved with the layout. */
export function setPaneTheme(paneId: string, theme: string | null): void {
  const update = (source: TermPanesState): TermPanesState => {
    const tab = source.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (!tab) return source
    if ((findLeaf(tab.root, paneId)!.theme ?? null) === theme) return source
    return replaceTab(source, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, leaf => ({ ...leaf, theme: theme ?? undefined })) })
  }
  const before = state
  state = update(state)
  if (state !== before) { emit(); return }
  for (const [projectId, project] of PROJECTS) {
    if (projectId === activeProjectId) continue
    const next = update(project)
    if (next !== project) { PROJECTS.set(projectId, next); schedulePersist(); return }
  }
}

/** The theme a pane was given, or null when it follows the app. */
export function paneThemeId(paneId: string): string | null {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  return (tab ? findLeaf(tab.root, paneId)?.theme : undefined) ?? null
}

/** Closed panes give up their kept shells, including ones never shown this launch. */
/** The pane's shell was opened in another window. It is no longer this pane's to end. */
export function forgetPaneHostKey(paneId: string): void {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  if (tab) {
    state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, leaf => ({ ...leaf, hostKey: undefined })) })
    emit()
    return
  }
  // It may be in a workspace that is not shown right now.
  for (const [id, surface] of PROJECTS) {
    const holder = id === activeProjectId ? null : surface.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (!holder) continue
    PROJECTS.set(id, replaceTab(surface, holder.id, { ...holder, root: mapLeaf(holder.root, paneId, leaf => ({ ...leaf, hostKey: undefined })) }))
    schedulePersist()
    return
  }
}

function releaseHostKeys(leaves: Leaf[]): void {
  const keys = leaves.flatMap(leaf => leaf.hostKey ? [leaf.hostKey] : [])
  if (keys.length > 0) window.dispatchEvent(new CustomEvent('terminal:release-keys', { detail: { keys } }))
}

/**
 * The key under which this pane's shell is kept alive across app restarts, or
 * null when the user has not asked for that (or the pane is not in the tree).
 * A pane gets its key the first time its shell starts.
 */
export function paneHostKey(paneId: string): string | null {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  const leaf = tab ? findLeaf(tab.root, paneId) : null
  // The pre-workspace scratch surface is never saved, so its key would be lost.
  if (!tab || !leaf || leaf.agent || leaf.fileNav || leaf.browser || activeProjectId === BOOT_PROJECT) return null
  if (!shouldKeepTerminalsRunning()) {
    if (leaf.hostKey) {
      // The setting was turned off: this pane goes back to an ordinary shell.
      releaseHostKeys([leaf])
      state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, existing => ({ ...existing, hostKey: undefined })) })
      emit()
    }
    return null
  }
  if (leaf.hostKey) return leaf.hostKey
  const hostKey = crypto.randomUUID()
  state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, existing => ({ ...existing, hostKey })) })
  emit()
  // Saved before the shell exists: a key lost to a crash would leave a shell
  // running that no pane could ever find again.
  flushTermPanePersistence()
  return hostKey
}

/** Record the exact session an agent CLI is running in a shell pane. */
export function setPaneAgentSession(paneId: string, agentCli: AgentCli, sessionId: string): void {
  if (!isAgentSessionId(sessionId)) return
  const update = (source: TermPanesState): TermPanesState => {
    const tab = source.tabs.find(candidate => findLeaf(candidate.root, paneId))
    if (!tab) return source
    const leaf = findLeaf(tab.root, paneId)!
    if (leaf.agentCli === agentCli && leaf.agentSessionId === sessionId) return source
    return replaceTab(source, tab.id, {
      ...tab,
      root: mapLeaf(tab.root, paneId, existing => ({ ...existing, agentCli, agentSessionId: sessionId })),
    })
  }
  const before = state
  state = update(state)
  if (state !== before) { emit(); return }
  for (const [projectId, project] of PROJECTS) {
    if (projectId === activeProjectId) continue
    const next = update(project)
    if (next !== project) { PROJECTS.set(projectId, next); schedulePersist(); return }
  }
}

/** The command an explicit resume of this pane would run. */
export function paneResumeCommand(leaf: Pick<Leaf, 'agentCli' | 'agentSessionId'>): string | null {
  return leaf.agentCli ? agentResumeCommand(leaf.agentCli, leaf.agentSessionId) : null
}

const startupCommands = new Map<string, string>()
// Commands that are typed at the prompt but not submitted (no conversation to resume).
const typedOnlyStartups = new Set<string>()

/** The command a freshly started shell should run once, if the user asked for one. */
export function takePaneStartupCommand(paneId: string): string | null {
  const command = startupCommands.get(paneId) ?? null
  startupCommands.delete(paneId)
  typedOnlyStartups.delete(paneId)
  return command
}

/** Like `takePaneStartupCommand`, and says whether Enter may be pressed after typing it. */
export function takePaneStartup(paneId: string): { command: string; submit: boolean } | null {
  const submit = !typedOnlyStartups.has(paneId)
  const command = takePaneStartupCommand(paneId)
  return command ? { command, submit } : null
}

/**
 * Explicit user intent converts an inert restored pane into a new attachment
 * attempt. With `resumeAgentCli` the new shell also reopens the agent CLI that
 * was running there; that choice is part of the same explicit action.
 * `sessionId` names a conversation the pane did not record itself (one the
 * user was shown and chose to continue); `prompt` is the message they wrote.
 */
export function activateRestoredPane(paneId: string, options: { resumeAgentCli?: boolean; sessionId?: string; prompt?: string } = {}): void {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  if (!tab) return
  const leaf = findLeaf(tab.root, paneId)
  const sessionId = leaf?.agentSessionId ?? (isAgentSessionId(options.sessionId) ? options.sessionId : undefined)
  const resume = options.resumeAgentCli && leaf?.agentCli ? agentResumeCommand(leaf.agentCli, sessionId, undefined, options.prompt ?? null) : null
  if (resume) startupCommands.set(paneId, resume)
  state = replaceTab(state, tab.id, {
    ...tab,
    root: mapLeaf(tab.root, paneId, existing => ({ ...existing, restored: undefined, ...(resume && sessionId ? { agentSessionId: sessionId } : {}) })),
  })
  emit()
}

/** Session ids that panes in any workspace already claim, so a guess never picks one of them. */
export function claimedAgentSessions(): Set<string> {
  const claimed = new Set<string>()
  const collect = (source: TermPanesState) => {
    for (const tab of source.tabs) for (const leaf of leavesOf(tab.root)) if (leaf.agentSessionId) claimed.add(leaf.agentSessionId)
  }
  collect(state)
  for (const [projectId, project] of PROJECTS) if (projectId !== activeProjectId) collect(project)
  return claimed
}

/** Synchronous close/crash checkpoint; localStorage is the atomic browser-owned value. */
export function flushTermPanePersistence(): void {
  writePersistedProjects()
}

// ---- mutations ---------------------------------------------------------

/** Set the cwd used for freshly-spawned shells (from the active project). */
export function setDefaultCwd(cwd: string): void {
  // Only seed the very first leaf if it never got a cwd (app boot before
  // projects resolved). Existing shells are untouched — persistence.
  const tab = activeTab(state)
  const leaves = leavesOf(tab.root)
  if (leaves.length === 1 && leaves[0].ptyId === null && leaves[0].cwd === '') {
    const next = { ...tab, root: mapLeaf(tab.root, leaves[0].paneId, l => ({ ...l, cwd })) }
    state = replaceTab(state, tab.id, next)
    emit()
  }
  _lastCwd = cwd
}

let _lastCwd = ''
function spawnCwd(): string {
  const tab = activeTab(state)
  const active = findLeaf(tab.root, tab.activePaneId)
  return active?.cwd || _lastCwd || ''
}

/** The pane the user is currently in, in the active tab. */
export function activePaneId(): string {
  return activeTab(state).activePaneId
}

export function focusPane(paneId: string): void {
  const tab = activeTab(state)
  if (tab.activePaneId === paneId) return
  state = replaceTab(state, tab.id, { ...tab, activePaneId: paneId })
  emit()
}

/**
 * Code-mkv — set a split's `ratio` (fraction taken by child `a`), clamped so
 * neither half can be dragged to zero. Immutable: rebuilds the active tab's
 * tree via mapSplit, so the keyed wrappers survive (a ratio change is a style
 * change on a stable-keyed wrapper, never a tree-shape change — no remount).
 */
export function setRatio(splitId: string, ratio: number): void {
  const clamped = Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio))
  const tab = activeTab(state)
  const next = mapSplit(tab.root, splitId, s => (s.ratio === clamped ? s : { ...s, ratio: clamped }))
  if (next === tab.root) return
  state = replaceTab(state, tab.id, { ...tab, root: next })
  emit()
}

/** Split the active pane; new shell takes cwd of the active pane. */
export function splitActive(dir: SplitDir, cwd?: string): void {
  splitBeside(null, dir, cwd)
}

/**
 * Split `besidePaneId` (the active pane when null or not found). The new shell
 * becomes the active pane of that pane's tab.
 */
function splitBeside(besidePaneId: string | null, dir: SplitDir, cwd?: string): string {
  const holder = besidePaneId ? state.tabs.find(t => findLeaf(t.root, besidePaneId)) : undefined
  const tab = holder ?? activeTab(state)
  const targetId = holder && besidePaneId ? besidePaneId : tab.activePaneId
  const leaf = newLeaf(cwd || spawnCwd())
  const next: Tab = {
    ...tab,
    root: mapLeaf(tab.root, targetId, existing => ({
      kind: 'split',
      splitId: uid('split'),
      dir,
      ratio: 0.5,
      a: existing,
      b: leaf,
    })),
    activePaneId: leaf.paneId,
  }
  state = replaceTab(state, tab.id, next)
  emit()
  noteLayoutEvent('split')
  return leaf.paneId
}

// Below this an agent's screen wraps so much that it cannot be read (about 55 columns, 10 lines).
const MIN_BESIDE_WIDTH = 440
const MIN_BELOW_HEIGHT = 200

/** Where a new pane still has room next to a pane of this size: beside it, below it, or in a tab of its own. */
export function roomFor(size: { width: number; height: number } | null): SplitDir | 'tab' {
  // Not on screen: nothing to measure, so split as asked.
  if (!size || size.width <= 1 || size.height <= 1) return 'v'
  if (size.width / 2 >= MIN_BESIDE_WIDTH) return 'v'
  return size.height / 2 >= MIN_BELOW_HEIGHT ? 'h' : 'tab'
}

/**
 * A new pane the app places itself (an agent, a folder, a ticket's shell). The
 * Split commands do exactly what they say; this one looks for room first.
 */
function openWithRoom(besidePaneId: string | null, cwd?: string): string {
  const beside = besidePaneId ?? activeTab(state).activePaneId
  const element = typeof document === 'undefined' ? null : document.querySelector(`[data-pane-id="${CSS.escape(beside)}"]`)
  const place = roomFor(element?.getBoundingClientRect() ?? null)
  if (place !== 'tab') return splitBeside(besidePaneId, place, cwd)
  const from = findLeaf(activeTab(state).root, beside)
  newTab()
  const tab = activeTab(state)
  state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, tab.activePaneId, leaf => ({ ...leaf, cwd: cwd || from?.cwd || leaf.cwd })) })
  emit()
  return tab.activePaneId
}

/** Open a shell where there is room for it and run an agent CLI in it. Explicit intent only. */
export function launchInTerminalPane(command: string): void {
  startupCommands.set(openWithRoom(null), command)
}

/**
 * Open a split in `cwd` (a folder brought in from outside the app). With a
 * command it runs once the shell is ready; with `submit: false` it is only
 * typed, so the user presses Enter. With `besidePaneId` (a folder dropped on
 * that pane) the split opens next to it instead of the active pane. Explicit
 * user action only.
 */
export function openSplitInFolder(cwd: string, command?: string, submit = true, besidePaneId?: string): void {
  const paneId = openWithRoom(besidePaneId ?? null, cwd)
  if (!command) return
  startupCommands.set(paneId, command)
  if (!submit) typedOnlyStartups.add(paneId)
}

/**
 * 0.2.7: a plain shell for a ticket, beside the active pane, in `cwd` (the
 * ticket's worktree or the workspace folder), labelled with the ticket id.
 * A shell only: nothing is typed into it and no agent starts.
 */
export function openTicketTerminal(cwd: string, ticketId: string): string {
  const paneId = openWithRoom(null, cwd)
  const tab = state.tabs.find(t => findLeaf(t.root, paneId))
  if (tab) {
    state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, existing => ({ ...existing, ticket: ticketId.slice(0, 64) })) })
    emit()
  }
  return paneId
}

/**
 * Start a command for a piece of work from the Board, in `cwd`. Beside the
 * active pane while there is room, otherwise in a new tab, so handing over a
 * few tickets does not cut the panes into strips. Explicit user action only.
 */
export function launchWork(cwd: string, command: string, label: { cli: AgentCli; ticket?: string; task?: string }, workspaceId = activeProjectId): string {
  const about = {
    cwd, agentCli: label.cli,
    ...(label.ticket ? { ticket: label.ticket.slice(0, 64) } : {}),
    ...(label.task ? { task: label.task.slice(0, 160) } : {}),
  }
  if (workspaceId !== activeProjectId) {
    const elsewhere = PROJECTS.get(workspaceId)
    if (!elsewhere) throw new Error('its workspace was closed')
    // The user has moved on to another workspace. The work stays with its own
    // and starts when that one is shown again.
    const tab = makeInitialTab(cwd)
    const paneId = tab.activePaneId
    PROJECTS.set(workspaceId, { ...elsewhere, tabs: [...elsewhere.tabs, { ...tab, root: mapLeaf(tab.root, paneId, leaf => ({ ...leaf, ...about })) }], activeTabId: tab.id })
    startupCommands.set(paneId, command)
    schedulePersist()
    return paneId
  }
  let paneId: string
  if (leavesOf(activeTab(state).root).length >= 2) { newTab(); paneId = activeTab(state).activePaneId }
  else paneId = openWithRoom(null, cwd)
  const tab = activeTab(state)
  state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, existing => ({
    ...existing, ...about,
  })) })
  startupCommands.set(paneId, command)
  emit()
  return paneId
}

/**
 * RV2 — split the active pane and put a fresh AGENT leaf in the new half.
 * Mirrors splitActive exactly but (a) inserts an agent leaf and (b) takes cwd
 * from the caller (the picked project path) rather than spawnCwd(). Always a
 * vertical seam (side-by-side) so the agent gets readable width.
 */
export function spawnAgent(
  projectId: string,
  cwd: string,
  sessionId: string,
  permissionMode?: 'acceptEdits' | 'default' | 'plan',
): void {
  const tab = activeTab(state)
  const leaf = newAgentLeaf(cwd, projectId, sessionId, permissionMode)
  const next: Tab = {
    ...tab,
    root: mapLeaf(tab.root, tab.activePaneId, existing => ({
      kind: 'split',
      splitId: uid('split'),
      dir: 'v',
      ratio: 0.5,
      a: existing,
      b: leaf,
    })),
    activePaneId: leaf.paneId,
  }
  state = replaceTab(state, tab.id, next)
  emit()
}

/** RV3-B — split the active pane and mount a file-nav tree rooted at `rootPath`.
 *  Mirrors spawnAgent; no pty, no claude session. */
export function spawnFileNav(rootPath: string): void {
  const tab = activeTab(state)
  const leaf = newFileNavLeaf(rootPath)
  const next: Tab = {
    ...tab,
    root: mapLeaf(tab.root, tab.activePaneId, existing => ({
      kind: 'split',
      splitId: uid('split'),
      dir: 'v',
      ratio: 0.5,
      a: existing,
      b: leaf,
    })),
    activePaneId: leaf.paneId,
  }
  state = replaceTab(state, tab.id, next)
  emit()
}

/**
 * A typed address as a loadable URL: bare hosts get a scheme (http for local
 * addresses, https otherwise). Only http and https are ever loaded.
 */
export function normalizeBrowserUrl(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(text)
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`
  try {
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

/** Split the active pane and show a web page beside it. */
export function spawnBrowser(url: string): void {
  const tab = activeTab(state)
  const leaf: Leaf = { kind: 'leaf', paneId: uid('pane'), ptyId: null, cwd: spawnCwd(), browser: { url } }
  const next: Tab = {
    ...tab,
    root: mapLeaf(tab.root, tab.activePaneId, existing => ({
      kind: 'split',
      splitId: uid('split'),
      dir: 'v',
      ratio: 0.5,
      a: existing,
      b: leaf,
    })),
    activePaneId: leaf.paneId,
  }
  state = replaceTab(state, tab.id, next)
  emit()
}

function appendTabWith(leaf: Leaf): void {
  const tab: Tab = { id: uid('tab'), root: leaf, activePaneId: leaf.paneId }
  state = { ...state, tabs: [...state.tabs, tab], activeTabId: tab.id }
  emit()
}

/**
 * Open a page in its own new tab, leaving the pane being typed in untouched.
 * Returns false (and opens nothing) for anything but http and https.
 */
export function openUrlInBrowserTab(url: string): boolean {
  if (!isOpenableWebUrl(url)) return false
  const target = normalizeBrowserUrl(url)
  if (!target) return false
  appendTabWith({ kind: 'leaf', paneId: uid('pane'), ptyId: null, cwd: spawnCwd(), browser: { url: target } })
  return true
}

/** Open a folder in a file-navigation pane in its own new tab. */
export function spawnFileNavTab(rootPath: string): void {
  appendTabWith(newFileNavLeaf(rootPath))
}

/** True for an address on this machine: a dev server, a local preview. */
export function isLocalUrl(url: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

/**
 * Show a page in the active tab's browser pane, opening one beside the active
 * pane if the tab has none. Returns false for anything but http and https.
 */
export function showInBrowserPane(url: string): boolean {
  const target = normalizeBrowserUrl(url)
  if (!target) return false
  const existing = leavesOf(activeTab(state).root).find(leaf => leaf.browser)
  if (existing) setBrowserUrl(existing.paneId, target)
  else spawnBrowser(target)
  return true
}

/** Remember the address a browser pane is showing, so a restart reopens it. */
export function setBrowserUrl(paneId: string, url: string): void {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  if (!tab || findLeaf(tab.root, paneId)?.browser?.url === url) return
  state = replaceTab(state, tab.id, { ...tab, root: mapLeaf(tab.root, paneId, existing => existing.browser ? { ...existing, browser: { url } } : existing) })
  emit()
}

/** Open or reuse a read-only headless-agent split beside `parentPaneId`. Keeps focus on the parent pane. */
export function openHeadlessSplitBeside(parentPaneId: string, runId: string, provider: 'claude' | 'codex' | 'gemini'): string | null {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, parentPaneId))
  if (!tab) return null
  const existing = leavesOf(tab.root).find(l => l.headlessWatch?.parentPaneId === parentPaneId)
  if (existing) {
    const updated = replaceTab(state, tab.id, {
      ...tab,
      root: mapLeaf(tab.root, existing.paneId, leaf => ({ ...leaf, headlessWatch: { runId, provider, parentPaneId } })),
    })
    state = updated
    emit()
    return existing.paneId
  }
  const leaf: Leaf = {
    kind: 'leaf',
    paneId: uid('pane'),
    ptyId: null,
    cwd: findLeaf(tab.root, parentPaneId)?.cwd ?? spawnCwd(),
    headlessWatch: { runId, provider, parentPaneId },
  }
  const next: Tab = {
    ...tab,
    root: mapLeaf(tab.root, parentPaneId, target => ({
      kind: 'split',
      splitId: uid('split'),
      dir: 'v',
      ratio: 0.58,
      a: target,
      b: leaf,
    })),
  }
  state = replaceTab(state, tab.id, next)
  emit()
  return leaf.paneId
}

/** Close a specific non-PTY pane by id (used when floating/hiding a docked headless watcher). */
export function closePaneById(paneId: string): void {
  const tab = state.tabs.find(candidate => findLeaf(candidate.root, paneId))
  if (!tab) return
  noteClosingAgent(findLeaf(tab.root, paneId))
  if (_zoomed === paneId) toggleZoom()
  const newRoot = removeLeaf(tab.root, paneId)
  if (!newRoot) return
  const nextActive = tab.activePaneId === paneId ? (leavesOf(newRoot)[0]?.paneId ?? tab.activePaneId) : tab.activePaneId
  state = replaceTab(state, tab.id, { ...tab, root: newRoot, activePaneId: nextActive })
  emit()
}

/** Human-readable description of the currently focused pane for close confirmations. */
export function describeActivePane(): { paneId: string; summary: string } {
  const tab = activeTab(state)
  const leaf = findLeaf(tab.root, tab.activePaneId)
  if (!leaf) return { paneId: tab.activePaneId, summary: 'terminal pane' }
  const folder = leaf.cwd.split('/').filter(Boolean).pop() || leaf.cwd || 'workspace'
  if (leaf.headlessWatch) return { paneId: leaf.paneId, summary: `Headless ${leaf.headlessWatch.provider} watcher` }
  if (leaf.browser) return { paneId: leaf.paneId, summary: `Browser pane (${leaf.browser.url || 'blank'})` }
  if (leaf.fileNav) return { paneId: leaf.paneId, summary: `Files · ${folder}` }
  if (leaf.agent) return { paneId: leaf.paneId, summary: `Agent · ${leaf.agent.projectId}` }
  if (leaf.agentCli) return { paneId: leaf.paneId, summary: `${leaf.agentCli[0].toUpperCase()}${leaf.agentCli.slice(1)} in ${folder}` }
  return { paneId: leaf.paneId, summary: `Shell in ${folder}` }
}

/** A pane closed while its agent CLI still ran: that session ended too. */
function noteClosingAgent(leaf: Leaf | null | undefined): void {
  if (leaf?.agentCli && !leaf.restored) noteAgentSessionEnded({ paneId: leaf.paneId, cli: leaf.agentCli, sessionId: leaf.agentSessionId ?? null, cwd: leaf.cwd, reason: 'closed' })
}

/** Close the active pane. If it's the last pane in the tab, close the tab. */
export function closeActivePane(): { killPtyId: number | null; killBridgeId: string | null } {
  noteClosingAgent(findLeaf(activeTab(state).root, activeTab(state).activePaneId))
  const tab = activeTab(state)
  const leaf = findLeaf(tab.root, tab.activePaneId)
  const disposal = new CustomEvent('terminal:dispose', { cancelable: true, detail: { paneId: leaf?.paneId } })
  if (leaf) { window.dispatchEvent(disposal); releaseHostKeys([leaf]) }
  const killPtyId = disposal.defaultPrevented ? null : leaf?.ptyId ?? null
  // RV2 — an agent leaf has ptyId:null; the caller kills its claude session
  // via killBridgeId (claude_kill) instead of killing a pty.
  const killBridgeId = leaf?.agent?.bridgeId ?? null
  if (_zoomed === tab.activePaneId) toggleZoom()
  const newRoot = removeLeaf(tab.root, tab.activePaneId)

  if (newRoot === null) {
    // Last pane in this tab -> close the tab (unless it's the last tab).
    if (state.tabs.length === 1) {
      // Keep one empty leaf alive so the surface never goes blank.
      const fresh = makeInitialTab(_lastCwd)
      state = { ...state, tabs: [fresh], activeTabId: fresh.id }
    } else {
      const remaining = state.tabs.filter(t => t.id !== tab.id)
      state = { ...state, tabs: remaining, activeTabId: remaining[0].id }
    }
  } else {
    // Focus the first surviving leaf.
    const survivor = leavesOf(newRoot)[0]
    state = replaceTab(state, tab.id, { ...tab, root: newRoot, activePaneId: survivor.paneId })
  }
  emit()
  noteLayoutEvent('close')
  return { killPtyId, killBridgeId }
}

/** What unsplitToTabs took apart, so restoreSplit can put it back. */
interface UnsplitMemo { keptTabId: string; tabIds: string[]; root: Node }
let unsplitMemos: UnsplitMemo[] = []

/** Remove split geometry while retaining every pane and its live resource. */
export function unsplitToTabs(): void {
  const tab = activeTab(state)
  const leaves = leavesOf(tab.root)
  if (leaves.length < 2) return
  const selected = leaves.find(l => l.paneId === tab.activePaneId)!
  const kept = { ...tab, root: selected }
  const others = leaves.filter(l => l !== selected).map(root => ({ id: uid('tab'), root, activePaneId: root.paneId }))
  unsplitMemos = [...unsplitMemos.filter(m => m.keptTabId !== tab.id), { keptTabId: tab.id, tabIds: others.map(t => t.id), root: tab.root }]
  state = { ...state, tabs: state.tabs.flatMap(t => t.id === tab.id ? [kept, ...others] : [t]) }
  if (_zoomed) toggleZoom()
  emit()
}

/** The memo that applies to the active tab, if its tabs still exist. */
function activeUnsplitMemo(): UnsplitMemo | undefined {
  const id = state.activeTabId
  return unsplitMemos.find(m => m.keptTabId === id || m.tabIds.includes(id))
    ?? unsplitMemos.find(m => state.tabs.some(t => t.id === m.keptTabId))
}

/** True when restoreSplit has a layout to bring back. */
export function canRestoreSplit(): boolean {
  const memo = activeUnsplitMemo()
  if (!memo) return false
  const kept = state.tabs.find(t => t.id === memo.keptTabId)
  return !!kept && kept.root.kind === 'leaf' && memo.tabIds.some(id => state.tabs.find(t => t.id === id)?.root.kind === 'leaf')
}

/**
 * Undo unsplitToTabs: the earlier tree and ratios return, built from the
 * live leaf objects so no pane id (and so no terminal session) changes.
 * Panes closed since are dropped; tabs that were split or renamed since are
 * left alone. Returns false when nothing could be restored.
 */
export function restoreSplit(): boolean {
  const memo = activeUnsplitMemo()
  if (!memo || !canRestoreSplit()) return false
  const kept = state.tabs.find(t => t.id === memo.keptTabId)!
  const pool = new Map<string, Leaf>()
  const merged = new Set<string>()
  for (const id of memo.tabIds) {
    const t = state.tabs.find(candidate => candidate.id === id)
    if (t && t.root.kind === 'leaf') { pool.set(t.root.paneId, t.root); merged.add(t.id) }
  }
  pool.set((kept.root as Leaf).paneId, kept.root as Leaf)
  const build = (node: Node): Node | null => {
    if (node.kind === 'leaf') return pool.get(node.paneId) ?? null
    const a = build(node.a)
    const b = build(node.b)
    if (a && b) return { ...node, a, b }
    return a ?? b
  }
  const root = build(memo.root)
  if (!root || root.kind === 'leaf') return false
  const activeLeaf = state.tabs.find(t => t.id === state.activeTabId)?.root
  const focus = activeLeaf && activeLeaf.kind === 'leaf' && pool.has(activeLeaf.paneId) ? activeLeaf.paneId : (kept.root as Leaf).paneId
  unsplitMemos = unsplitMemos.filter(m => m !== memo)
  state = {
    ...state,
    tabs: state.tabs.filter(t => !merged.has(t.id)).map(t => (t.id === kept.id ? { ...t, root, activePaneId: focus } : t)),
    activeTabId: kept.id,
  }
  if (_zoomed) toggleZoom()
  emit()
  return true
}

/** Put every terminal tab back side by side; the reverse of unsplitToTabs. */
export function joinTabs(): void {
  if (state.tabs.length < 2) return
  const current = activeTab(state)
  const build = (nodes: Node[]): Node => {
    if (nodes.length === 1) return nodes[0]
    const middle = Math.ceil(nodes.length / 2)
    return { kind: 'split', splitId: uid('split'), dir: 'v', ratio: middle / nodes.length, a: build(nodes.slice(0, middle)), b: build(nodes.slice(middle)) }
  }
  const joined: Tab = { ...current, root: build(state.tabs.map(tab => tab.root)) }
  state = { ...state, tabs: [joined], activeTabId: joined.id }
  if (_zoomed) toggleZoom()
  emit()
}

export function newTab(): void {
  const tab = makeInitialTab(spawnCwd())
  state = { ...state, tabs: [...state.tabs, tab], activeTabId: tab.id }
  emit()
}

export function switchTab(index: number): void {
  const tab = state.tabs[index]
  if (!tab || tab.id === state.activeTabId) return
  state = { ...state, activeTabId: tab.id }
  emit()
}

/** Stable terminal-tab reorder. The tab objects (and every pane identity
 * inside them) are retained; only their array position changes. */
export function reorderTab(fromIndex: number, toIndex: number): void {
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= state.tabs.length || toIndex >= state.tabs.length || fromIndex === toIndex) return
  const tabs = state.tabs.slice()
  const [moved] = tabs.splice(fromIndex, 1)
  tabs.splice(toIndex, 0, moved)
  state = { ...state, tabs }
  emit()
}

export function moveActiveTab(delta: -1 | 1): void {
  const index = state.tabs.findIndex(tab => tab.id === state.activeTabId)
  reorderTab(index, index + delta)
}

export function terminalTabIds(): string[] {
  return state.tabs.map(tab => tab.id)
}

export function activeTerminalTabId(): string {
  return state.activeTabId
}

export function cycleTab(delta: number): void {
  if (state.tabs.length < 2) return
  const idx = state.tabs.findIndex(t => t.id === state.activeTabId)
  const next = state.tabs[(idx + delta + state.tabs.length) % state.tabs.length]
  state = { ...state, activeTabId: next.id }
  emit()
}

// ---- directional focus move (C-w h/j/k/l) ------------------------------
//
// Geometry-free heuristic that matches how humans read a split tree: walk
// from the active leaf up to the first ancestor split whose orientation
// matches the requested direction and where the active pane sits on the
// "from" side; then descend into the sibling picking the nearest edge.

interface Rect { x: number; y: number; w: number; h: number }

/** Compute normalized rects (0..1) for every leaf in the tree. */
function layout(node: Node, rect: Rect, out: Map<string, Rect>): void {
  if (node.kind === 'leaf') {
    out.set(node.paneId, rect)
    return
  }
  if (node.dir === 'v') {
    // vertical seam -> side by side (left|right)
    const wa = rect.w * node.ratio
    layout(node.a, { ...rect, w: wa }, out)
    layout(node.b, { x: rect.x + wa, y: rect.y, w: rect.w - wa, h: rect.h }, out)
  } else {
    // horizontal seam -> stacked (top/bottom)
    const ha = rect.h * node.ratio
    layout(node.a, { ...rect, h: ha }, out)
    layout(node.b, { x: rect.x, y: rect.y + ha, w: rect.w, h: rect.h - ha }, out)
  }
}

export function moveFocus(dir: 'h' | 'j' | 'k' | 'l'): void {
  const tab = activeTab(state)
  const rects = new Map<string, Rect>()
  layout(tab.root, { x: 0, y: 0, w: 1, h: 1 }, rects)
  const cur = rects.get(tab.activePaneId)
  if (!cur) return
  const cx = cur.x + cur.w / 2
  const cy = cur.y + cur.h / 2

  let best: { paneId: string; d: number } | null = null
  for (const [paneId, r] of rects) {
    if (paneId === tab.activePaneId) continue
    const rx = r.x + r.w / 2
    const ry = r.y + r.h / 2
    // Must lie in the requested direction.
    const inDir =
      (dir === 'h' && rx < cx) ||
      (dir === 'l' && rx > cx) ||
      (dir === 'k' && ry < cy) ||
      (dir === 'j' && ry > cy)
    if (!inDir) continue
    // Distance: primary axis + small penalty on the cross axis.
    const primary = dir === 'h' || dir === 'l' ? Math.abs(rx - cx) : Math.abs(ry - cy)
    const cross = dir === 'h' || dir === 'l' ? Math.abs(ry - cy) : Math.abs(rx - cx)
    const d = primary + cross * 0.5
    if (!best || d < best.d) best = { paneId, d }
  }
  if (best) focusPane(best.paneId)
}

/**
 * Focus the geometrically adjacent pane in a user-facing direction. The
 * existing moveFocus helper owns the tree geometry and distance heuristic;
 * this named adapter keeps keyboard/command callers independent of vim's
 * h/j/k/l vocabulary.
 */
export function focusPaneDirection(direction: PaneDirection): void {
  const vimDirection: Record<PaneDirection, 'h' | 'j' | 'k' | 'l'> = {
    left: 'h',
    right: 'l',
    up: 'k',
    down: 'j',
  }
  const before = activeTab(state).activePaneId
  moveFocus(vimDirection[direction])
  // Directional shortcuts are application-level focus commands. Once a
  // neighboring pane is selected, enter its input mode so Terminal's
  // pane-owned effect focuses the retained xterm session (or ClaudeChat's
  // scoped input) instead of leaving only the highlight on the old cursor.
  if (activeTab(state).activePaneId !== before) setInsert(true)
}

function splitMatchesDirection(split: Split, direction: PaneDirection): boolean {
  return (direction === 'left' || direction === 'right') ? split.dir === 'v' : split.dir === 'h'
}

/** Return the nearest ancestor split whose seam runs along the requested axis. */
function nearestResizeSplit(node: Node, paneId: string, direction: PaneDirection): Split | null {
  if (node.kind === 'leaf') return null
  const inA = findLeaf(node.a, paneId) !== null
  const inB = findLeaf(node.b, paneId) !== null
  if (!inA && !inB) return null
  const child = inA ? node.a : node.b
  const nested = nearestResizeSplit(child, paneId, direction)
  return nested ?? (splitMatchesDirection(node, direction) ? node : null)
}

/**
 * Move the active split seam by one small step. Left/up move the seam toward
 * the origin (decreasing child-a's ratio); right/down move it away. The
 * nearest matching ancestor is used, so nested splits resize where the active
 * pane is actually tiled while unrelated cross-axis ancestors are skipped.
 */
export function resizePane(direction: PaneDirection): void {
  const tab = activeTab(state)
  const split = nearestResizeSplit(tab.root, tab.activePaneId, direction)
  if (!split) return
  const delta = direction === 'left' || direction === 'up' ? -RESIZE_STEP : RESIZE_STEP
  setRatio(split.splitId, split.ratio + delta)
}

/** Give every pane of the tab the same share: a split's ratio follows how many panes each side holds. */
export function equalizeSplits(): void {
  const tab = activeTab(state)
  // Only panes tiled along the same axis share it; a stack inside a row counts as one column.
  const span = (node: Node, dir: SplitDir): number => node.kind === 'split' && node.dir === dir ? span(node.a, dir) + span(node.b, dir) : 1
  const even = (node: Node): Node => {
    if (node.kind === 'leaf') return node
    const a = span(node.a, node.dir)
    return { ...node, ratio: a / (a + span(node.b, node.dir)), a: even(node.a), b: even(node.b) }
  }
  if (tab.root.kind === 'leaf') return
  state = replaceTab(state, tab.id, { ...tab, root: even(tab.root) })
  emit()
}

/** The split that directly holds a pane. */
function parentSplit(node: Node, paneId: string): Split | null {
  if (node.kind === 'leaf') return null
  if ([node.a, node.b].some(child => child.kind === 'leaf' && child.paneId === paneId)) return node
  return parentSplit(node.a, paneId) ?? parentSplit(node.b, paneId)
}

/** Turn the split around the active pane: side by side becomes stacked, and back. */
export function rotateSplit(): void {
  const tab = activeTab(state)
  const split = parentSplit(tab.root, tab.activePaneId)
  if (!split) return
  state = replaceTab(state, tab.id, { ...tab, root: mapSplit(tab.root, split.splitId, s => ({ ...s, dir: s.dir === 'h' ? 'v' : 'h' })) })
  emit()
}

/** Exchange two panes of the visible tab. Their shells keep running: only the leaves change places. */
export function swapPanes(firstId: string, secondId: string): boolean {
  const tab = activeTab(state)
  const first = findLeaf(tab.root, firstId)
  const second = findLeaf(tab.root, secondId)
  if (!first || !second || first === second) return false
  const swap = (node: Node): Node => {
    if (node.kind === 'leaf') return node === first ? second : node === second ? first : node
    return { ...node, a: swap(node.a), b: swap(node.b) }
  }
  state = replaceTab(state, tab.id, { ...tab, root: swap(tab.root) })
  emit()
  return true
}

/** Lift a pane out of its split into a tab of its own, right after the current one. */
export function movePaneToNewTab(paneId: string): boolean {
  const tab = state.tabs.find(t => findLeaf(t.root, paneId))
  if (!tab || tab.root.kind === 'leaf') return false
  const leaf = findLeaf(tab.root, paneId)!
  const rest = removeLeaf(tab.root, paneId)!
  const moved: Tab = { id: uid('tab'), root: leaf, activePaneId: paneId }
  const kept: Tab = { ...tab, root: rest, activePaneId: tab.activePaneId === paneId ? leavesOf(rest)[0].paneId : tab.activePaneId }
  state = { ...state, tabs: state.tabs.flatMap(t => t.id === tab.id ? [kept, moved] : [t]), activeTabId: moved.id }
  emit()
  return true
}

/** Alt-Tab for panes: the one that was active before this one, in this workspace. */
export function focusLastPane(): boolean {
  const target = lastPane.get(activeProjectId) ?? null
  const tab = target ? state.tabs.find(t => findLeaf(t.root, target)) : undefined
  if (!target || !tab) return false
  state = { ...replaceTab(state, tab.id, { ...tab, activePaneId: target }), activeTabId: tab.id }
  emit()
  return true
}

/** C-w w — cycle to the next leaf in reading order. */
export function cyclePane(): void {
  const tab = activeTab(state)
  const leaves = leavesOf(tab.root)
  if (leaves.length < 2) return
  const idx = leaves.findIndex(l => l.paneId === tab.activePaneId)
  const next = leaves[(idx + 1) % leaves.length]
  focusPane(next.paneId)
}

// ---- zoom --------------------------------------------------------------

export function subscribeZoom(l: () => void): () => void {
  zoomListeners.add(l)
  return () => zoomListeners.delete(l)
}
export function getZoom(): string | null {
  return _zoomed
}
export function toggleZoom(): void {
  const tab = activeTab(state)
  _zoomed = _zoomed ? null : tab.activePaneId
  zoomListeners.forEach(l => l())
}
export function useZoom(): string | null {
  return useSyncExternalStore(subscribeZoom, getZoom, getZoom)
}

// ---- insert vs pane-op mode -------------------------------------------

/**
 * Hand the keyboard to the active pane when it is a plain shell. Agent and
 * file panes own their focus: forcing insert there has no focused input.
 */
export function typeIntoActiveShell(): void {
  const tab = activeTab(state)
  const leaf = findLeaf(tab.root, tab.activePaneId)
  if (leaf && !leaf.agent && !leaf.fileNav && !leaf.browser) setInsert(true)
}

export function activeTerminalPaneId(): string {
  return activeTab(state).activePaneId
}

export function setInsert(b: boolean): void {
  if (state.insert === b) return
  state = { ...state, insert: b }
  emit()
}

/** Every pane of the visible workspace with its 1-based tab number, for workspace-wide search. */
/** The workspace whose panes are shown now. */
export function shownWorkspace(): string {
  return activeProjectId
}

export function workspaceLeaves(): Array<{ tabNumber: number; leaf: Leaf }> {
  return state.tabs.flatMap((tab, index) => leavesOf(tab.root).map(leaf => ({ tabNumber: index + 1, leaf })))
}
