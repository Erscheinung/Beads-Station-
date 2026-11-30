// Agent configuration explorer (Code-d2o.4): one place to see what Claude
// Code, Codex and Gemini/Antigravity are configured with, globally and in the
// open workspace: settings, instruction files, agents, skills, commands, MCP.
//
// Read-only. Files come from agent_config.rs, which lists only known config
// locations, never credential files, and masks secret values before the text
// reaches the page. "Open in editor" hands the file to the user's own editor.
// Opens from a launcher's right-click menu or the palette.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getProject, getActiveProjectId } from '../state/projects'
import { openInEditor } from '../lib/openInEditor'
import { LAUNCHERS, type LauncherId } from '../state/sessionPreferences'

export interface ConfigEntry { root: 'global' | 'project'; rel: string; group: string; display: string; path: string }
interface ConfigFile { display: string; path: string; text: string; truncated: boolean; masked: number }

// ---------- open state ----------

let openProvider: LauncherId | null = null
const listeners = new Set<() => void>()
export function openAgentConfig(provider: LauncherId): void { openProvider = provider; listeners.forEach(l => l()) }
export function closeAgentConfig(): void { openProvider = null; listeners.forEach(l => l()) }
function useOpenProvider(): LauncherId | null {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => openProvider, () => null)
}

const GROUP_ORDER = ['Settings', 'Instructions', 'Agents', 'Skills', 'Commands', 'MCP', 'Extensions']

/** Entries grouped by root, then by section in a fixed order. Pure, for tests. */
export function groupEntries(entries: ConfigEntry[]): { root: 'global' | 'project'; groups: { group: string; entries: ConfigEntry[] }[] }[] {
  return (['global', 'project'] as const).map(root => {
    const mine = entries.filter(entry => entry.root === root)
    const rank = (group: string) => { const index = GROUP_ORDER.indexOf(group); return index < 0 ? GROUP_ORDER.length : index }
    const names = [...new Set(mine.map(entry => entry.group))].sort((a, b) => rank(a) - rank(b))
    return { root, groups: names.map(group => ({ group, entries: mine.filter(entry => entry.group === group) })) }
  }).filter(section => section.groups.length > 0)
}

/** A short name for a file in the tree: the skill or agent name, or the file name. */
export function entryLabel(entry: ConfigEntry): string {
  const parts = entry.rel.split('/')
  if (parts[parts.length - 1] === 'SKILL.md' && parts.length >= 2) return parts[parts.length - 2]
  return parts[parts.length - 1]
}

export function AgentConfigExplorer() {
  const provider = useOpenProvider()
  const [tab, setTab] = useState<LauncherId>('claude')
  const [entries, setEntries] = useState<ConfigEntry[] | null>(null)
  const [selected, setSelected] = useState<ConfigEntry | null>(null)
  const [file, setFile] = useState<ConfigFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const project = getActiveProjectId()
  const workspace = project ? getProject(project)?.path ?? null : null

  useEffect(() => { if (provider) setTab(provider) }, [provider])

  useEffect(() => {
    if (!provider) return
    let cancelled = false
    setEntries(null); setSelected(null); setFile(null); setError(null)
    invoke<ConfigEntry[]>('agent_config_list', { provider: tab, workspace })
      .then(list => { if (!cancelled) { setEntries(list ?? []); setSelected((list ?? [])[0] ?? null) } })
      .catch(failure => { if (!cancelled) { setEntries([]); setError(String(failure)) } })
    return () => { cancelled = true }
  }, [provider, tab, workspace])

  useEffect(() => {
    if (!selected) { setFile(null); return }
    let cancelled = false
    setFile(null)
    invoke<ConfigFile>('agent_config_read', { provider: tab, root: selected.root, rel: selected.rel, workspace })
      .then(read => { if (!cancelled) setFile(read) })
      .catch(failure => { if (!cancelled) setError(String(failure)) })
    return () => { cancelled = true }
  }, [selected, tab, workspace])

  useEffect(() => {
    if (!provider) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); closeAgentConfig() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [provider])

  const sections = useMemo(() => groupEntries(entries ?? []), [entries])
  if (!provider) return null

  return <div className="bs-shortcuts__overlay" onMouseDown={closeAgentConfig}>
    <div className="bs-shortcuts bs-agentconfig" role="dialog" aria-label="Agent configuration" data-testid="agent-config" onMouseDown={event => event.stopPropagation()}>
      <header>
        <strong>Agent configuration</strong>
        <span>Read-only. Secret values are hidden. Esc closes.</span>
        <span className="bs-agentconfig__spacer" />
        <div role="tablist" aria-label="Agent" className="bs-agentconfig__tabs">
          {LAUNCHERS.map(({ id, label }) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
      </header>
      <div className="bs-agentconfig__body">
        <nav className="bs-agentconfig__tree" aria-label="Configuration files">
          {entries === null && <p className="bs-agentconfig__muted">Looking…</p>}
          {entries !== null && sections.length === 0 && <p className="bs-agentconfig__muted">No configuration found for this agent{workspace ? ' here or in your home folder' : ''}.</p>}
          {sections.map(section => <section key={section.root}>
            <h4>{section.root === 'global' ? 'Your settings (all projects)' : 'This workspace'}</h4>
            {section.groups.map(group => <div key={group.group} className="bs-agentconfig__group">
              <h5>{group.group}</h5>
              {group.entries.map(entry => <button key={`${entry.root}:${entry.rel}`} title={entry.display}
                aria-current={selected?.root === entry.root && selected.rel === entry.rel ? 'true' : undefined}
                onClick={() => setSelected(entry)}>{entryLabel(entry)}</button>)}
            </div>)}
          </section>)}
        </nav>
        <article className="bs-agentconfig__view" aria-label="File">
          {error && <p role="alert" className="bs-agentconfig__muted">{error}</p>}
          {selected && <div className="bs-agentconfig__filebar">
            <code>{file?.display ?? selected.display}</code>
            {file && file.masked > 0 && <span className="bs-agentconfig__muted">{file.masked} secret value{file.masked === 1 ? '' : 's'} hidden</span>}
            <span className="bs-agentconfig__spacer" />
            <button onClick={() => { closeAgentConfig(); void openInEditor({ path: selected.path }) }}>Open in editor</button>
          </div>}
          {file && <pre data-testid="agent-config-text">{file.text}{file.truncated ? '\n… (longer than 256 KB; open it in the editor to see the rest)' : ''}</pre>}
        </article>
      </div>
    </div>
  </div>
}
