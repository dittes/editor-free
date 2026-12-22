"""Clipboard, the Export button, tabs and the unsaved-changes question, recent files, and working offline."""
import os, sys
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
from common import Page, browser, Check, DATA, OUT, URL

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shared', 'tests'))
from pdf_ink import missing_letters

c = Check()
A = open(f'{DATA}/a.bin', 'rb').read()

with sync_playwright() as p:
    b = browser(p)
    P = Page(b)
    pg = P.pg
    P.open('a.bin')

    # ── Copy, cut and paste with the keyboard ──
    def select(start, count):
        P.click_byte(start)
        for _ in range(count - 1): pg.keyboard.press('Shift+ArrowRight')

    clip = lambda: pg.evaluate('() => navigator.clipboard.readText()')
    select(0x40, 5)
    pg.keyboard.press('Control+c')
    c(clip() == '48 65 6C 6C 6F', 'copies bytes as hex text', clip())
    P.click_byte(0x40, 'text')
    for _ in range(4): pg.keyboard.press('Shift+ArrowRight')
    pg.keyboard.press('Control+c')
    c(clip() == 'Hello', 'copies plain text from the text column', clip())
    exp = bytearray(A)
    select(0x40, 5)
    pg.keyboard.press('Control+x')
    del exp[0x40:0x45]
    c(P.doc()['size'] == len(exp) and P.bytes(0x38, 16) == bytes(exp[0x38:0x48]), 'cut removes the bytes')
    pg.keyboard.press('Control+z')
    c(P.doc()['size'] == len(A) and P.bytes(0x40, 5) == b'Hello', 'undo brings them back')
    P.click_byte(0x10)
    pg.evaluate("() => navigator.clipboard.writeText('de ad BE EF')")
    pg.keyboard.press('Control+v')
    pg.wait_for_timeout(150)
    c(P.bytes(0x10, 4) == b'\xde\xad\xbe\xef', 'pastes hex text as bytes', P.bytes(0x10, 4).hex())
    pg.keyboard.press('Control+z')
    c(P.bytes(0, 256) == A[:256], 'undo restores the pasted-over bytes')

    # ── Export button ──
    P.js('() => hexStudio.viewer.reveal(0x40, 0x40 + 600)')
    with pg.expect_download() as d:
        pg.keyboard.press('Control+Alt+p')
    pdf = f'{OUT}/dump.pdf'; d.value.save_as(pdf)
    text = ''.join(page.extract_text() for page in PdfReader(pdf).pages)
    rows = [' '.join(f'{x:02x}' for x in A[o:o + 8]) for o in range(0x40, 0x40 + 592, 16)]
    c(all(r in ' '.join(text.lower().split()) for r in rows), 'PDF has a hex dump of the selection', text[:200])
    checked, missing = missing_letters(pdf)
    c(checked > 1000 and not missing, 'every letter in the PDF is drawn', (checked, missing[:5]))

    # ── Tabs and the question about unsaved changes ──
    P.open('img.png')
    c(pg.locator('.tab').count() == 2, 'each file has its own tab')
    P.click_byte(8)
    pg.keyboard.type('ff')
    pg.locator('.tab.on .tab-close').click()
    footer = pg.locator('.backdrop.show .dlg-footer')
    footer.get_by_role('button', name='Cancel').click()
    pg.wait_for_timeout(300)
    c(pg.locator('.tab').count() == 2, 'Cancel keeps the changed file open')
    pg.locator('.tab.on .tab-close').click()
    with pg.expect_download() as d:
        footer.get_by_role('button', name='Save', exact=True).click()
    d.value.save_as(f'{OUT}/changed.png')
    png = open(f'{DATA}/img.png', 'rb').read()
    c(open(f'{OUT}/changed.png', 'rb').read() == png[:8] + b'\xff' + png[9:], 'Save writes the change before closing')
    pg.wait_for_timeout(300)
    c(pg.locator('.tab').count() == 1, 'and the tab closes')
    pg.locator('.tab.on .tab-close').click()
    pg.wait_for_selector('.start-card')
    c(pg.locator('.backdrop.show').count() == 0, 'an unchanged file closes without a question')
    pg.wait_for_selector('.recent')
    names = pg.locator('.recent-name').all_inner_texts()
    c('a.bin' in names and 'img.png' in names, 'closed files are listed under recent files', names)

    # ── Offline ──
    pg.evaluate('() => navigator.serviceWorker.ready.then(() => null)')
    pg.reload()
    pg.wait_for_function('window.hexStudio && navigator.serviceWorker.controller')
    P.ctx.set_offline(True)
    pg.reload()
    pg.wait_for_function('window.hexStudio')
    P.open('a.bin')
    P.js("() => hexStudio.sidebar.computeHashes('file')")
    pg.wait_for_selector('.hash-row[data-algo="sha256"]')
    c(P.bytes(0, 64) == A[:64], 'starts and opens a file without a connection')
    P.ctx.set_offline(False)

    c(not P.errors, 'no console errors', P.errors[:5])
    c(not P.outside, 'nothing is requested from other servers', P.outside[:5])
    P.close(); b.close()

sys.exit(0 if c.done() else 1)
