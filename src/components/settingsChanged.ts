// "Changed from the default" marks in Settings (0.2.7). Each row is named by
// its title (the first words of the row, as shown) and compared with the
// store's default. Pure: SettingsPanel passes in the current values.
//
// TODO(you): a new setting row only gets a dot once its title is listed here.

import { DEFAULT_CHARM, type CharmPreferences } from '../state/charmPreferences'
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from '../state/notificationPreferences'
import { DEFAULT_SESSION_PREFERENCES, type SessionPreferences } from '../state/sessionPreferences'
import { DEFAULT_TERMINAL_APPEARANCE, type TerminalAppearance } from '../state/terminalAppearance'
import { DEFAULT_UI_PREFERENCES, type UiPreferences } from '../state/uiPreferences'

export interface SettingsValues {
  terminal: TerminalAppearance
  charm: CharmPreferences
  notifications: NotificationPreferences
  session: SessionPreferences
  ui: UiPreferences
}

type Row<K extends keyof SettingsValues> = [title: string, store: K, keys: readonly (keyof SettingsValues[K])[]]
type AnyRow = Row<'terminal'> | Row<'charm'> | Row<'notifications'> | Row<'session'> | Row<'ui'>

export const CHANGE_ROWS: readonly AnyRow[] = [
  ['Developer view', 'ui', ['view']],
  ['Terminal font', 'terminal', ['fontFamily']],
  ['Font size', 'terminal', ['fontSize']],
  ['Line height', 'terminal', ['lineHeight']],
  ['Cursor shape', 'terminal', ['cursorStyle']],
  ['Blink cursor', 'terminal', ['cursorBlink']],
  ['Scrollback lines', 'terminal', ['scrollback']],
  ['Typed command colour', 'terminal', ['cmdColorMode', 'cmdColorCustom']],
  ['Copy on select', 'terminal', ['copyOnSelect']],
  ['macOS editing shortcuts', 'terminal', ['macEditingKeys']],
  ['No charm at all', 'charm', ['reduceAll']],
  ['Walking cat', 'charm', ['cat']],
  ['Agent mood face', 'charm', ['mascot']],
  ['Idle scenes', 'charm', ['idle']],
  ['Minutes before an idle scene', 'charm', ['idleMinutes']],
  ['Idle scene', 'charm', ['scene']],
  ['Idle scene area', 'charm', ['idleArea']],
  ['Pane notifications', 'notifications', ['enabled']],
  ['Notify when a background terminal goes quiet', 'notifications', ['notifyOnQuiet']],
  ['Switch to the pane that notified', 'notifications', ['autoSwitch']],
  ['macOS notifications in the background', 'notifications', ['systemNotifications']],
  ['Show the count on the Dock icon', 'notifications', ['dockBadge']],
  ['Claude on my phone (Remote Control)', 'notifications', ['phoneClaude']],
  ['Apple Reminders alerts (Experimental)', 'notifications', ['phoneReminders']],
  ['Wait before a reminder', 'notifications', ['phoneReminderDelaySeconds']],
  ['Count me as away after', 'notifications', ['phoneIdleMinutes']],
  ['Restore saved context on launch', 'session', ['restoreContextOnLaunch']],
  ['Keep terminals running when Beads Station quits (experimental)', 'session', ['keepTerminalsRunning']],
  ['Start agents in', 'session', ['chatSurface']],
  ['Claude Code command', 'session', ['claudeCommand']],
  ['Codex command', 'session', ['codexCommand']],
  ['Gemini command', 'session', ['geminiCommand']],
  ['Browser panes show pages in', 'session', ['browserEngine']],
  ['Editor command', 'session', ['editorCommand']],
  ['Obsidian vault folder', 'session', ['obsidianVaultPath']],
  ['Save a handoff note at … % used', 'session', ['handoffThreshold']],
  ['Keep a journal of prompts I send to agents', 'session', ['journalPrompts']],
  ['Watch headless child agents in a live split/floating view', 'session', ['watchHeadlessAgents']],
  ['Keep finished headless agents in the dock', 'session', ['keepFinishedHeadless']],
  ['Continue agent sessions automatically', 'session', ['autoResumeAgents']],
  ['Ask before resuming Claude', 'session', ['askBeforeResume']],
  ['Confirm destructive actions', 'session', ['confirmDestructiveActions']],
]

const DEFAULTS: SettingsValues = {
  terminal: DEFAULT_TERMINAL_APPEARANCE,
  charm: DEFAULT_CHARM,
  notifications: DEFAULT_NOTIFICATION_PREFERENCES as NotificationPreferences,
  session: DEFAULT_SESSION_PREFERENCES as SessionPreferences,
  ui: DEFAULT_UI_PREFERENCES as UiPreferences,
}

/** Titles of the rows whose value differs from its default. */
export function changedSettingTitles(current: SettingsValues, defaults: SettingsValues = DEFAULTS): Set<string> {
  const changed = new Set<string>()
  for (const [title, store, keys] of CHANGE_ROWS) {
    const now = current[store] as unknown as Record<string, unknown>
    const then = defaults[store] as unknown as Record<string, unknown>
    if ((keys as readonly string[]).some(key => JSON.stringify(now[key]) !== JSON.stringify(then[key]))) changed.add(title)
  }
  return changed
}

/** A row's title as shown: the first text inside its first span (the `<small>` hint is not part of it). */
export function rowTitle(row: Element): string {
  const label = row.querySelector(':scope > span')
  return (label?.firstChild?.textContent ?? '').trim()
}
