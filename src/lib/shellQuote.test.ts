// @vitest-environment node
// @ts-expect-error the app itself has no node types
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { promptWord, shellQuote } from './shellQuote'
import { agentResumeCommand, agentStartCommand } from '../state/agentHooks'

// CI has all four; a missing one there is a failure, not a skip.
const has = (shell: string) => Boolean((globalThis as unknown as { process: { env: Record<string, string> } }).process.env.CI) || spawnSync(shell, shell === 'pwsh' ? ['-NoProfile', '-Command', 'exit 0'] : ['-c', 'exit 0']).status === 0
const run = (shell: string, line: string): string => spawnSync(shell, shell === 'pwsh' ? ['-NoProfile', '-Command', line] : ['-c', line], { encoding: 'utf8' }).stdout ?? ''
const say = (shell: string) => shell === 'pwsh' ? 'Write-Output' : 'echo'

// What a ticket title or a TODO comment in someone else's repository could hold.
const HOSTILE = ["x'; echo LEAKED; '", 'x\u2019; echo LEAKED; \u2019', 'x\u2018; echo LEAKED; \u201b', 'x\u201a; echo LEAKED; \u201a', "x\\'; echo LEAKED; '\\", 'x$(echo LEAKED)`echo LEAKED`', 'x"; echo LEAKED; "', 'x\necho LEAKED\n', 'x\r\necho LEAKED']

describe('a word typed into a shell', () => {
  for (const shell of ['bash', 'zsh', 'fish', 'pwsh']) {
    const windows = shell === 'pwsh'
    it.skipIf(!has(shell))(`${shell}: a first message is one word whatever it says`, () => {
      for (const text of HOSTILE) {
        const out = run(shell, `${say(shell)} ${promptWord(text, windows)} END`)
        // Printed as part of the message is fine; on a line of its own means the shell ran it.
        expect(out.split(/\r?\n/).map(line => line.trim()).filter(line => line === 'LEAKED' && !text.includes('\n')), `${shell} ${JSON.stringify(text)}`).toEqual([])
        expect(out).toContain('END')
      }
    }, 30_000)
  }

  it.skipIf(!has('pwsh'))('PowerShell: a curly quote ends a quoted word, so paths double it', () => {
    // The premise, so this test says so if PowerShell ever changes.
    expect(run('pwsh', "Write-Output 'x\u2019; Write-Output LEAKED; \u2019'").split(/\r?\n/)).toContain('LEAKED')
    for (const quote of ["'", '\u2018', '\u2019', '\u201a', '\u201b']) {
      const path = `C:\\it${quote}s; Write-Output LEAKED; ${quote}here.txt`
      expect(run('pwsh', `Write-Output ${shellQuote(path, true)}`).trim()).toBe(path)
    }
  }, 30_000)

  it('leaves no quote, control key or trailing backslash in a message', () => {
    for (const windows of [false, true]) for (const text of HOSTILE) {
      expect(promptWord(text, windows).slice(1, -1)).not.toMatch(/['\u2018-\u201b]|\\$/)
    }
    // Ctrl+U clears the line and Ctrl+O runs it: typed keys, not text.
    expect(promptWord('fix\u0015echo LEAKED\u000f\u001b[A\u009b it', false)).toBe("'fix echo LEAKED [A it'")
    expect(promptWord('tab\there', false)).toBe("'tab here'")
  })

  it('keeps the lines of a message you wrote, except on Windows where a new line can run it', () => {
    expect(promptWord('one\r\ntwo', false)).toBe("'one\ntwo'")
    expect(promptWord('one\r\ntwo', true)).toBe("'one two'")
  })

  it('gives Windows nothing that could end the argument or reach a .cmd file as syntax', () => {
    expect(promptWord('a" --flag "b & c | d > e %PATH% ^', true).slice(1, -1)).not.toMatch(/["&|<>^%]/)
  })

  it('does not let a message start with a flag', () => {
    expect(promptWord('--dangerously-skip-permissions now', false)).toBe("'dangerously-skip-permissions now'")
  })

  it('goes through every start and resume', () => {
    const text = 'x\u0015\u2019; echo LEAKED'
    for (const cli of ['claude', 'codex', 'gemini'] as const) {
      for (const command of [agentStartCommand(cli, text, null), agentResumeCommand(cli, null, null, text)]) {
        expect(command.endsWith(promptWord(text)), command).toBe(true)
      }
    }
  })
})
