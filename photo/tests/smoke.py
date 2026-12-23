import asyncio, sys
from common import *
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1400,'height':860})
        errs=[]
        pg.on('console', lambda m: errs.append(m.text) if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(800)
        await pg.screenshot(path=OUT + 's_start.png')
        await pg.set_input_files('#fileInput', []) if False else None
        data=open(FIX + 'photo.jpg','rb').read()
        await pg.evaluate("async (arr)=>{ await window.photoStudio.openBytes(new Uint8Array(arr),'photo.jpg') }", list(data))
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=OUT + 's_doc.png')
        print(await pg.evaluate("JSON.stringify({o:photoStudio.state.active.oriented, out:photoStudio.state.active.outputSize, exif:Object.keys(photoStudio.state.active.exif||{}).length, gps:photoStudio.state.active.gps})"))
        print('\n'.join(errs))
        assert not errs
        await b.close()
asyncio.run(main())
