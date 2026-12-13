#!/bin/sh
# Sample the resident memory of a running Beads Station: the main process, its
# pty host and the WebKit WebContent process that renders it. Read-only: it
# never launches, quits or signals anything. Open and close panes by hand
# between samples and label each one.
#
#   scripts/measure-rss.sh "5 panes, scrollback 3000"
#
# WebContent runs as an XPC service (its parent is launchd), so it is matched
# by start time: the first WebContent started within 20 s of the app.
label=${1:-sample}
app=$(pgrep -x "beads-station" || pgrep -f "Beads Station.app/Contents/MacOS/" | head -n 1)
[ -z "$app" ] && { echo "Beads Station is not running." >&2; exit 1; }
epoch() { date -j -f "%a %b %d %T %Y" "$(ps -o lstart= -p "$1" | sed 's/  */ /g')" +%s 2>/dev/null; }
app_start=$(epoch "$app")
web=""
for pid in $(pgrep -f "com.apple.WebKit.WebContent"); do
  start=$(epoch "$pid")
  [ -n "$start" ] && [ "$start" -ge "$app_start" ] && [ $((start - app_start)) -le 20 ] && { web=$pid; break; }
done
hosts=$(pgrep -f -- "--pty-host" | tr '\n' ' ')
rss() { [ -n "$1" ] && ps -o rss= -p "$1" 2>/dev/null | awk '{printf "%.1f", $1/1024}' || printf "n/a"; }
host_total=0
for pid in $hosts; do host_total=$((host_total + $(ps -o rss= -p "$pid" | tr -d ' '))); done
shells=$(pgrep -P "$app" | wc -l | tr -d ' ')
printf '%s\t%s\tmain %s MB\twebcontent %s MB\tpty-host %.1f MB\tdirect children %s\n' \
  "$(date +%H:%M:%S)" "$label" "$(rss "$app")" "$(rss "$web")" "$(echo "$host_total" | awk '{print $1/1024}')" "$shells"
