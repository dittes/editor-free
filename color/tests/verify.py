#!/usr/bin/env python3
"""Checks Color Studio's exports without a browser. Usage: python3 tests/verify.py [dir from tests/run.mjs]
Reads ASE and ACO byte by byte from the published format descriptions. Needs: pip install pillow pypdf pypdfium2"""
import colorsys, json, re, struct, sys, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image
import pypdf, pypdfium2

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/color-out")
WANT = ["#9AE92B", "#2B9AE9", "#E92B9A", "#000000", "#FFFFFF"]
NAMES = ["Gelbgrün", "Žlutá Ł"]
bad = 0
def check(name, ok, info=""):
    global bad
    bad += not ok
    print("✓" if ok else "✗", name, info if not ok else "")
hx = lambda rgb: "#%02X%02X%02X" % tuple(round(v) for v in rgb)
f = lambda i: next(D.glob(f"export-{i}.*"))

b = f("ase").read_bytes()
sig, major, minor, n = struct.unpack(">4sHHI", b[:12]); p, cols, names, other = 12, [], [], 0
for _ in range(n):
    kind, size = struct.unpack(">HI", b[p:p + 6]); d = b[p + 6:p + 6 + size]; p += 6 + size
    if kind == 1:
        k = struct.unpack(">H", d[:2])[0]; names.append(d[2:2 + k * 2 - 2].decode("utf-16-be"))
        model, r, g, bl, typ = struct.unpack(">4sfffH", d[2 + k * 2:]); assert model == b"RGB "
        cols.append(hx((r * 255, g * 255, bl * 255)))
    else: other += 1
check("ASE", sig == b"ASEF" and (major, minor) == (1, 0) and p == len(b) and cols == WANT and names[:2] == NAMES, (cols, names))

z = zipfile.ZipFile(f("swatches")); sw = json.loads(z.read("Swatches.json"))[0]["swatches"]
got = [hx(c * 255 for c in colorsys.hsv_to_rgb(s["hue"], s["saturation"], s["brightness"])) for s in sw]
check("Procreate", z.testzip() is None and z.namelist() == ["Swatches.json"] and got == WANT, got)

b = f("aco").read_bytes(); v, n = struct.unpack(">HH", b[:4])
one = [struct.unpack(">5H", b[4 + i * 10:14 + i * 10]) for i in range(n)]; p = 4 + n * 10
v2, n2 = struct.unpack(">HH", b[p:p + 4]); p += 4; two, names = [], []
for _ in range(n2):
    two.append(struct.unpack(">5H", b[p:p + 10])); _z, k = struct.unpack(">HH", b[p + 10:p + 14]); names.append(b[p + 14:p + 14 + k * 2 - 2].decode("utf-16-be")); p += 14 + k * 2
check("ACO", (v, v2) == (1, 2) and one == two and p == len(b) and [hx(x / 257 for x in c[1:4]) for c in one] == WANT and names[:2] == NAMES, (one, names))

lines = f("gpl").read_text("utf-8").splitlines()
rows = [l.split(None, 3) for l in lines if re.match(r"\s*\d", l)]
check("GPL", lines[0] == "GIMP Palette" and [hx(map(int, r[:3])) for r in rows] == WANT and rows[1][3] == NAMES[1], lines)
for i in ("css", "scss", "tailwind", "text", "svg"):
    t = f(i).read_text("utf-8").upper(); check(i.upper(), all(c in t for c in WANT), t[:200])
check("CSS braces and unique names", (lambda t: t.count("{") == t.count("}") and len(set(re.findall(r"(--[\w-]+):", t))) == len(re.findall(r"(--[\w-]+):", t)))(f("css").read_text()))
for i in ("json", "tokens"): check(i, all(c in json.dumps(json.loads(f(i).read_text("utf-8"))).upper() for c in WANT))
ET.parse(f("svg"))
im = Image.open(f("png")).convert("RGB"); seen = {hx(c) for n, c in im.getcolors(1 << 24) if n > im.width * im.height / 100}
check("PNG", set(WANT) - {"#FFFFFF"} <= seen, (im.size, seen))
r = pypdf.PdfReader(f("pdf")); t = " ".join(pg.extract_text() for pg in r.pages)
check("PDF text", all(c in t for c in WANT) and all(x in t for x in NAMES), t)
w, h = r.pages[0].mediabox[2:]; check("PDF is A4", {round(float(w)), round(float(h))} == {595, 842}, (w, h))
pic = pypdfium2.PdfDocument(f("pdf"))[0].render(scale=1).to_pil().convert("RGB"); pic.save(D / "pdf.png")
seen = {hx(c) for n, c in pic.getcolors(1 << 24) if n > 500}
check("PDF colours", set(WANT[:3]) <= seen, seen)
sys.exit(bool(bad))
