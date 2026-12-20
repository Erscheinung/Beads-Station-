#!/bin/sh
# Memory per pane, measured in the installed app (Todoist "Measure memory per
# pane in the real app before changing renderer or font", 0.2.7).
#
# Read-only: it never launches, quits or signals the app. It asks you to set
# the pane count and scrollback by hand, then samples with measure-rss.sh and
# appends one CSV row per step to ~/Desktop/beads-station-memory.csv.
#
#   scripts/measure-panes.sh
#
# TODO(you): after a run, paste the CSV into docs/roadmap-0.2/MEMORY-0.2.5.md
# under "Native numbers" and decide on the WebGL renderer / subset font.
here=$(cd "$(dirname "$0")" && pwd)
out="$HOME/Desktop/beads-station-memory.csv"
[ -f "$out" ] || echo "time,label,main_mb,webcontent_mb,pty_host_mb" > "$out"
for scrollback in 1000 3000; do
  for panes in 1 5 10; do
    printf '\nSet Settings > Terminal > Scrollback lines to %s and have %s terminal pane(s) open,\neach with a screenful of output (for example: seq 1 %s). Press Enter to sample... ' "$scrollback" "$panes" "$scrollback"
    read -r _
    sleep 3
    line=$("$here/measure-rss.sh" "$panes panes, scrollback $scrollback") || exit 1
    echo "$line"
    echo "$line" | awk -F'\t' '{ gsub(/[^0-9.]/, "", $3); gsub(/[^0-9.]/, "", $4); gsub(/[^0-9.]/, "", $5); printf "%s,\"%s\",%s,%s,%s\n", $1, $2, $3, $4, $5 }' >> "$out"
  done
done
echo "Saved to ~/Desktop/beads-station-memory.csv"
