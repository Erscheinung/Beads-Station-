# Hands-on checklist, 0.2.7

Packaged-app checks for **v0.2.7**. The automated tests ran in Chromium with mock IPC. They do not prove WKWebView, real PTYs, the opener plugin or macOS helpers.

## 1. Cat nudges

- [ ] Two terminal tabs. In tab 2 run `sleep 40; printf '\a'`, switch to tab 1. When the bell rings, the cat leaps onto tab 2's tab and paws at it. Switch to tab 2: within about a second it purrs and hops down.
- [ ] Split a pane, run a Claude Code turn in the right pane, focus the left. When Claude finishes, the cat sits on the top edge of the right pane.
- [ ] Click the nudging cat: the pane comes forward. Double-click: the waiting-panes panel opens. Right-click: the menu shows four items, and Nap for an hour hides it.
- [ ] A second workspace: a finished pane there sends the cat to that workspace's tab.

## 2. Failed commands

- [ ] zsh: `false` makes the cat droop its ears. Run `false` three times within two minutes: it comes over to sit with you.
- [ ] Ctrl+C on `sleep 10` does not count.
- [ ] `sleep 31` in a pane you are not looking at raises a notification "Command finished after 31s".
- [ ] bash and fish: paste the snippet from Settings → Charm, start a new shell and repeat the `false` check.

## 3. Needs you

- [ ] A waiting pane and a pending human gate show a count in the top bar. The popover lists both, and choosing each jumps to the right place.
- [ ] Cmd+K shows "Needs you" first.

## 4. Headless tokens

- [ ] `claude -p "say hi" --output-format stream-json --verbose` in a pane: the run summary shows tokens and cost.
- [ ] `codex exec "say hi"`: tokens show, and no cost appears.

## 5. Designer

- [ ] On a ticket with a worktree, Open terminal here opens a tab in the worktree and the pane shows the ticket id. On one without a worktree, the tab opens in the workspace folder.
- [ ] Requests board: click once, then `h` `j` `k` `l` move the focus and Enter opens a card. Typing in the search field is not captured.
- [ ] New request: the templates prefill, and the last one used comes back next time.
- [ ] Session: the filter and "New since capture" work after a capture.
- [ ] History: a conversation in a git repo lists the commits made during it, and a diff opens.

## 6. Peek

- [ ] In a folder of images, the arrow keys step through them.
- [ ] Edit a committed PNG and Compare with last commit: the swipe shows both versions.
- [ ] Windows or Linux build: Open and Reveal work; Quick Look is not shown.

## 7. Settings, links and Todoist

- [ ] Search "cat", click another section: the search stays. Change a setting: "Changed only" shows it.
- [ ] Click a link in About or Settings: it opens in the default browser. Cmd+click a URL in the terminal: same.
- [ ] With Todoist on, quit Claude Code in a pane (`/exit`): the toast offers a handoff, the draft opens and nothing is sent until you confirm.

## 8. Measurements

- [ ] `scripts/measure-panes.sh`, then paste `~/Desktop/beads-station-memory.csv` into the Todoist task "Measure memory per pane".
- [ ] `python3 scripts/measure-resume-cost.py claude <throwaway-id>` and the same for `codex`. Paste both results into the task "resume token cost".
