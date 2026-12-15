# Tests

Everything here runs on plain Node (22 or later). It needs no GNOME Shell, no display and no browser.

```bash
npm run build        # the tests run the built extension in dist/
node tests/run.mjs   # or: npm test, make test (which also builds)
```

`run.mjs` runs the three checks below, prints one line for each, and exits with 1 if any of them fails.

## 1. The model against the page

`src/lib/model` holds all of the dock's arithmetic: the boxes, the hover margins, the magnification, the CSS transitions
and what is under the pointer. It is plain TypeScript with no GNOME imports, so it can be run next to the page it copies.

The page, `production-mockup.html`, was run in headless Chromium (1920×1080, device pixel ratio 1) and recorded:

| Recording | What it holds |
| --- | --- |
| `fixtures/dyn-*.json.gz` (11) | A scripted pointer path (enter, hold and leave; hop to the next icon; a slow and a fast sweep across the whole dock; the Bin; the dot; the dead bands around the icons; parking on the bottom strip). For every animation frame: computed margins, transforms, rectangles and `:hover` flags of all 15 items, the DOM events, and the CSS transition objects Chromium created (start times, keyframes, durations). |
| `fixtures/settled.json.gz` | The page at rest and with the pointer parked on each of the 15 items, once everything has stopped moving: every computed value, and which element is topmost at each of 137 280 points around the dock. |

`replay.mjs` gives the model each recording's pointer events, frame by frame, and compares every box, margin and scale with
what Chromium computed. `settled.mjs` compares the settled geometry and the hit map. The tolerances are 0.02 px for margins,
0.17 px for rectangles and 0.001 for scales. Chromium lays out on a grid of 1/64 px, which accounts for all of the remaining
difference. Every `:hover` flag has to agree, and every one of the 16 × 137 280 hit-map points has to name the same element.

```bash
node tests/replay.mjs tests/fixtures/dyn-*.json.gz [--verbose]
node tests/settled.mjs tests/fixtures/settled.json.gz [--verbose]
```

## 2. The extension against stand-ins for GNOME Shell

`lifecycle.mjs` runs the built `dist/` code with stand-ins for `gi://…` and `resource:///org/gnome/shell/…` in
`mock-shell/`. The stand-ins are strict: touching a destroyed actor throws, so does reading an unknown settings key, and an
import that has no stand-in is an error. It checks that

- enabling puts the dock on the screen and disabling takes all of it away (no handler, source, actor, timeline, file
  monitor, menu or chrome is left; this is repeated three times), also while a menu is open and a rebuild is queued;
- Show Apps uses the packaged logo as the first icon, responds to a custom image path, and running icons retain their dots;
- the same root is transferred to the overview while the built-in dash is hidden, then returned to desktop chrome;
- X11 input tracks the visible dock, an absolute pointer can reveal it without pressure, and waiting off-centre at the edge keeps it open. Concealed docks stop watching window damage.
- Shell shutdown disconnects the dock before actors disappear. An unavailable trash monitor leaves the Bin in place.
- Reordering favourites transfers magnification under a stationary pointer. The Bin settles when its own margin moves its padding away.
- edge reveal starts with the dock below the output, cancels an obsolete concealment timer and removes it on disable;
- Ubuntu Dock's pressure threshold and timing drive the bottom work-area barrier; the 20px gap does not repeatedly hide and reveal the dock; the barrier is released and re-armed with the slide; the fallback sensor dwells when pressure is disabled;
- the smooth zoom keeps icon boxes apart and clears the dots during sweeps at 30, 60 and 120 Hz. Live settings, changing favourites and monitor changes preserve hit targets.
- the rounded glass and tooltip clip the framebuffer and restore its clip stack. The fallback uses three non-overlapping boxes. Visible backdrops repaint in full on dock frames and on relevant window changes. Unrelated windows, a hidden dock and disabled blur need no repaint.
- the frame ticker runs only while the dock is mapped and picks up again by itself, and the pointer-crossing events that the shell sends to the dock's children as it takes the dock off the stage leave no timeline playing (the stand-ins log Mutter's "Timelines with detached actors are not supported" warning, and any such warning fails a test);
- a paint of a blur box that the dock did not ask for (the stand-ins model Clutter's dirty flags) is caught by the effect in front of the blur, and the boxes are repainted whole once, right after that paint; the dock's own frames are never taken for strays; the effect is there only while the blur is on; a repaint that is waiting when the blur is turned off or the dock is disabled leaves nothing behind;
- nothing polls: with nothing to animate, no frame is asked for and nothing is scheduled;
- under hover, the actors show what a second, independent model computes from the same pointer and the same times, frame
  by frame, and the frames stop when the dock has settled; hiding the dock stops them at once;
- clicks, middle clicks, menus, the Bin, settings, monitor and scale changes, the preferences window, and that the schema,
  the preferences, the stylesheet and the code agree on their keys and classes.

`mutate.mjs` checks that these tests can fail. It breaks a copy of the build in 50 known ways, one at a time (a signal that
is not disconnected, a timer that is not removed, a menu that is not destroyed, a box one pixel off, …) and expects the
lifecycle tests to notice every one.

```bash
node tests/mutate.mjs
```

What this does not show: whether the overview parenting and edge sensor work in an actual GNOME Shell 45–50 session,
whether the blur is clipped at the rounded corners, or what the compositor paints. The stand-ins model only as much of
Clutter as the tests need (a destroyed actor throws; a redraw queued on an actor marks it and its parents dirty, a child
of a dirty actor is not dirty). The picture must be judged on a running desktop.

## 3. The extension in a real Shell (optional)

`real-shell/` runs the built extension in a headless GNOME Shell 46 with a virtual pointer and compares, inside the
glass, the frame buffer as it is with a fresh full repaint. It reproduces the grey squares, the band and the ghost dots
with the build of `7d3789b` and showed that `3f8423d` still left stale halos, which `src/lib/backdropRepair.ts` removes.
It also runs the running dots through real windows (`scenario-dots.mjs`: up to eight apps, a pinned app closed and opened
again, the overview, the extension disabled and enabled) and found the missing dots of the screenshots in `6d943f1`.
These optional scenarios need a Shell. See [the X11 comparison](../.agents/MEMORY.md#pear-dock-comparison) for the separate 48.7 runs with an adapted launcher. Its README has the commands, the scenarios and
the artefacts of the rig itself (the software pointer, animations off by default, no edge barrier).

## Recording the page again

`reference/record.cjs` makes the recordings. It is not needed to run the tests, and it needs Playwright:

```bash
npm install --no-save playwright && npx playwright install chromium
node tests/reference/record.cjs --html path/to/production-mockup.html --out /tmp/recordings
node tests/replay.mjs /tmp/recordings/dyn-*.json
node tests/settled.mjs /tmp/recordings/settled.json
```

The page's pictures are replaced by generated squares while recording, so nothing is fetched from the network. If the
page's CSS or script changes, the replay shows what no longer matches.

A fresh recording can differ from the shipped ones by one frame at one moment. When this was written, a re-recording passed
10 of 11 paths and all 16 settled states; in the fast sweep, a hover that started and was interrupted on the very next
frame was answered by Chromium differently from the shipped recording: a margin 0.9 px off for one frame, and a container
1.8 px wider for that frame. Chromium decides that case by whether the pointer event reaches the page before or after its
animation clock ticks, and a recording does not show which. The model takes one of the two answers; neither is an error in
the arithmetic.
