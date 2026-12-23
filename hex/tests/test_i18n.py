"""Every language: open every menu, dialog and panel on desktop and phone; no untranslated strings, no console errors.

  python3 tests/test_i18n.py [de fr …]      several languages run side by side, three at a time
"""
import subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from playwright.sync_api import sync_playwright
from common import Page, browser, Check
from exercise import exercise

langs = sys.argv[1:] or ['de', 'fr', 'es', 'cs', 'pl']
if len(langs) > 1:
    with ThreadPoolExecutor(3) as pool:
        runs = list(pool.map(lambda l: subprocess.run([sys.executable, __file__, l], capture_output=True, text=True), langs))
    for r in runs: print(r.stdout + r.stderr)
    sys.exit(any(r.returncode for r in runs))

C = Check()
lang = langs[0]
with sync_playwright() as p:
    b = browser(p)
    for mobile in (False, True):
        P = Page(b, lang=lang, mobile=mobile, theme='dark' if mobile else 'light')
        P.pg.set_default_timeout(15000)
        P.pg.wait_for_timeout(400)
        exercise(P, mobile)
        where = f'{lang} {"phone" if mobile else "desktop"}'
        miss = P.missing()
        C(miss == [], f'{where}: no untranslated strings', str(miss[:10]))
        C(P.errors == [], f'{where}: no console errors', str(P.errors[:5]))
        P.shot(f'i18n-{where.replace(" ", "-")}.png')
        P.close()
    b.close()
sys.exit(0 if C.done() else 1)
