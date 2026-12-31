#!/usr/bin/env python3
"""Archives for run.mjs, made with other tools:  python3 -I tests/fixtures.py <workDir>/in
Needs pyzipper, Info-ZIP's zip, and Pillow."""
import gzip, io, os, random, shutil, struct, subprocess, sys, tarfile, zipfile
from pathlib import Path
import pyzipper
from PIL import Image

out = Path(sys.argv[1]).resolve(); shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
rnd = random.Random(7)
text = ("The quick brown fox jumps over the lazy dog. " * 40 + "\n").encode()
noise = rnd.randbytes(300_000)
png = io.BytesIO(); Image.new("RGB", (320, 200), (30, 140, 200)).save(png, "PNG"); png = png.getvalue()

with zipfile.ZipFile(out / "basic.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("readme.txt", text); z.writestr("docs/manual.md", "# Manual\r\nline two\r\n"); z.writestr("docs/deep/er/data.json", '{"a": 1}')
    z.writestr("pics/blue.png", png, zipfile.ZIP_STORED); z.writestr("pics/größe – 日本.png", png); z.mkdir("empty"); z.writestr("noise.bin", noise)
    z.writestr("page.html", "<script>window.hacked = 1</script><h1>Hi</h1>"); z.writestr("evil.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="window.hacked=2"><script>window.hacked=3</script><rect width="40" height="40" fill="red"/></svg>')
    z.comment = "Made by Python".encode()

inner = io.BytesIO()
with zipfile.ZipFile(inner, "w", zipfile.ZIP_DEFLATED) as z: z.writestr("inside.txt", "inner file")
with zipfile.ZipFile(out / "nested.zip", "w") as z: z.writestr("box/inner.zip", inner.getvalue()); z.writestr("note.txt", "outer")

for name, strength in (("aes256.zip", 256), ("aes128.zip", 128)):
    with pyzipper.AESZipFile(out / name, "w", compression=pyzipper.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as z:
        z.setpassword("geheim ü".encode()); z.setencryption(pyzipper.WZ_AES, nbits=strength)
        z.writestr("secret.txt", text); z.writestr("dir/noise.bin", noise); z.writestr("tiny.txt", "x")
work = out / "w"; work.mkdir()
(work / "secret.txt").write_bytes(text); (work / "noise.bin").write_bytes(noise)
subprocess.run(["zip", "-q", "-P", "old pw", str(out / "zipcrypto.zip"), "secret.txt", "noise.bin"], cwd=work, check=True)
# Written to a pipe, so sizes follow the data
with open(out / "stream.zip", "wb") as f: f.write(subprocess.run(["zip", "-q", "-P", "old pw", "-", "secret.txt", "noise.bin"], cwd=work, check=True, stdout=subprocess.PIPE).stdout)
with open(out / "plainstream.zip", "wb") as f: f.write(subprocess.run(["zip", "-q", "-fd", "-", "secret.txt", "noise.bin"], cwd=work, check=True, stdout=subprocess.PIPE).stdout)

# Junk, unsafe paths, duplicates, Windows-only problems
import warnings; warnings.simplefilter("ignore")
with zipfile.ZipFile(out / "messy.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for n in ("a.txt", "__MACOSX/._a.txt", ".DS_Store", "sub/.DS_Store", "../../evil.txt", "dup.txt", "dup.txt", "Case.txt", "case.txt", "what?.txt", "con.txt", "setup.exe", "same1.txt", "x" * 250 + ".txt"):
        z.writestr(n, "same content" if n in ("a.txt", "same1.txt") else n + str(rnd.random()))

# Names in DOS code page 437 and in Shift JIS, without the UTF-8 flag
def raw_names(path, names):
    with zipfile.ZipFile(path, "w") as z:
        for i, _ in enumerate(names): z.writestr(f"{i:0{len(names[i])}d}", f"file {i}")
    b = path.read_bytes()
    for i, n in enumerate(names): b = b.replace(f"{i:0{len(n)}d}".encode(), n)
    path.write_bytes(b)
raw_names(out / "cp437.zip", ["Übersicht.txt".encode("cp437"), "Straße.txt".encode("cp437")])
raw_names(out / "sjis.zip", ["資料データ.txt".encode("shift_jis"), "写真テスト.txt".encode("shift_jis")])

full = (out / "basic.zip").read_bytes()
(out / "cut.zip").write_bytes(full[:full.rindex(b"PK\x01\x02") - 700])       # directory missing
bad = bytearray(full); at = bad.index(b"readme.txt") + 14; bad[at] ^= 0x55; (out / "flipped.zip").write_bytes(bad)
(out / "sfx.exe").write_bytes(b"MZ" + bytes(5000) + full)
(out / "text.zip").write_bytes(b"this is not an archive"); (out / "blank.zip").write_bytes(b"PK\x05\x06" + bytes(18)); (out / "x.rar").write_bytes(b"Rar!\x1a\x07\x01\x00" + bytes(40))
(out / "log.txt.gz").write_bytes(gzip.compress(text) + gzip.compress(b"second member"))

for name, mode in (("t.tar", "w"), ("t.tar.gz", "w:gz")):
    with tarfile.open(out / name, mode, format=tarfile.PAX_FORMAT) as t:
        def add(n, data=b"", **kw):
            i = tarfile.TarInfo(n); i.size = len(data); i.mtime = 1700000000; i.mode = 0o644
            for k, v in kw.items(): setattr(i, k, v)
            t.addfile(i, io.BytesIO(data))
        add("app/", type=tarfile.DIRTYPE, mode=0o755); add("app/run.sh", b"#!/bin/sh\necho hi\n", mode=0o755); add("app/" + "long/" * 30 + "ünï.txt", text)
        add("app/link", type=tarfile.SYMTYPE, linkname="run.sh"); add("app/noise.bin", noise)
with tarfile.open(out / "gnu.tar", "w", format=tarfile.GNU_FORMAT) as t:
    i = tarfile.TarInfo("d/" * 80 + "f.txt"); i.size = 3; t.addfile(i, io.BytesIO(b"abc"))

# An unusual compression: kept, but not readable
with zipfile.ZipFile(out / "lzma.zip", "w") as z: z.writestr("l.txt", text, zipfile.ZIP_LZMA); z.writestr("b.txt", text, zipfile.ZIP_BZIP2); z.writestr("ok.txt", "fine")

# Formats that 7-Zip reads for the app; RAR and 7z are ready-made in tests/files
import bz2, lzma
(out / "sample.tar.xz").write_bytes(lzma.compress(gzip.decompress((out / "t.tar.gz").read_bytes()))); (out / "log.txt.bz2").write_bytes(bz2.compress(text))
def cpio(name, data):
    head = "070701" + "".join(f"{v:08X}" for v in (1, 0o100644 if data else 0, 0, 0, 1, 1700000000 if data else 0, len(data), 0, 0, 0, 0, len(name) + 1, 0))
    b = head.encode() + name.encode() + b"\0"; b += bytes(-len(b) % 4) + data; return b + bytes(-len(b) % 4)
(out / "old.cpio").write_bytes(cpio("hello.txt", b"hi cpio") + cpio("TRAILER!!!", b""))

# An EPUB skeleton: "mimetype" must stay first, stored and without extra fields
with zipfile.ZipFile(out / "book.epub", "w", zipfile.ZIP_DEFLATED) as z: z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED); z.writestr("META-INF/container.xml", "<container/>")

# ZIP64 through the number of files
with zipfile.ZipFile(out / "many.zip", "w") as z:
    for i in range(70_000): z.writestr(f"d{i % 50}/f{i}.txt", b"")
shutil.rmtree(work)
print(sorted(p.name for p in out.iterdir()))
