# Hands-on checklist, 0.2.6

Packaged-app checks for **v0.2.6**. The automated tests ran in Chromium with mock IPC. They do not prove WKWebView, real PTYs, the asset protocol or macOS helpers.

## 1. Icon

- [ ] The Dock, Finder, Cmd+Tab and About show the bead chevron with the amber cursor, crisp at small sizes.

## 2. Live reflow

- [ ] Split a pane, print long lines (`seq -s ' ' 1 400`), drag the seam slowly and quickly. Text rewraps during the drag without flashing.
- [ ] With Claude Code or Codex running in a pane, drag a seam. Its screen should not be reprinted into scrollback more than once after you let go.

## 3. Peek

- [ ] `ls` a folder with images, Cmd+click a `.png`, `.jpg`, `.gif`, `.svg`. The overlay shows it over that pane; zoom, pinch, pan.
- [ ] Cmd+click a large `.mov` or `.mp4`: it plays and seeks to the end quickly.
- [ ] A `.heic` or `.tiff` either shows or says it cannot and offers Open in Preview.
- [ ] Open in Preview, Quick Look and Reveal in Finder work and no permission prompt appears.
- [ ] Escape returns the cursor to the shell. Cmd+click on a `.ts` path still opens the editor.
- [ ] Click an image in the Explorer and in Designer → Session → changed files.

## 4. Headless view

- [ ] Run `claude -p "…" --output-format stream-json`, `codex exec "…"` and `agy -p "…"` inside panes. The live line follows what each is doing, steps fold, the summary counts look right, and the Result card appears (Codex shows Exited: it reports no final result).
- [ ] In fullscreen terminal (Cmd Shift Enter), pills sit in the pane header and never cover the last rows.

## 5. Cat and idle scenes

- [ ] The cat faces left when it walks left.
- [ ] With a vertical split, over a few visits it climbs the seam, sits on top and climbs down. It never covers the cursor row for long.
- [ ] Type quickly: it sits up and watches. Split a pane: it startles.
- [ ] Settings → Charm → Idle scene: try each new scene. Set Idle scene area to Empty areas only: the scene stays off the focused pane. Any key dismisses it and still reaches the shell.
- [ ] Note CPU in Activity Monitor with the cat walking and with a scene showing.

## 6. Designer

- [ ] Needs Your Eye lists a pending human gate and a waiting pane; clicking each jumps to it.
- [ ] Session: Start Gemini shows the Gemini mark; nothing starts until you click. Run Bar on a request starts only on Start.
- [ ] Cmd Shift N from Terminal opens Quick capture; Save & open in Session creates the bead and does not start an agent.
- [ ] On Bead map and History the right rail folds; the count badge shows gates and running agents.

## 7. Settings and Cmd+K

- [ ] Settings search "cat" lands on Charm; "scrollback" lands on Terminal; Reset this section resets only that section.
- [ ] Cmd+K "term", "split", "cat": commands and Settings come first, conversations and tabs after.

## 8. Memory

- [ ] With the app open, run `scripts/measure-rss.sh "1 pane"`, open 5 and 10 panes and repeat. Paste the lines into Todoist (feature "Measure memory per pane").
