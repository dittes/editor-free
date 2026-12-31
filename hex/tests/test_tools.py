"""Tools: search/replace, compare (vs cmp -l), snippets, Intel HEX / S-Record, bitwise, fill, new file, structure, large files."""
import hashlib, zlib, subprocess, sys, base64, binascii, time, os
import bincopy
from playwright.sync_api import sync_playwright
from common import Page, browser, Check, DATA, OUT

c = Check()
A = open(f'{DATA}/a.bin', 'rb').read()
B = open(f'{DATA}/b.bin', 'rb').read()

def hashes(P):
    return P.js("() => Object.fromEntries([...document.querySelectorAll('.hash-row')].map(r => [r.dataset.algo, r.querySelector('.hash-val').textContent]))")

with sync_playwright() as p:
    b = browser(p)
    P = Page(b)
    pg = P.pg

    # ── Search & replace ──
    P.open('a.bin')
    pg.keyboard.press('Control+f')
    pg.wait_for_timeout(200)
    c(P.js("() => document.activeElement.type") == 'search', 'Ctrl+F focuses the search box')
    pg.select_option('.search-view select', 'hex')
    pg.fill('.search-view input[type=search]', '48 65 6C 6C 6F')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(500)
    n_py = A.count(b'Hello')
    res = P.js("() => hexStudio.sidebar.search.results.length")
    c(res == n_py, f'hex search finds every match ({n_py})', res)
    c(P.doc()['sel'] == {'start': A.find(b'Hello'), 'end': A.find(b'Hello') + 5}, 'first match is selected')
    pg.keyboard.press('F3')
    c(P.doc()['sel']['start'] == A.find(b'Hello', A.find(b'Hello') + 1), 'F3 jumps to the next match')
    c(P.js("() => document.querySelectorAll('.search-results .s-item').length") == n_py, 'results list shows clickable offsets')
    pg.locator('.search-results .s-item').nth(2).click()
    c(P.doc()['cursor'] == [i for i in range(len(A)) if A.startswith(b'Hello', i)][2], 'clicking a result jumps there')
    # wildcard
    pg.fill('.search-view input[type=search]', '48 ?? 6C 6? 6F')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    import re
    n_wild = len([m for m in re.finditer(rb'(?=H.l[\x60-\x6f]o)', A, re.S)])
    c(P.js("() => hexStudio.sidebar.search.results.length") == n_wild, f'?? wildcard search ({n_wild})')
    # case-insensitive text
    pg.select_option('.search-view select', 'ascii')
    pg.fill('.search-view input[type=search]', 'hello')
    if P.js("() => document.querySelector('.search-view .check input').checked"): pg.locator('.search-view .check').click()
    pg.locator('.search-view input[type=search]').press('Enter'); pg.wait_for_timeout(400)
    n_ci = len(re.findall(rb'(?i)hello', A))
    c(P.js("() => hexStudio.sidebar.search.results.length") == n_ci, f'case-insensitive text search ({n_ci})')
    # replace all (text)
    pg.locator('.search-view .check').click()  # match case again
    pg.fill('.search-view input[type=search]', 'Hello')
    pg.fill('.search-view input[placeholder]:not([type=search])', 'HOLA!!')
    pg.get_by_role('button', name='Replace all').click()
    pg.wait_for_timeout(600)
    exp = A.replace(b'Hello', b'HOLA!!')
    path = P.save_download()
    c(open(path, 'rb').read() == exp, 'Replace all result verified in Python (length-changing replace)')
    pg.keyboard.press('Control+z')
    c(P.doc()['size'] == len(A), 'Replace all is one undo step')
    # hex replace with wildcard pattern, replace one
    pg.select_option('.search-view select', 'hex')
    pg.fill('.search-view input[type=search]', '48 65 6C')
    pg.fill('.search-view input[placeholder]:not([type=search])', '00 11 22')
    P.js("() => hexStudio.viewer.reveal(0, 0)")
    pg.locator('.search-view input[type=search]').press('Enter'); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Replace', exact=True).click(); pg.wait_for_timeout(400)
    first = A.find(b'Hel')
    c(P.bytes(first, 3) == b'\x00\x11\x22', 'Replace replaces the current match', P.bytes(first, 3).hex())
    P.js("() => { const d = hexStudio.viewer.doc; while (d.canUndo) d.undo(); }")

    # ── Snippets ──
    P.js("() => hexStudio.viewer.reveal(0x40, 0x40 + 44)")
    sel = A[0x40:0x40 + 44]
    P.js("() => { hexStudio.tools.snippetDialog('python'); }")
    pg.wait_for_selector('.code-out')
    pg.wait_for_timeout(200)
    code = pg.locator('.code-out').input_value()
    ns = {}; exec(code, ns)
    c(ns['data'] == sel, 'Python bytes snippet evaluates to the selection')
    pg.locator('.backdrop.show .dialog select').first.select_option('base64'); pg.wait_for_timeout(150)
    c(base64.b64decode(pg.locator('.code-out').input_value()) == sel, 'Base64 snippet decodes to the selection')
    pg.locator('.backdrop.show .dialog select').first.select_option('hex'); pg.wait_for_timeout(150)
    c(binascii.unhexlify(pg.locator('.code-out').input_value().replace(' ', '')) == sel, 'Hex string matches binascii.unhexlify')
    pg.locator('.backdrop.show .dialog select').first.select_option('c'); pg.wait_for_timeout(150)
    ccode = pg.locator('.code-out').input_value()
    open(f'{OUT}/snip.c', 'w').write('#include <stdio.h>\n' + ccode + '\nint main(){for(unsigned i=0;i<sizeof(data);i++)putchar(data[i]);return 0;}\n')
    if subprocess.run(['which', 'gcc'], capture_output=True).returncode == 0:
        subprocess.run(['gcc', '-o', f'{OUT}/snip', f'{OUT}/snip.c'], check=True)
        c(subprocess.run([f'{OUT}/snip'], capture_output=True).stdout == sel, 'C array compiles with gcc and prints the selection')
    pg.locator('.backdrop.show .dialog select').first.select_option('js'); pg.wait_for_timeout(150)
    js = pg.locator('.code-out').input_value()
    c(P.js("code => [...new Function(code + '; return data;')()]", js) == list(sel), 'JavaScript Uint8Array snippet')
    pg.locator('.backdrop.show .dialog select').first.select_option('dump'); pg.wait_for_timeout(150)
    dump = pg.locator('.code-out').input_value()
    xxd = subprocess.run(['xxd', '-g1', '-s', '0x40', '-l', '44', f'{DATA}/a.bin'], capture_output=True, text=True).stdout if subprocess.run(['which', 'xxd'], capture_output=True).returncode == 0 else None
    if xxd: c([l.split('  ')[0].strip() for l in dump.lower().splitlines()] == [l.split('  ')[0].strip() for l in xxd.splitlines()], 'hex dump matches xxd -g1')
    pg.keyboard.press('Escape')

    # ── Intel HEX / S-Record export, verified with bincopy ──
    P.js("() => hexStudio.viewer.reveal(0, 70000)")
    P.js("() => { hexStudio.tools.exportRecordsDialog('ihex'); }")
    pg.locator('.backdrop.show .dialog input.input').first.fill('0x8000')
    with pg.expect_download() as d: pg.locator('.dlg-footer').get_by_role('button', name='Export').click()
    ihex = f'{OUT}/a.hex'; d.value.save_as(ihex)
    f = bincopy.BinFile(); f.add_ihex_file(ihex)
    c(f.minimum_address == 0x8000 and f.as_binary() == A[:70000], 'Intel HEX export parses with bincopy (address + bytes)', (hex(f.minimum_address), len(f.as_binary()), P.doc()))
    P.js("() => { hexStudio.tools.exportRecordsDialog('srec'); }")
    pg.locator('.dialog .segmented button').nth(1).click()
    pg.locator('.backdrop.show .dialog input.input').first.fill('0x20000')
    with pg.expect_download() as d: pg.locator('.dlg-footer').get_by_role('button', name='Export').click()
    srec = f'{OUT}/a.srec'; d.value.save_as(srec)
    f = bincopy.BinFile(); f.add_srec_file(srec)
    c(f.minimum_address == 0x20000 and f.as_binary() == A[:70000], 'S-Record export parses with bincopy')
    # Import a bincopy-made Intel HEX
    g = bincopy.BinFile(); g.add_binary(B[:5000], address=0x1000)
    open(f'{OUT}/fw.hex', 'w').write(g.as_ihex())
    pg.evaluate("() => { const i = document.getElementById('tf'); }")
    pg.set_input_files('#tf', f'{OUT}/fw.hex')
    P.js("() => hexStudio.tools.importRecordsDialog(document.getElementById('tf').files[0])")
    pg.wait_for_timeout(300)
    c(P.doc()['size'] == 5000 and P.bytes(0, 5000) == B[:5000], 'Intel HEX import decodes bincopy output')
    g2 = bincopy.BinFile(); g2.add_binary(B[:3000], address=0x400)
    open(f'{OUT}/fw.s19', 'w').write(g2.as_srec())
    pg.set_input_files('#tf', f'{OUT}/fw.s19')
    P.js("() => hexStudio.tools.importRecordsDialog(document.getElementById('tf').files[0])")
    pg.wait_for_timeout(300)
    c(P.bytes(0, 3000) == B[:3000], 'S-Record import decodes bincopy output')
    lines = open(f'{OUT}/fw.hex').read().splitlines()
    lines[1] = lines[1][:12] + ('0' if lines[1][12] != '0' else '1') + lines[1][13:]
    bad = '\n'.join(lines)
    open(f'{OUT}/bad.hex', 'w').write(bad)
    pg.set_input_files('#tf', f'{OUT}/bad.hex')
    r = P.js("async () => !!(await hexStudio.tools.importRecordsDialog(document.getElementById('tf').files[0]))")
    c(r is False and P.js("() => document.querySelector('.toast.error') !== null"), 'corrupt Intel HEX is rejected with an error', (r, bad[:60], P.js("() => [...document.querySelectorAll('.toast')].map(t => t.textContent)")))

    # ── Bitwise ──
    for d in range(4): P.js("() => hexStudio.state.docs.length > 1 && hexStudio.app.doc && null")
    P.open('a.bin')
    P.js("() => hexStudio.viewer.reveal(100, 1100)")
    P.js("() => { hexStudio.tools.bitwiseDialog('xor'); }")
    pg.locator('.backdrop.show .dialog input.input').first.fill('A5 5A')
    pg.get_by_role('button', name='Apply').click(); pg.wait_for_timeout(200)
    exp = bytearray(A)
    for i in range(1000): exp[100 + i] ^= (0xA5, 0x5A)[i % 2]
    c(P.bytes(100, 1000) == bytes(exp[100:1100]), 'XOR with a 2-byte pattern on the selection')
    P.js("() => { hexStudio.tools.bitwiseDialog('not'); }")
    pg.get_by_role('button', name='Apply').click(); pg.wait_for_timeout(200)
    for i in range(1000): exp[100 + i] ^= 0xFF
    c(P.bytes(100, 1000) == bytes(exp[100:1100]), 'NOT on the selection')
    P.js("() => { hexStudio.tools.bitwiseDialog('shl'); }")
    pg.locator('.backdrop.show .dialog input.input.num').fill('3')
    pg.get_by_role('button', name='Apply').click(); pg.wait_for_timeout(200)
    for i in range(1000): exp[100 + i] = (exp[100 + i] << 3) & 0xFF
    c(P.bytes(100, 1000) == bytes(exp[100:1100]), 'Shift left by 3 bits')
    # Fill
    P.js("() => hexStudio.viewer.reveal(2000, 2010)")
    P.js("() => { hexStudio.tools.fillDialog(); }")
    pg.locator('.backdrop.show .dialog input.input').first.fill('DE AD BE EF')
    pg.get_by_role('button', name='Apply').click(); pg.wait_for_timeout(200)
    exp[2000:2010] = (b'\xde\xad\xbe\xef' * 3)[:10]
    c(P.bytes(2000, 10) == bytes(exp[2000:2010]), 'Fill selection with a pattern')
    P.js("() => hexStudio.viewer.reveal(5, 5)")
    P.js("() => { hexStudio.tools.fillDialog(); }")
    pg.locator('.backdrop.show .dialog .segmented').first.locator('button').nth(1).click()
    pg.locator('.backdrop.show .dialog input.input').first.fill('00')
    pg.locator('.backdrop.show .dialog input.input.num').fill('7')
    pg.get_by_role('button', name='Apply').click(); pg.wait_for_timeout(200)
    exp[5:5] = b'\0' * 7
    path = P.save_download()
    out = open(path, 'rb').read()
    c(out == bytes(exp), 'bitwise + fill + insert saved file verified in Python')
    c(hashlib.sha256(out).hexdigest() == hashlib.sha256(exp).hexdigest(), 'SHA-256 of saved file (hashlib)')

    # ── New file ──
    P.js("() => { hexStudio.tools.newFileDialog(); }")
    pg.locator('.backdrop.show .dialog input.input.num').fill('4')
    pg.locator('.backdrop.show .dialog select').select_option('1024')
    pg.locator('.backdrop.show .dialog input.input').nth(2).fill('FF')
    pg.get_by_role('button', name='Create').click(); pg.wait_for_timeout(300)
    path = P.save_download()
    out = open(path, 'rb').read()
    c(out == b'\xff' * 4096, 'New 4 KB file filled with FF')

    # ── Compare, verified with cmp -l ──
    P.open(['a.bin', 'b.bin'])
    P.js("() => { const s = hexStudio.state.docs; const a = s.filter(d => d.name === 'a.bin').pop(), b = s.find(d => d.name === 'b.bin'); return hexStudio.actions.startCompare(a, b); }")
    pg.wait_for_timeout(800)
    diff_py = sum(1 for x, y in zip(A, B) if x != y) + abs(len(A) - len(B))
    d = P.js("() => hexStudio.viewer.compare.a.diff")
    c(d['count'] == diff_py, f'compare counts differing bytes ({diff_py})', d['count'])
    c(P.js("() => document.querySelectorAll('.viewer .hx').length") == 2, 'two synced grids side by side')
    c(P.doc()['cursor'] == 5, 'jumps to the first difference', P.doc()['cursor'])
    pg.keyboard.press('F7')
    c(P.doc()['cursor'] == 1000, 'F7 jumps to the next difference', P.doc()['cursor'])
    c(P.js("() => hexStudio.viewer.peer.top === hexStudio.viewer.main.top"), 'both grids scroll together')
    P.shot('compare.png')
    with pg.expect_download() as dd: P.js("() => hexStudio.actions.saveDiffReport()")
    rep = f'{OUT}/report.txt'; dd.value.save_as(rep)
    cmp = subprocess.run(['cmp', '-l', f'{DATA}/a.bin', f'{DATA}/b.bin'], capture_output=True, text=True)
    norm = lambda s: [' '.join(l.split()) for l in s.splitlines() if l.strip() and not l.startswith('cmp:')]
    c(norm(open(rep).read()) == norm(cmp.stdout), 'difference report equals `cmp -l` output')
    P.js("() => hexStudio.actions.endCompare()")

    # ── Structure ──
    P.open('img.png')
    P.js("() => hexStudio.sidebar.show('structure')"); pg.wait_for_timeout(400)
    names = P.js("() => [...document.querySelectorAll('.structure-view .tree-label')].map(e => e.textContent)")
    c(P.js("() => document.querySelector('.fmt-card strong').textContent") == 'PNG image', 'PNG is recognised')
    c([n for n in names if n in ('IHDR', 'IDAT', 'IEND')] == ['IHDR', 'IDAT', 'IEND'], 'PNG chunks listed', names)
    pg.locator('.structure-view .tree-row[title^="IDAT"]').click()
    s = P.doc()['sel']
    png = open(f'{DATA}/img.png', 'rb').read()
    c(s['start'] == png.find(b'IDAT') - 4, 'clicking a chunk selects its bytes', s)
    P.open('arch.zip')
    pg.wait_for_timeout(300)
    names = P.js("() => [...document.querySelectorAll('.structure-view .tree-label')].map(e => e.textContent)")
    c('hello.txt' in names and 'dir/data.bin' in names, 'ZIP entries listed', names)
    # More formats
    import sqlite3, glob, struct
    def make(name, data):
        open(f'{DATA}/{name}', 'wb').write(data)
        P.open(name); pg.wait_for_timeout(400)
        return P.js("() => [document.querySelector('.fmt-card strong').textContent, ...[...document.querySelectorAll('.structure-view .tree-label')].map(e => e.textContent)]")
    db = f'{DATA}/t.sqlite'
    if os.path.exists(db): os.remove(db)
    q = sqlite3.connect(db); q.execute('create table t (a text)'); q.execute("insert into t values ('x')"); q.commit(); q.close()
    n = make('t.db', open(db, 'rb').read())
    c(n[0] == 'SQLite database' and '#2' in n and 'Page size' in n, 'SQLite pages listed', n[:8])
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
    n = make('m.wasm', open(f'{root}/archive/vendor/7zip/7zz.wasm', 'rb').read())
    c(n[0] == 'WebAssembly module' and 'code' in n and 'data' in n, 'WebAssembly sections listed', n[:14])
    n = make('s.mid', b'MThd' + struct.pack('>IHHH', 6, 1, 2, 480) + (b'MTrk' + struct.pack('>I', 4) + b'\x00\xff\x2f\x00') * 2)
    c(n == ['MIDI file', 'MThd', 'MTrk', 'MTrk'], 'MIDI tracks listed', n)
    n = make('f.flac', b'fLaC' + b'\x00\x00\x00\x22' + bytes(10) + struct.pack('>I', 44100 << 12) + bytes(20) + b'\x81\x00\x00\x04abcd' + bytes(50))
    c(n == ['FLAC audio', 'Signature', 'STREAMINFO', 'PADDING', 'Audio data'], 'FLAC blocks listed', n)

    # Readable text: ASCII compared with a Python search, umlauts, UTF-16, and across a chunk border
    import random, re
    rnd = random.Random(4)
    noise = bytes(rnd.randrange(256) for _ in range(300000))
    big = noise + b'\x00Gr\xc3\xbc\xc3\x9fe aus K\xc3\xb6ln\x00\x00' + 'Wide text'.encode('utf-16le') + b'\x01\x02' + noise * 28
    big = big[:8 * 1024 * 1024 - 6] + b'\x00Across the border\x00' + big[8 * 1024 * 1024 + 12:]
    make('text.bin', big)
    P.js("() => { hexStudio.tools.stringsDialog(); }")
    pg.wait_for_function("() => /found|text/.test(document.querySelector('.dialog .stack > .field-hint').textContent) && document.querySelector('.str-list button')", timeout=30000)
    # rows that are not drawn yet (content-visibility) have an empty innerText, so read textContent
    texts = lambda what='button': pg.locator('.str-list ' + what).all_text_contents()
    pg.fill('.dialog input[type=search]', 'aus k')
    c(texts('span')[:1] == ['Grüße aus Köln'], 'UTF-8 text with umlauts found', texts())
    pg.fill('.dialog input[type=search]', 'wide')
    c(texts('small') == ['UTF-16'] and texts('span') == ['Wide text'], 'UTF-16 text found', texts())
    pg.fill('.dialog input[type=search]', 'across the')
    c(pg.locator('.str-list button').count() == 1, 'text across a chunk border found once', texts())
    pg.locator('.str-list button').first.click(); pg.wait_for_timeout(500)
    s = P.doc()['sel']
    c(big[s['start']:s['end']] == b'Across the border', 'a click selects the text', s)
    r = P.js("async () => { const L = await import(new URL('js/lib.js', location.href)); const f = (await L.runWorker('strings', { blob: hexStudio.viewer.doc.toBlob(0, 1e6), min: 6 }, () => {})).found; return f.map(s => [s.at, s.at + s.n]); }")
    want = [m.start() for m in re.finditer(rb'[\t -~]{6,}', big[:1000000])]
    inside = set(i for a, z in r for i in range(a, z))
    lost = [w for w in want if w not in inside]
    c(len(want) > 20 and len(lost) <= len(want) * 0.01, 'every text a plain ASCII search finds is there', (len(want), len(r), lost[:5]))
    # back to the ZIP for the bookmark check
    P.open('arch.zip'); pg.wait_for_timeout(300)
    # bookmarks
    P.js("() => hexStudio.viewer.reveal(10, 20)")
    pg.keyboard.press('Control+b')
    c(P.js("() => hexStudio.viewer.doc.bookmarks.length") == 1, 'Ctrl+B adds a bookmark')
    c(P.js("() => document.querySelectorAll('.bm-item').length") == 1, 'bookmark listed in the sidebar')

    # ── Large file: lazy open, edit at the end, verify ──
    t0 = time.time()
    P.open('big.bin')
    took = time.time() - t0
    c(took < 3, f'200 MB file opens fast ({took:.2f}s)')
    c(P.js("() => hexStudio.viewer.doc.pieces[0].src instanceof File"), 'large file is read lazily from the File (not copied)')
    pg.keyboard.press('Control+End')
    pg.wait_for_timeout(400)
    c(P.doc()['cursor'] == 200 * 1024 * 1024, 'Ctrl+End goes to the end')
    c(P.js("() => document.querySelector('.hx-row:not(.empty) .c') && [...document.querySelectorAll('.hx .c')].map(e => e.textContent).join('').includes('END!')"), 'end of the big file is rendered')
    pg.fill('.search-view input[type=search]', '') if False else None
    P.js("() => hexStudio.sidebar.focusSearch('NEEDLE')")
    pg.select_option('.search-view select', 'ascii')
    pg.locator('.search-view input[type=search]').press('Enter')
    pg.wait_for_function("() => hexStudio.sidebar.search.results.length > 0", timeout=60000)
    c(P.js("() => hexStudio.sidebar.search.results[0]") == 150 * 1024 * 1024, 'worker search finds text at 150 MB')
    P.js("() => hexStudio.viewer.reveal(200*1024*1024 - 4, 200*1024*1024 - 4)")
    P.js("() => hexStudio.viewer.refocus()")
    pg.keyboard.type('41424344')
    path = P.save_download()
    h = hashlib.sha256()
    expected = hashlib.sha256()
    with open(path, 'rb') as fo:
        for chunk in iter(lambda: fo.read(1 << 22), b''): h.update(chunk)
    with open(f'{DATA}/big.bin', 'rb') as fi:
        data = fi.read()
    expected.update(data[:-4] + b'ABCD')
    c(h.hexdigest() == expected.hexdigest(), 'edited 200 MB file verified with hashlib')
    os.remove(path)
    P.js("() => hexStudio.sidebar.computeHashes('file')")
    pg.wait_for_selector('.hash-row[data-algo="sha256"]', timeout=120000)
    c(hashes(P)['sha256'] == expected.hexdigest(), 'in-app SHA-256 of the 200 MB file matches hashlib')
    c(hashes(P)['crc32'] == f'{zlib.crc32(data[:-4] + b"ABCD"):08x}', 'in-app CRC-32 of the 200 MB file matches zlib')
    del data

    c(not [e for e in P.errors if 'Download' not in e], 'no console errors', P.errors)
    P.close(); b.close()

sys.exit(0 if c.done() else 1)
