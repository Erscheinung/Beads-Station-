# Product Critique and Ranked Ideas — Beads Station 0.2.6

## Why a Terminal-First Owner Does Not Open the Designer

When you live in the terminal (Claude Code, Codex, Antigravity, Neovim), switching views has to pay rent within two seconds. Today, clicking **Designer** fails that test for five concrete reasons:

1. **No single answer to "what needs me right now?"** Seven Designer views (`Requests`, `Session`, `History`, `Pinned`, `Agents`, `Bead map`, `Timeline`) sit at equal weight in a flat horizontal strip. Actionable items are split across four places: waiting terminal panes (Terminal top bar), pending human gates (right rail), unapproved artifacts (inside an individual ticket), and finished headless child runs (dock only mounted in Terminal). A developer glancing between prompts has to hunt across views instead of seeing one calm inbox.
2. **The right rail steals space on the exact views that need width.** `Session`, `History`, and `Bead map` are wide analytical surfaces (terminal + diff, conversation prose, dependency graph), yet the 280px right rail stays open by default unless manually folded globally. Folding it hides pending gates and running agent counts completely.
3. **Starting work has two competing paths and leaves out Gemini.** On a Request detail page, you have a "Run with" dropdown + "Start work" for headless runs, a separate "Open in a live session" button, and a separate "New worktree" widget below. Meanwhile, `SessionView` only offers Claude, Codex, and Shell — even though Antigravity (`agy`) / Gemini is a first-class top-bar launcher with live usage and restore support.
4. **Reviewing changes feels cramped and text-only.** Changed files in `SessionView` and `ArtifactReview` render in a narrow raw `<pre>` block with no line numbers, no unified/split toggle, no syntax-tinted additions/deletions, and no preview for changed screenshots or UI assets. A developer who already has `git diff` in a terminal has no reason to review diffs here.
5. **Creating a ticket breaks flow.** Capturing an idea mid-terminal session requires switching to Designer → Requests → clicking "New request" → filling an inline form, or using a bare title-only palette prompt. There is no fast `Cmd+Shift+N` sheet that lets you capture title, context, priority, and optionally jump straight into a Session.

### Terminal View Critique

- The Terminal view is strong as a daily driver: splits, zoom, waiting-pane notifications, headless watcher pills, and live usage chips are genuinely useful.
- Its main friction points are **cross-view continuity** (jumping to Designer loses floating headless agent pills; there is no quick way to file a bead with priority/context without leaving the terminal) and **discoverability of what happened while you were away** (waiting panes are listed, but recent finished runs and unapproved artifacts live only in Designer).

### Settings Menu Critique

- Settings has grown to 10 sections and over 40 controls, but the search box (`Find settings…`) only filters **section names and a static keyword map** — it does not filter individual settings inside a section or jump straight to matching rows across sections. Searching for `scrollback` or `handoff` leaves you staring at a 20-row `Sessions` or `Terminal` page hunting for the row.
- The left nav is a flat 10-item list with no visual grouping (Workspace vs. Look & Feel vs. Agents & Integrations vs. System).
- Reset actions are inconsistent: `Terminal`, `Keyboard shortcuts`, and `Appearance` (partial) have reset buttons, while `General`, `Notifications`, `Charm`, and `Sessions` have no way to reset that section to defaults.

---

## Ranked Ideas (0.2.6 Implementation + 0.2.7 Backlog)

Status key: **[Implementing in 0.2.6]** = built on this branch; **[0.2.7 Backlog]** = scoped for next release.

