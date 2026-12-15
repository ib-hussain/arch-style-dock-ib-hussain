**First stable release.** Arch-MacOS Dock brings rounded glass, live running indicators and a choice of two magnification styles to GNOME Shell. The Arch launcher, favourite apps, running apps and Bin keep their order in the overview.

### Install or upgrade

Download **arch-style-dock@ib-hussain.v3.0.0.zip** from the assets below. Keep it zipped. From the download folder, run the following command as your desktop user.

```sh
gnome-extensions install --force arch-style-dock@ib-hussain.v3.0.0.zip
```

Disable other docks, save your work, log out and sign back in. Then run the following commands.

```sh
gnome-extensions enable arch-style-dock@ib-hussain
gnome-extensions prefs arch-style-dock@ib-hussain
```

Existing settings carry over. The original magnification stays on by default. Try **Look and motion → Smooth magnification** to make room between neighbouring icons as they grow.

### Compatibility

The maintainer verified the desktop on Arch Linux with GNOME Shell 48.5, X11 and VirtualBox. The extension declares GNOME 45–50. Additional versions and Ubuntu edge pressure still need wider testing. Older Mutter builds without region clipping retain the earlier blur fallback.

[Installation and troubleshooting](https://github.com/ib-hussain/arch-style-dock-ib-hussain/blob/v3.0.0/.agents/INSTALLATION.md) · [Source and credits](https://github.com/ib-hussain/arch-style-dock-ib-hussain/tree/v3.0.0#credits)
