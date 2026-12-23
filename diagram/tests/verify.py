#!/usr/bin/env python3
"""Checks the files that tests/run.mjs exported, with tools that know nothing about the app.

  python3 tests/verify.py [outDir]

PDF text is read with pdftotext, and every PDF is rendered with pdftoppm and compared with the PNG
export: letters that are in the file but not drawn show up as missing ink. Needs poppler-utils, Pillow.
"""
import subprocess, sys, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter

out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/diagram-out")
bad = total = 0


def check(name, ok, info=""):
    global bad, total
    total += 1
    bad += not ok
    if not ok or info:
        print("✓" if ok else "✗", name, info)


TEXT = {"gantt": ["Project plan", "Go-live"], "uml": ["OrderItem", "+ total(): Decimal"], "floorplan": ["Living room", "10.3 m"], "journey": ["Discover", "Offer a reward"], "family": ["Rosa Berger", "1938"],
        "flowchart": ["Order received", "In stock?", "Ship to customer"], "mindmap": ["Product launch", "Competitors"], "org": ["Anna Berger", "Test Engineer"],
        "swimlanes": ["Warehouse", "Send invoice"], "decision": ["New laptop?"], "swot": ["Strengths", "Third point"], "network": ["Firewall", "Database"],
        "data": ["order_items", "customer_id"], "cycle": ["Plan", "Check"], "timeline": ["Launch"]}
SVG = "{http://www.w3.org/2000/svg}"
for name, words in TEXT.items():
    svg = ET.parse(out / f"{name}.svg").getroot()
    check(f"{name}.svg parses", svg.tag == SVG + "svg" and svg.get("viewBox"))
    text = " ".join("".join(t.itertext()) for t in svg.iter(SVG + "text"))
    check(f"{name}.svg has its text", all(w in text for w in words) or all(p in text for w in words for p in w.split()))
    pdf = out / f"{name}.pdf"
    got = " ".join(subprocess.run(["pdftotext", "-raw", pdf, "-"], capture_output=True, text=True).stdout.split())
    check(f"{name}.pdf text can be read", all(p in got for w in words for p in w.split()), "" if words else got)
    png = Image.open(out / f"{name}.png").convert("L")
    subprocess.run(["pdftoppm", "-png", "-singlefile", "-scale-to-x", str(png.width), "-scale-to-y", str(png.height), pdf, out / f"r-{name}"], check=True)
    ren = Image.open(out / f"r-{name}.png").convert("L")
    # local contrast = letters and lines; compare how much of it each picture has, block by block
    ink = lambda im: ImageChops.difference(im, im.filter(ImageFilter.GaussianBlur(6))).resize((im.width // 24, im.height // 24), Image.BOX)
    a, b = ink(png), ink(ren)
    miss = sum(1 for p, q in zip(a.tobytes(), b.tobytes()) if p > 12 and q < p * 0.4) / max(1, sum(1 for p in a.tobytes() if p > 12))
    check(f"{name}.pdf draws what the PNG shows", miss < 0.02, f"{miss:.1%} of the detail missing" if miss >= 0.02 else "")
    dio = ET.parse(out / f"{name}.drawio").getroot()
    check(f"{name}.drawio parses", dio.tag == "mxfile" and len(list(dio.iter("mxCell"))) > 4)

if (out / "mixed.pdf").exists():
    got = subprocess.run(["pdftotext", out / "mixed.pdf", "-"], capture_output=True, text=True).stdout
    check("accents in the PDF", "gęślą" in got and "ěščř" in got)
    a4 = subprocess.run(["pdfinfo", out / "mixed-a4.pdf"], capture_output=True, text=True).stdout
    check("A4 page", "841.89 x 595.28" in a4 or "595.28 x 841.89" in a4)
    check("transparent PNG", Image.open(out / "mixed-clear.png").convert("RGBA").getpixel((2, 2))[3] == 0)
    check("opaque PNG", Image.open(out / "mixed.png").convert("RGBA").getpixel((2, 2))[3] == 255)
    sizes = {Image.open(out / f"mixed.{x}").size for x in ("png", "jpg", "webp")}
    check("PNG, JPG and WebP have one size", len(sizes) == 1)
    o = ET.parse(out / "mixed-outline.svg").getroot()
    left = ["".join(t.itertext()) for t in o.iter(SVG + "text")]
    check("outlined SVG keeps no Inter text", all("订" in t or "مر" in t for t in left))
print(f"{total - bad}/{total} files checks passed")
sys.exit(1 if bad else 0)
