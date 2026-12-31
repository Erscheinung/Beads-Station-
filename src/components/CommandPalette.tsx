import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { openAttentionItem, useAttentionItems } from '../state/attention'
import { useSettingsOpen } from '../state/settings'
import { Command, defaultFilter } from 'cmdk'
import { SETTINGS_SECTIONS, SECTION_KEYWORDS } from './settingsSearch'
import { usePalette, closePalette, openPalette } from '../state/palette'
import { useProjects } from '../state/projects'
import { useBdSnapshot } from '../lib/bdCache'
import { bdClaim, bdCreate } from '../types/issue'
import { COMMANDS, useCommandBindings, shortcutLabel, type CommandId } from '../state/commands'
import { openSettings } from '../state/settings'
import { ShortcutSheet } from './ShortcutSheet'
import { toggleTheme, setThemePalette, useThemePaletteId, BUNDLED_THEMES } from '../state/theme'
import { setSkin, toggleSkin } from '../state/skin'
import { setBeadsView, setUiPreferences, type BeadsView } from '../state/uiPreferences'
import { closeFocusedPane } from './TerminalPanes'
import { runFindCommand } from '../state/find'
import { toggleNotificationPanel } from '../state/notificationPanel'
import { openPromptJournal, saveHandoffNow } from '../lib/handoffRunner'
import { stepTerminalFontSize } from '../state/terminalAppearance'
import { toggleFocusedTranscript } from '../state/paneTranscript'
import { spawnBrowser, newTab, unsplitToTabs, toggleZoom, resizePane, cycleTab, switchTab, moveActiveTab, typeIntoActiveShell, joinTabs, restoreSplit, focusLastPane, equalizeSplits, rotateSplit, movePaneToNewTab, activeTerminalPaneId } from '../state/termPanes'
import { startPaneHints, startQuickSelect } from '../state/keyModes'
import { runPaneAction } from '../lib/paneActions'
import { startLauncher } from './TopBar'
import { openDesignerView, type DesignerView } from '../state/designerNav'
import { useTermPanes, leavesOf } from '../state/termPanes'
import { listTranscripts, relativeTime, requestHistoryFocus, type TranscriptSummary } from './designer/transcripts'
import { abbreviatePath } from '../lib/abbreviatePath'
import { initializeBeads } from '../lib/beadsInit'
import { setFocused } from '../state/vim'
import { dispatchSemanticCommand } from '../state/recipeIntegration'
import { clearAllPaneNotifications, jumpToLatestPaneNotification } from '../state/paneNotifications'
import { checkForUpdates } from '../state/appUpdate'
import { adoptExternalAgent, agentsInFolder, EXTERNAL_PICKER_EVENT, externalAgentLabel, listExternalAgents, openExternalPicker, DRAG_IN_HINT, OUTSIDE_WINDOW_HINT, type ExternalAgent } from '../lib/externalAgents'
import './CommandPalette.css'
import { stepInterfaceScale } from '../state/uiCustomization'
import { AgentConfigExplorer, openAgentConfig } from './AgentConfigExplorer'
import { SessionSearch, openSessionSearch } from './SessionSearch'
import { pinSelectionNow } from '../lib/pinSelection'
import { NewRequestModal, openNewRequestModal } from './designer/NewRequestModal'
// Settings is the largest single component; it loads on first open and then stays mounted so its section and search survive.
const SettingsPanel = lazy(() => import('./SettingsPanel').then(module => ({ default: module.SettingsPanel })))
function LazySettingsPanel() {
  const open = useSettingsOpen()
  const opened = useRef(false)
  if (open) opened.current = true
  return opened.current ? <Suspense fallback={null}><SettingsPanel /></Suspense> : null
}

// Phase 9 (Code-ky4.9) — cmdk command palette. Opens on Cmd/Ctrl+K or leader-k
// (see useVimNav). Six commands: switch project, new issue, claim ready, grep
// issues, open Obsidian update, toggle theme.
//
// Code-6wx: added "Choose theme" sub-view listing bundled themes by name.
//
// cmdk's <Command.Dialog> owns the overlay + portal + a11y + fuzzy filtering;
// we style it with the app's --bs-* tokens (dark, no purple). The palette lives
// in the primary shell only (not the ?ui=designer skin) and needs the active
// repo, so App mounts it inside the shell where `active` is known.

