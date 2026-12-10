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
- The blur still consists of three rectangular sibling actors. That is a plausible source of the visible band and seams, not a demonstrated cause of every icon square. GNOME's documented `Shell.BlurEffect` background mode samples the pixels beneath an actor; its public properties do not expose rounded clipping. See [GNOME's BlurEffect reference](https://gnome.pages.gitlab.gnome.org/gnome-shell/shell/class.BlurEffect.html). A rendering change needs a VM comparison rather than an untested mask or shader.

## Focused Arch VM retest

1. Pull `archRicePack/main` after the installer snapshot is published and run its documented `./install-rice.sh --user-session` in the GNOME X11 desktop, or install only its `configs/extensions/arch-style-dock@ib-hussain` copy using the repository's extension stage. Confirm `gnome-extensions info arch-style-dock@ib-hussain` points to the local copy. Log out and back in before testing the updated JavaScript.
2. Maximize a white window. Capture the same hover positions twice with **Background blur** on and off, then repeat over a dark window. Include the full dock and a close view of a VS Code tooltip, round corner, and icon backdrop.
3. Open, close and reopen pinned Files, Ptyxis and VS Code, then add unpinned apps until seven are open. Check that each running icon has one dot before and after overview transitions.
4. Capture `gnome-shell --version`, `echo "$XDG_SESSION_TYPE"`, `gnome-extensions info arch-style-dock@ib-hussain`, and the guest-local output of `journalctl --user -b --no-pager | grep -E 'macos-dock|detached actors|parse family|Settings schema'`. Compare the guest clock to the screenshot filenames.

## Verification already completed locally

`make test` passed 11 moving-reference recordings, 16 settled states and 32 Shell lifecycle checks, including dot stop/start and detached timeline cases. `npm run lint`, `git diff --check`, and the installer `node tests/optional-settings.mjs` passed. The root runtime and the `archRicePack` snapshot were copied from the same TypeScript build. These checks do not render GNOME on the VirtualBox GPU, so the visual items in `TODO.md` remain open.
