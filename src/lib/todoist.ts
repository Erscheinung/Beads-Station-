// Optional Todoist handoff (Code-r5t.6). Off by default. Nothing here posts on its own:
// `openTodoistDraft` only opens the draft dialog, and the dialog's Send button is the
// one caller of `createTodoistTask`. The token lives in Rust; the page never sees it.

import { invoke } from '@tauri-apps/api/core'
import { useSyncExternalStore } from 'react'
import { persistDurableUserConfigKey } from './durableUserConfig'
import { abbreviatePathsIn } from './abbreviatePath'
import type { Issue } from '../types/issue'

export interface TodoistPreferences {
  enabled: boolean
  /** Empty: the account's Inbox. */
  projectId: string
  sectionId: string
  /** Todoist's own scale: 1 normal … 4 urgent. */
  priority: number
}

const STORAGE_KEY = 'beads-station.todoist-preferences'
const DEFAULTS: TodoistPreferences = { enabled: false, projectId: '', sectionId: '', priority: 1 }

function load(): TodoistPreferences {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<TodoistPreferences>
    return {
      enabled: p.enabled === true,
      projectId: typeof p.projectId === 'string' ? p.projectId : '',
      sectionId: typeof p.sectionId === 'string' ? p.sectionId : '',
      priority: typeof p.priority === 'number' && p.priority >= 1 && p.priority <= 4 ? Math.round(p.priority) : 1,
    }
  } catch { return { ...DEFAULTS } }
}

let state = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function useTodoistPreferences(): TodoistPreferences {
  return useSyncExternalStore(subscribe, () => state, () => state)
}
export function todoistPreferences(): TodoistPreferences { return state }
export function todoistEnabled(): boolean { return state.enabled }

export function setTodoistPreferences(next: Partial<TodoistPreferences>): void {
  const updated = { ...state, ...next }
  if ((Object.keys(updated) as (keyof TodoistPreferences)[]).every(k => updated[k] === state[k])) return
  state = updated
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* optional */ }
  persistDurableUserConfigKey(STORAGE_KEY)
  listeners.forEach(l => l())
}

export function __resetTodoistPreferencesForTest(): void { state = { ...DEFAULTS }; listeners.forEach(l => l()) }

// ---------- drafts ----------

export interface TodoistDraft {
  title: string
  description: string
  projectId: string
  sectionId: string
  priority: number
}

const TITLE_MAX = 500
const DESCRIPTION_MAX = 15_000

