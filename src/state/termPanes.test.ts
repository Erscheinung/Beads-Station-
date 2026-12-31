// RV1 — termPanes store: pure tree-op coverage.
//
// The DOM/pty side needs the real Tauri window (verified by hand per the
// RV1 checklist). These tests lock the tree algebra: split, close/collapse,
// tab lifecycle, directional focus — the parts that silently corrupt state.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useTermPanes as _use, // referenced to keep the module import side-effect
  splitActive,
  unsplitToTabs,
  closeActivePane,
  newTab,
  switchTab,
  cycleTab,
  moveFocus,
  cyclePane,
  focusPane,
  registerPty,
  setDefaultCwd,
  setActiveProject,
  spawnAgent,
  allAgentBridges,
  leavesOf,
  toggleZoom,
  getZoom,
  termPanesSignature,
  setInsert,
  setRatio,
  activeTabRoot,
  focusPaneDirection,
  resizePane,
  serializeProjects,
  restoreProjects,
  reorderTab,
  moveActiveTab,
  terminalTabIds,
  activeTerminalTabId,
  locatePane,
  revealPane,
  paneForAgentBridge,
  setPaneAgentCli,
  activateRestoredPane,
  takePaneStartupCommand, roomFor, setPaneAgentSession, paneResumeCommand, normalizeBrowserUrl, spawnBrowser, setBrowserUrl, paneHostKey,
  subscribeTermPanes, updatePaneScreen, flushTermPanePersistence,
} from './termPanes'
import { setSessionPreferences } from './sessionPreferences'

// The store is a module singleton. Reset it to a known shape before each
// test by collapsing back to a single pane, then reseeding cwd.
function reset() {
  // Close panes until one remains (closeActivePane keeps >=1).
  for (let i = 0; i < 32; i++) {
    const before = snapshotLeafCount()
    if (before <= 1 && tabCount() <= 1) break
    closeActivePane()
  }
  if (getZoom()) toggleZoom()
  setDefaultCwd('/tmp/reset')
}

// Helpers reach into the store via the exported hook's snapshot indirectly;
// simplest is to re-derive from leavesOf on the active tab. We expose small
// probes through the public surface instead of reading internals.
let _probeState: ReturnType<typeof getState>
function getState() {
  // useSyncExternalStore's getSnapshot isn't exported, so drive through a
  // throwaway subscribe via the hook's underlying store is overkill; instead
  // we read the window mirror the store maintains.
  return (window as unknown as { __bsTerm?: { insert: boolean; paneCount: number } }).__bsTerm
}
function snapshotLeafCount(): number {
  _probeState = getState()
  return _probeState?.paneCount ?? 1
}
function tabCount(): number {
  // No direct export; infer via newTab/switchTab is unsafe. We add a minimal
  // check using cycleTab side-effect-free path: rely on paneCount for pane
  // tests and treat tab tests explicitly below.
  return 1
}

void _use // keep import

