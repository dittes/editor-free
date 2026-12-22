"""Phone layout: 8 bytes/row, hamburger drill-down, drawer, bottom-sheet inspector, keypad, tap editing, 16px inputs, light + dark."""
import sys
from playwright.sync_api import sync_playwright
from common import Page, browser, Check
C = Check()
with sync_playwright() as p:
    b = browser(p)
    for theme in ('light', 'dark'):
        P = Page(b, mobile=True, theme=theme); pg = P.pg; pg.set_default_timeout(15000)
        T = f'[{theme}] '
        C(P.js("() => document.body.classList.contains('mobile')"), T + 'body.mobile set at 390 px')
        C(P.js("() => !!document.querySelector('.sb-privacy') && getComputedStyle(document.querySelector('.sb-privacy')).display !== 'none'"), T + 'privacy badge visible in status bar')
        C(P.js("() => /files never leave this device/.test(document.querySelector('#start').innerText)"), T + 'privacy line on the start screen')
        P.shot(f'm-start-{theme}.png')
        P.open(['a.bin'])
        C(P.js("() => hexStudio.viewer.doc.bytesPerRow") == 8, T + '8 bytes per row by default')
        C(P.js("() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.hx').scrollWidth <= innerWidth + 1"), T + 'no horizontal overflow')
        C(P.js("() => getComputedStyle(document.querySelector('#menubar')).display === 'none' && getComputedStyle(document.querySelector('#menuBtn')).display !== 'none'"), T + 'menu bar replaced by menu button')
        # Hamburger drill-down
        pg.tap('#menuBtn'); pg.wait_for_timeout(150)
        pg.locator('.menu .menu-item').nth(2).tap(); pg.wait_for_timeout(150)   # View
        C(P.js("() => document.querySelector('.menu .menu-item.menu-back')?.textContent.includes('View')"), T + 'drill down into View')
        pg.locator('.menu .menu-item', has_text='Bytes per row').tap(); pg.wait_for_timeout(150)
        C(P.js("() => document.querySelector('.menu .menu-item.menu-back')?.textContent.includes('Bytes per row')"), T + 'second level drill down')
        pg.locator('.menu .menu-item.menu-back').tap(); pg.wait_for_timeout(150)
        C(P.js("() => document.querySelector('.menu .menu-item.menu-back')?.textContent.includes('View')"), T + 'back keeps the back row')
        P.shot(f'm-menu-{theme}.png')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        # Toolbar: sidebar and inspector first
        order = P.js("() => [...document.querySelectorAll('#toolbar .tb-btn')].filter(b => getComputedStyle(b).display !== 'none').sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).slice(0, 2).map(b => b.dataset.id)")
        C(order == ['sidebar', 'inspector'], T + 'Sidebar and Properties buttons come first', str(order))
        # Tap a byte, keypad typing
        P.js("() => hexStudio.viewer.reveal(0, 0)"); pg.wait_for_timeout(100)
        r = P.js("() => { const g = hexStudio.viewer.focusGrid; const c = g.rows[0].b[3].getBoundingClientRect(); return [c.left + c.width / 2, c.top + c.height / 2]; }")
        pg.touchscreen.tap(r[0], r[1]); pg.wait_for_timeout(150)
        C(P.js("() => hexStudio.viewer.doc.cursor") == 3, T + 'tap moves the cursor to byte 3', str(P.js("() => hexStudio.viewer.doc.cursor")))
        pg.tap('.tb-btn[data-id=inspector]'); pg.wait_for_timeout(350)
        C(P.js("() => document.body.classList.contains('insp-open')"), T + 'inspector opens as bottom sheet')
        h = P.js("() => document.querySelector('.inspector').getBoundingClientRect().height / innerHeight")
        C(h <= 0.63, T + 'bottom sheet at most 62% high', f'{h:.2f}')
        fs = P.js("() => [...document.querySelectorAll('.inspector input.input')].map(i => getComputedStyle(i).fontSize)")
        C(fs and all(f == '16px' for f in fs), T + 'inspector inputs use 16 px text', str(set(fs)))
        P.js("() => document.querySelector('.inspector .keypad').scrollIntoView()")
        pg.locator('.inspector .keypad .key', has_text='C').first.tap(); pg.locator('.inspector .keypad .key', has_text='7').first.tap(); pg.wait_for_timeout(150)
        C(P.bytes(3, 1) == b'\xc7', T + 'hex keypad writes C7 into byte 3', str(P.bytes(3, 1)))
        P.shot(f'm-inspector-{theme}.png')
        pg.tap('#mBackdrop', position={'x': 10, 'y': 10}) if P.js("() => getComputedStyle(document.querySelector('#mBackdrop')).pointerEvents !== 'none'") else None
        pg.wait_for_timeout(300)
        pg.tap('.tb-btn[data-id=sidebar]'); pg.wait_for_timeout(350)
        C(P.js("() => document.body.classList.contains('side-open')"), T + 'sidebar opens as drawer')
        P.js("() => hexStudio.sidebar.show('search')"); pg.wait_for_timeout(200)
        fs2 = P.js("() => getComputedStyle(document.querySelector('.search-view input')).fontSize")
        C(fs2 == '16px', T + 'search input uses 16 px text', fs2)
        P.js("() => { const s = document.querySelector('.search-view select'); s.value = 'ascii'; s.dispatchEvent(new Event('change')); hexStudio.sidebar.focusSearch('Hello'); hexStudio.sidebar.findAll(true); }"); pg.wait_for_timeout(600)
        P.shot(f'm-drawer-{theme}.png')
        pg.locator('.s-item').nth(2).tap(); pg.wait_for_timeout(400)
        C(not P.js("() => document.body.classList.contains('side-open')"), T + 'jumping to a result closes the drawer')
        C(P.js("() => hexStudio.viewer.doc.cursor") == 0x1000, T + 'result tap jumps to 0x1000', hex(P.js("() => hexStudio.viewer.doc.cursor")))
        P.shot(f'm-doc-{theme}.png')
        C(P.errors == [], T + 'no console errors', str(P.errors[:5]))
        P.close()
    # Desktop dark screenshot for review
    P = Page(b, theme='dark'); P.open(['img.png']); P.js("() => hexStudio.sidebar.show('structure')"); P.pg.wait_for_timeout(300); P.shot('d-dark.png')
    C(P.errors == [], '[desktop dark] no console errors', str(P.errors[:5])); P.close()
    b.close()
sys.exit(0 if C.done() else 1)
