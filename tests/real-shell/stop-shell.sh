#!/usr/bin/env bash
# usage: stop-shell.sh <variant>
# Stops the processes that start-shell.sh started for one variant (private bus, Shell, gvfs, the apps the scenario opened).
# They are found by their private XDG_RUNTIME_DIR; nothing else on the machine is touched.
WORK=${REAL_SHELL_WORK:-${TMPDIR:-/tmp}/dock-real-shell}
RUN="$WORK/run-$1"
exec 2>/dev/null
me=$$
for p in /proc/[0-9]*; do
  pid=${p#/proc/}
  [ "$pid" = "$me" ] && continue
  if tr '\0' '\n' < "$p/environ" 2>/dev/null | grep -qx "XDG_RUNTIME_DIR=$RUN"; then
    echo "stopping $pid: $(tr '\0' ' ' < "$p/cmdline" | cut -c1-80)"
    kill "$pid" 2>/dev/null
  fi
done
exit 0
