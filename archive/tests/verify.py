#!/usr/bin/env python3
"""Checks the archives run.mjs wrote with other tools:  python3 -I tests/verify.py <workDir>
Uses Python's zipfile and tarfile, pyzipper (AES) and Info-ZIP's unzip."""
import shutil, struct, subprocess, sys, tarfile, zipfile
from pathlib import Path
import pyzipper

d = Path(sys.argv[1]); out, src = d / "out", d / "in"; n = bad = 0
def ok(what, good, info=""):
    global n, bad
    n += 1; bad += not good
    print(f"  {'✓' if good else '✗'} {what}{'' if good else f'  {info}'}")
def same(name, original, pw=None, opener=zipfile.ZipFile, src_pw=None, src_opener=None):
    """Every file of `original` is in `name`, byte for byte."""
    with opener(out / name) as a, (src_opener or opener)(src / original) as b:
        if pw: a.setpassword(pw.encode())
        if src_pw or pw: b.setpassword((src_pw or pw).encode())
        return all(a.read(i.filename) == b.read(i.filename) for i in b.infolist() if not i.is_dir())
def infozip(name, *args):
    r = subprocess.run(["unzip", "-tqq", *args, str(out / name)], capture_output=True, text=True)
    ok(f"{name}: unzip finds no errors", r.returncode == 0, r.stdout[-300:] + r.stderr[-300:])

AES = pyzipper.AESZipFile
for f in ("edited", "pasted", "nested", "saved", "unlocked", "tidy", "added", "download", "fromtar", "level0", "level1", "level9", "removed", "book", "aes256-open", "aes128-open", "zipcrypto-open", "stream-open"):
    p = out / f"{f}{'.epub' if f == 'book' else '.zip'}"
    with zipfile.ZipFile(p) as z: ok(f"{p.name}: zipfile finds no errors", z.testzip() is None and len(z.infolist()) > 0)
    infozip(p.name)
for f in ("level0.zip", "level1.zip", "level9.zip", "unlocked.zip"): ok(f"{f}: same data", same(f, "basic.zip"))
sizes = [(out / f"level{i}.zip").stat().st_size for i in (0, 1, 9)]; ok("levels differ", sizes[0] > sizes[1] >= sizes[2], sizes)
with zipfile.ZipFile(out / "level9.zip") as z:
    ok("comment kept", z.comment == b"Made by Python"); ok("pictures are only stored", z.getinfo("pics/blue.png").compress_type == 0); ok("folders kept", "empty/" in z.namelist())
    with zipfile.ZipFile(src / "basic.zip") as b: ok("dates kept", all(abs(z.getinfo(i.filename).date_time[4] - i.date_time[4]) == 0 and z.getinfo(i.filename).date_time[:4] == i.date_time[:4] for i in b.infolist() if not i.is_dir()))
with zipfile.ZipFile(out / "nested.zip") as z, zipfile.ZipFile(z.open("box/inner.zip")) as i: ok("nested change arrived", i.read("changed.txt") == b"inner file")

for f, pw in (("aes256", "geheim ü"), ("aes128", "geheim ü")):
    ok(f"{f}: untouched files kept", same(f"{f}-kept.zip", f"{f}.zip", pw, AES)); ok(f"{f}: password removed", same(f"{f}-open.zip", f"{f}.zip", None, zipfile.ZipFile, pw, AES))
    with AES(out / f"{f}-added.zip") as z: z.setpassword(pw.encode()); ok(f"{f}: added file has the same password", z.read("added.txt") == b"added" and z.getinfo("added.txt").flag_bits & 1 == 1 and z.read("secret.txt").startswith(b"The quick"))
for f in ("zipcrypto", "stream"):
    for k in ("kept", "added"): infozip(f"{f}-{k}.zip", "-P", "old pw")
    ok(f"{f}: untouched files kept", same(f"{f}-kept.zip", f"{f}.zip", "old pw")); ok(f"{f}: password removed", same(f"{f}-open.zip", f"{f}.zip", None, zipfile.ZipFile, "old pw"))
    with zipfile.ZipFile(out / f"{f}-added.zip") as z: ok(f"{f}: added file is protected", z.read("added.txt", b"old pw") == b"added" and z.getinfo("added.txt").flag_bits & 1 == 1)
