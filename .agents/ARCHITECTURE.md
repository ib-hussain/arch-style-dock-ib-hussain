# Architecture

The installed extension starts in `extension.js`. The maintained source lives in `src/`. TypeScript compiles into `dist/`, and `make sync-runtime` refreshes the tracked JavaScript at the repository root. The Arch installer carries a separate copy.

## Runtime ownership

| Source under `src/` | Responsibility |
| --- | --- |
| `extension.ts` | Create one Dock on enable. Release it on disable or Shell shutdown. |
| `lib/dock.ts` | Coordinate settings, monitor changes, placement, visibility, input, overview, menus and teardown. |
| `lib/appSource.ts`, `lib/trash.ts` | Track favourites, running windows and Bin state. Changes queue one rebuild. |
| `lib/model.ts` | Compute transitions, hit tests, tooltip positions and paint geometry from item specs, monitor, time and pointer input. |
| `lib/frameTicker.ts` | Request compositor frames on demand. Pause when unmapped and wait for a stage before starting. |
| `lib/dockView.ts` | Own the strip, glass, icons, divider, dots and shared tooltip. Reuse actors by ID. |
| `lib/backdropDamage.ts` | Watch windows behind visible glass while blur is enabled. |
| `lib/backdropRepair.ts`, `lib/roundedClip.ts` | Detect partial paints, schedule a full repair and apply a cached framebuffer clip for each visible backdrop. |
| `lib/contextMenu.ts` | Provide application and Bin actions. |
| `lib/optionalSettings.ts`, `lib/signalManager.ts` | Check optional schemas and keep track of owned signals. |
| `prefs.ts` | Bind Adwaita controls to the same GSettings schema in the preferences process. |

## From pointer motion to pixels

A real pointer event or layout change requests a frame. The model advances using monotonic time. The view positions the existing actors and the controller updates the input region. Frames stop once the model settles.

The original zoom follows [the HTML reference](../examples/production-mockup.html). Smooth magnification weights each resting centre by pointer distance, reserves the extra width before hit testing and grows icons upwards. The entire expansion fits within the available monitor width. A stationary pointer near the Bin must be able to settle as its own image rises.

The tint and 16 px border radius live in [stylesheet.css](../stylesheet.css). With `Mtk.Region`, a single background blur fills the glass and another covers the visible label and arrow. The clip uses the viewport, monitor offset, scale and transformed actor bounds. Earlier Mutter uses three non-overlapping rectangles and a tinted label. The blur samples existing framebuffer contents, so repaint the whole visible backdrop whenever the underlying pixels change. A partial paint from another actor gets one repair after the stage paint.

## Tooltip text

The HTML examples read WOFF directly. [The staging script](../tools/stage-fonts.mjs) unpacks the TrueType tables for Pango, checks their checksums and verifies the weights. The regular face is file 2 and bold is file 1. The view registers them with the label’s Pango font map before measuring text. Shell keeps this map for its process lifetime. Reuse an existing family across toggles. No user font files or desktop settings change. On older Pango or a failed load the label uses normal font fallback.

## Desktop integration

The dock is anchored to the primary monitor. Pass `affectsInputRegion` only on X11. Shell 50 rejects the parameter even when its value is false. On X11 the monitor-wide drawing strip and strut stay outside Shell’s input region. A separate input actor covers the visible controls and the 20 px bottom gap while auto-hide is on. It disappears in overview and during concealment. X11 without Ubuntu Dock settings uses a 250 ms dwell on the bottom row. Other configurations can use the configured pressure barrier.

The same root moves between desktop chrome and the overview group. Stop the frame ticker and remove transitions before moving it. On disable, disconnect input, stop work, restore the built-in dash and destroy owned actors. The [development guide](DEVELOPMENT.md) covers verification.