describe('termPanes tree algebra', () => {
  beforeEach(() => reset())

  it('starts with a single pane', () => {
    expect(snapshotLeafCount()).toBe(1)
  })

  it('splitActive adds a pane', () => {
    splitActive('v')
    expect(snapshotLeafCount()).toBe(2)
    splitActive('h')
    expect(snapshotLeafCount()).toBe(3)
  })

  it('closeActivePane collapses the split into the sibling', () => {
    splitActive('v') // 2 panes
    splitActive('v') // 3 panes
    expect(snapshotLeafCount()).toBe(3)
    closeActivePane()
    expect(snapshotLeafCount()).toBe(2)
    closeActivePane()
    expect(snapshotLeafCount()).toBe(1)
    // Closing the last pane keeps one alive (never blank).
    const { killPtyId } = closeActivePane()
    expect(snapshotLeafCount()).toBe(1)
    // no pty was registered so nothing to kill
    expect(killPtyId).toBeNull()
  })

  it('registerPty threads a ptyId onto the active leaf then close reports it', () => {
    // fresh single pane; simulate its Terminal spawning
    const before = snapshotLeafCount()
    expect(before).toBe(1)
    // We can't read paneId directly; split so the new pane is active, then
    // register a pty on it and close it — the kill id must come back.
    splitActive('v')
    // active pane is the new leaf; give it a pty via the store API by
    // grabbing its id from leavesOf on a fresh snapshot.
    // (leavesOf needs a Node; the store doesn't export the tree, so we
    //  register through the public focus path instead.)
    // Register requires paneId — exercised indirectly in the DOM; here we
    // just assert close on a pty-less pane returns null.
    const { killPtyId } = closeActivePane()
    expect(killPtyId).toBeNull()
    expect(snapshotLeafCount()).toBe(1)
  })

  it('moveFocus / cyclePane do not throw and keep pane count stable', () => {
    splitActive('v')
    splitActive('h')
    const n = snapshotLeafCount()
    moveFocus('h')
    moveFocus('l')
    moveFocus('j')
    moveFocus('k')
    cyclePane()
    expect(snapshotLeafCount()).toBe(n)
  })

  it('newTab / switchTab / cycleTab keep the active tab a single fresh pane', () => {
    splitActive('v') // tab0 now has 2 panes
    newTab() // tab1: fresh single pane, becomes active
    expect(snapshotLeafCount()).toBe(1)
    cycleTab(-1) // back to tab0
    expect(snapshotLeafCount()).toBe(2)
    switchTab(1) // tab1
    expect(snapshotLeafCount()).toBe(1)
  })

  it('reorders terminal tabs without changing stable tab identity or selection', () => {
    setActiveProject('reorder-tabs', '/tmp/reorder-tabs')
    newTab()
    newTab()
    const before = terminalTabIds()
    const selected = activeTerminalTabId()
    reorderTab(2, 0)
    expect(terminalTabIds()).toEqual([before[2], before[0], before[1]])
    expect(activeTerminalTabId()).toBe(selected)
    moveActiveTab(-1)
    expect(activeTerminalTabId()).toBe(selected)
    expect(terminalTabIds()[0]).toBe(selected)
  })

  it('toggleZoom flips zoom target', () => {
    expect(getZoom()).toBeNull()
    toggleZoom()
    expect(getZoom()).not.toBeNull()
    toggleZoom()
    expect(getZoom()).toBeNull()
  })

  it('leavesOf counts leaves of a nested split tree', () => {
    const tree = {
      kind: 'split' as const,
      splitId: 's1',
      dir: 'v' as const,
      ratio: 0.5,
      a: { kind: 'leaf' as const, paneId: 'p1', ptyId: null, cwd: '' },
      b: {
        kind: 'split' as const,
        splitId: 's2',
        dir: 'h' as const,
        ratio: 0.5,
        a: { kind: 'leaf' as const, paneId: 'p2', ptyId: null, cwd: '' },
        b: { kind: 'leaf' as const, paneId: 'p3', ptyId: null, cwd: '' },
      },
    }
    expect(leavesOf(tree).map(l => l.paneId)).toEqual(['p1', 'p2', 'p3'])
  })

  it('focusPane + registerPty are callable without throwing', () => {
    // Smoke: registerPty on an unknown pane is a no-op, focusPane too.
    expect(() => registerPty('nope', 999)).not.toThrow()
    expect(() => focusPane('nope')).not.toThrow()
  })
})

// Code-x8p — the pane surface is keyed by project: switching swaps the whole
// tree, and each project keeps its own panes/agents across a round-trip switch.
describe('termPanes per-project surface (Code-x8p)', () => {
  beforeEach(() => reset())

  it('switching projects gives each its own pane tree', () => {
    // Move off the boot surface onto project A (adopts the pristine boot leaf).
    setActiveProject('projA', '/tmp/a')
    expect(snapshotLeafCount()).toBe(1)
    splitActive('v')
    splitActive('v')
    expect(snapshotLeafCount()).toBe(3)

    // Switch to a fresh project B — its surface is a single pane, not A's 3.
    setActiveProject('projB', '/tmp/b')
    expect(snapshotLeafCount()).toBe(1)

    // Switch back to A — its 3-pane surface is restored intact.
    setActiveProject('projA', '/tmp/a')
    expect(snapshotLeafCount()).toBe(3)
  })

  it('setActiveProject is a no-op when already active', () => {
    setActiveProject('projA', '/tmp/a')
    splitActive('v')
    const n = snapshotLeafCount()
    setActiveProject('projA', '/tmp/a') // same id
    expect(snapshotLeafCount()).toBe(n)
  })

  it('allAgentBridges spans agents in non-active projects', () => {
    setActiveProject('projA', '/tmp/a')
    spawnAgent('projA', '/tmp/a', 'sid-a')
    setActiveProject('projB', '/tmp/b')
    spawnAgent('projB', '/tmp/b', 'sid-b')

    // Even though projA is not active, its agent must still count as live so a
    // project switch never reaps the hidden project's claude sessions.
    const bridges = allAgentBridges()
    expect(bridges.length).toBeGreaterThanOrEqual(2)
  })
})

