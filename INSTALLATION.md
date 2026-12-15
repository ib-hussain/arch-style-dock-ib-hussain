# Install and use Arch Style Dock (main branch)

The `main` branch builds the custom GNOME Shell extension **`arch-style-dock@ib-hussain`**. Ubuntu's system extension is **`ubuntu-dock@ubuntu.com`** and the experimental native branch installs **`arch-native-dock@ib-hussain`**. A Git branch switch changes your source files, not the extension currently running in GNOME. Use your normal GNOME desktop account.

## Arch Linux with archRicePack (GNOME 48 on X11)

To update **only the dock** from an existing [archRicePack](https://github.com/ib-hussain/archRicePack) checkout on `main`, run this in its top directory. This uses the bundled JavaScript and keeps the GNOME 48 metadata. It replaces the files in this one extension directory. Save any local code edits first. No system package changes or full installer run are needed.

```bash
(
  set -eu
  git pull --ff-only origin main
  uuid=arch-style-dock@ib-hussain
  src="configs/extensions/$uuid"
  dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"
  test -f "$src/lib/backdropDamage.js" && test -f "$src/lib/backdropRepair.js" || exit 1
  test -f "$src/lib/roundedClip.js"
  glib-compile-schemas --strict --dry-run "$src/schemas"
  mkdir -p "$dest"
  rsync -a --delete "$src/" "$dest/"
  glib-compile-schemas --strict "$dest/schemas"
)
```

Save your work, log out and sign back in to GNOME on X11. Run `gnome-extensions enable arch-style-dock@ib-hussain` and `gnome-extensions info arch-style-dock@ib-hussain`. Check the installed path and active state. With auto-hide enabled and no Ubuntu Dock schema, hold the pointer on the bottom row for a quarter second away from either corner. The dock should stay up as you move along the edge and hide when you move away. The desktop shortcuts remain GNOME's.

To build from **this** repository instead, use the steps below with Git, Make, Node.js 22+, npm and `glib-compile-schemas` already available on Arch. Skip the Ubuntu package command. Both installation methods use the same extension ID.

## 1. Prepare the checkout

1. Check the desktop: `gnome-shell --version`. This extension's metadata lists GNOME 45–50; the two desktop targets here are Arch GNOME 48 on X11 and Ubuntu GNOME 50.
2. Check Node.js: `node --version`. Use Node.js 22 or later for the included build and tests. Check `npm --version` too.
3. Install any missing build tools: `sudo apt update && sudo apt install -y git make libglib2.0-bin`. Install Node.js 22 or later if the version check in step 2 is too old.
4. If you have not cloned the repository, run `git clone https://github.com/ib-hussain/arch-style-dock-ib-hussain.git` and `cd arch-style-dock-ib-hussain`. Otherwise, `cd` into the checkout you already have.
5. Get the main implementation: `git fetch origin && git switch main && git pull --ff-only origin main`.

## 2. Build, install and enable

1. Turn off the other docks: `gnome-extensions disable ubuntu-dock@ubuntu.com 2>/dev/null || true` and `gnome-extensions disable arch-native-dock@ib-hussain 2>/dev/null || true`.
2. Run the local checks: `make test && make lint`. The first run fetches the project's pinned npm dependencies and builds its TypeScript.
3. Install this extension: `make install`. Do **not** use `sudo`. It copies the built code, schema, stylesheet and logo to `~/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/`.
4. Check the installed files: `test -f "$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/extension.js" && test -f "$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/schemas/gschemas.compiled" && test -f "$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/media/logo.png" && echo 'Installed files are present'`.
5. **Log out of GNOME and back in.** On Wayland, this is needed to load the newly installed JavaScript. Save open work before logging out. `gnome-session-quit --logout`
6. Enable the extension: `make enable`, or `gnome-extensions enable arch-style-dock@ib-hussain`.
7. Confirm the active code: `make status`, or `gnome-extensions info arch-style-dock@ib-hussain`. The path must be under your home directory in `.local/share/gnome-shell/extensions/`, and its state should be **ACTIVE**. Check `gnome-extensions info ubuntu-dock@ubuntu.com` if you want to confirm the system dock is disabled.

## 3. Use and configure it

- Move the pointer to the bottom edge to reveal the dock, then leave to hide it. The Arch Show Apps logo is the first icon. Click it for the app grid. Right-click an icon for its menu. The Bin stays last.
- Open preferences with `make prefs`, or `gnome-extensions prefs arch-style-dock@ib-hussain`. You can show or hide the Bin and running apps, disable autohide, change the Show Apps image using an absolute path, and toggle background blur. Clear the image path to use the bundled `media/logo.png`.
- In **Look and motion**, switch on **Smooth magnification** to try the [Pear Dock inspired zoom](WORKLOG.md#pear-dock-comparison). The change takes effect immediately. Switch it off to restore the original motion. The rounded dock and tooltip use the existing **Background blur** setting in either mode.
- Show all saved options: `GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/schemas" gsettings list-recursively org.gnome.shell.extensions.arch-style-dock`.
- Use the intended autohide if it was changed: `GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/schemas" gsettings set org.gnome.shell.extensions.arch-style-dock auto-hide true` and `GSETTINGS_SCHEMA_DIR="$HOME/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/schemas" gsettings set org.gnome.shell.extensions.arch-style-dock reserve-space false`.
- This extension does not register Super+S or Super+D; those shortcuts remain controlled by GNOME and your existing keyboard shortcut configuration.
- Check status with `make status`. For recent Shell errors run `journalctl -b -o cat /usr/bin/gnome-shell | tail -n 100`.

## 4. Disable, update, switch or uninstall

- Disable without deleting anything: `make disable`.
- Re-enable: `make enable` (leave Ubuntu Dock and the native branch disabled).
- Update the installed copy after future commits: `git fetch origin && git switch main && git pull --ff-only origin main && make install`; log out and back in, then enable again.
- To try `codex/ubuntu-dock-native`, first run `make disable`, switch to that branch and follow its `INSTALLATION.md`. Both experimental branches can be installed at once, but only one should be enabled.
- Remove just this local extension: `make uninstall`. Log out and back in. Restore Ubuntu Dock with `gnome-extensions enable ubuntu-dock@ubuntu.com` if desired.

If you still see Ubuntu's fixed left panel, inspect the **UUID and Path** in `gnome-extensions info` before changing CSS. A path under `/usr/share/gnome-shell/extensions/ubuntu-dock@ubuntu.com` means GNOME is running Ubuntu's system dock, not the branch you checked out.