/** Home folder prefixes become `~`; also covers /home/<user> and C:\Users\<user>. */
export function tildify(text: string): string {
  return abbreviatePathsIn(text).replace(/\/home\/[^/\s'"]+/g, '~').replace(/[A-Za-z]:\\Users\\[^\\\s'"]+/g, '~')
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

function withDefaults(title: string, description: string): TodoistDraft {
  return { title: clip(tildify(title).replace(/\s+/g, ' ').trim(), TITLE_MAX), description: clip(tildify(description).trim(), DESCRIPTION_MAX), projectId: state.projectId, sectionId: state.sectionId, priority: state.priority }
}

/** A bead (bd issue) as a task: its title, its description and a `bd` id line. */
export function beadToDraft(issue: Pick<Issue, 'id' | 'title' | 'description' | 'acceptance_criteria' | 'status' | 'priority'>): TodoistDraft {
  const parts = [issue.description?.trim(), issue.acceptance_criteria?.trim() ? `Acceptance criteria:\n${issue.acceptance_criteria.trim()}` : '', `bd: ${issue.id} (${issue.status}, P${issue.priority})`]
  return withDefaults(issue.title, parts.filter(Boolean).join('\n\n'))
}

/** A handoff note as a task: titled by workspace and time, body is the note's text. */
export function handoffToDraft(input: { workspaceName: string; provider: string; markdown: string }): TodoistDraft {
  const body = input.markdown.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^# .*\n+/, '')
  return withDefaults(`Handoff: ${input.workspaceName} (${input.provider})`, body)
}

const BEAD_IN_TEXT = /\b[A-Z][A-Za-z0-9_]*-[a-z0-9]{2,}(?:\.[a-z0-9]+)*\b/g
const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini' }

/**
 * 0.2.7: an agent session that just ended, as a task draft. Built only from
 * the CLI's own transcript (no model is asked): the opening prompt is the
 * title, the last reply and the files it touched are the body, and any bd ids
 * mentioned are listed. Always opened for editing; never sent by itself.
 */
export function sessionToDraft(input: {
  provider: string
  workspaceName: string
  turns: readonly { role: 'user' | 'assistant'; blocks: readonly { kind: string; text?: string }[]; files?: readonly string[] }[]
}): TodoistDraft {
  const textOf = (turn: (typeof input.turns)[number]) => turn.blocks.filter(block => block.kind === 'text').map(block => block.text ?? '').join('\n').trim()
  const firstPrompt = input.turns.find(turn => turn.role === 'user' && textOf(turn))
  const lastReply = [...input.turns].reverse().find(turn => turn.role === 'assistant' && textOf(turn))
  const files = [...new Set(input.turns.flatMap(turn => turn.files ?? []))]
  const beads = [...new Set(input.turns.flatMap(turn => textOf(turn).match(BEAD_IN_TEXT) ?? []))].slice(0, 12)
  const provider = PROVIDER_NAMES[input.provider] ?? input.provider
  const opening = firstPrompt ? textOf(firstPrompt).split('\n')[0].slice(0, 90) : 'session'
  const parts = [
    lastReply ? `Where it ended:\n${textOf(lastReply).slice(0, 1500)}` : '',
    files.length ? `Files touched:\n${files.slice(0, 20).map(file => `- ${file}`).join('\n')}${files.length > 20 ? `\n- and ${files.length - 20} more` : ''}` : '',
    beads.length ? `bd: ${beads.join(', ')}` : '',
    `${provider} session in ${input.workspaceName}`,
  ]
  return withDefaults(`Follow up: ${opening}`, parts.filter(Boolean).join('\n\n'))
}

/** The page may show the Todoist actions only when the user turned the feature on. */
export function canOfferTodoist(prefs: Pick<TodoistPreferences, 'enabled'> = state): boolean { return prefs.enabled }

// ---------- dialog request ----------

export const TODOIST_DRAFT_EVENT = 'todoist:draft'

/** Opens the editable draft dialog. A no-op while the feature is off. Sends nothing. */
export function openTodoistDraft(draft: TodoistDraft): boolean {
  if (!state.enabled) return false
  window.dispatchEvent(new CustomEvent<TodoistDraft>(TODOIST_DRAFT_EVENT, { detail: draft }))
  return true
}

// ---------- native bridge ----------

export interface TodoistStatus { configured: boolean; source: 'omarchy-file' | 'keychain' | 'file' | null; problem?: string | null }
export interface TodoistNamed { id: string; name: string }
export interface CreatedTask { id: string; url: string }

export const todoistStatus = () => invoke<TodoistStatus>('todoist_status')
export const todoistSetToken = (token: string) => invoke<TodoistStatus>('todoist_set_token', { token })
export const todoistRemoveToken = () => invoke<TodoistStatus>('todoist_remove_token')
export const todoistProjects = () => invoke<TodoistNamed[]>('todoist_projects')
export const todoistSections = (projectId: string) => invoke<TodoistNamed[]>('todoist_sections', { projectId })
export const createTodoistTask = (draft: TodoistDraft) => invoke<CreatedTask>('todoist_create_task', {
  draft: { content: draft.title, description: draft.description, projectId: draft.projectId || null, sectionId: draft.sectionId || null, priority: draft.priority },
})

export function sourceLabel(source: TodoistStatus['source']): string {
  return source === 'omarchy-file' ? 'your Todoist token file' : source === 'keychain' ? 'the macOS Keychain' : source === 'file' ? 'a private file in the app config folder' : ''
}
