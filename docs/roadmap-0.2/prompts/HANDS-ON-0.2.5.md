# Hands-on checklist, 0.2.5

Packaged-app checks for **v0.2.5**. The automated tests ran in Chromium with mock IPC. They do not prove real PTYs, process trees, WKWebView, the Keychain, or the Todoist API.

## 1. Headless agents

- [ ] Inside a Claude, Codex or `agy` pane, start a headless run (`codex exec ...`, `claude -p --output-format stream-json ...`, `agy -p ...`). Within a few seconds the view shows steps, a "now:" line and tool pills. It should not sit at "Waiting for the agent to write its first event".
- [ ] For `agy -p`, note whether text appears live or only at the end. If no log appears, the view should say so after about 10 s and show process activity.
- [ ] When the run ends, its pill flips to done and disappears about 8 s later. With Settings → Sessions → "Keep finished headless agents in the dock" on, it stays.
- [ ] Press and drag a pill sideways and let go. It slides away. A short drag snaps back, and a plain click still opens it.
- [ ] Start three or more runs. They fold into one "N agents" stack in the status row, and nothing covers the terminal's last rows.

## 2. Usage limits

- [ ] After a Claude turn, the status bar shows 5h and wk percentages. Wait more than 2 minutes without a turn: they dim and show "as of HH:MM". Hover for the explanation.
- [ ] Compare with Claude's own usage panel right after a turn. The numbers should match within a point or two.

## 3. Themes

- [ ] On a fresh profile, Terminal is Fahrenheit and Designer is One Light. On your existing profile, your earlier choice is kept.
- [ ] Settings → Theme shows swatch cards. **Browse all themes…** opens the large catalogue: search, preview, then Use. The choice survives a restart.
- [ ] Right-click a shell pane → pick a theme. Only that split changes. Changing the app theme leaves it alone, and it survives a restart.
- [ ] In Neovim with the mouse on, right-click goes to Neovim. Option+right-click opens the theme menu.

## 4. History chat

- [ ] Designer → History: prompts are right-aligned bubbles, there are no literal `**` or backticks, and tool calls are one-line pills. A continued session starts with a folded "Continued from an earlier conversation" card.
- [ ] Scroll a long session: smooth, with "Show N earlier turns" at the top. Cmd+F still finds and highlights matches.
- [ ] Paper look toggle: ruled paper, note-style bubbles.

## 5. Todoist (optional)

- [ ] Settings → Todoist is off by default. Turn it on: the status shows the omarchy token file if present, otherwise paste a token (macOS may ask once for Keychain access).
- [ ] Pick a project and section. Open a ticket → **Add to Todoist** → the draft is editable → Send → a link to the new task appears. Check it in Todoist.
- [ ] Remove token clears only the app's own token.

## 6. Charm

- [ ] Within a few minutes the cat walks along the bottom. Click it (hearts) and drag it. When an agent needs you, it walks over.
- [ ] The status-bar face changes: working (animated), waiting (?), done, rate-limited (asleep).
- [ ] Leave the app idle for 10 minutes with no agent working: an ASCII scene appears. Type a letter: the scene vanishes and the letter reaches the terminal.
- [ ] Settings → Charm toggles turn each one off. With macOS "Reduce motion" on, nothing animates.

## 7. Speed and memory

- [ ] Cold start feels at least as fast as 0.2.4. Flipping Terminal ↔ Designer with several panes open has no visible hitch.
- [ ] Activity Monitor: note the memory of Beads Station, its Web Content process and the pty host with 1, 5 and 10 panes, and compare with 0.2.4.
