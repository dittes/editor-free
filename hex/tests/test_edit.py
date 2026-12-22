"""Core editing flow on desktop, verified independently with Python hashlib/zlib."""
import hashlib, zlib, struct, sys
from playwright.sync_api import sync_playwright
from common import Page, browser, Check, DATA

c = Check()
orig = bytearray(open(f'{DATA}/a.bin', 'rb').read())
exp = bytearray(orig)

with sync_playwright() as p:
    b = browser(p)
    P = Page(b)
    pg = P.pg
    P.open('a.bin')
    d = P.doc()
    c(d['size'] == len(orig), 'opens a.bin with the right size', d)
    c(P.bytes(0, 64) == bytes(orig[:64]), 'reads the first bytes')
    c(P.js("() => document.querySelectorAll('.hx-row').length") < 80, 'renders only visible rows (virtualised)')

    # Nibble typing in the hex pane (overwrite mode)
    P.click_byte(0x10)
    c(P.doc()['cursor'] == 0x10, 'click sets the cursor', P.doc())
    pg.keyboard.type('ab')
    exp[0x10] = 0xAB
    c(P.bytes(0x10, 1) == b'\xab', 'typing two hex digits overwrites a byte', P.bytes(0x10, 1).hex())
    c(P.doc()['cursor'] == 0x11, 'cursor advances after the low nibble')
    pg.keyboard.type('c')
    exp[0x11] = 0xC0 | (orig[0x11] & 0x0F)
    c(P.bytes(0x11, 1)[0] == exp[0x11], 'high nibble typed alone keeps the low nibble', hex(P.bytes(0x11, 1)[0]))
    c(P.doc()['nibble'] == 1, 'cursor is on the low nibble after one digit')
    pg.keyboard.type('d')
    exp[0x11] = 0xCD
    c(P.js("() => document.querySelector('.hx .b.x-mod') !== null"), 'modified bytes are highlighted')

    # Undo / redo (typing is coalesced into one step)
    pg.keyboard.press('Control+z')
    c(P.bytes(0x10, 2) == bytes(orig[0x10:0x12]), 'undo restores the typed bytes')
    pg.keyboard.press('Control+y')
    c(P.bytes(0x10, 2) == b'\xab\xcd', 'redo re-applies them')

    # Text pane typing
    P.click_byte(0x20, 'text')
    c(P.doc()['pane'] == 'text', 'clicking the text column switches pane')
    pg.keyboard.type('XYZ')
    exp[0x20:0x23] = b'XYZ'
    c(P.bytes(0x20, 3) == b'XYZ', 'typing in the text column writes ASCII bytes')
    pg.keyboard.press('Tab')
    c(P.doc()['pane'] == 'hex', 'Tab switches back to the hex column')

    # Insert mode
    P.click_byte(0x30)
    pg.keyboard.press('Insert')
    c(P.doc()['mode'] == 'insert', 'Insert toggles insert mode')
    pg.keyboard.type('eeff')
    exp[0x30:0x30] = b'\xee\xff'
    c(P.doc()['size'] == len(exp), 'insert mode grows the file', P.doc()['size'])
    c(P.bytes(0x30, 3) == bytes(exp[0x30:0x33]), 'inserted bytes are in place')
    pg.keyboard.press('Insert')

    # Shift-selection and delete
    P.click_byte(0x50)
    for _ in range(3): pg.keyboard.press('Shift+ArrowRight')
    s = P.doc()['sel']
    c(s == {'start': 0x50, 'end': 0x54}, 'Shift+arrows select bytes', s)
    pg.keyboard.press('Delete')
    del exp[0x50:0x54]
    c(P.doc()['size'] == len(exp) and P.bytes(0x4C, 8) == bytes(exp[0x4C:0x54]), 'Delete removes the selection')

    # Drag selection with the mouse
    P.js("() => hexStudio.viewer.ensureVisible(0, true)")
    pg.wait_for_timeout(100)
    box = lambda o: P.js("""o => { const g = hexStudio.viewer.focusGrid; const r = Math.floor(o / 16) - g.top; const b = g.rows[r].b[o % 16].getBoundingClientRect(); return [b.left + 4, b.top + b.height / 2]; }""", o)
    x1, y1 = box(0x62); x2, y2 = box(0x75)
    pg.mouse.move(x1, y1); pg.mouse.down(); pg.mouse.move(x2, y2, steps=6); pg.mouse.up()
    c(P.doc()['sel'] == {'start': 0x62, 'end': 0x76}, 'dragging selects a range', P.doc()['sel'])

    # Data inspector write-back
    P.click_byte(0x80)
    inp = pg.locator('.di-val[data-key="i32"]')
    inp.fill('305419896'); inp.press('Enter')
    exp[0x80:0x84] = struct.pack('<i', 305419896)
    c(P.bytes(0x80, 4) == bytes(exp[0x80:0x84]), 'Int32 edit writes little-endian bytes', P.bytes(0x80, 4).hex())
    pg.locator('.inspector .segmented button', has_text='Big endian').click()
    inp = pg.locator('.di-val[data-key="u16"]')
    inp.fill('0xBEEF'); inp.press('Enter')
    exp[0x80:0x82] = b'\xbe\xef'
    c(P.bytes(0x80, 2) == b'\xbe\xef', 'UInt16 big-endian edit', P.bytes(0x80, 2).hex())
    inp = pg.locator('.di-val[data-key="f64"]')
    inp.fill('3.14159'); inp.press('Enter')
    exp[0x80:0x88] = struct.pack('>d', 3.14159)
    c(P.bytes(0x80, 8) == bytes(exp[0x80:0x88]), 'Float64 big-endian edit', P.bytes(0x80, 8).hex())
    inp = pg.locator('.di-val[data-key="u64"]')
    inp.fill('18446744073709551615'); inp.press('Enter')
    exp[0x80:0x88] = b'\xff' * 8
    c(P.bytes(0x80, 8) == b'\xff' * 8, 'UInt64 (BigInt) edit')
    pg.locator('.inspector .segmented button', has_text='Little endian').click()
    inp = pg.locator('.di-val[data-key="unix"]')
    inp.fill('2024-02-29 12:00:00 UTC'); inp.press('Enter')
    exp[0x80:0x84] = struct.pack('<I', 1709208000)
    c(P.bytes(0x80, 4) == bytes(exp[0x80:0x84]), 'Unix timestamp edit', P.bytes(0x80, 4).hex())
    inp = pg.locator('.di-val[data-key="f32"]')
    inp.fill('1.5'); inp.press('Enter')
    exp[0x80:0x84] = struct.pack('<f', 1.5)
    c(P.bytes(0x80, 4) == bytes(exp[0x80:0x84]), 'Float32 edit')
    inp = pg.locator('.di-val[data-key="bin"]')
    inp.fill('10100101'); inp.press('Enter')
    exp[0x80] = 0xA5
    c(P.bytes(0x80, 1) == b'\xa5', 'Binary edit')
    inp = pg.locator('.di-val[data-key="utf8"]')
    inp.fill('€'); inp.press('Enter')
    exp[0x80:0x83] = '€'.encode()
    c(P.bytes(0x80, 3) == '€'.encode(), 'UTF-8 character edit')
    inp = pg.locator('.di-val[data-key="i8"]')
    inp.fill('300'); inp.press('Enter')
    c('bad' in inp.get_attribute('class'), 'out-of-range values are refused')
    c(P.bytes(0x80, 1) == bytes(exp[0x80:0x81]), 'refused value leaves the bytes alone')
    inp.press('Escape')
    c(P.js("() => document.querySelector('.di-val[data-key=\"i8\"]').value") == str(struct.unpack('b', bytes(exp[0x80:0x81]))[0]), 'inspector shows the value at the cursor')

    # Go to offset
    pg.keyboard.press('Control+g')
    pg.locator('.dialog input.input').fill('0x2F000')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(150)
    c(P.doc()['cursor'] == 0x2F000, 'Go to offset moves the cursor', P.doc()['cursor'])

    # Save and verify with hashlib / zlib
    path = P.save_download()
    out = open(path, 'rb').read()
    c(out == bytes(exp), 'saved file equals the expected bytes (Python)', f'{len(out)} vs {len(exp)}')
    c(not P.doc()['dirty'], 'document is clean after saving')

    # Checksums panel vs hashlib / zlib
    P.js("() => hexStudio.sidebar.computeHashes('file')")
    pg.wait_for_selector('.hash-row[data-algo="sha256"]')
    got = P.js("() => Object.fromEntries([...document.querySelectorAll('.hash-row')].map(r => [r.dataset.algo, r.querySelector('.hash-val').textContent]))")
    c(got['sha256'] == hashlib.sha256(exp).hexdigest(), 'SHA-256 matches hashlib')
    c(got['sha1'] == hashlib.sha1(exp).hexdigest(), 'SHA-1 matches hashlib')
    c(got['md5'] == hashlib.md5(exp).hexdigest(), 'MD5 matches hashlib')
    c(got['crc32'] == f'{zlib.crc32(exp):08x}', 'CRC-32 matches zlib', got['crc32'])
    P.js("() => hexStudio.viewer.reveal(0x1000, 0x1000 + 777)")
    P.js("() => hexStudio.sidebar.computeHashes('selection')")
    pg.wait_for_timeout(600)
    got = P.js("() => Object.fromEntries([...document.querySelectorAll('.hash-row')].map(r => [r.dataset.algo, r.querySelector('.hash-val').textContent]))")
    part = exp[0x1000:0x1000 + 777]
    c(got.get('sha256') == hashlib.sha256(part).hexdigest() and got.get('crc32') == f'{zlib.crc32(part):08x}', 'selection checksums match hashlib/zlib')
    pg.locator('.checksum-view input.input').fill(hashlib.md5(part).hexdigest().upper())
    c(P.js("() => document.querySelector('.hash-row[data-algo=\"md5\"]').classList.contains('match')"), 'pasted checksum is matched (case-insensitive)')

    P.shot('desktop-edit.png')
    c(not P.errors, 'no console errors', P.errors)
    P.close(); b.close()

sys.exit(0 if c.done() else 1)
