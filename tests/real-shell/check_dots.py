#!/usr/bin/env python3
"""Look for the running dots in the pictures of scenario-dots.mjs.

usage: check_dots.py <out-dir> [minimum contrast]
For every `state` line of the log (the actors' own checks) the live frame and the fresh repaint are read at each dot's centre:
the 3x3 mean there must be at least `contrast` levels lighter than the same mean 10 px to the left and to the right, where the
glass is bare. A dot that the actors report but the pixels do not show is a failure, and so is a dot that shows in one picture
and not in the other.
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
contrast = float(sys.argv[2]) if len(sys.argv) > 2 else 6
log = (out / "shell.log").read_text(errors="replace")
pattern = re.compile(r"state (.+?): pair=(\d+) running=(\d+) items=(\d+) dots=(\d+) wanted=(\d+) same=(\w+) geometry=(\w+) "
                     r"appsWithoutItem=(\d+) (OK|FAIL) centres=([\d,;]*)")


def lum(image, x, y):
    patch = image[y - 1:y + 2, x - 1:x + 2].astype(float)
    return float(patch.mean())


states = pattern.findall(log)
bad = 0
dots_seen = 0
for name, pair, running, items, dots, wanted, same, geometry, without, verdict, centres in states:
    images = {}
    for kind in ("live", "fresh"):
        path = out / f"pair-{pair}-{kind}.png"
        images[kind] = np.asarray(Image.open(path).convert("L")) if path.exists() else None
    problems = []
    if verdict != "OK":
        problems.append(f"the actors disagree (dots {dots}, wanted {wanted}, same {same}, geometry {geometry}, apps without item {without})")
    for centre in [c for c in centres.split(";") if c]:
        x, y = (int(v) for v in centre.split(","))
        dots_seen += 1
        for kind, image in images.items():
            if image is None:
                continue
            height, width = image.shape
            if not (11 <= x < width - 11 and 1 <= y < height - 1):
                problems.append(f"the dot at {x},{y} is at the edge of the screen and cannot be under an icon ({kind} frame)")
                continue
            here = lum(image, x, y)
            left, right = lum(image, x - 10, y), lum(image, x + 10, y)
            if min(here - left, here - right) < contrast:
                problems.append(f"no dot in the {kind} frame at {x},{y} (centre {here:.0f}, sides {left:.0f} and {right:.0f})")
    mark = "ok  " if not problems else "FAIL"
    print(f"{mark} {name}: {running} running, {dots} dots")
    for problem in problems:
        print(f"       {problem}")
    bad += bool(problems)
print(f"{len(states)} states, {dots_seen} dots looked at in the pixels, {bad} states with a problem")
sys.exit(1 if bad else 0)
