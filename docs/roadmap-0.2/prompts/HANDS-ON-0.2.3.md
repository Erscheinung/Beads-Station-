# Hands-on checklist, 0.2.3

Packaged-app checks. Mock and browser tests do not prove any of these.

## Usage in the status bar (Code-d2o.1)

- [ ] In three splits, start `ccd` (Claude), `gpt` (Codex) and `google` (Antigravity) from the top bar launchers. Click each split: the bottom-right bar switches to that split's `<Provider> ctx N% · 5h N% · wk N% · resets HH:MM`.
- [ ] Compare each reading with the CLI itself after a reply: Claude `/usage` and `/context`, Codex `/status`, Antigravity `/status` (or its own status line). Context % and both limits match within a point.
- [ ] Type `ccd` by hand in a plain shell pane (not started from the launcher). After about 20 seconds without limits the bar offers "Claude limits need the Beads status line · Install". Nothing is installed until you click it. Clicking adds the status line to `~/.claude/settings.json` (a backup sits beside it); your own status line keeps showing. Settings → Notifications removes it.
- [ ] Same for typed `agy`: "Gemini limits need the Beads status line · Install" adds one `statusLine` with `stack_with_default` to `~/.gemini/antigravity-cli/settings.json`; Antigravity's own line stays. Settings → Notifications → "Usage from Antigravity" removes it and the file is as before.
- [ ] A Claude pane without the status line still shows context or tokens from its session file, never a blank bar.
- [ ] Open `agy` from the Gemini launcher: the typed line is `<your gemini command> --settings <app settings file>` only when that command is `agy` or an alias for it.

## Gemini launcher (Code-d2o.1)

- [ ] With no `gemini` on the PATH and the default command, clicking Gemini shows "gemini ... which your shell does not know" with `agy` and your alias (for example `google`) listed, and types nothing.
- [ ] "Use this" saves the choice in Settings → Sessions and starts it. "Set command…" opens Settings.
- [ ] The first click takes a moment (the login shell is asked once); later clicks are instant.
- [ ] Resuming an Antigravity conversation from History or "Bring in a terminal" types `agy … --conversation <id>`.

## False "Finished working" (Code-d2o.2)

- [ ] Turn on Settings → Notifications → quiet notification. In a plain shell pane in a background tab run `sleep 8; echo done` after typing something: no ring appears from output you did not cause (no typing, no ring).
- [ ] In a Claude pane started from the launcher (hooks installed), run a long tool call with no output for 10+ seconds in a background tab: no "Finished working" ring before Claude's own "waiting" signal.
- [ ] Resize or split a pane while a TUI redraws: no "Finished working" ring from the redraw.
- [ ] After one ring, switch away and back without typing: no second ring.

## Split reflow (Code-d2o.2)

- [ ] Split vertically while Claude streams; drag the divider fast back and forth, then let go. After a second, no word is wrapped at the wrong column (shifted), and `tput cols` in a shell pane equals the visible width.
- [ ] Hide a pane (switch tab), resize the window, come back: the text wraps at the visible width.

## Drop a folder on a split (Code-d2o.2)

- [ ] Drag the folder icon from Terminal.app / iTerm2 / Ghostty's title bar over a Beads Station pane: the pane shows two zones, "Paste path" (left) and "Open terminal here" (right), the one under the pointer highlighted, plus the line about dragging the folder icon.
- [ ] Drop on the right half: a new split opens beside THAT pane (not the active one) in that folder. If Claude/Codex runs there outside, the adopt confirm appears first.
- [ ] Drop on the left half: the quoted path is typed into that pane, nothing runs.
- [ ] Drag a plain file over a pane: only the dashed outline, drop pastes the path.
- [ ] Hold Option while dropping a folder on the left half: still opens a terminal.
- [ ] The palette's "Bring in a terminal..." list ends with the drag-the-folder-icon hint.

## Native browser view (Code-d2o.3)

- [ ] Browser pane (Cmd+Shift+B), open `github.com`, `google.com` and a running `localhost:<port>` dev server: each page shows inside the pane, not blank, with no "refuses to be shown" message.
- [ ] Sign in to a site, quit and reopen the app: still signed in.
- [ ] The page lines up with the pane exactly; drag a split divider, resize the window, toggle zoom: the page follows with no gap or overlap.
- [ ] Open Cmd+K, Settings and a confirm dialog over the pane: the page hides and comes back when they close.
- [ ] Switch tab, workspace and to the Designer: the page is not drawn over them. Switch back: same page, scroll position kept.
- [ ] Follow a link inside the page: the address bar updates. Back/Forward work.
- [ ] Close the pane: the page goes away (no ghost view left in the window).
- [ ] The main window still resizes its own content normally (the app itself, not the browser view) after a browser pane was opened.
- [ ] Settings → Sessions → "Browser panes show pages in: Frame" brings back the old iframe.

