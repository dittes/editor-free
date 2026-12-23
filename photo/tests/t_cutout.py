"""Background removal and object removal with the real models (about a minute)."""
import asyncio, io
from PIL import Image, ImageDraw, ImageFilter
from common import *

# A red ball left of the centre on a soft background, and a small dark spot on the right
def picture():
    im = Image.new('RGB', (900, 600), (196, 214, 226))
    d = ImageDraw.Draw(im); d.rectangle((0, 430, 900, 600), fill=(168, 150, 128)); im = im.filter(ImageFilter.GaussianBlur(14))
    d = ImageDraw.Draw(im)
    for i in range(170): d.ellipse((130 + i * .55, 150 + i * .45, 470 - i * 1.45, 490 - i * 1.55), fill=(150 + i // 2, 20 + i // 3, 24 + i // 3))
    d.ellipse((700, 180, 740, 220), fill=(30, 30, 30))
    b = io.BytesIO(); im.save(b, 'PNG'); return list(b.getvalue())

async def px(pg, pts):
    return await pg.evaluate("""pts => { const d = photoStudio.state.active, s = d.outputSize, c = photoStudio.ops.renderDoc(d, { width: s.w, height: s.h }), x = c.getContext('2d');
      return pts.map(([u, v]) => [...x.getImageData(Math.round(u * c.width), Math.round(v * c.height), 1, 1).data]); }""", pts)

BALL, WALL, SPOT = [300/900, 320/600], [.06, .1], [720/900, 200/600]

async def main(part):
    async with async_playwright() as p:
        b, pg, errs = await launch(p)
        got = []
        pg.context.on('request', lambda r: got.append(r.url))
        await pg.evaluate("a => photoStudio.openBytes(new Uint8Array(a), 'ball.png')", picture()); await pg.wait_for_timeout(500)
        assert not [u for u in got if '.onnx' in u or 'ort' in u.split('/')[-1]], 'nothing may load before the feature is used'
        if part == 'cut':
            # Saying no downloads nothing
            await pg.evaluate("void photoStudio.actions.removeBackground()"); await pg.wait_for_selector('.dialog .dlg-text')
            await click_dialog_button(pg, 'Cancel'); await pg.wait_for_timeout(300)
            assert not [u for u in got if '.onnx' in u]
            await pg.evaluate("void photoStudio.actions.removeBackground()"); await pg.wait_for_selector('.dialog .dlg-text')
            await click_dialog_button(pg, 'Download and continue')
            await pg.wait_for_function('photoStudio.state.active.cutout', timeout=90000); await pg.wait_for_timeout(300)
            ball, wall = await px(pg, [BALL, WALL])
            assert ball[3] > 250 and wall[3] < 5, (ball, wall)
            # Turning, mirroring and cropping keep mask and photo together
            await pg.evaluate("{ const d = photoStudio.state.active; d.change('x', () => { d.rotateBy(1); d.flip('h'); }); }")
            u, v = BALL; ball, wall = await px(pg, [[v, u], [WALL[1], WALL[0]]])
            assert ball[3] > 250 and wall[3] < 5, ('turned', ball, wall)
            await pg.evaluate("photoStudio.undo()")
            # A new background fills what was cleared; JPG has no holes
            await pg.evaluate("photoStudio.actions.setBackdrop({ type: 'color', color: '#00ff00' })")
            ball, wall = await px(pg, [BALL, WALL])
            assert wall == [0, 255, 0, 255] and ball[0] > 120, (ball, wall)
            await pg.evaluate("photoStudio.undo()")
            # Transparent PNG
            await pg.keyboard.press('Control+Shift+s'); await pg.wait_for_selector('.format-card'); await pg.wait_for_timeout(500)
            await pg.locator('.format-card', has_text='PNG').first.click(); await pg.wait_for_timeout(500)
            im = Image.open(await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))).convert('RGBA')
            assert im.size == (900, 600) and im.getpixel((54, 60))[3] < 5 and im.getpixel((300, 320))[3] > 250
            await pg.evaluate("photoStudio.actions.restoreBackground()")
            assert (await px(pg, [WALL]))[0][3] == 255
        else:
            before = await px(pg, [BALL, WALL, SPOT])
            await pg.evaluate("photoStudio.chooseTool('erase')")
            q = await pg.locator('.stage').bounding_box()
            at = lambda u, v: (q['x'] + q['width'] * u, q['y'] + q['height'] * v)
            async def paint():
                await pg.mouse.move(*at(SPOT[0] - .03, SPOT[1] - .03)); await pg.mouse.down()
                for du, dv in [(.03, -.03), (.03, 0), (-.03, 0), (-.03, .03), (.03, .03)]: await pg.mouse.move(*at(SPOT[0] + du, SPOT[1] + dv), steps=4)
                await pg.mouse.up()
            await paint()
            await pg.evaluate("void photoStudio.actions.eraseMarked()"); await pg.wait_for_selector('.dialog .dlg-text')
            await click_dialog_button(pg, 'Download and continue')
            await pg.wait_for_function('photoStudio.state.active.patches?.length', timeout=90000); await pg.wait_for_timeout(300)
            ball, wall, spot = await px(pg, [BALL, WALL, SPOT])
            assert ball == before[0] and wall == before[1], 'the rest of the photo must not change'
            assert min(spot[:3]) > 150, ('spot still there', spot)
            assert await pg.evaluate("photoStudio.state.active.patches.length") == 1
            # Second time: the model is kept on the device, no question and no download
            n = len([u for u in got if '.onnx' in u])
            await pg.evaluate("photoStudio.undo()")
            assert max((await px(pg, [SPOT]))[0][:3]) < 60, 'undo'
            await pg.evaluate("photoStudio.chooseTool('erase')"); await paint()
            await pg.evaluate("void photoStudio.actions.eraseMarked()")
            await pg.wait_for_function('photoStudio.state.active.patches?.length', timeout=60000)
            assert len([u for u in got if '.onnx' in u]) == n, 'downloaded twice'
        out = [u for u in got if not u.startswith(URL.split('/photo')[0]) and not u.startswith(('blob:', 'data:'))]
        assert not out, out
        assert not errs, errs
        await b.close(); print(part, 'ok')

import sys
async def both(): await asyncio.gather(*[main(x) for x in (sys.argv[1:] or ['cut', 'erase'])])
asyncio.run(both()); print('PASS')
