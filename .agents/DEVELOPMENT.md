# Development and verification

Use [the source installation guide](INSTALLATION.md#build-from-source) for prerequisites. Packaging also needs `zip`, `unzip` and `sha256sum`. Run the commands from the repository root. Keep `package-lock.json` tracked so every build can use `npm ci`.

## Edit and test

Consult [ARCHITECTURE.md](ARCHITECTURE.md) for ownership. Edit TypeScript in `src/` and paint styles in `stylesheet.css`. Update the schema, controls, listeners and lifecycle tests together. Keep GTK imports in preferences.

```sh
make sync-runtime
make lint test zip
node tests/mutate.mjs
git diff --check
git diff --cached --check
```

The [offline suite](../tests/README.md) replays motion and settled hit maps recorded from the reference page, then runs the extension with Shell stand-ins. The mutation runner injects known defects into isolated copies. The archive check compares the runtime with the tracked snapshot and checks each generated TrueType table against its WOFF source. Use `DOCK_CHECK_FONTS=1` in the glass scenario to verify actual rendering on a clean Pango 1.56+ system. Keep the build unchanged until mutation testing ends.

For changes to rendering, try [the real Shell scenarios](../tests/real-shell/README.md) in an isolated environment. Include [the striped corner test](../tests/real-shell/README.md#rounded-glass) for blur changes. The supplied launcher uses headless Wayland. The GNOME 48 X11 comparison used a local Xvfb launcher. Record the capture method, scale, Shell version and theme when comparing pixels.

## Desktop smoke test

1. Disable competing docks. Install in a test account, sign back in and verify the active extension path and version.
2. Hover from the Arch icon through the Bin over white, dark and patterned windows. Repeat with blur off and both zoom modes. Look for squares, seams, duplicate dots, a damaged tooltip arrow or a jittering Bin. Compare live pixels with a fresh repaint.
3. Reopen pinned apps, add unpinned windows and check each running dot. Verify the same ordering and Bin in the overview. Check app clicks, context menus, fullscreen and clicks beside the dock.
4. Reveal at the bottom edge. Pause off-centre and move into the dock, then leave. Test a real pressure-capable pointer separately. Try an offset primary monitor and another scale when available.
5. Toggle blur, change favourites, enter and leave overview, disable and re-enable repeatedly, then test logout. Check for orphaned chrome, handlers or timers, detached timeline warnings and continuous idle redraws.
6. Follow [diagnostic and release procedures](SKILLS.md) to record results. Mark only checks that actually ran.
