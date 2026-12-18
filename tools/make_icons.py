"""Draw the app icons: a champagne mine on warm black (design W1).

Usage: python3 tools/make_icons.py icons
"""
import math, sys
import numpy as np
from PIL import Image, ImageDraw

CENTER, EDGE = np.array([0x2a, 0x24, 0x1c]), np.array([0x0c, 0x0a, 0x08])   # background radial gradient
CH_A, CH_B = np.array([0xf1, 0xe2, 0xc4]), np.array([0xc9, 0xa9, 0x6e])   # champagne, top-left to bottom-right
SHINE = (0x14, 0x11, 0x0d, 255)


def icon(size, scale=1.0, rounded=False):
    S = size * 4
    yy, xx = np.mgrid[0:S, 0:S] / (S - 1)
    # radial background, brightest a little above the middle
    t = np.clip(np.hypot(xx - 0.5, yy - 0.4) / 0.8, 0, 1)[..., None]
    bg = (CENTER + (EDGE - CENTER) * t).astype(np.uint8)
    # champagne gradient for the mine, along the diagonal of the mine's box (as in the SVG)
    u = np.clip(((xx + yy) / 2 * 1024 - 250) / 530, 0, 1)[..., None]
    ch = (CH_A + (CH_B - CH_A) * u).astype(np.uint8)

    mask = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(mask)
    c = S / 2
    r = S * 190 / 1024 * scale
    w = int(r * 0.22)
    for k in range(8):
        a = k * math.pi / 4
        x1, y1 = c + math.cos(a) * r * 0.6, c + math.sin(a) * r * 0.6
        x2, y2 = c + math.cos(a) * r * 1.45, c + math.sin(a) * r * 1.45
        d.line([(x1, y1), (x2, y2)], fill=255, width=w)
        d.ellipse([x2 - w / 2, y2 - w / 2, x2 + w / 2, y2 + w / 2], fill=255)  # round cap
    d.ellipse([c - r, c - r, c + r, c + r], fill=255)

    im = Image.fromarray(bg, 'RGB').convert('RGBA')
    im.paste(Image.fromarray(ch, 'RGB'), (0, 0), mask)
    sx, sy, sr = c - r * 0.35, c - r * 0.35, r * 0.22
    ImageDraw.Draw(im).ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=SHINE)
    if rounded:
        corner = Image.new('L', (S, S), 0)
        ImageDraw.Draw(corner).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
        im.putalpha(corner)
    return im.resize((size, size), Image.LANCZOS)


out = sys.argv[1] if len(sys.argv) > 1 else 'icons'
icon(192, rounded=True).save(out + '/icon-192.png')
icon(512, rounded=True).save(out + '/icon-512.png')
icon(512, scale=0.8).save(out + '/icon-maskable-512.png')  # keeps the mine inside the safe zone
icon(180).convert('RGB').save(out + '/apple-touch-icon.png')  # iOS rounds the corners itself
