"""Templates, collages, passport photo and print sheet."""
import asyncio, io, subprocess
from PIL import Image
from common import *

def png(color, size=(600, 400)):
    b = io.BytesIO(); Image.new('RGB', size, color).save(b, 'PNG'); return b.getvalue()

RED, GREEN, BLUE = (220, 30, 30), (20, 160, 60), (30, 60, 220)
near = lambda a, b, tol=12: all(abs(x - y) <= tol for x, y in zip(a[:3], b[:3]))

async def pixels(pg, points, **opts):
    """Colours of the finished picture at relative positions."""
    return await pg.evaluate("""([pts, o]) => { const d = photoStudio.state.active, s = d.outputSize;
      const c = photoStudio.ops.renderDoc(d, { width: s.w, height: s.h, ...o }), x = c.getContext('2d');
      return pts.map(([u, v]) => [...x.getImageData(Math.floor(u * (c.width - 1)), Math.floor(v * (c.height - 1)), 1, 1).data]); }""", [points, opts])

async def pick(pg, action, files):
    async with pg.expect_file_chooser() as fc: await action
    await (await fc.value).set_files([{'name': n, 'mimeType': 'image/png', 'buffer': b} for n, b in files])
    await pg.wait_for_timeout(700)

async def template(pg, group, id):
    await pg.evaluate(f"void photoStudio.gallery.templatesTool({{ group: '{group}' }})")
    await pg.locator(f'.tpl-card[data-id="{id}"]').click()
    await pg.wait_for_function('photoStudio.state.active?.template'); await pg.wait_for_timeout(400)

