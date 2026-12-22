"""Opens the files of anim.mjs with Pillow and compares every frame with what this module's own reader saw."""
import sys
from pathlib import Path
from PIL import Image
out, bad = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/anim-out"), 0
W, H, N = 120, 80, 12
for f in sorted(out.glob("*-*.*")):
    src = (out / f"{f.name.split('-')[0]}.src").read_bytes()
    im = Image.open(f)
    ms, err, n = 0, 0, 0
    frames = getattr(im, "n_frames", 1)
    for i in range(frames):
        im.seek(i); im.load()
        ms += im.info.get("duration", 0)
        px, s = im.convert("RGBA").tobytes(), src[i * W * H * 4:(i + 1) * W * H * 4]
        for k in range(0, len(px), 4 * 7):
            if (px[k + 3] > 127) != (s[k + 3] > 127): err += 60
            elif s[k + 3] == 255: err += sum(abs(px[k + c] - s[k + c]) for c in range(3)) / 3
            n += 1
    ok = frames == N and abs(ms - 400) <= 10 and err / n < (80 if "two" in f.name or "pattern" in f.name else 12 if f.name.startswith("photo") else 7)
    bad += not ok
    print("✓" if ok else "✗", f.name, im.format, frames, "frames", round(ms), "ms, difference", round(err / n, 2))
sys.exit(bool(bad))
