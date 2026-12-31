#!/usr/bin/env python3
"""Checks the files that tests/run.mjs saved, with tools that do not share any code with the app.

  python3 tests/verify.py outDir        (needs: pip install epubcheck, plus Java; pypdf is optional)
"""
import sys
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

from epubcheck import EpubCheck

out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print(("✓" if ok else "✗"), name, info if not ok else "")


def errors_in(path):
    return [str(m) for m in EpubCheck(str(path)).messages if m.level in ("FATAL", "ERROR")]


books = sorted(out.glob("*.epub"))
check("there are saved books", bool(books), str(out))
for book in books:
    errors = errors_in(book)
    check(f"{book.name}: epubcheck finds no errors", not errors, str(errors)[:600])
    with zipfile.ZipFile(book) as z:
        first = z.infolist()[0]
        check(f"{book.name}: mimetype comes first and is stored",
              first.filename == "mimetype" and first.compress_type == zipfile.ZIP_STORED and z.read(first) == b"application/epub+zip")
        check(f"{book.name}: the ZIP is intact", z.testzip() is None)
        root = ET.fromstring(z.read("META-INF/container.xml"))
        opf_path = root.find(".//{*}rootfile").get("full-path")
        opf = ET.fromstring(z.read(opf_path))
        items = opf.findall(".//{*}manifest/{*}item")
        base = opf_path.rpartition("/")[0]
        names = set(z.namelist())
        check(f"{book.name}: EPUB 3 with contents for old and new readers",
              opf.get("version") == "3.0" and any("nav" in (i.get("properties") or "").split() for i in items)
              and any(i.get("media-type") == "application/x-dtbncx+xml" for i in items))
        for item in items:
            if item.get("media-type") == "application/xhtml+xml":
                ET.fromstring(z.read(f"{base}/{item.get('href')}" if base else item.get("href")))


class Refs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.links, self.sources = set(), set(), []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "a" and (a.get("href") or "").startswith("#"):
            self.links.add(a["href"][1:])
        if tag == "img":
            self.sources.append(a.get("src") or "")


for page in sorted(out.glob("*.html")):
    refs = Refs()
    refs.feed(page.read_text(encoding="utf-8"))
    check(f"{page.name}: links inside the page work", refs.links <= refs.ids, str(refs.links - refs.ids))
    check(f"{page.name}: pictures are inside the file", all(s.startswith("data:") for s in refs.sources))

for archive in sorted(out.glob("*.zip")):
    with zipfile.ZipFile(archive) as z:
        texts = [n for n in z.namelist() if n.endswith(".md")]
        check(f"{archive.name}: one Markdown file with its pictures", len(texts) == 1 and len(z.namelist()) > 1 and z.testzip() is None)
        text = z.read(texts[0]).decode("utf-8")
        check(f"{archive.name}: chapters are headings", "\n# " in "\n" + text)

for picture in sorted(out.glob("desktop-*.jpg")):
    check(f"{picture.name}: is a JPEG", picture.read_bytes()[:3] == b"\xff\xd8\xff")

for doc in sorted(out.glob("*.docx")):
    with zipfile.ZipFile(doc) as z:
        W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        parts = {n: ET.fromstring(z.read(n)) for n in z.namelist() if n.endswith((".xml", ".rels"))}
        body = parts["word/document.xml"]
        used = {n.get(W + "val") for n in body.iter(W + "pStyle")}
        known = {n.get(W + "styleId") for n in parts["word/styles.xml"].iter(W + "style")}
        marks = [n.get(W + "name") for n in body.iter(W + "bookmarkStart")]
        targets = {n.get(W + "anchor") for n in body.iter(W + "hyperlink")} - {None}
        rel = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
        ids = {n.get("Id") for n in parts["word/_rels/document.xml.rels"]}
        refs = {v for n in body.iter() for k, v in n.attrib.items() if k.startswith(rel)}
        check(f"{doc.name}: headings use Word's styles", "Heading1" in used and used <= known, str(used - known))
        check(f"{doc.name}: links and contents lead somewhere", targets <= set(marks) and len(marks) == len(set(marks)), str(targets - set(marks)))
        check(f"{doc.name}: pictures and web links are there", refs <= ids and not any(c.tag == W + "tc" and (len(c) < 2 or c[-1].tag != W + "p") for c in body.iter()), str(refs - ids))

try:
    from pypdf import PdfReader
except ImportError:
    print("- pypdf is not installed, PDFs are not checked")
else:
    for pdf in sorted(out.glob("*.pdf")):
        reader = PdfReader(pdf)
        width, height = (float(v) for v in reader.pages[0].mediabox[2:])
        check(f"{pdf.name}: A5 pages with real text", abs(width - 419.5) < 2 and abs(height - 595.3) < 2
              and "Chapter" in "".join(p.extract_text() for p in reader.pages), f"{width} x {height}")

print("all good" if not failed else f"{failed} checks failed")
sys.exit(1 if failed else 0)