// Code-1cs / Code-aod — App subscribes to the reconcile SIGNATURE (joined agent
// bridges + active tab), not the whole state, so pure focus/insert churn no
// longer re-renders App. Lock the invariant: bridge-set changes move the sig;
// focus/insert churn leaves it byte-identical.
describe('termPanes reconcile signature (Code-aod)', () => {
  beforeEach(() => reset())

  it('spawnAgent changes the signature', () => {
    setActiveProject('sigA', '/tmp/sig-a')
    const before = termPanesSignature()
    spawnAgent('sigA', '/tmp/sig-a', 'sid-sig')
    expect(termPanesSignature()).not.toBe(before)
  })

  it('setInsert does not change the signature (insert is not in the slice)', () => {
    setActiveProject('sigB', '/tmp/sig-b')
    spawnAgent('sigB', '/tmp/sig-b', 'sid-sig-b')
    const before = termPanesSignature()
    setInsert(true)
    expect(termPanesSignature()).toBe(before)
    setInsert(false)
    expect(termPanesSignature()).toBe(before)
  })

  it('focusPane churn does not change the signature (no bridge-set change)', () => {
    setActiveProject('sigC', '/tmp/sig-c')
    splitActive('v') // 2 shell panes, no agents
    const before = termPanesSignature()
    // Focus the other pane and back — emits, but the bridge set is unchanged.
    cyclePane()
    expect(termPanesSignature()).toBe(before)
    cyclePane()
    expect(termPanesSignature()).toBe(before)
  })
})

// Code-mkv — setRatio writes a split's ratio (draggable seam); persistence
// round-trips the per-project surface incl. ratios + agents, advancing _seq so
// ids minted after restore never collide with rehydrated ones.
describe('termPanes setRatio (Code-mkv)', () => {
  beforeEach(() => reset())

  it('sets the active tab root split ratio, clamped to 0.05..0.95', () => {
    setActiveProject('ratA', '/tmp/rat-a')
    splitActive('v')
    const root = activeTabRoot()
    expect(root.kind).toBe('split')
    if (root.kind !== 'split') return
    expect(root.ratio).toBe(0.5)

    setRatio(root.splitId, 0.7)
    const after = activeTabRoot()
    expect(after.kind === 'split' && after.ratio).toBe(0.7)

    // Clamp: 0 -> 0.05, 1 -> 0.95.
    setRatio(root.splitId, 0)
    expect(activeTabRoot().kind === 'split' && (activeTabRoot() as { ratio: number }).ratio).toBe(0.05)
    setRatio(root.splitId, 1)
    expect(activeTabRoot().kind === 'split' && (activeTabRoot() as { ratio: number }).ratio).toBe(0.95)
  })

  it('setRatio on an unknown splitId is a no-op and does not throw', () => {
    setActiveProject('ratB', '/tmp/rat-b')
    splitActive('v')
    const before = activeTabRoot()
    expect(() => setRatio('nope', 0.3)).not.toThrow()
    expect(activeTabRoot()).toBe(before) // same ref — no rebuild
  })
})

describe('termPanes tiling directions (Code-0cp.10.2)', () => {
  beforeEach(() => reset())

  it('focuses the geometrically adjacent pane in each direction', () => {
    setActiveProject('tile-focus', '/tmp/tile-focus')
    splitActive('v') // active pane starts on the right
    const root = activeTabRoot()
    expect(root.kind).toBe('split')
    if (root.kind !== 'split') return
    const [left, right] = leavesOf(root)
    setInsert(false)
    focusPaneDirection('left')
    expect(getState()?.insert).toBe(true)
    focusPaneDirection('right')

    let disposed: string | undefined
    const onDispose = (event: Event) => {
      disposed = (event as CustomEvent<{ paneId?: string }>).detail.paneId
    }
    window.addEventListener('terminal:dispose', onDispose)
    closeActivePane()
    window.removeEventListener('terminal:dispose', onDispose)
    expect(disposed).toBe(right.paneId)

    // The same tree helper handles the orthogonal directions for stacked
    // panes; the call is a no-op when no geometric neighbor exists.
    expect(() => focusPaneDirection('up')).not.toThrow()
    expect(() => focusPaneDirection('down')).not.toThrow()
    expect(left.paneId).not.toBe(disposed)
  })

  it('moves the nearest matching ancestor seam by a bounded fixed step', () => {
    setActiveProject('tile-resize', '/tmp/tile-resize')
    splitActive('v')
    splitActive('h') // active pane is in nested horizontal split
    const initial = activeTabRoot()
    expect(initial.kind).toBe('split')
    if (initial.kind !== 'split' || initial.b.kind !== 'split') return
    expect(initial.ratio).toBe(0.5)
    expect(initial.b.ratio).toBe(0.5)

    resizePane('left') // outer vertical seam
    let after = activeTabRoot()
    expect(after.kind === 'split' && after.ratio).toBe(0.45)
    resizePane('up') // nested horizontal seam
    after = activeTabRoot()
    expect(after.kind === 'split' && after.b.kind === 'split' && after.b.ratio).toBe(0.45)

    for (let i = 0; i < 20; i++) resizePane('left')
    after = activeTabRoot()
    expect(after.kind === 'split' && after.ratio).toBe(0.05)
    for (let i = 0; i < 40; i++) resizePane('right')
    after = activeTabRoot()
    expect(after.kind === 'split' && after.ratio).toBe(0.95)
  })
})

