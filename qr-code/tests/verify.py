#!/usr/bin/env python3
"""Independent check of QR Studio's exports, with no browser involved.
Usage: python3 tests/verify.py [dir]   (dir = output of tests/run.mjs, default /tmp/qr-out)
SVG via ElementTree, PNG/WebP via Pillow, decoding via pyzbar (zbar), PDF via pypdf, ZIP via zipfile.
Every decoded code must equal the payload the app showed (expected.json written by run.mjs).
Needs: pip install pillow pyzbar pypdf cairosvg (and the libzbar0 system package)."""
import io, json, sys, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image
from pyzbar.pyzbar import decode, ZBarSymbol

D = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/qr-out')
NS = '{http://www.w3.org/2000/svg}'
expected = json.loads((D / 'expected.json').read_text())
results = []
def check(name, ok, info=''):
    results.append(bool(ok)); print(('✓ ' if ok else '✗ ') + name + (f' ({info})' if info else ''))

def zbar_text(raw: bytes) -> str:
    # zbar guesses the byte encoding; UTF-8 text is sometimes read as Shift-JIS. Undo that guess.
    for enc in ('utf-8',):
        try: return raw.decode(enc)
        except UnicodeDecodeError: pass
    return raw.decode('latin-1')

def read_code(im: Image.Image):
    im = im.convert('RGBA')
    flat = Image.new('RGB', im.size, 'white'); flat.paste(im, mask=im.split()[3])
    g = flat.convert('L')
    for w in (800, 500, 1200, g.width):
        h = round(g.height * w / g.width)
        res = decode(g.resize((w, h), Image.LANCZOS), symbols=[ZBarSymbol.QRCODE])
        if res:
            txt = zbar_text(res[0].data)
            if not txt.isascii():  # zbar guesses a legacy charset for UTF-8 bytes: reverse that guess
                for enc in ('shift_jis', 'gbk', 'big5', 'euc_kr', 'latin-1'):
                    try: txt = txt.encode(enc).decode('utf-8'); break
                    except (UnicodeEncodeError, UnicodeDecodeError): pass
            return txt
    return None

def svg_to_png(data: bytes, width=900):
    import cairosvg
    return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=data, output_width=width, background_color='white')))

def svg_checks(name, data):
    root = ET.fromstring(data)
    check(f'{name}: root is <svg>', root.tag == NS + 'svg')
    vb = (root.get('viewBox') or '').split()
    check(f'{name}: viewBox', len(vb) == 4, ' '.join(vb))
    bad = [e.tag for e in root.iter() if e.tag.replace(NS, '') in ('script', 'foreignObject')]
    check(f'{name}: no script/foreignObject', not bad)
    check(f'{name}: has paths', len(root.findall(f'.//{NS}path')) > 0)
    return root

# SVG
for f in ('url.svg', 'vcard.svg'):
    data = (D / f).read_bytes()
    svg_checks(f, data)
    got = read_code(svg_to_png(data))
    check(f'{f}: decodes to the payload', got == expected[f], repr(got)[:80])

# Native save keeps its editable data
root = ET.fromstring((D / 'native.svg').read_bytes())
meta = root.find(f'.//{NS}metadata')
check('native.svg: carries qrstudio metadata', meta is not None and 'qrstudio' in ET.tostring(meta, encoding='unicode'))

# PNG / WebP
for f, w in (('url.png', 1200), ('wifi.png', 1024), ('logo.png', 1024), ('url.webp', 800)):
    im = Image.open(D / f)
    check(f'{f}: format {im.format}, {im.width} px wide', im.width == w and im.format in ('PNG', 'WEBP'), f'{im.width}x{im.height}')
    got = read_code(im)
    check(f'{f}: decodes to the payload', got == expected[f], repr(got)[:80])

# PDF
from pypdf import PdfReader
for f in ('url.pdf', 'framed.pdf'):
    r = PdfReader(D / f)
    box = r.pages[0].mediabox
    check(f'{f}: one vector page', len(r.pages) == 1 and float(box.width) > 50, f'{float(box.width):.0f}x{float(box.height):.0f} pt')
    if f == 'framed.pdf':
        check(f'{f}: CTA text embedded', 'SCAN ME' in r.pages[0].extract_text())
try:
    import fitz  # optional: render the PDF and decode it
    doc = fitz.open(D / 'framed.pdf'); pix = doc[0].get_pixmap(dpi=200)
    got = read_code(Image.open(io.BytesIO(pix.tobytes('png'))))
    check('framed.pdf: rendered page decodes to the payload', got == expected['framed.pdf'], repr(got)[:80])
    from pyzbar.pyzbar import decode as zbar
    for f in ('labels.pdf', 'labels-list.pdf'):
        doc = fitz.open(D / f); found = []
        for pg in doc:
            for q in zbar(Image.open(io.BytesIO(pg.get_pixmap(dpi=250).tobytes('png')))): found.append(q.data.decode())
        check(f'{f}: every label scans', sorted(found) == sorted(expected[f]), f'{len(found)} of {len(expected[f])} codes on {len(doc)} pages')
        if f == 'labels.pdf': check(f'{f}: text beside the codes', 'Invoice 17' in doc[0].get_text())
except ImportError:
    print('  (PyMuPDF not installed: PDF decode skipped)')

# Batch ZIP
z = zipfile.ZipFile(D / 'batch.zip')
names = z.namelist()
svgs = sorted(n for n in names if n.endswith('.svg')); pngs = sorted(n for n in names if n.endswith('.png'))
check('batch.zip: index.csv + one SVG and PNG per row', 'index.csv' in names and len(svgs) == len(pngs) == len(expected['batch.zip']), ', '.join(names))
got = [read_code(Image.open(io.BytesIO(z.read(n)))) for n in pngs]
check('batch.zip: every PNG decodes to its row', got == expected['batch.zip'], repr(got))
got = [read_code(svg_to_png(z.read(n))) for n in svgs]
check('batch.zip: every SVG decodes to its row', got == expected['batch.zip'], repr(got))

print(f'\n{sum(results)}/{len(results)} checks passed')
sys.exit(0 if all(results) else 1)
