#!/usr/bin/env python3
"""Checks Chart Studio's exports without a browser. Usage: python3 tests/verify.py [dir from tests/run.mjs]
Needs: pip install pillow pypdf pypdfium2 pdfplumber numpy fonttools"""
import csv, io, json, re, sys, xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np
from PIL import Image
import pypdf, pypdfium2

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared/tests"))
sys.dont_write_bytecode = True
from pdf_ink import missing_letters

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/chart-out")
bad = count = 0
def check(name, ok, info=""):
    global bad, count
    count += 1
    if not ok: bad += 1; print("✗", name, str(info)[:600])
flat = lambda s: re.sub(r"\s+", "", s.replace("\u00ad", ""))
NS = "{http://www.w3.org/2000/svg}"

names = sorted(p.name[:-11] for p in D.glob("*.texts.json"))
check("all twelve examples are there", len(names) == 12, names)
for n in names:
    texts = json.loads((D / f"{n}.texts.json").read_text("utf-8"))
    # PDF: real text, every letter drawn, fonts inside, the size of the chart
    r = pypdf.PdfReader(D / f"{n}.pdf"); page = r.pages[0]; got = flat(page.extract_text())
    check(f"{n}.pdf holds every text", all(flat(t) in got for t in texts), [t for t in texts if flat(t) not in got])
    seen, gone = missing_letters(D / f"{n}.pdf")
    check(f"{n}.pdf draws every letter", seen > 20 and not gone, gone[:8])
    fonts = [f.get_object() for f in page["/Resources"]["/Font"].values()]
    check(f"{n}.pdf brings its fonts", all("/FontFile" in " ".join(f["/DescendantFonts"][0].get_object()["/FontDescriptor"].get_object().keys()) for f in fonts), fonts)
    w, h = (float(v) for v in page.mediabox[2:])
    # SVG: well-formed, nothing loaded from elsewhere, the same texts
    raw = (D / f"{n}.svg").read_text("utf-8"); root = ET.fromstring(raw)
    vb = [float(v) for v in root.get("viewBox").split()]
    check(f"{n}: PDF and SVG have the same shape", abs(w / h - vb[2] / vb[3]) < 0.01, (w, h, vb))
    out = flat("".join(root.itertext()))
    check(f"{n}.svg holds every text", all(flat(t) in out for t in texts))
    check(f"{n}.svg stands alone", not re.search(r'(?:href|src)\s*=\s*"(?!#|data:)|url\((?!["\']?(?:#|data:))|<script|\son\w+=', raw))
    # PNG at double size looks like the PDF
    im = Image.open(D / f"{n}.png").convert("RGB")
    check(f"{n}.png has double size", im.size == (round(vb[2] * 2), round(vb[3] * 2)), im.size)
    pdf = pypdfium2.PdfDocument(D / f"{n}.pdf")[0].render(scale=480 / w).to_pil().convert("RGB")
    a, b = (np.asarray(i.resize((240, round(240 * h / w)), Image.BOX), float) for i in (im, pdf))
    check(f"{n}: PNG and PDF show the same picture", np.abs(a - b).mean() < 2.5, np.abs(a - b).mean())
    # Web page: no outside address is ever loaded
    page_ = (D / f"{n}.html").read_text("utf-8")
    check(f"{n}.html stands alone", not re.search(r'<(?:link|img|iframe|script)[^>]+(?:href|src)\s*=\s*"?(?!data:)|url\((?!["\']?(?:#|data:))|fetch\(|import\(', page_) and '<html lang="de"' in page_)
    # CSV: German reading, one width, the numbers of the chart
    raw = (D / f"{n}.csv").read_bytes(); rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig")), delimiter=";"))
    check(f"{n}.csv is one clean table", raw[:3] == b"\xef\xbb\xbf" and len(rows) > 3 and len({len(x) for x in rows}) == 1 and len(rows[0]) > 1, rows[:3])
    cells = [c for x in rows[1:] for c in x[1:] if c]
    check(f"{n}.csv has plain numbers", sum(bool(re.fullmatch(r"-?\d+(,\d+)?", c)) for c in cells) >= len(cells) * 0.2 and not any(re.fullmatch(r"-?\d+\.\d+", c) for c in cells), rows[:4])

c = list(csv.reader(io.StringIO((D / "countries.csv").read_text("utf-8-sig")), delimiter=";"))
check("countries.csv: Germany's value", any(x[0] == "Deutschland" and x[-1] == "83132799" for x in c), c[:4])
c = list(csv.reader(io.StringIO((D / "funnel.csv").read_text("utf-8-sig")), delimiter=";"))
check("funnel.csv: the five steps", [x[1] for x in c[1:]] == ["18400", "9750", "3120", "1890", "1340"], c)

seen, gone = missing_letters(D / "scripts.pdf")
check("scripts.pdf: Chinese, Arabic, Cyrillic and emoji are drawn", not gone, gone)
im = Image.open(D / "clear.png"); check("clear.png has a transparent background", im.mode == "RGBA" and im.getpixel((2, 2))[3] == 0, im.mode)
im = Image.open(D / "dialog.png"); check("dialog.png: size chosen in the dialog", im.size == (2880, 1620), im.size)
r = pypdf.PdfReader(D / "shared.pdf"); check("shared.pdf: Export button", len(r.pages) == 1 and "Onlineshop" in r.pages[0].extract_text(), r.pages[0].extract_text()[:80])
print(f"{count - bad} of {count} checks passed")
sys.exit(bool(bad))