async def main():
    async with async_playwright() as p:
        b, pg, errs = await launch(p)
        size = lambda: pg.evaluate('[photoStudio.state.active.outputSize.w, photoStudio.state.active.outputSize.h]')

        # Collage: three photos picked at once fill three frames in order
        await template(pg, 'collage', 'three-columns')
        await pick(pg, pg.evaluate("void photoStudio.gallery.chooseForFrame(photoStudio.state.active.objects[0].id)"),
                   [('r.png', png(RED)), ('g.png', png(GREEN)), ('b.png', png(BLUE))])
        mid = [[1/6, .5], [.5, .5], [5/6, .5]]
        c = await pixels(pg, mid)
        assert near(c[0], RED) and near(c[1], GREEN) and near(c[2], BLUE), c
        assert near((await pixels(pg, [[0, 0]]))[0], (255, 255, 255))
        # Spacing 0 lets the photos reach the edge, undo brings the gap back
        await pg.keyboard.press('Escape')
        await pg.evaluate("document.activeElement.blur()")
        slider = pg.locator('.inspector input[type=range], #inspector input[type=range]').first
        await slider.evaluate("i => { i.value = 0; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }")
        await pg.wait_for_timeout(300)
        assert near((await pixels(pg, [[0, 0]]))[0], RED), 'gap'
        await pg.evaluate("photoStudio.undo()")
        assert near((await pixels(pg, [[0, 0]]))[0], (255, 255, 255)), 'undo gap'
        # Turning the whole design turns the photos with it
        await pg.evaluate("photoStudio.actions.rotateRight ? photoStudio.actions.rotateRight() : photoStudio.actions.rotate(1)")
        c = await pixels(pg, [[.5, 1/6], [.5, .5], [.5, 5/6]])
        assert near(c[0], RED) and near(c[1], GREEN) and near(c[2], BLUE), ('rotated', c)
        # … and the spacing still works on a turned and mirrored design
        await pg.evaluate("photoStudio.actions.flip(true)")
        relayout = "gap => { const d = photoStudio.state.active; d.collage.gap = gap; photoStudio.actions.relayout(); }"
        await pg.evaluate(relayout, 0)
        assert near((await pixels(pg, [[0, 0]]))[0], RED), 'gap after turning'
        await pg.evaluate(relayout, .02)
        assert near((await pixels(pg, [[0, 0]]))[0], (255, 255, 255)), 'gap after turning'
        for _ in range(2): await pg.evaluate("photoStudio.undo()")
        print('collage ok')

        # A picture watermark copied into another tab survives closing the first one
        await open_fixture(pg, 'photo.jpg')
        await pg.evaluate("""async a => { const S = photoStudio, d = S.state.active, bmp = await createImageBitmap(new Blob([new Uint8Array(a)]));
          const asset = d.addAsset(null, 'image/png', bmp); d.change('x', () => d.objects.push({ id: 'wm', type: 'watermark', kind: 'image', asset, size: .3, opacity: 1, pos: 'mc' }));
          S.state.selection = { objId: 'wm' }; }""", list(png(BLUE)))
        await pg.evaluate("document.activeElement?.blur()"); await pg.keyboard.press('Control+c')
        await open_fixture(pg, 'photo.jpg'); await pg.keyboard.press('Control+v'); await pg.wait_for_timeout(400)
        await pg.evaluate("photoStudio.state.docs.find(d => d !== photoStudio.state.active && d.objects.some(o => o.id === 'wm')).destroy()")
        r = await pg.evaluate("""() => { const d = photoStudio.state.active, o = d.objects.at(-1), s = d.outputSize;
          photoStudio.ops.renderDoc(d, { width: s.w, height: s.h }); return [o?.type, d.assets.get(o.asset)?.bitmap.width]; }""")
        assert r == ['watermark', 600], r
        print('copy between tabs ok')

        # Every template opens at its own size and renders
        ids = await pg.evaluate("import('./js/templates.js').then(m => m.GROUPS.flatMap(g => g.items.map(i => [g.id, i.id, i.w || 0, i.h || 0])))")
        for g, id, w, h in ids:
            r = await pg.evaluate("""async id => { const m = await import('./js/templates.js'); const d = await m.createDesign(m.sized(m.findTemplate(id), '1080x1080'));
              const s = d.outputSize, c = photoStudio.ops.renderDoc(d, { width: s.w / 4, height: s.h / 4 }); return [s.w, s.h, c.width]; }""", id)
            assert r[2] > 0 and (not w or r[:2] == [w, h]), (id, r)
        print('templates ok', len(ids))

        # An empty frame is not part of the saved picture, but shows while working
        await template(pg, 'social', 'story')
        assert await size() == [1080, 1920]

        # The start address opens a template directly
        await pg.goto(URL + '?new=quote'); await pg.wait_for_function('photoStudio.state.active?.template')
        assert await size() == [1080, 1080]

        # Passport photo: exact size, 600 dpi in the file, and a sheet for printing
        await pg.goto(URL); await pg.wait_for_function('window.photoStudio')
        await open_fixture(pg, 'photo.jpg')
        await pg.evaluate("void photoStudio.gallery.passportTool()"); await pg.wait_for_timeout(300)
        await click_dialog_button(pg, 'Continue'); await pg.wait_for_function('photoStudio.state.active.guide')
        await pg.wait_for_timeout(500)
        assert await size() == [827, 1063]
        assert await pg.locator('.guide-line, .guide').count() > 0, 'guide'
        async def save(fmt):
            await pg.keyboard.press('Control+Shift+s'); await pg.wait_for_selector('.format-card'); await pg.wait_for_timeout(500)
            await pg.locator('.format-card', has_text=fmt).first.click(); await pg.wait_for_timeout(500)
            return await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))
        for fmt in ['PNG', 'JPG']:
            path = await save(fmt); im = Image.open(path); dpi = im.info.get('dpi')
            print(fmt, im.size, dpi)
            assert im.size == (827, 1063) and abs(dpi[0] - 600) < 1, (fmt, dpi)
        await pg.evaluate("void photoStudio.gallery.printSheetTool()"); await pg.wait_for_timeout(400)
        await click_dialog_button(pg, 'Create sheet'); await pg.wait_for_timeout(600)
        n = await pg.evaluate("photoStudio.state.active.objects.filter(o => o.type === 'image').length")
        assert await size() == [2409, 3591] and n == 6, (await size(), n)
        print('passport ok')
        assert not errs, errs
        await b.close(); print('PASS')
asyncio.run(main())