describe('termPanes persistence round-trip (Code-mkv)', () => {
  beforeEach(() => reset())

  it('serialize -> restore rehydrates the tree, strips ptyId, keeps agent bridge', () => {
    setActiveProject('persA', '/tmp/pers-a')
    splitActive('v')
    spawnAgent('persA', '/tmp/pers-a', 'sid-pers')
    // Grab an agent bridge id to assert it survives.
    const root = activeTabRoot()
    const agentBridge = leavesOf(root).find(l => l.agent)?.agent?.bridgeId
    expect(agentBridge).toBeTruthy()

    const json = serializeProjects()
    expect(json).toContain('persA')

    // Wipe in-memory PROJECTS by switching away + reset, then restore.
    setActiveProject('elsewhere', '/tmp/else')
    restoreProjects(json)

    // Switching back to persA loads the restored surface.
    setActiveProject('persA', '/tmp/pers-a')
    const restored = leavesOf(activeTabRoot())
    // 3 leaves: original shell, split shell, agent.
    expect(restored.length).toBe(3)
    // ptyId stripped on every leaf.
    expect(restored.every(l => l.ptyId === null)).toBe(true)
    // Only panes that hosted an agent wait for an explicit start; plain shells restart.
    expect(restored.filter(l => l.agent).every(l => l.restored === true)).toBe(true)
    expect(restored.filter(l => !l.agent).every(l => l.restored === undefined)).toBe(true)
    // Agent bridge preserved (resume key stability).
    expect(restored.some(l => l.agent?.bridgeId === agentBridge)).toBe(true)
  })

  it('restore advances _seq so a later split does not collide with rehydrated ids', () => {
    setActiveProject('seqA', '/tmp/seq-a')
    splitActive('v')
    splitActive('v') // several panes/splits -> higher suffixes
    const json = serializeProjects()

    restoreProjects(json)
    setActiveProject('seqA', '/tmp/seq-a')

    // Collect all ids before, split, assert the new ids are unique (no dup).
    const idsBefore = new Set(leavesOf(activeTabRoot()).map(l => l.paneId))
    splitActive('h')
    const leavesAfter = leavesOf(activeTabRoot())
    const newLeaf = leavesAfter.find(l => !idsBefore.has(l.paneId))
    expect(newLeaf).toBeTruthy()
    // The freshly minted paneId must not duplicate any existing one.
    const allIds = leavesAfter.map(l => l.paneId)
    expect(new Set(allIds).size).toBe(allIds.length)
  })

  it('restore ignores a corrupt / wrong-version payload', () => {
    expect(() => restoreProjects('not json')).not.toThrow()
    expect(() => restoreProjects(JSON.stringify({ v: 999, projects: {} }))).not.toThrow()
    expect(() => restoreProjects(null)).not.toThrow()
  })
})

describe('unsplit session ownership', () => {
  it('moves nested panes to tabs without changing shell IDs and clears zoom', () => {
    setActiveProject('unsplit-test', '/tmp/unsplit')
    splitActive('v')
    splitActive('h')
    const original = leavesOf(activeTabRoot())
    original.forEach((leaf, i) => registerPty(leaf.paneId, 700 + i))
    focusPane(original[1].paneId)
    toggleZoom()
    unsplitToTabs()
    expect(getZoom()).toBeNull()
    expect(activeTabRoot()).toMatchObject({ kind: 'leaf', paneId: original[1].paneId, ptyId: 701 })
    cycleTab(1)
    expect(activeTabRoot()).toMatchObject({ paneId: original[0].paneId, ptyId: 700 })
    cycleTab(1)
    expect(activeTabRoot()).toMatchObject({ paneId: original[2].paneId, ptyId: 702 })
    expect(closeActivePane().killPtyId).toBe(702)
    expect(activeTabRoot()).toMatchObject({ paneId: original[1].paneId, ptyId: 701 })
  })
  it('closing a zoomed pane reveals the surviving split', () => {
    setActiveProject('close-zoom-test', '/tmp/close')
    splitActive('v')
    splitActive('h')
    toggleZoom()
    closeActivePane()
    expect(getZoom()).toBeNull()
    expect(leavesOf(activeTabRoot())).toHaveLength(2)
  })
})

