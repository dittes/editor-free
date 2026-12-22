#!/usr/bin/env python3
"""Checks the files that tests/run.mjs exported, with no browser involved.

  python3 meme/tests/verify.py [folder]      (default /tmp/meme-tests; needs Pillow)
"""
import json
import sys
import zipfile
from io import BytesIO
from pathlib import Path

from PIL import Image

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/meme-tests")
bad = 0


def check(name, good, info=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", name, info)


near = lambda a, b, d=40: all(abs(x - y) <= d for x, y in zip(a, b))
for name in ("out-gif.gif", "out-awebp.webp", "out-apng.png"):
    im = Image.open(D / name)
    n, total, xs = getattr(im, "n_frames", 1), 0, []
    for i in range(n):
        im.seek(i)
        f = im.convert("RGB")
        total += im.info.get("duration", 0)
        # the red square must travel from left to right
        y = f.height - 1 - round(f.width * 0.75 * 0.5)
        xs.append(next((x for x in range(f.width) if near(f.getpixel((x, y)), (240, 80, 80))), -1))
    check(name, n >= 7 and abs(total - 800) <= 20 and im.width == 480, f"{n} frames, {total:.0f} ms, {im.size}")
    check(f"{name} moves", xs[0] >= 0 and xs[-1] > xs[0] + 200 and xs == sorted(xs), xs)
    check(f"{name} repeats forever", im.info.get("loop", 1) == 0)
for name, fmt in (("out.png", "PNG"), ("out.jpg", "JPEG"), ("out.webp", "WEBP")):
    im = Image.open(D / name)
    check(name, im.format == fmt and im.width == 900, f"{im.format} {im.size}")
    check(f"{name} has a white caption bar", near(im.convert("RGB").getpixel((5, 5)), (255, 255, 255), 6))
z = zipfile.ZipFile(D / "bulk.zip")
names = z.namelist()
check("bulk.zip", len(names) == 3 and z.testzip() is None and all(Image.open(BytesIO(z.read(n))).width == 900 for n in names), names)
check("bulk memes differ", len({z.read(n) for n in names}) == 3)
m = zipfile.ZipFile(D / "photo.meme")
data = json.loads(m.read("meme.json"))
pic = [n for n in m.namelist() if n.startswith("pictures/")]
check("photo.meme keeps the original picture", data["app"] == "memestudio" and len(pic) == 1 and m.read(pic[0]) == (D / "photo.png").read_bytes())
check("out.pdf", (D / "out.pdf").read_bytes()[:5] == b"%PDF-")
print("all good" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
