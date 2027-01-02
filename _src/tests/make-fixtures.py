#!/usr/bin/env python3
"""Small files for entries.mjs:  python3 _src/tests/make-fixtures.py <folder>  (needs reportlab, Pillow, python-docx, ffmpeg)"""
import shutil, subprocess, sys, zipfile
from pathlib import Path
import docx
from PIL import Image
from reportlab.pdfgen import canvas

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
for name, pages in (("a", 3), ("b", 2)):
    c = canvas.Canvas(str(out / f"{name}.pdf"))
    for i in range(pages):
        c.setFont("Helvetica", 24); c.drawString(80, 700, f"File {name} page {i + 1}"); c.showPage()
    c.save()
for name in "xy":
    Image.effect_noise((1200, 900), 60).convert("RGB").save(out / f"{name}.jpg", quality=95)
d = docx.Document(); d.add_heading("Hello"); d.add_paragraph("Real text here"); d.save(str(out / "w.docx"))
for name, text in {"d.xml": '<a id="1"><b>x</b></a>', "d.json": '{"a":[1,2]}', "d.sql": "SELECT 1;\nCREATE TABLE t(a int);", "t1.txt": "one\ntwo\n",
                   "t2.txt": "one\n2\n", "d.csv": "name;n\nx;1\n", "s.srt": "1\n00:00:00,500 --> 00:00:01,200\nHello there.\n\n2\n00:00:01,500 --> 00:00:02,500\nHow are you?\n", "h.html": "<!DOCTYPE html><html><head><title>T</title></head><body><h1>Hi</h1></body></html>"}.items():
    (out / name).write_text(text)
src = ["-f", "lavfi", "-i", "testsrc=d=3:s=320x240", "-f", "lavfi", "-i", "sine=d=3"]
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *src, str(out / "v.webm")], check=True)
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *src[4:], str(out / "s.mp3")], check=True)
frames = [Image.new("RGB", (240, 180), (25 * i, 80, 200)) for i in range(10)]
frames[0].save(out / "g.gif", save_all=True, append_images=frames[1:], duration=100, loop=0)
with zipfile.ZipFile(out / "z.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("a.txt", "hello " * 100); z.writestr("folder/b.txt", "world")
shutil.copy(Path(__file__).with_name("xrechnung.xml"), out / "xr.xml")
shutil.copy(Path(__file__).resolve().parents[2] / "photo/tests/fixtures/photo.heic", out / "p.heic")
shutil.copy(out / "p.heic", out / "q.heic")
shutil.copy(Path(__file__).resolve().parents[1] / "shots/Cat.jpg", out / "cat.jpg")
