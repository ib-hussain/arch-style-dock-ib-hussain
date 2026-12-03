# Install and use Arch Style Dock (Ubuntu backend)

This branch is the Ubuntu Dock code with the Arch glass appearance. Its extension ID is **`arch-native-dock@ib-hussain`**. Ubuntu's system dock is **`ubuntu-dock@ubuntu.com`**. They are separate extensions: switching Git branches alone does not install either one. Run these commands in a normal Ubuntu desktop terminal as your own user; only the package installation step uses `sudo`.

## 1. Check the desktop and install build tools

1. Check GNOME Shell: `gnome-shell --version`. This branch lists GNOME 45–50 and was prepared for GNOME 50.
2. Install the build tools: `sudo apt update && sudo apt install -y git make sassc gettext libglib2.0-bin`.
3. If you have not cloned the repository yet, run `git clone https://github.com/ib-hussain/arch-style-dock-ib-hussain.git` and then `cd arch-style-dock-ib-hussain`. Otherwise, `cd` into your existing checkout.
4. Get the latest branch: `git fetch origin && git switch codex/ubuntu-dock-native && git pull --ff-only origin codex/ubuntu-dock-native`.

## 2. Install and check the files

1. Keep only one dock active. Run `gnome-extensions disable arch-style-dock@ib-hussain 2>/dev/null || true` and `gnome-extensions disable ubuntu-dock@ubuntu.com 2>/dev/null || true`.
2. Build and install your own copy: `make install`. No `sudo` is needed. This installs to `~/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/` and does not overwrite `/usr/share/gnome-shell/extensions/ubuntu-dock@ubuntu.com/`.
3. Confirm the package is complete: `test -f "$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/schemas/gschemas.compiled" && test -f "$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/stylesheet.css" && test -f "$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/media/arch-logo.png" && echo 'Installed files are present'`.
4. **Log out of GNOME and log back in.** On Wayland, copying JavaScript into the extension directory does not reload the running Shell. Save your work before logging out. `gnome-session-quit --logout`
5. Enable the branch: `gnome-extensions enable arch-native-dock@ib-hussain`.
6. Check what GNOME loaded: `gnome-extensions info arch-native-dock@ib-hussain`. Its name should be **Arch Style Dock (Ubuntu backend)**, the path should start with your home directory under `.local/share/gnome-shell/extensions/`, and its state should be **ACTIVE**. Running `gnome-extensions info ubuntu-dock@ubuntu.com` checks Ubuntu's *different*, unmodified system dock.

## 3. Use and change it

- Move the pointer to the bottom screen edge and hold it there to reveal the dock. Leave the dock to let it hide. Show Apps is on the left, and the Bin is on the right.
- Open the settings window with `gnome-extensions prefs arch-native-dock@ib-hussain`. The **Arch Style** tab has switches for glass, magnification and Show Apps position, plus an entry for an absolute image path. Leave that entry empty for the bundled Arch logo. The existing tabs retain Ubuntu Dock's autohide and app settings.
- Get current settings with `GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/schemas" gsettings list-recursively org.gnome.shell.extensions.arch-native-dock`.
- Restore the intended reveal mode if you have changed it: `GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain/schemas" gsettings set org.gnome.shell.extensions.arch-native-dock dock-position 'BOTTOM'`, then set `dock-fixed false`, `intellihide false`, `autohide true`, and `extend-height false` with the same command form.
- See status at any time: `gnome-extensions info arch-native-dock@ib-hussain`. To check recent errors, run `journalctl -b -o cat /usr/bin/gnome-shell | tail -n 100`.

## 4. Disable, update, switch, or remove it

- Disable it without deleting files: `gnome-extensions disable arch-native-dock@ib-hussain`.
- Enable it again: `gnome-extensions enable arch-native-dock@ib-hussain` (keep Ubuntu Dock and the other experimental dock disabled).
- Update after new commits: `git fetch origin && git switch codex/ubuntu-dock-native && git pull --ff-only origin codex/ubuntu-dock-native && make install`; then log out and back in and enable it.
- To try `codex/general-dock-backend`, first disable this extension, switch branches, and follow that branch's `INSTALLATION.md`. Both branches can remain installed, but enable only one at a time.
- Remove **only this local copy**: `gnome-extensions disable arch-native-dock@ib-hussain && rm -rf "$HOME/.local/share/gnome-shell/extensions/arch-native-dock@ib-hussain"`. Log out and back in; re-enable Ubuntu's original dock with `gnome-extensions enable ubuntu-dock@ubuntu.com` if you want it back. Do not remove the system extension from `/usr/share/`.

If the dock looks like stock Ubuntu Dock, check the extension ID and path in step 2. A screenshot of `ubuntu-dock@ubuntu.com` at `/usr/share/gnome-shell/extensions/` shows the system extension, not this branch.
