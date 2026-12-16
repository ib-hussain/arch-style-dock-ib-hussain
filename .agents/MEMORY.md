# Arch-MacOS Dock project memory

Last reviewed 16 December 2026. **3.0.0** is Ibrahim Hussain’s first stable release. The user-facing version is `3.0.0` and the GNOME integer build is `20`. The UUID remains `arch-style-dock@ib-hussain`. Keep the GSettings ID `org.gnome.shell.extensions.arch-style-dock` and its existing path to preserve upgrades.

## Design decisions

The target is a macOS-style desktop with an Arch app-grid button at the far left. Preserve favourites in GNOME order, unpinned running apps in first-seen order and the Bin after the divider. The overview reuses the dock. GNOME still handles desktop keyboard shortcuts. The default original magnification was explicitly approved. Smooth magnification is optional.

The reference has a 60 px dock, 50 px icon slots, 16 px glass corners, 20 px bottom clearance and 5 px running dots. The centre of an icon, its tooltip, click target and dot must agree through animation. The [architecture](ARCHITECTURE.md) explains ownership. The [developer guide](DEVELOPMENT.md) lists checks.

The main extension descended from [vinnytherobot/MacOSDock](https://github.com/vinnytherobot/MacOSDock) and uses its own rendering and lifecycle model. Preserve [the MIT notice](../LICENSE.MacOSDock) and the [project licence](../LICENSE). Both development branches were retired on 16 December 2026. The general backend (`codex/general-dock-backend`, `867645d`) reached `main`. The separate Ubuntu experiment (`codex/ubuntu-dock-native`, `06c5a16`) used `arch-native-dock@ib-hussain` and stayed separate. Start future branches from `main`. The frozen Arch installer uses its own GNOME 48-only copy. See [snapshot sync](SKILLS.md#keep-the-arch-installer-aligned).

## Arch VM acceptance

The maintainer marked four groups complete in [8c366b4](https://github.com/ib-hussain/arch-style-dock-ib-hussain/commit/8c366b4). The guest ran GNOME Shell 48.5, Mutter X11, GNOME Classic and MacTahoe-Dark-blue in VirtualBox with a VMware SVGA II adapter. See [the VM screenshot](../media/arch-x11.png).

- [x] Blur on and off over white, dark and busy windows, including tooltip shape, corners, transient squares and ghost dots.
- [x] Both zoom modes, stationary Bin, hover targeting and the sliding backdrop.
- [x] Reopened pinned apps alongside unpinned apps, running indicators, launcher order and overview.
- [x] Edge reveal, off-centre dwell, concealment, adjacent window input, fullscreen, overview, toggles and logout.

[be86391](https://github.com/ib-hussain/arch-style-dock-ib-hussain/commit/be86391) pruned older assets and adjusted the HTML references. Neither acceptance commit changed the running JavaScript. The VM status output identified the previous runtime as active at build 17. It did not run the later packaged 3.0.0 build. The [remaining checks](../TODO.md) distinguish guest validation from the release tests.

## Journal findings

The [16 December log](https://github.com/ib-hussain/arch-style-dock-ib-hussain/blob/8c366b4/PRESENT_LOGS.txt) contains overlapping extracts. Times below are guest journal times.

| Time | Observation and response |
| --- | --- |
| 01:47:47 and 02:41:25 | Shell tried to load checkouts named `arch-style-dock-ib-hussain` and `arch-repo`. Their names do not match the manifest. Keep source under `~/src` and only the installed UUID directory under extensions. The actual installation reported **ACTIVE**. |
| 02:35:45 | One timestamped 1000 ms dock timeline warning appears before the 02:41:19 restart. The short journal repeats it. The release checks both the mapped flag and an attached stage before starting a timeline. A regression test simulates a stale mapped flag. The log does not establish which call triggered the original warning. |
| After the restart | No later detached dock warning, missing Ubuntu schema crash or dock JavaScript exception appeared in the supplied excerpt. Update checks for rice-top-bar, unavailable search providers, wallpaper decoding and the MacTahoe length warning are separate diagnostics. |

The transcript tried an installer path from the dock checkout, then ran `make install` successfully. Use the [correct installation path](INSTALLATION.md) for the checkout in hand. Keep future raw desktop logs local. The [previous investigation](https://github.com/ib-hussain/arch-style-dock-ib-hussain/blob/be86391/WORKLOG.md) preserves the detailed measurements, source analysis and test commands. [Earlier screenshots](https://github.com/ib-hussain/arch-style-dock-ib-hussain/tree/main/media/screenshots) retain their host filenames. Some December 10 filenames were five hours ahead of the guest.

## Regression history

| Change | What to preserve |
| --- | --- |
| Optional schema and startup | Arch does not require Ubuntu Dock. Test for an external schema and its keys first. An absent trash backend leaves the Bin available. |
| `3f8423d` and `2041e93` | Partial framebuffer damage fed stale icons back into the blur. Redraw the whole backdrop when windows change and repair a stray paint once after the stage paints. Avoid idle polling. |
| `268e04b` | A recreated running dot could keep the old placement cache and never receive a size. Invalidate placement on recreation and track window-backed running apps. |
| `9f49559` | X11 needs a separate input region and a dwell fallback for absolute VM pointers. Stop monitoring concealed windows, settle the Bin padding, tolerate missing services and shut down before Shell destroys chrome. |
| `867645d` | Rounded clips eliminate sharp regions inside the glass. The tooltip has its own clipped arrow. A stationary pointer near the bottom of the Bin no longer restarts the original motion. |

## Pear Dock comparison

[The Pear Dock source](https://github.com/pearOS-archlinux/pkgbuilds/tree/8bb2a285673e15d907825b0c79d14b074e52ebcb/pearos-dock) targets Plasma. Its rounded KWin region and Gaussian hover curve informed the GNOME design. The dock has no KDE dependency. Smooth zoom uses resting centres, 200 ms entry, a 1.5× peak and a fixed baseline. The original reference allows up to 7.5 px of icon overlap in the eight-slot sweep. Smooth mode kept icons apart and clear of the dots. The Bin fix reduced unsettled positions at y = 745 from 56 to zero.

The striped background exposes a change that a repaint comparison alone cannot detect. Upper corner red-channel ranges fell from 154 at each end to 15 and 16 levels, with the background outside all four arcs unchanged.

| Original | Rounded glass | Optional smooth zoom |
| --- | --- | --- |
| ![Stripes inside corners and tooltip](../media/pear-before.png) | ![Rounded blur and label](../media/pear-rounded.png) | ![Zoomed icons with extra room](../media/pear-smooth.png) |

## 3.0.0 validation

- The build, strict schema check, lint, 11 dynamic recordings, 16 settled states, 55 lifecycle checks and 50 mutation checks passed. A test covers a hidden actor that still belongs to the stage and another covers a detached actor that still reports mapped.
- GNOME’s installer accepted the 20-file ZIP and a forced upgrade with the cache and data directories on one filesystem. The first isolated attempt put them on separate filesystems. [Troubleshooting](INSTALLATION.md#troubleshooting) includes the workaround.
- The installed ZIP ran under GNOME Shell and Mutter 48.7 on Xvfb, using software GL and a private D-Bus session. The MacTahoe and Papirus-Dark glass test used temporary launchers. All 24 pairs matched across the bottom 170 rows exactly. Fourteen overview, window and toggle comparisons passed at threshold 8. Three disables left zero dock actors. Three edge approaches and the off-centre hold passed. All seven GTK switches appeared and the smooth setting toggled in both directions.
- The matching Arch installer runtime showed all 129 expected dots in 21 states with up to eight GTK test applications. All 21 glass comparisons passed. No detached timeline warning or dock JavaScript exception appeared in these runs. The isolated session lacked a trash monitor and some desktop services. The preferences process warned about D-Bus and the theme produced a CSS length warning.
- The original 3.0.0 ZIP used an installed font or the desktop fallback. The [current build](#tooltip-fonts-after-300) stages two faces.

## Ubuntu GNOME 50.1 startup

The [16 December Ubuntu transcript](https://github.com/ib-hussain/arch-style-dock-ib-hussain/blob/84fd852/PRESENT_LOGS.txt) shows two stages. The running Shell first failed to discover the new installation. After login the extension loaded but Shell rejected `affectsInputRegion` in `addChrome` at 04:38:27. The journal filters repeat the same failure. With the option removed and a fresh session the maintainer recorded `ACTIVE` on Wayland.

Commit `5e610a0` omitted the option everywhere. Shell 48 on X11 still includes the full rectangle in its input region by default, so exclude the strip and strut there, including when returning from overview. Leave the edge and dock sensors interactive. On Wayland omit the property entirely. Ubuntu pressure and motion still need the [desktop checks](../TODO.md).

## Tooltip fonts after 3.0.0

Commit `84fd852` supplied two WOFF files. Font metadata identifies file 2 as Regular (400) and file 1 as Bold (700). File 2 matches the earlier regular WOFF byte for byte. Both retain the Apple Watch restriction in name record 13. The [font notice](../assets/LICENSE) separates those terms from the maintainer’s original contributions. Linux packaging does not grant additional rights.

In a clean session Pango 1.56.3 accepted both WOFF paths but rendered Noto Sans. The build now unpacks TrueType at staging time. An independent FontTools comparison found the same 20 tables per face, allowing only the rebuilt file checksum adjustment. The HTML examples use the original WOFFs.

The 23-file ZIP passed a clean GNOME install and forced upgrade. On GNOME 48.7 X11 under Xvfb with MacTahoe and Papirus-Dark, the actual Visual Studio Code text run used San Francisco Display in both modes. Pango resolved the bold face too. All 24 glass pairs matched on redraw and 14 overview, window and toggle comparisons passed. Three disables left zero dock actors. The edge dwell, hide and desktop click beside the dock ran in a separate session. The offline suite passed 11 motion recordings, 16 settled states, 57 lifecycle tests and 53 injected defects.
