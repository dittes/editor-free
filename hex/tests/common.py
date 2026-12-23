"""What the Hex Studio tests share: a page with the app, clicking bytes, saving, counting checks."""
import json, os

URL = os.environ.get('HEX_URL', 'http://localhost:8140/hex/')
OUT = os.environ.get('HEX_OUT', '/tmp/hex-out')   # exports and screenshots
DATA = os.path.join(OUT, 'in')                    # made by fixtures.py
os.makedirs(OUT, exist_ok=True)


class Page:
    def __init__(self, browser, lang='en', theme='light', mobile=False, **ctx):
        opts = dict(viewport={'width': 1400, 'height': 860}, accept_downloads=True)
        if mobile:
            opts = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True, accept_downloads=True,
                        user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        opts.update(ctx)
        self.ctx = browser.new_context(**opts)
        self.ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        self.pg = self.ctx.new_page()
        self.errors = []
        self.pg.on('console', lambda m: self.errors.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        self.outside = []
        self.pg.on('request', lambda r: None if r.url.startswith((URL.split('/hex')[0], 'blob:', 'data:')) else self.outside.append(r.url))
        self.pg.on('pageerror', lambda e: self.errors.append('PAGEERROR ' + str(e)))
        self.pg.add_init_script(f"""
          localStorage.setItem('editorfree.lang', {json.dumps(lang)});
          localStorage.setItem('editorfree.theme', {json.dumps(theme)});
          // Save through downloads so tests can capture the bytes
          window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined;
        """)
        self.pg.goto(URL)
        self.pg.wait_for_function('window.hexStudio')
        self.pg.wait_for_timeout(300)

    def open(self, name):
        pg = self.pg
        pg.evaluate("() => { let i = document.getElementById('tf'); if (!i) { i = document.createElement('input'); i.type = 'file'; i.id = 'tf'; i.multiple = true; i.hidden = true; document.body.append(i); } }")
        pg.set_input_files('#tf', [os.path.join(DATA, n) for n in (name if isinstance(name, list) else [name])])
        pg.evaluate("async () => { const fs = [...document.getElementById('tf').files]; for (const f of fs) await hexStudio.openFile(f); }")
        pg.wait_for_timeout(400)

    def js(self, code, arg=None):
        return self.pg.evaluate(code, arg)

    def doc(self):
        return self.js("() => { const d = hexStudio.viewer.doc; return d && { size: d.size, cursor: d.cursor, nibble: d.nibble, sel: d.sel, mode: d.mode, pane: d.pane, dirty: d.dirty, name: d.name, bpr: d.bytesPerRow }; }")

    def bytes(self, start, n):
        return bytes(self.js("async ([s, n]) => [...await hexStudio.viewer.doc.read(s, n)]", [start, n]))

    def click_byte(self, off, pane='hex'):
        """Click a byte cell (scrolling it into view first)."""
        self.js("o => hexStudio.viewer.ensureVisible(o, true)", off)
        self.pg.wait_for_timeout(120)
        box = self.js("""([o, pane]) => {
          const g = hexStudio.viewer.focusGrid, d = g.doc;
          const r = Math.floor(o / d.bytesPerRow) - g.top, i = o % d.bytesPerRow;
          const row = g.rows[r]; const cell = (pane === 'hex' ? row.b : row.c)[i];
          const b = cell.getBoundingClientRect(); return { x: b.left + b.width * 0.3, y: b.top + b.height / 2 };
        }""", [off, pane])
        self.pg.mouse.click(box['x'], box['y'])
        self.pg.wait_for_timeout(80)

    def save_download(self, fn='() => hexStudio.save()'):
        with self.pg.expect_download() as d:
            self.js(fn)
        dl = d.value
        path = os.path.join(OUT, dl.suggested_filename)
        dl.save_as(path)
        return path

    def missing(self):
        return self.js('() => window.__missingStrings()')

    def shot(self, name):
        self.pg.wait_for_timeout(250)
        self.pg.screenshot(path=os.path.join(OUT, name))

    def close(self):
        self.ctx.close()


def browser(p):
    return p.chromium.launch(executable_path=os.environ.get('CHROME') or None)


class Check:
    def __init__(self):
        self.fails = []
        self.n = 0

    def __call__(self, cond, label, detail=''):
        self.n += 1
        print(('  ok   ' if cond else '  FAIL ') + label + (f'  [{detail}]' if detail and not cond else ''))
        if not cond:
            self.fails.append(label)

    def done(self):
        print(f'\n{self.n - len(self.fails)}/{self.n} checks passed')
        if self.fails:
            print('FAILED:', *self.fails, sep='\n  - ')
        return not self.fails
