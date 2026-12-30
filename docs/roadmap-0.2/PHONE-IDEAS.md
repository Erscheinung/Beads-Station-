# Phone ideas we did not build

0.2.9 ships two opt-in things: Claude's own Remote Control, and Apple Reminders
alerts ([`PLAN-0.2.9.md`](PLAN-0.2.9.md)). These are the other routes, why they
waited, and what would have to be true to pick one up.

The rule behind all of them: an alert is cheap, an approval is not. Anything
that can approve needs to know who tapped, which request it was for, and that
the request has not changed since.

| Idea | What it gives | Why not now | First step if we want it |
| --- | --- | --- | --- |
| Home Screen web page with web push | Real pushes on iPhone without the App Store | Alerts could go straight from the Mac to the push service, but the page must be hosted over HTTPS, and approving needs a relay between phone and Mac: a server to run, secure and pay for | A threat model for the relay (`Code-05b.4` already asks for one before any listener exists) |
| Same-network browser link | A page on the phone, served by the Mac, with nothing in between | Only works while the page is open, and only on the same network. No alert when the phone is locked, which is the main need. It also opens a port on the Mac | Decide whether Tailscale makes the reach good enough to be worth a listener |
| Our own approvals through Claude Code's `PermissionRequest` hook | The hook can return allow or deny, so Beads Station could answer for Claude from any surface | Remote Control already does this in the Claude app. Ours would need a way to reach the phone (either row above), a timeout, and a binding to one exact request | A desktop-only version first: answer from the waiting-panes panel, with no phone involved |
| ntfy or a similar push service | Pushes in minutes of work, on any phone, for every agent | A third party sees the request text, and anyone who learns the topic name can read it. Even a fixed text shows when and how often you work | Self-hosted only, with the same fixed vocabulary as the Reminders text |
| Codex from the phone | Follow and approve Codex like Claude | Per OpenAI's docs it is set up in the ChatGPT desktop app, not the CLI, so there is no flag we could add to a Codex pane | Watch the Codex CLI's release notes for a flag like `--remote-control` |

## Smaller follow-ups to 0.2.9

- Away detection on Windows (`GetLastInputInfo`) and Linux (logind `LockedHint`),
  so Claude's quiet mode works there too.
- EventKit instead of AppleScript, if Reminders.app opening in the background
  turns out to be annoying. It asks for full Reminders access.
- Complete open reminders while quitting, not at the next launch.
- Offer to reopen Claude panes that were already running when the switch went on.
