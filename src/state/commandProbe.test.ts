import { beforeEach, describe, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mock.invoke }))
import { __resetCommandProbeForTest, dismissLauncherProblem, firstWord, isAgyCommand, preflightLauncher, probeCommand, useLauncherAlternative } from './commandProbe'
import { agentLaunchCommand, setSessionPreferences } from './sessionPreferences'

const probe = (over: object) => ({ word: 'gemini', found: false, expansion: null, alternatives: [], ...over })

beforeEach(() => {
  __resetCommandProbeForTest()
  mock.invoke.mockReset()
  setSessionPreferences({ geminiCommand: 'gemini' })
})

describe('launcher preflight', () => {
  it('lets a command through that the shell knows, and asks once per word', async () => {
    mock.invoke.mockResolvedValue(probe({ found: true }))
    expect(await preflightLauncher('gemini')).toBe(true)
    expect(await preflightLauncher('gemini')).toBe(true)
    expect(mock.invoke).toHaveBeenCalledTimes(1)
    expect(mock.invoke).toHaveBeenCalledWith('command_probe', { word: 'gemini', alternatives: true })
  })

  it('does not block when the shell cannot be asked', async () => {
    mock.invoke.mockRejectedValue(new Error('no such command'))
    expect(await preflightLauncher('gemini')).toBe(true)
    // A failed answer is not cached: the next click asks again.
    mock.invoke.mockResolvedValue(probe({ found: false }))
    expect(await preflightLauncher('gemini')).toBe(false)
  })

  it('stops a missing command, keeping the alternatives for the popover, and "Use this" saves one', async () => {
    mock.invoke.mockResolvedValue(probe({ alternatives: [{ command: 'agy', expansion: null }, { command: 'google', expansion: 'agy --dangerously-skip-permissions' }] }))
    expect(await preflightLauncher('gemini')).toBe(false)
    useLauncherAlternative('gemini', 'google')
    expect(agentLaunchCommand('gemini')).toBe('google')
    dismissLauncherProblem()
  })

  it('looks only at the first word of the command', async () => {
    expect(firstWord('  ccd --flag x ')).toBe('ccd')
    mock.invoke.mockResolvedValue(probe({ found: true }))
    setSessionPreferences({ geminiCommand: 'google --dangerously-skip-permissions' })
    await preflightLauncher('gemini')
    expect(mock.invoke).toHaveBeenCalledWith('command_probe', { word: 'google', alternatives: true })
  })
})

describe('recognising Antigravity', () => {
  it('knows agy by name, by path, and through an alias the shell has resolved', async () => {
    expect(isAgyCommand('agy')).toBe(true)
    expect(isAgyCommand('~/.local/bin/agy -c')).toBe(true)
    expect(isAgyCommand('gemini')).toBe(false)
    expect(isAgyCommand('google --dangerously-skip-permissions')).toBe(false)
    mock.invoke.mockResolvedValue(probe({ word: 'google', found: true, expansion: 'agy --dangerously-skip-permissions' }))
    await probeCommand('google --dangerously-skip-permissions')
    expect(isAgyCommand('google --dangerously-skip-permissions')).toBe(true)
  })
})
