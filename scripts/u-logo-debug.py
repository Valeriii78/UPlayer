#!/usr/bin/env python3
"""Debug mask topology: components, contour bboxes/areas."""
import numpy as np
from PIL import Image
from scipy import ndimage
from skimage import measure

SRC = "/home/z/my-project/upload/Снимок экрана 2026-11-24 в 01.11.20.png"
im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(int)
gray = a.mean(axis=2)
for th in (90, 128, 160):
    mask = gray < th
    lab, n = ndimage.label(mask)
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    print(f"threshold {th}: components={n}, sizes={sorted(sizes, reverse=True)[:6]}")

mask = gray < 128
ys, xs = np.where(mask)
local = mask[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
# check ring band integrity: is the void fully enclosed?
filled = ndimage.binary_fill_holes(local)
holes = filled & ~local
print("hole pixels:", holes.sum(), " (void+bar should be ~85k+43k minus bar overlap)")
labh, nh = ndimage.label(holes)
print("hole components:", nh, "sizes:", sorted(ndimage.sum(holes, labh, range(1, nh + 1)), reverse=True)[:5])

contours = measure.find_contours(local.astype(float), 0.5)
for i, c in enumerate(contours):
    y, x = c[:, 0], c[:, 1]
    area = 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))
    print(f"contour {i}: pts={len(c)} area={area:.0f} bbox x[{x.min():.0f}-{x.max():.0f}] y[{y.min():.0f}-{y.max():.0f}]")
