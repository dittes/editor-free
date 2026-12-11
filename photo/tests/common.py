import asyncio, json, os, shutil
from playwright.async_api import async_playwright
URL = os.environ.get('PHOTO_URL', 'http://localhost:8765/')
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, 'fixtures') + '/'
OUT = os.path.join(HERE, 'out') + '/'
os.makedirs(OUT, exist_ok=True)
# Chrome: the system one if present (CHROME env overrides), otherwise Playwright's own Chromium
CHROME = os.environ.get('CHROME') or shutil.which('google-chrome') or ('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' if os.path.exists('/Applications/Google Chrome.app') else None)
INIT = "delete window.showSaveFilePicker; delete window.showOpenFilePicker; window.__errors=[];"

async def launch(p, mobile=False, theme='light', lang='en'):
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    if mobile:
        ctx = await b.new_context(**p.devices['Pixel 7'], color_scheme=theme, accept_downloads=True, locale=lang)
    else:
        ctx = await b.new_context(viewport={'width': 1400, 'height': 860}, color_scheme=theme, accept_downloads=True, locale=lang)
    await ctx.add_init_script(INIT + f"localStorage.setItem('photostudio.lang', '{lang}');")
    pg = await ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e) + ' ' + str(e.stack)))
    await pg.goto(URL)
    await pg.wait_for_function('window.photoStudio')
    return b, pg, errs

async def open_fixture(pg, name):
    data = open(FIX + name, 'rb').read()
    await pg.evaluate("async ([arr, n]) => { await window.photoStudio.openBytes(new Uint8Array(arr), n) }", [list(data), name])
    await pg.wait_for_timeout(400)

async def ev(pg, js, arg=None):
    return await pg.evaluate(js, arg) if arg is not None else await pg.evaluate(js)

async def click_dialog_button(pg, label):
    await pg.locator('.backdrop.show .dialog .dlg-footer button', has_text=label).click()

async def expect_download(pg, action):
    async with pg.expect_download() as info:
        await action()
    d = await info.value
    path = OUT + d.suggested_filename
    await d.save_as(path)
    return path
