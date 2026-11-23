#!/usr/bin/env python3
"""Fine measurements of the U glyph: bar bottom radius, arm cut shape, glyph color."""
from PIL import Image
import numpy as np

SRC = "/home/z/my-project/upload/Снимок экрана 2026-11-24 в 01.11.20.png"
im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(int)
gray = a.mean(axis=2)
glyph = gray < 90

# glyph color (dark pixels)
dark = a[glyph]
print("glyph color mean:", dark.mean(axis=0).round(1).tolist(), " median:", np.median(dark, axis=0).tolist())

# center column segments (bar top -> bottom, ring bottom)
cx = 300
col = glyph[:, cx]
segs = []
in_run = False
for y, v in enumerate(col):
    if v and not in_run: start = y; in_run = True
    elif not v and in_run: segs.append((start, y - 1)); in_run = False
if in_run: segs.append((start, len(col) - 1))
print("center col segments (y):", segs)

# bar width near its bottom (radius of bottom rounding)
bar_top, bar_bot = segs[0][0], segs[0][1]
print("bar y:", bar_top, "->", bar_bot, " width at mid:", end=" ")
for r in range(150, 160, 2):
    row = np.where(glyph[r])[0]
    row = row[(row > 200) & (row < 400)]
    print(f"y{r}:{row.min()}-{row.max()}", end="  ")
print()
print("bar width by row (bottom zone):")
for r in range(bar_bot - 90, bar_bot + 2, 12):
    row = np.where(glyph[r])[0]
    row = row[(row > 150) & (row < 450)]
    if len(row): print(f"  y{r}: x {row.min()}-{row.max()} w={row.max()-row.min()+1}")

# bar top corners: width by row near top
print("bar width by row (top zone):")
for r in range(bar_top, bar_top + 40, 6):
    row = np.where(glyph[r])[0]
    row = row[(row > 150) & (row < 450)]
    if len(row): print(f"  y{r}: x {row.min()}-{row.max()} w={row.max()-row.min()+1}")

# arm cut: for left arm columns, topmost glyph y (is cut horizontal?)
print("left arm topmost y by column:")
for c in range(130, 260, 15):
    rowsc = np.where(glyph[:, c])[0]
    rowsc = rowsc[rowsc < 300]
    if len(rowsc): print(f"  x{c}: top y={rowsc.min()}")
print("right arm topmost y by column:")
for c in range(350, 480, 15):
    rowsc = np.where(glyph[:, c])[0]
    rowsc = rowsc[rowsc < 300]
    if len(rowsc): print(f"  x{c}: top y={rowsc.min()}")

# ring: outer/inner radius check via bottom rows
# at row y, bottom ring: outer x = cx ± sqrt(R_out^2-(y-cy)^2)
print("ring horizontal runs at bottom rows:")
for r in range(420, 530, 20):
    row = np.where(glyph[r])[0]
    if len(row):
        d = np.diff(row)
        segs2 = np.split(row, np.where(d > 5)[0] + 1)
        print(f"  y{r}:", [(s.min(), s.max()) for s in segs2])
