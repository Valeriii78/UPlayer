#!/usr/bin/env python3
"""Measure U-logo glyph geometry from the user's screenshot (black glyph on light bg)."""
from PIL import Image
import numpy as np

SRC = "/home/z/my-project/upload/Снимок экрана 2026-11-24 в 01.11.20.png"
im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(int)
H, W, _ = a.shape
print("size:", W, "x", H)

# black mask (glyph) and light background
gray = a.mean(axis=2)
glyph = gray < 90
ys, xs = np.where(glyph)
print("glyph bbox: x", xs.min(), "-", xs.max(), " y", ys.min(), "-", ys.max())
bg_sample = a[5, 5]
print("bg color at corner:", bg_sample.tolist())

# bg color histogram (most common light color)
light = a[gray > 200]
if len(light):
    print("bg mean:", light.mean(axis=0).round(1).tolist())

# The glyph = horseshoe (ring with top gap) + central bar.
# Scan the vertical center line to find bar extent.
cx = (xs.min() + xs.max()) // 2
col = glyph[:, cx - 2 : cx + 3].any(axis=1)
rows = np.where(col)[0]
print("center-column glyph rows:", rows.min(), "-", rows.max())

# Bar horizontal extent: scan a row inside bar only region (middle height)
mid_rows = [int(rows.min() + 0.35 * (rows.max() - rows.min()))]
for r in mid_rows:
    row = glyph[r]
    runs = []
    in_run = False
    for x, v in enumerate(row):
        if v and not in_run:
            start = x; in_run = True
        elif not v and in_run:
            runs.append((start, x - 1)); in_run = False
    if in_run:
        runs.append((start, len(row) - 1))
    print(f"row {r}: runs={runs}")

# Ring thickness: scan horizontal line through ring center (below bar bottom)
bar_bottom = rows.max()
scan_r = int(bar_bottom + 0.5 * (ys.max() - bar_bottom))
row = glyph[scan_r]
runs = []
in_run = False
for x, v in enumerate(row):
    if v and not in_run:
        start = x; in_run = True
    elif not v and in_run:
        runs.append((start, x - 1)); in_run = False
if in_run:
    runs.append((start, len(row) - 1))
print(f"ring scan row {scan_r}: runs={runs} (thickness = run widths)")

# Outer circle: bbox of ring = glyph bbox excluding bar? Ring bbox = whole glyph bbox.
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
ow, oh = x1 - x0 + 1, y1 - y0 + 1
print("outer diameter: w", ow, "h", oh)

# Gap: find topmost glyph columns at left/right arms — scan rows near top
print("--- arm ends (first row where ring appears on each side) ---")
for r in range(y0, y0 + 200, 10):
    row = np.where(glyph[r])[0]
    if len(row):
        print(f"row {r}: x {row.min()}..{row.max()}, segments={np.split(row, np.where(np.diff(row) > 5)[0] + 1).__len__()}")
