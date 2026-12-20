# Beads Station 0.2.7 plan

Source: the Todoist task "Beads Station - release 0.2.7" (Bugs/Fixes and
Features subtasks, read 2026-12-20) plus the user's ask for a more interactive,
more useful cat. Each line names where the work lives and how it is proven.
Beads (`bd`) is not available in the cloud checkout that built this release:
create or reconcile the matching beads on the Mac (epic suggestion: `Code-027`).

## Bugs and fixes

| # | Item | Plan | Proof |
| --- | --- | --- | --- |
| B1 | Five `claude.rs` tests fail in a parallel `cargo test` | One test-only mutex guards the global `SESSIONS` / `MODES` maps; runtime untouched | 3 full parallel `cargo test` runs |
| B2 | Clicking a Settings section clears the search | The section button no longer resets the query; only the clear button does | Playwright step in `neon-026-designer-settings.spec.ts` |
| B3 | 0.2.6: clicking links does not open the browser | Route every link opener (terminal links, markdown, Peek, About) through one `openExternal` helper with the opener plugin and a `window.open` fallback; widen the opener capability to `https://` and `http://` | Vitest for the helper; capability JSON checked |
| B4 | Does resuming Claude/Codex cost tokens before typing? | `scripts/measure-resume-cost.sh`: records the session file's usage lines before/after a resume the user starts by hand. No UI claim until measured | Script syntax check; the measurement is a hands-on step |

## Features

| # | Item | Plan |
| --- | --- | --- |
| F1 | Cat notices failed commands | OSC 133 (FinalTerm `D;<exit>`) parser in `terminalSessions.ts`, additive and cheap; `noteCommandExit` in `charmSignals.ts`; cat flattens its ears and shows `×` on non-zero exits, ignores success. Shell snippet offered in Settings → Charm |
| F2 | Cat nudges where the work is | New cat behaviour: when a pane finishes or waits **out of sight**, the cat runs to the workspace tab or terminal tab that holds it, hops up, sits on the tab and paws it. When the pane is **in a visible split**, it hops onto that pane's top edge. Click the nudging cat to jump there. Hover shows what it is nudging |
| F3 | More useful cat | Long command (≥ 30 s via OSC 133) that ends while you look elsewhere → the cat brings it to your attention; double-click the cat for "what's waiting" (opens Needs you); right-click: Nap for an hour, Go to what's waiting |
| F4 | Needs you at the top of Cmd+K | A "Needs you" group (waiting panes, open human gates) ranked first only when non-empty |
| F5 | Needs Your Eye count in the Terminal top bar | Count chip reusing `needsYourEye.ts`; click opens a popover with the same items |
| F6 | Headless tokens and cost | Pass Claude `result` usage / cost and Codex `token_count` through `headless_agents.rs`; show in the summary strip; unknown stays unknown |
| F7 | Open terminal in a ticket's worktree | "Open terminal here" in the Request Run Bar: plain shell split in the worktree if one exists, else the workspace folder; pane title carries the ticket id |
| F8 | Peek: step through siblings, compare with HEAD | Rust lists sibling media (bounded); ← / → step; "Compare with last commit" swipe slider using `git show HEAD:path` into a temp file allowed through the asset scope |
| F9 | Peek buttons on Windows/Linux | `xdg-open` / `explorer` branches, Quick Look hidden off macOS |
| F10 | h j k l and Enter on the Requests board | Roving focus only while the board has focus |
| F11 | Quick capture templates | Bug / Feature / Spike prefill the context, last one remembered |
| F12 | Session changed files filter + "new since capture" dot | Filter box; dot for files whose diff differs from the last capture |
| F13 | History shows what a conversation changed | Commits in the conversation's time window and folder (read-only `git log`), chip on each conversation |
| F14 | Mark settings changed from default | Dot on changed rows, "Show changed only" toggle |
| F15 | Todoist handoff when an agent session ends | Draft offered when an agent pane exits and Todoist is on; never sent without a click |
| F16 | Memory per pane | `scripts/measure-rss.sh` gains a pane-count loop and a CSV; numbers are a hands-on step |

## Release

Versions to 0.2.7 in `package.json`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json`; `docs/releases/v0.2.7.md`; What's new entry;
`HANDS-ON-0.2.7.md`. Tag `v0.2.7` on the public repository builds the
installers in GitHub Actions; the same commits and assets are mirrored to the
private repository; both READMEs updated.
