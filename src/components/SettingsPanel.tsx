import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { SHELL_SNIPPETS } from '../lib/osc133'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { changedSettingTitles, rowTitle } from './settingsChanged'
import { createPortal } from 'react-dom'
import { closeSettings, consumeSettingsSection, useSettingsOpen } from '../state/settings'
import { ensureSystemNotificationPermission } from '../lib/systemNotifications'
import { setAgentHooksInstalled, useAgentHooks } from '../state/agentHooks'
import { leaderChords } from '../state/leaderTree'
import { COMMANDS, eventBinding, resetBindings, setBinding, shortcutLabel, useCommandBindings } from '../state/commands'
import { BUNDLED_THEMES, setThemePalette, applyCatalogueTheme, defaultThemeFor, useCustomThemes, useViewThemes, useMatchSystem, setMatchSystem, useThemeToggleMode, setThemeToggleMode, type ThemeToggleMode } from '../state/theme'
import { paletteAppearance } from '../lib/themeImport'
import { resetUiPreferences, setBeadsView, useUiPreferences, type BeadsView } from '../state/uiPreferences'
import { resetSessionPreferences, useSessionPreferences, setSessionPreferences } from '../state/sessionPreferences'
import { resetTerminalAppearance, TERMINAL_FONTS, setTerminalAppearance, useTerminalAppearance, resolveCmdColor, HEX_COLOR, type CmdColorMode, type TextContrast } from '../state/terminalAppearance'
import { themeLabel } from '../themes/catalogueLoader'
import { ThemeBrowser, ThemeGrid, cardFromPalette } from './ThemePicker'
import { getSkin, type Skin } from '../state/skin'
import './SettingsPanel.css'
import { safeListen } from '../lib/listenerRegistry'
import { openSettings } from '../state/settings'
import { providerAvailability, providerLabel, setInteractiveChatProvider, useInteractiveChatProvider, useNativeProviderAvailability, type InteractiveChatProvider } from '../state/chatProviders'
import { resetUiCustomization, setUiCustomization, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_STEP, useUiCustomization } from '../state/uiCustomization'
import { RecipeSettings } from './RecipeSettings'
import { TodoistSettings } from './TodoistSettings'
import { PhoneSettings } from './PhoneSettings'
import { LocalQwenSettings } from './LocalQwenSettings'
import { resetLocalQwenPreferences } from '../state/localQwen'
import appPackage from '../../package.json'
import { resetCharmPreferences, setCharmPreferences, useCharmPreferences, CAT_COATS, SCENE_IDS, SCENE_LABEL, IDLE_MINUTES_RANGE, prefersReducedMotion, type IdleArea, type SceneId, type CatCoat } from '../state/charmPreferences'
import { resetNotificationPreferences, setNotificationPreferences, useNotificationPreferences, SOUND_NAMES, type SoundEvent, type SoundName } from '../state/notificationPreferences'
import { matchingSections, RESETTABLE_SECTIONS, rowMatchesQuery, SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsSection } from './settingsSearch'
import { previewSound } from '../lib/sounds'
import { abbreviatePath } from '../lib/abbreviatePath'
import { clearAllPaneNotifications, usePaneNotifications } from '../state/paneNotifications'
import { checkForUpdates, downloadUpdate, setCheckForUpdatesOnLaunch, useAppUpdate, useCheckForUpdatesOnLaunch, type UpdateState, prepareUpdate, restartToUpdate } from '../state/appUpdate'

function updateSummary(update: UpdateState): string {
  switch (update.status) {
    case 'idle': return 'Not checked yet'
    case 'checking': return 'Checking…'
    case 'current': return update.info.latest ? `Up to date (latest release is ${update.info.latest})` : 'No published release found'
    case 'available': return `${update.info.latest} is available`
    case 'downloading': return `Downloading ${update.info.latest}…`
    case 'downloaded': return `${update.info.latest} downloaded and opened in Finder`
    case 'preparing': return `Downloading and checking ${update.info.latest}…`
    case 'ready': return `${update.info.latest} is ready to install`
    case 'error': return 'Could not check'
  }
}

const RELEASE_NOTES_URL = 'https://github.com/Erscheinung/Beads-Station-/releases'