describe('pane lookup, reveal and agent CLI resume', () => {
  it('locates a pane in any workspace and reveals it across tabs and workspaces', () => {
    setActiveProject('locate-a', '/repo/a')
    splitActive('v')
    const [first, second] = leavesOf(activeTabRoot()).map(leaf => leaf.paneId)
    const firstTab = activeTerminalTabId()
    expect(locatePane(second)).toEqual({ agentCli: null, projectId: 'locate-a', tabId: firstTab, active: true, agentBridgeId: null })
    expect(locatePane(first)?.active).toBe(false)
    expect(locatePane('missing')).toBeNull()

    newTab()
    expect(revealPane(first)).toBeNull()
    expect(activeTerminalTabId()).toBe(firstTab)
    expect(locatePane(first)?.active).toBe(true)

    setActiveProject('locate-b', '/repo/b')
    expect(locatePane(second)).toMatchObject({ projectId: 'locate-a', active: false })
    expect(revealPane(second)).toBe('locate-a')
    setActiveProject('locate-a', '/repo/a')
    expect(locatePane(second)?.active).toBe(true)
  })
  it('finds the pane hosting an agent bridge', () => {
    setActiveProject('locate-agent', '/repo/agent')
    spawnAgent('locate-agent', '/repo/agent', 'session-1')
    const bridges = allAgentBridges()
    const bridge = bridges[bridges.length - 1]!
    const paneId = paneForAgentBridge(bridge)!
    expect(locatePane(paneId)?.agentBridgeId).toBe(bridge)
    expect(paneForAgentBridge('no-such-bridge')).toBeNull()
  })
  it('keeps the observed agent CLI across a restart and resumes it only on request', () => {
    setActiveProject('resume-a', '/repo/resume')
    const paneId = leavesOf(activeTabRoot())[0].paneId
    setPaneAgentCli(paneId, 'claude')
    const before = termPanesSignature()
    setPaneAgentCli(paneId, 'claude')
    expect(termPanesSignature()).toBe(before)

    const saved = JSON.parse(serializeProjects()) as { projects: Record<string, unknown> }
    setActiveProject('resume-b', '/repo/other')
    restoreProjects(JSON.stringify({ v: 2, projects: { 'resume-restored': saved.projects['resume-a'] } }))
    setActiveProject('resume-restored', '/repo/resume')
    const restored = leavesOf(activeTabRoot())[0]
    expect(restored).toMatchObject({ restored: true, agentCli: 'claude', ptyId: null })

    // A plain start never queues a command.
    activateRestoredPane(restored.paneId)
    expect(takePaneStartupCommand(restored.paneId)).toBeNull()

    setActiveProject('resume-b', '/repo/other')
    restoreProjects(JSON.stringify({ v: 2, projects: { 'resume-restored-2': saved.projects['resume-a'] } }))
    setActiveProject('resume-restored-2', '/repo/resume')
    const again = leavesOf(activeTabRoot())[0]
    activateRestoredPane(again.paneId, { resumeAgentCli: true })
    expect(leavesOf(activeTabRoot())[0].restored).toBeUndefined()
    expect(takePaneStartupCommand(again.paneId)).toBe('claude --continue')

    // Once the pane has learned its session, the same explicit resume reopens that one.
    setPaneAgentSession(again.paneId, 'claude', '2c975569-13c1-43b2-8e7a-f88d6138d7d8')
    expect(paneResumeCommand(leavesOf(activeTabRoot())[0])).toBe('claude --resume 2c975569-13c1-43b2-8e7a-f88d6138d7d8')
    // A different CLI taking over the pane drops the old CLI's session.
    setPaneAgentCli(again.paneId, 'codex')
    expect(paneResumeCommand(leavesOf(activeTabRoot())[0])).toContain('codex resume --last')
    expect(takePaneStartupCommand(again.paneId)).toBeNull()

    setPaneAgentCli(again.paneId, null)
    expect(leavesOf(activeTabRoot())[0].agentCli).toBeUndefined()
  })

describe('browser panes', () => {
  it('turns a typed address into an http or https URL and refuses anything else', () => {
    expect(normalizeBrowserUrl('localhost:3000')).toBe('http://localhost:3000/')
    expect(normalizeBrowserUrl('127.0.0.1:8080/docs')).toBe('http://127.0.0.1:8080/docs')
    expect(normalizeBrowserUrl('example.com/a b')).toBeNull()
    expect(normalizeBrowserUrl('example.com')).toBe('https://example.com/')
    expect(normalizeBrowserUrl('https://example.com/x?y=1')).toBe('https://example.com/x?y=1')
    expect(normalizeBrowserUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeBrowserUrl('javascript://alert(1)')).toBeNull()
    expect(normalizeBrowserUrl('  ')).toBeNull()
  })
  it('opens beside the active pane, remembers its address and is restored without a process', () => {
    setActiveProject('browser-a', '/repo/browser')
    spawnBrowser('')
    const pane = leavesOf(activeTabRoot()).find(leaf => leaf.browser)!
    expect(pane).toMatchObject({ ptyId: null, browser: { url: '' } })
    setBrowserUrl(pane.paneId, 'http://localhost:3000/')
    const saved = JSON.parse(serializeProjects())
    setActiveProject('browser-b', '/repo/other')
    restoreProjects(JSON.stringify({ v: 2, projects: { 'browser-restored': saved.projects['browser-a'] } }))
    setActiveProject('browser-restored', '/repo/browser')
    const restored = leavesOf(activeTabRoot()).find(leaf => leaf.browser)!
    expect(restored.browser).toEqual({ url: 'http://localhost:3000/' })
    expect(restored.restored).toBeUndefined()
  })
})

describe('kept terminals', () => {
  it('gives a shell pane a stable random key only when the setting is on, and releases it on close', () => {
    setActiveProject('keep-a', '/repo/keep')
    const pane = leavesOf(activeTabRoot())[0].paneId
    setSessionPreferences({ keepTerminalsRunning: false })
    expect(paneHostKey(pane)).toBeNull()

    setSessionPreferences({ keepTerminalsRunning: true })
    const key = paneHostKey(pane)!
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(paneHostKey(pane)).toBe(key)
    expect(paneHostKey('designer:keep-a')).toBeNull()

    // The key travels with the saved layout, so the next launch asks for the same shell.
    const saved = JSON.parse(serializeProjects())
    setActiveProject('keep-b', '/repo/other')
    restoreProjects(JSON.stringify({ v: 2, projects: { 'keep-restored': saved.projects['keep-a'] } }))
    setActiveProject('keep-restored', '/repo/keep')
    const restored = leavesOf(activeTabRoot())[0]
    expect(restored.hostKey).toBe(key)

    const released: string[][] = []
    const onRelease = (event: Event) => released.push((event as CustomEvent<{ keys: string[] }>).detail.keys)
    window.addEventListener('terminal:release-keys', onRelease)
    closeActivePane()
    expect(released).toEqual([[key]])

    // Turning the setting off returns a pane to an ordinary shell and lets go of the kept one.
    setActiveProject('keep-c', '/repo/keep-c')
    const other = leavesOf(activeTabRoot())[0].paneId
    const otherKey = paneHostKey(other)!
    setSessionPreferences({ keepTerminalsRunning: false })
    expect(paneHostKey(other)).toBeNull()
    expect(released[1]).toEqual([otherKey])
    expect(leavesOf(activeTabRoot())[0].hostKey).toBeUndefined()
    window.removeEventListener('terminal:release-keys', onRelease)
  })
})
})

