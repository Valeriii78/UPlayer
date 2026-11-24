#!/usr/bin/env python3
"""Trace the U glyph from the screenshot into clean vector contours.

Outputs:
  scripts/u-contours.json  - simplified contours (ring outer, ring hole, bar) in glyph-local coords
  public/u-mark.svg        - glyph only (ring + bar, transparent bg)
  public/logo.svg          - full tile: light rounded-square bg + glyph
Verifies fidelity by rasterizing the traced contours and computing IoU vs the original mask.
"""
import json
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage import measure

SRC = "/home/z/my-project/upload/Снимок экрана 2026-11-24 в 01.11.20.png"
RING_COLOR = "#1D1D1C"   # near-black, measured from the screenshot glyph
BAR_COLOR = "#EED202"    # Safety Yellow
BG_TILE = "#FFFFFF"

im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(int)
gray = a.mean(axis=2)
mask = gray < 128

# glyph bbox in source coords
ys, xs = np.where(mask)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
GW, GH = x1 - x0 + 1, y1 - y0 + 1
print(f"glyph bbox: {x0},{y0} {GW}x{GH}")

# local mask (glyph-local coords)
local = mask[y0 : y1 + 1, x0 : x1 + 1]

# contours at 0.5 level; coords are (row, col) in local space
contours = measure.find_contours(local.astype(float), 0.5)
print("raw contours:", len(contours), "sizes:", sorted((len(c) for c in contours), reverse=True)[:6])

def shoelace_area(c):
    y, x = c[:, 0], c[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))

areas = sorted(((shoelace_area(c), i) for i, c in enumerate(contours)), reverse=True)
ring_i, hole_i, bar_i = areas[0][1], areas[1][1], areas[2][1]
print("areas:", [(round(ar), ) for ar, _ in areas[:4]])

# simplify each contour (RDP via skimage.approximate_polygon)
TOL = 1.2
ring = measure.approximate_polygon(contours[ring_i], TOL)
hole = measure.approximate_polygon(contours[hole_i], TOL)
bar = measure.approximate_polygon(contours[bar_i], TOL)
print("simplified points: ring", len(ring), "hole", len(hole), "bar", len(bar))

# --- fidelity check: rasterize simplified contours, IoU vs original local mask
chk = Image.new("1", (GW, GH), 0)
d = ImageDraw.Draw(chk)
def poly(c):
    return [(float(p[1]), float(p[0])) for p in c]
d.polygon(poly(ring), fill=1, outline=1)
d.polygon(poly(hole), fill=0, outline=0)
d.polygon(poly(bar), fill=1, outline=1)
chk = np.asarray(chk, dtype=bool)
inter = (chk & local).sum(); union = (chk | local).sum()
iou = inter / union
print(f"IoU vs original: {iou:.4f}  (glyph px: {local.sum()}, traced px: {chk.sum()})")

# --- save contours JSON (rounded to 0.1)
def to_json(c):
    return [[round(float(p[1]), 1), round(float(p[0]), 1)] for p in c]  # [x, y]
data = {
    "glyph_w": GW, "glyph_h": GH,
    "ring": to_json(ring), "hole": to_json(hole), "bar": to_json(bar),
    "ring_color": RING_COLOR, "bar_color": BAR_COLOR,
}
with open("/home/z/my-project/scripts/u-contours.json", "w") as f:
    json.dump(data, f)

# --- SVG path builders
def path_d(c):
    pts = [(p[0], p[1]) for p in c]
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for px, py in pts[1:]:
        d += f"L{px:.1f} {py:.1f}"
    return d + "Z"

ring_d, hole_d, bar_d = path_d(ring), path_d(hole), path_d(bar)
pad = 2
vb = f"-{pad} -{pad} {GW + 2 * pad} {GH + 2 * pad}"

glyph_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">
  <path fill-rule="evenodd" fill="{RING_COLOR}" d="{ring_d} {hole_d}"/>
  <path fill="{BAR_COLOR}" d="{bar_d}"/>
</svg>'''
with open("/home/z/my-project/public/u-mark.svg", "w") as f:
    f.write(glyph_svg)

# full tile logo: rounded-square light bg + glyph centered (icon-look)
tile = 512
g_scale = (tile - 2 * 108) / max(GW, GH)  # glyph ~ 58% of tile
gw, gh = GW * g_scale, GH * g_scale
gx, gy = (tile - gw) / 2, (tile - gh) / 2
logo_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {tile} {tile}">
  <rect width="{tile}" height="{tile}" rx="112" fill="{BG_TILE}"/>
  <g transform="translate({gx:.1f} {gy:.1f}) scale({g_scale:.4f})">
    <path fill-rule="evenodd" fill="{RING_COLOR}" d="{ring_d} {hole_d}"/>
    <path fill="{BAR_COLOR}" d="{bar_d}"/>
  </g>
</svg>'''
with open("/home/z/my-project/public/logo.svg", "w") as f:
    f.write(logo_svg)

import os
for f in ("u-mark.svg", "logo.svg"):
    p = f"/home/z/my-project/public/{f}"
    print(f, os.path.getsize(p), "bytes")