| Rank | Idea | Rationale | Size | Status |
| --- | --- | --- | --- | --- |
| 1 | **Unified "Needs Your Eye" inbox + grouped Designer nav** | Gives a terminal user one glanceable inbox (pending gates, unapproved runs, waiting panes) and clusters the 7 views into `Work`, `Memory`, `Monitor` with hairline dividers. | M | **[Implementing in 0.2.6]** |
| 2 | **Smart auto-collapsing right rail + live badge + HeadlessWatcherDock in Designer** | Automatically folds the right rail on wide views (`Session`, `History`, `Bead map`) while showing a live gate/agent badge on the rail handle, and keeps floating headless agent pills visible across skins. | M | **[Implementing in 0.2.6]** |
| 3 | **First-class Gemini/Antigravity in Session + unified Request Run Bar** | Adds Gemini with `ProviderMark` icons to `SessionView` and unifies Request starting into one crisp Run Bar (provider/backend + live session + optional worktree toggle + explicit Start). | M | **[Implementing in 0.2.6]** |
| 4 | **Visual Diff & Safe Image Review in Session and Artifacts** | Adds unified/split diff toggle, line numbers, green/red hunk tinting, jump-to-editor, and safe bounded raster image previews (`png/jpg/webp`, never `svg/html`) so reviewing changes beats raw `git diff`. | L | **[Implementing in 0.2.6]** |
| 5 | **Quick-Capture Request Modal (`Cmd+Shift+N`) + Paper/Dark craft polish** | Global rebindable modal to capture title, context, priority (`P1`–`P4`), and optional parent epic from either Terminal or Designer, with "Save" or "Save & open in Session", plus `68ch` prose measure and tabular numerals. | M | **[Implementing in 0.2.6]** |
| 6 | **Settings live row search, grouped left nav, and per-section Reset** | Replaces keyword-only section filtering with live cross-section setting search that highlights/filters matching rows, groups the 10 sections cleanly in the sidebar, and adds "Reset this section" everywhere. | M | **[Implementing in 0.2.6]** |
| 7 | **Between-Prompts Glance Strip in Designer left column** | A compact status summary showing active workspace diff count (`+N -M`), ready ticket count, and 1-click "Back to Terminal" / "Review changes" jumps so checking Designer between prompts takes 2 seconds. | S | **[Implementing in 0.2.6]** |
| 8 | **One-click "Pin diff" and "Copy diff" on changed files in Session** | Lets a developer reviewing a Session diff copy a clean hunk or pin a file path straight to Pinned context without selecting text in a `<pre>` block. | S | **[Implementing in 0.2.6]** |
| 9 | **Command-palette jump to any waiting pane or pending gate** | Surfaces waiting panes and open human gates directly at the top of `Cmd+K` so keyboard-first users never reach for the mouse. | S | **[0.2.7 Backlog]** |
| 10 | **Session diff file filter & "Changed since last capture" marker** | When an agent touches 25 files, filtering by path or seeing which files changed since the last capture makes iterative review much faster. | S | **[0.2.7 Backlog]** |
| 11 | **Keyboard navigation across Request Board columns (`h/j/k/l` + `Enter`)** | Makes the Designer Request Board feel as fast as Neovim/LazyVim for terminal-first users who refuse to touch the trackpad. | M | **[0.2.7 Backlog]** |
| 12 | **Ticket-to-Terminal split jump** | From a Request detail card, open a Terminal split already in that ticket's worktree (or main folder) with the ticket ID shown in the pane header. | M | **[0.2.7 Backlog]** |
| 13 | **History conversation "Diff produced" summary chip** | Links each past conversation in `History` to the git commits or snapshot count made during its time window, turning History into a true work log. | M | **[0.2.7 Backlog]** |
| 14 | **Compact "Mini-Inbox" popover in Terminal top bar** | Shows the same "Needs Your Eye" count (gates + unapproved artifacts + waiting panes) in Terminal mode so you know *when* it is worth pressing `Cmd+Shift+D`. | S | **[0.2.7 Backlog]** |
| 15 | **Settings "Modified from default" filter & indicator dot** | Adds a small dot next to non-default settings and a "Show modified only" toggle so power users can audit their custom setup in seconds. | S | **[0.2.7 Backlog]** |
| 16 | **Side-by-side Image Swipe / Onion-Skin compare** | Extends safe raster image preview with a before/after slider against `HEAD` for UI and game-dev screenshot diffs. | M | **[0.2.7 Backlog]** |
| 17 | **Saved Request templates (Bug, Feature, Spike)** | Pre-fills acceptance criteria and context prompts in the `Cmd+Shift+N` modal so tickets give agents better structure with less typing. | S | **[0.2.7 Backlog]** |
| 18 | **Export Session Review bundle (Markdown + diff summary)** | Copies or saves a clean PR/handoff summary (ticket, revision hash, file list, validation evidence) with one click after approving a revision. | S | **[0.2.7 Backlog]** |

---

## Implemented in this branch

### What changed

1. **Needs Your Eye inbox & grouped Designer nav** (`src/components/designer/needsYourEye.ts`, `NeedsYourEyeCard.tsx`, `src/state/designerNav.ts`, `src/components/TopBar.tsx`, `CommandPalette.css`, `nativeRuns.ts`, `DesignerShell.tsx`):
   - Added a read-only "Needs Your Eye" card at the top of the Designer left sidebar aggregating open human gates, unapproved ticket runs (`needs_review`), and waiting terminal panes, with one-click jumps to each.
   - Grouped the 7 Designer views in `TopBar` into `Work` (`Requests · Session · Bead map`), `Review` (`Agents · Timeline`), and `Memory` (`History · Pinned`) with hairline dividers while keeping all existing accessible button names intact.
2. **Smart auto-collapsing right rail & HeadlessWatcherDock in Designer** (`src/components/designer/DesignerSideCards.tsx`, `DesignerShell.tsx`):
   - Stored per-view right-rail state with wide views (`Session`, `History`, `Bead map`) defaulting to collapsed and `Requests` / `Pinned` / `Agents` / `Timeline` defaulting to open.
   - Added a live badge on the collapsed rail handle showing pending gates + running runs.
   - Mounted `<HeadlessWatcherDock />` in `DesignerShell` so headless agent streams stay visible across skins.