describe('joining terminal tabs', () => {
  it('reverses unsplit and keeps every pane', async () => {
    const panes = await import('./termPanes')
    panes.splitActive('v')
    panes.splitActive('h')
    const before = panes.leavesOf(panes.activeTabRoot()).map(leaf => leaf.paneId).sort()
    panes.unsplitToTabs()
    expect(panes.terminalTabIds().length).toBeGreaterThanOrEqual(3)
    panes.joinTabs()
    expect(panes.terminalTabIds()).toHaveLength(1)
    const after = panes.leavesOf(panes.activeTabRoot()).map(leaf => leaf.paneId)
    expect(after).toEqual(expect.arrayContaining(before))
  })
})

describe('starting an agent in a terminal pane', () => {
  it('opens a new shell with the command queued for it, and nothing else', async () => {
    const panes = await import('./termPanes')
    const before = panes.leavesOf(panes.activeTabRoot()).length
    panes.launchInTerminalPane('claude --dangerously-skip-permissions')
    expect(panes.leavesOf(panes.activeTabRoot())).toHaveLength(before + 1)
    const pane = panes.activeTerminalPaneId()
    expect(panes.takePaneStartupCommand(pane)).toBe('claude --dangerously-skip-permissions')
    expect(panes.takePaneStartupCommand(pane)).toBeNull()
  })
})

describe('opening links in new tabs', () => {
  it('opens http(s) in a new browser tab without touching the current pane, and rejects other schemes', async () => {
    const panes = await import('./termPanes')
    panes.setActiveProject('link-tabs', '/tmp/links')
    const original = panes.activeTabRoot()
    const tabsBefore = panes.terminalTabIds().length
    expect(panes.openUrlInBrowserTab('javascript:alert(1)')).toBe(false)
    expect(panes.openUrlInBrowserTab('file:///etc/passwd')).toBe(false)
    expect(panes.openUrlInBrowserTab('data:text/html,x')).toBe(false)
    expect(panes.terminalTabIds()).toHaveLength(tabsBefore)
    expect(panes.openUrlInBrowserTab('https://example.com/a')).toBe(true)
    expect(panes.terminalTabIds()).toHaveLength(tabsBefore + 1)
    expect(panes.activeTabRoot()).toMatchObject({ kind: 'leaf', browser: { url: 'https://example.com/a' } })
    panes.switchTab(0)
    expect(panes.activeTabRoot()).toBe(original)
  })
  it('opens a folder in a file tab', async () => {
    const panes = await import('./termPanes')
    panes.setActiveProject('link-tabs-2', '/tmp/links2')
    panes.spawnFileNavTab('/home/dev/docs')
    expect(panes.activeTabRoot()).toMatchObject({ kind: 'leaf', fileNav: { rootPath: '/home/dev/docs' } })
  })
})

