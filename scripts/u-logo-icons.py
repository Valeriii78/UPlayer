#!/usr/bin/env python3
"""Generate PWA icons (full-bleed BLACK tile + yellow U glyph) and a preview image.

Reads traced bezier paths from scripts/u-paths.json, renders with cairosvg.
Copies deliverables to download/u-player/.
"""
import io
import json
import shutil
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import cairosvg

D = json.load(open("/home/z/my-project/scripts/u-paths.json"))
GW, GH = D["gw"], D["gh"]
RING, BAR = D["ring_d"], D["bar_d"]
YELLOW = "#FFE600"      # bright signal Safety Yellow
TILE = "#000000"        # black tile — logo is only black + yellow

def tile_svg(size, radius, glyph_px, bg=TILE):
    scale = glyph_px / max(GW, GH)
    gw, gh = GW * scale, GH * scale
    gx, gy = (size - gw) / 2, (size - gh) / 2
    rx = f'rx="{radius}"' if radius else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">
<rect width="{size}" height="{size}" {rx} fill="{bg}"/>
<g transform="translate({gx:.2f} {gy:.2f}) scale({scale:.6f})">
<path fill="{YELLOW}" d="{RING}"/>
<path fill="{YELLOW}" d="{BAR}"/>
</g>
</svg>'''

def render(svg, w=None, h=None):
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=w, output_height=h)
    return Image.open(io.BytesIO(png)).convert("RGBA")

PUB = "/home/z/my-project/public"
# PWA icons: full-bleed (no rounded corners, no transparency) -> launcher masks itself
glyph512 = 312
for size, name in ((512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")):
    img = render(tile_svg(size, 0, round(glyph512 * size / 512)))
    img.save(f"{PUB}/{name}")
    print(name, img.size)

# glyph-only on transparent for previews (mono yellow)
glyph_only = render(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 {GW + 6} {GH + 6}"><path fill="{YELLOW}" d="{RING}"/><path fill="{YELLOW}" d="{BAR}"/></svg>', 512, 512)

# tile with rounded corners for the preview shot
tile_round = render(tile_svg(512, 112, glyph512))

# --- preview: tile on dark half and light half
W, H = 1280, 640
prev = Image.new("RGB", (W, H), "#F2F2F2")
dd = ImageDraw.Draw(prev)
dd.rectangle([0, 0, W // 2, H], fill="#0B0B0F")
dd.rectangle([W // 2, 0, W, H], fill="#F2F2F2")
for cx, label, tcol in ((W // 4, "тёмная тема", "#FFE600"), (3 * W // 4, "светлая тема", "#333333")):
    t = tile_round.resize((380, 380), Image.LANCZOS)
    prev.paste(t, (cx - 190, 90), t)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
        font2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
    except OSError:
        font = font2 = ImageFont.load_default()
    dd.text((cx, 520), "UPlayer", font=font, fill=tcol, anchor="mm")
    dd.text((cx, 560), "чёрный тайл · U — Safety Yellow #FFE600", font=font2, fill=tcol, anchor="mm")
prev.save("/home/z/my-project/download/u-player-logo-preview.png")
print("preview saved", prev.size)

# --- deliverable copies
import os
os.makedirs("/home/z/my-project/download/u-player", exist_ok=True)
for src, dst in (
    (f"{PUB}/u-mark.svg", "u-mark.svg"),
    (f"{PUB}/logo.svg", "logo.svg"),
    (f"{PUB}/icon-512.png", "icon-512.png"),
    (f"{PUB}/icon-192.png", "icon-192.png"),
    (f"{PUB}/apple-touch-icon.png", "apple-touch-icon.png"),
    ("/home/z/my-project/download/u-player-logo-preview.png", "preview.png"),
):
    shutil.copy(src, f"/home/z/my-project/download/u-player/{dst}")
    print("copied", dst, os.path.getsize(f"/home/z/my-project/download/u-player/{dst}"), "bytes")
