"""Draw the app icons (a classic mine on a dark tile)."""
import math, sys
from PIL import Image, ImageDraw

def icon(size, pad_frac=0.0, rounded=True):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = int(S * 0.22) if rounded else 0
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=(43, 45, 50, 255))
    # inner tile with bevel
    inset = int(S * (0.12 + pad_frac))
    d.rectangle([inset, inset, S - inset, S - inset], fill=(70, 70, 70, 255))
    b = int(S * 0.03)
    d.polygon([(inset, inset), (S - inset, inset), (S - inset - b, inset + b), (inset + b, inset + b), (inset + b, S - inset - b), (inset, S - inset)], fill=(100, 100, 100, 255))
    d.polygon([(S - inset, S - inset), (inset, S - inset), (inset + b, S - inset - b), (S - inset - b, S - inset - b), (S - inset - b, inset + b), (S - inset, inset)], fill=(40, 40, 40, 255))
    c = S / 2
    R = S * (0.17 - pad_frac * 0.4)
    w = int(S * 0.035)
    for k in range(4):
        a = k * math.pi / 4
        dx, dy = math.cos(a) * R * 1.55, math.sin(a) * R * 1.55
        d.line([(c - dx, c - dy), (c + dx, c + dy)], fill=(15, 15, 15, 255), width=w)
    d.ellipse([c - R, c - R, c + R, c + R], fill=(15, 15, 15, 255))
    hr = R * 0.28
    d.ellipse([c - R * 0.38 - hr, c - R * 0.38 - hr, c - R * 0.38 + hr, c - R * 0.38 + hr], fill=(255, 255, 255, 255))
    return im.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
icon(192).save(out + '/icon-192.png')
icon(512).save(out + '/icon-512.png')
icon(512, pad_frac=0.06, rounded=False).save(out + '/icon-maskable-512.png')
icon(180, rounded=False).convert('RGB').save(out + '/apple-touch-icon.png')