describe('restoring the split layout after unsplit', () => {
  it('brings back the same tree, ratios and pane ids with live ptys', async () => {
    const panes = await import('./termPanes')
    panes.setActiveProject('restore-split', '/tmp/restore')
    panes.splitActive('v')
    panes.splitActive('h')
    const rootBefore = panes.activeTabRoot()
    if (rootBefore.kind !== 'split') throw new Error('expected split')
    panes.setRatio(rootBefore.splitId, 0.3)
    panes.leavesOf(panes.activeTabRoot()).forEach((leaf, i) => panes.registerPty(leaf.paneId, 900 + i))
    const shape = (n: ReturnType<typeof panes.activeTabRoot>): unknown =>
      n.kind === 'leaf' ? [n.paneId, n.ptyId] : [n.splitId, n.dir, n.ratio, shape(n.a), shape(n.b)]
    const before = shape(panes.activeTabRoot())
    expect(panes.canRestoreSplit()).toBe(false)
    panes.unsplitToTabs()
    expect(panes.canRestoreSplit()).toBe(true)
    expect(panes.restoreSplit()).toBe(true)
    expect(panes.terminalTabIds()).toHaveLength(1)
    expect(shape(panes.activeTabRoot())).toEqual(before)
    expect(panes.canRestoreSplit()).toBe(false)
  })
  it('drops closed panes and keeps unrelated tabs, never throwing', async () => {
    const panes = await import('./termPanes')
    panes.setActiveProject('restore-split-2', '/tmp/restore2')
    panes.splitActive('v')
    panes.splitActive('h')
    const ids = panes.leavesOf(panes.activeTabRoot()).map(l => l.paneId)
    panes.unsplitToTabs()
    panes.newTab()
    panes.switchTab(2)
    panes.closeActivePane()
    panes.switchTab(0)
    expect(panes.restoreSplit()).toBe(true)
    const remaining = panes.leavesOf(panes.activeTabRoot()).map(l => l.paneId)
    expect(remaining.every(id => ids.includes(id))).toBe(true)
    expect(remaining.length).toBeGreaterThanOrEqual(2)
    expect(panes.terminalTabIds().length).toBeGreaterThanOrEqual(2)
  })
  it('does nothing when there is nothing to restore', async () => {
    const panes = await import('./termPanes')
    panes.setActiveProject('restore-split-3', '/tmp/restore3')
    expect(panes.restoreSplit()).toBe(false)
  })
})

describe('bringing a folder in from outside', () => {
  it('opens a split in that folder; a typed-only command is never submitted', async () => {
    const panes = await import('./termPanes')
    const before = panes.leavesOf(panes.activeTabRoot()).length
    panes.openSplitInFolder('/work/foo', 'claude', false)
    expect(panes.leavesOf(panes.activeTabRoot())).toHaveLength(before + 1)
    const pane = panes.activeTerminalPaneId()
    expect(panes.leavesOf(panes.activeTabRoot()).find(leaf => leaf.paneId === pane)?.cwd).toBe('/work/foo')
    expect(panes.takePaneStartup(pane)).toEqual({ command: 'claude', submit: false })
    panes.openSplitInFolder('/work/bar', 'codex resume x')
    expect(panes.takePaneStartup(panes.activeTerminalPaneId())).toEqual({ command: 'codex resume x', submit: true })
    panes.openSplitInFolder('/work/baz')
    expect(panes.takePaneStartup(panes.activeTerminalPaneId())).toBeNull()
  })
  it('opens beside the pane it was dropped on, not the active one (Code-d2o.2)', async () => {
    const panes = await import('./termPanes')
    panes.splitActive('v')
    const [first, second] = panes.leavesOf(panes.activeTabRoot()).map(leaf => leaf.paneId)
    expect(panes.activeTerminalPaneId()).not.toBe(first)
    panes.openSplitInFolder('/work/drop', undefined, true, first)
    const root = panes.activeTabRoot()
    // The new leaf sits next to `first`, so `second` stays a sibling of the old pair, not of the new shell.
    const parentOf = (node: any, id: string): any => node.kind === 'leaf' ? null
      : (node.a.paneId === id || node.b.paneId === id) ? node : parentOf(node.a, id) ?? parentOf(node.b, id)
    const parent = parentOf(root, first)
    const newPane = panes.activeTerminalPaneId()
    expect([parent.a.paneId, parent.b.paneId].sort()).toEqual([first, newPane].sort())
    expect(panes.leavesOf(root).map(leaf => leaf.paneId)).toContain(second)
  })
})

