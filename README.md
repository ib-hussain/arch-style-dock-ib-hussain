# Arch Style Dock — Ubuntu Dock backend

This branch modifies Ubuntu's Dash to Dock source at `a17dcd923b224d16fcf8b0375cc169ca7111e492` (Ubuntu Dock v105). It keeps Ubuntu Dock's application lifecycle, pressure barrier, slide, menus, overview integration and Bin while styling its own bottom dash after the [production mockup](examples/production-mockup.html).

The extension is **`arch-native-dock@ib-hussain`**, distinct from Ubuntu's **`ubuntu-dock@ubuntu.com`**. This avoids mistaking the system dock for the modified branch. The default appearance is compact rounded glass with the Arch logo on the left, 50 px icons, and a 20 px gap above the bottom edge. It starts in bottom auto-hide mode. The existing preferences include an **Arch Style** tab for the appearance, magnification, icon path and Show Apps position.

Follow [INSTALLATION.md](INSTALLATION.md) to build, install, enable, confirm the active extension, change settings and roll back. See [TODO.md](TODO.md) for the visual reference and live GNOME checks.

The source remains under the GPL, version 2 or later. See [COPYING](COPYING). Upstream: [ubuntu/dash-to-dock](https://github.com/ubuntu/dash-to-dock).
