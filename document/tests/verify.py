"""Checks the files that run.mjs saved: python3 tests/verify.py <workDir>

- python-docx opens every .docx, LibreOffice lays it out on as many pages as the app did;
- every PDF is rendered (PDFium) and each letter has to leave ink where its text is, fonts are embedded,
  links and bookmarks are there;
- the edited report has its comments, tracked changes, footnote and margins in the XML.
Needs python-docx, pdfplumber, pypdf, numpy and LibreOffice.
"""
import glob, os, re, subprocess, sys, tempfile, unicodedata, zipfile
from concurrent.futures import ThreadPoolExecutor
from xml.dom import minidom

import numpy as np
import pdfplumber
from docx import Document
from pypdf import PdfReader

D = sys.argv[1]
fails = []


def ok(name, good, info=''):
    print(f"  {'✓' if good else '✗'} {name}{'' if good else f'  {info}'}")
    if not good: fails.append(name)


def missing(path, scale=3):
    """Letters of a PDF that are not drawn: (count of letters, [(page, letter, font)])."""
    n, out = 0, []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages[:6]:
            im = np.asarray(page.to_image(resolution=72 * scale).original.convert('L')).astype(np.int16)
            for c in page.chars:
                if unicodedata.category(c['text'][0])[0] in 'ZC' or not c['upright']: continue
                n += 1
                box = im[max(0, int(c['top'] * scale)):int(c['bottom'] * scale) + 1, max(0, int(c['x0'] * scale)):int(c['x1'] * scale) + 1]
                if box.size and box.max() - box.min() < 12: out.append((page.page_number, c['text'], c['fontname']))
    return n, out


docs, pdfs = sorted(glob.glob(f'{D}/*.docx')), sorted(p for p in glob.glob(f'{D}/*.pdf'))
print('DOCX')
for f in docs:
    try:
        d = Document(f)
        with zipfile.ZipFile(f) as z:
            for n in z.namelist():
                if n.endswith(('.xml', '.rels')): minidom.parseString(z.read(n))
        ok(f'{os.path.basename(f)}: python-docx opens it, {len(d.paragraphs)} paragraphs', True)
    except Exception as e: ok(os.path.basename(f), False, repr(e))


def convert(part):
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(['soffice', f'-env:UserInstallation=file://{t}', '--headless', '--convert-to', 'pdf', '--outdir', f'{D}/lo', *part], check=True, capture_output=True, timeout=100)


print('Pages in LibreOffice')
with_pages = [f for f in docs if os.path.exists(f[:-5] + '.pages')]
with ThreadPoolExecutor(3) as ex: list(ex.map(convert, [with_pages[i::3] for i in range(3) if with_pages[i::3]]))
for f in with_pages:
    want, got = int(open(f[:-5] + '.pages').read()), len(PdfReader(f'{D}/lo/{os.path.basename(f)[:-5]}.pdf').pages)
    ok(f'{os.path.basename(f)}: {want} pages', want == got, f'LibreOffice has {got}')

print('PDF')
for f in pdfs:
    n, out = missing(f)
    r = PdfReader(f); fonts = {}
    for p in r.pages:
        for v in (p['/Resources'].get('/Font') or {}).values(): fonts[v.idnum] = v.get_object()
    emb = all('/FontFile2' in x['/DescendantFonts'][0].get_object()['/FontDescriptor'] for x in fonts.values() if '/DescendantFonts' in x)
    ok(f'{os.path.basename(f)}: {len(r.pages)} pages, all {n} letters drawn, {len(fonts)} fonts embedded', n > 20 and not out and emb and fonts, (out[:8], emb, n))
    if 'report' in f: ok(f'{os.path.basename(f)}: bookmarks', len(r.outline) > 0)
links = [a.get_object().get('/A', {}).get('/URI') for p in PdfReader(f'{D}/report-edited.pdf').pages for a in p.get('/Annots') or []]
ok('report-edited.pdf: link', 'https://example.org/a?b=1&c=2' in links, links)

print('Edited report')
with zipfile.ZipFile(f'{D}/report-edited.docx') as z:
    names, X = z.namelist(), {n: z.read(n).decode() for n in z.namelist() if n.endswith(('.xml', '.rels'))}
b, c = X['word/document.xml'], X['word/comments.xml']
ok('comments', all(x in c for x in ('Please check this number.', 'Second comment', 'An answer')) and c.count('<w:comment ') == 3)
ids = set(re.findall(r'<w:comment [^>]*w:id="(\d+)"', c)); ok('every comment is anchored', ids == set(re.findall(r'<w:commentRangeStart w:id="(\d+)"', b)) == set(re.findall(r'<w:commentRangeEnd w:id="(\d+)"', b)))
ok('reply belongs to its comment', any('paraIdParent' in v for k, v in X.items() if 'commentsExtended' in k))
ok('tracked changes with author', 'w:author="Ann"' in b and b.count('<w:ins ') >= 2 and b.count('<w:delText') >= 2)
ok('footnote', 'A new footnote' in X['word/footnotes.xml'] and 'w:footnoteReference' in b)
d = Document(f'{D}/report-edited.docx'); ok('margin 90 pt', round(d.sections[0].left_margin.pt) == 90); ok('comments through python-docx', len(list(d.comments)) == 3)
s = Document(f'{D}/sections.docx').sections; ok('portrait and landscape section', len(s) == 2 and s[0].page_width < s[0].page_height and s[1].page_width > s[1].page_height)
ok('picture description', 'descr="A sun"' in zipfile.ZipFile(f'{D}/picture.docx').read('word/document.xml').decode())
same, edited = (zipfile.ZipFile(f'{D}/control-{x}.docx').read('word/document.xml').decode() for x in ('same', 'edited'))
ok('content controls unchanged', same.count('<w:sdt>') == 2 and 'dropDownList' in same and 'dataBinding' in same)
ok('content controls after editing', edited.count('<w:sdt>') == 2 and 'dropDownList' in edited and 'dataBinding' not in edited and re.search(r'<w:sdtContent>.*Bound one.*Bound two edited.*</w:sdtContent>', edited))
print(f"\n{'All fine' if not fails else f'{len(fails)} failed: ' + '; '.join(fails)}"); sys.exit(bool(fails))
