#!/usr/bin/env python3
"""Checks the files that tests/run.mjs exported with independent software.

  python3 tests/verify.py [outDir]      needs Pillow, psd-tools, pypdfium2 and, for the video, ffprobe
"""
import io
import json
import shutil
import struct
import subprocess
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image

out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/drawing-out")
expected = json.loads((out / "expected.json").read_text())
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print(f"{'✓' if ok else '✗'} {name}{f' ({info})' if info else ''}")


def matches(img, tol=3):
    img = img.convert("RGBA")
    return all(all(abs(a - b) <= tol for a, b in zip(img.getpixel(tuple(p)), c)) for p, c in expected)


for name, tol in (("fox.png", 0), ("fox.jpg", 10), ("fox.webp", 10)):
    img = Image.open(out / name)
    img.load()
    check(f"{name}: size and colours", img.size == (600, 400) and matches(img, tol), f"{img.format} {img.size}")
check("fox.png: 300 dpi", round(Image.open(out / "fox.png").info["dpi"][0]) == 300)
check("fox.jpg: 300 dpi", round(Image.open(out / "fox.jpg").info["dpi"][0]) == 300)
check("fox-clear.png: transparent paper", Image.open(out / "fox-clear.png").convert("RGBA").getpixel((590, 390))[3] == 0)

# OpenRaster: https://www.openraster.org/baseline/file-layout-spec.html
with zipfile.ZipFile(out / "fox.ora") as z:
    first = z.infolist()[0]
    check("ora: mimetype comes first and is stored", first.filename == "mimetype" and first.compress_type == 0 and z.read(first) == b"image/openraster")
    root = ET.fromstring(z.read("stack.xml"))
    layers = root.findall("./stack/layer") + root.findall("./stack/stack/layer")
    check("ora: stack lists every layer", {"Shade", "Base & <lines>", "Hidden"} <= {l.get("name") for l in layers}, [l.get("name") for l in layers])
    check("ora: every picture is there", all(Image.open(io.BytesIO(z.read(l.get("src")))) for l in layers))
    check("ora: merged picture", matches(Image.open(io.BytesIO(z.read("mergedimage.png")))))
    check("ora: thumbnail fits 256 px", max(Image.open(io.BytesIO(z.read("Thumbnails/thumbnail.png"))).size) <= 256)
    check("ora: archive is intact", z.testzip() is None)

with zipfile.ZipFile(out / "fox-layers.zip") as z:
    names = z.namelist()
    check("zip: one PNG per layer", len(names) >= 3 and all(n.endswith(".png") for n in names) and z.testzip() is None, names)

from psd_tools import PSDImage  # noqa: E402

psd = PSDImage.open(out / "fox.psd")
info = {l.name: (l.blend_mode.name, l.opacity, l.visible, l.clipping) for l in psd}
check("psd: layers with blend mode, opacity, visibility and clipping", info.get("Shade") == ("MULTIPLY", 204, True, True) and info["Hidden"][2] is False, info)
check("psd: merged picture", matches(psd.topil()))

import pypdfium2  # noqa: E402

page = pypdfium2.PdfDocument(str(out / "fox.pdf"))[0]
w, h = page.get_size()
check("pdf: printed at 300 dpi size", abs(w - 144) < 1 and abs(h - 96) < 1, f"{w:.1f} x {h:.1f} pt")
check("pdf: rendered page matches", matches(page.render(scale=600 / w).to_pil(), 12))

video = next(out.glob("lapse.*"))
if shutil.which("ffprobe"):
    p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-show_streams", "-of", "json", video], capture_output=True, text=True, check=True).stdout)["streams"][0]
    check("video: plays", int(p["nb_read_frames"]) > 20 and p["width"] % 2 == 0, f"{p['codec_name']} {p['width']}x{p['height']} {p['nb_read_frames']} frames")
else:
    head = video.read_bytes()[:12]
    check("video: container", head[4:8] == b"ftyp" or struct.unpack(">I", head[:4])[0] == 0x1A45DFA3)
sys.exit(1 if failed else 0)
