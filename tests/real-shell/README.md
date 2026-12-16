# The extension in a real GNOME Shell, headless

The offline suite in `tests/` runs the extension against stand-ins, so it cannot say what the compositor paints. This
folder runs it inside a real `gnome-shell --wayland --headless` with a virtual 1920×1080 monitor, drives a virtual
pointer, and compares two pictures of the same moment:

- `liveShot`: a copy of the view's frame buffer exactly as it is, stale pixels and all. This is what a person sees.
- `shot`: `Shell.Screenshot`, which repaints everything from scratch.

Inside the dock's glass the two must be the same picture. A difference is a stale pixel: the grey squares behind
icons, the band across the glass and the blurred ghost dots in [the investigation](../../.agents/MEMORY.md#regression-history) are exactly that, and this rig reproduces them
with the build of `7d3789b` (29 of 30 settled states differ).

Written for and run on GNOME Shell 46.0 (Mutter 46.2) with software GL. It has not been run on the VM's GNOME 48.5 on
X11, and the harness code uses calls that may differ in other Shell versions. The offline suite does not depend on it.

## Needs

`gnome-shell` (with its `--headless` mode), `dbus-launch` (package `dbus-x11`), `glib-compile-schemas`, `gnome-text-editor`
and `gnome-calculator` (the scenarios open them as windows behind the dock), and `python3` with `numpy` and `Pillow` for the
comparisons. `scenario-dots.mjs` also needs `/usr/bin/python3.12` with PyGObject and GTK 4, for its test windows
(`dockapp.py`). Everything is started under a private D-Bus session and a private `XDG_RUNTIME_DIR`; `stop-shell.sh` ends
only the processes that carry that directory, and nothing else on the machine.

## Running

```bash
# 1. the build to try, copied from the tracked runtime files (or from an older commit)
tests/real-shell/stage-extension.sh . /tmp/dock-new
tests/real-shell/stage-extension.sh 7d3789b /tmp/dock-old

# 2. a scenario: run.sh <name> <staged build or ""> <scenario> [timeout s]; seeded, so the same path every time
SEED=777 CYCLES=30 ANIM=1 tests/real-shell/run.sh new /tmp/dock-new scenario-settle.mjs 600
SEED=777 CYCLES=30 ANIM=1 tests/real-shell/run.sh old /tmp/dock-old scenario-settle.mjs 600

# 3. what differs inside the glass (live against fresh), with a picture of each difference
python3 tests/real-shell/compare_pairs.py /tmp/dock-real-shell/out-new 8 /tmp/dock-real-shell/out-new/diffs

# 4. the running dots: the log lists each state (OK or FAIL); check_dots.py then looks for every dot in the pictures
ANIM=1 tests/real-shell/run.sh dots /tmp/dock-new scenario-dots.mjs 900
python3 tests/real-shell/check_dots.py /tmp/dock-real-shell/out-dots
python3 tests/real-shell/compare_pairs.py /tmp/dock-real-shell/out-dots 8
```

The runtime directory under `$REAL_SHELL_WORK` holds the Shell's Wayland socket, whose path may not exceed 107 characters:
keep the work directory and the run name short (`start-shell.sh` stops with a message if they are not).

Everything the Shell writes is under `$REAL_SHELL_WORK` (default `/tmp/dock-real-shell`), in `out-<name>/`: `shell.log`
and the PNGs. Environment: `AUTOHIDE`, `RESERVE`, `BLUR` set the dock's settings (default false, false, true); `ANIM=1`
switches the Shell's animations on (see below); `SEED`, `CYCLES`, `DURATION` belong to the scenarios.

## Scenarios

| Scenario | What it does | How to read it |
| --- | --- | --- |
| `scenario-settle.mjs` | Seeded random pointer paths over the dock (slow and fast sweeps, hops between icons, arrivals from the edge, the Bin), each ending in a rest; saves `pair-N-live/fresh`. Counts the stage's frames while idle. | `compare_pairs.py <out>`; the idle counts in the log must be 0 after the last hover. |
| `scenario-flows.mjs` | The overview three times, a window dragged across the dock and maximised again, the blur setting switched off and on three times, the extension disabled and enabled three times with the pointer over an icon. | `compare_pairs.py`; the log lists the effects on a blur box, the number of docks left after disabling (0) and the idle frames after each step (0). |
| `scenario-overlay.mjs` | A nearly invisible 40×40 actor slides across the glass, so that every frame is a partial paint the dock did not ask for; the glass is saved after every frame. | `frames_deviation.py <out> <baseline frames>`; and `final-live.png` against `final-fresh.png`. |
| `scenario-autohide.mjs` | Needs `AUTOHIDE=true`. Reveals the dock (by calling the controller's `reveal()`, which is what the pressure barrier does), hovers it, lets it conceal itself, twelve times. | `compare_pairs.py` for the revealed states, `compare_hidden.py` for the concealed ones; the log counts idle frames hidden and revealed (0). |
| `scenario-dots.mjs` | The running dots: three small test apps are pinned, up to eight run at once, a pinned app is closed and opened four times, an unpinned one closed and opened, then the overview, then the extension disabled and enabled twice with the apps running (21 states). | `check_dots.py <out>` (the actors' checks and each dot looked for in the live and the fresh picture) and `compare_pairs.py` (the glass, whose box changes with the number of icons). |
| `scenario-glass.mjs` | Five temporary launchers, three backgrounds and four pointer stops per zoom mode. | [Rounded glass](#rounded-glass) checks for both missing blur and spill outside the arcs. |
| `scenario-cursor.mjs` | Control, no extension: the same pointer moves over the editor window. | Shows the rig's own pointer artefact (below). |

## What the rig itself does to the picture

- **The pointer is painted into the frame.** This Shell draws a software cursor into the frame buffer, so the blur blurs
  it, and a sprite of an earlier position can stay behind (a 132-pixel I-beam over the editor window, a piece of arrow at
  the bottom edge). `scenario-cursor.mjs` reproduces the ghosts without the extension. On X11 the server draws the pointer
  outside the frame. `compare_pairs.py` leaves a box around the pointer out; what is left is checked by eye (`diffs/`).
  Hiding the pointer with `Meta.CursorTracker.set_pointer_visible(false)` was tried and does not help.
- **Animations are off** in this Shell until something calls `St.Settings.get().uninhibit_animations()` once; `ANIM=1`
  does it. Without it `ease()` jumps, so the dock's slide and the overview have no frames in between.
- **A pointer cannot press the edge barrier** here (absolute virtual motion, no pressure), so the auto-hide scenario calls
  `reveal()` on the controller itself. The edge sensor and the pressure barrier are therefore not exercised.
- **The Bin's right edge** can flicker in the Chromium reference at 2–8 px inside the padding. The dock deliberately
  holds that hover while the pointer is still. Check that the ticker settles there and moving away dismisses the label.
- The GNOME 48 X11 results in [the project memory](../../.agents/MEMORY.md) used local adaptations of these scripts.
  The supplied launcher still targets the headless Wayland setup described above.
- Software GL and a virtual monitor's frame clock, not the VM's VirtualBox graphics: how long things take is not the VM's.

## Rounded glass

Stage the build as above. Use a 1× monitor with blur on, auto-hide off and an isolated settings directory. This scenario installs five temporary desktop entries in the test home and changes its favourites. Set `DOCK_THEME_CSS` to an absolute Shell stylesheet path and `DOCK_ICON_THEME` to an installed icon theme name to match a guest.

```sh
ANIM=1 tests/real-shell/run.sh glass /tmp/dock-new scenario-glass.mjs 240
python3 tests/real-shell/check_glass.py /tmp/dock-real-shell/out-glass
python3 tests/real-shell/compare_pairs.py /tmp/dock-real-shell/out-glass 8
```

For a current build with Pango 1.56 or later, add `DOCK_CHECK_FONTS=1` to the scenario command in a clean session without San Francisco Display installed. The test reads the actual text run for the Visual Studio Code tooltip in each zoom mode and resolves the bold face separately. A silent substitution fails the test. Leave this off for older builds or when testing fallback.

The scenario checks the tooltip and waits for magnification to settle before each live capture. It requests a stage redraw and uses the same capture method for the second picture. Each mode produces twelve pairs across stripes, white and dark backgrounds. Builds without the new setting run the first mode only.

`check_glass.py` tests for soft stripes inside the top corners and untouched pixels outside all four arcs. It should detect the sharp stripes in the older three-box rendering. Run this check on Mutter with `Mtk.Region`. Add `--exact` for cursor-free X11 captures to compare all pixels in the bottom 170 rows, including the tooltip. The Wayland launcher can include the software pointer. See [the comparison and test environment](../../.agents/MEMORY.md#pear-dock-comparison).
