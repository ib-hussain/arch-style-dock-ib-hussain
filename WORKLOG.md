# Dock investigation: open evidence and retest

See the [Pear Dock comparison](#pear-dock-comparison) for the latest changes and [GNOME 48 on X11](#gnome-48-on-x11--2026-12-15) for the previous build. Earlier entries describe the builds available at the time.

## Pear Dock comparison

2026-12-15, Pakistan time. The older [Pear Project Launchpad](https://github.com/Pear-Project/pearOS-Default-Launchpad) documents Latte Dock. The current [Pear Dock package](https://github.com/pearOS-archlinux/pkgbuilds/tree/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock) targets KDE Plasma. Alexandru Balan credits Victor Calles's [WaveTask](https://github.com/vickoc911/org.kde.plasma.wavetask). I reviewed the package README, build recipe, skin, settings, QML and C++ backend at `8bb2a28`. The GNOME implementation below uses no KDE dependencies, imported Pear code or Pear assets.

### What changed

- **Glass.** Pear's [backend](https://github.com/pearOS-archlinux/pkgbuilds/blob/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock/plugin/backend.cpp) gives KWin one rounded blur region. Our three rectangles left parts of the corners sharp. The Shell version now clips one continuous blur to the glass and a second to the tooltip and its arrow. The earlier repairs for partial redraws still run. Mutter without `Mtk.Region` retains the three rectangles and the tinted tooltip.
- **Motion.** Pear's [zoom calculation](https://github.com/pearOS-archlinux/pkgbuilds/blob/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock/package/contents/ui/code/DockZoom.js) and [task layout](https://github.com/pearOS-archlinux/pkgbuilds/blob/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock/package/contents/ui/Task.qml) inspired **Look and motion → Smooth magnification**. It uses a Gaussian curve over the resting icon positions, a 200 ms entry and a 1.5× peak. Each icon grows up and reserves space on both sides. The switch defaults off to preserve the requested HTML motion.
- **Bin.** In the original mode, the Bin could lift off a stationary pointer at its lower edge and repeatedly reverse the zoom. Holding that target until the next pointer movement lets the animation finish. The earlier right-padding fix remains.

### Same theme, pointer and background

These are 530 × 164 crops of the live X11 desktop at the same position over a striped test background. The launchers use the Arch logo, Papirus-Dark application icons and the MacTahoe-Dark-blue Shell theme from the Arch configuration. They exercise the launcher names and artwork without opening the named applications.

**Before, original motion** (runtime of `9f49559`). The vertical lines remain visible through the tooltip and the ends of the dock.

![Stripes through the Visual Studio Code label and the corners](docs/pear-before.png)

**After, default motion.** The corners and tooltip are blurred. Compare the shape and width of the dock with the first picture.

![The same icon sizes with continuous rounded blur and a clearer label](docs/pear-rounded.png)

**After, smooth magnification enabled.** More space opens between the icons and their bottom edges stay aligned.

![The same pointer position with smooth magnification and space between the icons](docs/pear-smooth.png)

### Checks and limits

GNOME Shell and Mutter 48.7 ran on Xvfb with software GL, a private D-Bus session and an isolated home. The [glass scenario](tests/real-shell/README.md#rounded-glass) used a local X11 launcher with xdotool and X root captures. The checked-in launcher uses headless Wayland. This sandbox denied Unix sockets, so that launcher was not run here.

| Check | Observed result |
| --- | --- |
| 1280 × 768, stripes, white and dark, four pointer positions | All 24 pairs in the new build matched a full repaint across the bottom 170 rows exactly. All 12 old pairs also matched. The remaining defect was visible even on a fresh frame. |
| Stripe contrast on the resting dock | In the upper corner samples the red channel spanned 154 levels on each side before, then 15 left and 16 right. The new pixel check failed on the old build and passed on both new modes. The background outside all four arcs was unchanged. |
| Pointer sweep in an eight-item layout | At y = 745 the old model was still animating after 80 frames at 56 x positions. Both new modes settled at every position. At y = 720 the original icon boxes overlap by up to 7.5 px. Smooth mode reduced that to zero. Tests at 30, 60 and 120 Hz also kept the icons above their dots. |
| Installer copy with smooth motion enabled | 21 states with up to eight running GTK test apps. All 129 expected dots were visible. All 21 glass pairs matched at threshold 8. |
| Overview, window changes, blur toggles and repeated disable/enable | All 14 glass pairs matched at threshold 8. Each disable left zero tracked dock actors. The stage still drew during some window and overview transitions. The final two-second idle sample had zero frames. |
| X11 edge with smooth motion | Three approaches revealed the dock, hovered an icon and hid on departure. Holding off-centre for ten samples kept it open. |
| Build and settings | 11 motion recordings, 16 settled states and 54 lifecycle checks passed. All 49 test mutations were caught. TypeScript, lint, strict schema compilation, runtime comparisons and ZIP integrity passed. The GTK preferences switch changed the saved setting in both directions. |

The isolated desktop lacked several services including a trash monitor. MacTahoe logged a CSS length warning and the isolated preferences process warned about its session bus. There were no dock JavaScript errors, disposed actors or detached timeline warnings in the final Shell runs. Check the [remaining guest and display tests](TODO.md#outstanding-dock-work) on Arch 48.5 with VirtualBox graphics and on Ubuntu. A successful settled capture cannot rule out every transient artifact during motion.

## Initial evidence, 2026-12-10 (Pakistan time)

The current test target is Arch Linux with GNOME Shell/Mutter 48.5 on X11 in VirtualBox (VMware SVGA II, MacTahoe-Dark-blue theme). The evidence is in `PRESENT_LOGS.txt` and 29 files under `screenshots-of-implementation/`.

## Correlating screenshots and logs

The guest journal displays the VM's time. The two filenames beginning `VirtualBox_Archlinux_10_12_2026_04_09_` use the host clock, while their visible VM clock reads December 9 at 23:09. Match those images to the guest journal around **23:09**, not 04:09. The pasted log includes overlapping journal excerpts rendered with different timezone settings; avoid counting repeated lines as separate failures.

| Evidence | Remaining question or check |
| --- | --- |
| `09_12_2026_22_14_11`–`22_15_17`, `22_24_11`–`22_24_17` | Translucent icon-sized squares during hover and magnification. Identify whether they come from blur, icon textures, or the Shell theme. |
| `22_27_49`–`22_31_02`, `22_33_55`–`22_34_14`, `22_35_47`–`22_36_23` | Horizontal blur band over different backgrounds; inspect the three blur regions in `src/lib/dockView.ts` and the rounded edges. |
| `22_24_17` and the white-background captures | VS Code tooltip and apparent multiple/faint dots; compare the installed build's native rendering. |
| `22_26_01`, `22_29_02`, and the host-named `04_09_19`/`04_09_42` captures | Pinned running indicators missing even with windows open; repeat after installing the placement-cache fix. |
| Journal 21:31/21:37 and 22:26:17/23:06:23 guest time | Earlier missing-schema core dumps and detached-actor timeline warnings; check that neither recurs with the updated runtime. |

## Changes awaiting native confirmation

- The fatal lookup of the absent `org.gnome.shell.extensions.dash-to-dock` schema is guarded before constructing `Gio.Settings`. The Arch installer had an earlier JavaScript-only hotfix; `src/lib/optionalSettings.ts`, the checked-in runtime and its installer snapshot now agree. No Ubuntu Dock schema is required on Arch.
- `src/lib/dockView.ts` now resets a recreated dot's `RectPlacement`. Previously a stopped app could destroy its dot and then create a new actor with an old cached box, leaving the new dot at zero size when geometry was unchanged. `src/lib/appSource.ts` also uses the window-backed running list alongside app state. The dot uses a styled five-pixel `St.Widget` with a dark outline instead of a Cairo texture.
- `src/lib/frameTicker.ts` avoids starting a timeline while its actor is detached; `DockView.setRevealed()` avoids animating a detached root. The tooltip CSS uses one font family after a possible font-parser warning. These changes address code paths seen near the journal warnings, but their native results are unobserved.
- The blur still consists of three rectangular sibling actors. That is a plausible source of the visible band and seams, not a demonstrated cause of every icon square. GNOME's documented `Shell.BlurEffect` background mode samples the pixels beneath an actor; its public properties do not expose rounded clipping. See [GNOME's BlurEffect reference](https://gnome.pages.gitlab.gnome.org/gnome-shell/shell/class.BlurEffect.html). A rendering change needs a VM comparison rather than an untested mask or shader. (Superseded: the 2026-12-12 section below found the cause, which is the repaint clip, not the shape of the regions.)

## Focused Arch VM retest

1. Pull `archRicePack/main` after the installer snapshot is published and run its documented `./install-rice.sh --user-session` in the GNOME X11 desktop, or install only its `configs/extensions/arch-style-dock@ib-hussain` copy using the repository's extension stage. Confirm `gnome-extensions info arch-style-dock@ib-hussain` points to the local copy. Log out and back in before testing the updated JavaScript.
2. Maximize a white window. Capture the same hover positions twice with **Background blur** on and off, then repeat over a dark window. Include the full dock and a close view of a VS Code tooltip, round corner, and icon backdrop.
3. Open, close and reopen pinned Files, Ptyxis and VS Code, then add unpinned apps until seven are open. Check that each running icon has one dot before and after overview transitions.
4. Capture `gnome-shell --version`, `echo "$XDG_SESSION_TYPE"`, `gnome-extensions info arch-style-dock@ib-hussain`, and the guest-local output of `journalctl --user -b --no-pager | grep -E 'macos-dock|detached actors|parse family|Settings schema'`. Compare the guest clock to the screenshot filenames.

## Verification already completed locally

`make test` passed 11 moving-reference recordings, 16 settled states and 32 Shell lifecycle checks, including dot stop/start and detached timeline cases. `npm run lint`, `git diff --check`, and the installer `node tests/optional-settings.mjs` passed. The root runtime and the `archRicePack` snapshot were copied from the same TypeScript build. These checks do not render GNOME on the VirtualBox GPU, so the visual items in `TODO.md` remain open.

## 2026-12-12: why the squares, the band and the ghost dots appear, and what changed

Everything here was worked out from the screenshots, the journal and the GNOME 48.5 sources of Mutter (`clutter-actor.c`, `clutter-timeline.c`) and GNOME Shell (`shell-blur-effect.c`); none of it had run in a GNOME Shell when this was written (the 2026-12-14 section below changes that: a headless Shell 46 has run it since). The checks in the last list below are the offline ones.

### Evidence

- On the white-background captures (`22_33_55`, `22_34_14`) the glass is a uniform grey (210) except for rectangles behind the magnified icons that are darker (196 to 199, and tinted blue near VS Code and green near the puzzle-piece icon) and, along the bottom of those rectangles, a band six rows high (rows 740 to 745 of the 1280x768 image). A blur of a plain white backdrop can be neither darker nor tinted: the blur is mixing the dock's own icons back in.
- The blurred dots that repeat three times (`22_24_17`) fit the same cause: dots of earlier frames, read back through the blur.
- The journal's detached-actor warnings (22:26:17 and 23:06:23 guest time) come within a second of opening the Extensions app and toggling the extension. They predate the `get_stage()` guard of `2b012b7`, which has not been tried on the VM since.

### Cause of the squares, band and ghost dots (from the sources and the pixel values; the VM has to confirm it)

`Shell.BlurEffect` in background mode (`shell-blur-effect.c`, 48.5) copies the framebuffer region under its own actor box, blurs it and paints the result, whatever part of the screen is being repainted. Clutter repaints only the damaged region. When an icon scales, the damage is the icon; the blur boxes are painted because they overlap it, but the pixels of their box outside the damage are still the previous frame's final picture, with the dock's own glass, icons and dots in it. That picture is blurred and painted in. Three horizontal regions stacked their seams on top of that.

### Most likely cause of the detached-timeline warning (from the sources; not reproduced in a real Shell)

Mutter logs "Timelines with detached actors are not supported" in `clutter-timeline.c` only for a timeline that is playing while its actor has no stage. `clutter_actor_remove_child` unmaps the child and its children first and sends `notify::mapped` while the child is still attached; during that unmapping the stage can send crossing events (leave) to the children, and the dock's input handlers turn them into `wake()`, a new timeline, just before the detach. The old ticker could not tell. The new one starts and stops with `notify::mapped`.

### Changes

- `src/lib/dockView.ts`: `blurBoxes()` gives three boxes that never overlap and leave the glass's four corner squares alone (a block, and a strip at each end). Every call to `apply()` ends with `queue_redraw()` on each visible box. `damageBackdrop(area)` does the same for a change behind the glass and ignores a dock that is below the output. `disconnectInput()` ends the actors' input handlers.
- `src/lib/backdropDamage.ts` (new): while the blur is on and the dock is on screen, listens to `child-added` and `child-removed` of `global.window_group` and to `damaged` and `notify` of every `Meta.WindowActor` in it, and reports the box of the window as it was and as it is. In the overview any change counts.
- `src/lib/frameTicker.ts`: frames run while the actor is mapped and are wanted; `notify::mapped` pauses and resumes them. `stop()` ends the wish as well as the timeline.
- `src/lib/dock.ts`: owns the `BackdropDamage` (started and stopped with the dock being shown and the blur setting), and ends the actors' input before it stops anything in `destroy()`.
- `stylesheet.css`: the dot is the reference's own again (5 px, 50 % white, no dark ring).
- Tests: `tests/mock-shell/shell.mjs` now has mapped state with children unmapped before parents, `queue_redraw()` counts, a window group with `Meta.WindowActor`, and Mutter's warning. `tests/lifecycle.mjs` has seven new tests (blur boxes, repaint in every frame, window damage, a lifted dock, what is listened to, the ticker and the stage, crossing events during removal). `tests/mutate.mjs` breaks the new code in 13 more ways.
- `lib/*.js`, `extension.js`, `prefs.js` and the copy in `archRicePack/configs/extensions/arch-style-dock@ib-hussain` come from the same build (`make sync-runtime`; the installer keeps its own `metadata.json` with Shell 48 only).

### Done offline

`make test`: 11 of 11 recordings, 16 of 16 settled states, 39 lifecycle tests. `node tests/mutate.mjs`: 32 of 32 breaks caught. The new ticker tests fail with the previous `lib/frameTicker.js`, and the crossing-events test fails with the exact warning ("Timelines with detached actors are not supported. Widget#macos-dock in animation of duration 1000ms but not on stage."). `npm run lint`, `git diff --check`, `glib-compile-schemas --strict --dry-run schemas/` and the installer's `node tests/optional-settings.mjs` pass.

### Not done: anything that needs a real compositor

- Whether the squares, the band and the ghost dots are gone, and how the blur looks next to the reference.
- Whether Mutter on the VM still logs the detached-actor warning.
- That a window under the dock really emits `damaged` and `notify` in 48.5 (the typings and the sources say it does).
- Cost: with a video playing under the dock the blur is recomputed at every frame of the video, which is what a blur of changing pixels needs.

### Limits and the fallback

Damage from outside the window group (the on-screen display, the Alt+Tab switcher, menus, notifications and the top window group) is not watched, and each box blurs only its own pixels, so a faint seam may show 16 px from each end of the glass on a busy backdrop. If any artefact remains on the VM, replace the background-mode effect with a blurred `Clutter.Clone` of the wallpaper and window group in actor mode, which does not read the frame buffer; do not try masks or shaders before comparing it.

### Retest on the VM

1. Install the build (`make install`, or the installer's copy once it is published), log out and in, and note `gnome-shell --version`, `echo "$XDG_SESSION_TYPE"` and `gnome-extensions info arch-style-dock@ib-hussain`.
2. Maximise a white window. Hover Files, Ptyxis, VS Code, Chrome and the Bin slowly and quickly, with **Background blur** on and off, and capture each. Repeat over a dark window and over the wallpaper.
3. Open, close and reopen pinned Files, Ptyxis and VS Code, then open apps until seven are running. Every running icon needs exactly one dot, before and after the overview.
4. Open the Extensions app, toggle the extension, and open and close the overview with the pointer over the dock, then `journalctl --user -b --no-pager | grep -E 'macos-dock|detached actors|parse family|Settings schema'`. Compare the guest clock with the file names of the captures.

## 2026-12-14: the first run in a real Shell, a stale halo that was left, and the repair

The section above says that nothing had run in a GNOME Shell. That is no longer true: every build since `7d3789b` has also run in a real, headless GNOME Shell 46.0 (Mutter 46.2, Wayland, software GL) in the sandbox that did the work. The rig is in `tests/real-shell/` (its README says how to run it). It is not the VM's GNOME 48.5 on X11 with VirtualBox graphics, so the VM retest at the end of this file still decides.

### How the Shell was asked

A virtual pointer follows seeded random paths over the dock (slow and fast sweeps, hops between icons, arrivals from the edge, the Bin) and rests. Each rest saves two pictures of the same moment: the frame buffer as it is (what a person sees, stale pixels included) and a fresh full repaint from `Shell.Screenshot`. Inside the glass they must be identical. A difference of more than 8 levels is a stale pixel, which is what the grey squares, the band and the ghost dots are.

### What it showed

| Build | Rests with a difference inside the glass |
| --- | --- |
| `7d3789b` (the commit that carries the problem list of `TODO.md`), 30 rests, seed 20261212, animations off | 29 of 30, 69,497 px: grey squares behind icons, a band across the glass, ghosts. The artefacts reproduce in a real Shell 46, which fits the cause above. |
| `3f8423d` (the previous commit), the same 30 rests | 12 of 30, 4,767 px. Four were real stale halos (rests 4, 15, 17 and 25: 686, 901, 650 and 498 px); the others were pointer sprites and two rests at the Bin's edge (below). 246 paints of the blur boxes that the dock had not asked for. |
| this commit, the same 30 rests | 7 of 30, 375 px: five of pointer sprites and two at the Bin's edge. No stale halo. |
| this commit, seed 777, animations on | 6 of 30, 71 px, all pointer sprites (each looked at). Idle for 3 s afterwards: 0 frames. |

More runs on this commit, none with a stale pixel in the glass (what differs is the pointer's sprite):

- Overview three times, a window dragged across the dock and maximised again, **Background blur** switched off and on three times, the extension disabled and enabled three times with the pointer over an icon. Run with animations off and again with them on: 14 pairs, 0 differing px; after each step the stage drew no frame while idle; nothing of the dock was left after disabling and exactly one dock came back after enabling; no error in the log.
- Auto-hide with real animations (`reveal()` called as the pressure barrier calls it, hover, conceal, twelve times, same pointer path for `3f8423d` and for this commit): `3f8423d` left a grey square behind the Bin in cycle 5 (839 px, the artefact of `TODO.md`); this commit left 26 px (a pointer sprite) in the same cycle. 0 frames while the dock was hidden, 0 while it was revealed and idle, 0 afterwards. A reveal took 20 to 33 stage frames in the 900 ms watched (mean 23.9, against 21.5 for `3f8423d`); conceal and settle took fewer (38.3 against 42.7, over the nine cycles in which the dock was still revealed when the pointer left).
- A 40×40 actor at 3/255 opacity sliding across the glass, so that every frame is a partial paint: after it left, the glass of `3f8423d` kept a 5,112 px smear; this commit's glass matches a fresh repaint exactly (0 px).

### What 3f8423d left, and the repair

The fix of `3f8423d` repaints the blur boxes whole whenever the dock itself redraws. The rests above showed that this is not enough: another partial paint can arrive after the dock's last frame and meet the boxes. Clutter then paints them with a clip that does not cover them, and the blur reads the previous frame's pixels for the rest: a dark halo, with no redraw of the dock left to clean it. In the rig the extra paint came about 8 to 35 ms after the last frame, covering the hovered icon and its tooltip and arrow; what asks for it was not identified. A tooltip, the pointer, the on-screen display or an animation over the glass would do the same.

`src/lib/backdropRepair.ts` (new) corrects it where it happens instead of guarding against each cause:

- A `Clutter.Effect` (`StrayPaintEffect`, named `macos-dock-backdrop-watch`) sits in front of the blur on each box. Its `vfunc_paint_node` chains up first, then looks at the paint flags. Clutter sets `Clutter.EffectPaintFlags.ACTOR_DIRTY` only when a redraw was queued on that very actor since its last paint, and the dock queues one on every box in every frame it draws. A paint without the flag is one that nothing here asked for.
- On such a paint `BackdropRepair` connects one handler to the stage's `after-paint`, through `SignalManager`. When it runs it disconnects itself and calls `DockView.redrawBackdrop()`, which queues a whole-box redraw on every visible box. The next frame therefore paints them whole and dirty, and no repair follows it. The repair is queued after the paint, not inside it: from inside it also settled in the real Shell (about three more frames), but after the paint it is exactly one.
- The effect is added only while the blur is on and removed with it; `destroy()` removes the effects, drops a repair that is waiting and disconnects everything.
- Checked from the Mutter sources 45.0 to 50.0: `ClutterEffectClass` has `paint_node` in all of them, and the stage has `after-paint` in all of them. Run only on 46.0.

Offline: the stand-ins now model Clutter's dirty flags (`needs_redraw`, `is_dirty`), so four new lifecycle tests can tell a paint for the dock's own redraw from a stray paint, and ten new breaks (the boxes not watched, the watch behind the blur, the watch left on when the blur is off, the repair left connected on destroy, strays unnoticed, every paint taken for a stray, the repaint queued from inside the paint, the connection never ended, a waiting repaint not dropped on destroy, a second stray that re-waits) are all caught: 43 lifecycle tests, 42 of 42 breaks.

### Limits and what this does not show

- While something else keeps animating over the glass, the paint of a frame can show a partial blur on every other frame: it never builds up, and the frame after the animation ends is whole. In the overlay test the deviation peaked at 1,800 px and alternated with clean frames.
- Each stray paint costs one more frame, of the three blur boxes only.
- The rig's own artefacts (README in `tests/real-shell/`): this Shell paints the pointer into the frame, so the blur blurs it and old sprites can stay behind (reproduced without the extension); animations are off until `ANIM=1`; a pointer cannot press the edge barrier, so the edge sensor and the pressure barrier were not exercised.
- At the right edge of the Bin the reference page's `:hover` flips every frame while the pointer is 2 to 8 px inside it (measured in Chromium: about 47 of 150 frames at 8, 4 and 2 px inside; none at 12 px inside or beyond the edge), and the extension copies it exactly. Two rests of the first run sat there, and live and fresh showed different hover states. It is the reference's behaviour; it is left as it is.
- Not tried: GNOME 48.5 on X11 in VirtualBox (the VM), and GNOME 45, 47, 49 and 50.

### The running dots, in the real Shell (added 2026-12-15)

`scenario-dots.mjs` pins three small test apps (`dockapp.py`) and works through 21 states: nothing running; one, two, four, seven and eight apps running; a pinned app closed and opened again four times; an unpinned one closed and opened again; the overview; the extension disabled and enabled twice with the apps running; everything closed. After each state it checks the actors (one visible 5 px dot centred under the icon of each running app, none under the others), then looks for every dot in the frame buffer as it is and in a fresh repaint (`check_dots.py`, 129 dots), and compares the glass (`compare_pairs.py`).

| Build | States with a problem, of 21 |
| --- | --- |
| `6d943f1`, the commit before the one that added the problem list | 8. After a pinned app's window is closed and opened again its new dot is placed at the strip's top-left corner (0, 920) and nothing is painted under the icon (4 states: the app is running and has no dot). In the 4 states after that the actors report the dot 3 px away from where it belongs (838, 1060 instead of 841, 1063) and the pixels still show no dot under that icon (checked on the frames: the other icons have theirs). This is the symptom of the missing dots in the screenshots; `2b012b7` was written from reading the code, and this is the first time its cause has been seen in a real Shell. |
| `2b012b7`, the dots fix (a replaced dot kept the old actor's placement cache and was never placed; a native `St.Widget` replaced the Cairo drawing area) | 0 |
| `2041e93` | 0. 129 dots found in the pixels of both pictures; 0 differing px in the glass in 21 pairs, while the dock grew and shrank. |

The look of the dot (size, colour, position against the reference) is still for the VM; what the real Shell now shows is that the dots exist, are placed and survive closing, reopening, the overview and a restart of the extension.

### Retest on the VM, in addition to the list above

5. After hovering and resting on each icon over a white window, look at the glass for a dark halo or square that stays until the pointer moves again. The repair is meant to leave none.
6. `journalctl --user -b --no-pager | grep -E 'StrayPaintEffect|backdrop-watch|vfunc_paint_node|JS ERROR'` should show nothing from this extension. If the stage keeps drawing while nothing moves (high CPU at rest), turn **Background blur** off and report it.

## GNOME 48 on X11 — 2026-12-15

### What the VM could have been running

Reviewed the four incoming dock changes in order. `7d3789b` added the VM report. `3f8423d` changed the blur regions, window damage handling and mapped timeline. `2041e93` repaired partial paints after unrelated stage damage and introduced the Shell harness. `268e04b` added the running-dot scenario and results. The last change was a test and documentation change.

The Arch installer at `ae1fc17` still lacked both `backdropDamage.js` and `backdropRepair.js`. The earlier sync covered the earlier fixes only. The frozen 2025-09-21 Arch desktop uses GNOME 48 on X11. Its extension installation stage copies a separate snapshot and compiles schemas. Pulling the dock source alone cannot update that snapshot or the active session. Keep the installer's GNOME 48 metadata. See [the single-extension update](INSTALLATION.md#arch-linux-with-archricepack-gnome-48-on-x11).

### Reproduced and changed

- In a session without a GVfs trash monitor, the incoming dock failed to enable with `Operation not supported`. The Bin now warns and keeps its default icon. Toggling it back on retries monitoring. Cancelled or superseded count requests cannot overwrite the current count. This was a separate failure from the earlier missing settings schema.
- During Shell shutdown, queued app changes and window redraws reached disposed actors. The extension now disconnects when the Shell UI group is destroyed. Concealing the dock also stops window damage listeners once the slide completes.
- X11 included the whole 160 px drawing strip in Shell's input region. At (40, 1020) on a 1920×1080 display the pointer missed the editor beside the dock. With an input region sized to the visible dock, the editor received the click. The drawing strip and optional strut stay out of the input region.
- An absolute pointer could reach the edge without triggering pressure. X11 without Ubuntu Dock settings now uses 250 ms dwell. Three real pointer approaches revealed the dock, hovered an icon and concealed it on departure. Holding at (1400, 1079) stayed open across ten samples over about four seconds without repeated slides. No controller reveal call was needed. Ubuntu Dock's pressure choice is retained where available.
- The Bin's right margin moved its own hover target away from a stationary pointer. Holding that padding hover until real motion deliberately differs from the reference. Reordering favourites also recalculates the focus table for the new item under the pointer.

### Verification

Ran GNOME Shell and Mutter 48.7 from Debian on Xvfb with software rendering, a private D-Bus session and isolated settings. Adapted the Wayland harness locally for X11 with xdotool motion, X root-window captures and the installed GTK test apps. The checked-in launcher remains a Wayland launcher. The installer JavaScript, stylesheet and logo were exercised directly. The only subsequent schema edit copied an XML comment.

| Check | Result |
| --- | --- |
| `scenario-dots.mjs` and `check_dots.py`, 1920×1080 | 21 states including up to eight apps, 129 dots checked in pixels, zero failures. All 21 glass comparisons passed at threshold 8. |
| `scenario-flows.mjs`, animations on | All 14 glass comparisons passed at threshold 8 through overview, window movement, maximize, blur changes and three disable/enable cycles. Each disable left zero dock actors. The final two seconds had zero stage frames. |
| Hover, 1280×768 | Show Apps, a test launcher named Visual Studio Code and Bin, each over white and #21252e, blur on and off. All 12 X root captures matched exactly across the bottom 170 rows before and after a full stage redraw, including the tooltip and pointer location. The launcher used a generic themed icon. |
| Stationary Bin pointer | At each inset from 2 through 8 px the label remained visible and the ticker stopped by the 2.2 s sample. |
| Preferences | A separate GTK/Adwaita smoke test created all six switches and toggled the blur setting off and on. The isolated process warned about its session bus. |
| Build and regression | `make test` passed 11 moving recordings, 16 settled states and 50 lifecycle tests. `node tests/mutate.mjs` caught 42/42 changes. Lint, strict schema compilation, staged install, zip build and the installer's optional settings test passed. The staged install matched the installer except for metadata and the generated schema cache. |

The first hover comparison used an X root capture and a Shell screenshot. Eight pairs differed by one 43-pixel row on a test icon, including with blur off. To isolate the capture method, repeat each hover, wait 1.15 s, capture the X root, call `global.stage.queue_redraw()`, wait 400 ms and capture the X root again. Identical RGB pixels in all 12 pairs show no persistent change on the X display under those conditions. Settled frames cannot exclude brief artefacts while another animation crosses the glass.

The isolated Shell logged missing desktop services and the expected trash warning. The final X11 runs showed no dock JS errors, disposed actors or detached timeline warnings. This setup cannot establish the appearance of the actual MacTahoe icons, fonts, VirtualBox driver, GNOME 48.5 guest, or Ubuntu pressure behavior. The [current checklist](TODO.md#outstanding-dock-work) covers those gaps.
