#!/usr/bin/env python3
"""Checks the files that tests/run.mjs exported, with other programs than the browser.

  python3 design/tests/verify.py [folder]      (default /tmp/design-tests; needs Pillow, pypdf, pypdfium2, pyzbar)
"""
import json
import sys
import zipfile
from pathlib import Path

import pypdfium2
from PIL import Image, ImageChops, ImageStat
from pypdf import PdfReader

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/design-tests")
bad = 0


def check(name, good, info=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", name, info)


def pdf_image(path, page=0, width=None):
    p = pypdfium2.PdfDocument(str(path))[page]
    return p.render(scale=(width or 900) / p.get_width()).to_pil().convert("RGB")


def difference(a, b):
    """Mean difference of two pictures in percent, and the worst tile of a 12 x 12 grid."""
    b = b.resize(a.size)
    d = ImageChops.difference(a, b).convert("L")
    tiles = d.resize((12, 12), Image.BOX)
    return ImageStat.Stat(d).mean[0] / 2.55, max(tiles.tobytes()) / 2.55


# The same design as picture, SVG and PDF has to look the same
pages = sorted(p.with_suffix(".png") for p in D.glob("*-*.svg"))
check("designs exported", len(pages) == 11, len(pages))
for png in pages:
    base = Image.open(png).convert("RGB")
    for kind, other in (("SVG", Image.open(D / f"{png.stem}.svg.png").convert("RGB")), ("PDF", pdf_image(D / f"{png.stem}.pdf", width=base.width))):
        mean, worst = difference(base, other)
        check(f"{png.stem} {kind} looks like the picture", mean < 1.5 and worst < 9, f"{mean:.2f} % worst tile {worst:.1f} %")

mm = lambda v: float(v) / 72 * 25.4
p = PdfReader(D / "fl-summer.pdf").pages[0]
check("A5 page", abs(mm(p.mediabox.width) - 148) < 0.2 and abs(mm(p.mediabox.height) - 210) < 0.2, (mm(p.mediabox.width), mm(p.mediabox.height)))

r = PdfReader(D / "sheet.pdf")
s = [(round(mm(p.mediabox.width)), round(mm(p.mediabox.height))) for p in r.pages]
check("sheet: front and back on A4", len(s) == 2 and sorted(s[0]) == [210, 297] and s[0] == s[1], s)
r = PdfReader(D / "bleed.pdf").pages[0]
trim = [mm(v) for v in (r.trimbox.width, r.trimbox.height)]
check("bleed: trim size is the card", abs(trim[0] - 85) < 0.3 and abs(trim[1] - 55) < 0.3, trim)
b = [mm(v) for v in (r.bleedbox.width, r.bleedbox.height)]
check("bleed: 3 mm on every side", abs(b[0] - 91) < 0.3 and abs(b[1] - 61) < 0.3, b)
im = pdf_image(D / "bleed.pdf")
k = im.width / float(r.mediabox.width)
x, y = (float(r.bleedbox.left) + 3) * k, im.height / 2
check("bleed: the background reaches into it", im.getpixel((int(x), int(y))) != (255, 255, 255), im.getpixel((int(x), int(y))))

z = zipfile.ZipFile(D / "cards.zip")
sizes = [Image.open(z.open(n)).size for n in z.namelist()]
check("ZIP: two pictures with 300 dpi", len(sizes) == 2 and all(abs(w - 1004) < 4 and abs(h - 650) < 4 for w, h in sizes), sizes)

z = zipfile.ZipFile(D / "own.design")
j = json.loads(z.read("design.json"))
check(".design: one picture and one font inside", len(j["pictures"]) == 1 and len(j["fonts"]) == 1 and z.testzip() is None, z.namelist())

one, two = (pdf_image(D / "letters.pdf", i, 400) for i in (0, 1))
ink = [im.convert("L").point(lambda v: 255 * (v < 128)).getbbox() for im in (one, two)]
check("every page has its own letters", all(ink) and ink[1][2] > ink[0][2] * 1.5, ink)

try:
    from pyzbar.pyzbar import decode
    got = [x.data.decode() for x in decode(Image.open(D / "qr.png").convert("RGB"))]
    check("QR code can be read", got == ["https://example.com/menu?table=7"], got)
except ImportError as err:
    print("skipped QR code:", err)

print("all good" if not bad else f"{bad} problems")
sys.exit(1 if bad else 0)
