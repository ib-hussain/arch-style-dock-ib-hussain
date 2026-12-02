# Arch Style Dock requirements (native Ubuntu Dock backend)

The visual reference is [examples/production-mockup.html](examples/production-mockup.html), with [media/logo.png](media/logo.png) as its Show Apps image. The native dock packages the same image as `media/arch-logo.png`. The reference uses a 50 px icon, 60 px inner dock height, 20 px bottom clearance, 16 px glass radius, `rgba(83, 83, 83, 0.25)` tint, 13 px Gaussian backdrop blur, 1.5x focused magnification, and 200/300 ms slot/icon motion.

## Required behavior

- Use Ubuntu Dock's own app, menu, drag, overview, autohide, pressure and slide machinery. Do not create a second dock or take over GNOME shortcuts such as Super+S or Super+D.
- Start as a compact bottom dock: no extended left panel, no reserved screen space, and auto-hide with the stock Ubuntu Dock timing and edge pressure. Keep the Bin last, running apps after favorites, and Show Apps first by default.
- Render rounded translucent glass and backdrop blur without square blur corners. Remove GNOME's grey hover tiles, show running dots and a separator before the Bin, and retain the same dock in the applications overview.
- Use the bundled Arch logo by default. Provide preferences to change the image and to move Show Apps to the other side, toggle glass, and toggle magnification.
- Permit the native and general branches to be installed and identified separately from the system Ubuntu Dock. The two experimental docks must not run at the same time.

## Verification still requiring a GNOME desktop

- Confirm `gnome-extensions info arch-native-dock@ib-hussain` reports a path under `~/.local/share/gnome-shell/extensions/`; a `/usr/share/` path for `ubuntu-dock@ubuntu.com` identifies the unmodified system dock.
- On GNOME 50, check the appearance against the reference over both light and dark windows, hover each icon, enter and leave through the 20 px bottom gap, use the app grid, launch an unpinned app, open the Bin and its menu, and verify no square corner or grey flash.
- Inspect the shell journal after repeated overview transitions and enable/disable cycles. Static checks and stand-ins cannot establish the final rendering or stability of the user's compositor.
