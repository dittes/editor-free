#!/usr/bin/env python3
"""Independent check of Logo Studio's exports (no browser involved).
Usage: python3 tests/verify.py [dir]   (dir = output of tests/run.mjs, default /tmp/logo-out)
Uses lxml for SVG, Pillow for PNG/ICO alpha and sizes, zipfile for archives."""
import io, json, re, struct, sys, zipfile
from pathlib import Path
from lxml import etree
from PIL import Image

D = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/logo-out')
NS = '{http://www.w3.org/2000/svg}'
results = []
def check(name, ok, info=''):
    results.append(ok); print(('✓ ' if ok else '✗ ') + name + (f' ({info})' if info else ''))

def svg_checks(name, data, outlined=True):
    root = etree.fromstring(data)
    check(f'{name}: root is <svg>', root.tag == NS + 'svg')
    vb = (root.get('viewBox') or '').split()
    check(f'{name}: viewBox has 4 numbers', len(vb) == 4 and all(re.fullmatch(r'-?[\d.]+', v) for v in vb), ' '.join(vb))
    bad = [e.tag for e in root.iter() if isinstance(e.tag, str) and e.tag.replace(NS, '') in ('script', 'foreignObject', 'image')]
    check(f'{name}: no script/foreignObject/image', not bad, ','.join(bad))
    if outlined:
        texts = root.findall(f'.//{NS}text')
        check(f'{name}: text outlined (no <text>)', not texts, f'{len(texts)} <text>')
    paths = root.findall(f'.//{NS}path')
    check(f'{name}: every path has data', all(p.get('d') for p in paths), f'{len(paths)} paths')
    return root

def fills(root):
    out = set()
    for e in root.iter():
        if not isinstance(e.tag, str): continue
        for a in ('fill', 'stroke', 'stop-color'):
            v = e.get(a)
            if v and v not in ('none',) and not v.startswith('url('): out.add(v.lower())
    return out

def png_checks(name, data, longest=None, transparent=True):
    im = Image.open(io.BytesIO(data))
    check(f'{name}: PNG RGBA', im.mode == 'RGBA', im.mode)
    if longest: check(f'{name}: longest side {longest}', max(im.size) == longest, f'{im.size}')
    a = im.getchannel('A')
    w, h = im.size
    if transparent:
        corners = [a.getpixel(p) for p in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]]
        check(f'{name}: transparent corners', all(c == 0 for c in corners), str(corners))
    lo, hi = a.getextrema()
    check(f'{name}: has visible artwork', hi == 255, f'alpha {lo}-{hi}')
    return im

# ── single files ────────────────────────────────────────────────────────────
for f in ['emblem.svg', 'drawn-outlined.svg']:
    svg_checks(f, (D / f).read_bytes())
png_checks('emblem-2048.png', (D / 'emblem-2048.png').read_bytes(), 2048)
png_checks('drawn-1024.png', (D / 'drawn-1024.png').read_bytes(), 1024)

native = (D / 'roundtrip.logo.svg').read_bytes()
root = svg_checks('roundtrip.logo.svg', native, outlined=False)
meta = root.find(f'.//{NS}metadata')
blob = meta is not None and next((c for c in meta if 'logostudio' in str(c.tag)), None)
try:
    doc = json.loads(blob.text); ok = isinstance(doc.get('objects'), list) and 'artboard' in doc
except Exception as e:
    doc, ok = {}, False
check('native file: embedded editable document (JSON)', ok, f"{len(doc.get('objects', []))} objects")

# ── favicon pack ────────────────────────────────────────────────────────────
z = zipfile.ZipFile(D / 'favicons.zip')
check('favicons.zip: CRC ok', z.testzip() is None)
need = {'favicon.ico': None, 'favicon-16x16.png': 16, 'favicon-32x32.png': 32, 'apple-touch-icon.png': 180,
        'android-chrome-192x192.png': 192, 'android-chrome-512x512.png': 512, 'icon-maskable-512x512.png': 512,
        'icon.svg': None, 'site.webmanifest': None, 'favicon-snippet.html': None}
check('favicons.zip: all files present', set(need) <= set(z.namelist()), ', '.join(sorted(set(need) - set(z.namelist()))))
for n, s in need.items():
    if s:
        im = Image.open(io.BytesIO(z.read(n)))
        check(f'favicons/{n}: {s}×{s}', im.size == (s, s), str(im.size))
