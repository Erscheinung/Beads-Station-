<p align="center">
  <img src="design/icon/app-icon.svg" width="112" alt="Beads Station icon">
</p>

<h1 align="center">Beads Station</h1>

<p align="center">
  A terminal-first workspace for coding agents, with tickets, review and a Designer view on top.<br>
  Tauri 2, Rust, React and xterm. macOS first, with Windows and Linux builds.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download</b></a> ·
  <a href="docs/releases/v0.2.9.md">What is new in 0.2.9</a> ·
  <a href="docs/releases/v0.2.8.md">0.2.8 notes</a>
</p>

<p align="center">
  <img src="docs/images/releases/v0.2.6/developer-fahrenheit.png" width="880" alt="Ticket board above a terminal in the Fahrenheit theme">
</p>

> **Early preview, v0.2.9.** The terminal workspace is a usable daily driver on macOS. This release is covered by unit, Rust and Chromium browser tests; the new phone features have not been tried on a real Mac or iPhone yet. Screenshots come from the browser test harness with a made-up sample project.

## Why

You run Claude Code, Codex and Gemini in real terminals, next to Neovim, and you track the work in [Beads](https://github.com/steveyegge/beads) tickets. Beads Station keeps those terminals alive while you move around, tells you which one needs you, and shows what headless agents are doing, without starting a model you did not ask for.

- **Real terminals, kept alive.** Splits, tabs, zoom and saved layouts. Shells survive navigation, and optionally even quitting the app.
- **Agents on intent.** Nothing launches on mount, restore or a config read. Native CLI logins; no gateway key needed.
- **Knows what your agents are doing.** Waiting and finished rings, usage limits per split, headless child agents shown as they work.
- **Your editor, untouched.** Real Neovim/LazyVim with your config; app shortcuts never steal editor keys.
- **A Designer view** for requests, sessions, history and review, reading what the terminals already did.

## New in 0.2.9

Two ways to hear from your agents when you walk away. Both are off by default, in **Settings → Notifications → Phone**, and with both off nothing extra runs. Neither has been tried on a real Mac and iPhone yet: the [hands-on checklist](docs/roadmap-0.2/prompts/HANDS-ON-0.2.9.md) is how to check.

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.2.9/phone-claude.png" alt="Phone settings with Claude on my phone turned on"><br><b>Claude on my phone.</b> Sessions you start or resume here get Claude Code's own Remote Control, so you follow and approve them in the Claude app. On macOS its permission alerts stay quiet while you are at the computer. Beads Station runs no server and approves nothing.</td>
<td width="50%"><img src="docs/images/releases/v0.2.9/phone-reminders.png" alt="Apple Reminders alert settings with a test button"><br><b>Apple Reminders alerts</b> (experimental, macOS). For Codex, Gemini and long commands: a pane that waits while you are away adds a reminder, and iCloud alerts your iPhone. It names the workspace, never the command.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/releases/v0.2.9/away-chip.png" alt="Away chip in the top bar beside a waiting Codex pane"><br><b>Away</b> shows in the top bar while either is on and you have locked the screen or stopped typing. Click it for these settings.</td>
</tr>
</table>

## New in 0.2.8

- **Optional Local Qwen (KC AI) integration (off by default).** Enable under **Settings → Agents & Tools → Local Qwen (KC AI)** with a loopback-only URL (`http://127.0.0.1:3090`), choose placement (**Terminal TopBar shortcut**, **Designer tab**, or **Both**), and pick the default dock view (**Chat**, **Overview**, or **Jobs**).
- **Terminal TopBar shortcut & floating dock.** Adds a 4th `Qwen` ring-and-tail icon beside Claude, Codex, and Gemini in the TopBar launcher pill, toggling a floating Local Qwen dock card (`mode=dock`) without starting any model or background process.
- **Designer `Local Qwen` tab.** Embeds the modular KC AI workspace (`mode=tab`) in Designer view, syncing the active workspace folder and Paper/Standard look over an origin-restricted, read-only `postMessage` bridge.

## New in 0.2.7

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.2.7/cat-nudge-tab.png" alt="The cat sitting on a terminal tab"><br><b>The cat comes to tell you.</b> A pane in another tab finished or needs you: the cat leaps onto that tab and paws at it until you look. Click it to go there.</td>
<td width="50%"><img src="docs/images/releases/v0.2.7/cat-nudge-split.png" alt="The cat on top of a split"><br><b>In a split,</b> it sits on the top edge of the pane that needs you. It droops its ears when a command fails, and right-click sends it for a nap.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.7/needs-you.png" alt="Needs you count in the top bar"><br><b>Needs you</b> in the top bar: waiting panes, human gates and work to review, one click away.</td>
<td><img src="docs/images/releases/v0.2.7/command-palette-needs-you.png" alt="Cmd+K with Needs you first"><br><b>Cmd+K</b> lists the same items first.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.7/peek-compare.png" alt="Peek comparing an image with the last commit"><br><b>Peek compare.</b> Swipe between an image and its last committed version; arrow keys step through the folder.</td>
<td><img src="docs/images/releases/v0.2.7/history-changes.png" alt="History showing a conversation's commits"><br><b>History</b> shows the commits a conversation made, with their diffs.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.7/request-templates.png" alt="Request templates"><br><b>Request templates</b> for bugs, features and spikes. <code>h j k l</code> on the Requests board.</td>
<td><img src="docs/images/releases/v0.2.7/settings-changed-only.png" alt="Settings showing changed rows"><br><b>Settings</b> marks what you changed and keeps your search across sections.</td>
</tr>
</table>

## Tour of 0.2.6

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.2.6/headless-view.png" alt="Headless agent view"><br><b>Headless agents, explained.</b> What the agent is doing now, files read and edited, tool calls folded into steps, and a Result card at the end.</td>
<td width="50%"><img src="docs/images/releases/v0.2.6/peek.png" alt="Peek overlay over a pane"><br><b>Peek.</b> Cmd+click an image or video path to see it over the pane. Zoom, pan, play, or hand it to Preview or Quick Look.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.6/designer-requests.png" alt="Designer requests with Needs Your Eye"><br><b>Designer.</b> A Needs Your Eye inbox, grouped views, a right rail that folds away, and one Run Bar to start work.</td>
<td><img src="docs/images/releases/v0.2.6/quick-capture.png" alt="Quick capture"><br><b>Quick capture.</b> Cmd Shift N from anywhere writes a request and can open it in a live session.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.6/idle-city.png" alt="Night city idle scene"><br><b>Idle scenes.</b> Eleven ASCII scenes when you step away. Any key dismisses them and still reaches the terminal.</td>
<td><img src="docs/images/releases/v0.2.6/idle-lighthouse.png" alt="Lighthouse idle scene"><br><b>Charm, optional.</b> A pixel cat that climbs split seams and reacts to the terminal, a status-bar face, and scenes that can stay off the pane you were reading.</td>
</tr>
<tr>
<td><img src="docs/images/releases/v0.2.6/settings-search.png" alt="Settings search"><br><b>Settings search</b> jumps to the section with the match. In Cmd+K, commands and Settings always come first.</td>
<td><img src="docs/images/releases/v0.2.6/usage-chip.png" alt="Usage in the status bar"><br><b>Usage per split.</b> Context and 5-hour and weekly limits for Claude, Codex and Gemini, with their age.</td>
</tr>
</table>

<details>
<summary><b>More screenshots</b></summary>

| | |
| --- | --- |
| ![Designer Session](docs/images/releases/v0.2.6/designer-session.png) | ![Designer History](docs/images/releases/v0.2.6/designer-history.png) |
| ![Bead map](docs/images/releases/v0.2.6/designer-bead-map.png) | ![Designer Agents](docs/images/releases/v0.2.6/designer-agents.png) |
| ![Pinned](docs/images/releases/v0.2.6/designer-shelf.png) | ![Find in pane](docs/images/releases/v0.2.6/find-bar.png) |
| ![Workspace picker](docs/images/releases/v0.2.6/workspace-picker-fahrenheit.png) | ![About](docs/images/releases/v0.2.6/about.png) |

</details>

## Install

Download from [Releases](../../releases/latest). Every installer is built by GitHub Actions from the public source, and each release lists its SHA-256 checksums.

- **macOS (Apple Silicon):** open `Beads.Station_0.2.9_aarch64.dmg` and drag **Beads Station** to **Applications**. The app is ad-hoc signed, not notarized: on first launch, right-click it and choose **Open**, or allow it in **System Settings → Privacy & Security**.
- **Linux (x86_64):** `chmod +x Beads.Station_0.2.9_amd64.AppImage` and run it, or install the `.deb`. Built on Ubuntu 22.04 for broad glibc compatibility.
- **Windows (x86_64):** run `Beads.Station_0.2.9_x64-setup.exe`.

Install [`bd`](https://github.com/steveyegge/beads) for the ticket surfaces. `claude`, `codex`, `agy` and `nvim` are optional and start only when you ask. Each CLI keeps its own login.

## What is new in 0.2.7

- **The cat comes to tell you:** it leaps onto the tab, or the top of the split, that finished or needs you. Click to go there, double-click for waiting panes, right-click for a nap.
- **Failed commands:** OSC 133 prompt marks (zsh built in, snippets for bash and fish). The cat droops its ears on a failure, and commands over 30 seconds notify when they end.
- **Needs you** in the top bar and at the top of Cmd+K.
- **Headless tokens and cost**, when the CLI reports them.
- **Designer:** Open terminal here in a ticket's worktree, `h j k l` on the Requests board, request templates, a Session filter with "new since capture", and what each conversation changed in History.
- **Peek:** step through the folder, compare with the last commit, Open and Reveal on Windows and Linux.
- **Settings** keeps its search and marks changed rows. **Links open in your browser** again. **Todoist handoff** offered when an agent session ends.
- **Read-only scripts** to measure memory per pane and whether resuming costs tokens.

Full notes, known gaps and the test checklist: [docs/releases/v0.2.7.md](docs/releases/v0.2.7.md).

## Earlier releases

- **0.2.6:** new icon, live reflow, Peek, headless agent view, a livelier cat and seven idle scenes, Needs Your Eye, Settings search.
- **0.2.5:** headless agents show their work, 40 themes plus a 1,239-scheme catalogue, History as a chat, optional Todoist, the first charm.
- **0.2.4:** headless child agent watcher, full-colour restored screens, Antigravity restore, multi-OS builds.
- **0.2.3:** native browser view, agent configuration explorer, window zoom, all-session search, ticket worktrees, per-prompt snapshots.
- **0.2.2:** usage chip, offline handoff notes, Cmd+F, bring in an outside terminal, sounds.
- **0.2.0 – 0.2.1:** Designer Desk (History, Pinned, Session), restored agent panes, the shared top bar.

Notes for each are in [docs/releases](docs/releases).

## Development

Prerequisites: macOS, Node/npm, Rust/toolchain from `rust-toolchain.toml`, and Xcode command-line tools. Install `bd`, `claude`, `codex`, or `nvim` for the integrations you use. Log into the agent CLIs using their own terminal login flows; a gateway key is not required.

```sh
npm install
npm run tauri dev
```

Initialize the repository-local Beads database after a fresh clone (or after
moving the checkout to another machine):

```sh
npm run beads:setup
```

This runs `bd bootstrap --yes`, which imports the tracked
`.beads/issues.jsonl` export into an ignored embedded Dolt database under this
clone's `.beads/` directory. The database is local to the checkout, so clone
paths and machines do not need to match. Re-running the command is safe and
does not edit the tracked JSONL export or commit runtime database files. It
requires a current `bd` installation with the `bootstrap` command.

The native app uses port 1420. Open a project from the picker, then use the terminal or start an agent explicitly. The `+` beside workspace tabs and **Open workspace** in the command palette return to the picker. **Discovery roots** accepts one root per line. Folder paths can start with `~/` and may contain spaces; no shell interpolation is used to open them.

To install the JavaScript dependencies, pinned Rust toolchain, and macOS
development prerequisites before starting the app, run ./setup.sh.

The frontend `predev`/`prebuild` hooks run `scripts/audit-emoji.mjs`, which fails the build if any emoji glyphs land in JSX text (Codicons via the `codicon` font are fine; literal emoji are not).

Application workspace settings and session IDs are stored with Tauri's plugin store. The frontend stores the explicit open-workspace list, active workspace, layout, and appearance locally. The legacy active-project setting is migrated only when unambiguous; old discovery results are not treated as an open-workspace list.

## Authentication and optional notes

Native CLI authentication is the default. At startup, native mode removes inherited Anthropic gateway API-key/base-URL overrides so they do not override the CLI's local account. The app does not read or copy the CLI's credentials. Gateway spending lookups are disabled in native mode; unavailable usage is not represented as a fabricated quota.

To opt into a gateway on a machine that needs it:

```sh
BS_AUTH_PROFILE=gateway BEADS_STATION_ENV=/absolute/path/to/private.env npm run tauri dev
```

The explicit file can contain the gateway's Anthropic environment variables. Do not commit credentials. No `.env` file is searched automatically beside the executable or on another user's filesystem. Gateway mode can also use explicitly inherited environment variables.

Optional daily notes and sensors share `~/Documents/Beads Station`. Override the root with `BEADS_STATION_VAULT=/path/to/vault` (or a quoted `~/...` path). Daily entries go to `Daily/`; sensors inspect `Daily/` and `Implementation Prompts/`. This integration is independent of project discovery.

## Resource limits

- `BS_MAX_SPAWNS`: short bd/git operations, default 3, maximum 16.
- `BS_MAX_AGENTS`: persistent Claude/conductor processes, default 4, maximum 32.
- `BS_MAX_TERMINALS`: local PTYs, default 16, maximum 64.

At agent/terminal capacity, a new request reports a clear error instead of waiting indefinitely. UI reads retain their own capacity. These are local resource limits, not token budgets.

## Verification

```sh
npm run build
npm test
npx playwright install chromium  # once per Playwright browser version
npm run test:live
cargo test --manifest-path src-tauri/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml --quiet
```

The build includes the emoji audit. Unit tests use two workers and jsdom storage, including on Node 25. Browser tests run on **port 1422** with mock IPC so they can coexist with native development on 1420. They verify browser focus and UI behavior, not WKWebView, native authentication, actual PTYs, or process persistence. Use the native app for those checks.

For an app bundle:

```sh
npm run tauri build
```

Old DMG artifacts may predate the native file-limit repair and can produce repeated `Too many open files (os error 24)` notifications. Quit old Beads Station instances and replace them with the current DMG before evaluating the app. Signing, notarization, auto-update, and broader distribution polish remain future work.

## Agent workflow

Read [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md), and the [implementation plan](docs/ASTRA-DAILY-DRIVER-PLAN.md). `BEADS-CONTEXT.md` records historical work and should not be treated as a current machine setup guide. Track implementation with bd from this repository, using verified writes; do not edit the database or passive JSONL export by hand.
