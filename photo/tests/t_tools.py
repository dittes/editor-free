import asyncio, subprocess, json, zipfile, io, sys
from PIL import Image
from common import *
import pillow_heif; pillow_heif.register_heif_opener()

def exif(path, *tags):
    return subprocess.run(['exiftool', '-s', '-a', *[f'-{t}' for t in tags], path], capture_output=True, text=True).stdout.strip()

async def main():
    results = {}
    async with async_playwright() as p:
        b, pg, errs = await launch(p)
        await open_fixture(pg, 'photo.jpg')
        # 1 Resize with preset (crops centre to 1080x1350)
        await ev(pg, "void photoStudio.runTool('resize')")
        await pg.wait_for_selector('.dialog select')
        await pg.select_option('.dialog select', '1080x1350')
        await pg.screenshot(path=OUT+'resize.png')
        await click_dialog_button(pg, 'Resize')
        await pg.wait_for_timeout(300)
        results['resize'] = await ev(pg, "JSON.stringify(photoStudio.state.active.outputSize)")
        # 2 Compress: target 40 KB
        await ev(pg, "void photoStudio.runTool('compress')")
        await pg.wait_for_selector('.choice')
        await pg.fill('.dialog input.num', '40')
        await pg.dispatch_event('.dialog input.num', 'change')
        await pg.locator('.choice', has_text='Target size').click()
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=OUT+'compress.png')
        path = await expect_download(pg, lambda: click_dialog_button(pg, 'Save compressed copy'))
        im = Image.open(path)
        import os
        results['compress'] = (os.path.basename(path), im.format, im.size, os.path.getsize(path))
        assert os.path.getsize(path) <= 40*1024, 'target size exceeded'
        # 3 Convert to PNG / WebP / ICO
        for fmt, label in [('png','PNG'), ('webp','WebP'), ('ico','ICO')]:
            await ev(pg, "void photoStudio.runTool('convert')")
            await pg.wait_for_selector('.format-card')
            await pg.locator(f'.backdrop.show .format-card:has(strong:text-is("{label}"))').click()
            await pg.wait_for_timeout(300)
            path = await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))
            im = Image.open(path)
            info = (im.format, im.size)
            if fmt == 'ico': info = (im.format, sorted(im.info.get('sizes', [])))
            results['convert_'+fmt] = info
            results['convert_'+fmt+'_exif'] = exif(path, 'Make', 'GPSPosition')
        # 4 Watermark (tiled)
        await ev(pg, "void photoStudio.runTool('watermark')")
        await pg.wait_for_selector('.wm-preview')
        await pg.locator('.dialog .check', has_text='Tile').click()
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=OUT+'watermark.png')
        await click_dialog_button(pg, 'Add watermark')
        results['watermark'] = await ev(pg, "photoStudio.state.active.objects.map(o=>o.type).join(',') + ' | ' + photoStudio.state.active.past.at(-1).label")
        # 5 Strip EXIF and export JPEG
        await ev(pg, "photoStudio.actions.stripExif()")
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=OUT+'meta.png')
        await ev(pg, "void photoStudio.saveAs()")
        await pg.wait_for_selector('.format-card')
        await pg.locator('.backdrop.show .format-card:has(strong:text-is("JPG"))').click()
        path = await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))
        im = Image.open(path)
        results['stripped'] = (im.size, dict(im.getexif()), exif(path, 'All'))
        # 6 HEIC open
        await open_fixture(pg, 'photo.heic')
        await pg.wait_for_timeout(1500)
        results['heic'] = await ev(pg, "JSON.stringify({n: photoStudio.state.docs.length, size: photoStudio.state.active?.outputSize, mime: photoStudio.state.active?.mime})")
        await pg.screenshot(path=OUT+'heic.png')
        # 7 PNG transparency kept
        await open_fixture(pg, 'logo.png')
        await ev(pg, "void photoStudio.saveAs()")
        await pg.wait_for_selector('.format-card')
        await pg.wait_for_timeout(300)
        path = await expect_download(pg, lambda: click_dialog_button(pg, 'Save…'))
        im = Image.open(path)
        results['png_alpha'] = (im.format, im.mode, im.getpixel((5,5)))
        # 8 Batch: jpg + heic + png -> webp zip
        await ev(pg, "void photoStudio.runTool('batch')")
        await pg.wait_for_selector('.batch-list')
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.dialog button', has_text='Add photos').click()
        chooser = await fc.value
        await chooser.set_files([FIX+'photo.jpg', FIX+'photo.heic', FIX+'logo.png'])
        await pg.wait_for_timeout(300)
        await pg.select_option('.dialog select >> nth=1', '800')
        await pg.screenshot(path=OUT+'batch.png')
        path = await expect_download(pg, lambda: click_dialog_button(pg, 'Convert & download'))
        z = zipfile.ZipFile(path)
        info = []
        for n in z.namelist():
            data = z.read(n); im = Image.open(io.BytesIO(data))
            open(OUT+'batch_'+n,'wb').write(data)
            info.append((n, im.format, im.size, exif(OUT+'batch_'+n, 'Make', 'GPSPosition', 'Orientation') or 'no-meta'))
        results['batch'] = info
        print(json.dumps(results, indent=1, default=str))
        print('ERRORS', errs)
        assert not errs
        await b.close()
asyncio.run(main())
