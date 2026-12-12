# Dock investigation: open evidence and retest

Updated 2026-12-10 (Pakistan time). The current test target is Arch Linux with GNOME Shell/Mutter 48.5 on X11 in VirtualBox (VMware SVGA II, MacTahoe-Dark-blue theme). The evidence is in `PRESENT_LOGS.txt` and 29 files under `screenshots-of-implementation/`.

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

Everything here was worked out from the screenshots, the journal and the GNOME 48.5 sources of Mutter (`clutter-actor.c`, `clutter-timeline.c`) and GNOME Shell (`shell-blur-effect.c`); none of it has run in a GNOME Shell. The checks in the last list below are the offline ones.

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