type View = 'root' | 'projects' | 'ready' | 'grep' | 'newIssue' | 'themes' | 'layout' | 'external'

// Commands, their shortcuts and Settings always rank above workspaces, tabs,
// conversations and the rest: cmdk orders groups by their best item, so a
// conversation title could otherwise outrank the command you were typing.
const TOP_TIER = '\u0001'
// 0.2.7: what is waiting for you (panes, gates, reviews) ranks above even commands.
const NEEDS_TIER = '\u0002'
export function paletteFilter(value: string, search: string, keywords?: string[]): number {
  const needs = value.startsWith(NEEDS_TIER)
  const top = needs || value.startsWith(TOP_TIER)
  const text = top ? value.slice(1) : value
  const score = defaultFilter(text, search, keywords)
  if (score <= 0) return 0
  // A word that starts with what was typed beats letters scattered through a label.
  const query = search.trim().toLowerCase()
  const words = `${text} ${(keywords ?? []).join(' ')}`.toLowerCase().split(/[^a-z0-9]+/)
  const bonus = query && words.some(word => word.startsWith(query)) ? 0.5 : 0
  return (needs ? 4 : top ? 2 : 0) + score + bonus
}

export function CommandPalette({ repoPath }: { repoPath: string }) {
  const { open } = usePalette()
  const { projects, activeId, refresh } = useProjects()
  const snap = useBdSnapshot(repoPath)
  const activePaletteId = useThemePaletteId()
  const bindings = useCommandBindings()

  const [view, updateView] = useState<View>('root')
  const [search, setSearch] = useState('')
  const setView = (next: View) => { updateView(next); setSearch('') }
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const panes = useTermPanes()
  const attention = useAttentionItems(repoPath, activeId ?? null)
  // Past conversations for this folder, read when the palette opens. Reading
  // the CLIs' session list starts nothing.
  const [sessions, setSessions] = useState<TranscriptSummary[]>([])
  useEffect(() => {
    if (!open || !repoPath) return
    let cancelled = false
    Promise.resolve(listTranscripts(repoPath))
      .then(list => { if (!cancelled && Array.isArray(list)) setSessions(list.slice(0, 15)) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [open, repoPath])

  // Agents running in terminals outside the app: read when the picker opens
  // (a process listing; nothing is started or stopped by looking).
  const [outside, setOutside] = useState<{ agents: ExternalAgent[] | null; folder: string | null }>({ agents: null, folder: null })
  useEffect(() => {
    const show = (event: Event) => {
      const folder = (event as CustomEvent<{ folder: string | null }>).detail?.folder ?? null
      setOutside({ agents: null, folder })
      updateView('external'); setSearch(''); openPalette()
      listExternalAgents()
        .then(list => setOutside({ agents: Array.isArray(list) ? list : [], folder }))
        .catch(() => setOutside({ agents: [], folder }))
    }
    window.addEventListener(EXTERNAL_PICKER_EVENT, show)
    return () => window.removeEventListener(EXTERNAL_PICKER_EVENT, show)
  }, [])

  // Reset the sub-view + inputs whenever the dialog opens or closes so it never
  // reopens mid-flow.
  const onOpenChange = useCallback((next: boolean) => {
    if (!next) {
      closePalette()
      setView('root')
      setTitle('')
    }
  }, [])

  const dismiss = useCallback(() => {
    closePalette()
    setView('root')
    setTitle('')
  }, [])

  const onSwitchProject = useCallback((id: string) => {
    dispatchSemanticCommand('workspace.select', { workspaceId: id }, { kind: 'workspace', workspaceId: id })
    dismiss()
  }, [dismiss])

  const onClaim = useCallback(async (id: string) => {
    setBusy(true)
    try {
      await bdClaim(repoPath, id)
    } finally {
      setBusy(false)
      dismiss()
    }
  }, [repoPath, dismiss])

  const onGrepOpen = useCallback((id: string) => {
    window.dispatchEvent(new CustomEvent('issue:open', { detail: { id, repoPath } }))
    dismiss()
  }, [repoPath, dismiss])

  const onNewIssue = useCallback(async () => {
    const t = title.trim()
    if (!t) return
    setBusy(true)
    try {
      await bdCreate(repoPath, t)
      await refresh()
    } finally {
      setBusy(false)
      dismiss()
    }
  }, [repoPath, title, refresh, dismiss])

  const onToggleTheme = useCallback(() => {
    toggleTheme()
    dismiss()
  }, [dismiss])

  const onChooseTheme = useCallback((id: string) => {
    setThemePalette(id)
    dismiss()
  }, [dismiss])

  const onSwitchToDesigner = useCallback(() => {
    setSkin('designer')
    dismiss()
  }, [dismiss])

  const onAction = useCallback((event: string) => {
    setSkin('terminal')
    window.dispatchEvent(new Event(event))
    dismiss()
  }, [dismiss])

  const execute = (id: CommandId) => {
    const command = COMMANDS.find(c => c.id === id)
    if (!command || ('repo' in command && command.repo && !repoPath)) return
    if (['projects', 'newIssue', 'ready', 'grep', 'themes', 'layout'].includes(id)) {
      setView(id as View); openPalette(); return
    }
    if (id === 'bringInTerminal') { openExternalPicker(); return }
    dismiss()
    if (id === 'initializeBeads') {
      void initializeBeads(repoPath).catch(() => {})
      return
    }
    if (id === 'workspacePrevious' || id === 'workspaceNext') {
      window.dispatchEvent(new CustomEvent('workspace:navigate', { detail: { action: id === 'workspaceNext' ? 'next' : 'previous' } }))
      return
    }
    if (id === 'workspaceMoveLeft' || id === 'workspaceMoveRight') {
      window.dispatchEvent(new CustomEvent('workspace:navigate', { detail: { action: id === 'workspaceMoveLeft' ? 'move-left' : 'move-right' } }))
      return
    }
    if (id.startsWith('workspaceSelect')) {
      const index = Number(id.slice('workspaceSelect'.length)) - 1
      window.dispatchEvent(new CustomEvent('workspace:navigate', { detail: { action: 'select', index } }))
      return
    }
    if (id === 'terminalPrevious' || id === 'terminalNext') {
      setSkin('terminal')
      cycleTab(id === 'terminalNext' ? 1 : -1)
      setFocused('terminal')
      typeIntoActiveShell()
      return
    }
    if (id === 'terminalMoveLeft' || id === 'terminalMoveRight') {
      setSkin('terminal')
      moveActiveTab(id === 'terminalMoveLeft' ? -1 : 1)
      setFocused('terminal')
      return
    }
    if (id.startsWith('terminalSelect')) {
      setSkin('terminal')
      switchTab(Number(id.slice('terminalSelect'.length)) - 1)
      setFocused('terminal')
      typeIntoActiveShell()
      return
    }
    switch (id) {
      case 'palette': openPalette(); break
      case 'settings': openSettings(); break
      case 'quickRequest': openNewRequestModal(); break
      case 'workspace': window.dispatchEvent(new Event('workspace:open')); break
      case 'toggleTheme': onToggleTheme(); break
      case 'designer': onSwitchToDesigner(); break
      case 'terminal': setSkin('terminal'); break
      case 'toggleSkin': toggleSkin(); break
      case 'designer.desk': case 'designer.requests': case 'designer.session': case 'designer.history': case 'designer.shelf':
      case 'designer.graph': case 'designer.agents': case 'designer.timeline':
        openDesignerView(id.slice('designer.'.length) as DesignerView); break
      case 'shortcuts': window.dispatchEvent(new Event('shortcuts:open')); break
      case 'newTab': setSkin('terminal'); newTab(); setFocused('terminal'); typeIntoActiveShell(); break
      case 'splitH': dispatchSemanticCommand('terminal.split', { direction: 'right' }, { kind: 'active-terminal' }); break
      case 'splitV': dispatchSemanticCommand('terminal.split', { direction: 'down' }, { kind: 'active-terminal' }); break
      case 'unsplit': setSkin('terminal'); unsplitToTabs(); break
      case 'restoreSplit': setSkin('terminal'); if (restoreSplit()) { setFocused('terminal'); typeIntoActiveShell() } break
      case 'toggleTranscript': setSkin('terminal'); toggleFocusedTranscript(); break
      case 'joinTabs': setSkin('terminal'); joinTabs(); setFocused('terminal'); typeIntoActiveShell(); break
      case 'launchClaude': startLauncher('claude'); break
      case 'launchCodex': startLauncher('codex'); break
      case 'launchGemini': startLauncher('gemini'); break
      case 'chatPanel': setSkin('terminal'); window.dispatchEvent(new Event('chat:open-panel')); break
      case 'closeWorkspace': window.dispatchEvent(new CustomEvent('workspace:navigate', { detail: { action: 'close' } })); break
      case 'closePane': setSkin('terminal'); closeFocusedPane(); break
      case 'zoomPane': setSkin('terminal'); toggleZoom(); break
      case 'fullscreen': setSkin('terminal'); window.dispatchEvent(new CustomEvent('terminal:focus-toggle')); break
      case 'focusLeft': dispatchSemanticCommand('terminal.focus', { direction: 'left' }, { kind: 'active-terminal' }); break
      case 'focusRight': dispatchSemanticCommand('terminal.focus', { direction: 'right' }, { kind: 'active-terminal' }); break
      case 'focusUp': dispatchSemanticCommand('terminal.focus', { direction: 'up' }, { kind: 'active-terminal' }); break
      case 'focusDown': dispatchSemanticCommand('terminal.focus', { direction: 'down' }, { kind: 'active-terminal' }); break
      case 'focusLeftVim': dispatchSemanticCommand('terminal.focus', { direction: 'left' }, { kind: 'active-terminal' }); break
      case 'focusRightVim': dispatchSemanticCommand('terminal.focus', { direction: 'right' }, { kind: 'active-terminal' }); break
      case 'focusUpVim': dispatchSemanticCommand('terminal.focus', { direction: 'up' }, { kind: 'active-terminal' }); break
      case 'focusDownVim': dispatchSemanticCommand('terminal.focus', { direction: 'down' }, { kind: 'active-terminal' }); break
      case 'resizeLeft': setSkin('terminal'); setFocused('terminal'); resizePane('left'); break
      case 'resizeRight': setSkin('terminal'); setFocused('terminal'); resizePane('right'); break
      case 'resizeUp': setSkin('terminal'); setFocused('terminal'); resizePane('up'); break
      case 'resizeDown': setSkin('terminal'); setFocused('terminal'); resizePane('down'); break
      case 'paneHints': setSkin('terminal'); setFocused('terminal'); startPaneHints(); break
      case 'quickSelect': setSkin('terminal'); setFocused('terminal'); startQuickSelect(); break
      case 'lastPane': setSkin('terminal'); setFocused('terminal'); focusLastPane(); typeIntoActiveShell(); break
      case 'equalizeSplits': setSkin('terminal'); equalizeSplits(); break
      case 'rotateSplit': setSkin('terminal'); rotateSplit(); break
      case 'paneToTab': setSkin('terminal'); movePaneToNewTab(activeTerminalPaneId()); break
      case 'promptPrevious': case 'promptNext': case 'copyLastOutput': void runPaneAction(id); break
      case 'terminalFontLarger': stepTerminalFontSize(1); break
      case 'terminalFontSmaller': stepTerminalFontSize(-1); break
      case 'terminalFontReset': stepTerminalFontSize(null); break
      case 'agentConfigClaude': openAgentConfig('claude'); break
      case 'agentConfigCodex': openAgentConfig('codex'); break
      case 'agentConfigGemini': openAgentConfig('gemini'); break
      case 'uiZoomIn': stepInterfaceScale(1); break
      case 'uiZoomOut': stepInterfaceScale(-1); break
      case 'uiZoomReset': stepInterfaceScale(null); break
      case 'saveHandoff': saveHandoffNow(); break
      case 'pinSelection': pinSelectionNow(); break
      case 'openPromptJournal': void openPromptJournal(); break
      case 'notificationJump': jumpToLatestPaneNotification(); break
      case 'notificationPanel': toggleNotificationPanel(); break
      case 'findInPane': runFindCommand('pane'); break
      case 'searchAllSessions': openSessionSearch(); break
      case 'findInWorkspace': runFindCommand('workspace'); break
      case 'notificationsClear': clearAllPaneNotifications(); break
      case 'checkForUpdates': openSettings(); window.dispatchEvent(new Event('settings:show-about')); void checkForUpdates(); break
      case 'agent': onAction('agent:spawn'); break
      case 'files': onAction('filenav:spawn'); break
      case 'browser': setSkin('terminal'); spawnBrowser(''); setFocused('terminal'); break
      case 'expand': case 'collapse': window.dispatchEvent(new CustomEvent('sidebar:cmd', { detail: { cmd: id === 'expand' ? 'expandAll' : 'collapseAll' } })); break
      case 'hideExplorer': setUiPreferences({ sidebarCollapsed: true }); break
      case 'showBoard': dispatchSemanticCommand('view.show', { view: 'board' }, { kind: 'view', view: 'board' }); break
    }
  }
  useEffect(() => {
    const handler = (e: Event) => execute((e as CustomEvent<CommandId>).detail)
    window.addEventListener('bs:command', handler)
    return () => window.removeEventListener('bs:command', handler)
  })

  return (
    <>
    <LazySettingsPanel />
    <NewRequestModal repoPath={repoPath} />
    <ShortcutSheet />
    <AgentConfigExplorer />
    <SessionSearch />
    <Command.Dialog
      open={open}
      filter={paletteFilter}
      onOpenChange={onOpenChange}
      label="Command palette"
      className="bs-palette"
      contentClassName="bs-palette-content"
      overlayClassName="bs-palette-overlay"
    >
      {view === 'newIssue' ? (
        <>
          <Command.Input
            value={title}
            onValueChange={setTitle}
            placeholder="New issue title…"
            autoFocus
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void onNewIssue()
              }
            }}
          />
          <Command.List>
            <Command.Item disabled={busy} onSelect={() => void onNewIssue()}>
              {busy ? 'Creating…' : `Create task: "${title.trim() || '…'}"`}
            </Command.Item>
            <Command.Item onSelect={() => setView('root')}>Cancel</Command.Item>
          </Command.List>
        </>
      ) : (
        <>
          <Command.Input value={search} onValueChange={setSearch} placeholder="Search commands, views, workspaces, tabs and conversations…" autoFocus />
          <Command.List>
            <Command.Empty>No results.</Command.Empty>

            {view === 'root' && attention.length > 0 && (
              <Command.Group heading="Needs you">
                {attention.map(item => (
                  <Command.Item key={item.id} value={`${NEEDS_TIER}${item.label} ${item.id}`} keywords={['needs', 'waiting', item.kind, item.detail]} onSelect={() => { dismiss(); openAttentionItem(item) }}>
                    <span>{item.label}</span><kbd>{item.kind === 'pane' ? 'Pane' : item.kind === 'gate' ? 'Gate' : 'Review'}</kbd>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {view === 'root' && (
              <Command.Group heading="Commands">
                {COMMANDS.filter(c => c.id !== 'palette').map(c => (
                  <Command.Item key={c.id} value={`${TOP_TIER}${c.label}`} keywords={[c.id]} disabled={'repo' in c && c.repo && !repoPath} onSelect={() => execute(c.id)}>
                    <span>{c.label}</span><kbd>{bindings[c.id] ? shortcutLabel(bindings[c.id]) : '—'}</kbd>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {view === 'root' && (
              <Command.Group heading="Settings">
                {SETTINGS_SECTIONS.map(section => (
                  <Command.Item key={`settings-${section}`} value={`${TOP_TIER}Settings: ${section}`} keywords={SECTION_KEYWORDS[section].split(' ')} onSelect={() => { dismiss(); openSettings(section) }}>
                    <span>Settings: {section}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'root' && projects.length > 1 && (
              <Command.Group heading="Workspaces">
                {projects.filter(p => p.id !== activeId).map(p => (
                  <Command.Item key={p.id} value={`workspace ${p.name} ${p.id}`} onSelect={() => onSwitchProject(p.id)}>
                    <span>{p.name}</span><kbd>workspace</kbd>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'root' && repoPath && panes.tabs.length > 1 && (
              <Command.Group heading="Terminal tabs">
                {panes.tabs.map((tab, index) => {
                  const leaves = leavesOf(tab.root)
                  const what = [...new Set(leaves.map(leaf => leaf.agent ? 'agent' : leaf.fileNav ? 'files' : leaf.browser ? 'browser' : leaf.agentCli ?? 'shell'))].join(' + ')
                  const where = abbreviatePath(leaves[0]?.cwd ?? '')
                  return <Command.Item key={tab.id} value={`terminal tab ${index + 1} ${what} ${where}`} onSelect={() => { dismiss(); setSkin('terminal'); switchTab(index); setFocused('terminal'); typeIntoActiveShell() }}>
                    <span>Tab {index + 1} · {what}{where ? ` · ${where}` : ''}</span><kbd>{tab.id === panes.activeTabId ? 'current tab' : 'terminal tab'}</kbd>
                  </Command.Item>
                })}
              </Command.Group>
            )}

            {view === 'root' && sessions.length > 0 && (
              <Command.Group heading="Conversations">
                {sessions.map(item => (
                  <Command.Item key={`${item.provider}:${item.id}`} value={`conversation ${item.provider} ${item.title} ${item.id}`} onSelect={() => { requestHistoryFocus(activeId ?? '', item); openDesignerView('history'); dismiss() }}>
                    <span>{item.title || 'Untitled conversation'}</span><kbd>{item.provider} · {relativeTime(item.modifiedMs)}</kbd>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'external' && (
              <Command.Group heading={outside.folder ? `Terminals running in ${abbreviatePath(outside.folder)}` : 'Bring in a terminal'}>
                {outside.agents === null && <Command.Item disabled>Looking for agents outside Beads Station…</Command.Item>}
                {outside.agents !== null && (outside.folder ? agentsInFolder(outside.agents, outside.folder) : outside.agents).length === 0 && (
                  <Command.Item disabled>No Claude, Codex or Gemini running outside Beads Station.</Command.Item>
                )}
                {outside.agents !== null && (outside.folder ? agentsInFolder(outside.agents, outside.folder) : outside.agents).map(agent => (
                  <Command.Item key={agent.pid} value={`${externalAgentLabel(agent)} ${agent.pid}`} onSelect={() => { dismiss(); adoptExternalAgent(agent) }}>
                    <span>{externalAgentLabel(agent)}</span><kbd>{agent.tmuxSession ? 'attach' : 'continue here'}</kbd>
                  </Command.Item>
                ))}
                {outside.agents !== null && <Command.Item disabled>{OUTSIDE_WINDOW_HINT}</Command.Item>}
                {outside.agents !== null && <Command.Item disabled>{DRAG_IN_HINT}</Command.Item>}
              </Command.Group>
            )}

            {view === 'projects' && (
              <Command.Group heading="Switch project">
                {projects.map(p => (
                  <Command.Item
                    key={p.id}
                    value={`${p.name} ${p.id}`}
                    onSelect={() => onSwitchProject(p.id)}
                  >
                    {p.name}
                    {p.id === activeId ? ' · active' : ''}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'ready' && (
              <Command.Group heading="Claim ready">
                {snap.ready.length === 0 && <Command.Item disabled>No ready issues.</Command.Item>}
                {snap.ready.map(i => (
                  <Command.Item
                    key={i.id}
                    value={`${i.id} ${i.title}`}
                    disabled={busy}
                    onSelect={() => void onClaim(i.id)}
                  >
                    {i.id} · {i.title}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'grep' && (
              <Command.Group heading="Search beads / issue explorer">
                {snap.all.map(i => (
                  <Command.Item
                    key={i.id}
                    value={`${i.id} ${i.title}`}
                    onSelect={() => onGrepOpen(i.id)}
                  >
                    {i.id} · {i.title}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {view === 'themes' && (
              <Command.Group heading="Choose theme">
                {BUNDLED_THEMES.map(t => (
                  <Command.Item
                    key={t.name}
                    value={t.name}
                    onSelect={() => onChooseTheme(t.name)}
                  >
                    {t.name}{t.name === activePaletteId ? ' · active' : ''}
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {view === 'layout' && (
              <Command.Group heading="View settings">
                {(['terminal-only', 'explorer', 'board', 'both'] as BeadsView[]).map(id => (
                  <Command.Item key={id} onSelect={() => { setBeadsView(id); dismiss() }}>
                    {id === 'terminal-only' ? 'Terminal only' : id[0].toUpperCase() + id.slice(1)}
                  </Command.Item>
                ))}
                <Command.Item onSelect={() => { window.dispatchEvent(new Event('sidebar:toggle')); dismiss() }}>Toggle explorer collapse</Command.Item>
              </Command.Group>
            )}
          </Command.List>
        </>
      )}
    </Command.Dialog>
    </>
  )
}