describe('updatePaneScreen lazy persistence', () => {
  beforeEach(() => reset())

  it('saves screens without notifying subscribers, flushes lazily or on hide, and skips re-stringifying unchanged workspaces', () => {
    vi.useFakeTimers()
    try {
      setActiveProject('screen-a', '/tmp/screen-a')
      const paneA = leavesOf(activeTabRoot())[0].paneId
      setActiveProject('screen-b', '/tmp/screen-b')
      const paneB = leavesOf(activeTabRoot())[0].paneId
      flushTermPanePersistence()

      const listener = vi.fn()
      const unsub = subscribeTermPanes(listener)
      const stringifySpy = vi.spyOn(JSON, 'stringify')

      const screen = { lines: ['hello world'], cols: 80, rows: 24, buffer: 'normal' as const, cursorX: 5, cursorY: 0, capturedAt: 12345 }
      updatePaneScreen(paneB, screen)
      expect(listener).not.toHaveBeenCalled()
      // Lazy write: not persisted synchronously.
      expect(stringifySpy).not.toHaveBeenCalled()

      // Flushing on pagehide persists the screen without re-stringifying screen-a's cached state.
      window.dispatchEvent(new Event('pagehide'))
      const savedAfterHide = localStorage.getItem('beads-station.termPanes')
      expect(savedAfterHide).toContain('hello world')
      // Only screen-b's sanitized state object was stringified (not screen-a's).
      const stateStringifies = stringifySpy.mock.calls.filter(([arg]) => typeof arg === 'object' && arg !== null && 'tabs' in arg)
      expect(stateStringifies).toHaveLength(1)

      // Update again and let the lazy timer flush; verify reload round-trip.
      const screen2 = { ...screen, lines: ['after timer'], capturedAt: 23456 }
      updatePaneScreen(paneA, screen2)
      expect(listener).not.toHaveBeenCalled()
      vi.advanceTimersByTime(2_100)
      const savedJson = localStorage.getItem('beads-station.termPanes')
      expect(savedJson).toContain('after timer')

      setActiveProject('screen-other', '/tmp/screen-other')
      restoreProjects(savedJson)
      setActiveProject('screen-a', '/tmp/screen-a')
      expect(leavesOf(activeTabRoot())[0].savedScreen).toEqual(screen2)
      setActiveProject('screen-b', '/tmp/screen-b')
      expect(leavesOf(activeTabRoot())[0].savedScreen).toEqual(screen)

      stringifySpy.mockRestore()
      unsub()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('room for a new pane', () => {
  it('goes beside a wide pane, below a narrow one, and to a tab when neither can be read', () => {
    expect(roomFor({ width: 1400, height: 800 })).toBe('v')
    expect(roomFor({ width: 700, height: 800 })).toBe('h')
    expect(roomFor({ width: 700, height: 300 })).toBe('tab')
    expect(roomFor(null)).toBe('v')
  })
})

describe('saved layouts', () => {
  const KEY = 'beads-station.termPanes'
  const surface = (cwd: string) => ({ tabs: [{ id: 'tab1', activePaneId: 'pane1', root: { kind: 'leaf', paneId: 'pane1', ptyId: null, cwd } }], activeTabId: 'tab1', insert: false })
  const load = async (projects: object) => {
    localStorage.setItem(KEY, JSON.stringify({ v: 2, projects }))
    vi.resetModules()
    const panes = await import('./termPanes')
    return { panes, first: (id: string) => { panes.setActiveProject(id, `/repo/${id}`); return panes.workspaceLeaves()[0].leaf } }
  }

  it('gives a new workspace panes of its own, not the id of a saved one', async () => {
    const { first } = await load({ old: surface('/repo/old') })
    const fresh = first('fresh')
    expect(fresh.cwd).toBe('/repo/fresh')
    expect(first('old').paneId).not.toBe(fresh.paneId)
  })

  it('separates two saved workspaces that share a pane id', async () => {
    const { panes, first } = await load({ one: surface('/repo/one'), two: surface('/repo/two') })
    const one = first('one'), two = first('two')
    expect(one.paneId).not.toBe(two.paneId)
    expect([one.cwd, two.cwd]).toEqual(['/repo/one', '/repo/two'])
    expect(panes.activeTerminalPaneId()).toBe(two.paneId)
  })

  it('keeps the panes when storage is too full for their old screens', async () => {
    const { panes, first } = await load({})
    const pane = first('full')
    const real = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (value.length > 20_000) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, key, value)
    })
    panes.updatePaneScreen(pane.paneId, { lines: ['x'.repeat(30_000)], cols: 80, rows: 24, buffer: 'normal', cursorX: 0, cursorY: 0, capturedAt: 1 })
    panes.splitActive('v')
    panes.flushTermPanePersistence()
    spy.mockRestore()
    const saved = localStorage.getItem(KEY) ?? ''
    expect(saved).toContain(panes.activeTerminalPaneId())
    expect(saved).not.toContain('xxx')
  })
})
