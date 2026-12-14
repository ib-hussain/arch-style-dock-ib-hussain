#!/usr/bin/env bash
# usage: start-shell.sh <variant> <extension directory or ""> <scenario.mjs>
# Starts a private D-Bus session and a headless GNOME Shell that runs the scenario (and the dock, if a directory is given).
# Settings for the dock and the scenario come from the environment: AUTOHIDE (default false), RESERVE (false), BLUR (true),
# ANIM=1 (switch the Shell's animations on), SEED, CYCLES, DURATION.
set -u
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=${REAL_SHELL_WORK:-${TMPDIR:-/tmp}/dock-real-shell}
V=$1; EXT=$2; SCENARIO=$(realpath "$3")
export HOME=$WORK/home-$V
export XDG_RUNTIME_DIR=$WORK/run-$V
export XDG_DATA_HOME=$HOME/.local/share
export XDG_CONFIG_HOME=$HOME/.config
export XDG_CACHE_HOME=$HOME/.cache
OUT=$WORK/out-$V
# the Shell's Wayland socket lives in the runtime directory, and a socket path may not be longer than 107 characters
if [ $(( ${#XDG_RUNTIME_DIR} + 13 )) -gt 107 ]; then
  echo "start-shell.sh: $XDG_RUNTIME_DIR is too long for the Wayland socket; use a shorter REAL_SHELL_WORK or variant name" >&2
  exit 1
fi
"$HERE/stop-shell.sh" "$V" > /dev/null 2>&1
sleep 1
rm -rf "$HOME" "$XDG_RUNTIME_DIR" "$OUT"
mkdir -p "$HOME" "$XDG_RUNTIME_DIR" "$OUT" "$XDG_DATA_HOME/gnome-shell/extensions" "$XDG_CONFIG_HOME/glib-2.0/settings"
chmod 700 "$XDG_RUNTIME_DIR"
cp -r "$HERE/harness@test" "$XDG_DATA_HOME/gnome-shell/extensions/"
# no extension manager app means no background update check (the sandbox may not reach extensions.gnome.org)
mkdir -p "$XDG_DATA_HOME/applications"
printf "[Desktop Entry]\nType=Application\nName=hidden\nHidden=true\n" > "$XDG_DATA_HOME/applications/org.gnome.Extensions.desktop"
ENABLED="'harness@test'"
if [ -n "$EXT" ]; then
  cp -r "$EXT" "$XDG_DATA_HOME/gnome-shell/extensions/arch-style-dock@ib-hussain"
  glib-compile-schemas "$XDG_DATA_HOME/gnome-shell/extensions/arch-style-dock@ib-hussain/schemas"
  ENABLED="'arch-style-dock@ib-hussain', 'harness@test'"
fi
cat > "$XDG_CONFIG_HOME/glib-2.0/settings/keyfile" <<KEYS
[org/gnome/shell]
enabled-extensions=[$ENABLED]
disable-user-extensions=false
favorite-apps=['org.gnome.TextEditor.desktop', 'org.gnome.Calculator.desktop']
welcome-dialog-last-shown-version='99'
[org/gnome/shell/extensions/arch-style-dock]
auto-hide=${AUTOHIDE:-false}
reserve-space=${RESERVE:-false}
blur=${BLUR:-true}
[org/gnome/desktop/interface]
enable-animations=true
KEYS
export GSETTINGS_BACKEND=keyfile
export LIBGL_ALWAYS_SOFTWARE=1
export GSK_RENDERER=cairo
export GDK_BACKEND=wayland
export HARNESS_SCRIPT=$SCENARIO
export HARNESS_OUT=$OUT
export NO_AT_BRIDGE=1
eval "$(dbus-launch --sh-syntax)"
export DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"
echo "$DBUS_SESSION_BUS_ADDRESS" > "$OUT/bus"
echo "$DBUS_SESSION_BUS_PID" > "$OUT/bus.pid"
# no proxy for the Shell or the apps: they only talk to each other (a proxy would turn the calculator's currency update into traffic)
setsid nohup env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy -u NO_PROXY -u no_proxy gnome-shell --wayland --headless --no-x11 --wayland-display=wayland-test --virtual-monitor 1920x1080 > "$OUT/shell.log" 2>&1 &
echo $! > "$OUT/shell.pid"
echo "started shell pid $(cat $OUT/shell.pid), bus pid $DBUS_SESSION_BUS_PID"
