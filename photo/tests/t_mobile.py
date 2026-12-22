import asyncio, sys
from common import *

async def shot(pg, name): await pg.screenshot(path=OUT + name + '.png')

async def run(theme, lang='en'):
    async with async_playwright() as p:
        b, pg, errs = await launch(p, mobile=True, theme=theme, lang=lang)
        res = {}
        await pg.wait_for_timeout(300); await shot(pg, f'm-start-{theme}')
        res['startCards'] = await pg.locator('#start .start-card, #start .card, #start button').count()
        await open_fixture(pg, 'photo.jpg'); await pg.wait_for_timeout(500)
        await shot(pg, f'm-doc-{theme}')
        res['overflowX'] = await ev(pg, 'document.documentElement.scrollWidth - innerWidth')
        res['menuBtnVisible'] = await pg.locator('#menuBtn').is_visible()
        res['menubarVisible'] = await pg.locator('#menubar').is_visible()
        # hamburger drill-down
        await pg.locator('#menuBtn').tap(); await pg.wait_for_timeout(250)
        await shot(pg, f'm-menu-{theme}')
        await pg.locator('.menu .menu-item', has_text=('Bild' if lang == 'de' else 'Image')).first.tap(); await pg.wait_for_timeout(250)
        await shot(pg, f'm-menu-image-{theme}')
        res['submenuItems'] = await pg.locator('.menu .menu-item').count()
        await pg.touchscreen.tap(200, 20); await pg.wait_for_timeout(200)
        res['menuClosed'] = await pg.locator('.menu').count() == 0
        # sidebar drawer
        await pg.locator('.tb-btn[data-id="sidebar"]').tap(); await pg.wait_for_timeout(350)
        res['sidebarOpen'] = await ev(pg, "(() => { const r = document.getElementById('sidebar').getBoundingClientRect(); return r.right > 50 && r.left >= -1; })()")
        await shot(pg, f'm-sidebar-{theme}')
        await pg.touchscreen.tap(380, 500); await pg.wait_for_timeout(350)
        # inspector bottom sheet
        await pg.locator('.tb-btn.m-only[data-id="inspector"]').tap(); await pg.wait_for_timeout(350)
        res['sheetTop'] = await ev(pg, "document.getElementById('inspector').getBoundingClientRect().top / innerHeight")
        await shot(pg, f'm-inspector-{theme}')
        await pg.touchscreen.tap(200, 150); await pg.wait_for_timeout(350)
        # crop
        await ev(pg, "photoStudio.chooseTool('crop')"); await pg.wait_for_timeout(300)
        await shot(pg, f'm-crop-{theme}')
        res['cropBar'] = await pg.locator('#cropBar').is_visible()
        await pg.locator('#cropBar .chip', has_text='1:1').tap(); await pg.wait_for_timeout(200)
        await pg.locator('#cropBar .btn.primary').tap(); await pg.wait_for_timeout(400)
        res['cropped'] = await ev(pg, "(() => { const s = photoStudio.state.active.outputSize; return [s.w ?? s.width, s.h ?? s.height]; })()")
        res['cropBarAfter'] = await pg.locator('#cropBar').is_visible()
        await ev(pg, "photoStudio.chooseTool('select')"); await pg.wait_for_timeout(200)
        # pinch zoom via CDP touch events
        z0 = await ev(pg, 'photoStudio.viewer.zoom')
        cdp = await pg.context.new_cdp_session(pg)
        box = await pg.locator('#viewer').bounding_box()
        cx, cy = box['x'] + box['width']/2, box['y'] + box['height']/2
        pts = lambda d: [{'x': cx - d, 'y': cy, 'id': 1}, {'x': cx + d, 'y': cy, 'id': 2}]
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pts(40)})
        for d in range(50, 160, 10):
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pts(d)}); await pg.wait_for_timeout(16)
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        await pg.wait_for_timeout(300)
        z1 = await ev(pg, 'photoStudio.viewer.zoom')
        res['pinch'] = [round(z0, 3), round(z1, 3)]
        await shot(pg, f'm-pinch-{theme}')
        # a tool dialog
        await ev(pg, "void photoStudio.runTool('compress')"); await pg.wait_for_timeout(900)
        res['dialogFits'] = await ev(pg, "(() => { const r = document.querySelector('.backdrop.show .dialog').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; })()")
        await shot(pg, f'm-compress-{theme}')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await b.close()
        return res, errs

async def desktop_dark():
    async with async_playwright() as p:
        b, pg, errs = await launch(p, theme='dark')
        await pg.wait_for_timeout(300); await shot(pg, 'd-start-dark')
        await open_fixture(pg, 'photo.jpg'); await shot(pg, 'd-doc-dark')
        await ev(pg, "photoStudio.sidebar.show('meta')"); await pg.wait_for_timeout(500); await shot(pg, 'd-meta-dark')
        await ev(pg, "void photoStudio.runTool('convert')"); await pg.wait_for_timeout(1200); await shot(pg, 'd-convert-dark')
        await b.close(); return errs

async def main():
    ok = True
    for th in ['light', 'dark']:
        r, e = await run(th); print(th, r, 'errors:', e)
        ok &= not e and r['overflowX'] <= 0 and r['menuBtnVisible'] and not r['menubarVisible'] and r['sidebarOpen'] and r['sheetTop'] > 0.2 and r['pinch'][1] > r['pinch'][0] * 1.5 and r['dialogFits'] and r['cropBar'] and not r['cropBarAfter'] and r['submenuItems'] > 5
    r, e = await run('light', 'de'); print('de mobile', r, e); ok &= not e
    e = await desktop_dark(); print('desktop dark errors', e); ok &= not e
    print('PASS' if ok else 'FAIL')
    if not ok: sys.exit(1)
asyncio.run(main())
