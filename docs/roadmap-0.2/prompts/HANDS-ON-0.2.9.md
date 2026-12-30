# Hands-on checklist, 0.2.9

Packaged-app checks for **v0.2.9**, with a Mac and an iPhone. The automated tests ran on Linux with a mock backend: they prove none of what is below. Allow about 40 minutes, 10 of them waiting.

The marker file used in part 2: `ls ~/Library/Application\ Support/ai.beads-station.desktop/at-this-computer`

## 0. Both switches off (do this first)

- [ ] Fresh launch, nothing changed: no permission prompt, no Away chip after locking and unlocking, and the marker file does not exist.
- [ ] Start Claude from the launcher: its command line has no `--remote-control` (`ps -Ao command | grep '[c]laude'`).

## 1. Claude on my iPhone

- [ ] iPhone: install the Claude app, sign in with the same account as Claude Code, and allow notifications.
- [ ] Mac: Settings → Notifications → Phone → turn on **Claude on my phone**. The line under it says Ready, with your Claude Code version.
- [ ] Start Claude from the launcher and accept its one-time Remote Control question. In Claude, `/config` → turn on **Push when actions required**. If it says no mobile is registered, open the Claude app on the phone and look again.
- [ ] The session shows up in the Claude app on the iPhone.
- [ ] Resume an older Claude conversation from History: it shows up on the phone too, and keeps its history.
- [ ] Type `claude` by hand in a new pane: it is not on the phone.
- [ ] Optional, older Claude Code (before 2.1.181): Settings says it is too old, and Claude still starts.

## 2. Quiet while you are here

Use a pane opened **after** you turned the switch on.

- [ ] While you use the Mac, the marker file exists. Have Claude ask for a permission: no push.
- [ ] Ask Claude to wait 60 seconds and then run a command that needs permission, and lock the Mac. The marker file is gone within about 5 seconds (check over SSH, or trust the push). The iPhone gets a push. Approve it there and unlock: Claude went on.
- [ ] Set **Count me as away after** to 1 minute, touch nothing for a minute: the Away chip shows. Move the mouse: it goes within about 5 seconds.
- [ ] Click the chip while it shows: Settings opens at Phone.
- [ ] Quit the app: the marker file is gone.
- [ ] Force Quit it while the switch is on: the file may stay behind. Open the app again, lock the Mac for 10 seconds and check over SSH, or turn the switch off: the file is gone.

## 3. Reminders alerts

- [ ] iPhone: Settings → your name → iCloud → Reminders is on, and notifications for Reminders are allowed.
- [ ] Turn on **Apple Reminders alerts**. macOS asks for permission. Choose **Don't Allow**: the switch stays off and a message says where to change it.
- [ ] Allow it in System Settings → Privacy & Security → Automation, and turn the switch on again.
- [ ] **Send a test alert**: a "Beads Station" list appears, and the iPhone alerts. Note how long it took: ______
- [ ] Have Codex wait for you, then lock the Mac. After about a minute and a half the iPhone shows "folder-name: Codex needs you", with no command in it.
- [ ] Complete that reminder on the iPhone: Codex is still waiting.
- [ ] Come back and click the pane: a reminder that is still open is completed.
- [ ] Two panes waiting at once give one reminder.
- [ ] `sleep 40` and lock: "a long command finished". With Claude on my phone on, Claude gives no reminder.
- [ ] A reminder you add to the list yourself is never touched.

## 4. Hidden for a long time (the riskiest part)

- [ ] With both switches on, start `sleep 660`, hide the app and lock the Mac for at least 12 minutes, without letting it sleep. The reminder arrives soon after the command ends. If it only arrives when you unlock, the keep-awake part of `presence.rs` does not work: note it.
- [ ] Activity Monitor → Energy: the app stays low with both switches on.

## 5. Off again

- [ ] Turn both off: the marker file goes, the chip stays away, and no new reminders come.
- [ ] **Reset this section** turns both off and puts back 5 minutes and 1 minute.
