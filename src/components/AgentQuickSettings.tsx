// The settings people change most, as controls. Each change is written at once
// to the CLI's own file (agent_config.rs keeps a backup and touches one key);
// a session that is already running keeps what it started with.

import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { LauncherId } from '../state/sessionPreferences'
import { LimitsLeft } from './UsageCard'

type Value = string | boolean
type Settings = Record<string, Value>
interface Field {
  key: string
  label: string
  note?: string
  /** Choices, `true` for a switch, or free text with suggestions. */
  kind: readonly (readonly [value: string, label: string])[] | 'switch' | { suggest: readonly string[] }
}

const EFFORT = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']] as const

// Modes that skip every check are left out on purpose: set those in the file.
export const QUICK_SETTINGS: Record<LauncherId, { file: string; perWorkspace: boolean; fields: readonly Field[] }> = {
  claude: { file: '.claude/settings.json', perWorkspace: true, fields: [
    { key: 'model', label: 'Model', note: 'An alias or a full model name.', kind: { suggest: ['opus', 'sonnet', 'haiku'] } },
    { key: 'effortLevel', label: 'Effort', note: 'More effort takes longer and uses more of your limit.', kind: EFFORT },
    { key: 'permissions.defaultMode', label: 'Before it acts', kind: [['manual', 'Ask me'], ['acceptEdits', 'Edit files without asking'], ['plan', 'Plan first'], ['auto', 'Decide by itself']] },
    { key: 'alwaysThinkingEnabled', label: 'Always think first', kind: 'switch' },
    { key: 'inputNeededNotifEnabled', label: 'Notify when it needs an answer', kind: 'switch' },
    { key: 'agentPushNotifEnabled', label: 'Let it send push notifications', kind: 'switch' },
  ] },
  codex: { file: '.codex/config.toml', perWorkspace: true, fields: [
    { key: 'model', label: 'Model', kind: { suggest: [] } },
    { key: 'model_reasoning_effort', label: 'Effort', note: 'More effort takes longer and uses more of your limit.', kind: EFFORT.slice(0, 4) },
    { key: 'approval_policy', label: 'Before it acts', kind: [['untrusted', 'Ask for anything unusual'], ['on-request', 'Ask when it decides to'], ['never', 'Never ask']] },
    { key: 'sandbox_mode', label: 'It can change', kind: [['read-only', 'Nothing'], ['workspace-write', 'Files in the workspace']] },
    { key: 'hide_agent_reasoning', label: 'Hide its reasoning', kind: 'switch' },
  ] },
  gemini: { file: '.gemini/antigravity-cli/settings.json', perWorkspace: false, fields: [
    { key: 'model', label: 'Model', kind: { suggest: [] } },
    { key: 'allowNonWorkspaceAccess', label: 'Reach files outside the workspace', kind: 'switch' },
  ] },
}

export function AgentQuickSettings({ provider, workspace }: { provider: LauncherId; workspace: string | null }) {
  const { file, perWorkspace, fields } = QUICK_SETTINGS[provider]
  const [root, setRoot] = useState<'global' | 'project'>('global')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null)
  const scope = perWorkspace && workspace ? root : 'global'

  useEffect(() => {
    let cancelled = false
    setSettings(null); setStatus(null)
    invoke<Settings>('agent_config_settings', { provider, root: scope, workspace })
      .then(found => { if (!cancelled) setSettings(found ?? {}) })
      .catch(failure => { if (!cancelled) setStatus({ text: String(failure), failed: true }) })
    return () => { cancelled = true }
  }, [provider, scope, workspace])

  // What is on screen now: an answer about another scope must not change it.
  const shown = `${provider}:${scope}:${workspace}`
  const latestShown = useRef(shown)
  latestShown.current = shown

  const change = (field: Field, value: Value | null) => {
    if (!settings || value === (settings[field.key] ?? null)) return
    const put = (to: Value | null) => setSettings(now => {
      const next = { ...now }
      if (to === null) delete next[field.key]; else next[field.key] = to
      return next
    })
    const before = settings[field.key] ?? null
    put(value)
    invoke('agent_config_set', { provider, root: scope, workspace, key: field.key, value })
      .then(() => { if (latestShown.current === shown) setStatus({ text: `${field.label} saved. New sessions use it.` }) })
      .catch(failure => {
        const text = String(failure)
        if (latestShown.current !== shown) { setStatus({ text: `${field.label} was not saved for ${scope === 'global' ? 'all projects' : 'this workspace'}. ${text}`, failed: true }); return }
        put(before)
        setStatus({ text, failed: true })
      })
  }

  return <div className="bs-quickset" data-testid="agent-quick-settings">
    <div className="bs-quickset__head">
      {perWorkspace && workspace && <div role="group" aria-label="Applies to" className="bs-agentconfig__tabs">
        <button aria-pressed={scope === 'global'} onClick={() => setRoot('global')}>All projects</button>
        <button aria-pressed={scope === 'project'} onClick={() => setRoot('project')}>This workspace</button>
      </div>}
      <LimitsLeft provider={provider} />
    </div>
    {settings && fields.map(field => {
      const value = settings[field.key]
      return <label className="bs-quickset__row" key={field.key}>
        <span>{field.label}{field.note && <small>{field.note}</small>}</span>
        {field.kind === 'switch'
          ? <select aria-label={field.label} value={value === undefined ? '' : String(value)} onChange={event => change(field, event.target.value === '' ? null : event.target.value === 'true')}>
              <option value="">Default</option><option value="true">On</option><option value="false">Off</option>
            </select>
          : 'suggest' in field.kind
            ? <TextSetting key={`${scope}:${String(value)}`} field={field.label} value={typeof value === 'string' ? value : ''} suggest={field.kind.suggest} save={text => change(field, text || null)} />
            : <select aria-label={field.label} value={typeof value === 'string' ? value : ''} onChange={event => change(field, event.target.value || null)}>
                <option value="">Default</option>
                {field.kind.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                {typeof value === 'string' && !field.kind.some(([id]) => id === value) && <option value={value}>{value}</option>}
              </select>}
      </label>
    })}
    <p className={status?.failed ? 'bs-quickset__failed' : 'bs-agentconfig__muted'} role={status?.failed ? 'alert' : 'status'}>
      {status?.text ?? <>Saved in <code>{scope === 'global' ? '~/' : ''}{file}</code>. The previous version is kept.</>}
    </p>
  </div>
}

function TextSetting({ field, value, suggest, save }: { field: string; value: string; suggest: readonly string[]; save: (text: string) => void }) {
  const [text, setText] = useState(value)
  const list = `quickset-${field.replace(/\W+/g, '-')}`
  return <>
    <input aria-label={field} value={text} placeholder="Default" list={suggest.length ? list : undefined} spellCheck={false} autoComplete="off"
      onChange={event => setText(event.target.value)} onBlur={() => save(text.trim())}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); save(text.trim()) } }} />
    {suggest.length > 0 && <datalist id={list}>{suggest.map(item => <option key={item} value={item} />)}</datalist>}
  </>
}
