import { useEffect, useState } from 'react'
import { setLocalQwenPreferences, useLocalQwenPreferences, validateLoopbackUrl, type LocalQwenPlacement, type LocalQwenView } from '../state/localQwen'

export function LocalQwenSettings() {
  const prefs = useLocalQwenPreferences()
  // What is typed; only a valid loopback origin is saved.
  const [draft, setDraft] = useState(prefs.url)
  useEffect(() => { setDraft(prefs.url) }, [prefs.url])
  const checked = validateLoopbackUrl(draft)
  const urlHelpId = 'local-qwen-url-help'
  const urlErrorId = 'local-qwen-url-error'

  // Saved on blur or Enter only: typing passes through valid-looking ports
  // (:3090 → :309 → :30) that must not be stored or reload an open embed.
  const commitUrl = () => {
    if (checked.valid) {
      setLocalQwenPreferences({ url: checked.origin })
      setDraft(checked.origin)
    }
  }

  return <>
    <p className="bs-settings__intro">Off by default. When on, your own KC AI server on this computer can be opened as a docked panel in the Terminal or as a Designer tab. Beads Station never starts that server and makes no network calls for it while this is off; when on, the page is loaded only when you open it.</p>
    <label className="bs-settings__row"><span>Enable Local Qwen (KC AI)<small>Adds a Qwen button to the top bar and a Local Qwen Designer tab, depending on placement.</small></span><input aria-label="Enable Local Qwen (KC AI)" type="checkbox" checked={prefs.enabled} onChange={e => setLocalQwenPreferences({ enabled: e.target.checked })} /></label>
    <label className="bs-settings__row bs-qwen-settings__url-row"><span className="bs-qwen-settings__label">Local server URL<small id={urlHelpId}>Loopback only: http://127.0.0.1:&lt;port&gt; or http://localhost:&lt;port&gt;. Saved when you press Enter or leave the field. Default http://127.0.0.1:3090.</small></span>
      <input className="bs-qwen-settings__url" aria-label="Local server URL" type="url" spellCheck={false} autoComplete="off" value={draft} aria-invalid={!checked.valid} aria-describedby={checked.valid ? urlHelpId : `${urlHelpId} ${urlErrorId}`} onChange={e => setDraft(e.target.value)} onBlur={commitUrl} onKeyDown={e => { if (e.key === 'Enter') commitUrl() }} />
    </label>
    {!checked.valid && <p id={urlErrorId} className="bs-settings__note bs-qwen-settings__error" role="alert">{checked.error} Still using {prefs.url}.</p>}
    <label className="bs-settings__row"><span>Placement<small>Where Local Qwen can be opened from.</small></span>
      <select aria-label="Local Qwen placement" value={prefs.placement} onChange={e => setLocalQwenPreferences({ placement: e.target.value as LocalQwenPlacement })}>
        <option value="both">Terminal button and Designer tab</option>
        <option value="terminal-shortcut">Terminal button only</option>
        <option value="designer-tab">Designer tab only</option>
      </select>
    </label>
    <label className="bs-settings__row"><span>Default dock view<small>What the docked panel shows when it opens.</small></span>
      <select aria-label="Default Local Qwen dock view" value={prefs.dockDefaultView} onChange={e => setLocalQwenPreferences({ dockDefaultView: e.target.value as LocalQwenView })}>
        <option value="chat">Chat</option>
        <option value="overview">Overview</option>
        <option value="jobs">Jobs</option>
      </select>
    </label>
  </>
}