## Agent configuration, top bar, window zoom (Code-d2o.4)

- [ ] Right-click Claude, Codex and Gemini in the top bar: a menu offers start, configuration and change command. Escape or a click elsewhere closes it.
- [ ] Claude configuration lists your `~/.claude` settings, CLAUDE.md, agents, skills and commands, plus this workspace's CLAUDE.md, `.claude/` and `.mcp.json`. `~/.claude.json` is not listed.
- [ ] Codex shows `~/.codex/config.toml`, AGENTS.md and your `agents/*.toml`; `auth.json` is never listed.
- [ ] Gemini shows `~/.gemini/antigravity-cli/settings.json` and `~/.gemini/config/mcp_config.json`; no oauth file is listed.
- [ ] A file with an API key or token shows `••••` in its place and "N secret values hidden". "Open in editor" opens the real file in nvim.
- [ ] The top bar reads as three groups (views, launchers, icons) and nothing wraps at your usual width; launcher names show only on a wide window.
- [ ] Command+Shift+= and Command+Shift+- scale the whole window (top bar, Designer, panes); Command+Shift+0 resets. Terminal text keeps its own Command+= size. Neither reaches nvim.

## Copy, Pinned, Space g, ticket links (Code-d2o.5)

- [ ] With "Copy on select" on, select text in History, the transcript beside a pane and Pinned: it is on the clipboard (paste elsewhere). Selecting inside a text field does not copy.
- [ ] Select text in a terminal, Cmd+K → "Pin selected text": a toast says it was pinned; Pinned shows it with source Terminal. The same works for text selected in History.
- [ ] Pinned: drag ⋮⋮ to reorder; quit and reopen the app (and after an update): pins and their order are still there.
- [ ] "Type into agent" on one pin types it into the running session and does not press Enter.
- [ ] Space g h opens History, Space g t returns to the Terminal with the cursor in the shell; which-key shows the "go to" table after Space g. Escape cancels. Inside nvim, Cmd+P g h works and plain g still reaches nvim.
- [ ] Open a ticket in a live session, start Claude, send a message: the ticket page lists that session as "linked" even if you edit the prompt so it no longer names the ticket.
- [ ] History → "Link to ticket" → `Code-…`: that ticket's page lists the conversation.

## Search all sessions, worktree per ticket (Code-d2o.6)

- [ ] Cmd+Shift+Y (from the Terminal and from the Designer) and History → "Search all" open the search. Type two words from an old Claude conversation in another folder: it is listed with its folder and a highlighted snippet within a few seconds. Note how long a search over your whole history takes.
- [ ] Choosing a hit opens that folder as a workspace and shows the conversation in History; nothing starts.
- [ ] Codex sessions are found too (up to the 150 newest rollouts).
- [ ] A ticket → "New worktree" → "Create worktree": `git worktree list` shows `bead/<id>` in `<repo>-worktrees/<id>`, and the app opens it as a workspace. The same ticket then offers "Open worktree".

## Designer (Code-d2o.7)

- [ ] History reads like a conversation: your prompts are cards, answers are roomy prose, tools fold to one muted line; a 1000-turn session still scrolls smoothly.
- [ ] Settings → Appearance → Designer look → Paper: the Designer turns to paper with graphite ink; terminals keep their colours; text is easy to read in daylight.
- [ ] The left column shows an orange dot on a workspace whose pane is waiting, a Usage card with Claude/Codex/Gemini limits once they report, and "In session" with the ticket after "Open in a live session".
- [ ] The › button folds the right column into a rail; it stays folded after a restart; the rail button brings it back.
- [ ] At 95 % of the 5-hour window, the handoff toast offers "Remind me at reset". At reset the pane rings and "Type continue" types the word without pressing Enter.

## Per-prompt snapshots (Code-d2o.8)

- [ ] Designer → Session, start Claude, send two prompts that edit files: "Prompts" lists both, newest first, each with the files it changed.
- [ ] Erase on the first prompt asks first (always, even with confirmations turned off), then the files are as they were before it; your `git status` and `git stash list` are unchanged by the snapshots themselves.
- [ ] The erase shows up as a hidden safety snapshot; erasing back to it brings the work back.
- [ ] "Fold earlier" hides earlier prompts behind "N earlier prompts folded".
- [ ] A very large folder (over 50 000 files) silently takes no snapshots.
