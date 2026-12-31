// Agent configuration explorer (Code-d2o.4): one place to see what Claude
// Code, Codex and Gemini/Antigravity are configured with, globally and in the
// open workspace: settings, instruction files, agents, skills, commands, MCP.
//
// Files come from agent_config.rs, which lists only known config locations,
// never credential files, and masks secret values before the text reaches the
// page. A file with a masked value cannot be saved from here; "Open in editor"
// hands it to the user's own editor. The common settings have controls of their
// own (AgentQuickSettings).
// Opens from a launcher's right-click menu or the palette.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getProject, getActiveProjectId } from '../state/projects'
import { openInEditor } from '../lib/openInEditor'
import { LAUNCHERS, type LauncherId } from '../state/sessionPreferences'
import { ProviderMark } from './ProviderMark'
import { AgentQuickSettings } from './AgentQuickSettings'

export interface ConfigEntry { root: 'global' | 'project'; rel: string; group: string; display: string; path: string }
interface ConfigFile { display: string; path: string; text: string; truncated: boolean; masked: number; revision?: string }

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
  /** The text being edited; null while reading. */
  const [draft, setDraft] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [saved, setSaved] = useState(false)
  const project = getActiveProjectId()
  const workspace = project ? getProject(project)?.path ?? null : null

  const dirty = draft !== null && file !== null && draft !== file.text

  useEffect(() => { if (provider) setTab(provider) }, [provider])

  useEffect(() => {
    if (!provider) return
    let cancelled = false
    setEntries(null); setSelected(null); setFile(null); setError(null)
    invoke<ConfigEntry[]>('agent_config_list', { provider: tab, workspace })
      .then(list => { if (!cancelled) { setEntries(list ?? []) } })
      .catch(failure => { if (!cancelled) { setEntries([]); setError(String(failure)) } })
    return () => { cancelled = true }
  }, [provider, tab, workspace])

  useEffect(() => {
    setDraft(null); setSaved(false); setFile(null); setError(null)
    if (!selected) return
    let cancelled = false
    invoke<ConfigFile>('agent_config_read', { provider: tab, root: selected.root, rel: selected.rel, workspace })
      .then(read => { if (!cancelled) setFile(read) })
      .catch(failure => { if (!cancelled) setError(String(failure)) })
    return () => { cancelled = true }
  }, [selected, tab, workspace, reload])

  useEffect(() => {
    if (!provider) return
    const onKey = (event: KeyboardEvent) => {
      // Escape leaves the editor first, and never throws away what was typed.
      if (event.key === 'Escape') {
        event.stopPropagation()
        if (dirty) return
        if (draft !== null) setDraft(null); else closeAgentConfig()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [provider, dirty, draft])

  const save = () => {
    if (!selected || !file || draft === null || !dirty) return
    const text = draft
    invoke<string>('agent_config_save', { provider: tab, root: selected.root, rel: selected.rel, workspace, text, revision: file.revision ?? '' })
      .then(revision => { setFile({ ...file, text, revision }); setDraft(null); setError(null); setSaved(true) })
      .catch(failure => setError(String(failure)))
  }
  const leave = (then: () => void) => { if (!dirty) then() }

  const sections = useMemo(() => groupEntries(entries ?? []), [entries])
  if (!provider) return null

  return <div className="bs-shortcuts__overlay" onMouseDown={() => leave(closeAgentConfig)}>
    <div className="bs-shortcuts bs-agentconfig" role="dialog" aria-label="Agent configuration" data-testid="agent-config" onMouseDown={event => event.stopPropagation()}>
      <header>
        <strong>Agent configuration</strong>
        <span className="bs-agentconfig__spacer" />
        <div role="tablist" aria-label="Agent" className="bs-agentconfig__tabs">
          {LAUNCHERS.map(({ id, label }) => <button key={id} role="tab" aria-selected={tab === id} disabled={dirty} onClick={() => setTab(id)}><span style={{ color: `var(--bs-${id})`, display: 'inline-flex' }}><ProviderMark id={id} size={14} /></span>{label}</button>)}
        </div>
      </header>
      <div className="bs-agentconfig__body">
        <nav className="bs-agentconfig__tree" aria-label="Configuration files">
          <button aria-current={selected ? undefined : 'true'} disabled={dirty} onClick={() => setSelected(null)}>Quick settings</button>
          {entries === null && <p className="bs-agentconfig__muted">Looking…</p>}
          {entries !== null && sections.length === 0 && <p className="bs-agentconfig__muted">No configuration found for this agent{workspace ? ' here or in your home folder' : ''}.</p>}
          {sections.map(section => <section key={section.root}>
            <h4>{section.root === 'global' ? 'Your settings (all projects)' : 'This workspace'}</h4>
            {section.groups.map(group => <div key={group.group} className="bs-agentconfig__group">
              <h5>{group.group}</h5>
              {group.entries.map(entry => <button key={`${entry.root}:${entry.rel}`} title={entry.display}
                disabled={dirty}
                aria-current={selected?.root === entry.root && selected.rel === entry.rel ? 'true' : undefined}
                onClick={() => setSelected(entry)}>{entryLabel(entry)}</button>)}
            </div>)}
          </section>)}
        </nav>
        <article className="bs-agentconfig__view" aria-label={selected ? 'File' : 'Quick settings'}>
          {!selected && <AgentQuickSettings key={tab} provider={tab} workspace={workspace} />}
          {error && <p role="alert" className="bs-agentconfig__muted">{error}</p>}
          {selected && <div className="bs-agentconfig__filebar">
            <code>{file?.display ?? selected.display}</code>
            {file && file.masked > 0 && <span className="bs-agentconfig__muted">{file.masked} secret value{file.masked === 1 ? '' : 's'} hidden</span>}
            <span className="bs-agentconfig__spacer" />
            {saved && <span className="bs-agentconfig__muted" role="status">Saved. The previous version is kept.</span>}
            {draft !== null ? <>
              <button onClick={() => { setDraft(null); if (error) setReload(count => count + 1) }}>{dirty ? 'Discard changes' : 'Stop editing'}</button>
              <button className="bs-agentconfig__save" disabled={!dirty} onClick={save}>Save</button>
            </> : <>
              {file && !file.truncated && file.masked === 0 && file.revision && <button onClick={() => { setDraft(file.text); setSaved(false) }}>Edit</button>}
              <button onClick={() => { closeAgentConfig(); void openInEditor({ path: selected.path }) }}>Open in editor</button>
            </>}
          </div>}
          {file && draft !== null && <textarea autoFocus aria-label={`Edit ${file.display}`} spellCheck={false} value={draft} onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); save() } }} />}
          {file && draft === null && <pre data-testid="agent-config-text">{file.text}{file.truncated ? '\n… (longer than 256 KB; open it in the editor to see the rest)' : ''}</pre>}
        </article>
      </div>
    </div>
  </div>
}
