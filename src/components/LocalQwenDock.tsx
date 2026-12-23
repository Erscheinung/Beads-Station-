// Local Qwen (KC AI) as a floating card above the Terminal statusline.
// Renders nothing (and so loads nothing) unless the integration is on, the
// terminal shortcut is placed, and the user opened the dock with a click.

import { useCallback, useState } from 'react'
import { LocalQwenEmbed, type LocalQwenStatus } from './LocalQwenEmbed'
import { ProviderMark } from './ProviderMark'
import { openDesignerView } from '../state/designerNav'
import { setLocalQwenDockOpen, showLocalQwenDesignerTab, showLocalQwenShortcut, useLocalQwenDockOpen, useLocalQwenPreferences } from '../state/localQwen'
import { useUiCustomization } from '../state/uiCustomization'
import './LocalQwenDock.css'

export function LocalQwenDock({ repoPath }: { repoPath: string }) {
  const prefs = useLocalQwenPreferences()
  const open = useLocalQwenDockOpen()
  if (!prefs.enabled || !showLocalQwenShortcut(prefs) || !open) return null
  return <LocalQwenDockCard repoPath={repoPath} />
}

function LocalQwenDockCard({ repoPath }: { repoPath: string }) {
  const prefs = useLocalQwenPreferences()
  const customization = useUiCustomization()
  const [status, setStatus] = useState<LocalQwenStatus>({ ready: false })
  const onStatusChange = useCallback((next: LocalQwenStatus) => setStatus(next), [])
  const close = () => setLocalQwenDockOpen(false)
  const repo = status.repo
  const repoLabel = repo?.name ? `${repo.name}${repo.branch ? ` · ${repo.branch}` : ''}` : repo?.branch ?? ''
  const repoTitle = repoLabel ? `${repoLabel}${repo?.dirty ? ' (uncommitted changes)' : ''}` : ''

  return <section className="bs-qwen-dock" role="complementary" aria-label="Local Qwen (KC AI)" data-testid="local-qwen-dock">
    <header className="bs-qwen-dock__head">
      <div className="bs-qwen-dock__identity">
        <ProviderMark id="qwen" size={14} className="bs-qwen-dock__mark" />
        <span className="bs-qwen-dock__title">Qwen</span>
        <span className="bs-qwen-dock__badge" title="Runs on this computer">Local</span>
      </div>
      {repoLabel && <span className="bs-qwen-dock__repo" aria-label={`Repository ${repoTitle}`} title={repoTitle}>
        {repo?.name && <span className="bs-qwen-dock__repo-name">{repo.name}</span>}
        {repo?.name && repo?.branch && <span className="bs-qwen-dock__repo-sep" aria-hidden>·</span>}
        {repo?.branch && <span className="bs-qwen-dock__repo-branch">{repo.branch}</span>}
        {repo?.dirty && <span className="bs-qwen-dock__dirty" aria-label="uncommitted changes" title="Uncommitted changes">●</span>}
      </span>}
      <span className="bs-qwen-dock__spacer" />
      <div className="bs-qwen-dock__actions">
        {showLocalQwenDesignerTab(prefs) && <button type="button" className="bs-qwen-dock__btn bs-qwen-dock__btn--designer" onClick={() => { close(); openDesignerView('qwen') }} aria-label="Open in Designer" title="Open Local Qwen as a Designer tab"><span className="bs-qwen-dock__btn-label">Open in Designer</span></button>}
        <button type="button" className="bs-qwen-dock__btn bs-qwen-dock__btn--hide" onClick={close} aria-label="Hide" title="Hide the panel (the top-bar Qwen button opens it again)"><span className="bs-qwen-dock__btn-label">Hide</span></button>
        <button type="button" className="bs-qwen-dock__btn bs-qwen-dock__btn--icon" onClick={close} aria-label="Close Local Qwen" title="Close"><span className="codicon codicon-close" aria-hidden /></button>
      </div>
    </header>
    <div className="bs-qwen-dock__body">
      <LocalQwenEmbed mode="dock" initialView={prefs.dockDefaultView} repoPath={repoPath} look={customization.designerLook} onStatusChange={onStatusChange} />
    </div>
  </section>
}
