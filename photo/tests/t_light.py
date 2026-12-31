# Straighten, the light and colour sliders, tone curve, TIFF and RAW, project files, unsaved work, batch look.
import asyncio, io, struct, zipfile
from common import *
from PIL import Image

bad = []
def ok(name, cond, info=''):
    if not cond: bad.append(name); print('FAIL', name, info)

def fake_raw():
    jpg = open(FIX + 'photo.jpg', 'rb').read()
    im = Image.open(io.BytesIO(jpg)); b = io.BytesIO(); im.save(b, 'JPEG')          # without its Exif block
    tags = [(256, 3, 1, 100), (257, 3, 1, 100), (274, 3, 1, 6), (50706, 1, 4, 1)]
    ifd = struct.pack('<H', len(tags)) + b''.join(struct.pack('<HHII', *t) for t in tags) + b'\0' * 4
    return b'II*\0' + struct.pack('<I', 8) + ifd + b'\0' * 40 + b.getvalue(), im.size

async def put(pg, data, name):
    return await pg.evaluate("async ([a, n]) => { const d = await photoStudio.openBytes(new Uint8Array(a), n); return d && [d.naturalWidth, d.naturalHeight]; }", [list(data), name])

async def main():
    async with async_playwright() as p:
        b, pg, errs = await launch(p)
        im = Image.open(FIX + 'photo.jpg').convert('RGB')
        for comp in ('raw', 'tiff_lzw', 'tiff_deflate'):
            f = io.BytesIO(); im.save(f, 'TIFF', compression=comp)
            ok('TIFF ' + comp, await put(pg, f.getvalue(), 'a.tif') == list(im.size))
        px = await pg.evaluate("() => { const c = photoStudio.ops.renderDoc(photoStudio.state.active); return [...c.getContext('2d').getImageData(300, 200, 1, 1).data].slice(0, 3); }")
        ok('TIFF colours', max(abs(a - c) for a, c in zip(px, im.getpixel((300, 200)))) <= 2, px)
        raw, (w, h) = fake_raw()
        ok('RAW preview, turned upright', await put(pg, raw, 'a.dng') == [h, w])

        # sliders and curves on a grey ramp and a dull colour
        r = await pg.evaluate("""async () => {
          const { applyAdjustments } = await import('./js/pixels.js'), { curveTable } = await import('../shared/curves.js'), { ADJUST_DEFAULTS } = await import('./js/doc.js');
          const run = (adj, col) => { const i = new ImageData(new Uint8ClampedArray([...col, 255, ...col, 255, ...col, 255, ...col, 255]), 2, 2); applyAdjustments(i, { ...ADJUST_DEFAULTS, ...adj }); return [...i.data.slice(0, 3)]; };
          const g = v => [v, v, v];
          const t = curveTable([[0, 0], [0.3, 0.05], [0.4, 0.9], [1, 1]]);
          return { id: run({}, [12, 130, 240]), sh: [run({ shadows: 80 }, g(40))[0], run({ shadows: 80 }, g(245))[0]], hl: [run({ highlights: -80 }, g(230))[0], run({ highlights: -80 }, g(30))[0]],
            vib: run({ vibrance: 80 }, [140, 120, 110]), tint: run({ tint: 100 }, g(128)), curve: run({ curve: { r: [[0, 1], [1, 0]] } }, [0, 100, 255]), mono: t.every((v, i) => !i || v >= t[i - 1] - 1e-3),
            half: run({ filterPreset: 'bw', filterStrength: 50 }, [200, 100, 50]), full: run({ filterPreset: 'bw' }, [200, 100, 50]) };
        }""")
        ok('defaults change nothing', r['id'] == [12, 130, 240], r['id'])
        ok('shadows', r['sh'][0] > 55 and abs(r['sh'][1] - 245) < 3, r['sh'])
        ok('highlights', r['hl'][0] < 205 and abs(r['hl'][1] - 30) < 3, r['hl'])
        ok('vibrance', max(r['vib']) - min(r['vib']) > 40, r['vib'])
        ok('tint', r['tint'][1] < r['tint'][0], r['tint'])
        ok('one-channel curve', r['curve'] == [255, 100, 255], r['curve'])
        ok('steep curves never turn back', r['mono'])
        ok('filter strength', len(set(r['full'])) == 1 and len(set(r['half'])) == 3, [r['half'], r['full']])

        # a blur box keeps covering its spot when the photo is straightened, turned and flipped
        await open_fixture(pg, 'photo.jpg')
        r = await pg.evaluate("""() => {
          const d = photoStudio.state.active, spot = d.toNatural(.4, .3);
          d.change('x', () => d.objects.push({ id: 'b', type: 'redactBlur', x: .35, y: .25, w: .1, h: .1, strength: .5 }));
          const covers = () => { const o = d.findObject('b').obj; for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { const n = d.toNatural(o.x + o.w * i / 20, o.y + o.h * j / 20); if (Math.hypot(n[0] - spot[0], n[1] - spot[1]) < 12) return true; } return false; };
          const out = [covers()];
          d.change('s', () => d.setStraighten(17)); out.push(covers());
          d.change('r', () => d.rotateBy(1)); out.push(covers());
          d.change('f', () => d.flip(true)); out.push(covers(), d.straighten);
          const c = photoStudio.ops.renderDoc(d, { width: 400, height: 300 }), a = c.getContext('2d').getImageData(0, 0, 400, 300).data;
          let empty = 0; for (let i = 3; i < a.length; i += 4) if (a[i] < 255) empty++;
          return [...out, empty];
        }""")
        ok('blur box follows', r[:4] == [True] * 4, r); ok('flip mirrors the angle', r[4] == -17, r); ok('no empty corners', r[5] == 0, r)

        # project file and unsaved copy bring everything back
        r = await pg.evaluate("""async () => {
          const s = photoStudio, d = s.state.active, P = await import('./js/project.js');
          const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 40, 40);
          d.change('p', () => { d.patches.push({ asset: d.addAsset(null, 'patch', c), x: 10, y: 10, w: 40, h: 40 }); d.adjustments.clarity = 30; d.adjustments.grain = 40; });
          d.sourceName = 'shot.nef';
          const file = await P.writeProject(d), e = await P.readProject(file);
          const px = q => s.ops.renderDoc(q, { width: 300, height: 300 }).getContext('2d').getImageData(0, 0, 300, 300).data, A = px(d), B = px(e);
          let m = 0; for (let i = 0; i < A.length; i++) m = Math.max(m, Math.abs(A[i] - B[i]));
          e.name = 'renamed.photo'; const again = await P.readProject(await P.writeProject(e));
          return [m, P.isProject(file), e.objects.length, e.patches.length, again.sourceName, again.name];
        }""")
        ok('project file', r == [0, True, 1, 1, 'shot.nef', 'renamed.photo'], r)
        await pg.wait_for_timeout(3800)
        await pg.reload(); await pg.wait_for_selector('.start-unsaved .recent')
        await pg.click('.start-unsaved .recent'); await pg.wait_for_function('photoStudio.state.active')
        ok('unsaved work comes back', await pg.evaluate("photoStudio.state.active.dirty && photoStudio.state.active.straighten === -17"))
        await pg.evaluate("void photoStudio.saveProject()")
        await pg.wait_for_timeout(1500)
        ok('saved work is forgotten', await pg.evaluate("photoStudio.state.active.name.endsWith('.photo') && !photoStudio.state.active.dirty"))

        # crop: ratio turned to portrait, straighten slider
        await open_fixture(pg, 'photo.jpg')
        await pg.keyboard.press('c')
        await pg.get_by_role('button', name='16:9').click(); await pg.get_by_role('button', name='Turn', exact=True).click()
        r = await pg.evaluate("() => { const v = photoStudio.viewer, d = v.cropDraft, o = v.doc.oriented; return [photoStudio.state.cropAspect, d.w * o.W / (d.h * o.H)]; }")
        ok('turned ratio', r[0] == '9:16' and abs(r[1] - 9 / 16) < .01, r)
        await pg.evaluate("() => { const n = document.querySelector('#inspector input[aria-label=Straighten]'); n.value = 5; n.dispatchEvent(new Event('input')); n.dispatchEvent(new Event('change')); }")
        ok('slider is one undo step', await pg.evaluate("photoStudio.state.active.straighten === 5 && photoStudio.state.active.past.length === 1 && Math.abs(photoStudio.viewer.cropDraft.w - 1) > .1"))
        await pg.keyboard.press('Escape')

        # look for a whole batch
        r = await pg.evaluate("""async a => { const { ADJUST_DEFAULTS } = await import('./js/doc.js'); const o = await photoStudio.ops.convertFile(new Uint8Array(a), { format: 'png', maxSide: 100, adjustments: { ...ADJUST_DEFAULTS, filterPreset: 'bw' } }); return [...o.bytes]; }""", list(open(FIX + 'photo.jpg', 'rb').read()))
        q = Image.open(io.BytesIO(bytes(r))).convert('RGB').getpixel((50, 30))
        ok('batch look', max(q) - min(q) <= 2, q)
        ok('no errors', not errs, errs)
        await b.close()
    print('failed:' if bad else 'all passed', bad or '')
    assert not bad
asyncio.run(main())
