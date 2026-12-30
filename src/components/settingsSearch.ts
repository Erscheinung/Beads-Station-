// Pure grouping and live-search logic for SettingsPanel.

export const SETTINGS_SECTIONS = [
  'General',
  'Appearance',
  'Terminal',
  'Notifications',
  'Charm',
  'Keyboard shortcuts',
  'Sessions',
  'Todoist',
  'Local Qwen (KC AI)',
  'Recipes',
  'About',
] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export interface SettingsGroup {
  label: string
  sections: readonly SettingsSection[]
}

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { label: 'Workspace', sections: ['General', 'Appearance', 'Terminal'] },
  { label: 'Behavior', sections: ['Notifications', 'Charm', 'Keyboard shortcuts'] },
  { label: 'Agents & Tools', sections: ['Sessions', 'Todoist', 'Local Qwen (KC AI)', 'Recipes'] },
  { label: 'App', sections: ['About'] },
]

export const SECTION_KEYWORDS: Record<SettingsSection, string> = {
  General: 'workspace developer explorer board view',
  Appearance: 'theme colors match system appearance light dark auto designer developer interface scale density compact comfortable reset font size line height paper look shuffle',
  Terminal: 'typed command colour color orange prompt zsh highlight font size line height cursor shape blink scrollback history split unsplit zoom close nerd icons editing shortcuts command arrow option click shift enter copy on select',
  Notifications: 'pane notification ring bell done finished waiting attention auto switch dock badge quiet sound sounds audio volume chime subagent responded alert mute hooks claude antigravity macos phone iphone remote control push approve away idle lock presence apple reminders icloud alert',
  Charm: 'cat pixel mascot face kaomoji idle screensaver scene aquarium rain stars night sky bonsai warp beads life city lighthouse fireflies orbits planets empty areas full window fun animation climb reduce motion',
  'Keyboard shortcuts': 'commands bindings keys reset terminal pane focus switch resize fullscreen arrow tiling leader',
  Sessions: 'handoff note budget limit context percent prompt journal history crash lost backup obsidian vault notes pinned claude codex gemini provider chat resume agents confirm confirmation destructive close launch command flags yolo skip permissions worktree browser editor nvim headless auto continue',
  Todoist: 'todoist task handoff send token api key keychain project section priority integration',
  'Local Qwen (KC AI)': 'qwen kc ai local model loopback localhost 127.0.0.1 server url embed dock panel designer tab placement',
  Recipes: 'recording replay interaction recipe steps binding import export undo',
  About: 'version release build beads station update download check crash log',
}

/** Sections that offer a one-click "Reset this section" action in the header. */
export const RESETTABLE_SECTIONS: ReadonlySet<SettingsSection> = new Set([
  'General',
  'Appearance',
  'Terminal',
  'Notifications',
  'Charm',
  'Keyboard shortcuts',
  'Sessions',
  'Local Qwen (KC AI)',
])

export function sectionMatchesQuery(section: SettingsSection, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return true
  return `${section} ${SECTION_KEYWORDS[section]}`.toLowerCase().includes(q)
}

/** Matching sections, best first: a word that starts with the query beats a match inside a word ("cat" in "notification"). */
export function matchingSections(rawQuery: string): SettingsSection[] {
  const q = rawQuery.trim().toLowerCase()
  const matches = SETTINGS_SECTIONS.filter(section => sectionMatchesQuery(section, rawQuery))
  if (!q) return matches
  const wordStart = (section: SettingsSection) => `${section} ${SECTION_KEYWORDS[section]}`.toLowerCase().split(/\s+/).some(word => word.startsWith(q))
  return [...matches.filter(wordStart), ...matches.filter(section => !wordStart(section))]
}

/**
 * Returns true if a specific setting row should remain visible under the active
 * search query. If the query is empty OR matches the section title itself (e.g.
 * searching "terminal" while viewing Terminal), every row in the section stays
 * visible. Otherwise, only rows whose searchable text matches every query token
 * are shown.
 */
export function rowMatchesQuery(section: SettingsSection, rawQuery: string, rowText: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return true
  if (section.toLowerCase().includes(q)) return true
  const haystack = rowText.toLowerCase()
  return q.split(/\s+/).every(token => haystack.includes(token))
}
