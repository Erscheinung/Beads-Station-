import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  __resetHeadlessWatchForTest,
  configureHeadlessSplitHandlers,
  dismissHeadlessRun,
  getHeadlessRuns,
  noteHeadlessAgents,
  setHeadlessRunMode,
} from './headlessWatch'
import { HeadlessAgentPane, HeadlessWatcherDock } from '../components/HeadlessAgentView'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => ({
    alive: true,
    offset: 42,
    logPath: '/tmp/opus-live.log',
    events: [
      { kind: 'thinking', label: 'Thinking', text: 'Inspecting shader' },
      { kind: 'tool', label: 'Edit', text: 'src/App.tsx' },
      { kind: 'text', text: 'Updated **layout** cleanly.' },
      { kind: 'ansi', text: '\u001b[32mAll checks passed\u001b[0m' },
    ],
  })),
}))

afterEach(() => {
  __resetHeadlessWatchForTest()
})

describe('headlessWatch + HeadlessAgentView', () => {
  it('auto-opens a split for a headless child agent and floats/minimizes with provider icon', async () => {
    const opened: string[] = []
    const closed: string[] = []
    configureHeadlessSplitHandlers({
      openSplit: run => {
        opened.push(run.id)
        return `split-pane-${run.pid}`
      },
      closeSplit: paneId => { closed.push(paneId) },
    })

    noteHeadlessAgents('pane1', [{
      pid: 4242,
      provider: 'claude',
      cwd: '/work/sample',
      commandSummary: 'claude -p --output-format stream-json',
      logPath: '/tmp/opus-live.log',
      sessionId: null,
    }])

    expect(opened).toEqual(['pid:4242'])
    expect(getHeadlessRuns()[0].mode).toBe('split')

    const { rerender } = render(<>
      <HeadlessAgentPane runId="pid:4242" />
      <HeadlessWatcherDock />
    </>)

    expect(await screen.findByText(/Updated/)).toBeInTheDocument()
    expect(screen.getByTestId('headless-viewer-split')).toHaveAttribute('data-provider', 'claude')
    expect(screen.getByText('Edit')).toBeInTheDocument()

    // Pop out into floating overlay
    fireEvent.click(screen.getByRole('button', { name: 'Float' }))
    expect(closed).toEqual(['split-pane-4242'])
    expect(getHeadlessRuns()[0].mode).toBe('floating')

    rerender(<HeadlessWatcherDock />)
    expect(screen.getByTestId('headless-viewer-floating')).toHaveAttribute('data-provider', 'claude')

    // Minimize into a workspace floating pill and bring it back up
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(getHeadlessRuns()[0].mode).toBe('minimized')
    const pill = screen.getByTestId('headless-pill')
    expect(pill).toHaveAttribute('data-provider', 'claude')
    fireEvent.click(pill)
    expect(getHeadlessRuns()[0].mode).toBe('floating')

    // Dismiss cleanly
    dismissHeadlessRun('pid:4242')
    expect(getHeadlessRuns()).toHaveLength(0)
  })

  it('tracks codex and gemini headless agents with distinct provider marks', () => {
    noteHeadlessAgents('pane1', [
      { pid: 1001, provider: 'codex', cwd: '/work', commandSummary: 'codex exec audit', logPath: null, sessionId: null },
      { pid: 1002, provider: 'gemini', cwd: '/work', commandSummary: 'agy -p review', logPath: null, sessionId: null },
    ])
    setHeadlessRunMode('pid:1001', 'minimized')
    setHeadlessRunMode('pid:1002', 'minimized')
    render(<HeadlessWatcherDock />)
    const pills = screen.getAllByTestId('headless-pill')
    expect(pills.map(p => p.getAttribute('data-provider'))).toEqual(['codex', 'gemini'])
  })
})
