#!/usr/bin/env python3
"""Compare pair-N-live.png (what the frame buffer holds) with pair-N-fresh.png (a full repaint) inside the dock glass.

usage: compare_pairs.py <out-dir> [threshold] [save-dir]
The pointer sprite is in the live frame but not in the screenshot, so a box around the pointer is left out.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
threshold = int(sys.argv[2]) if len(sys.argv) > 2 else 8
save = Path(sys.argv[3]) if len(sys.argv) > 3 else None
log = (out / "shell.log").read_text(errors="replace")
first = re.search(r"glass (\{.*?\})", log)
glass = json.loads(first.group(1)) if first else None
pointers = {int(m.group(1)): (float(m.group(2)), float(m.group(3)))
            for m in re.finditer(r"pair (\d+) kind=\d+ pointer=(-?\d+),(-?\d+)", log)}
# A pair line may carry the glass of that moment (box=x,y,w,h), for scenarios in which the dock changes size.
boxes = {int(m.group(1)): tuple(int(v) for v in m.group(2).split(","))
         for m in re.finditer(r"pair (\d+) kind=\d+ pointer=-?\d+,-?\d+ box=([\d,]+)", log)}

rows = []
for i in sorted(pointers):
    live_path, fresh_path = out / f"pair-{i}-live.png", out / f"pair-{i}-fresh.png"
    if not (live_path.exists() and fresh_path.exists()):
        continue
    live = np.asarray(Image.open(live_path).convert("RGB")).astype(int)
    fresh = np.asarray(Image.open(fresh_path).convert("RGB")).astype(int)
    diff = np.abs(live - fresh).max(axis=2)
    if i in boxes:
        bx, by, bw, bh = boxes[i]
        gx0, gy0, gx1, gy1 = bx - 4, by - 4, bx + bw + 4, by + bh + 4
    else:
        if glass is None:
            sys.exit(f"compare_pairs.py: no glass box for pair {i} (neither box= on its pair line nor a glass line in the log)")
        gx0, gy0 = int(glass["x"]) - 4, int(glass["y"]) - 4
        gx1, gy1 = int(glass["x"] + glass["w"]) + 4, int(glass["y"] + glass["h"]) + 4
    mask = np.zeros(diff.shape, bool)
    mask[gy0:gy1, gx0:gx1] = True
    px, py = pointers[i]
    mask[max(0, int(py) - 8):int(py) + 48, max(0, int(px) - 24):int(px) + 48] = False
    bad = (diff > threshold) & mask
    n = int(bad.sum())
    if n:
        ys, xs = np.nonzero(bad)
        box = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))
        peak = int(diff[bad].max())
    else:
        box, peak = None, 0
    rows.append((i, n, peak, box))
    if save and n:
        save.mkdir(parents=True, exist_ok=True)
        crop = (gx0 - 20, gy0 - 90, gx1 + 20, gy1 + 10)
        a = Image.fromarray(live.astype(np.uint8)).crop(crop)
        b = Image.fromarray(fresh.astype(np.uint8)).crop(crop)
        d = Image.fromarray(np.clip(diff * 8, 0, 255).astype(np.uint8)).crop(crop).convert("RGB")
        sheet = Image.new("RGB", (a.width, a.height * 3 + 8), (255, 0, 255))
        sheet.paste(a, (0, 0)); sheet.paste(b, (0, a.height + 4)); sheet.paste(d, (0, 2 * a.height + 8))
        sheet.save(save / f"pair-{i}.png")

bad_rows = [r for r in rows if r[1] > 0]
total = sum(r[1] for r in rows)
print(f"{len(rows)} pairs, {len(bad_rows)} differ inside the glass (threshold {threshold}), {total} differing px in all")
for i, n, peak, box in bad_rows:
    print(f"  pair {i}: {n} px, max diff {peak}, box {box}")
