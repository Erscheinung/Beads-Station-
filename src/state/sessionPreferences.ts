import { useSyncExternalStore } from 'react'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export interface SessionPreferences {
  askBeforeResume: boolean
  restoreContextOnLaunch: boolean
  confirmDestructiveActions: boolean
  /** Shells live in a background terminal host and survive quitting the app. */
  keepTerminalsRunning: boolean
  /** Where a started agent lives: a terminal pane, or the bottom chat panel. */
  chatSurface: 'terminal' | 'panel'
  /** What is typed into the pane to start each CLI, flags included. */
  claudeCommand: string
  codexCommand: string
  geminiCommand: string
  /** How browser panes show pages: a native web view (default) or a sandboxed iframe. */
  browserEngine: 'native' | 'frame'
  /** Typed before a file path to open it; `+LINE` is added for vi-style editors. */
  editorCommand: string
  /**
   * Opt-in exception to "agents start on a click only": a restored agent pane
   * whose exact conversation is known reopens its CLI when the pane is shown.
   */
  autoResumeAgents: boolean
  /** An Obsidian vault (any folder of markdown notes) that Pinned lists and renders read-only. Empty: none. */
  obsidianVaultPath: string
  /** Save a handoff note when an agent's context or 5-hour limit reaches this percent. 0 = off. */
  handoffThreshold: number
  /** Keep every prompt submitted in an agent pane in a journal file, so a crash never loses a long one. */
  journalPrompts: boolean
  /** Automatically watch headless child agents (codex exec, claude -p, agy -p) in a split/floating live viewer. */
  watchHeadlessAgents: boolean
  /** Keep finished headless agents in the dock until dismissed (default: they clear a few seconds after exit). */
  keepFinishedHeadless: boolean
  /**
   * Opt-in exception: automatically send the continue prompt when a 5-hour
   * session limit resets, capped at `autoContinueMaxTurns` per session.
   */
  autoContinueAtReset: boolean
  /** Prompt typed and submitted when auto-continue fires at limit reset. */
  autoContinuePrompt: string
  /** Safety cap on automatic continues per pane (1–20). */
  autoContinueMaxTurns: number
}

/** The CLIs the top bar can start. Gemini has no session reading yet. */
export type LauncherId = 'claude' | 'codex' | 'gemini'
export const LAUNCHERS: readonly { id: LauncherId; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'gemini', label: 'Gemini' },
]

const STORAGE_KEY = 'beads-station.session-preferences'
const DEFAULTS: SessionPreferences = {
  askBeforeResume: true,
  restoreContextOnLaunch: true,
  confirmDestructiveActions: true,
  keepTerminalsRunning: false,
  chatSurface: 'terminal',
  claudeCommand: 'claude',
  codexCommand: 'codex',
  geminiCommand: 'gemini',
  browserEngine: 'native',
  editorCommand: 'nvim',
  autoResumeAgents: false,
  obsidianVaultPath: '',
  handoffThreshold: 95,
  journalPrompts: true,
  watchHeadlessAgents: true,
  keepFinishedHeadless: false,
  autoContinueAtReset: false,
  autoContinuePrompt: 'continue',
  autoContinueMaxTurns: 3,
}

function load(): SessionPreferences {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<SessionPreferences>
    return {
      askBeforeResume: parsed.askBeforeResume !== false,
      restoreContextOnLaunch: parsed.restoreContextOnLaunch !== false,
      confirmDestructiveActions: parsed.confirmDestructiveActions !== false,
      keepTerminalsRunning: parsed.keepTerminalsRunning === true,
      chatSurface: parsed.chatSurface === 'panel' ? 'panel' : 'terminal',
      claudeCommand: typeof parsed.claudeCommand === 'string' ? parsed.claudeCommand : DEFAULTS.claudeCommand,
      codexCommand: typeof parsed.codexCommand === 'string' ? parsed.codexCommand : DEFAULTS.codexCommand,
      geminiCommand: typeof parsed.geminiCommand === 'string' ? parsed.geminiCommand : DEFAULTS.geminiCommand,
      browserEngine: parsed.browserEngine === 'frame' ? 'frame' : 'native',
      editorCommand: typeof parsed.editorCommand === 'string' ? parsed.editorCommand : DEFAULTS.editorCommand,
      autoResumeAgents: parsed.autoResumeAgents === true,
      obsidianVaultPath: typeof parsed.obsidianVaultPath === 'string' ? parsed.obsidianVaultPath : DEFAULTS.obsidianVaultPath,
      handoffThreshold: typeof parsed.handoffThreshold === 'number' && Number.isFinite(parsed.handoffThreshold) ? Math.min(100, Math.max(0, Math.round(parsed.handoffThreshold))) : DEFAULTS.handoffThreshold,
      journalPrompts: parsed.journalPrompts !== false,
      watchHeadlessAgents: parsed.watchHeadlessAgents !== false,
      keepFinishedHeadless: parsed.keepFinishedHeadless === true,
      autoContinueAtReset: parsed.autoContinueAtReset === true,
      autoContinuePrompt: typeof parsed.autoContinuePrompt === 'string' && parsed.autoContinuePrompt.trim() ? parsed.autoContinuePrompt : DEFAULTS.autoContinuePrompt,
      autoContinueMaxTurns: typeof parsed.autoContinueMaxTurns === 'number' && Number.isFinite(parsed.autoContinueMaxTurns) ? Math.min(20, Math.max(1, Math.round(parsed.autoContinueMaxTurns))) : DEFAULTS.autoContinueMaxTurns,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

let state = load()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): SessionPreferences {
  return state
}

export function useSessionPreferences(): SessionPreferences {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function resetSessionPreferences(): void {
  state = { ...DEFAULTS }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* optional */ }
  persistDurableUserConfigKey(STORAGE_KEY)
  listeners.forEach(listener => listener())
}

export function setSessionPreferences(next: Partial<SessionPreferences>): void {
  const updated = { ...state, ...next }
  if ((Object.keys(updated) as (keyof SessionPreferences)[]).every(key => updated[key] === state[key])) return
  state = updated
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* optional */ }
  persistDurableUserConfigKey(STORAGE_KEY)
  listeners.forEach(listener => listener())
}

