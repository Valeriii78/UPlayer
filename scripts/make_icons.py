#!/usr/bin/env python3
"""Generate VOLNA PWA icons: gradient rounded square + white wave."""
from PIL import Image, ImageDraw

def rounded_gradient(size: int, radius_frac: float = 0.22) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # gradient
    grad = Image.new("RGBA", (size, size))
    top = (124, 58, 237)   # violet #7C3AED
    bottom = (37, 99, 235) # blue #2563EB
    px = grad.load()
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(top[0] + (bottom[0] - top[0]) * t)
        g = int(top[1] + (bottom[1] - top[1]) * t)
        b = int(top[2] + (bottom[2] - top[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b, 255)
    # rounded mask
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    radius = int(size * radius_frac)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    img.paste(grad, (0, 0), mask)
    return img

def draw_wave(img: Image.Image) -> None:
    size = img.size[0]
    d = ImageDraw.Draw(img)
    w = max(3, int(size * 0.055))
    pts = []
    # same wave as the header logo: M2 14 C5 8, 8 18, 12 12 S 19 6, 22 11 (24x24)
    steps = 120
    import math
    # approximate the cubic path with two smooth humps
    def curve(p0, p1, p2, p3, t):
        x = (1-t)**3*p0[0] + 3*(1-t)**2*t*p1[0] + 3*(1-t)*t**2*p2[0] + t**3*p3[0]
        y = (1-t)**3*p0[1] + 3*(1-t)**2*t*p1[1] + 3*(1-t)*t**2*p2[1] + t**3*p3[1]
        return x, y
    s = size / 24
    seg1 = [curve((2,14),(5,8),(8,18),(12,12), i/steps) for i in range(steps+1)]
    seg2 = [curve((12,12),(16,6),(19,6),(22,11), i/steps) for i in range(steps+1)]
    pts = [(x*s, y*s) for x, y in seg1 + seg2]
    d.line(pts, fill=(255, 255, 255, 255), width=w, joint="curve")

for size, name in [(512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")]:
    img = rounded_gradient(size)
    draw_wave(img)
    img.save(f"/home/z/my-project/public/{name}")
    print("saved", name, size)
