"""Draw the app icons: a white mine on a graphite gradient (design C3).

Usage: python3 tools/make_icons.py icons
"""
import math, sys
from PIL import Image, ImageDraw

TOP, BOTTOM = (0x3a, 0x3d, 0x44), (0x17, 0x18, 0x1c)


def icon(size, scale=1.0, rounded=False):
    S = size * 4
    # diagonal gradient from top-left to bottom-right
    grad = Image.new('RGB', (S, S))
    px = grad.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * (S - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM))
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22) if rounded else 0, fill=255)
    im.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(im)
    c = S / 2
    r = S * 190 / 1024 * scale
    w = int(r * 0.22)
    white = (255, 255, 255, 255)
    for k in range(8):
        a = k * math.pi / 4
        x1, y1 = c + math.cos(a) * r * 0.6, c + math.sin(a) * r * 0.6
        x2, y2 = c + math.cos(a) * r * 1.45, c + math.sin(a) * r * 1.45
        d.line([(x1, y1), (x2, y2)], fill=white, width=w)
        d.ellipse([x2 - w / 2, y2 - w / 2, x2 + w / 2, y2 + w / 2], fill=white)  # round cap
    d.ellipse([c - r, c - r, c + r, c + r], fill=white)
    sx, sy, sr = c - r * 0.35, c - r * 0.35, r * 0.22
    d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=BOTTOM + (255,))
    return im.resize((size, size), Image.LANCZOS)


out = sys.argv[1] if len(sys.argv) > 1 else 'icons'
icon(192, rounded=True).save(out + '/icon-192.png')
icon(512, rounded=True).save(out + '/icon-512.png')
icon(512, scale=0.8).save(out + '/icon-maskable-512.png')  # keeps the mine inside the safe zone
icon(180).convert('RGB').save(out + '/apple-touch-icon.png')  # iOS rounds the corners itself
