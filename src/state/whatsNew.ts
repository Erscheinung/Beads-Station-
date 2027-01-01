// "What's new" after an update. The notes are short and written for the
// person using the app; the full text lives in docs/releases/.

import appPackage from '../../package.json'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export const LAST_SEEN_VERSION_KEY = 'beads-station.last-seen-version'

export const RELEASE_HIGHLIGHTS: Record<string, readonly string[]> = {
  '0.3.2': [
    'New terminals start at the size of their pane, so the first lines a program prints are no longer wrapped for a narrower one.',
    'An agent you start opens beside your work only when there is room for both. Otherwise it gets its own tab.',
    'Terminals kept running after you quit: one stuck program can no longer freeze the others, and a flood of output waits for the window instead of piling up.',
    'Fixed: a resume command could land in a program that was already running, two workspaces could share one shell, and work given to an agent could open in the wrong workspace if you switched quickly.',
    'A shell that had to start again shows its last screen above the new prompt.',
    'Small windows: buttons fold to icons instead of running off the edge. The outline of the active pane is back.',
    'Designer requests: Shift+L moves a card on and Shift+H moves it back. Finishing one asks first.',
  ],
  '0.3.1': [
    'Security fix: the words of a ticket or a TODO note can no longer act as a command when you give it to an agent. This mattered most on Windows, and for repositories other people write to.',
  ],
  '0.3.0': [
    'Right-click a terminal pane for copy, last command output, find, split, zoom, start an agent beside it and more. Cmd+P is now a full menu that names every key; press f there to jump to a pane by letter.',
    'Point at the Claude, Codex or Gemini icon to see how much of the session and week is left. Right-click it to change its model, effort and permissions without opening a file.',
    'The Board does the work now: type a task or pick a ticket and give it to Claude, Codex or Gemini. It shows every open agent and which one needs you. With no tickets yet, it lists the TODO notes already in your code.',
    'Headless agents are readable: Summary, Changes and Activity, with real diffs and how it ended.',
    'Designer opens on the Desk: the newest answer, what needs you and where to pick up. It works without tickets.',
    'Eight new themes with their own character (try Bathyscope, Fired Clay or Seal Paper), and readable text in all of them.',
    'A new cat with five coats. Click it for two small games played on your own screen. Five new idle scenes.',
    'Notifications show what each pane said. Restored panes read like a conversation, with your other ones a click away.',
  ],
  '0.2.9': [
    'Claude on your phone (off by default): Claude sessions you start or resume here can be followed and approved in the Claude app, through Claude Code\'s own Remote Control. Your phone stays quiet while you are at the Mac. Settings > Notifications > Phone.',
    'Apple Reminders alerts (experimental, macOS, off by default): while you are away, a waiting Codex or Gemini pane or a finished long command adds a reminder, and iCloud alerts your iPhone. Alerts only: completing one approves nothing.',
    'An Away chip in the top bar while either is on and you are away.',
  ],
  '0.2.7': [
    'The cat now comes to tell you. When a pane in another tab finishes or needs you, it leaps onto that tab and paws at it; in a split it sits on the top edge of that pane. Click it to go there, double-click for all waiting panes, right-click for more (including a nap).',
    'Failed commands: the cat droops its ears when a command fails, and comes over after a few in a row. A command that ran for 30 seconds or more lets you know when it ends. zsh works out of the box; Settings > Charm has snippets for bash and fish.',
    'Needs you: a count in the top bar and a group at the top of Cmd+K for waiting panes, human gates and work to review.',
    'Headless agents show tokens and cost when the agent reports them.',
    'Designer: Open terminal here on a ticket (in its worktree if it has one), h j k l on the Requests board, request templates, a filter and "new since capture" in Session, and what each conversation changed in History.',
    'Peek: step through the folder with the arrow keys, compare an image with the last commit, and Open / Reveal on Windows and Linux.',
    'Settings keeps your search when you change section and can show only what you changed. Links in the app open in your browser again. When an agent session ends you can send a handoff to Todoist (you see the draft first).',
  ],
  '0.2.6': [
    'A new icon: a prompt chevron strung from beads, with an amber cursor.',
    'Text rewraps while you drag a split, not only when you let go. The shell still hears only the final size, so Claude and Codex do not reprint.',
    'Cmd+click an image or video path in a terminal, the Explorer or the Session changes to peek at it over the pane: zoom, pan, play, then Open in Preview, Quick Look or Reveal in Finder.',
    'Headless agents read better: what the agent is doing right now, files read and edited, tool calls folded into steps, and a Result card at the end. An exit without a result is never shown as success.',
    'The cat faces where it walks, climbs split seams to sit on top of a pane, watches you type, startles when a pane splits, yawns, pounces and chases its tail. Seven new idle scenes, and an option to keep them off the pane you were reading.',
    'Designer: a Needs Your Eye inbox, grouped views, a right rail that folds away on wide views, Gemini in Session with one Run Bar, a unified or split diff viewer, and quick capture with Cmd Shift N.',
    'Settings has a search that jumps to the right section, grouped sections and Reset this section. In Cmd+K, commands and Settings always come before files, tabs and conversations.',
  ],
  '0.2.5': [
    'Headless agents you start from Claude, Codex or Gemini now show their work as it happens: an ordered step strip, a live "now" line, tool results with exit codes and edit diffs. Gemini -p runs are found, and runs with no log say so and show process activity.',
    'Finished headless agents clear themselves after a few seconds. Flick a pill away or press its x, and several pills fold into one stack instead of covering the terminal.',
    'Usage limits say how old they are ("as of 16:42") and no longer show an old percentage as current after the window resets.',
    'Forty themes plus Browse all (over a thousand Ghostty schemes, loaded only when opened), Fahrenheit for Terminal and One Light for Designer on fresh installs, and a theme per split: right-click a pane.',
    'History reads like a chat: your prompts as bubbles, clean markdown, one-line tool calls, and the long "continued from a previous conversation" summary folded away. The Paper look is now Napkin-style.',
    'Optional Todoist: turn it on in Settings, then send a ticket or a handoff note as a task. You always see and edit the draft first.',
    'A little charm: a cat that wanders the bottom of the window, a status-bar face that shows what your agent is doing, and ASCII scenes when you step away. Each can be turned off in Settings > Charm.',
    'Faster: less code at startup, no re-theming of hidden terminals when switching views, and lighter background polling.',
  ],
  '0.2.4': [
    'Headless child agent live watcher: when Claude, Codex or Gemini runs another agent headlessly (codex exec, claude -p, agy -p), a formatted live stream opens in a split and can be popped out as a floating workspace overlay or minimized pill with provider icons.',
    'Full-color restored screens: cached terminal screens after a restart or update now preserve original ANSI colors, bold/dim styles, diffs and formatting for Claude, Codex and Antigravity instead of monochrome plain text.',
    'Antigravity / Gemini panes now restore after a restart with conversation history and Enter to continue (agy --conversation <id>).',
    'Fixed Codex usage missing in the bottom status bar (works with Codex 0.172+ managed daemon via folder matching and account-wide limits) and shared provider 5-hour/weekly limits across splits while keeping context per pane.',
    'UX polish: redesigned sleek ghost-icon terminal pane toolbar, red target-pane highlight on close confirmation, and silky-smooth split resizing without mid-drag frame refreshes.',
    'Opt-in auto-continue loop after 5-hour limit resets (with configurable prompt and max-turns safety cap in Settings → Sessions), plus Finder "New Beads Workspace Here" service and GitHub Actions multi-OS release builds (macOS DMG, Windows NSIS, Linux AppImage).',
  ],
  '0.2.3': [
    'Usage in the bottom status bar for Claude, Codex and Antigravity, for whichever split has focus. The Gemini launcher checks its command and offers agy.',
    'Drag a folder, or a terminal title-bar folder icon, onto a pane: Paste path or Open terminal here. Fewer false "finished working" rings and a split reflow fix.',
    'Browser panes use a native web view: sites that refuse framing now load and sign-ins persist. An iframe fallback is in Settings.',
    'Right-click a launcher to explore the agent configuration. Tidier top bar, and whole-window zoom with Cmd Shift = / - / 0.',
    'Copy on select everywhere. Pinned survives restarts, can be reordered, pins selected text and types an item into an agent. Cmd Shift Y searches all sessions; a git worktree per ticket.',
    'Designer: History reads as a conversation, an optional Paper look, a more useful left column, a foldable right rail and a reminder when a limit resets.',
    'Per-prompt snapshots with erase and fold in the Designer Session, kept in a shadow git store that never touches your repository. A transcript can sit beside a live agent pane.',
  ],
  '0.2.2': [
    'A live usage chip and status-bar limits for Claude, Codex and Gemini. For a hand-typed claude, press Add in Settings → Sessions again to enable the status line.',
    'At 95% of a context window the app saves an offline handoff note (opens in Pinned) and keeps a prompt journal. Nothing is sent to a model.',
    'Optional notification sounds for waiting, responded and subagent events (Settings → Notifications).',
    'Cmd+F finds in a pane, Cmd Shift F searches every pane in the workspace, and matches are highlighted in restored panes and History.',
    'Bring in a terminal…: adopt a Claude, Codex or Gemini session started outside the app, attach to a tmux session, or drop a folder.',
    'Eight new themes, Match system appearance, and toggle-theme cycling in order or shuffled. Commands you type get their own colour.',
    'Restored chat panes read as conversations with Continue and Start new session. History can go to a running session, show a New turns pill and Fork here.',
    'Fixes: Gemini scrolling, the saved screen, path decoding, ~ paths, dictation, paste fallback, a tab overflow menu and a hint when a folder has no Beads database.',
  ],
  '0.2.1': [
    'A pane that ran Claude or Codex before a restart now shows that conversation: searchable, with a message box. Enter reopens the CLI on exactly that conversation, and typed text is sent as the first message.',
    'One top bar for Terminal and Designer, with Claude, Codex and Gemini launchers that use the commands set in Settings → Sessions.',
    'Cmd Shift D flips Terminal and Designer, Cmd Y opens History, Cmd / shows every shortcut, and Cmd Shift H, J, K, L move between panes.',
    'Cmd+click a path, path:line or ~/path in a terminal opens it in your editor. The browser pane moved to Cmd Shift B.',
    'Designer: a live Agents view with subagents and a session timeline, a Requests board with focus lens and epic groups, Pinned drops and Obsidian notes.',
    'Optional, off by default: Settings → Sessions → Continue agent sessions automatically.',
  ],
  '0.2.0': [
    'Designer → History: every Claude Code and Codex session in a folder, read as a formatted conversation. No resume needed, no tokens used, and it works after a restart.',
    'Resume in Session starts the CLI on exactly the conversation you were reading. A ticket lists the sessions that worked on it.',
    'Designer → Shelf: pin text, a file or a markdown note (an Obsidian note works) and type it into any running agent. It never presses Enter.',
    'A quiet usage meter: Codex 5-hour and weekly limits against an even pace, and Claude output tokens for the week. Read from the CLIs’ own files.',
    'After a restart, a pane that ran Claude or Codex shows that conversation read-only. Session usage appears for both CLIs, in History and on a live agent pane.',
    'Restore split undoes Unsplit. Cmd+click a link opens the browser in a new tab, and Cmd+click a markdown path opens its folder.',
    'Native File, View, Window, Help and Agents menus, and a Finder right-click action: Open Folder in Beads Station.',
  ],
  '0.1.7': [
    'Far fewer crashes: one bad event no longer takes the whole app and its terminals down. Settings → About lists anything it recovered from.',
    'A program that floods its terminal now slows down instead of filling memory, and a blank web page reloads itself.',
    'Designer: Requests is a board, and the Bead map groups beads into epics with real blocker arrows. Click to inspect, double-click to open any bead.',
    'New shortcuts without Option: Cmd Shift arrows move between panes and take the cursor with them, Cmd 1–9 picks a workspace, Cmd [ and ] step through them, Cmd Shift W closes one. Control Shift 1–9 picks a terminal tab.',
    'Start Claude chat now opens the real CLI in a terminal pane. Settings → Sessions sets the command, for example claude --dangerously-skip-permissions.',
    'Dropped files land in the pane under the pointer. Tabs and workspaces can be dragged to reorder.',
    'Chats and browser panes have a close button, and Join tabs undoes Unsplit.',
    'Dragging a split no longer sticks to the cursor over a browser pane. Cmd+click a link opens it in the browser pane, and sites that refuse to appear there say so.',
    'Open workspace can clone a git repository. The 16-terminal limit is gone.',
  ],
  '0.1.6': [
    'Terminal rows no longer hide under the status bar in the Terminal only view.',
    'Switching terminal tabs or panes puts the cursor in the shell. A plain shell starts again by itself after a restart.',
    'Selecting text in a terminal copies it. Hold Option while dragging to select inside Claude Code, Codex or Neovim.',
    'Cmd + and Cmd - change the terminal text size. Shortcuts can use Tab, and Control+letter keys reach the shell again.',
    'Cmd I lists every pane that is waiting for you. Settings → Notifications can also post to macOS Notification Center.',
    'Claude Code can tell a pane exactly when it needs you, and a restart reopens the exact conversation a pane had (Settings → Notifications → Exact signals).',
    'Cmd Shift L opens a browser pane beside the terminal. Local links printed by a dev server open there.',
    'Designer → Session runs the real Claude Code or Codex CLI next to the files it changed, and can capture, approve and close a ticket.',
    'Designer runs can use the Opus conductor, and show what delegated workers are doing.',
    'Updates can install themselves: Settings → About → Install, then Restart to update.',
    'Optional: Settings → Sessions → Keep terminals running when Beads Station quits.',
    'Open a folder from Finder with Open With, or drop it on the Dock icon.',
  ],
}

function compare(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] || 0) - (right[index] || 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * Highlights of every release newer than the one last seen, newest first.
 * Empty on a first install: there is nothing "new" to someone who just arrived.
 */
export function unseenHighlights(
  current: string = appPackage.version,
  storage: Pick<Storage, 'getItem' | 'length'> = localStorage,
): { version: string; items: readonly string[] }[] {
  let seen: string | null = null
  try { seen = storage.getItem(LAST_SEEN_VERSION_KEY) } catch { return [] }
  // 0.1.5 and earlier never wrote this key; other saved settings mark an upgrade.
  if (seen === null) {
    if (storage.length === 0) return []
    seen = '0.1.5'
  }
  const from = seen
  return Object.keys(RELEASE_HIGHLIGHTS)
    .filter(version => compare(version, from) > 0 && compare(version, current) <= 0)
    .sort((a, b) => compare(b, a))
    .map(version => ({ version, items: RELEASE_HIGHLIGHTS[version] }))
}

export function markVersionSeen(current: string = appPackage.version): void {
  try { localStorage.setItem(LAST_SEEN_VERSION_KEY, current) } catch { /* optional storage */ }
  persistDurableUserConfigKey(LAST_SEEN_VERSION_KEY)
}
