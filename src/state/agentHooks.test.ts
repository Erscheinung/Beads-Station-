import { afterEach, describe, expect, it } from 'vitest'
import { __setAgentHooksForTest, agentForkCommand, agentResumeCommand, agentStartCommand, geminiStartCommand, isAgentSessionId } from './agentHooks'
import { setSessionPreferences } from './sessionPreferences'

const ID = '2c975569-13c1-43b2-8e7a-f88d6138d7d8'
const SETTINGS = '/tmp/Application Support/ai.beads-station.desktop/agent-hooks/claude-settings.json'

describe('agent CLI command lines', () => {
  it('resumes the exact session when it is known and the latest one otherwise', () => {
    expect(agentResumeCommand('claude', ID, null)).toBe(`claude --resume ${ID}`)
    expect(agentResumeCommand('claude', undefined, null)).toBe('claude --continue')
    expect(agentResumeCommand('codex', ID, null)).toBe(`codex resume ${ID} -c tui.notifications=true -c tui.notification_method=osc9`)
    expect(agentResumeCommand('codex', null, null)).toContain('codex resume --last')
  })
  it('never puts an unvalidated id on a command line', () => {
    expect(isAgentSessionId('x; rm -rf ~')).toBe(false)
    expect(agentResumeCommand('claude', 'x; rm -rf ~', null)).toBe('claude --continue')
    expect(agentResumeCommand('codex', '$(whoami)', null)).toContain('resume --last')
  })
  it('passes the hook settings file quoted, and a first prompt as one argument', () => {
    expect(agentResumeCommand('claude', ID, SETTINGS)).toBe(`claude --settings '${SETTINGS}' --resume ${ID}`)
    expect(agentStartCommand('claude', "Fix Bob's header", SETTINGS)).toBe(`claude --settings '${SETTINGS}' 'Fix Bob'\\''s header'`)
    expect(agentStartCommand('codex', null, SETTINGS)).toBe('codex -c tui.notifications=true -c tui.notification_method=osc9')
  })
})

describe('fork command lines', () => {
  it('forks the whole session for each CLI, never a guessed one', () => {
    expect(agentForkCommand('claude', ID, null)).toBe(`claude --resume ${ID} --fork-session`)
    expect(agentForkCommand('claude', ID, SETTINGS)).toBe(`claude --settings '${SETTINGS}' --resume ${ID} --fork-session`)
    expect(agentForkCommand('codex', ID, null)).toBe(`codex fork ${ID} -c tui.notifications=true -c tui.notification_method=osc9`)
    expect(agentForkCommand('claude', undefined, null)).toBeNull()
    expect(agentForkCommand('codex', '$(whoami)', null)).toBeNull()
  })
})

describe('Gemini launcher command lines', () => {
  const AGY_SETTINGS = '/tmp/Application Support/ai.beads-station.desktop/agent-hooks/gemini-settings.json'
  afterEach(() => { setSessionPreferences({ geminiCommand: 'gemini' }); __setAgentHooksForTest({ geminiSessionSettings: null }) })

  it('leaves the Gemini CLI alone and gives Antigravity its status line and conversation flags', () => {
    __setAgentHooksForTest({ geminiSessionSettings: AGY_SETTINGS })
    // Not agy: no --settings (the Gemini CLI has no such flag), resume with --resume.
    expect(geminiStartCommand()).toBe('gemini')
    expect(agentResumeCommand('gemini', ID)).toBe(`gemini --resume ${ID}`)
    expect(agentResumeCommand('gemini', null)).toBe('gemini --resume')
    setSessionPreferences({ geminiCommand: 'agy --dangerously-skip-permissions' })
    expect(geminiStartCommand()).toBe(`agy --dangerously-skip-permissions --settings '${AGY_SETTINGS}'`)
    expect(agentResumeCommand('gemini', ID)).toBe(`agy --dangerously-skip-permissions --settings '${AGY_SETTINGS}' --conversation ${ID}`)
    expect(agentResumeCommand('gemini', 'x; rm -rf ~')).toBe(`agy --dangerously-skip-permissions --settings '${AGY_SETTINGS}' -c`)
    // Settings not yet known: the plain command.
    __setAgentHooksForTest({ geminiSessionSettings: null })
    expect(geminiStartCommand()).toBe('agy --dangerously-skip-permissions')
  })
})
