# Dock implementation log

## Baseline and reference (2026-12-01)

- Base: `488dc02ed5756becab23f0a7a273d61559b9ae71` (`A new beginning`); cloned `main` at `b175766` with a clean working tree.
- Subsequent commits, oldest first: `8a35812` readability, `fb52bfb` HTML and docs, `ee600b5` browser recordings, `5cb81b3` schema and styles, `956bb52` requirements, `4c9b1bf` stylesheet, `b4d11b6` model and transition refactor, `b175766` screenshots and remaining problems.
- Authoritative reference: `examples/production-mockup.html` (attached copy `production-mockup.html` was checked against it). The JS focuses five images at offsets -2..+2: scales 1.1/1.2/1.5/1.2/1.1, Y translations 0/-6/-10/-6/0. CSS has 50px icons, 60px dock, bottom 20px, container padding 3px and 1px border, radius 16px, RGBA(83,83,83,.25), blur 13px. Icon transform takes 300ms ease, li margins 200ms ease. The Bin icon is 94%, with 20px leading margin and 1.5px divider.
- Current model already reproduces measured Chromium geometry and retargeted transitions; keep `src/lib/model.ts` and its recording fixtures as the geometry authority. Source ordering was wrong (Show Apps followed running apps), the tile was a generated grey gradient rather than `media/logo.png`, desktop dock vanished in overview, screen space was reserved by default, and no edge reveal existed.
- `src/lib/appSource.ts` owns item order and running flags; `dockView.ts` owns actors and visual effects; `dock.ts` owns chrome, overview, visibility and settings. Keyboard shortcuts are not intercepted anywhere in this extension; leave GNOME's Super+S and Super+D settings to GNOME.
- Native GNOME Shell validation is required on the user's GNOME desktop: this sandbox has no `gnome-shell` executable. Node mock tests prove logic only, not shell rendering.

## Progress

- Show Apps is now first, with `media/logo.png` as the default `Gio.FileIcon`; a preference accepts an absolute custom image path and falls back to the logo if it does not exist. Both `make install` and `make zip` package the logo. The gradient tile was removed from CSS.
- An auto-hide preference defaults on. With it enabled, a 2px bottom sensor reveals the off-screen root; leaving the dock starts a cancellable 350ms GLib source, followed by a 200ms `Clutter.Actor.ease` with ease-in-out. The reserved strut is disabled in this mode; optional always-visible mode preserves it. The source is removed on disable.
- One root is reparented between desktop chrome and `Main.layoutManager.overviewGroup` on overview signals, preserving icons including Bin and their model state. The built-in overview dash is hidden during the extension lifetime and restored on disable. No shortcut is registered or intercepted.
- The model and view remain distinct: HTML geometry and its 200ms item / 300ms icon transitions remain in the existing tested model. New shell stand-in tests cover logo ordering, first running dot, custom icon fallback, edge reveal, overview reparenting, and cleanup.
- Validation: `make test` passed (11 dynamic browser recordings, 16 settled browser states, 27 lifecycle checks); `node tests/mutate.mjs` caught 20/20 planted regressions; `npm run lint` and `glib-compile-schemas --strict schemas/` passed. The two attached/repository HTML copies have identical SHA-256. Repackage with `make zip` after a source or schema edit.
- Native visual verification remains: the GNOME `Shell.BlurEffect` API has no rounded clipping property (see official Shell.BlurEffect reference). The old screenshot shows an exposed rectangle at the left corner. The old momentary grey backgrounds under application icons and the VS Code tooltip need a real shell observation; they cannot be asserted fixed by a model/mock test. Avoid a speculative shader patch until rendering is inspected.

## Resume

Check `git status --short`, `git diff --check`, `make test`, `make lint`, and this log. Check the branch and remote status before continuing. Inspect the rounded blur corners and hover shading on the user's GNOME desktop before considering the visual match final; the container blur cannot be certified from stand-ins. If a native regression appears, turn the extension off with `gnome-extensions disable arch-style-dock@ib-hussain`.

## Remote update checked (2026-12-02)

- Fetched `origin/main` at `50bb8b3` and merged it into the local `codex/html-dock-parity` branch. The new upstream commit added compiled JavaScript at the repository root, plus the same schema, stylesheet and initial work log. SHA-256 of its `lib/dock.js`, `lib/model.js` and `prefs.js` matches the local `dist/` build exactly.
- `origin/main` still lacks the matching TypeScript source and `Makefile` changes. Do not advise `git pull` followed by `make install` from `main`: that command recompiles the older TypeScript. Install the validated ZIP directly, or use this reconciled branch after it is published.
- A prior attempt to push `codex/html-dock-parity` was rejected by automatic approval review because the remote update would publish repository contents without explicit authorization. The local branch is committed; no push has succeeded.

## Ubuntu visual smoke test

1. Download the generated `arch-style-dock@ib-hussain.v17.zip` into `~/Downloads`. Check `gnome-shell --version` (the metadata lists 45–50), and close unsaved work before logging out.
2. Run `gnome-extensions disable ubuntu-dock@ubuntu.com` if Ubuntu Dock is enabled, then `gnome-extensions install --force "$HOME/Downloads/arch-style-dock@ib-hussain.v17.zip"`.
3. For Wayland, log out and back in to load the updated shell extension code. Run `gnome-extensions enable arch-style-dock@ib-hussain` and `gnome-extensions info arch-style-dock@ib-hussain`.
4. Inspect Show Apps order and icon, launch an unpinned app, hover the first running app and the Bin, move the pointer to the bottom edge to reveal the dock, open the app overview, and check tooltip and blur corners over a light/dark window. Capture screenshots and `journalctl -b -o cat /usr/bin/gnome-shell | tail -n 80` if anything fails.