/** Synchronous boot-time read used before React mounts the workspace stores. */
export function shouldRestoreContextOnLaunch(): boolean {
  return state.restoreContextOnLaunch
}

/** The command line for an agent CLI. An empty setting means the plain CLI. */
export function agentLaunchCommand(provider: LauncherId): string {
  const command = provider === 'claude' ? state.claudeCommand : provider === 'codex' ? state.codexCommand : state.geminiCommand
  return command.trim() || provider
}

/** The editor a file path is opened with. An empty setting means nvim. */
export function editorCommand(): string {
  return state.editorCommand.trim() || 'nvim'
}

/** Synchronous read used when a restored agent pane is shown. */
export function shouldAutoResumeAgents(): boolean {
  return state.autoResumeAgents
}

/** Percent at which a handoff note is saved; 0 means never. */
export function handoffThreshold(): number {
  return state.handoffThreshold
}

export function shouldJournalPrompts(): boolean {
  return state.journalPrompts
}

export function shouldWatchHeadlessAgents(): boolean {
  return state.watchHeadlessAgents
}

export function shouldKeepFinishedHeadless(): boolean {
  return state.keepFinishedHeadless
}

export function autoContinueConfig(): { enabled: boolean; prompt: string; maxTurns: number } {
  return {
    enabled: state.autoContinueAtReset,
    prompt: state.autoContinuePrompt.trim() || 'continue',
    maxTurns: state.autoContinueMaxTurns,
  }
}

/** The Obsidian vault folder, or empty. */
export function obsidianVaultPath(): string {
  return state.obsidianVaultPath.trim()
}

/** Synchronous read used when a pane's shell is about to start. */
export function shouldKeepTerminalsRunning(): boolean {
  return state.keepTerminalsRunning
}

export function subscribeSessionPreferences(listener: () => void): () => void {
  return subscribe(listener)
}

/** Synchronous read for lifecycle actions that may arrive outside React. */
export function shouldConfirmDestructiveActions(): boolean {
  return state.confirmDestructiveActions
}

export type ObservedProvider = 'claude' | 'codex'

export function providerSessionKey(provider: ObservedProvider, bridge: string): string {
  return provider === 'claude' ? claudeResumeKey(bridge) : `bs.codex.thread:${bridge}`
}

export function observedProviderSession(provider: ObservedProvider, bridge: string): string | null {
  try {
    const value = localStorage.getItem(providerSessionKey(provider, bridge))
    return value?.trim() ? value.trim() : null
  } catch {
    return null
  }
}

export function rememberObservedProviderSession(provider: ObservedProvider, bridge: string, value: string): void {
  const observed = value.trim()
  if (!observed) return
  try { localStorage.setItem(providerSessionKey(provider, bridge), observed) } catch { /* optional */ }
}

export function clearObservedProviderSession(provider: ObservedProvider, bridge: string): void {
  try { localStorage.removeItem(providerSessionKey(provider, bridge)) } catch { /* optional */ }
}

export function claudeResumeKey(bridge: string): string {
  return `bs.claude.session:${bridge}`
}

export function observedClaudeSession(bridge: string): string | null {
  return observedProviderSession('claude', bridge)
}

export function clearObservedClaudeSession(bridge: string): void {
  clearObservedProviderSession('claude', bridge)
}

/** Arguments for claude_start derived solely from a provider-observed id. */
export function claudeStartSession(bridge: string): { sessionId: string; resume: boolean } {
  const sessionId = observedClaudeSession(bridge)
  return { sessionId: sessionId ?? '', resume: sessionId !== null }
}

/** Defaults, for "changed from default" marks in Settings (0.2.7). */
export const DEFAULT_SESSION_PREFERENCES: Readonly<SessionPreferences> = DEFAULTS
