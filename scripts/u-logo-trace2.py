#!/usr/bin/env python3
"""Vectorize the U glyph with potrace (per component), build SVGs, verify IoU.

Ring component -> near-black #1D1D1C; bar component -> Safety Yellow #EED202.
Outputs: scripts/u-paths.json, public/u-mark.svg (glyph only), public/logo.svg (tile).
"""
import json
import os
import numpy as np
from PIL import Image
import potrace

SRC = "/home/z/my-project/upload/Снимок экрана 2026-11-24 в 01.11.20.png"
RING_COLOR = "#1D1D1C"
BAR_COLOR = "#FFE600"   # bright signal Safety Yellow (user rejected greenish #EED202)
BG_TILE = "#000000"     # logo is ONLY black + Safety Yellow, no white

im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(int)
gray = a.mean(axis=2)
mask = gray < 128

ys, xs = np.where(mask)
x0, y0 = int(xs.min()), int(ys.min())
x1, y1 = int(xs.max()), int(ys.max())
GW, GH = x1 - x0 + 1, y1 - y0 + 1
local = mask[y0: y1 + 1, x0: x1 + 1]
print(f"glyph: {GW}x{GH} at ({x0},{y0})")

from scipy import ndimage
lab, n = ndimage.label(local)
sizes = ndimage.sum(local, lab, range(1, n + 1))
order = np.argsort(sizes)[::-1]
comp_ids = [int(order[i]) + 1 for i in range(min(2, n))]
print("components:", n, "using sizes:", [int(sizes[order[i]]) for i in range(len(comp_ids))])

def trace_component(m):
    # potracer inverts bool input internally: pass ~m so the shape becomes foreground
    bmp = potrace.Bitmap(~m.astype(bool))
    path = bmp.trace(turdsize=5, alphamax=1.0, opticurve=1, opttolerance=0.2)
    d = []
    for curve in path:
        sp = curve.start_point
        d.append(f"M{sp.x:.1f} {sp.y:.1f}")
        for seg in curve.segments:
            if seg.is_corner:
                d.append(f"L{seg.c.x:.1f} {seg.c.y:.1f}L{seg.end_point.x:.1f} {seg.end_point.y:.1f}")
            else:
                d.append(
                    f"C{seg.c1.x:.1f} {seg.c1.y:.1f} {seg.c2.x:.1f} {seg.c2.y:.1f} {seg.end_point.x:.1f} {seg.end_point.y:.1f}"
                )
        d.append("Z")
    return " ".join(d)

ring_d = trace_component(lab == comp_ids[0])
bar_d = trace_component(lab == comp_ids[1]) if len(comp_ids) > 1 else ""
print("ring path:", len(ring_d), "chars; bar path:", len(bar_d), "chars")

json.dump({"gw": GW, "gh": GH, "ring_d": ring_d, "bar_d": bar_d},
          open("/home/z/my-project/scripts/u-paths.json", "w"))

# --- SVGs
pad = 3
vb = f"-{pad} -{pad} {GW + 2 * pad} {GH + 2 * pad}"
# mono variant: whole glyph in Safety Yellow (used on black chip / black tile)
mono_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">
<path fill="{BAR_COLOR}" d="{ring_d}"/>
<path fill="{BAR_COLOR}" d="{bar_d}"/>
</svg>'''
open("/home/z/my-project/public/u-mark.svg", "w").write(mono_svg)

# duo variant: black horseshoe + yellow bar (transparent bg) — alternative, kept in download/
duo_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">
<path fill="{RING_COLOR}" d="{ring_d}"/>
<path fill="{BAR_COLOR}" d="{bar_d}"/>
</svg>'''
os.makedirs("/home/z/my-project/download/u-player", exist_ok=True)
open("/home/z/my-project/download/u-player/u-mark-duo.svg", "w").write(duo_svg)

tile = 512
g_scale = (tile - 2 * 106) / max(GW, GH)
gw, gh = GW * g_scale, GH * g_scale
gx, gy = (tile - gw) / 2, (tile - gh) / 2
logo_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {tile} {tile}">
<rect width="{tile}" height="{tile}" rx="112" fill="{BG_TILE}"/>
<g transform="translate({gx:.1f} {gy:.1f}) scale({g_scale:.5f})">
<path fill="{BAR_COLOR}" d="{ring_d}"/>
<path fill="{BAR_COLOR}" d="{bar_d}"/>
</g>
</svg>'''
open("/home/z/my-project/public/logo.svg", "w").write(logo_svg)

# --- fidelity: rasterize mono glyph svg at native size, IoU vs original
import cairosvg
png = cairosvg.svg2png(bytestring=mono_svg.encode(), output_width=GW, output_height=GH)
r = np.asarray(Image.open(__import__("io").BytesIO(png)).convert("RGBA")).astype(int)
traced = r[:, :, 3] > 128
inter = (traced & local).sum(); union = (traced | local).sum()
print(f"IoU vs original mask: {inter / union:.4f} (traced {traced.sum()} px vs {local.sum()} px)")

# per-part IoU (ring only, bar only) using single-color renders
for name, dd, col in (("ring", ring_d, RING_COLOR), ("bar", bar_d, BAR_COLOR)):
    svg1 = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><path fill="{col}" d="{dd}"/></svg>'
    png1 = cairosvg.svg2png(bytestring=svg1.encode(), output_width=GW, output_height=GH)
    r1 = np.asarray(Image.open(__import__("io").BytesIO(png1)).convert("RGBA")).astype(int)
    m1 = r1[:, :, 3] > 128
    # ground truth for the part: its connected component
    tgt = lab == (comp_ids[0] if name == "ring" else comp_ids[1])
    print(f"  {name} IoU: {(m1 & tgt).sum() / (m1 | tgt).sum():.4f}")

import os
for f in ("u-mark.svg", "logo.svg"):
    print(f, os.path.getsize(f"/home/z/my-project/public/{f}"), "bytes")
