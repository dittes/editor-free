import asyncio, sys
from common import *

WALK = """(lang) => import('./js/i18n-' + lang + '.js').then(m => {
  const T = m.default, miss = new Set();
  const walk = items => items.forEach(it => { if (!it || it === '-') return;
    if (it.header && !(it.header in T)) miss.add(it.header);
    if (it.label && !it.raw && !(it.label in T)) miss.add(it.label);
    if (it.submenu) walk(it.submenu); });
  window.photoStudio.menus().forEach(([l, items]) => { if (!(l in T)) miss.add(l); walk(items); });
  return [...miss]; })"""

async def esc(pg):
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)

async def run(lang, mobile=False):
    async with async_playwright() as p:
        b, pg, errs = await launch(p, mobile=mobile, lang=lang)
        await pg.wait_for_timeout(300)
        await open_fixture(pg, 'photo.jpg')
        miss_menu = await pg.evaluate(WALK, lang)
        # menubar menus incl. submenus (desktop) / hamburger (mobile)
        if not mobile:
            n = await pg.locator('.menubar-item').count()
            for i in range(n):
                await pg.locator('.menubar-item').nth(i).click(); await pg.wait_for_timeout(120)
                subs = pg.locator('.menu .menu-item:has(.mi-key svg)')
                for j in range(await subs.count()):
                    try: await subs.nth(j).hover(timeout=500); await pg.wait_for_timeout(80)
                    except Exception: pass
                await esc(pg)
        # sidebar tabs
        for tab in ['layers', 'history', 'meta']:
            await pg.evaluate(f"photoStudio.sidebar.show('{tab}')"); await pg.wait_for_timeout(250)
        # tools + inspector states
        for tl in ['crop', 'text', 'arrow', 'rect', 'ellipse', 'pen', 'blur', 'pixelate', 'hand', 'select']:
            await pg.evaluate(f"photoStudio.chooseTool('{tl}')"); await pg.wait_for_timeout(120)
        # add objects and select each
        await pg.evaluate("""() => { const a = photoStudio.actions, d = photoStudio.state.active;
          for (const type of ['text','rect','ellipse','arrow','pen','redactBlur','redactPixelate']) {
            d.change('Add', () => d.objects.push(type === 'text' ? {id:'t'+type,type,x:.1,y:.1,text:'Hi',size:.06,color:'#fff',font:'sans'} :
              type === 'pen' ? {id:'t'+type,type,points:[[.1,.1],[.2,.2]],stroke:'#f00',width:.01} :
              type === 'arrow' ? {id:'t'+type,type,x1:.1,y1:.1,x2:.3,y2:.3,stroke:'#f00',width:.01} :
              {id:'t'+type,type,x:.2,y:.2,w:.2,h:.2,stroke:'#f00',width:.01,strength:.5}));
          } }""")
        if not mobile:
            await pg.evaluate("photoStudio.sidebar.show('layers')"); await pg.wait_for_timeout(200)
            rows = pg.locator('.layer-name')
            for j in range(await rows.count()):
                await rows.nth(j).click(); await pg.wait_for_timeout(150)
            await rows.nth(0).click(button='right'); await pg.wait_for_timeout(200); await esc(pg)
        # dialogs
        for tool in ['resize', 'compress', 'convert', 'export', 'watermark', 'batch']:
            await pg.evaluate(f"void photoStudio.runTool('{tool}')"); await pg.wait_for_timeout(600)
            segs = pg.locator('.backdrop.show .dialog .segmented button')
            for j in range(await segs.count()):
                try: await segs.nth(j).click(timeout=500); await pg.wait_for_timeout(250)
                except Exception: pass
            await esc(pg); await pg.wait_for_timeout(200)
        # watermark object inspector
        await pg.evaluate("void photoStudio.runTool('watermark')"); await pg.wait_for_timeout(600)
        await pg.locator('.backdrop.show .dialog .dlg-footer button.primary').click(); await pg.wait_for_timeout(400)
        await pg.evaluate("photoStudio.sidebar.show('history')"); await pg.wait_for_timeout(200)
        await pg.evaluate("photoStudio.chooseTool('crop')"); await pg.wait_for_timeout(300)
        await pg.evaluate("photoStudio.chooseTool('select')"); await pg.wait_for_timeout(200)
        await pg.evaluate("photoStudio.toggleCompare(true)"); await pg.wait_for_timeout(200)
        await pg.evaluate("photoStudio.toggleCompare(false)")
        await pg.keyboard.press('?'); await pg.wait_for_timeout(300); await esc(pg)
        # context menu on viewer
        box = await pg.locator('#viewer').bounding_box()
        await pg.mouse.click(box['x'] + box['width']/2, box['y'] + box['height']/2, button='right'); await pg.wait_for_timeout(200); await esc(pg)
        # cutout and object removal: the panels, the question before the download
        await pg.evaluate("photoStudio.chooseTool('erase')"); await pg.wait_for_timeout(200)
        await pg.evaluate("photoStudio.chooseTool('select')")
        await pg.evaluate("void photoStudio.actions.removeBackground()"); await pg.wait_for_timeout(400); await esc(pg)
        await pg.evaluate("photoStudio.actions.setBackdrop({ type: 'gradient', from: '#fff', to: '#000', angle: 90 })"); await pg.wait_for_timeout(200)
        # template gallery with all groups, then a design, a collage and a passport photo
        for group in ['social', 'collage', 'product']:
            await pg.evaluate(f"void photoStudio.gallery.templatesTool({{ group: '{group}' }})"); await pg.wait_for_timeout(700)
            await pg.locator('.tpl-card').first.click(); await pg.wait_for_timeout(500); await esc(pg)
            await pg.evaluate("photoStudio.sidebar.show('layers')"); await pg.wait_for_timeout(150)
        await pg.evaluate("import('./js/templates.js').then(async m => { for (const g of m.GROUPS) for (const i of g.items) await m.createDesign(m.sized(i, m.COLLAGE_SIZES[0][0])); })")
        await pg.evaluate("void photoStudio.gallery.passportTool()"); await pg.wait_for_timeout(300)
        await pg.locator('.backdrop.show .dialog .dlg-footer button.primary').click(); await pg.wait_for_timeout(500)
        await pg.evaluate("void photoStudio.gallery.printSheetTool()"); await pg.wait_for_timeout(300); await esc(pg)
        missing = await pg.evaluate('window.__missingStrings()')
        await pg.screenshot(path=OUT + f'i18n-{lang}{"-m" if mobile else ""}.png')
        await b.close()
        return missing, miss_menu, errs

async def main():
    langs = sys.argv[1:] or ['de', 'fr', 'es', 'cs', 'pl']
    ok = True
    for l in langs:
        m, mm, e = await run(l)
        print(l, 'missing:', m, 'menu:', mm, 'errors:', e)
        ok = ok and not m and not mm and not e
    print('PASS' if ok else 'FAIL')
    if not ok: sys.exit(1)
asyncio.run(main())
