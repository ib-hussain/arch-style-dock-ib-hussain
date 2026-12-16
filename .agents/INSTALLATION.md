# Install Arch-MacOS Dock

Run commands as the user who signs in to GNOME. Choose **one** installation method. All three install `arch-style-dock@ib-hussain` and use the same settings. Save any edits to the installed extension before replacing it.

Use the [source build](#build-from-source) for GNOME 50 or the bundled fonts. Both changes came after the published 3.0.0 ZIP.

## Release ZIP

1. Check `gnome-shell --version`. The extension lists GNOME 45–50. The main test system is Arch GNOME 48 on X11.
2. Open [GitHub Releases](https://github.com/ib-hussain/arch-style-dock-ib-hussain/releases/latest) and download the extension ZIP under **Assets**. The two source archives are for development.
3. In the download folder, run the following. If you downloaded the checksum too, first run `sha256sum --check arch-style-dock@ib-hussain.v3.0.0.zip.sha256`.

```sh
gnome-extensions install --force arch-style-dock@ib-hussain.v3.0.0.zip
```

Continue to [activate the dock](#activate-the-dock). Repeat these steps for an upgrade.

## Build from source

Install Git, Make, Node.js 22 or newer, npm and `glib-compile-schemas`. Keep the checkout in a development folder such as `~/src`. GNOME treats each directory inside its extensions folder as an installed extension and checks the directory name against the UUID.

```sh
mkdir -p ~/src
cd ~/src
git clone https://github.com/ib-hussain/arch-style-dock-ib-hussain.git
cd arch-style-dock-ib-hussain
make test install
```

For updates in an existing checkout, run `git switch main && git pull --ff-only origin main && make test install`. The Makefile builds the TypeScript, unpacks the supplied WOFF faces as TrueType and compiles the settings schema. On [Pango 1.56 or later](https://docs.gtk.org/Pango/method.FontMap.add_font_file.html), GNOME Shell can load the fonts directly from the extension. Older versions use the installed family or desktop fallback. No system font installation is needed. See [font terms](../assets/LICENSE).

## Arch Linux with archRicePack (GNOME 48 on X11)

The [Arch installer](https://github.com/ib-hussain/archRicePack) bundles a GNOME 48 snapshot. To update just the dock, run this from the root of your **archRicePack** checkout on `main`. This replaces the contents of the installed dock directory. The source checkout must be outside it.

```sh
(
  set -eu
  git pull --ff-only origin main
  uuid=arch-style-dock@ib-hussain
  src="configs/extensions/$uuid"
  dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"
  test -f "$src/metadata.json"
  test -f "$src/lib/roundedClip.js"
  test -f "$src/media/logo.png"
  test -f "$src/assets/dock-400.ttf"
  test -f "$src/assets/dock-700.ttf"
  glib-compile-schemas --strict --dry-run "$src/schemas"
  mkdir -p "$dest"
  rsync -a --delete "$src/" "$dest/"
  glib-compile-schemas --strict "$dest/schemas"
)
```

## Activate the dock

Disable any competing dock in the Extensions app. On Ubuntu, use `gnome-extensions disable ubuntu-dock@ubuntu.com`. If you previously installed the experimental native backend, disable `arch-native-dock@ib-hussain` too.

Save your work, log out and sign back in. Then run the following.

```sh
gnome-extensions enable arch-style-dock@ib-hussain
gnome-extensions info arch-style-dock@ib-hussain
gnome-extensions prefs arch-style-dock@ib-hussain
```

Look for **ACTIVE** and the directory ending in `gnome-shell/extensions/arch-style-dock@ib-hussain`. GNOME may show the numeric build **20** or the display version **3.0.0**.

## Preferences

| To do this | Change this setting |
| --- | --- |
| Try the continuous zoom | Enable **Look and motion → Smooth magnification**. Turn it off to restore the original zoom. |
| Hide until the pointer reaches the bottom | Turn on **Reveal at screen edge**. On Arch X11 without Ubuntu Dock settings, hold the bottom edge for 250 ms. |
| Keep windows above a visible dock | Turn off **Reveal at screen edge** and turn on **Keep windows clear of the dock**. |
| Change the Arch logo | Enter an absolute image path in **Contents**. Clear it to restore the bundled logo. |
| Change the glass effect | Toggle **Background blur**. The tint remains visible with blur off. |

GNOME continues to handle the desktop shortcuts. The tooltip requests San Francisco Display by its installed family name. The desktop resolves a fallback when the family is unavailable.

## Troubleshooting

- **“Extension does not exist” after installing** — Sign out and back in so Shell discovers the new directory. If GNOME 50 then rejects `affectsInputRegion`, install the current source and start a fresh session.
- **UUID mismatch for `arch-repo` or `arch-style-dock-ib-hussain`** — Move the source checkout to `~/src` using Files. Leave the installed UUID directory in place. Sign back in and check the path.
- **Can’t recursively copy directory** — GNOME moves the extracted extension from its cache to the data directory. If those folders are on different filesystems, create a temporary cache beside the data directory and retry the ZIP install with the commands below.
- **Missing settings** — Reinstall the ZIP or run `make install` from the dock checkout. A custom copy must compile the XML in its installed `schemas/` folder.
- **Old code after an update** — Log out and back in. Check the extension path, then inspect `journalctl -b /usr/bin/gnome-shell --no-pager` for the current login. See [diagnostics](SKILLS.md#triage-a-desktop-report).

```sh
(
  set -eu
  data="${XDG_DATA_HOME:-$HOME/.local/share}"
  mkdir -p "$data"
  cache=$(mktemp -d "$data/dock-cache.XXXXXX")
  XDG_CACHE_HOME="$cache" gnome-extensions install --force arch-style-dock@ib-hussain.v3.0.0.zip
  rmdir "$cache"
)
```

## Disable or remove

Run `gnome-extensions disable arch-style-dock@ib-hussain` to turn the dock off. To remove it, run `gnome-extensions uninstall arch-style-dock@ib-hussain` and sign back in. Restore the Ubuntu dock with `gnome-extensions enable ubuntu-dock@ubuntu.com` if desired.
