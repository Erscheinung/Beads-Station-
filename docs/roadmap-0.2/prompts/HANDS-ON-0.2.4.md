# Hands-on checklist, 0.2.4

Packaged-app checks for **v0.2.4**. Automated tests run with mock IPC in Chromium and do not prove real PTYs, process trees, WKWebView, Finder services, or Windows/Linux installers.

## 1. Headless child agent watcher (split + floating overlay)

- [ ] Inside a live Antigravity (`agy`), Claude, or Codex pane, trigger a headless sub-run (`codex exec ...`, `claude -p --output-format stream-json ...`, or `agy -p ...`).
- [ ] A read-only live stream split opens automatically beside the pane with the right provider icon (Claude burst, Codex terminal circle, or Gemini spark), live pulsing status dot, elapsed timer, markdown/ANSI formatting, dimmed collapsible thinking, and colored tool badges.
- [ ] Scroll up while output streams: auto-scroll yields immediately and shows **Jump to live ↓**; clicking it snaps back to live.
- [ ] Click **Float**: the watcher pops out into a floating overlay over the workspace and closes the split.
- [ ] Click **Hide**: it collapses into a sleek floating pill with the provider icon; click the pill anytime to bring it back up, or click **Dock split** to snap it back into a split.
- [ ] When the headless process finishes, status switches to **Finished** and stays readable until dismissed.

## 2. Full-color restored screens & Antigravity restore

- [ ] Run Claude, Codex, and Antigravity (`agy`) in splits until colorful output (diffs, yellow/blue file paths, tables, banners) is visible. Quit and reopen Beads Station.
- [ ] Each restored pane renders its saved screen in full original ANSI colors and terminal font (no plain monochrome grey text), both as fallback and when toggling **Show saved screen**.
- [ ] The Antigravity (`agy`) pane restores with the Gemini icon badge, shows its conversation or full-color screen, and pressing Enter continues `agy --conversation <id>`. Nothing launches until Enter (unless opt-in auto-continue is enabled).

## 3. Codex usage & multi-split session limits

- [ ] Open a Codex pane (v0.172+ managed daemon): bottom-right status bar shows `Codex ... 5h N% · wk N% · resets HH:MM` promptly without staying blank.
- [ ] Open Claude and Codex (or two Claude splits) side by side and click back and forth: each split displays its own context % while both splits of the same provider keep live 5h/wk limits visible.

## 4. UX polish: toolbar, close highlight, smooth resize

- [ ] Inspect the terminal pane toolbar: compact ghost-icon buttons with hairline dividers and right-aligned Close pane (no bulky gray boxes).
- [ ] Split a terminal into 2–3 panes and press Close pane (`Cmd+W` / toolbar button): the exact pane being closed lights up with a red border + **"Closing this pane"** badge and is named in the dialog before you press Enter/Esc.
- [ ] Drag a split divider rapidly back and forth while a busy TUI (Claude/Codex/nvim) is open: the divider tracks smoothly at 60fps with a blue highlight and zero frame flashing mid-drag, then reflows cleanly once on release.

## 5. Opt-in auto-continue at reset & Finder service

- [ ] Open Settings → Sessions: confirm **Watch headless child agents** (on by default), **Continue agent sessions automatically** (opt-in, off by default), and **Auto-continue after 5-hour limit resets** (opt-in, off by default, reveals prompt & max-turns cap when toggled on).
- [ ] Right-click a folder in Finder → Quick Actions / Services: verify both **Open Folder in Beads Station** and **New Beads Workspace Here** appear and open the folder.

## 6. Multi-OS installers (from GitHub Release)

- [ ] macOS: install `Beads.Station_0.2.4_aarch64.dmg` in a test copy; About shows `v0.2.4` and Check for updates points to the public repo.
- [ ] Linux (Arch/Ubuntu): `chmod +x Beads.Station_0.2.4_amd64.AppImage && ./Beads.Station_0.2.4_amd64.AppImage` launches cleanly and opens a shell.
- [ ] Windows: NSIS `.exe` installer installs and launches cleanly with PowerShell/cmd.
