# Arch-MacOS Dock

A macOS-style dock for GNOME Shell. Open the app grid from the Arch logo, keep favourites in your preferred order and see running apps beside them. The same dock follows you into the overview.

![Arch-MacOS Dock on GNOME Shell with smooth magnification over Visual Studio Code](media/dock.png)

[Download 3.0.0](https://github.com/ib-hussain/arch-style-dock-ib-hussain/releases/tag/v3.0.0) · [Installation guide](.agents/INSTALLATION.md) · [Arch VM screenshot](media/arch-x11.png)

## Install or upgrade

**GNOME 50 users** should [install from main](.agents/INSTALLATION.md#build-from-source). It fixes a startup error in 3.0.0. The current source build also includes both [tooltip font faces](assets/LICENSE).

For the original stable release, download **arch-style-dock@ib-hussain.v3.0.0.zip** from the release assets. Open a terminal in the download folder and run this as your desktop user.

```sh
gnome-extensions install --force arch-style-dock@ib-hussain.v3.0.0.zip
```

Disable any other dock. Log out and sign back in, then enable the extension and open its preferences.

```sh
gnome-extensions enable arch-style-dock@ib-hussain
gnome-extensions prefs arch-style-dock@ib-hussain
```

Existing settings carry over. The release ZIP includes the built extension, so you can install it without Node.js.

## Make it yours

- **Look and motion** — Turn on **Smooth magnification** for the motion shown above. Leave it off for the original zoom.
- **Screen** — Reveal the dock at the bottom edge or keep it visible. Turn on **Background blur** for rounded glass and tooltips.
- **Contents** — Choose a launcher image and toggle running apps, Show Apps and the Bin.

The first stable release was tested on **Arch Linux, GNOME Shell 48.5 and X11 in VirtualBox**. The manifest lists GNOME 45–50. See [remaining compatibility checks](TODO.md) and the [developer guide](.agents/DEVELOPMENT.md).

## Credits

Ibrahim Hussain developed this dock from [vinnytherobot/MacOSDock](https://github.com/vinnytherobot/MacOSDock). The current extension has its own identity, layout engine, GNOME integration and rendering code. The original [MIT notice](LICENSE.MacOSDock) accompanies the [GPLv3 licence](LICENSE).

The [HTML reference](examples/production-mockup.html) draws on [Vihanga’s Big Sur dock](https://codepen.io/vihanga/pen/gOmXvRr). [Pear Dock](https://github.com/pearOS-archlinux/pkgbuilds/tree/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock) by Alexandru Balan, derived from Victor Calles’s [WaveTask](https://github.com/vickoc911/org.kde.plasma.wavetask), inspired the rounded blur and optional smooth zoom.
