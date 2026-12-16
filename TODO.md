# Compatibility checks

The maintainer completed the [Arch GNOME 48.5 X11 checks](.agents/MEMORY.md#arch-vm-acceptance) for the first stable version. The following checks remain open.

- [ ] On an Ubuntu GNOME 50 desktop with Ubuntu Dock disabled, test bottom-edge pressure, reveal and hide delays, fullscreen, overview and a fresh login. Confirm the existing Ubuntu Dock settings are respected.
- [ ] Run the [desktop smoke test](.agents/DEVELOPMENT.md#desktop-smoke-test) on GNOME 45, 46, 47 and 49. Include the fallback blur on Mutter 45.
- [ ] On a fresh Arch VM login with 3.0.0, repeat overview transitions and extension toggles while hovering. Check the new journal for the detached timeline warning seen once before the previous Shell restart.

# next problems
- multiple dots for multiple windows of the app
- difference between colours of dots to signify running app
- chrome and vscode themes to align with the mactahoe theme.we need to ge thtme under that theme as well.
