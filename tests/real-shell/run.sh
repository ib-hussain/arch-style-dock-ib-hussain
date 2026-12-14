#!/usr/bin/env bash
# usage: run.sh <variant> <extension directory or ""> <scenario file> [timeout in seconds]
# Starts the private Shell with the scenario, waits for it to finish, stops what it started and prints the scenario's lines.
# The pictures and the Shell's log are in $REAL_SHELL_WORK/out-<variant>/ (default /tmp/dock-real-shell/out-<variant>/).
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=${REAL_SHELL_WORK:-${TMPDIR:-/tmp}/dock-real-shell}
V=$1; EXT=$2; SC=$3; TMO=${4:-480}
case "$SC" in /*) ;; *) SC="$HERE/$SC" ;; esac
"$HERE/start-shell.sh" "$V" "$EXT" "$SC" > /dev/null
end=$((SECONDS+TMO))
while [ $SECONDS -lt $end ]; do
  sleep 3
  grep -q "scenario complete\|\[harness\] ERROR" "$WORK/out-$V/shell.log" 2>/dev/null && break
done
sleep 2
"$HERE/stop-shell.sh" "$V" > /dev/null 2>&1
grep "\[harness\]" "$WORK/out-$V/shell.log" | sed 's/^GNOME Shell-Message: [0-9:.]*: //' | grep -v "^\[harness\] window"
