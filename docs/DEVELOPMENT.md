# Development and verification

## Before changing code

Read [ARCHITECTURE.md](ARCHITECTURE.md), [TODO.md](../TODO.md) and [tests/README.md](../tests/README.md). Work from `main` and keep uncommitted user changes intact. Install Node.js 22+, Make and `glib-compile-schemas` as described in [INSTALLATION.md](../INSTALLATION.md).

## Where to edit

- Change positions, magnification, pointer targets or timing in `src/lib/model.ts`; it is independent of GNOME and checked against the HTML recordings.
- Change Shell actors and painting in `src/lib/dockView.ts` and `stylesheet.css`. GNOME's St styles are not a browser CSS implementation.
- Change autohide, pressure barrier, event handling, overview transitions, monitoring or teardown in `src/lib/dock.ts`.
- Change the blur actors in `src/lib/dockView.ts`, their device-pixel masks in `src/lib/roundedClip.ts` and the clip lifetime and repaint handling in `src/lib/backdropRepair.ts`. Use the [striped glass test](../tests/real-shell/README.md#rounded-glass) to check the result.
- Change app order in `src/lib/appSource.ts`; update the GSettings XML and `src/prefs.ts` together for new settings.
- Modify the reference HTML only when deliberately changing the design contract. Re-recording fixtures requires Playwright; see `tests/README.md`.
- Do not edit `dist/` or the tracked root JavaScript snapshots for new behaviour. The Makefile rebuilds and installs from `src/`.

Document the reason for subtle timing, rounding, coordinate-system and cleanup choices near the code. Explain each public setting in the schema; keep README and installation commands aligned with the current default branch.

## Local checks

```bash
make test
make lint
git diff --check
```

`make test` runs a fresh build, schema compilation, 11 dynamic recordings, 16 settled states and Shell stand-in lifecycle checks. It does not start GNOME. For the picture, `tests/real-shell/` runs the build in a headless GNOME Shell 46 and compares the frame buffer with a fresh repaint (optional; it needs `gnome-shell`, `dbus-launch`, Python with numpy and Pillow and, for the running-dots scenario, `python3.12` with GTK 4; see its README). It found what the offline suite cannot: stale pixels in the glass, and a recreated running dot that was never placed. For an isolated install, override `INSTALL_DIR` in `make install` with a temporary path and inspect its contents.

## Desktop smoke test

1. Disable the system Ubuntu Dock and any other custom dock; install and enable this extension using `INSTALLATION.md`.
2. Confirm `gnome-extensions info arch-style-dock@ib-hussain` reports **ACTIVE** and a path under your home directory.
3. Reveal and hide at the bottom edge repeatedly. Hover each icon and the gap below it, slowly and quickly, over a white and a dark window with **Background blur** on and off, and check for twitching, grey tiles behind icons, a band across the glass, repeated blurred dots or rectangular blur corners.
4. Open the app grid, launch an unpinned app, check the first icon's running dot, use the Bin and its menu, enter and leave overview, and toggle fullscreen.
5. Change display scale or monitor placement if available. Disable and re-enable once; confirm Ubuntu's built-in dash returns when this extension is disabled.
6. Inspect `journalctl -b -o cat /usr/bin/gnome-shell | tail -n 100` for extension errors, and `journalctl --user -b --no-pager | grep -E 'detached actors|parse family'` after toggling the extension and the overview with the pointer over the dock. Record GNOME Shell version, display server, scale and theme with any screenshot.

Automated checks cannot establish compositor rendering or live input pressure. A failure here is a real desktop issue even when every offline test passes.
