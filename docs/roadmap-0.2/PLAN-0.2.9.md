# Beads Station 0.2.9 plan

Source: the user's 0.2.9 brief: "Let's do 1 and 2 configurable from settings
(opt-in and lightweight). And other ideas in docs for later." Each line names
where the work lives and how it is proven. Beads (`bd`) is not available in the
cloud checkout that built this release: create or reconcile the matching beads
on the Mac (epic suggestion: `Code-029`, one child per row below).

Rules for the whole release: both switches are off by default, and with both
off nothing new runs (no polling, timers, files or permission prompts). Beads
Station runs no server and approves nothing from the phone.

## Feature 1: Claude on my phone (Remote Control)

| # | Item | Plan | Proof |
| --- | --- | --- | --- |
| P1 | The switch | `phoneClaude` in `notificationPreferences.ts` (off). Settings → Notifications → Phone | Vitest, Playwright |
| P2 | `--remote-control` on Claude sessions the app starts, resumes or forks | `withRemoteControl` in `src/state/remoteControl.ts`, used by `claudeBase` in `agentHooks.ts`. The flag takes an optional name, so a prompt may never follow it directly (`--` goes between). A command, or the alias behind it, that already has `--remote-control` or `--rc` is left alone. `claude` typed by hand is untouched | Vitest on the command lines |
| P3 | Too old, or not available | `remote_control.rs` asks the user's shell for `claude --version`, `--help` and `auth status`, only when the switch is turned on, at launch while it is on, and on Check again. Minimum 2.1.181 (the presence file's version; the docs give no minimum for the flag). Anything but a clear yes means Claude starts normally and Settings says why. The account's email and the gateway URL are never passed to the page | Rust parser tests |
| P4 | Setup help | Three steps beside the switch: same account in the Claude app, accept Claude's one-time confirmation, then `/config` → Push when actions required. The user's Claude config is not changed | Playwright |
| P5 | Smart quiet (macOS) | `presence.rs`: one thread, one check every 5 s, only while a switch is on. Away means the screen is locked, another user is on screen, or no input for the idle time (default 5 minutes). The marker file exists only while at the Mac. It is removed on quit and at every launch. Panes get `CLAUDE_CLIENT_PRESENCE_FILE` only while the switch is on, so a pane opened before that needs reopening. If the user already set that variable, theirs is kept | Rust tests for the state and the file |

## Feature 2: Apple Reminders alerts (Experimental, macOS only)

| # | Item | Plan | Proof |
| --- | --- | --- | --- |
| R1 | The switch, delay and test button | `phoneReminders` (off), `phoneReminderDelaySeconds` (60). Hidden on Windows and Linux. macOS is asked for permission only when the switch is turned on | Playwright |
| R2 | What alerts | Panes in `paneNotifications.ts` running Codex or Gemini, and commands of 30 seconds or more. Claude only while Feature 1 is off | Vitest |
| R3 | When | Away, and the pane has waited past the delay. A pane that asked while it was on screen and got no key or click since also counts once away starts | Vitest |
| R4 | Text | Built from a fixed vocabulary in `src/lib/phoneReminderPlan.ts`: workspace name, agent name, needs you / finished / failed. The terminal's own message is never copied, because it can hold a command | Vitest |
| R5 | No spam | One open reminder per pane. Alerts are collected for 10 seconds and at least a minute apart, so a burst is one reminder | Vitest |
| R6 | Tidying up | Ids of our own reminders are kept; each is completed once its panes are attended or closed. Nothing else in Reminders is touched. A quit leaves the ids on disk and the next launch completes them | Vitest, Rust id validation |
| R7 | Alerts only | The app never reads a reminder back, so completing one cannot approve anything | By construction |

### Route: AppleScript, not EventKit

- `osascript` is already how `projects.rs` opens the folder picker. It adds no
  dependency and loads nothing until an alert is sent.
- It asks for one narrow permission (control Reminders), where EventKit asks for
  full access to every reminder the user has.
- EventKit would need new Objective-C bindings with callbacks that cannot be run
  in the cloud checkout.
- Costs: Reminders.app is opened in the background, and an ad-hoc signed update
  can make macOS ask again.
- Text is passed as arguments, never pasted into the script.
- `Info.plist` gains `NSAppleEventsUsageDescription`, plus the two Reminders
  strings in case a macOS version also checks Reminders access. Side effect: a
  program in a pane that controls another app can now get macOS's own prompt.
- The reminder is due 20 seconds ahead, not at the exact second, so iCloud has a
  chance to deliver it before its alarm time.

### Keeping the app awake enough

WebKit suspends a hidden page after a few minutes and App Nap slows a hidden
app, exactly when the user is away. While a switch is on the app opts out of App
Nap (the Mac may still sleep), and while Reminders alerts are on the page is
also kept running. Both are undone when the switches go off.

## UX

| # | Item | Plan |
| --- | --- | --- |
| U1 | Away chip | `AwayChip.tsx` in the top bar, only while a switch is on and the user is away; opens Settings at the Phone heading |
| U2 | Settings wiring | Search keywords, "changed from default" rows and section reset |

## For later

`docs/roadmap-0.2/PHONE-IDEAS.md`.

## Release

Versions to 0.2.9 in `package.json`, `src-tauri/Cargo.toml`, `Cargo.lock` and
`src-tauri/tauri.conf.json`; `docs/releases/v0.2.9.md`; What's new entry;
`prompts/HANDS-ON-0.2.9.md`. PR and merge on the public repository, then the
same change on the private one. The user starts the build: no tag and no
release from this session.
