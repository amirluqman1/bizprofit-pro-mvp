#!/usr/bin/env python3
"""Jana ikon pelancar + skrin pembuka dalam projek Capacitor Android. Guna: make-assets.py <res-dir> <repo-root> <splash-hex>"""
import sys, os, glob
from PIL import Image, ImageDraw

res, repo, splash_hex = sys.argv[1], sys.argv[2], sys.argv[3]
icon = Image.open(os.path.join(repo, 'app/icons/icon-512.png')).convert('RGBA')
mask = Image.open(os.path.join(repo, 'app/icons/maskable-512.png')).convert('RGBA')
BG = mask.getpixel((2, 2))[:3]          # warna sudut ikon boleh-topeng (latar ikon adaptif)

# Ikon lama (kuasa 48dp) + ikon bulat + latar depan adaptif (108dp; bahagian nampak ialah 72dp di tengah)
legacy = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
for d, px in legacy.items():
    out = os.path.join(res, f'mipmap-{d}')
    base = mask.resize((px, px), Image.LANCZOS)
    base.save(os.path.join(out, 'ic_launcher.png'))
    rnd = Image.new('RGBA', (px, px), (0, 0, 0, 0)); m = Image.new('L', (px, px), 0)
    ImageDraw.Draw(m).ellipse((0, 0, px - 1, px - 1), fill=255); rnd.paste(base, (0, 0), m)
    rnd.save(os.path.join(out, 'ic_launcher_round.png'))
    fg = int(px * 108 / 48)
    canvas = Image.new('RGBA', (fg, fg), (0, 0, 0, 0)); inner = int(fg * 0.75)
    canvas.paste(mask.resize((inner, inner), Image.LANCZOS), ((fg - inner) // 2, (fg - inner) // 2))
    canvas.save(os.path.join(out, 'ic_launcher_foreground.png'))
open(os.path.join(res, 'values', 'ic_launcher_background.xml'), 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % BG)

# Skrin pembuka: warna rata + logo di tengah, ikut saiz setiap fail splash.png sedia ada
sp = tuple(int(splash_hex.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4))
for f in glob.glob(os.path.join(res, '**', 'splash.png'), recursive=True):
    w, h = Image.open(f).size
    im = Image.new('RGB', (w, h), sp); s = int(min(w, h) * 0.28)
    im.paste(icon.resize((s, s), Image.LANCZOS), ((w - s) // 2, (h - s) // 2), icon.resize((s, s), Image.LANCZOS))
    im.save(f)
print('aset dijana')
