#!/usr/bin/env python3
"""Checks 3D Studio's exports without a browser. Usage: python3 tests/verify.py [dir from tests/run.mjs]
trimesh reads every file on its own. Needs: pip install trimesh lxml networkx numpy pillow pypdf"""
import io, json, struct, sys, zipfile
from pathlib import Path
import numpy as np
import pypdf, trimesh
from PIL import Image

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/3d-out")
WANT = json.loads((D / "want.json").read_text())
bad = 0
def check(name, ok, info=""):
    global bad
    bad += not ok
    print("✓" if ok else "✗", name, info if not ok else "")
def solid(x):
    """Every body with its place in the scene."""
    return [x] if isinstance(x, trimesh.Trimesh) else x.dump()
def facts(path, kind=None):
    bodies = solid(trimesh.load(path, file_type=kind)); pts = np.vstack([b.vertices for b in bodies])
    for b in bodies: b.merge_vertices()
    return sorted(pts.max(0) - pts.min(0)), sum(b.volume for b in bodies), all(b.is_watertight and b.is_winding_consistent for b in bodies), len(bodies)

for f in ("3mf", "stl", "obj", "ply", "glb"):
    size, vol, tight, n = facts(D / f"mix.{f}"); k = 1000 if f == "glb" else 1   # glTF is in metres
    check(f"{f}: size, volume, watertight", np.allclose(np.array(size) * k, sorted(WANT["size"]), atol=0.05) and abs(vol * k ** 3 / WANT["vol"] - 1) < 0.002 and tight, (size, vol, tight, WANT))
    if f in ("3mf", "glb"): check(f"{f}: {WANT['n']} bodies", n == WANT["n"], n)
b = (D / "mix.stl").read_bytes()
check("STL: length fits the number of triangles", len(b) == 84 + 50 * struct.unpack("<I", b[80:84])[0] and not b.startswith(b"solid"))
z = zipfile.ZipFile(D / "project.3mf")
check("3MF: intact, with the parts a slicer looks for", z.testzip() is None and {"[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"} <= set(z.namelist()), z.namelist())
model = z.read("3D/3dmodel.model").decode()
check("3MF: millimetres, names", 'unit="millimeter"' in model and "Name tag for keys" in model)
_, vol, tight, n = facts(D / "project.3mf"); check("project: the same bodies", tight and n == WANT["n"] and abs(vol / WANT["vol"] - 1) < 0.002, (vol, n))
e = zipfile.ZipFile(D / "each.zip"); check("ZIP: a file per model", len(e.namelist()) == 3 and all(facts(io.BytesIO(e.read(x)), "stl")[2] for x in e.namelist()), e.namelist())
size, _, tight, n = facts(D / "flag.3mf"); check("drawing: three closed bodies, 60 × 30 × 3 mm", tight and n == 3 and np.allclose(size, [3, 30, 60], atol=0.05), (size, tight, n))
size, _, tight, _ = facts(D / "light.stl"); check("light picture: closed, 100 mm wide, 3 mm thick", tight and abs(size[2] - 100) < 0.1 and abs(size[0] - 3) < 0.1, (size, tight))
im = Image.open(D / "picture.png"); check("picture: see-through corner, something in the middle", im.size == (1600, 1200) and im.getpixel((2, 2))[3] == 0 and im.getpixel((800, 640))[3] > 0, im.size)
p = pypdf.PdfReader(D / "sheet.pdf"); check("PDF: one landscape A4 page", len(p.pages) == 1 and abs(p.pages[0].mediabox.width - 842) < 2 and abs(p.pages[0].mediabox.height - 595.5) < 2)
print("failed:" if bad else "All checks passed", bad or "")
sys.exit(1 if bad else 0)
