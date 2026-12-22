"""Every language: open every menu, dialog and panel on desktop and phone; no untranslated strings, no console errors."""
import sys
from playwright.sync_api import sync_playwright
from common import Page, browser, Check
from exercise import exercise
langs = sys.argv[1:] or ['de', 'fr', 'es', 'cs', 'pl']
C = Check()
with sync_playwright() as p:
    b = browser(p)
    for lang in langs:
        for mobile in (False, True):
            P = Page(b, lang=lang, mobile=mobile, theme='dark' if mobile else 'light')
            P.pg.set_default_timeout(15000)
            P.pg.wait_for_timeout(400)
            exercise(P, mobile)
            miss = P.missing()
            C(miss == [], f'{lang} {"phone" if mobile else "desktop"}: no untranslated strings', str(miss[:10]))
            C(P.errors == [], f'{lang} {"phone" if mobile else "desktop"}: no console errors', str(P.errors[:5]))
            P.shot(f'i18n-{lang}-{"phone" if mobile else "desktop"}.png')
            P.close()
    b.close()
sys.exit(0 if C.done() else 1)
