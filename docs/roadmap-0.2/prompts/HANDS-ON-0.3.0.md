# Hands-on checks for 0.3.0

Install the release over the old version, then go down the list. About 15 minutes. Tick only what you saw.

## First launch
- [ ] What's new appears once. Workspaces, tabs, theme and shortcuts from 0.2.9 are still there.
- [ ] The Claude, Codex and Gemini buttons show icons, not words (the second Mac showed words before).

## Terminal
- [ ] Right-click a pane running a shell: Copy last command output copies only that output.
- [ ] Right-click opens the menu inside Claude Code; inside nvim, Option+right-click does (nvim keeps its own right-click).
- [ ] `Cmd+P` then `f`: letters appear on the panes and typing one goes there. `Cmd+;` picks a path.
- [ ] Escape works in nvim right after clicking an agent icon, with the pointer still on it.
- [ ] Split right: text has a small margin, and nvim fills the pane without a cut-off row or column.
- [ ] Drag the split while Claude is streaming: no repeated text.
- [ ] Scroll up while an agent is streaming, then resize the window: the same lines stay in view.
- [ ] Flick the trackpad to scroll with momentum, up and back down: it is never pulled back, and at the bottom output is followed again.

## Usage and settings
- [ ] Hover an agent icon. The numbers match `/usage` in Claude and the status line in Codex. Gemini: Read now.
- [ ] Right-click Claude, Configuration, change Effort. `~/.claude/settings.json` has only that key changed.
- [ ] Open a settings file that holds a key or token: the value shows as dots.
- [ ] Edit an instruction file in place, save, and check it on disk.

## Headless
- [ ] Ask Claude to run `codex exec` on something small. Summary, Changes and Activity are readable, and the end state is right.

## Designer
- [ ] Desk shows the newest answer, today's sessions and what needs you, in a folder with and without tickets.
- [ ] Board in a git folder without tickets: it lists TODO notes from the code. Give one to Claude: it starts once, in a pane, on that note.
- [ ] While it works the Board says Working; when it asks something, Needs you; Go to pane goes there.
- [ ] Give a task to Gemini: it starts an interactive session with that task as the first message.
- [ ] Give a ticket to an agent, then quit and reopen the app: the card still leads to that pane, and nothing restarts by itself.
- [ ] Board: drag a card, group by epic, press `s` on a ready ticket.

## Look and play
- [ ] Try Bathyscope, Fired Clay and Seal Paper: every label is readable in Terminal, Designer and Settings.
- [ ] The cat does not sit on a button. Click it, play Cat Run: smooth, and Escape gives the keyboard back.
- [ ] `Cmd+P` `l` `s` shows an idle scene; a key dismisses it.

## Performance
- [ ] Leave the app idle for a minute in Activity Monitor: near 0% CPU with the cat off, low with it on.

## Windows and Linux, if you have one at hand
- [ ] It installs and opens a shell. Windows opens PowerShell.