ok("AES-256 lock", same("locked-aes.zip", "basic.zip", "new one", AES)); infozip("locked-zc.zip", "-P", "new one"); ok("ZipCrypto lock", same("locked-zc.zip", "basic.zip", "new one"))
with AES(out / "locked-aes.zip") as z: ok("all files locked with 256 bits", all(i.flag_bits & 1 and i.wz_aes_strength == 3 for i in z.infolist() if not i.is_dir()))
with AES(out / "exported.zip") as z: z.setpassword(b"export me"); ok("exported copy", z.read("Trip/a.txt") == b"two")

raw = (out / "book.epub").read_bytes(); nl, xl = struct.unpack("<HH", raw[26:30]); ok("EPUB starts with a plain mimetype", raw[30:58] == b"mimetypeapplication/epub+zip" and nl == 8 and xl == 0, raw[:60])
with zipfile.ZipFile(out / "lzma.zip") as z: ok("LZMA and BZIP2 kept", z.testzip() is None and z.getinfo("l.txt").compress_type == 14 and z.getinfo("b.txt").compress_type == 12)
with zipfile.ZipFile(out / "many.zip") as z: ok("70,000 files (ZIP64)", len(z.infolist()) == 70_000)
infozip("many.zip")
for f, top in (("t.tar", "prog"), ("t.tar.gz", "app")):
    with tarfile.open(out / f) as t, tarfile.open(src / f) as b:
        m = {i.name: i for i in t.getmembers()}
        ok(f"{f}: same data", all(t.extractfile(m[i.name.replace("app", top, 1)]).read() == b.extractfile(i).read() for i in b.getmembers() if i.isfile()))
        ok(f"{f}: modes, links, dates", m[f"{top}/run.sh"].mode == 0o755 and m[f"{top}/link"].linkname == "run.sh" and m[f"{top}/run.sh"].mtime == 1700000000, m.keys())
r = subprocess.run(["tar", "tzf", str(out / "exported.tar.gz")], capture_output=True, text=True); ok("GNU tar lists the export", r.returncode == 0 and "Trip/a.txt" in r.stdout, r.stderr)
with zipfile.ZipFile(out / "fromtar.zip") as z: i = z.getinfo("app/link"); ok("link in ZIP", (i.external_attr >> 28) == 0xA and z.read(i) == b"run.sh")
# 7-Zip itself checks the 7z files, where it is installed
seven = shutil.which("7z") or shutil.which("7zz")
if seven:
    for f, pw, name in (("changed.7z", "geheim", "added.txt"), ("plain.7z", "", "readme.txt"), ("exported.7z", "export me", "docs/manual.md")):
        r = subprocess.run([seven, "t", f"-p{pw}", str(out / f)], capture_output=True, text=True); ok(f"{f}: 7-Zip finds no error", r.returncode == 0, r.stdout + r.stderr)
        r = subprocess.run([seven, "l", "-slt", f"-p{pw}", str(out / f)], capture_output=True, text=True); ok(f"{f}: lists its files", f"Path = {name}" in r.stdout, r.stdout[-500:])
        if pw: r = subprocess.run([seven, "l", "-pwrong", str(out / f)], capture_output=True, text=True); ok(f"{f}: names are hidden", r.returncode != 0 and name not in r.stdout)
infozip("from-rar.zip")
with zipfile.ZipFile(out / "from-rar.zip") as z: ok("RAR to ZIP", z.testzip() is None and len(z.read("readme.txt")) == 9000 and z.comment.decode() == "Ein Kommentar\nzweite Zeile")
with AES(out / "from-locked-rar.zip") as z: z.setpassword(b"geheim"); ok("a protected RAR stays protected as a ZIP", len(z.read("readme.txt")) == 9000 and z.getinfo("readme.txt").flag_bits & 1 == 1)
with tarfile.open(out / "from-7z.tar") as t: ok("7z to TAR keeps links", t.getmember("link").linkname == "readme.txt")
print(f"{n - bad} of {n} passed"); sys.exit(bad > 0)
