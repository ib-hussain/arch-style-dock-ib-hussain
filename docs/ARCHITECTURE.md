# Architecture and file map

This is a GNOME Shell extension with a reference HTML dock. The TypeScript in `src/` is the maintained runtime source. `make build` compiles it into `dist/`; `make install` copies the compiled code and resources to the user's extension directory. Editing the tracked JavaScript snapshots at the repository root does **not** change what `make install` installs.

## Runtime flow

1. `src/extension.ts` creates a `Dock` with the extension's GSettings and path on enable; disable calls `destroy()`. A managed destroy handler on `Main.uiGroup` also disables the dock during Shell shutdown before queued work can reach disposed actors.
2. `src/lib/dock.ts` owns the view, model, input, edge reveal, settings, signals, menus, app list and Bin monitor. It adds the actor to Shell chrome, temporarily hides the built-in dash and restores it during teardown.
3. `src/lib/appSource.ts` collects GNOME favourites and running apps. `src/lib/trash.ts` monitors the Bin. If GIO cannot monitor trash, the icon stays in its default state until the monitor can start on a later enable. Their changes cause one queued rebuild of item specifications.
4. `src/lib/model.ts` accepts items, viewport, pointer and monotonic time. It computes hit targets, CSS-like transition states and dock geometry without GNOME imports. The optional `ZoomWave` weights icons by pointer distance from their resting centres, grows them from a fixed baseline and reserves the extra width before hit testing. The monitor width limits growth. The same ticker drives both modes.
5. `src/lib/frameTicker.ts` requests compositor frames only while state changes, and only while the dock is mapped: it follows `notify::mapped`, so no timeline is playing when the shell detaches the dock. Each frame in `dock.ts` advances the model and hands geometry to `src/lib/dockView.ts`.
6. `dockView.ts` positions the glass, icons, dots, divider and tooltip. When `Mtk.Region` is available, one blur covers the glass and a second covers the visible tooltip including its arrow. On older Mutter the glass uses the original three `blurBoxes` and the tooltip keeps its tint. Each visible blur is repainted whole on a dock frame. `stylesheet.css` supplies colours, borders and fonts.
7. `src/lib/backdropDamage.ts` listens to the windows in `global.window_group` while the blur is on and the dock is shown, and tells the view which part of the stage changed so that the blur is repainted from fresh pixels.
8. `src/lib/backdropRepair.ts` puts an effect in front of the blur on each box. A paint of a box that the dock did not ask for (Clutter's `ACTOR_DIRTY` flag is not set: a tooltip, the pointer or an animation over the glass painted part of it) would blur stale pixels, so the repair has every visible box repainted whole once that frame has been painted (`after-paint` of the stage, one frame, never from inside the paint).
9. `src/lib/contextMenu.ts` handles right-click actions. `src/lib/signalManager.ts` centralises signal disconnection on disable. `src/prefs.ts` binds Adwaita controls to the same schema.

On X11, Shell builds a rectangular input region from tracked chrome. The monitor-wide drawing root and optional strut opt out. A separate input actor behind the controls follows the glass width and reaches up to magnified icons. Auto-hide includes the 20 px gap below the glass. The actor hides during concealment and in overview. Window damage monitoring stops when the slide finishes.

Without Ubuntu Dock settings, X11 uses a 250 ms dwell on a one-pixel edge sensor so absolute VM pointers can reveal the dock. Holding anywhere along that sensor keeps the dock open. Other configurations use pressure where available and requested, falling back to dwell. The model retains a stationary hover on the Bin padding if the margin animation itself moves that padding out from under the pointer. Real motion resumes hit testing.

Overview transitions move the same root actor between Shell groups. Check `src/lib/dock.ts` for the actual reveal, conceal, overview and fullscreen branches.

## Maintained source and configuration

| Path | Purpose |
| --- | --- |
| `src/extension.ts`, `src/prefs.ts` | Extension lifecycle and preferences window. |
| `src/lib/model.ts` | Layout, easing, magnification, hit testing, device-pixel snapping and paint geometry. No Shell imports. |
| `src/lib/dock.ts`, `src/lib/dockView.ts` | Shell orchestration and actor rendering, respectively. |
| `src/lib/appSource.ts`, `src/lib/trash.ts`, `src/lib/contextMenu.ts` | App list, Bin state, and item menus. |
| `src/lib/frameTicker.ts`, `src/lib/signalManager.ts` | Demand-driven frames, which follow the dock on and off the stage, and connection cleanup. |
| `src/lib/backdropDamage.ts` | Reports changes of the windows behind the glass, for the blur's repaint. |
| `src/lib/backdropRepair.ts` | Applies the clip around the blur, pops it in a `finally` block and schedules one repair after a stray paint. |
| `src/lib/roundedClip.ts` | Caches one immutable region per effect in framebuffer coordinates. The cache follows actor position, scale, slide, size and monitor offset. |
| `ambient.d.ts`, `tsconfig.json` | GNOME type imports and TypeScript build settings. |
| `metadata.json`, `schemas/*.gschema.xml` | Extension identity, supported Shell major versions and user settings/defaults. |
| `stylesheet.css`, `media/logo.png` | Installed glass paint and bundled Show Apps image. |
| `Makefile`, `package.json`, `package-lock.json`, `biome.json` | Build, install, dependency lock and lint/format configuration. |
| `.github/workflows/*.yml` | GitHub CI, PR validation and tag release packaging; these cannot replace a live Shell check. |

## Tests and references

| Path | Purpose |
| --- | --- |
| `tests/run.mjs` | Runs the three offline suites and checks their expected case counts. |
| `tests/replay.mjs`, `tests/settled.mjs`, `tests/recording.mjs` | Read and compare Chromium recordings with the pure model. |
| `tests/lifecycle.mjs`, `tests/mock-shell/{loader,shell}.mjs` | Run built extension code against Shell stand-ins, including teardown and visibility. |
| `tests/mutate.mjs` | Introduces known breaks to check whether lifecycle assertions detect them. |
| `tests/real-shell/` | Optional rig: runs the build in a headless GNOME Shell 46 and compares the frame buffer as it is with a fresh repaint inside the glass. Not part of `make test`; see its README. |
| `tests/reference/{harness,record}.cjs` | Optional Playwright capture of new reference recordings. |
| `tests/fixtures/*.json` and `*.json.gz` | Plain and compressed recordings of the reference. Treat as data; regenerate with the reference recorder when the HTML changes. |
| `examples/production-mockup.html` | Visual and motion reference. |
| `examples/navbar.html`, `archive/older-mockup.html` | Earlier design experiments, not installed. |

## Other repository files

- `media/` includes installed `logo.png` and additional SVG, PNG and JPEG design assets. `assets/` holds the reference page's font. Consult the HTML references before removing an asset; the Makefile currently packages only `media/logo.png`.
- Root-level `extension.js`, `prefs.js` and `lib/*.js` are tracked historical JavaScript snapshots. The authoritative build is `dist/`, which is ignored by Git and recreated by `make build`. Do not hand-edit both versions.
- `README.md` is the entry point; `INSTALLATION.md` contains end-user commands; `docs/DEVELOPMENT.md` is the contributor workflow; `tests/README.md` explains the fixtures; `TODO.md` and `WORKLOG.md` record requirements and history; `PRESENT_LOGS.txt` is a diagnostic capture, not executable code; `LICENSE` gives the terms.
- `.agents/AGENTS.md` holds the repository's contributor and agent engineering rules; `.github/pull_request_template.md` gives PR authors the required description format.
- `.gitignore` excludes dependencies, builds, private local files and transient logs. `.gitattributes` treats images and archives as binary and normalises source text.
