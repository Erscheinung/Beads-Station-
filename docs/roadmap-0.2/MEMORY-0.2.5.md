# Memory audit, 0.2.5 (`Code-r5t.3`)

User report: the app "eats RAM on macOS". Static audit plus a Chromium measurement. Nothing here was measured in WKWebView.

## Baseline (read-only `ps`, one snapshot, unknown workload)

No `Beads Station` main process or pty host was running when this was taken, so the app's own RSS is not known. 14 WebKit WebContent processes were running, none attributable to the app (RSS 46 MB to 1.03 GB; the largest four were 1031, 901, 709 and 320 MB). Treat as noise: re-take it with the app open (`ps -axo pid,rss,command | grep -i "beads station\|pty-host"`, then match the WebContent child by parent pid).

## Findings, ranked by likely impact

1. **Per-pane xterm buffers are the real RAM cost, by design.** Every opened pane keeps a live xterm (`src/lib/terminalSessions.ts:258`, 3000-line default, Settings > Terminal > Scrollback lines, range 100 to 50000, `terminalAppearance.ts:26,38`). A buffer row is cols x 12 bytes, so a full 3000-line pane at 200 columns is about 7 MB (calculated; xterm's typed arrays are outside the JS heap, so `Runtime.getHeapUsage` does not show them). Ten panes is about 70 MB; a user who raised scrollback to 50000 pays 16x that per pane. No renderer addon is used (no WebGL contexts), so there is nothing per-pane to release. Left unchanged: sessions must survive navigation and 3000 is already above the 5000-line floor discussed only for reductions (it is lower than 5000, so it was not lowered further).
2. **Process scan with working folders for every process**, `headless_agents.rs` `headless_agents_for_pty` (polled per visible pane): read cmd and cwd of all processes each call, then scanned them. Fixed: cmd only for the scan, cwd only for the matched headless agents. Fewer syscalls and smaller transient allocations per poll.
3. **Polls not gated on visibility**: `CostMeter.tsx` (gateway spend), `Statusline.tsx` (250 ms vim-mode tick and the minute clock). Now skip work while the window is hidden. Other polls (`HistoryView`, `SessionView`, `DesignerShell`, `follow.ts`, `useSessionTree`, `LiveSessions`, `terminalSessions` foreground poll, `headlessWatch`) already check `document.visibilityState`/hidden/minimized.
4. **Module caches checked and bounded**: `FindBar` transcript cache (15 s TTL), `ClaudeChat` chatViews (capped), `nativeRuns` event history (200 per run, 50 runs persisted), `paneUsage`/`lastRead` (cleared on session dispose), `headlessWatch` timers (cleared in stopPolling), `pty_host.rs` replay history (512 KB per terminal), per-pane checkpoints (200 lines, 64/140 KB caps). Minor: each session keeps `lastCheckpoint`, a string up to 140 KB, for change detection; a hash would save about 140 KB per pane. Not changed.
5. **Persisted screens**: every checkpoint of every pane goes into the saved layout; stringifying it is transient garbage rather than a leak. Not measured natively.

No frontend leak was found in the mock harness (below).

## Chromium measurements (mock IPC, `tests/live/memory.spec.ts`, `BS_MEMORY=1`)

Heap after two forced GCs, `Memory.getDOMCounters` for nodes and JS listeners, after 3 warm-up cycles. A cycle opens 3 tabs, visits every tab, closes each through the real close path (session disposed), visits all 7 Designer views, flips skins and switches workspace twice.

| Scenario (48 cycles) | Heap warm to end | DOM nodes | JS listeners |
| --- | --- | --- | --- |
| all | 16.8 to 19.8 MB | 750 to 750 | 496 to 496 |
| designer views only | 15.5 to 18.8 MB | 694 to 694 | 461 to 461 |

Heap growth (about 3 MB over 48 cycles, flattening: 12 cycles gave 2 to 2.5 MB) is Designer lazy state, not a per-cycle leak; nodes and listeners are flat. An early run of the spec showed nodes and listeners growing by 1700 and 1300; that was the spec closing panes with `closePaneById`, which does not dispose the session. The real close path (`closeFocusedPaneNow`) releases everything.

Scrollback test: JS heap 12.9 MB, 13.8 MB with a full 3000-line pane, 15.3 MB with 10000, 13.3 MB after dispose. This confirms typed buffers are not in the JS heap number.

Before/after for the fixes: the Chromium numbers above are the same before and after (the fixes are Rust process scanning and hidden-window polling, not visible to this harness).

## Fixed

- `src-tauri/src/headless_agents.rs`: cwd read only for matched processes.
- `src/components/CostMeter.tsx`, `src/components/Statusline.tsx`: no polling work while hidden.
- `tests/live/memory.spec.ts`: new, skipped unless `BS_MEMORY=1` (`BS_MEMORY_CYCLES`, `BS_MEMORY_PART=tabs|designer|workspace|all`).

## Not measured

WKWebView and the Rust processes (RSS per pane, pty host with many shells), real streaming Claude/Codex sessions over hours, xterm typed-array memory, effect of the persisted-screens JSON. Next step: with the packaged app open, sample `ps` RSS of main, WebContent and pty host at 0, 1, 5 and 10 panes, and with scrollback 1000 vs 3000.

## Startup and switching (main session, 2026-12-06)

Measured with opt-in Chromium specs (`BS_PERF=1 npx playwright test perf`,
`perf-profile`, `perf-ipc`). Relative numbers only; WKWebView is not measured.

- **Startup chunk.** `App` went from 766 KB to 297 KB minified. The markdown
  pipeline (react-markdown, unified, highlight.js: 349 KB), Settings (46 KB),
  the Board with dnd-kit (47 KB) and the old chat pane now load on first use
  (`src/components/LazyMarkdown.tsx`, `lazy()` in App, TerminalPanes and
  CommandPalette). Markdown shows as plain text for the moment it loads.
  Dev-server boot to ready: ~910 ms before, ~875 ms after.
- **Theme re-application.** Every attach and every theme event handed each
  xterm a new theme object, which re-injects xterm's CSS and rebuilds its
  glyph cache. Terminal and Designer now default to different themes, so each
  Terminal/Designer flip re-themed every live terminal, hidden ones included.
  Now: the same palette is not re-applied, and a parked session is themed
  when it is attached again.
- **Tab strip.** `TabBar` measured its overflow (a forced layout) on every
  App render because its effect depended on fresh callback identities; it
  now depends on the tab list only.
- **Saved-screen fingerprint.** The 140 KB joined copy of each pane's last
  saved screen is now a short hash (`screenFingerprint`).
- Switch latency in Chromium after the changes: tab switch ~15 ms median,
  Terminal/Designer flip ~16 ms, Designer view ~16 ms (one or two frames).
  Startup backend calls are single in production (StrictMode doubles them in
  dev only); no agent starts without a click.

Not changed, worth a native measurement first: xterm uses its DOM renderer
(rows are DOM, paused when off-screen). A WebGL renderer would stream faster
but costs one GPU context per pane; decide only with WKWebView numbers. The
bundled Nerd Font is a 2.5 MB TTF; a WOFF2 or subset would cut download and
parse but not decoded memory.