const TERMINAL_PANE_COMMAND_IDS = new Set([
  'fullscreen',
  'focusLeft',
  'focusRight',
  'focusUp',
  'focusDown',
  'resizeLeft',
  'resizeRight',
  'resizeUp',
  'resizeDown',
  'terminalFontLarger',
  'terminalFontSmaller',
  'terminalFontReset',
])
export function SettingsPanel() {
  const open = useSettingsOpen()
  const dialog = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<SettingsSection>('General')
  // Cmd+K "Settings: Charm" and friends open on that section.
  useEffect(() => {
    if (!open) return
    const wanted = consumeSettingsSection()
    if (wanted && (SETTINGS_SECTIONS as readonly string[]).includes(wanted)) setSection(wanted as SettingsSection)
  }, [open])
  const [resetNotice, setResetNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [recording, setRecording] = useState<string | null>(null)
  const [systemDenied, setSystemDenied] = useState(false)
  const [crashLog, setCrashLog] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    invoke<string | null>('app_last_crash').then(value => setCrashLog(typeof value === 'string' ? value : null)).catch(() => {})
  }, [open])
  const agentHooks = useAgentHooks()
  const [error, setError] = useState('')
  const bindings = useCommandBindings()
  const viewThemes = useViewThemes()
  const [themeView, setThemeView] = useState<Skin>(getSkin)
  const palette = viewThemes[themeView]
  const customThemes = useCustomThemes()
  const allThemes = useMemo(() => [...BUNDLED_THEMES, ...Object.values(customThemes)], [customThemes])
  const themeCards = useMemo(() => allThemes.map(cardFromPalette), [allThemes])
  const [browseThemes, setBrowseThemes] = useState(false)
  const matchSystem = useMatchSystem()
  const themeToggleMode = useThemeToggleMode()
  const [settingsSearch, setSettingsSearch] = useState('')
  const ui = useUiPreferences()
  const session = useSessionPreferences()
  const interactiveProvider = useInteractiveChatProvider()
  const providerStatuses = useNativeProviderAvailability()
  const appearance = useTerminalAppearance()
  const customization = useUiCustomization()
  const notificationPrefs = useNotificationPreferences()
  const charmPrefs = useCharmPreferences()
  const waitingPanes = usePaneNotifications().size
  const update = useAppUpdate()
  const checkOnLaunch = useCheckForUpdatesOnLaunch()
  const visibleCommands = COMMANDS.filter(c => c.label.toLowerCase().includes(search.toLowerCase()))
  const terminalPaneCommands = visibleCommands.filter(c => TERMINAL_PANE_COMMAND_IDS.has(c.id))
  const otherCommands = visibleCommands.filter(c => !TERMINAL_PANE_COMMAND_IDS.has(c.id))
  const renderShortcut = (c: (typeof COMMANDS)[number]) => <div className="bs-settings__row" key={c.id}>
    <span>{c.label}</span>
    <div className="bs-settings__binding">
      <button aria-label={`Shortcut for ${c.label}`} onClick={() => { setRecording(c.id); setError('') }} onKeyDown={e => {
        // Handle keyboard activation on keydown so the capture state is
        // visible immediately, including in WebViews that do not synthesize
        // a button click until after their focus transition.
        if (recording !== c.id && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          setRecording(c.id)
          setError('')
        }
      }}>
        <kbd>{recording === c.id ? 'Press shortcut…' : shortcutLabel(bindings[c.id]) || 'Not set'}</kbd>
        {recording !== c.id && <span className="bs-settings__change-binding">{bindings[c.id] ? 'Change' : 'Set'}</span>}
      </button>
      <button aria-label={`Clear shortcut for ${c.label}`} disabled={!bindings[c.id]} onClick={() => { setBinding(c.id, ''); setRecording(current => current === c.id ? null : current); setError('') }}>Clear</button>
    </div>
  </div>

  // Shortcut capture must not depend on the recorder button retaining focus.
  // macOS can move focus while a Command chord is being delivered (and the
  // dialog's focus handling can do the same when it is opened from a menu).
  // Listen in the capture phase for the duration of a recording so the chord
  // is consumed before xterm, the global vim keymap, or another focused input
  // can claim it. This also makes pointer and keyboard activation equivalent.
  useEffect(() => {
    if (!recording) return
    const onRecordingKeyDown = (event: KeyboardEvent) => {
      // Plain Tab cancels capture and keeps dialog focus traversal usable.
      // With Command or Control it is a chord like any other.
      if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey) {
        setRecording(null)
        setError('')
        event.stopPropagation()
        return
      }

      event.preventDefault()
      event.stopPropagation()

      if (event.key === 'Escape') {
        setRecording(null)
        setError('')
        return
      }

      // A modifier by itself is not a shortcut. Keep the visible recording
      // state while waiting for the non-modifier key, without showing a
      // misleading validation error or leaking the modifier to the app.
      if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return

      const binding = eventBinding(event)
      if (!binding) {
        setError('Include Command or Control in the shortcut.')
        return
      }

      const failure = setBinding(recording, binding)
      setError(failure || '')
      if (!failure) setRecording(null)
    }
    window.addEventListener('keydown', onRecordingKeyDown, true)
    return () => window.removeEventListener('keydown', onRecordingKeyDown, true)
  }, [recording])

  // Closing the dialog must always end an in-progress capture. Otherwise a
  // later reopen can show a stale "Press shortcut…" state with no visible
  // recorder button to own the key events.
  useEffect(() => {
    if (!open) {
      setRecording(null)
      setError('')
    }
  }, [open])
  useEffect(() => {
    let disposed = false
    let release: (() => void) | undefined
    void safeListen('settings:open', () => openSettings()).then(unlisten => { if (disposed) unlisten(); else release = unlisten }).catch(() => {})
    return () => { disposed = true; release?.() }
  }, [])
  useEffect(() => {
    const onOpenRecipes = () => setSection('Recipes')
    const onShowAbout = () => setSection('About')
    window.addEventListener('recipes:open', onOpenRecipes)
    window.addEventListener('settings:show-about', onShowAbout)
    return () => {
      window.removeEventListener('recipes:open', onOpenRecipes)
      window.removeEventListener('settings:show-about', onShowAbout)
    }
  }, [])
  useEffect(() => {
    if (open) { setThemeView(getSkin()); dialog.current?.showModal(); return () => { dialog.current?.close() } }
  }, [open])
  const matchedSections = useMemo(() => matchingSections(settingsSearch), [settingsSearch])
  // 0.2.7: a dot on rows changed from their default, and "Show changed only".
  const [changedOnly, setChangedOnly] = useState(false)
  const changedTitles = useMemo(() => changedSettingTitles({ terminal: appearance, charm: charmPrefs, notifications: notificationPrefs, session, ui }), [appearance, charmPrefs, notificationPrefs, session, ui])
  const mainRef = useRef<HTMLElement>(null)
  // How many rows in the visible section are changed, so "Changed only" can say
  // so instead of showing an empty page. Set only when it differs: no render loop.
  const [changedHere, setChangedHere] = useState(0)
  useLayoutEffect(() => {
    let count = 0
    mainRef.current?.querySelectorAll('.bs-settings__row').forEach(row => {
      if (changedTitles.has(rowTitle(row))) { row.setAttribute('data-changed', 'true'); count += 1 }
      else row.removeAttribute('data-changed')
    })
    if (count !== changedHere) setChangedHere(count)
  })
  const showRow = (text: string) => rowMatchesQuery(section, settingsSearch, text)
  const resetCurrentSection = () => {
    switch (section) {
      case 'General': resetUiPreferences(); break
      case 'Appearance':
        setThemePalette(defaultThemeFor(themeView), themeView)
        setMatchSystem({ enabled: false })
        setThemeToggleMode('series')
        resetUiCustomization()
        break
      case 'Terminal': resetTerminalAppearance(); break
      case 'Notifications': resetNotificationPreferences(); break
      case 'Charm': resetCharmPreferences(); break
      case 'Keyboard shortcuts': resetBindings(); setError(''); break
      case 'Sessions': resetSessionPreferences(); setInteractiveChatProvider('claude'); break
      case 'Local Qwen (KC AI)': resetLocalQwenPreferences(); break
      default: return
    }
    setResetNotice(`${section} reset to defaults`)
    setTimeout(() => setResetNotice(current => (current === `${section} reset to defaults` ? null : current)), 2200)
  }

  if (!open) return null
  return createPortal(<dialog ref={dialog} className="bs-settings" aria-labelledby="settings-title" onCancel={() => { setRecording(null); closeSettings() }} onClick={e => { if (e.target === e.currentTarget) closeSettings() }}>
    <div className="bs-settings__shell">
      <nav aria-label="Settings categories">
        <h2 id="settings-title">Settings</h2>
        <div className="bs-settings__search-wrap">
          <input className="bs-settings__search" aria-label="Search settings" placeholder="Find settings…" value={settingsSearch} onChange={e => {
            const query = e.target.value
            setSettingsSearch(query)
            // Follow the search: if this section has nothing for it, show the first one that does.
            const matches = matchingSections(query)
            if (query.trim() && matches.length > 0 && !matches.includes(section)) setSection(matches[0])
          }} />
          {settingsSearch && <button type="button" className="bs-settings__search-clear" aria-label="Clear settings search" onClick={() => setSettingsSearch('')}>×</button>}
        </div>
        <div className="bs-settings__nav-groups">
          {SETTINGS_GROUPS.map(group => {
            const items = group.sections.filter(s => matchedSections.includes(s))
            if (items.length === 0) return null
            return <div key={group.label} className="bs-settings__nav-group" role="group" aria-label={group.label}>
              <span className="bs-settings__nav-group-label">{group.label}</span>
              {items.map(s => (
                <button key={s} aria-current={section === s ? 'page' : undefined} onClick={() => { setSection(s); setRecording(null); setError('') }}>
                  {s}
                </button>
              ))}
            </div>
          })}
        </div>
        {settingsSearch && matchedSections.length === 0 && <span role="status">No matching settings</span>}
        <p>Beads Station<br /><span>Preferences save automatically</span></p>
      </nav>
      <main ref={mainRef} className={changedOnly ? 'bs-settings--changed-only' : undefined}>
        <header>
          <h3>{section}</h3>
          <div className="bs-settings__header-actions">
            <button type="button" className="bs-settings__changed-toggle" aria-pressed={changedOnly} data-testid="settings-changed-only" onClick={() => setChangedOnly(value => !value)}
              title="Only rows you changed from the default (marked with a dot)">Changed only ({changedTitles.size})</button>
            {RESETTABLE_SECTIONS.has(section) && (
              <button type="button" className="bs-settings__reset-btn" data-testid="settings-reset-section" onClick={resetCurrentSection}>
                Reset this section
              </button>
            )}
            <button aria-label="Close settings" onClick={closeSettings}>Done</button>
          </div>
        </header>
        {resetNotice && <p className="bs-settings__reset-notice" role="status">{resetNotice}</p>}
        {changedOnly && changedHere === 0 && (
          <p className="bs-settings__changed-empty" data-testid="settings-changed-empty">
            Nothing in {section} differs from the default.{changedTitles.size > 0 ? ' Rows with a dot in other sections are the ones you changed.' : ''}
          </p>
        )}
        {settingsSearch.trim() && !matchedSections.includes(section) && matchedSections.length > 0 && (
          <div className="bs-settings__search-banner" data-testid="settings-search-matches">
            <span>No matches in {section}. Matching sections:</span>
            <div className="bs-settings__search-jumps">
              {matchedSections.map(s => (
                <button key={s} type="button" onClick={() => setSection(s)}>Open {s}</button>
              ))}
            </div>
          </div>
        )}
        {section === 'General' && <>
          <p className="bs-settings__intro">Make this workspace feel at home.</p>
          <label className="bs-settings__row"><span>Developer view<small>Choose which ticket surfaces appear beside the terminal.</small></span><select value={ui.view} onChange={e => setBeadsView(e.target.value as BeadsView)}><option value="terminal-only">Terminal only</option><option value="explorer">Explorer</option><option value="board">Board</option><option value="both">Explorer and board</option></select></label>
          <p className="bs-settings__note">Open folders and manage discovery roots from the workspace picker. These preferences apply across workspaces.</p>
        </>}
        {section === 'Appearance' && <>
          <p className="bs-settings__intro">Choose independent themes for Developer and Designer. Menus and dialogs follow the view you are using.</p>
          <label className="bs-settings__row"><span>Theme for view<small>Editing the other view leaves the current colors in place.</small></span><select aria-label="Theme for view" value={themeView} onChange={e => setThemeView(e.target.value as Skin)}><option value="terminal">Developer</option><option value="designer">Designer</option></select></label>
          <label className="bs-settings__row"><span>Toggle theme goes<small>"Toggle theme" in the palette moves to the next theme in the list, or shuffles through all of them without repeating one until each was shown.</small></span><select aria-label="Toggle theme goes" value={themeToggleMode} onChange={e => setThemeToggleMode(e.target.value as ThemeToggleMode)}><option value="series">In order</option><option value="shuffle">Shuffle</option></select></label>
          <label className="bs-settings__row"><span>Match system appearance<small>Follow macOS light and dark mode live, using the two themes below for every view.</small></span><input aria-label="Match system appearance" type="checkbox" checked={matchSystem.enabled} onChange={e => setMatchSystem({ enabled: e.target.checked })} /></label>
          {matchSystem.enabled && <>
            <label className="bs-settings__row"><span>Light mode theme</span><select aria-label="Light mode theme" value={matchSystem.light} onChange={e => setMatchSystem({ light: e.target.value })}>{allThemes.filter(t => paletteAppearance(t) === 'light').map(t => <option key={t.name} value={t.name}>{themeLabel(t.name)}</option>)}</select></label>
            <label className="bs-settings__row"><span>Dark mode theme</span><select aria-label="Dark mode theme" value={matchSystem.dark} onChange={e => setMatchSystem({ dark: e.target.value })}>{allThemes.filter(t => paletteAppearance(t) === 'dark').map(t => <option key={t.name} value={t.name}>{themeLabel(t.name)}</option>)}</select></label>
            <p className="bs-settings__note">While this is on, the choices below are kept but not shown.</p>
          </>}
          <p className="bs-settings__views" aria-live="polite">
            <span data-current={themeView === 'terminal'}>Developer view: <strong>{themeLabel(viewThemes.terminal)}</strong></span>
            <span data-current={themeView === 'designer'}>Designer view: <strong>{themeLabel(viewThemes.designer)}</strong></span>
          </p>
          <ThemeGrid cards={themeCards} current={palette} onPick={card => setThemePalette(card.id, themeView)} />
          <p className="bs-settings__row">
            <button type="button" aria-expanded={browseThemes} onClick={() => setBrowseThemes(open => !open)}>{browseThemes ? 'Hide all themes' : 'Browse all themes...'}</button>
            <button onClick={() => setThemePalette(defaultThemeFor(themeView), themeView)}>Reset this view’s theme</button>
          </p>
          {browseThemes && <ThemeBrowser current={palette} livePreview={themeView === getSkin()} onClose={() => setBrowseThemes(false)} onUse={p => applyCatalogueTheme(p, themeView)} />}
          <div className="bs-settings__customization" aria-labelledby="interface-customization-title">
            <h4 id="interface-customization-title">Interface</h4>
            <p className="bs-settings__note">Adjusts application chrome text and spacing. Terminal canvas measurement and terminal font settings stay independent.</p>
            <label className="bs-settings__row" htmlFor="interface-scale">
              <span>Interface scale<small>Choose a comfortable reading size for menus, tabs and other application chrome.</small></span>
              <span className="bs-settings__range-control"><input id="interface-scale" aria-label="Interface scale" type="range" min={UI_SCALE_MIN} max={UI_SCALE_MAX} step={UI_SCALE_STEP} value={customization.interfaceScale} onChange={e => setUiCustomization({ interfaceScale: Number(e.currentTarget.value) })} /><output htmlFor="interface-scale">{customization.interfaceScale}%</output></span>
            </label>
            <label className="bs-settings__row" htmlFor="designer-look">
              <span>Designer look<small>Paper gives the Designer quiet paper and graphite ink, like a notebook. Terminals keep their own colours.</small></span>
              <select id="designer-look" aria-label="Designer look" value={customization.designerLook} onChange={e => setUiCustomization({ designerLook: e.currentTarget.value === 'paper' ? 'paper' : 'standard' })}>
                <option value="standard">Standard (follows the theme)</option>
                <option value="paper">Paper</option>
              </select>
            </label>
            <label className="bs-settings__row" htmlFor="interface-density">
              <span>Interface density<small>Compact uses less spacing; comfortable keeps more room between controls.</small></span>
              <select id="interface-density" aria-label="Interface density" value={customization.density} onChange={e => setUiCustomization({ density: e.currentTarget.value as typeof customization.density })}>
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
            <button onClick={resetUiCustomization}>Reset interface customization</button>
          </div>
        </>}
        {(section === 'Appearance' || section === 'Terminal') && <>
          {section === 'Terminal' && <p className="bs-settings__intro">Changes apply to existing shells in both views. Applications such as Neovim can override the cursor.</p>}
          {showRow('Terminal font Nerd Font icons LazyVim prompts file trees') && <label className="bs-settings__row"><span>Terminal font<small>Nerd Font icons (LazyVim, prompts, file trees) are bundled and work with every choice.</small></span><select value={appearance.fontFamily} onChange={e => setTerminalAppearance({ fontFamily: e.target.value })}>{TERMINAL_FONTS.map(f => <option key={f}>{f}</option>)}</select></label>}
          {showRow('Font size text larger smaller') && <label className="bs-settings__row"><span>Font size<small>{[bindings.terminalFontLarger, bindings.terminalFontSmaller, bindings.terminalFontReset].filter(Boolean).map(shortcutLabel).join(' · ') || 'Shortcuts can be set under Keyboard shortcuts.'}</small></span><input aria-label="Font size" type="number" min="10" max="24" value={appearance.fontSize} onChange={e => { const n = Number(e.target.value); if (n >= 10 && n <= 24) setTerminalAppearance({ fontSize: n }) }} /></label>}
          {showRow('Line height spacing') && <label className="bs-settings__row"><span>Line height</span><input aria-label="Line height" type="number" min="1" max="1.8" step="0.1" value={appearance.lineHeight} onChange={e => { const n = Number(e.target.value); if (n >= 1 && n <= 1.8) setTerminalAppearance({ lineHeight: n }) }} /></label>}
        </>}
        {section === 'Terminal' && <>
          {showRow('Cursor shape block bar underline') && <label className="bs-settings__row"><span>Cursor shape</span><select aria-label="Cursor shape" value={appearance.cursorStyle} onChange={e => setTerminalAppearance({ cursorStyle: e.target.value as 'block' | 'bar' | 'underline' })}><option value="block">Block</option><option value="bar">Bar</option><option value="underline">Underline</option></select></label>}
          {showRow('Blink cursor') && <label className="bs-settings__row"><span>Blink cursor</span><input aria-label="Blink cursor" type="checkbox" checked={appearance.cursorBlink} onChange={e => setTerminalAppearance({ cursorBlink: e.target.checked })} /></label>}
          {showRow('Scrollback lines history memory') && <label className="bs-settings__row"><span>Scrollback lines<small>More history uses more memory per terminal. Reducing this trims older output.</small></span><input aria-label="Scrollback lines" type="number" min="100" max="50000" step="100" value={appearance.scrollback} onChange={e => setTerminalAppearance({ scrollback: Number(e.target.value) })} /></label>}
          {showRow('Typed command colour color orange prompt zsh highlight') && <label className="bs-settings__row"><span>Typed command colour<small>Colours what you type at the prompt so it stands apart from output. Applies to new shells only; open a new pane to see a change. If you use zsh-syntax-highlighting or similar, its own colours win over this.</small></span><span className="bs-settings__range-control"><select aria-label="Typed command colour" value={appearance.cmdColorMode} onChange={e => setTerminalAppearance({ cmdColorMode: e.target.value as CmdColorMode })}><option value="theme">Theme default ({resolveCmdColor({ ...appearance, cmdColorMode: 'theme' }) ?? 'none'})</option><option value="custom">Custom</option><option value="off">Off</option></select>{appearance.cmdColorMode === 'custom' && <input aria-label="Typed command colour hex" type="text" size={8} maxLength={7} defaultValue={appearance.cmdColorCustom} aria-invalid={!HEX_COLOR.test(appearance.cmdColorCustom)} onChange={e => { if (HEX_COLOR.test(e.target.value)) setTerminalAppearance({ cmdColorCustom: e.target.value }) }} />}{resolveCmdColor(appearance) && <i aria-hidden="true" style={{ background: resolveCmdColor(appearance)!, width: 14, height: 14, borderRadius: 3, display: 'inline-block' }} />}</span></label>}
          {showRow('Text contrast readable colour color faint dim light theme') && <label className="bs-settings__row"><span>Text contrast<small>Lifts text a program draws too close to the background, such as pale yellow on a light theme. Lines and box shapes are left alone. "Exact" shows only the program's own colours.</small></span><select aria-label="Text contrast" value={appearance.textContrast} onChange={e => setTerminalAppearance({ textContrast: e.target.value as TextContrast })}><option value="off">Exact colours</option><option value="readable">Readable</option><option value="high">High contrast</option></select></label>}
          {showRow('Copy on select selection clipboard') && <label className="bs-settings__row"><span>Copy on select<small>Finishing a selection copies it, in terminals and anywhere else in the window (History, transcripts, Pinned), except text fields. Hold Option while dragging to select inside Claude Code, Codex or Neovim when they capture the mouse. Cmd+C and Cmd+V always work.</small></span><input aria-label="Copy on select" type="checkbox" checked={appearance.copyOnSelect} onChange={e => setTerminalAppearance({ copyOnSelect: e.target.checked })} /></label>}
          {showRow('macOS editing shortcuts command arrow option click shift enter') && <label className="bs-settings__row"><span>macOS editing shortcuts<small>Cmd+Left/Right moves to line start/end, Cmd+Backspace deletes to line start, Cmd+Delete to line end, Option+Delete deletes the next word, Cmd+Up/Down scrolls to top/bottom, Shift+Enter adds a newline in Claude and Codex prompts. Option+Left/Right, Option+Backspace and Option-click to move the cursor always work. App shortcuts win when both match.</small></span><input aria-label="macOS editing shortcuts" type="checkbox" checked={appearance.macEditingKeys} onChange={e => setTerminalAppearance({ macEditingKeys: e.target.checked })} /></label>}
          <p className="bs-settings__note">Unsplit to tabs keeps every session running. Close pane stops the selected shell or agent. Zoom temporarily fills the terminal area with one pane.</p>
          <button onClick={resetTerminalAppearance}>Restore terminal defaults</button>
        </>}
        {section === 'Charm' && <>
          <h3>Charm</h3>
          <p className="bs-settings__note">Small touches that never take focus or keystrokes from a terminal. They load after the app has started, stop while the window is hidden, a dialog is open or a terminal is printing heavily, and use almost no processor time.{prefersReducedMotion() ? ' Your system asks for reduced motion, so the cat and idle scenes stay off.' : ''}</p>
          {showRow('No charm at all reduce motion off') && <label className="bs-settings__row"><span>No charm at all<small>Turns the cat, the status-bar face and the idle scenes off in one switch.</small></span><input aria-label="No charm at all" type="checkbox" checked={charmPrefs.reduceAll} onChange={e => setCharmPreferences({ reduceAll: e.target.checked })} /></label>}
          {showRow('Walking cat pixel pet') && <label className="bs-settings__row"><span>Walking cat<small>A small pixel cat strolls along the bottom edge every few minutes, sits and grooms, sleeps when you are away, and trots to a pane when its agent finishes or needs you. It also yawns, plays, chases its tail, watches you type, hops when a pane is split or closed, and sometimes climbs a split line to sit on top of a pane. When something finishes or needs you out of sight, it hops onto that workspace or terminal tab (or the top of that split) and taps it: click the cat to go there. It flattens its ears when a command fails. Click to pet it, drag to move it, double-click for waiting panes, right-click to send it for a nap.</small></span><input aria-label="Walking cat" type="checkbox" disabled={charmPrefs.reduceAll} checked={charmPrefs.cat} onChange={e => setCharmPreferences({ cat: e.target.checked })} /></label>}
          {showRow('Cat coat colour tuxedo ginger grey calico void') && <label className="bs-settings__row"><span>Coat<small>Also in the cat's right-click menu, next to its games.</small></span>
            <select aria-label="Cat coat" disabled={charmPrefs.reduceAll || !charmPrefs.cat} value={charmPrefs.coat} onChange={e => setCharmPreferences({ coat: e.target.value as CatCoat })}>
              {CAT_COATS.map(coat => <option key={coat} value={coat}>{coat[0].toUpperCase() + coat.slice(1)}</option>)}
            </select>
          </label>}
          {showRow('Failed commands exit code shell bash fish osc 133 snippet') && <div className="bs-settings__row bs-settings__row--stack"><span>Failed commands<small>The cat hears about a failed command through OSC 133 prompt marks. Shells Beads Station starts with zsh already send them. For bash or fish, add these lines to your shell's startup file. A command that runs 30 seconds or more also rings its pane when it ends.</small></span>
            <details className="bs-settings__snippet"><summary>bash and fish lines</summary>{(['bash', 'fish'] as const).map(shell => <div key={shell}><pre aria-label={`OSC 133 lines for ${shell}`}>{SHELL_SNIPPETS[shell]}</pre><button type="button" onClick={() => void navigator.clipboard?.writeText(SHELL_SNIPPETS[shell]).catch(() => {})}>Copy {shell} lines</button></div>)}</details></div>}
          {showRow('Agent mood face mascot kaomoji status bar') && <label className="bs-settings__row"><span>Agent mood face<small>A tiny face in the status bar: <code>(-.-)</code> idle, <code>(o.o)/</code> working, <code>(o.o)?</code> waiting for you, <code>(^.^)</code> done, <code>(x.x)</code> error, <code>(-.-)zZ</code> rate limited. Hover it for the reason.</small></span><input aria-label="Agent mood face" type="checkbox" disabled={charmPrefs.reduceAll} checked={charmPrefs.mascot} onChange={e => setCharmPreferences({ mascot: e.target.checked })} /></label>}
          {showRow('Idle scenes screensaver ascii') && <label className="bs-settings__row"><span>Idle scenes<small>After a quiet spell a gentle ASCII scene dims the window. Any key or mouse movement removes it, and the key still reaches the terminal. It never appears while an agent is working.</small></span><input aria-label="Idle scenes" type="checkbox" disabled={charmPrefs.reduceAll} checked={charmPrefs.idle} onChange={e => setCharmPreferences({ idle: e.target.checked })} /></label>}
          {showRow('Minutes before an idle scene timeout') && <label className="bs-settings__row"><span>Minutes before an idle scene<small>{charmPrefs.idleMinutes} minute{charmPrefs.idleMinutes === 1 ? '' : 's'} without input.</small></span><input aria-label="Minutes before an idle scene" type="number" min={IDLE_MINUTES_RANGE.min} max={IDLE_MINUTES_RANGE.max} disabled={charmPrefs.reduceAll || !charmPrefs.idle} value={charmPrefs.idleMinutes} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value)) setCharmPreferences({ idleMinutes: value }) }} /></label>}
          {showRow('Idle scene aquarium rain stars night sky bonsai rotate warp beads life city lighthouse fireflies orbits planets') && <label className="bs-settings__row"><span>Idle scene<small>Rotate through them, or pick one.</small></span>
            <select aria-label="Idle scene" disabled={charmPrefs.reduceAll || !charmPrefs.idle} value={charmPrefs.scene} onChange={e => setCharmPreferences({ scene: e.target.value as SceneId | 'rotate' })}>
              <option value="rotate">Rotate</option>
              {SCENE_IDS.map(id => <option key={id} value={id}>{SCENE_LABEL[id]}</option>)}
            </select>
          </label>}
          {showRow('Idle scene area empty areas full window focused pane') && <label className="bs-settings__row"><span>Idle scene area<small>Full window dims everything. Empty areas only keeps the scene off the pane you were working in: it fills free space around it, or sits over the other panes.</small></span>
            <select aria-label="Idle scene area" disabled={charmPrefs.reduceAll || !charmPrefs.idle} value={charmPrefs.idleArea} onChange={e => setCharmPreferences({ idleArea: e.target.value as IdleArea })}>
              <option value="full">Full window</option>
              <option value="empty">Empty areas only</option>
            </select>
          </label>}
        </>}
        {section === 'Notifications' && <>
          <p className="bs-settings__intro">A pane that finishes or needs you gets a yellow ring, and its terminal tab and workspace tab get a dot, until you focus it.</p>
          {showRow('Pane notifications bell osc ring') && <label className="bs-settings__row"><span>Pane notifications<small>Triggered by the terminal bell, by OSC 9 / 99 / 777 notification sequences, and by an agent pane finishing a turn.</small></span><input aria-label="Pane notifications" type="checkbox" checked={notificationPrefs.enabled} onChange={e => setNotificationPreferences({ enabled: e.target.checked })} /></label>}
          {showRow('Notify when a background terminal goes quiet done finished') && <label className="bs-settings__row"><span>Notify when a background terminal goes quiet<small>Marks a pane you are not looking at when it stops printing after at least four seconds of continuous output. This is how Claude Code, Codex and long builds are noticed without any setup; turn it off if a chatty process causes false alarms.</small></span><input aria-label="Notify when a background terminal goes quiet" type="checkbox" disabled={!notificationPrefs.enabled} checked={notificationPrefs.notifyOnQuiet} onChange={e => setNotificationPreferences({ notifyOnQuiet: e.target.checked })} /></label>}
          {showRow('Switch to the pane that notified auto switch focus') && <label className="bs-settings__row"><span>Switch to the pane that notified<small>Opens its workspace and tab and focuses it. Waits until you have stopped typing and no dialog is open, so keystrokes never land in the wrong pane.</small></span><input aria-label="Switch to the pane that notified" type="checkbox" disabled={!notificationPrefs.enabled} checked={notificationPrefs.autoSwitch} onChange={e => setNotificationPreferences({ autoSwitch: e.target.checked })} /></label>}
          {showRow('Exact signals from Claude Code hooks status line') && <div className="bs-settings__row"><span>Exact signals from Claude Code<small>Claude Code can tell a pane the moment it needs you or finishes, which conversation it is running (so a restart reopens that exact one), and how full its context and usage limits are. Sessions Beads Station starts for you already do this. Turn this on for <code>claude</code> you type yourself: it adds four hooks to <code>~/.claude/settings.json</code> and wraps your status line so it keeps showing exactly what it shows now (a backup is kept beside it; removing puts your status line back as it was). None of it does anything outside Beads Station. Codex reports a finished turn when started with <code>-c tui.notifications=true</code>.{agentHooks.error ? ` ${agentHooks.error}` : ''}</small></span><button aria-label="Exact signals from Claude Code" aria-pressed={agentHooks.installed} onClick={() => void setAgentHooksInstalled(!agentHooks.installed)}>{agentHooks.installed ? 'Remove hooks' : 'Add hooks'}</button></div>}
          {showRow('Usage from Antigravity agy gemini status line quota') && <div className="bs-settings__row"><span>Usage from Antigravity<small>Antigravity (<code>agy</code>) reports its context and 5-hour and weekly quota through its status line. Sessions Beads Station starts with the Gemini button already do this when the Gemini command is <code>agy</code> or an alias for it. Turn this on for <code>agy</code> you type yourself: it adds one status line to <code>~/.gemini/antigravity-cli/settings.json</code> that keeps Antigravity's own line and anything you set (a backup is kept beside it; removing puts the file back as it was). Nothing is sent anywhere: numbers only, never your account email.</small></span><button aria-label="Usage from Antigravity" aria-pressed={agentHooks.geminiInstalled} onClick={() => void setAgentHooksInstalled(!agentHooks.geminiInstalled, 'gemini')}>{agentHooks.geminiInstalled ? 'Remove status line' : 'Add status line'}</button></div>}
          {showRow('macOS notifications in the background Notification Center') && <label className="bs-settings__row"><span>macOS notifications in the background<small>When Beads Station is not the front app, a waiting pane also posts to Notification Center. macOS asks for permission the first time you turn this on.{systemDenied ? ' Permission was not granted; allow Beads Station under System Settings → Notifications.' : ''}</small></span><input aria-label="macOS notifications in the background" type="checkbox" disabled={!notificationPrefs.enabled} checked={notificationPrefs.systemNotifications} onChange={e => {
            if (!e.target.checked) { setNotificationPreferences({ systemNotifications: false }); return }
            void ensureSystemNotificationPermission().then(granted => { setSystemDenied(!granted); setNotificationPreferences({ systemNotifications: granted }) })
          }} /></label>}
          {showRow('Show the count on the Dock icon badge') && <label className="bs-settings__row"><span>Show the count on the Dock icon</span><input aria-label="Show the count on the Dock icon" type="checkbox" disabled={!notificationPrefs.enabled} checked={notificationPrefs.dockBadge} onChange={e => setNotificationPreferences({ dockBadge: e.target.checked })} /></label>}
          <PhoneSettings showRow={showRow} />
          {showRow('Sounds audio chime volume waiting responded subagent mute') && <>
          <h4>Sounds</h4>
          {([['waiting', 'Waiting for you', 'An agent asks a question, needs permission, or rings the terminal bell.'], ['responded', 'Agent responded', 'A turn finished or a background terminal went quiet after working.'], ['subagent', 'Subagent finished', 'Claude Code reports a subagent is done (needs the exact signals above).']] as [SoundEvent, string, string][]).map(([event, label, hint]) => (
            <div key={event} className="bs-settings__row"><span>{label}<small>{hint}</small></span>
              <input aria-label={`Sound: ${label}`} type="checkbox" checked={notificationPrefs.sounds[event].enabled} onChange={e => setNotificationPreferences({ sounds: { ...notificationPrefs.sounds, [event]: { ...notificationPrefs.sounds[event], enabled: e.target.checked } } })} />
              <select aria-label={`Sound choice: ${label}`} value={notificationPrefs.sounds[event].sound} onChange={e => setNotificationPreferences({ sounds: { ...notificationPrefs.sounds, [event]: { ...notificationPrefs.sounds[event], sound: e.target.value as SoundName } } })}>{SOUND_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select>
              <button aria-label={`Preview sound: ${label}`} onClick={() => previewSound(event)}>▶</button>
            </div>
          ))}
          <label className="bs-settings__row"><span>Sound volume<small>{Math.round(notificationPrefs.sounds.volume * 100)}%</small></span><input aria-label="Sound volume" type="range" min={0} max={100} value={Math.round(notificationPrefs.sounds.volume * 100)} onChange={e => setNotificationPreferences({ sounds: { ...notificationPrefs.sounds, volume: Number(e.target.value) / 100 } })} /></label>
          <label className="bs-settings__row"><span>Only when I'm not looking at that pane<small>Stay silent while this window is focused and the pane is the one on screen.</small></span><input aria-label="Only when I'm not looking at that pane" type="checkbox" checked={notificationPrefs.sounds.onlyWhenAway} onChange={e => setNotificationPreferences({ sounds: { ...notificationPrefs.sounds, onlyWhenAway: e.target.checked } })} /></label>
          </>}
          <p className="bs-settings__note">{waitingPanes === 0 ? 'No panes are waiting.' : `${waitingPanes} pane${waitingPanes === 1 ? ' is' : 's are'} waiting.`} Jump to the latest one with {shortcutLabel(bindings.notificationJump) || 'the command palette'}, or list them all with {shortcutLabel(bindings.notificationPanel) || 'the command palette'}.</p>
          <button disabled={waitingPanes === 0} onClick={() => clearAllPaneNotifications()}>Clear pane notifications</button>
        </>}
        {section === 'Keyboard shortcuts' && <>
          <p className="bs-settings__note">macOS keeps Command+Tab, Command+Space, Command+` and Command+H for itself, so they cannot be recorded. Control chords work instead (for example Control+Tab), and Control with a single key always goes to the shell.</p>
          <p className="bs-settings__intro">Choose Change beside any action, then press a more comfortable Command or Control shortcut. Leader chords are fixed and listed by context below.</p>
          <input className="bs-settings__search" aria-label="Search shortcuts" placeholder="Search commands…" value={search} onChange={e => setSearch(e.target.value)} />
          {error && <p role="alert">{error}</p>}
          {terminalPaneCommands.length > 0 && <section className="bs-settings__shortcut-group" aria-labelledby="terminal-pane-shortcuts-title">
            <h4 id="terminal-pane-shortcuts-title">Terminal pane controls</h4>
            <p className="bs-settings__note">Fullscreen, move between tiles, and resize the active split. Every shortcut below can be replaced or cleared.</p>
            {terminalPaneCommands.map(renderShortcut)}
          </section>}
          {otherCommands.length > 0 && <section className="bs-settings__shortcut-group" aria-labelledby="application-shortcuts-title">
            <h4 id="application-shortcuts-title">Application shortcuts</h4>
            {otherCommands.map(renderShortcut)}
          </section>}
          {visibleCommands.length === 0 && !'leader'.includes(search.toLowerCase()) && <p role="status">No matching shortcuts</p>}
          {(!search || 'leader'.includes(search.toLowerCase())) && <div className="bs-settings__leaders">
            <h4>Leader chords</h4>
            <p className="bs-settings__note">Press Cmd/Ctrl+P anywhere, or Space outside a terminal and text fields, then these keys. The menu along the bottom shows them as you go.</p>
            {[...new Set(leaderChords().map(row => row.section))].map(title => <section key={title} aria-label={`${title} leader chords`}>
              <strong>{title}</strong>
              {leaderChords().filter(row => row.section === title).map(row => <div className="bs-settings__leader-row" key={row.chord}><kbd>{row.chord}</kbd><span>{row.label}</span></div>)}
            </section>)}
          </div>}
          <p className="bs-settings__note">Escape belongs to your editor. Fullscreen terminal focus defaults to Cmd/Ctrl+Shift+Enter and can be rebound above.</p>
          <button onClick={() => { resetBindings(); setError('') }}>Restore default shortcuts</button>
        </>}
        {section === 'Sessions' && <>
          <p className="bs-settings__intro">Agents start when you ask them to. Interactive chat uses the selected local adapter.</p>
          {showRow('Restore saved context on launch workspaces layout') && <label className="bs-settings__row"><span>Restore saved context on launch<small>Restores workspaces, layout, selected panes and bounded screen context. It never attaches a live process or starts a provider turn.</small></span><input aria-label="Restore saved context on launch" type="checkbox" checked={session.restoreContextOnLaunch} onChange={e => setSessionPreferences({ restoreContextOnLaunch: e.target.checked })} /></label>}
          {showRow('Keep terminals running when Beads Station quits experimental background host') && <label className="bs-settings__row"><span>Keep terminals running when Beads Station quits (experimental)<small>Shells started after you turn this on live in a small background process instead of the app. Quitting, a crash or an update leaves them running, with Claude Code, Codex or a dev server still inside, and the next launch reattaches each pane with its history. They do not survive logging out or restarting the Mac; then a pane falls back to its saved screen and the resume offer. Closing a pane or workspace still stops its shell.</small></span><input aria-label="Keep terminals running when Beads Station quits" type="checkbox" checked={session.keepTerminalsRunning} onChange={e => setSessionPreferences({ keepTerminalsRunning: e.target.checked })} /></label>}
          {showRow('Start agents in terminal pane chat panel') && <label className="bs-settings__row"><span>Start agents in<small>A terminal pane runs the real CLI beside your other panes. The chat panel is the older view at the bottom of the window.</small></span><select aria-label="Start agents in" value={session.chatSurface} onChange={e => setSessionPreferences({ chatSurface: e.target.value === 'panel' ? 'panel' : 'terminal' })}><option value="terminal">Terminal pane</option><option value="panel">Chat panel</option></select></label>}
          {showRow('Claude Code command launch flags dangerously skip permissions') && <label className="bs-settings__row"><span>Claude Code command<small>Typed into the new pane exactly as written: <code>claude</code>, a shell alias, or flags such as <code>claude --dangerously-skip-permissions</code>. Also used to continue a restored conversation.</small></span><input aria-label="Claude Code command" spellCheck={false} value={session.claudeCommand} onChange={e => setSessionPreferences({ claudeCommand: e.target.value })} /></label>}
          {showRow('Codex command launch flags yolo') && <label className="bs-settings__row"><span>Codex command<small>For example <code>codex --yolo</code>.</small></span><input aria-label="Codex command" spellCheck={false} value={session.codexCommand} onChange={e => setSessionPreferences({ codexCommand: e.target.value })} /></label>}
          {showRow('Gemini command agy antigravity launch') && <label className="bs-settings__row"><span>Gemini command<small>The top bar's Gemini button types this, for example <code>gemini</code>, <code>agy</code> (Google Antigravity) or your own alias. If the command is not found, the button offers what is installed.</small></span><input aria-label="Gemini command" spellCheck={false} value={session.geminiCommand} onChange={e => setSessionPreferences({ geminiCommand: e.target.value })} /></label>}
          {showRow('Browser panes show pages in native view frame iframe') && <label className="bs-settings__row"><span>Browser panes show pages in<small>A native view loads every site, including ones that refuse to be framed and plain http dev servers, and keeps sign-ins between launches in its own store (not Safari's). It hides while a dialog or the palette is open. The frame is the older, more isolated iframe.</small></span><select aria-label="Browser panes show pages in" value={session.browserEngine} onChange={e => setSessionPreferences({ browserEngine: e.target.value === 'frame' ? 'frame' : 'native' })}><option value="native">Native view</option><option value="frame">Frame</option></select></label>}
          {showRow('Editor command nvim open in editor') && <label className="bs-settings__row"><span>Editor command<small>Cmd+click on a file path in a terminal, and "Open in editor" elsewhere, type this with the file after it. Default <code>nvim</code>.</small></span><input aria-label="Editor command" spellCheck={false} value={session.editorCommand} onChange={e => setSessionPreferences({ editorCommand: e.target.value })} /></label>}
          {showRow('Obsidian vault folder markdown notes pinned') && <label className="bs-settings__row"><span>Obsidian vault folder<small>Optional. A folder of markdown notes, for example <code>~/Documents/MyVault</code>. Pinned lists its notes and shows a chosen one formatted, read-only. Nothing is copied or changed, and only this folder is read.</small></span><input aria-label="Obsidian vault folder" spellCheck={false} placeholder="~/Documents/MyVault" value={session.obsidianVaultPath} onChange={e => setSessionPreferences({ obsidianVaultPath: e.target.value })} /></label>}
          {showRow('Save a handoff note at percent used budget limit context') && <label className="bs-settings__row"><span>Save a handoff note at … % used<small>When an agent's context or 5-hour limit reaches this, Beads Station writes a markdown note (goal, recent prompts, plan, changed files, resume command) to a Handoffs folder in your vault or notes folder and pins it. No model is asked. 0 turns it off.</small></span><input aria-label="Save a handoff note at percent used" type="number" min={0} max={100} step={1} value={session.handoffThreshold} onChange={e => setSessionPreferences({ handoffThreshold: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} /></label>}
          {showRow('Keep a journal of prompts I send to agents history crash backup') && <label className="bs-settings__row"><span>Keep a journal of prompts I send to agents<small>Every prompt you submit in a Claude, Codex or Gemini pane is appended in full to a file in the app's data folder, so a crash or restart never loses a long one. Plain shells are never recorded. Open it from the command palette.</small></span><input aria-label="Keep a journal of prompts I send to agents" type="checkbox" checked={session.journalPrompts} onChange={e => setSessionPreferences({ journalPrompts: e.target.checked })} /></label>}
          {showRow('Watch headless child agents live split floating view codex exec claude -p agy -p') && <label className="bs-settings__row"><span>Watch headless child agents in a live split/floating view<small>When Claude, Codex or Gemini launches another agent headlessly (<code>codex exec</code>, <code>claude -p</code>, <code>agy -p</code>), open a read-only formatted live stream beside the pane or in the workspace floating dock. Never starts processes or model turns.</small></span><input aria-label="Watch headless child agents" type="checkbox" checked={session.watchHeadlessAgents} onChange={e => setSessionPreferences({ watchHeadlessAgents: e.target.checked })} /></label>}
          {showRow('Keep finished headless agents in the dock pills') && <label className="bs-settings__row"><span>Keep finished headless agents in the dock<small>Off (default): a finished agent clears itself a few seconds after it exits, so old pills never pile up over the terminal. On: it stays until you dismiss it or choose Clear finished.</small></span><input aria-label="Keep finished headless agents" type="checkbox" checked={session.keepFinishedHeadless} onChange={e => setSessionPreferences({ keepFinishedHeadless: e.target.checked })} /></label>}
          {showRow('Continue agent sessions automatically auto resume') && <label className="bs-settings__row"><span>Continue agent sessions automatically<small>Approved opt-in exception (off by default). Off: a restored Claude, Codex or Gemini pane shows its conversation or full-color saved screen and waits for Enter. On: when such a pane is shown and its exact conversation is known, Beads Station starts a shell and reopens the CLI on it without asking. Reopening alone has unmeasured token cost; your next message sends the conversation as context.</small></span><input aria-label="Continue agent sessions automatically" type="checkbox" checked={session.autoResumeAgents} onChange={e => setSessionPreferences({ autoResumeAgents: e.target.checked })} /></label>}
          {showRow('Auto-continue after 5-hour limit resets prompt max turns') && <>
            <label className="bs-settings__row"><span>Auto-continue after 5-hour limit resets<small>Opt-in loop (off by default). When a 5-hour limit triggers a handoff note, automatically send the continue prompt once the window resets, capped at the max turns below so a loop can never run away.</small></span><input aria-label="Auto-continue after 5-hour limit resets" type="checkbox" checked={session.autoContinueAtReset} onChange={e => setSessionPreferences({ autoContinueAtReset: e.target.checked })} /></label>
            {session.autoContinueAtReset && <>
              <label className="bs-settings__row"><span>Auto-continue prompt<small>Submitted automatically when the 5-hour limit resets.</small></span><input aria-label="Auto-continue prompt" spellCheck={false} value={session.autoContinuePrompt} onChange={e => setSessionPreferences({ autoContinuePrompt: e.target.value })} /></label>
              <label className="bs-settings__row"><span>Auto-continue max turns per pane<small>Hard safety cap (1–20) before falling back to manual confirmation.</small></span><input aria-label="Auto-continue max turns per pane" type="number" min={1} max={20} step={1} value={session.autoContinueMaxTurns} onChange={e => setSessionPreferences({ autoContinueMaxTurns: Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1))) })} /></label>
            </>}
          </>}
          {showRow('Interactive chat provider claude codex adapter') && <>
            <label className="bs-settings__row"><span>Interactive chat provider<small>Choose a supported provider for the developer chat pane. Availability checks only whether its CLI is installed; login stays owned by that CLI.</small></span><select aria-label="Interactive chat provider" value={interactiveProvider} onChange={e => setInteractiveChatProvider(e.target.value as InteractiveChatProvider)}>
              {(['claude', 'codex'] as const).map(name => {
                const status = providerAvailability(providerStatuses, name)
                const suffix = providerStatuses === null ? 'checking…' : status?.available ? 'available' : 'unavailable'
                return <option key={name} value={name} disabled={providerStatuses !== null && status?.available !== true}>{providerLabel(name)} ({suffix})</option>
              })}
            </select></label>
            {providerStatuses === null
              ? <p className="bs-settings__note" role="status">Checking supported local chat providers…</p>
              : <p className="bs-settings__note">Unavailable providers stay visible so a missing CLI is clear; they cannot be selected until installed.</p>}
          </>}
          {showRow('Ask before resuming Claude session') && <label className="bs-settings__row"><span>Ask before resuming Claude<small>When starting chat, offer a choice for a previously observed Claude session. Turn off to resume it directly.</small></span><input type="checkbox" checked={session.askBeforeResume} onChange={e => setSessionPreferences({ askBeforeResume: e.target.checked })} /></label>}
          {showRow('Confirm destructive actions close pane workspace quit') && <label className="bs-settings__row"><span>Confirm destructive actions<small>Ask before closing panes, workspaces, or the app. You can also choose “Don’t ask again” on a confirmation.</small></span><input aria-label="Confirm destructive actions" type="checkbox" checked={session.confirmDestructiveActions} onChange={e => setSessionPreferences({ confirmDestructiveActions: e.target.checked })} /></label>}
          <p className="bs-settings__note">Opening a folder does not start an agent. A saved conversation is not proof of a running process; a session removed by Claude may no longer be resumable.</p>
        </>}
        {section === 'Todoist' && <TodoistSettings />}
        {section === 'Local Qwen (KC AI)' && <LocalQwenSettings />}
        {section === 'Recipes' && <RecipeSettings />}
        {section === 'About' && <>
          <p className="bs-settings__intro">Beads Station is a terminal-first workspace for local development.</p>
          <dl className="bs-settings__about">
            <div><dt>Version</dt><dd data-testid="app-version">v{appPackage.version}</dd></div>
            <div><dt>Build</dt><dd>Preview</dd></div>
            <div><dt>Updates</dt><dd data-testid="update-status" role="status">{updateSummary(update)}</dd></div>
          </dl>
          {update.status === 'error' && <p role="alert">{update.message}</p>}
          {update.status === 'ready' && <p className="bs-settings__note">The new version was downloaded, matched its published SHA-256 and signature check, and is waiting next to the installed app. Restart to update asks before closing your terminals and agents, then replaces the app and opens it again. Settings and shortcuts are kept. Nothing changes until you restart.</p>}
          {update.status === 'downloaded' && <p className="bs-settings__note">Saved to {abbreviatePath(update.path)}{update.checksumVerified ? ' (SHA-256 verified)' : ' (no published checksum to verify)'}. Quit Beads Station after saving your work, then drag the new app into Applications. Settings and shortcuts are kept.</p>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={() => void openUrl(RELEASE_NOTES_URL)}>Release notes</button>
            <button disabled={update.status === 'checking' || update.status === 'downloading' || update.status === 'preparing' || update.status === 'ready'} onClick={() => void checkForUpdates()}>Check for updates</button>
            {(update.status === 'available' || (update.status === 'error' && update.info?.newer)) && update.info?.asset && <>
              <button onClick={() => void prepareUpdate()}>Install {update.info.latest}</button>
              <button onClick={() => void downloadUpdate()}>Download only</button>
            </>}
            {update.status === 'ready' && <button onClick={() => void restartToUpdate()}>Restart to update</button>}
          </div>
          <label className="bs-settings__row"><span>Check for updates when the app starts<small>Reads this project’s GitHub releases once per launch. Nothing is installed automatically.</small></span><input aria-label="Check for updates when the app starts" type="checkbox" checked={checkOnLaunch} onChange={e => setCheckForUpdatesOnLaunch(e.target.checked)} /></label>
          {crashLog && <details className="bs-settings__note"><summary>Recent problems the app recovered from</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text', WebkitUserSelect: 'text' }}>{crashLog}</pre></details>}
          <p className="bs-settings__note">This version is read from the application package metadata used to build the frontend.</p>
        </>}
      </main>
    </div>
  </dialog>, document.body)
}
