# Hands-on check for v0.3.2

In the packaged app, about ten minutes. Then do [`HANDS-ON-0.3.0.md`](HANDS-ON-0.3.0.md) if you have not yet.

- [ ] Settings → About says 0.3.2.
- [ ] Split right twice and start Claude in the narrow pane. Its welcome box fits the pane from the first moment.
- [ ] In a large window, click the Claude icon in the top bar: it opens beside your shell. Make the window small and do it again: it opens as a tab.
- [ ] With two panes, click between them. An outline shows which one is active.
- [ ] Make the window as small as it goes. Nothing in the top bar or the terminal toolbar is cut off, and every button still works.
- [ ] In a plain shell run `ls`, quit the app and open it again. The old screen is above the new prompt, under a dimmed line with the time.
- [ ] Settings → keep terminals running: on. Open two shells. In one run `stty raw; sleep 60` and paste a long text into it. The other one still answers at once.
- [ ] Still with kept terminals, run `yes | head -c 200000000` in one pane. The app stays usable and the memory use in Activity Monitor settles afterwards.
- [ ] Quit and open again: both kept shells are still there, with no "new shell below" line.
- [ ] Board: give a ticket to Claude and switch workspace at once. A message says it is ready in the workspace you left; go back and it starts there.
- [ ] Designer → Requests: focus a card, press Shift+L, then Shift+H. The ticket's status follows (`bd show <id>`). Shift+L on a card in progress asks before it closes the ticket.
