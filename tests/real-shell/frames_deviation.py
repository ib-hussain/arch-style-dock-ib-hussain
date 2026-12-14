#!/usr/bin/env python3
"""For a series of glass grabs (frame-NNN.png), count per frame the pixels that differ from the settled baseline.

usage: frames_deviation.py <out-dir> <baseline frames> [threshold]
The baseline is the median of the first <baseline frames> frames; the nearly invisible overlay moves inside the glass, so
anything over the threshold is the blur of stale pixels, not the overlay.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
baseline_n = int(sys.argv[2])
threshold = int(sys.argv[3]) if len(sys.argv) > 3 else 6
files = sorted(out.glob("frame-*.png"))
frames = [np.asarray(Image.open(f).convert("RGB")).astype(int) for f in files]
base = np.median(np.stack(frames[:baseline_n]), axis=0)
row = []
for i, fr in enumerate(frames):
    diff = np.abs(fr - base).max(axis=2)
    row.append(int((diff > threshold).sum()))
print(f"{len(frames)} frames; deviation per frame (px over {threshold}):")
for start in range(0, len(row), 20):
    print("  " + " ".join(f"{n:4d}" for n in row[start:start + 20]))
moving = row[baseline_n:]
bad = [n for n in moving if n > 0]
print(f"baseline frames with deviation: {sum(1 for n in row[:baseline_n] if n)}; later frames with deviation: {len(bad)} of {len(moving)}; "
      f"max {max(row[baseline_n:] or [0])} px; last 10 frames: {row[-10:]}")
