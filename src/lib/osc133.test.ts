import { describe, expect, it } from 'vitest'
import { answersWithExitOne, CommandTracker, formatDuration, isFailure, parseOsc133 } from './osc133'

describe('OSC 133 marks', () => {
  it('parses prompt, start and end marks with an exit code', () => {
    expect(parseOsc133('A')).toEqual({ kind: 'prompt' })
    expect(parseOsc133('C')).toEqual({ kind: 'start' })
    expect(parseOsc133('D;0')).toEqual({ kind: 'end', exitCode: 0 })
    expect(parseOsc133('D;127')).toEqual({ kind: 'end', exitCode: 127 })
    expect(parseOsc133('D')).toEqual({ kind: 'end', exitCode: null })
    expect(parseOsc133('D;oops')).toEqual({ kind: 'end', exitCode: null })
    expect(parseOsc133('Z')).toBeNull()
  })

  it('pairs a start with its end and ignores an end with no start (empty Enter)', () => {
    const tracker = new CommandTracker()
    expect(tracker.feed({ kind: 'end', exitCode: 1 }, 0)).toBeNull()
    tracker.feed({ kind: 'start' }, 1000)
    expect(tracker.running).toBe(true)
    expect(tracker.feed({ kind: 'end', exitCode: 2 }, 4500)).toEqual({ exitCode: 2, durationMs: 3500 })
    // Enter on an empty line: zsh repeats the last status without a new C.
    expect(tracker.feed({ kind: 'end', exitCode: 2 }, 5000)).toBeNull()
  })

  it('counts non-zero exits as failures, but not Ctrl+C or an unknown status', () => {
    expect(isFailure({ exitCode: 1, durationMs: 0 })).toBe(true)
    expect(isFailure({ exitCode: 0, durationMs: 0 })).toBe(false)
    expect(isFailure({ exitCode: 130, durationMs: 0 })).toBe(false)
    expect(isFailure({ exitCode: null, durationMs: 0 })).toBe(false)
  })

  it('formats durations for humans', () => {
    expect(formatDuration(45_000)).toBe('45s')
    expect(formatDuration(72_000)).toBe('1m 12s')
    expect(formatDuration(3_660_000)).toBe('1h 1m')
  })
})

describe('exit status 1 as an answer', () => {
  it.each(['~/code main > grep -r foo src', 'git diff --quiet', 'cat a | rg needle', 'diff a b', 'test -f x', 'git grep foo', 'me@mac ~ % LC_ALL=C grep 100% a > out', '/usr/bin/diff a b'])('%s is not a failure', line => {
    expect(answersWithExitOne(line)).toBe(true)
    expect(isFailure({ exitCode: 1, durationMs: 10 }, line)).toBe(false)
    expect(isFailure({ exitCode: 2, durationMs: 10 }, line)).toBe(true)
  })
  it.each(['npm test', 'cargo test', 'grep x y && npm run build', 'node diff.js', 'git push', 'npm run test', '~/app $ npm run test', 'pytest test', '[main] ~/x $ make', 'cargo build diff'])('%s failing is a failure', line => {
    expect(isFailure({ exitCode: 1, durationMs: 10 }, line)).toBe(true)
  })
})
