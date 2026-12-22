#!/usr/bin/env python3
"""Checks the files that tests/run.mjs exported with other programs (Pillow, ffprobe).

  python3 tests/verify.py [outDir]
"""
import json
import subprocess
import sys
import zipfile
from pathlib import Path

from PIL import Image

out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/animation-out")
bad = 0


def check(name, ok, info=""):
    global bad
    bad += not ok
    print("✓" if ok else "✗", name, f"({info})" if info != "" else "")


def frames(path):
    im = Image.open(path)
    n, ms = getattr(im, "n_frames", 1), []
    for i in range(n):
        im.seek(i)
        im.load()
        ms.append(round(im.info.get("duration", 0)))
    return im, n, ms


def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", path], capture_output=True, text=True, check=True)
    assert not r.stderr, r.stderr
    d = json.loads(r.stdout)
    return d["streams"], d["format"]


for f, size in [("hello-gif.gif", 512), ("hello-webp.webp", 512), ("hello-apng.png", 512), ("sticker-whatsapp.webp", 512), ("sticker-discord.png", 320), ("sticker-discordEmoji.gif", 128), ("sticker-slack.gif", 128)]:
    im, n, ms = frames(out / f)
    check(f, im.size == (size, size) and n > 5 and abs(sum(ms) - 2000) <= 20 and im.info.get("loop") == 0, f"{im.format} {im.size} {n} frames {sum(ms)} ms")
    corner = im.convert("RGBA").getpixel((2, 2))
    check(f"{f} is transparent", corner[3] == 0, corner)
for f in ["timing.gif", "timing.webp", "timing.png"]:
    im, n, ms = frames(out / f)
    check(f, ms == [70, 330, 1000], ms)
im, n, ms = frames(out / "sticker-slack.gif")
check("Slack: at most 50 frames", n <= 50, n)
im, n, ms = frames(out / "sticker-whatsapp.webp")
check("WhatsApp: frames of at least 8 ms", min(ms) >= 8, min(ms))
for f, size, codecs, limit in [("hello-mp4.mp4", (512, 512), ("h264", "hevc", "av1", "vp9"), 99), ("hello-webm.webm", (512, 512), ("vp9",), 99), ("sticker-telegram.webm", (512, 512), ("vp9",), 3), ("sticker-telegramEmoji.webm", (100, 100), ("vp9",), 3)]:
    st, fmt = probe(out / f)
    v = st[0]
    alpha = v.get("tags", {}).get("alpha_mode") or v.get("tags", {}).get("ALPHA_MODE")
    check(f, len(st) == 1 and (v["width"], v["height"]) == size and v["codec_name"] in codecs and abs(float(fmt["duration"]) - 2) < 0.1 and float(fmt["duration"]) <= limit and (f.endswith("mp4") or alpha == "1"), f"{v['codec_name']} {v['width']}×{v['height']} {fmt['duration']} s, {v['nb_read_frames']} frames, alpha {alpha}")
with zipfile.ZipFile(out / "hello-zip.zip") as z:
    names = z.namelist()
    check("frames as ZIP", z.testzip() is None and sum(n.endswith(".png") for n in names) == 40 and Image.open(z.open(names[0])).size == (512, 512), len(names))
im = Image.open(out / "hello-sheet.png")
check("sprite sheet", im.size == (3072, 3584), im.size)
im, n, ms = frames(out / "limit.gif")
check("size limit: still moves", n > 10, f"{im.size} {n} frames")
print("failed:", bad)
sys.exit(bool(bad))
