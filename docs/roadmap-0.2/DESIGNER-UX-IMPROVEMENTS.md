# Designer UX Improvements — Next-Run Blueprint (post-v0.2.4)

Grounded in the current Designer implementation (`src/components/designer/DesignerShell.tsx`, `SessionView.tsx`, `RequestBoard.tsx`, `HistoryView.tsx`, `ShelfView.tsx`, `BeadGraph.tsx`, `DesignerSideCards.tsx`). Each item below is scoped so a fresh session can implement it cleanly without violating Beads Station's core constraints (launch-on-intent, read-only session inspection, no home paths, focused tests).

---

## 1. Unified "Needs Your Eye" Inbox + Streamlined Navigation

**What hurts today:** Seven top-level Designer views (`Requests`, `Session`, `History`, `Pinned`, `Agents`, `Timeline`, `Map`, `Gates`) compete at equal weight in the top bar, and actionable items are scattered across waiting terminal panes, pending human gates, finished headless child runs, and unapproved artifacts.

**Improvement:**
- Add a calm **"Needs Your Eye"** counter pill at the top of the Designer left column unifying:
  1. Pending human review gates (`GateCockpit`)
  2. Artifacts waiting for approval (`needs_review`)
  3. Waiting / finished agent panes & headless runs
- Group the Designer views visually into three clear clusters in the top bar (`Work`: Requests · Session · Map | `Review`: Gates · Agents · Timeline | `Memory`: History · Pinned) with subtle hairline dividers.

**Next-run prompt:**
> Read `CLAUDE.md` and `docs/roadmap-0.2/DESIGNER-UX-IMPROVEMENTS.md` section 1. Add a "Needs Your Eye" inbox card in `DesignerShell.tsx` left column aggregating pending human gates, unapproved artifacts, and waiting panes (each clickable to jump directly to the item), and visually group the Designer nav items in `TopBar.tsx` without breaking existing accessible tab/button names. Add unit tests and a Playwright check. Never launch agents on mount.

---

## 2. First-Class Antigravity / Gemini in Designer Session + Unified Run Bar

**What hurts today:** `SessionView.tsx` only offers `claude | codex | shell` (`SessionKind`), even though Antigravity (`agy`) is a top-bar launcher with live usage and restore support. Starting work on a ticket also splits between "Run with conductor" on the Request card and "Open in a live session" (two separate mental models and two clicks).

**Improvement:**
- Add `gemini` (Antigravity `agy`) to `SessionView.tsx` with `ProviderMark` icons for Claude, Codex, Gemini, and Shell.
- Add a compact **Run Bar** on the selected Request detail: pick provider/backend (`Claude`, `Codex`, `Gemini`, `Codex orchestrator`, `Opus conductor`) + optional `"Run in git worktree"` toggle + single explicit `"Start"` button (launch-on-intent preserved!).

**Next-run prompt:**
> Read `CLAUDE.md` and `docs/roadmap-0.2/DESIGNER-UX-IMPROVEMENTS.md` section 2. Extend `SessionView.tsx` `SessionKind` to include `'gemini'` (using `geminiStartCommand` and `ProviderMark`), and unify ticket starting on Request detail in `DesignerShell.tsx` into one crisp Run Bar with provider selector, optional worktree checkbox, and explicit Start button. Add focused Vitest + Playwright tests.

---

## 3. Smart Auto-Collapsing Right Rail for Wide Views

**What hurts today:** The 3-column grid (`left | main | right`) keeps the right rail (`ActiveAgents` / `ConductorControl`) open on wide analytical surfaces (`BeadGraph`, `HistoryView`, `SessionView`), squeezing diffs, conversation prose, and the dependency graph.

**Improvement:**
- Remember per-view rail preference or auto-collapse the right rail to `RAIL_WIDTH` on `Session`, `History`, and `Map`, while showing a subtle live count badge (running agents + pending gates) on the rail toggle button so nothing urgent is missed.
- Mount `<HeadlessWatcherDock />` inside `DesignerShell` as well so floating headless Claude/Codex/Gemini live streams follow you smoothly between Terminal and Designer.

**Next-run prompt:**
> Read `CLAUDE.md` and `docs/roadmap-0.2/DESIGNER-UX-IMPROVEMENTS.md` section 3. Add per-view right-rail state (default collapsed on `session`, `history`, `map`) with a live running-agent/gate badge on the collapsed rail handle in `DesignerSideCards.tsx`, and mount `HeadlessWatcherDock` in `DesignerShell.tsx`. Verify with Vitest and `npm run build`.

---

## 4. Visual Diff & Image Review Upgrade in Session & Artifacts

**What hurts today:** Changed files in `SessionView.tsx` and artifact revisions render narrow inline diffs, and binary/image assets show only a placeholder label. For visual/UI/game work, designers need side-by-side diffs and safe bounded image previews.

**Improvement:**
- Add a clean unified/split diff toggle with line numbers, syntax-tinted hunks, and per-file `"Jump to file in editor"` (`openInEditor`) button.
- For bounded local image changes (`.png`, `.jpg`, `.webp` under 4 MiB, verified inside workspace root by Rust with no traversal), display a safe side-by-side or before/after preview card (`data:` URL or Tauri asset protocol, strictly inert `<img>`, never executing SVG/HTML).

**Next-run prompt:**
> Read `CLAUDE.md` and `docs/roadmap-0.2/DESIGNER-UX-IMPROVEMENTS.md` section 4. Upgrade `SessionView.tsx` and `artifacts.rs` to add a clean unified/split diff toggle with line numbers and safe bounded raster-image previews (`png/jpg/webp` only, never `svg`/`html`, <= 4 MiB, path-confined to workspace). Add Rust path-safety tests and Vitest rendering tests.

---

## 5. Quick-Capture Request Modal (`Cmd+Shift+N`) & Paper-Theme Craft

**What hurts today:** Creating a new request requires navigating to `Requests` and filling the inline form, and the Paper theme (`src/theme/designer-light.css`) still inherits some terminal-era dense borders and spacing.

**Improvement:**
- Add a global `Cmd+Shift+N` (rebindable via `commands.ts`) **New Request** sheet available from both Terminal and Designer: title, description, priority (`P1`–`P4`), optional parent epic, and instant `"Save"` or `"Save & open in Session"`.
- Refine Paper & Dark Designer typography: generous measure (`68ch` max-width on prose), tabular numerals for all usage/timers, softer 1px hairline elevation, and crisp `ProviderMark` chips across `Timeline`, `History`, `ActiveAgents`, and `Session`.

**Next-run prompt:**
> Read `CLAUDE.md` and `docs/roadmap-0.2/DESIGNER-UX-IMPROVEMENTS.md` section 5. Add a rebindable `Cmd+Shift+N` Quick Request modal (`NewRequestModal.tsx`, check `RETIRED_DEFAULTS` in `commands.ts`) that creates a bead via `bdCreate` from either skin, and refine `designer-light.css` spacing/typography. Add unit tests and a Playwright test.
