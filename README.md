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
  <a href="docs/releases/v0.3.0.md">What is new in 0.3.0</a> ·
  <a href="docs/releases">All release notes</a>
</p>

<p align="center">
  <img src="docs/images/releases/v0.3.0/workspace.png" width="900" alt="Tickets on the left, Claude and a shell side by side, in the Bathyscope theme">
</p>

> **Early preview, v0.3.2.** The terminal workspace is a daily driver on macOS. Releases are covered by unit, Rust and Chromium browser tests; what those cannot show is listed in each release's hands-on checklist. Screenshots come from the browser test harness with a made-up sample project.

## Why

You run Claude Code, Codex and Gemini in real terminals, next to Neovim, and you track the work in [Beads](https://github.com/steveyegge/beads) tickets. Beads Station keeps those terminals alive while you move around, tells you which one needs you, and shows what headless agents are doing, without starting a model you did not ask for.

- **Real terminals, kept alive.** Splits, tabs, zoom and saved layouts. Shells survive navigation, and optionally even quitting the app.
- **Agents on intent.** Nothing launches on mount, restore or a config read. Native CLI logins; no gateway key needed.
- **Knows what your agents are doing.** Waiting and finished rings, usage limits per split, headless child agents shown as they work.
- **Your editor, untouched.** Real Neovim/LazyVim with your config; app shortcuts never steal editor keys.
- **A Designer view** for requests, sessions, history and review, reading what the terminals already did.

## A tour

### Terminals that know what is running in them

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/leader.png" alt="The leader menu over two panes, Relay Lime theme"><br><b>One key opens everything.</b> <code>Cmd+P</code> names each next key: panes, tabs, agents, views, copy. <code>f</code> jumps to a pane by letter.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/pane-menu.png" alt="Right-click menu on a pane, Velvet Rope theme"><br><b>Right-click a pane</b> to copy the last output, find, split, zoom, start an agent beside it or give it its own theme.</td>
</tr>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/usage.png" alt="Usage card under the Claude icon, Ion Glass theme"><br><b>What is left, on hover.</b> Session and week limits for Claude, Codex and Gemini, with when they reset and how old the number is.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/restored.png" alt="A restored conversation, Silver Halide theme"><br><b>Pick up after a restart.</b> The pane shows the conversation and starts nothing until you press Enter.</td>
</tr>
</table>

### Agents you can follow

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/headless-summary.png" alt="A headless agent summary, Plotter theme"><br><b>Headless agents, readable.</b> What it was asked, what it is doing now and how it ended.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/headless-changes.png" alt="Diffs made by a headless agent, Fired Clay theme"><br><b>Its changes as diffs,</b> as they happen.</td>
</tr>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/agent-settings.png" alt="Agent settings as controls, Bathyscope theme"><br><b>Settings without the file.</b> Model, effort and permissions for each CLI, for every project or one. The previous version is kept.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/peek.png" alt="An image peeked at over a pane"><br><b>Peek.</b> <code>Cmd+click</code> an image or video path to see it over the pane, or compare it with the last commit.</td>
</tr>
</table>

### Work, with or without tickets

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/desk.png" alt="The Desk, Seal Paper theme"><br><b>Desk.</b> The newest answer, what needs you and where to pick up.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/board.png" alt="The board, Fired Clay theme"><br><b>Board.</b> Give a ticket, a task or a TODO note from your code to an agent, and see which agent needs you. It is useful before you have a single ticket.</td>
</tr>
</table>

### Themes with a character of their own

<p align="center"><img src="docs/images/releases/v0.3.0/themes.png" width="900" alt="The same workspace in eight themes"></p>

Relay Lime, Bathyscope, Velvet Rope, Plotter, Fired Clay, Silver Halide, Seal Paper and Ion Glass are new. There are 48 built in, over a thousand more under **Browse all**, and each split can have its own.

### And a cat

<table>
<tr>
<td width="50%"><img src="docs/images/releases/v0.3.0/game-run.png" alt="Cat Run across two terminal panes, Plotter theme"><br><b>Cat Run</b> plays over the text and splits already on your screen, and pauses when an agent needs you.</td>
<td width="50%"><img src="docs/images/releases/v0.3.0/scene.png" alt="Night city idle scene"><br><b>Sixteen idle scenes</b> when you step away. All of it can be turned off in Settings → Charm.</td>
</tr>
</table>

## Install

Download from [Releases](../../releases/latest). Every installer is built by GitHub Actions from the public source, and each release lists its SHA-256 checksums.

- **macOS (Apple Silicon):** open `Beads.Station_0.3.2_aarch64.dmg` and drag **Beads Station** to **Applications**. The app is ad-hoc signed, not notarized: on first launch, right-click it and choose **Open**, or allow it in **System Settings → Privacy & Security**.
- **Linux (x86_64):** `chmod +x Beads.Station_0.3.2_amd64.AppImage` and run it, or install the `.deb`. Built on Ubuntu 22.04 for broad glibc compatibility.
- **Windows (x86_64):** run `Beads.Station_0.3.2_x64-setup.exe`.

Install [`bd`](https://github.com/steveyegge/beads) for the ticket surfaces. `claude`, `codex`, `agy` and `nvim` are optional and start only when you ask. Each CLI keeps its own login.

## Earlier releases

- **0.3.2:** new terminals start at their real size, kept terminals can no longer freeze each other, a restarted shell shows its last screen, and small windows cut nothing off.
- **0.3.1:** security fix: words from a ticket or a TODO note can no longer act as shell commands. Update from any earlier version.
- **0.2.9:** opt-in phone alerts: Claude Code's Remote Control for sessions started here, and experimental Apple Reminders for the rest.
- **0.2.8:** optional Local Qwen dock and Designer tab, off by default.
- **0.2.7:** the cat comes to the pane that needs you, failed commands, Needs you, request templates, Peek compare.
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
