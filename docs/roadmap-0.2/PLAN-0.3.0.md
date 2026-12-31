# Plan: Beads Station 0.3.0

Theme of the release: the app should be readable, quick by keyboard, and useful
in the Designer before a single ticket exists.

Sources: the open Todoist items, a design critique of the running app (Astra),
a code and ecosystem review (Neon), and the maintainer's own reading. Other
tools are cited for ideas only; no code was copied. cmux is GPL and this app is
MIT, so nothing from it may be pasted here.

## What changes

| # | Area | Outcome | Owner |
| --- | --- | --- | --- |
| 1 | Theme engine | Status, provider and text-on-fill tokens for every theme, checked by a test over all bundled themes. Text contrast setting in terminals. Eight themes of our own | lead |
| 2 | Launchers | Icons at every window width (names showed past 1500 px). Hover or focus opens a usage card: session and weekly limits left, reset times, running panes and headless runs, configuration | lead |
| 3 | Leader | One nested tree (panes, go to, agents, copy, work, look), bottom sheet after a short delay, Escape returns the cursor to the shell, resize mode, repeat last | lead |
| 4 | Keyboard in terminals | Pane hints (one letter jumps to a pane, capital swaps), quick select (copy or open paths, links and commits by letter), jump between prompts, copy the last command's output | lead |
| 5 | Right click on a pane | Copy, paste, find, split, zoom, move to tab, copy last output, clear, open folder, transcript, theme, close | lead |
| 6 | Headless runs | Outcome first: what it is doing, what changed with a diff, the latest reply in readable type, usage; tools fold away | Astra |
| 7 | Designer Desk | New default page, useful with no tickets: what needs you, pick up where you left off, what changed, prompts, notes | Astra |
| 8 | Cat | New 24x16 sprite with a real walk, sit, sleep, perch and worry | Astra |
| 9 | Idle scenes | New ASCII scenes at 6 to 12 frames a second, full opaque stage | Astra |
| 10 | Mini-games | Cat Run over the real panes on screen, and one more. Loaded only when opened, one canvas, paused when an agent needs you | Neon + lead |
| 11 | Board and explorer | Filters, inline priority and status, keyboard triage, epic progress, "unblocks N", flat explorer, a proper no-database state | Neon |
| 12 | Terminal-side history | Restored conversations and transcripts use the Designer's reading view | lead |
| 13 | Notifications | One count, grouped by workspace, last lines as preview, keyboard triage, snooze | lead |
| 14 | Agent configuration | Search, copy, open, and switches for the settings the app may safely write | lead |
| 15 | Speed | Slow commands off the main thread, no lock held during a process scan, one shared process scan, screens saved without re-rendering, palette idle while closed | Neon |
| 16 | Todoist bugs | Editors no longer ring "command finished"; exit 1 from grep, diff and test is not a failure; commits on other branches in History; PowerShell on Windows; resize key clash; cat off the buttons | lead |
| 17 | Release | Checks on every pull request; the release workflow publishes the written notes | lead |

## Rules that hold

- Agents start on a click or a key press, never on hover, mount or restore.
- A usage number is shown only when a CLI reported it. Hovering never makes a
  provider call: Gemini's limits are read with `agy usage` only when the user
  presses Refresh in the card.
- App keys never reach into an editor: the leader opens with Space outside a
  terminal and with Cmd+P anywhere; quick select and hints start from the leader.
- Games and scenes cost nothing while closed, and respect reduced motion.
- One notification store, one attention list. New surfaces read them.

## Not in this release

Session tree (`Code-05b.5`), Svelte, memory comparison with cmux, a phone view,
inline review comments on diffs, a Dolt server fast path.

## Checks

Unit tests with each piece; full gates once before the release. Native
behaviour goes to `HANDS-ON-0.3.0.md`: a browser harness cannot prove it.
