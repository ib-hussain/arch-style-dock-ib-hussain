#!/usr/bin/env python3
"""Check scenario-glass at 1x with blur enabled on a Shell with Mtk.Region.

Run check_glass.py <out-dir> [--exact]. Use --exact only for captures without
a software pointer in the framebuffer, e.g. X11 root window captures.
"""
import argparse
from pathlib import Path
import re

import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("out", type=Path)
parser.add_argument("--exact", action="store_true")
args = parser.parse_args()
log = (args.out / "shell.log").read_text(errors="replace")
pairs = re.findall(r"pair (\d+) kind=0 pointer=-?\d+,-?\d+ box=([\d,]+) (\S+) smooth=(\w+) (.+)", log)
if "scenario complete" not in log or len(pairs) not in (12, 24):
    parser.error("expected a complete 12 or 24 pair glass scenario")


def read_frame(index, kind):
    with Image.open(args.out / f"pair-{index}-{kind}.png") as image:
        return np.asarray(image.convert("RGB"))


failures = []
checked = 0
for i, box, background, smooth, label in pairs:
    live = read_frame(i, "live")
    fresh = read_frame(i, "fresh")
    if args.exact and not np.array_equal(live[-170:], fresh[-170:]):
        failures.append(f"pair {i} changed after a full redraw")
    if background != "stripes" or label.strip() != "none":
        continue

    x, y, w, h = map(int, box.split(","))
    if h != 68 or live.shape[0] - y != 80:
        parser.error("expected the 1x desktop layout")
    for kind, frame in (("live", live), ("fresh", fresh)):
        # Six pixels of cream alternate with six of navy. The red channel
        # spans 206 levels outside, and 154 under the old unblurred tint.
        # Sample inside the two 16 px corners, clear of the logo and Bin.
        red = frame[y:y+h, x:x+w, 0]
        ranges = [int(np.ptp(side[11:15, 5:16])) for side in (red, red[:, ::-1])]
        print(f"pair {i} {kind} smooth={smooth} corner ranges {ranges}")
        if max(ranges) > 60:
            failures.append(f"pair {i} {kind} has sharp stripes inside the glass")
        # A plain rectangular blur would also smooth the inside. Require the
        # background just outside all four arcs to remain unchanged.
        control = frame[y-2, x:x+w, 0]
        for edge in (slice(0, 3), slice(-3, None)):
            if np.any(red[[0, 1, -2, -1], edge] != control[edge]):
                failures.append(f"pair {i} {kind} painted outside a rounded corner")
    checked += 1

if checked != len(pairs) // 12:
    failures.append("missing striped resting state")
if failures:
    raise SystemExit("\n".join(failures))
print(f"Passed {len(pairs)} pairs, exact redraw comparison {args.exact}")
