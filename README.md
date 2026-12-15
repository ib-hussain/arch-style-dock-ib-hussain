# Arch Style Dock

A compact macOS-inspired dock for GNOME Shell. It places an Arch-style **Show Apps** button on the left, then favourites, unpinned running apps, and a Bin after a divider. The dock magnifies icons under the pointer, changes width with its contents, paints translucent rounded glass, and can hide below the bottom screen edge.

The maintained implementation is on **`main`**. Its extension ID is `arch-style-dock@ib-hussain`; it is separate from Ubuntu's `ubuntu-dock@ubuntu.com`. The experimental Ubuntu Dock backend remains on `codex/ubuntu-dock-native` and has a different extension ID. Enable only one dock at a time.

## Install

For prerequisites, copy-and-paste commands, first login, updates, preferences, disabling, removal, and troubleshooting, follow **[INSTALLATION.md](INSTALLATION.md)**. In brief, on a supported GNOME desktop with Node.js 22+, Git, Make and `glib-compile-schemas`:

```bash
git clone https://github.com/ib-hussain/arch-style-dock-ib-hussain.git
cd arch-style-dock-ib-hussain
make test
make install
```

On Ubuntu, disable the system Ubuntu Dock. Log out and back in, then run `make enable`. For the prebuilt Arch GNOME 48 copy, see [the archRicePack update instructions](INSTALLATION.md#arch-linux-with-archricepack-gnome-48-on-x11). Check `make status`: its **Path** must be under `~/.local/share/gnome-shell/extensions/arch-style-dock@ib-hussain/`. Merely checking out a Git branch does not change the extension currently loaded by GNOME.

## What it does

| Area | Behaviour |
| --- | --- |
| Layout | Show Apps first, favourites in their GNOME order, unpinned running apps in first-seen order, Bin last. |
| Appearance | A 60 px high glass dock, 20 px from the bottom edge, 16 px corners, 50 px base icons, rounded backdrop blur, running dots, and tooltips. |
| Pointer | The original HTML motion is the default. **Smooth magnification** grows each icon upwards and moves its neighbours aside as you sweep across the dock. |
| Auto-hide | When enabled, the dock moves below the display, reveals after a 250 ms bottom-edge dwell on X11 without Ubuntu Dock settings, respects those settings when available, and hides after the pointer leaves. |
| Overview | The same dock actor is moved into the application overview; GNOME's built-in dash is temporarily hidden and restored when this extension disables. |
| Preferences | Show Apps and its custom image path, running apps, Bin, screen-space reservation, auto-hide, blur and smooth magnification. |

With **Background blur** on, Shell builds that provide `Mtk.Region` blur the full rounded dock and the tooltip down to its tip. See the [before and after pictures on GNOME 48 X11](WORKLOG.md#pear-dock-comparison). To try the optional motion, open `make prefs` and turn on **Look and motion → Smooth magnification**.

The design reference is [examples/production-mockup.html](examples/production-mockup.html). The packaged Show Apps image is [media/logo.png](media/logo.png). The source currently declares GNOME Shell 45–50 in [metadata.json](metadata.json); the desktop rendering, edge pressure and compositor stability still need real-session verification, especially on GNOME 50.1. Automated tests use a Shell stand-in and cannot prove visual parity on every theme.

## Build and test

```bash
make build
make test
make lint
```

`make test` builds first, compiles the GSettings schema, replays the pointer and settled-state recordings, and runs extension lifecycle checks against a GNOME Shell stand-in. `make lint` checks maintained TypeScript. See [tests/README.md](tests/README.md) for fixture provenance and limits. `make zip` produces a distributable archive; `make install` installs the built `dist/` output, stylesheet, image, metadata and schema for the current user.

## Find the code

The authoritative source is `src/` (TypeScript). The build writes fresh JavaScript to `dist/`; the Makefile installs **that** output. After changing TypeScript, run `make sync-runtime` to update the checked-in root-level `extension.js`, `prefs.js`, and `lib/*.js` copies as well. The Arch installer carries another runtime snapshot in `archRicePack/configs/extensions/arch-style-dock@ib-hussain`, which must be updated from the same build. `src/lib/model.ts` is pure geometry and animation logic, `src/lib/dockView.ts` paints GNOME actors, and `src/lib/dock.ts` handles GNOME events and lifecycle.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the control flow and a file-by-file map, and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for editing, validation, and a desktop smoke test. The current requests and unresolved visual checks are in [TODO.md](TODO.md); [WORKLOG.md](WORKLOG.md) records earlier implementation work.

## Licence

See [LICENSE](LICENSE).
