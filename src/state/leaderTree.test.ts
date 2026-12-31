import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEADER_ROOT, leaderChords, leaderLayer, pressLeaderKey, __resetLeaderForTest, type LeaderNode } from './leaderTree'
import { activeTabRoot, activeTerminalPaneId, leavesOf, newTab, setActiveProject, splitActive, focusPane, equalizeSplits, swapPanes, movePaneToNewTab, focusLastPane, rotateSplit, type Node } from './termPanes'

const layers = (nodes: readonly LeaderNode[], path: string[] = []): [string, readonly LeaderNode[]][] =>
  [[path.join(' ') || 'root', nodes], ...nodes.filter(node => node.children).flatMap(node => layers(node.children!(), [...path, node.key]))]

beforeEach(() => { setActiveProject(`leader-${Math.random()}`, '/tmp/sample'); __resetLeaderForTest() })
afterEach(() => vi.restoreAllMocks())

describe('leader tree', () => {
  it.each(layers(LEADER_ROOT))('layer "%s" has no key twice and names every entry', (_name, nodes) => {
    const keys = nodes.flatMap(node => [node.key, ...node.alias ?? []])
    expect(new Set(keys).size).toBe(keys.length)
    for (const node of nodes) expect(node.label || node.group, node.key).toBeTruthy()
  })

  it('opens layers and runs entries', () => {
    expect(pressLeaderKey([], 'w')).toEqual({ kind: 'layer', path: ['w'] })
    expect(pressLeaderKey(['w'], 'v').kind).toBe('ran')
    expect(leavesOf(activeTabRoot())).toHaveLength(2)
    expect(pressLeaderKey([], 'Q')).toEqual({ kind: 'unknown' })
  })

  it('repeats a layout move with ., never an agent start', () => {
    expect(pressLeaderKey([], '.')).toEqual({ kind: 'unknown' })
    pressLeaderKey([], 'v')
    pressLeaderKey(['a'], 'c')
    const started = vi.fn()
    window.addEventListener('bs:command', started)
    pressLeaderKey([], '.')
    window.removeEventListener('bs:command', started)
    expect(started).not.toHaveBeenCalled()
    expect(leavesOf(activeTabRoot())).toHaveLength(3)
  })

  it('lists every chord for Settings, without the 26 mark letters', () => {
    const chords = leaderChords().map(row => row.chord)
    expect(chords).toContain('g h')
    expect(chords).toContain('w =')
    expect(chords.filter(chord => chord.startsWith('m '))).toEqual([])
  })

  it('only offers what applies', () => {
    expect(leaderLayer(['w']).some(node => node.key === 'u')).toBe(false)
    splitActive('v')
    expect(leaderLayer(['w']).some(node => node.key === 'u')).toBe(true)
  })
})

describe('pane layout tools', () => {
  const ratios = (node: Node): number[] => node.kind === 'leaf' ? [] : [Number(node.ratio.toFixed(3)), ...ratios(node.a), ...ratios(node.b)]

  it('equal sizes gives three columns a third each', () => {
    splitActive('v'); splitActive('v')
    equalizeSplits()
    expect(ratios(activeTabRoot())).toEqual([0.333, 0.5])
  })

  it('swap keeps both panes and exchanges their places', () => {
    const first = activeTerminalPaneId()
    splitActive('v')
    const second = activeTerminalPaneId()
    expect(swapPanes(first, second)).toBe(true)
    expect(leavesOf(activeTabRoot()).map(leaf => leaf.paneId)).toEqual([second, first])
    expect(swapPanes(first, first)).toBe(false)
  })

  it('turns a split and moves a pane to its own tab', () => {
    splitActive('v')
    const moved = activeTerminalPaneId()
    rotateSplit()
    expect((activeTabRoot() as { dir?: string }).dir).toBe('h')
    expect(movePaneToNewTab(moved)).toBe(true)
    expect(leavesOf(activeTabRoot()).map(leaf => leaf.paneId)).toEqual([moved])
    expect(movePaneToNewTab(moved)).toBe(false)
  })

  it('goes back to the last pane, across tabs, and forth again', () => {
    const first = activeTerminalPaneId()
    splitActive('v')
    const second = activeTerminalPaneId()
    focusPane(first)
    expect(focusLastPane()).toBe(true)
    expect(activeTerminalPaneId()).toBe(second)
    newTab()
    focusLastPane()
    expect(activeTerminalPaneId()).toBe(second)
  })
})
