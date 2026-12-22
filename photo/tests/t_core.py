import asyncio, subprocess, json
from PIL import Image
from common import *

async def main():
    async with async_playwright() as p:
        b, pg, errs = await launch(p)
        await open_fixture(pg, 'photo.jpg')
        box = await pg.locator('.stage').bounding_box()
        cx, cy = box['x'] + box['width']/2, box['y'] + box['height']/2
        # Crop 1:1
        await pg.keyboard.press('c')
        await pg.wait_for_timeout(300)
        await pg.locator('.aspect', has_text='1:1').click()
        await pg.screenshot(path=OUT+'crop.png')
        await pg.locator('.insp-actions .btn.primary').click()
        await pg.wait_for_timeout(300)
        print('after crop', await ev(pg, "JSON.stringify(photoStudio.state.active.outputSize)"))
        # Rotate right
        await pg.keyboard.press(']')
        await pg.wait_for_timeout(200)
        # Adjust: vivid preset + exposure via action
        await pg.locator('.preset', has_text='Vivid').click()
        await ev(pg, "photoStudio.actions.autoEnhance()")
        box = await pg.locator('.stage').bounding_box()
        x0, y0, w, h = box['x'], box['y'], box['width'], box['height']
        # Text
        await pg.keyboard.press('t')
        await pg.mouse.click(x0 + w*0.1, y0 + h*0.1)
        await pg.wait_for_timeout(200)
        await pg.keyboard.type('Hello Photo')
        await pg.keyboard.press('Escape')
        # Rect
        await pg.keyboard.press('r')
        await pg.mouse.move(x0+w*0.5, y0+h*0.5); await pg.mouse.down(); await pg.mouse.move(x0+w*0.7, y0+h*0.7, steps=5); await pg.mouse.up()
        # Arrow
        await pg.keyboard.press('a')
        await pg.mouse.move(x0+w*0.2, y0+h*0.8); await pg.mouse.down(); await pg.mouse.move(x0+w*0.45, y0+h*0.55, steps=5); await pg.mouse.up()
        # Pen
        await pg.keyboard.press('p')
        await pg.mouse.move(x0+w*0.6, y0+h*0.2); await pg.mouse.down()
        for i in range(10): await pg.mouse.move(x0+w*(0.6+i*0.02), y0+h*(0.2+ (i%3)*0.02))
        await pg.mouse.up()
        # Pixelate
        await pg.keyboard.press('x')
        await pg.mouse.move(x0+w*0.15, y0+h*0.3); await pg.mouse.down(); await pg.mouse.move(x0+w*0.4, y0+h*0.45, steps=5); await pg.mouse.up()
        # Blur
        await pg.keyboard.press('b')
        await pg.mouse.move(x0+w*0.75, y0+h*0.75); await pg.mouse.down(); await pg.mouse.move(x0+w*0.95, y0+h*0.95, steps=5); await pg.mouse.up()
        await pg.keyboard.press('v')
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=OUT+'edited.png')
        st = json.loads(await ev(pg, "JSON.stringify({objs: photoStudio.state.active.objects.map(o=>o.type+':'+(o.text||'')), past: photoStudio.state.active.past.map(s=>s.label)})"))
        print(st)
        # undo / redo
        n = len(st['past'])
        await pg.keyboard.press('Control+z'); await pg.keyboard.press('Control+z')
        a = await ev(pg, "photoStudio.state.active.objects.length")
        await pg.keyboard.press('Control+y'); await pg.keyboard.press('Control+y')
        bb = await ev(pg, "photoStudio.state.active.objects.length")
        print('undo/redo objects', a, bb)
        # Compare
        await pg.keyboard.press('Backslash')
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=OUT+'compare.png')
        await pg.keyboard.press('Backslash')
        # Export JPEG via Save as dialog
        await pg.keyboard.press('Control+Shift+s')
        await pg.wait_for_selector('.format-card')
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=OUT+'saveas.png')
        path = await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))
        im = Image.open(path); print('export', path, im.format, im.size)
        print(subprocess.run(['exiftool','-s','-Orientation','-GPSPosition','-GPSLatitude','-Make','-Model','-ThumbnailImage','-ExifImageWidth','-ExifImageHeight', path],capture_output=True,text=True).stdout)
        print('ERRORS', errs)
        assert not errs
        await b.close()
asyncio.run(main())