3. **First-class Gemini in Session & unified Request Run Bar** (`src/components/designer/SessionView.tsx`, `DesignerShell.tsx`):
   - Extended `SessionKind` to include `'gemini'` (wired through `agentStartCommand('gemini', prompt)`) and added `ProviderMarkPath` icons for Claude, Codex, Gemini, and Shell.
   - Unified Request detail execution into one Run Bar (`data-testid="designer-run-bar"`) with provider selector, optional `"Run in git worktree"` toggle, explicit `"Start work"` button, `"Open in a live session"`, status/cancel controls, and integrated `TicketWorktree`.
4. **Visual Diff & Safe Raster Image Review + Copy/Pin actions** (`src/components/designer/diffModel.ts`, `DiffViewer.tsx`, `SessionView.tsx`, `DesignerShell.tsx`, `src/theme/designer-light.css`):
   - Added a Unified/Split diff toggle with tabular line numbers and theme-safe green/red hunk tinting in both `SessionView` and `ArtifactReview`.
   - Added one-click `Copy diff` and `Pin file` (to Pinned) alongside `Open in editor`.
   - Added bounded, workspace-relative raster image preview cards (`png/jpg/jpeg/webp` <= 4 MiB only; rejects `svg`, `html`, absolute paths, and `..` traversal) with graceful fallback when asset URLs are unavailable.
5. **Quick-Capture Request Modal (`Mod+Shift+N`) & Paper/Dark polish** (`src/components/designer/NewRequestModal.tsx`, `src/state/commands.ts`, `src/components/CommandPalette.tsx`, `CommandPalette.css`, `DesignerShell.tsx`, `designer-light.css`):
   - Added a rebindable `Mod+Shift+N` (`quickRequest`) modal accessible from both Terminal and Designer with title, context/acceptance criteria, priority (`P1`–`P4`), optional parent epic, `"Save"`, and `"Save & open in Session"` (launch-on-intent preserved).
   - Refined prose measure (`68ch` max-width on `.du-request-body` and `.du-prose`) and tabular numerals on counters/metrics.
6. **Settings live row search, grouped left nav, and per-section reset** (`src/components/settingsSearch.ts`, `SettingsPanel.tsx`, `SettingsPanel.css`, `uiPreferences.ts`, `notificationPreferences.ts`, `charmPreferences.ts`, `sessionPreferences.ts`):
   - Grouped the 10 settings sections in the left sidebar (`Workspace`, `Behavior`, `Agents & Tools`, `App`).
   - Added live setting-row filtering within sections plus a cross-section jump banner (`Open <Section>`) and clear button, preserving all existing labels and test IDs.
   - Added `"Reset this section"` in the header for every configurable section (`General`, `Appearance`, `Terminal`, `Notifications`, `Charm`, `Keyboard shortcuts`, `Sessions`).
7. **Between-Prompts Glance Strip** (`src/components/designer/DesignerSideCards.tsx`, `DesignerShell.tsx`):
   - Added an `"At a glance"` card in the Designer sidebar showing ready ticket count, workspace changed-file totals (`+N -M`), and quick `"Quick capture"` / `"Back to Terminal"` buttons.

### Tests run and results

- **Vitest** (`npx vitest run src/components/designer/needsYourEye.test.ts src/components/designer/diffModel.test.ts src/components/designer/newRequestModal.test.ts src/components/designer/sessionChanges.test.ts src/components/settingsSearch.test.ts`): **5 test files, 19/19 passed**.
- **Playwright (Chromium + mock IPC)** (`npx playwright test tests/live/neon-026-designer-settings.spec.ts tests/live/designer-session.spec.ts tests/live/designer-resize.spec.ts tests/live/gate-cockpit.spec.ts tests/live/designer-conductors.spec.ts tests/live/settings.spec.ts`): **25/25 passed**.
- **Build & hygiene** (`npm run build` + `git diff --check`): **0 emoji violations across 318 files, TypeScript & Vite production build succeeded, `git diff --check` clean**.

### Unfinished / Native follow-ups

- **Raster image preview in packaged WKWebView:** `DiffViewer` uses Tauri's `convertFileSrc` with strict frontend path/size/extension guards (`png/jpg/webp` <= 4 MiB) and falls back cleanly when unavailable. Because `tauri.conf.json` was untouched per the brief and `assetProtocol` is not enabled there, actual inline image rendering in the packaged app either requires enabling `assetProtocol` in `tauri.conf.json` or adding a bounded base64 `artifact_image_preview` Rust command in a follow-up PR.
- **Native packaged-app verification:** All tests above ran in Chromium with mock IPC; live PTYs, WKWebView rendering, real `bd create` / worktree creation, and dark/light visual inspection in the packaged app remain for hands-on testing.
- **0.2.7 Backlog:** Ideas #9 through #18 in the ranked table above are ready for the 0.2.7 cycle.