ico = z.read('favicon.ico')
reserved, typ, count = struct.unpack('<HHH', ico[:6])
sizes = sorted((ico[6 + 16 * i] or 256) for i in range(count))
check('favicon.ico: valid header', reserved == 0 and typ == 1)
check('favicon.ico: 16, 32, 48 px', sizes == [16, 32, 48], str(sizes))
icoimg = Image.open(io.BytesIO(ico))
check('favicon.ico: Pillow reads every size', sorted(s[0] for s in icoimg.info.get('sizes', [])) == [16, 32, 48])
man = json.loads(z.read('site.webmanifest'))
check('site.webmanifest: icons 192 + 512', {i['sizes'] for i in man.get('icons', [])} >= {'192x192', '512x512'})
snip = z.read('favicon-snippet.html').decode()
check('snippet links favicon and apple-touch-icon', 'rel="icon"' in snip and 'apple-touch-icon' in snip)
svg_checks('favicons/icon.svg', z.read('icon.svg'))

# ── colour variants ─────────────────────────────────────────────────────────
z = zipfile.ZipFile(D / 'variants.zip')
check('variants.zip: CRC ok', z.testzip() is None)
names = z.namelist()
for v, col in [('black', {'#000000', '#000'}), ('white', {'#ffffff', '#fff'})]:
    svgn = next((n for n in names if n.endswith(f'-{v}.svg')), None)
    pngn = next((n for n in names if re.search(f'-{v}-\\d+\\.png$', n)), None)
    check(f'variants: {v} SVG + PNG present', bool(svgn and pngn))
    if not svgn: continue
    r = svg_checks(f'variants/{svgn}', z.read(svgn))
    fs = fills(r)
    check(f'variants/{svgn}: only {v}', fs <= col, ','.join(sorted(fs)))
    im = png_checks(f'variants/{pngn}', z.read(pngn))
    b = im.tobytes()
    rgb = {b[i:i + 3] for i in range(0, len(b), 4) if b[i + 3] > 200}
    want = bytes((0, 0, 0) if v == 'black' else (255, 255, 255))
    check(f'variants/{pngn}: opaque pixels are pure {v}', rgb <= {want}, f'{len(rgb)} colours')
check('variants: full-colour SVG present', any(n.endswith('-color.svg') for n in names))

# ── brand kit ───────────────────────────────────────────────────────────────
z = zipfile.ZipFile(D / 'brandkit.zip')
check('brandkit.zip: CRC ok', z.testzip() is None)
names = z.namelist()
for folder in ['logo/', 'favicon/', 'social/', 'colors/', 'source/']:
    check(f'brandkit: {folder} present', any(n.startswith(folder) for n in names))
check('brandkit: README.txt', 'README.txt' in names)
cj = json.loads(z.read('colors/colors.json'))
check('brandkit: colors.json parses', bool(cj), str(cj)[:80])
check('brandkit: colors.css has custom properties', '--' in z.read('colors/colors.css').decode())
cover = next(n for n in names if 'cover' in n)
check('brandkit: cover image 1500×500', Image.open(io.BytesIO(z.read(cover))).size == (1500, 500))
prof = next(n for n in names if 'profile' in n)
check('brandkit: profile picture 400×400', Image.open(io.BytesIO(z.read(prof))).size == (400, 400))
src = next(n for n in names if n.startswith('source/'))
check('brandkit: source file reopens (has metadata)', b'logostudio' in z.read(src))
for n in names:
    if n.endswith('.svg'): etree.fromstring(z.read(n))
    if n.endswith('.png'): Image.open(io.BytesIO(z.read(n))).verify()
check('brandkit: every SVG and PNG parses', True, f'{len(names)} files')

# Mockups: size, real colours, and the logo is really on the products
def mock(name, data):
    im = Image.open(io.BytesIO(data)).convert('RGB')
    check(f'{name}: 2000×1500', im.size == (2000, 1500))
    lo, hi = im.convert('L').getextrema()
    check(f'{name}: has light and dark parts', lo < 90 and hi > 190, f'{lo}–{hi}')
mock('mockup-shirt.jpg', (D / 'mockup-shirt.jpg').read_bytes())
z = zipfile.ZipFile(D / 'mockups.zip')
check('mockups.zip: CRC ok, 8 pictures', z.testzip() is None and len(z.namelist()) == 8, ', '.join(z.namelist()))
for n in z.namelist():
    mock(n, z.read(n))

print(f'\n{sum(results)}/{len(results)} checks passed')
sys.exit(0 if all(results) else 1)
