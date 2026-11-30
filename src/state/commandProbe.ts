// Does the command a launcher types exist in the user's shell? (Code-d2o.1)
//
// The Gemini launcher types `gemini` by default, which most machines do not
// have (Google's CLI may be `agy`, or an alias such as `google`). Before a
// launcher types its line the app asks the user's own login shell whether the
// first word resolves (`command_probe` in command_probe.rs, which only looks
// the word up). The answer is cached for the session. A shell that cannot be
// asked never blocks a launcher: only a definite "not found" does.
//
// The cache also tells the rest of the app whether a command is Antigravity
// (`agy`, directly or through an alias), which decides if `--settings` and
// `--conversation` apply (agentHooks.ts).

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { LAUNCHERS, agentLaunchCommand, setSessionPreferences, type LauncherId } from './sessionPreferences'

export interface CommandAlternative { command: string; expansion: string | null }
export interface CommandProbe { word: string; found: boolean; expansion: string | null; alternatives: CommandAlternative[] }

const probes = new Map<string, Promise<CommandProbe | null>>()
const known = new Map<string, CommandProbe>()

/** The first word of a command line (`ccd --x` gives `ccd`). */
export function firstWord(command: string): string {
  return command.trim().split(/\s+/)[0] ?? ''
}

function baseName(word: string): string {
  return word.split('/').pop() ?? word
}

/**
 * Whether a command line starts Google Antigravity: `agy` itself, or a word the
 * shell probe showed to be an alias for it. Without a probe only the plain name counts.
 */
export function isAgyCommand(command: string): boolean {
  const word = firstWord(command)
  if (baseName(word) === 'agy') return true
  const expansion = known.get(word)?.expansion
  return expansion ? baseName(firstWord(expansion)) === 'agy' : false
}

/** Ask the shell about the first word of a command, once per session. Null when it cannot be asked. */
export function probeCommand(command: string, withAlternatives = false): Promise<CommandProbe | null> {
  const word = firstWord(command)
  if (!word) return Promise.resolve(null)
  const key = `${word}:${withAlternatives}`
  let probe = probes.get(key)
  if (!probe) {
    probe = invoke<CommandProbe>('command_probe', { word, alternatives: withAlternatives })
      .then(answer => {
        if (!answer || typeof answer.found !== 'boolean') return null
        const clean: CommandProbe = {
          word,
          found: answer.found,
          expansion: typeof answer.expansion === 'string' ? answer.expansion : null,
          alternatives: Array.isArray(answer.alternatives) ? answer.alternatives.filter(a => a && typeof a.command === 'string').map(a => ({ command: a.command, expansion: typeof a.expansion === 'string' ? a.expansion : null })) : [],
        }
        known.set(word, clean)
        return clean
      })
      // A backend without the command, or a shell that did not answer: do not block, and ask again later.
      .catch(() => { probes.delete(key); return null })
    probes.set(key, probe)
  }
  return probe
}

// ---------- the "command not found" popover ----------

export interface LauncherProblem { id: LauncherId; command: string; alternatives: CommandAlternative[] }

let problem: LauncherProblem | null = null
const listeners = new Set<() => void>()
function setProblem(next: LauncherProblem | null) {
  problem = next
  listeners.forEach(listener => listener())
}

export function useLauncherProblem(): LauncherProblem | null {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => problem, () => problem)
}

export function dismissLauncherProblem(): void { setProblem(null) }

/** Save an alternative as the launcher's command (Settings → Sessions) and close the popover. */
export function useLauncherAlternative(id: LauncherId, command: string): void {
  setSessionPreferences(id === 'claude' ? { claudeCommand: command } : id === 'codex' ? { codexCommand: command } : { geminiCommand: command })
  setProblem(null)
}

/**
 * Check that a launcher's command exists before it is typed. Returns true when
 * it may be typed (found, or the shell could not be asked); false after
 * showing the popover with what else might work.
 */
export async function preflightLauncher(id: LauncherId): Promise<boolean> {
  const command = agentLaunchCommand(id)
  const probe = await probeCommand(command, id === 'gemini')
  if (!probe || probe.found) {
    if (problem?.id === id) setProblem(null)
    return true
  }
  setProblem({ id, command, alternatives: probe.alternatives })
  return false
}

/** What a missing command is: the label the popover names. */
export function launcherLabel(id: LauncherId): string {
  return LAUNCHERS.find(item => item.id === id)?.label ?? id
}

export function __resetCommandProbeForTest(): void {
  probes.clear()
  known.clear()
  problem = null
  listeners.forEach(listener => listener())
}
