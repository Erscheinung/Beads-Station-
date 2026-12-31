// OSC 133 ("FinalTerm" / shell integration) prompt marks.
//
// The zsh shim Beads Station starts every pane with (src-tauri/src/pty.rs,
// ZSHRC_SHIM) prints:
//   ESC ] 133 ; A BEL        a prompt starts
//   ESC ] 133 ; C BEL        a command starts running (zsh preexec)
//   ESC ] 133 ; D ; <n> BEL  the command ended with exit status n (zsh precmd)
// Other shells can print the same marks (see SHELL_SNIPPETS below).
//
// This file is pure: no xterm, no timers. terminalSessions.ts feeds it the
// OSC payload and the time; it answers "a command just ended" or nothing.

export type Osc133Mark =
  | { kind: 'prompt' }
  | { kind: 'input' }
  | { kind: 'start' }
  | { kind: 'end'; exitCode: number | null }

/** Parse the payload after "133;". Unknown marks give null. */
export function parseOsc133(data: string): Osc133Mark | null {
  const [mark, ...rest] = data.split(';')
  switch (mark) {
    case 'A': return { kind: 'prompt' }
    case 'B': return { kind: 'input' }
    case 'C': return { kind: 'start' }
    case 'D': {
      const raw = rest[0]?.trim() ?? ''
      // "D" alone means "ended, status unknown"; keep it unknown, never guess success.
      const exitCode = /^-?\d{1,4}$/.test(raw) ? Number(raw) : null
      return { kind: 'end', exitCode }
    }
    default: return null
  }
}

export interface CommandEnd {
  exitCode: number | null
  /** How long the command ran, from its C mark to its D mark. */
  durationMs: number
}

/**
 * Pairs C and D marks. A D without a C before it is ignored: zsh's precmd runs
 * on every prompt, so pressing Enter on an empty line repeats the previous
 * status and must not count as a second failure.
 */
export class CommandTracker {
  private startedAt: number | null = null

  feed(mark: Osc133Mark, now: number): CommandEnd | null {
    if (mark.kind === 'start') { this.startedAt = now; return null }
    if (mark.kind !== 'end') return null
    if (this.startedAt === null) return null
    const durationMs = Math.max(0, now - this.startedAt)
    this.startedAt = null
    return { exitCode: mark.exitCode, durationMs }
  }

  /** True between a command's start and its end. */
  get running(): boolean { return this.startedAt !== null }
}

/** Exit codes that mean "the user stopped it", not "it failed": Ctrl+C (130) and SIGTERM (143). */
export function isInterrupt(exitCode: number | null): boolean {
  return exitCode === 130 || exitCode === 143
}

// Programs that use exit status 1 for "no match" or "they differ".
const ANSWERS_WITH_ONE = /^(?:[efz]?grep|rg|ag|ack|pgrep|diff|cmp|colordiff|test|\[|\[\[|expr|which)$/

/**
 * True when exit status 1 from this command line is an answer, not a failure.
 * The line is read off the screen, so it may start with the prompt; only the
 * last command of a pipeline decides the status.
 */
export function answersWithExitOne(commandLine: string): boolean {
  // Up to the first prompt sign is the prompt; without one, the line starts with the command.
  const typed = commandLine.replace(/^[^$%>#\u276f\u279c\u03bb]*[$%>#\u276f\u279c\u03bb]\s+/, '')
  const words = (typed.split(/\|\|?|&&|;/).pop() ?? '').trim().split(/\s+/)
  // The program itself, not its arguments: `npm run test` and `pytest test` do fail with 1.
  while (words.length > 1 && (/^\w+=/.test(words[0]) || /^(?:sudo|env|command|time|nice|nohup)$/.test(words[0]))) words.shift()
  const program = (words[0] ?? '').split('/').pop() ?? ''
  return ANSWERS_WITH_ONE.test(program) || (program === 'git' && /^(?:diff|grep)$/.test(words.slice(1).find(word => !word.startsWith('-')) ?? ''))
}

export function isFailure(end: CommandEnd, commandLine = ''): boolean {
  if (end.exitCode === null || end.exitCode === 0 || isInterrupt(end.exitCode)) return false
  return !(end.exitCode === 1 && answersWithExitOne(commandLine))
}

/** For "a long command finished" messages: 1m 12s, 45s. */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}

/** Lines for shells the app cannot set up: bash, and fish on another machine. zsh and fish panes report already; a second `D` mark is ignored. */
export const SHELL_SNIPPETS: Readonly<Record<'bash' | 'fish', string>> = {
  bash: String.raw`# Beads Station: report command ends (OSC 133), add to ~/.bashrc
PS0='\[\e]133;C\a\]'"$PS0"
PROMPT_COMMAND='printf "\e]133;D;%s\a" "$?";'"$PROMPT_COMMAND"`,
  fish: String.raw`# Beads Station: report command ends (OSC 133), add to ~/.config/fish/config.fish
function __bs_preexec --on-event fish_preexec; printf '\e]133;C\a'; end
function __bs_postexec --on-event fish_postexec; printf '\e]133;D;%s\a' $status; end`,
}
