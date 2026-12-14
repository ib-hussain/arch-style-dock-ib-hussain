#!/usr/bin/env python3
"""Compare hid-N-live.png with hid-N-fresh.png (the dock concealed): nothing of the dock may be left on the screen.

usage: compare_hidden.py <out-dir> [threshold]
Looks at the bottom strip around the dock (y from 880 down, the glass' x range plus 300 px each side).
"""
import json, re, sys
from pathlib import Path
import numpy as np
from PIL import Image

out = Path(sys.argv[1])
threshold = int(sys.argv[2]) if len(sys.argv) > 2 else 8
log = (out / "shell.log").read_text(errors="replace")
glass = json.loads(re.search(r"glass (\{.*?\})", log).group(1))
x0, x1 = max(0, int(glass["x"]) - 300), int(glass["x"] + glass["w"]) + 300
y0 = 880
rows = []
for live_path in sorted(out.glob("hid-*-live.png"), key=lambda p: int(p.name.split("-")[1])):
    i = int(live_path.name.split("-")[1])
    fresh_path = out / f"hid-{i}-fresh.png"
    if not fresh_path.exists():
        continue
    live = np.asarray(Image.open(live_path).convert("RGB")).astype(int)
    fresh = np.asarray(Image.open(fresh_path).convert("RGB")).astype(int)
    diff = np.abs(live - fresh).max(axis=2)[y0:, x0:x1]
    n = int((diff > threshold).sum())
    rows.append((i, n, int(diff.max())))
bad = [r for r in rows if r[1] > 0]
print(f"{len(rows)} concealed states, {len(bad)} with something left of the dock (threshold {threshold}), {sum(r[1] for r in rows)} px in all")
for i, n, peak in bad:
    print(f"  hid {i}: {n} px, max diff {peak}")
