import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ipc = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }))

import { agentForkCommand, agentResumeCommand, agentStartCommand } from './agentHooks'
import { setNotificationPreferences } from './notificationPreferences'
import { __setRemoteControlForTest, checkRemoteControl, commandWord, hasRemoteControlFlag, withRemoteControl } from './remoteControl'
import { setSessionPreferences } from './sessionPreferences'

const ID = '2c975569-13c1-43b2-8e7a-f88d6138d7d8'
const READY = { status: 'ready', version: '2.1.358', command: 'claude', aliasHasFlag: false } as const

beforeEach(() => { setNotificationPreferences({ phoneClaude: true }); __setRemoteControlForTest(READY); ipc.invoke.mockReset() })
afterEach(() => { setNotificationPreferences({ phoneClaude: false }); setSessionPreferences({ claudeCommand: 'claude' }) })

describe('Claude on my phone: command lines', () => {
  it('changes nothing while the switch is off', () => {
    setNotificationPreferences({ phoneClaude: false })
    expect(agentStartCommand('claude', null, null)).toBe('claude')
    expect(agentResumeCommand('claude', ID, null)).toBe(`claude --resume ${ID}`)
  })

  it('adds the flag to start, resume and fork, and only for Claude', () => {
    expect(agentStartCommand('claude', null, null)).toBe('claude --remote-control')
    expect(agentStartCommand('claude', 'Fix it', '/tmp/s.json')).toBe("claude --remote-control --settings /tmp/s.json 'Fix it'")
    expect(agentResumeCommand('claude', ID, null)).toBe(`claude --remote-control --resume ${ID}`)
    expect(agentResumeCommand('claude', null, null)).toBe('claude --remote-control --continue')
    expect(agentForkCommand('claude', ID, null)).toBe(`claude --remote-control --resume ${ID} --fork-session`)
    expect(agentStartCommand('codex', null, null)).not.toContain('remote-control')
    expect(agentResumeCommand('gemini', ID)).not.toContain('remote-control')
  })

  it('never lets the flag take a first prompt as the session name', () => {
    expect(agentStartCommand('claude', 'Fix it', null)).toBe("claude --remote-control -- 'Fix it'")
  })

  it('leaves a command that already has the flag alone, also behind an alias', () => {
    for (const command of ['claude --remote-control', 'claude --rc --model opus', 'claude --remote-control=Work']) expect(withRemoteControl(command)).toBe(command)
    expect(hasRemoteControlFlag('claude --remote-control-session-name-prefix x')).toBe(false)
    __setRemoteControlForTest({ command: 'ccd', aliasHasFlag: true })
    expect(withRemoteControl('ccd')).toBe('ccd')
  })

  it('starts Claude normally unless this exact command was found ready', () => {
    for (const status of ['unchecked', 'checking', 'too-old', 'signed-out', 'unknown'] as const) {
      __setRemoteControlForTest({ status })
      expect(withRemoteControl('claude')).toBe('claude')
    }
    __setRemoteControlForTest(READY)
    expect(withRemoteControl('ccd')).toBe('ccd')
    expect(withRemoteControl('claude --model opus')).toBe('claude --model opus --remote-control')
    expect(commandWord('FOO=1 claude --x')).toBe('claude')
  })
})

describe('Claude on my phone: the check', () => {
  it('uses the answer, and treats a failed check as "start normally"', async () => {
    ipc.invoke.mockResolvedValueOnce({ verdict: 'too-old', version: '2.0.1', expansion: null })
    await checkRemoteControl()
    expect(ipc.invoke).toHaveBeenCalledWith('remote_control_probe', { command: 'claude' })
    expect(withRemoteControl('claude')).toBe('claude')
    ipc.invoke.mockResolvedValueOnce({ verdict: 'ready', version: '2.1.358', expansion: null })
    await checkRemoteControl()
    expect(withRemoteControl('claude')).toBe('claude --remote-control')
    ipc.invoke.mockRejectedValueOnce(new Error('no shell'))
    await checkRemoteControl()
    expect(withRemoteControl('claude')).toBe('claude')
  })
})
