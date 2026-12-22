"""Checks the fonts written by run.mjs with fontTools, HarfBuzz.
  pip install fonttools brotli uharfbuzz pymupdf
  python3 -I font/tests/verify.py /tmp/font-out
"""
import sys, io, glob, os, zipfile
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb

out, bad, n = sys.argv[1], 0, 0


def ok(c, name, extra=''):
    global bad, n
    n += 1
    if not c:
        bad += 1
        print('FAIL', name, extra)


def shape(font, text):
    buf = io.BytesIO()
    font.flavor = None
    font.save(buf)
    f = hb.Font(hb.Face(buf.getvalue()))
    b = hb.Buffer()
    b.add_str(text)
    b.guess_segment_properties()
    hb.shape(f, b)
    return [p.x_advance for p in b.glyph_positions], [f.glyph_to_string(i.codepoint) for i in b.glyph_infos]


def bounds(font):
    gs, r = font.getGlyphSet(), {}
    for name in font.getGlyphOrder():
        p = BoundsPen(gs)
        gs[name].draw(p)
        r[name] = p.bounds
    return r


def check(data, name):
    f = TTFont(io.BytesIO(data))
    for tag in f.keys():
        if tag not in ('GlyphOrder', 'EFsd'):
            f[tag]
    b = bounds(f)
    ok(f['maxp'].numGlyphs == len(f.getGlyphOrder()) == len(f['hmtx'].metrics), f'{name}: glyph counts agree')
    ok(bool(f.getBestCmap()), f'{name}: has a character map')
    ok({1, 2, 4, 6} <= {r.nameID for r in f['name'].names}, f'{name}: has all names')
    ys = [v for v in b.values() if v]
    top, bottom = max(v[3] for v in ys), min(v[1] for v in ys)
    # A static version of somebody else's font keeps its line metrics.
    ok(name.startswith('instance') or f['OS/2'].usWinAscent >= top - 1 and f['OS/2'].usWinDescent >= -bottom - 1, f'{name}: nothing is cut off on Windows', (top, bottom))
    return f, b


for path in sorted(glob.glob(os.path.join(out, '*'))):
    name, ext = os.path.basename(path), path.rsplit('.', 1)[-1]
    if ext in ('ttf', 'otf', 'woff', 'woff2'):
        f, b = check(open(path, 'rb').read(), name)
        want = {'ttf': (None, 'glyf'), 'otf': (None, 'CFF ')}.get(ext, (ext, 'glyf'))
        ok(f.flavor == want[0] and want[1] in f, f'{name}: right format', (f.flavor, f.keys()))
        if name.startswith('tpl-'):
            cm = f.getBestCmap()
            ok(all(ord(c) in cm and b[cm[ord(c)]] for c in 'AZaz09ÄÖÜäöüßéñçłžő€@&?!'), f'{name}: letters are drawn')
            adv, names = shape(f, 'AV')
            ok(adv[0] == f['hmtx'][names[0]][0] - 90, f'{name}: kerning works in HarfBuzz', adv)
            if ext != 'ttf':
                ref = bounds(TTFont(os.path.join(out, name.rsplit('.', 1)[0] + '.ttf')))
                worst = max(max(abs(p - q) for p, q in zip(v, ref[k])) for k, v in b.items() if v)
                ok(worst <= 1.5, f'{name}: same shapes as the TTF', worst)
        if name.startswith('handmade'):
            adv, names = shape(f, 'BA')
            ok(adv[0] == f['hmtx'][names[0]][0] - 25, f'{name}: kerning from the spacing view', adv)
            ok(shape(f, 'BÄ')[0][0] == adv[0], f'{name}: accents share the kerning')
            ok(shape(f, 'a\u0308')[1] in (['adieresis'], ['uni00E4']), f'{name}: a + mark becomes ä', shape(f, 'a\u0308')[1])
        if name == 'liga.ttf':
            got = [len(shape(f, w)[1]) for w in ('ff', 'fi', 'fl', 'ffi', 'ffl')]
            ok(got == [1] * 5, 'liga.ttf: f-ligatures replace the letters', got)
        if name.startswith('instance'):
            ok('fvar' not in f and 'gvar' not in f and f['OS/2'].usWeightClass == 700, f'{name}: static bold', f['OS/2'].usWeightClass)
        if name == 'subset.woff2':
            ok(set(f.getBestCmap()) == {ord(c) for c in 'Hallo Ärger'} | {32}, 'subset.woff2: only the asked characters', f.getBestCmap())
            ok(f['name'].getDebugName(1) == 'Renamed Übung' and f['name'].getDebugName(9) == 'Test Person', 'subset.woff2: names')
    elif ext == 'zip':
        z = zipfile.ZipFile(path)
        ok(z.testzip() is None, f'{name}: intact')
        fonts = [i for i in z.namelist() if i.endswith(('.otf', '.woff2'))]
        for i in fonts:
            check(z.read(i), f'{name}/{i}')
        if name == 'kit.zip':
            css = z.read('stylesheet.css').decode()
            ok(all(i in css for i in fonts) and 'http' not in css, 'kit.zip: stylesheet names every font and nothing external')
    elif ext == 'pdf':
        import pymupdf
        d = pymupdf.open(path)
        ok(len(d) >= 1 and len(d[0].get_drawings()) + len(d[0].get_fonts()) > 0, f'{name}: has content')
        d[0].get_pixmap(dpi=70).save(path + '.png')
print(f'{n - bad} passed, {bad} failed')
sys.exit(1 if bad else 0)
