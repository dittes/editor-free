#!/usr/bin/env python3
"""End-to-end tests for Resume Studio (Playwright + Chrome) and the independent PDF check.

Start the app first:  python3 -m http.server 8765 --bind 127.0.0.1   (in the resume folder)
Then:                 python3 tests/run_tests.py [--chrome /path/to/chrome]

Runs desktop and mobile, each in light and dark mode:
  zero console errors, zero missing interface strings (all six languages),
  inline editing with undo/redo, switching through all templates, PDF export,
  and verify_pdf.py (pypdf + pdfplumber) on every exported PDF.
"""
import json, os, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

URL = os.environ.get('RS_URL', 'http://127.0.0.1:8765/index.html')
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = tempfile.mkdtemp(prefix='resumestudio-tests-')
CHROME = sys.argv[sys.argv.index('--chrome') + 1] if '--chrome' in sys.argv else ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
TEMPLATES = ['classic', 'modern', 'minimal', 'executive', 'timeline', 'compact', 'elegant', 'tech', 'contrast', 'plain']
LANGS = ['en', 'de', 'fr', 'es', 'cs', 'pl']
results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('  ok   ' if cond else '  FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))
    return cond


def new_page(browser, mobile, scheme, lang='en'):
    opts = dict(color_scheme=scheme, accept_downloads=True)
    if mobile: opts.update(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    else: opts.update(viewport={'width': 1440, 'height': 960})
    ctx = browser.new_context(**opts)
    # Use downloads instead of the native save dialog, and pick the language.
    ctx.add_init_script("delete window.showSaveFilePicker; delete window.showOpenFilePicker; localStorage.setItem('resumestudio.lang', '%s');" % lang)
    pg = ctx.new_page()
    pg.errors = []
    pg.on('console', lambda m: pg.errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: pg.errors.append('PAGEERROR ' + str(e)))
    pg.goto(URL); pg.wait_for_timeout(900)
    return ctx, pg


def press(pg, mobile, locator):
    (locator.tap if mobile else locator.click)()


def active(pg, expr):
    return pg.evaluate(f'(() => {{ const d = window.resumeStudio.state.active; return {expr}; }})()')


def export_pdf(pg, mobile, name):
    if mobile: pg.evaluate('void window.resumeStudio.exportPdf()')  # in the menu on phones
    else: pg.click('#toolbar .tb-btn[data-id="export"]')
    pg.wait_for_selector('.dlg-footer .btn.primary'); pg.wait_for_timeout(1200)
    with pg.expect_download() as dl:
        press(pg, mobile, pg.locator('.dlg-footer .btn.primary'))
    pdf = os.path.join(OUT, name + '.pdf')
    dl.value.save_as(pdf)
    js = os.path.join(OUT, name + '.json')
    json.dump(active(pg, 'd.toJSON()'), open(js, 'w', encoding='utf-8'), ensure_ascii=False)
    layout = pg.evaluate("(async () => (await import('./js/templates.js')).template(window.resumeStudio.state.active.style.templateId).layout)()")
    return pdf, js, layout


def verify(pdf, js, layout, attachment=True):
    cmd = [sys.executable, os.path.join(HERE, 'verify_pdf.py'), pdf, js, f'--layout={"two" if layout != "single" else "single"}'] + (['--attachment'] if attachment else [])
    r = subprocess.run(cmd, capture_output=True, text=True)
    print('       ' + r.stdout.strip().replace('\n', '\n       '))
    return r.returncode == 0, r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-300:]


def scenario(browser, mobile, scheme):
    tag = f'{"mobile" if mobile else "desktop"}-{scheme}'
    print(f'\n== {tag}')
    ctx, pg = new_page(browser, mobile, scheme)
    check(f'{tag}: start screen shows the privacy line', pg.locator('.start-privacy').count() and 'Offline' in pg.inner_text('.start-privacy'))
    # New resume from the gallery
    press(pg, mobile, pg.locator('.start-card').first)
    pg.wait_for_selector('.gal-card'); pg.wait_for_timeout(600)
    press(pg, mobile, pg.locator('.gal-card[data-id="classic"]'))
    press(pg, mobile, pg.locator('.dlg-footer .btn.primary')); pg.wait_for_timeout(1500)
    check(f'{tag}: new resume opens', active(pg, 'd && d.style.templateId') == 'classic')
    check(f'{tag}: page is drawn', pg.locator('.rpage').count() >= 1)

    marker = f'Zebra Quantum {scheme.title()} {"M" if mobile else "D"}'
    if not mobile:
        # Inline editing on the page
        s0 = active(pg, 'd.undoStack.length')
        f = pg.locator('.rb-field[data-bind^="i:"][data-bind$=":title"]').first
        bind = f.get_attribute('data-bind')
        f.click(position={'x': 20, 'y': 5}); pg.wait_for_timeout(250)
        check(f'{tag}: click opens the inline editor', pg.locator('.inline-ed').count() == 1)
        pg.keyboard.press('Control+a'); pg.keyboard.type(marker); pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
        sec, item = bind.split(':')[1:3]
        get_title = f"d.item('{sec}', '{item}').title"
        check(f'{tag}: typed text is in the document', active(pg, get_title) == marker, active(pg, get_title))
        # Enter in a bullet splits it into a new bullet
        n0 = active(pg, f"d.item('{sec}', '{item}').bullets.length")
        pg.locator(f'.rb-field[data-bind^="b:{sec}:{item}:"]').first.click(); pg.wait_for_timeout(200)
        pg.keyboard.press('Control+End'); pg.keyboard.press('Enter'); pg.keyboard.type('Cut costs by **42 %** with Nimbus Orchid.')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
        check(f'{tag}: Enter adds a bullet', active(pg, f"d.item('{sec}', '{item}').bullets.length") == n0 + 1)
        # Undo / redo: step back through every edit, then forward again
        steps = active(pg, 'd.undoStack.length') - s0
        check(f'{tag}: edits are on the undo stack', steps >= 2, active(pg, 'd.undoStack.map(x => x.label)'))
        for _ in range(steps): pg.keyboard.press('Control+z'); pg.wait_for_timeout(150)
        check(f'{tag}: undo removes the bullet and restores the title', active(pg, f"d.item('{sec}', '{item}').bullets.length") == n0 and active(pg, get_title) != marker)
        for _ in range(steps): pg.keyboard.press('Control+y'); pg.wait_for_timeout(150)
        check(f'{tag}: redo brings both back', active(pg, get_title) == marker and active(pg, f"d.item('{sec}', '{item}').bullets.length") == n0 + 1)
    else:
        # Mobile: the form is shown at first; go to the page, tap the name, type in the field above the keyboard
        press(pg, mobile, pg.locator('[data-view="page"]')); pg.wait_for_timeout(300)
        pg.locator('.rb-field[data-bind="p:fullName"]').first.tap(force=True); pg.wait_for_timeout(600)
        if pg.locator('.inline-ed').count():
            pg.keyboard.press('Control+a'); pg.keyboard.type(marker); pg.keyboard.press('Escape')
        else:
            inp = pg.locator('.insp input.input').first
            inp.fill(marker); inp.blur()
        pg.wait_for_timeout(500)
        check(f'{tag}: edit by tapping works', active(pg, 'd.profile.fullName') == marker, active(pg, 'd.profile.fullName'))
        pg.evaluate('window.resumeStudio.undo()'); pg.wait_for_timeout(300)
        check(f'{tag}: undo', active(pg, 'd.profile.fullName') != marker)
        pg.evaluate('window.resumeStudio.redo()'); pg.wait_for_timeout(300)
        check(f'{tag}: redo', active(pg, 'd.profile.fullName') == marker)
        pg.mouse.click(5, 5)

    # Template switching (all templates), content stays the same
    before = active(pg, 'JSON.stringify(d.data.sections)')
    seen = []
    for tid in TEMPLATES:
        pg.evaluate(f"window.resumeStudio.actions.setTemplate('{tid}')"); pg.wait_for_timeout(350)
        seen.append(active(pg, 'd.style.templateId') == tid and pg.locator('.rpage').count() >= 1)
    check(f'{tag}: switched through {len(TEMPLATES)} templates', all(seen), seen)
    check(f'{tag}: content unchanged after switching', active(pg, 'JSON.stringify(d.data.sections)') == before)
    if not mobile:
        if not pg.locator('.rail-btn[data-tab="templates"].on').count(): pg.click('.rail-btn[data-tab="templates"]'); pg.wait_for_timeout(300)
        pg.click('.tpl-card[data-id="modern"]'); pg.wait_for_timeout(600)
        check(f'{tag}: template card click switches', active(pg, 'd.style.templateId') == 'modern')

    # Export two PDFs (single- and two-column) and verify them independently
    for tid in (['classic', 'modern'] if not mobile else ['timeline']):
        pg.evaluate(f"window.resumeStudio.actions.setTemplate('{tid}')"); pg.wait_for_timeout(500)
        pdf, js, layout = export_pdf(pg, mobile, f'{tag}-{tid}')
        good, last = verify(pdf, js, layout)
        check(f'{tag}: {tid} PDF passes pypdf/pdfplumber check', good, last)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)

    # Matching cover letter
    press(pg, mobile, pg.locator('#toolbar .tb-btn[data-id="letter"]')) if pg.locator('#toolbar .tb-btn[data-id="letter"]:visible').count() else pg.evaluate('window.resumeStudio.newCoverLetter()')
    pg.wait_for_timeout(1500)
    check(f'{tag}: cover letter opens with the same template', active(pg, 'd.kind') == 'coverLetter')
    pg.evaluate("(() => { const d = window.resumeStudio.state.active; d.change('Edit text', x => { x.letter.subject = 'Application as Platypus Engineer'; x.letter.body = 'First paragraph about Velvet Harbour.\\n\\nSecond paragraph with Copper Lantern.'; }); })()")
    pg.wait_for_timeout(600)
    pdf, js, layout = export_pdf(pg, mobile, f'{tag}-letter')
    good, last = verify(pdf, js, layout)
    check(f'{tag}: cover letter PDF passes the check', good, last)

    check(f'{tag}: zero console errors', not pg.errors, pg.errors[:3])
    pg.screenshot(path=os.path.join(OUT, f'{tag}.png'))
    ctx.close()


def i18n(browser):
    print('\n== languages')
    for lang in LANGS:
        ctx, pg = new_page(browser, False, 'light', lang)
        pg.evaluate("(() => { const R = window.resumeStudio; R.addDoc(new R.ResumeDoc(R.sampleData('modern'))); })()"); pg.wait_for_timeout(1200)
        for i in range(pg.locator('.menubar-item').count()):
            pg.locator('.menubar-item').nth(i).click(); pg.wait_for_timeout(100)
            subs = pg.locator('.menu .menu-item:has(.mi-key svg)')
            for j in range(subs.count()):
                try: subs.nth(j).hover(timeout=400); pg.wait_for_timeout(60)
                except Exception: pass
            pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
        for tab in ['sections', 'templates', 'ats']:
            pg.click(f'.rail-btn[data-tab="{tab}"]'); pg.wait_for_timeout(300)
        pg.fill('textarea.jd', 'Figma, Kubernetes, stakeholder management'); pg.wait_for_timeout(500)
        blocks = pg.locator('.rp-ui .rb')
        for k in range(min(blocks.count(), 30)):
            try: blocks.nth(k).click(timeout=300, force=True); pg.wait_for_timeout(40); pg.keyboard.press('Escape')
            except Exception: pass
        pg.click('#toolbar .tb-btn[data-id="export"]'); pg.wait_for_timeout(1500); pg.keyboard.press('Escape')
        pg.click('#toolbar .tb-btn[data-id="letter"]'); pg.wait_for_timeout(1200)
        if lang in ('de', 'cs', 'pl'):
            pg.locator('.tabstrip .tab').first.click(); pg.wait_for_timeout(600)
            pg.evaluate("window.resumeStudio.state.active.change('Edit text', d => { d.profile.fullName = 'Łukasz Žáček-Größer'; d.sections[1].items[0].bullets.push('Zažil ćmę, łódź, Straße und čeština – žluťoučký kůň.'); })")
            pg.wait_for_timeout(500)
            pdf, js, layout = export_pdf(pg, False, f'lang-{lang}')
            good, last = verify(pdf, js, layout)
            check(f'{lang}: PDF with accented text passes the check', good, last)
        missing = pg.evaluate('window.__missingStrings()')
        check(f'{lang}: no missing interface strings', missing == [], missing[:5])
        check(f'{lang}: zero console errors', not pg.errors, pg.errors[:3])
        ctx.close()


def word(browser):
    """Word files: what is exported opens in python-docx with real headings, and comes back complete; a typical Word resume is sorted into sections."""
    import base64, io
    from docx import Document
    print('\n== Word')
    ctx, pg = new_page(browser, False, 'light')
    for tid in TEMPLATES:
        r = pg.evaluate("""async id => {
          const R = window.resumeStudio, d = R.sampleData(id), { toDocx } = await import('./js/docx.js'), { fromDocx } = await import('./js/importers.js');
          const bytes = await toDocx(d), flat = x => x.sections.map(s => [s.type, s.items.map(i => [i.title, i.org, i.start, i.end, i.text, i.bullets].flat().filter(Boolean).join('|').replace(/[*]{2}/g, ''))]).sort();
          const back = await fromDocx(bytes);
          return { b64: btoa(String.fromCharCode(...bytes)), a: JSON.stringify(flat(d)), b: JSON.stringify(flat(back)), name: back.profile.fullName, mail: back.profile.email };
        }""", tid)
        d = Document(io.BytesIO(base64.b64decode(r['b64'])))
        paras = [q for q in d.element.body.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}pStyle')]
        styles = [q.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val') for q in paras]
        check(f'{tid}: Word file has a title, headings and lists', styles.count('Title') == 1 and styles.count('Heading1') + styles.count('SideHeading') >= 6 and styles.count('ListBullet') >= 6, styles)
        check(f'{tid}: Word file read back is complete', r['a'] == r['b'] and r['name'] == 'Alex Morgan' and r['mail'], f"{r['a']}\n{r['b']}")
    d = Document()
    d.sections[0].header.paragraphs[0].text = 'jana.kralova@example.com\t+420 601 234 567'
    d.add_heading('Jana Králová', 0); d.add_paragraph('Data analyst')
    d.add_heading('Work experience', 1)
    t = d.add_table(1, 2); t.cell(0, 0).text = 'Data Analyst'; t.cell(0, 1).text = '2019 – 2024'
    d.add_paragraph('Orchid Bank, Prague')
    d.add_paragraph('Built 30 reports used every day', style='List Bullet'); d.add_paragraph('Cut costs by 12 %', style='List Bullet')
    d.add_heading('Skills', 1); d.add_paragraph('SQL, Python, Excel')
    d.add_heading('Boats I have sailed', 1); d.add_paragraph('Copper Lantern')
    buf = io.BytesIO(); d.save(buf)
    r = pg.evaluate("""async a => { await window.resumeStudio.openBytes(new Uint8Array(a), 'cv.docx'); return window.resumeStudio.state.active.data; }""", list(buf.getvalue()))
    sec = [(s['type'], [i['title'] for i in s['items']]) for s in r['sections']]
    check('typical Word resume: name, contact and sections', r['profile']['fullName'] == 'Jana Králová' and r['profile']['email'] and r['profile']['phone'] and [s[0] for s in sec] == ['experience', 'skills', 'custom'] and sec[1][1] == ['SQL', 'Python', 'Excel'], (r['profile'], sec))
    check('typical Word resume: bullets', 'Cut costs by 12 %' in sum([i.get('bullets', []) for i in r['sections'][0]['items']], []), r['sections'][0]['items'])
    # Start and end year in paragraphs of their own
    y = Document(); y.add_heading('Anna Example', 0); y.add_heading('Experience', 1)
    for a, b, title, org in (('2019', '2021', 'Project Manager', 'Example GmbH'), ('2015', '2018', 'Engineer', 'Sample AG')):
        for s in (a, b, title, org): y.add_paragraph(s)
    buf = io.BytesIO(); y.save(buf)
    r = pg.evaluate("""async a => { const { fromDocx } = await import('./js/importers.js');
      try { return (await fromDocx(new Uint8Array(a))).sections.filter(s => s.type === 'experience').flatMap(s => s.items.map(i => [i.start, i.end, i.title, i.org])); } catch (e) { return String(e); } }""", list(buf.getvalue()))
    check('Word: years below each other become one period', r == [['2019', '2021', 'Project Manager', 'Example GmbH'], ['2015', '2018', 'Engineer', 'Sample AG']], r)
    pg.evaluate("window.resumeStudio.openBytes(new Uint8Array([80, 75, 3, 4, 0, 0]), 'x.docx')"); pg.wait_for_timeout(400)
    check('a broken Word file gives a clear message', 'not a Word document' in pg.inner_text('body'))
    ctx.close()


def reading(browser):
    """PDF import: resumes in typical layouts and languages, and the app's own templates without their attached data."""
    import import_cases
    print('\n== PDF import')
    ctx, pg = new_page(browser, False, 'light')
    plain = browser.new_page()
    for name, html, profile, sections in import_cases.CASES:
        plain.set_content(html)
        pdf = plain.pdf(prefer_css_page_size=True)
        data = pg.evaluate('async a => { await window.resumeStudio.openBytes(new Uint8Array(a), "cv.pdf"); return window.resumeStudio.state.active.data; }', list(pdf))
        wrong = import_cases.differences(data, profile, sections)
        check(f'{name}: read correctly', not wrong, '\n    '.join(wrong))
    plain.close()
    for tid in TEMPLATES:
        r = pg.evaluate("""async id => {
          const R = window.resumeStudio, d = R.sampleData(id), { fromPdf } = await import('./js/importers.js');
          const { data } = await fromPdf(await R.buildPdf(d, await R.prepareLayout(d, { mode: 'print' }), { attach: false }));
          const flat = x => JSON.stringify([x.profile, x.sections.map(s => [s.type, s.items.map(i => [i.title, i.org, i.location, i.start, i.end, i.text, i.bullets].flat().filter(Boolean).join('|').replace(/[*]{2}/g, ''))]).sort()]);
          return [flat(d), flat(data)];
        }""", tid)
        check(f'{tid}: PDF without attached data is read completely', r[0] == r[1], f'{r[0]}\n{r[1]}')
    plain = browser.new_page()
    scan = plain.pdf()
    plain.close()
    pg.evaluate('a => window.resumeStudio.openBytes(new Uint8Array(a), "scan.pdf")', list(scan)); pg.wait_for_timeout(300)
    check('a PDF without text gives a clear message', 'This PDF has no text' in pg.inner_text('body'))
    # The app logs a refused file on purpose, so exactly that one entry is expected here.
    others = [e for e in pg.errors if 'This PDF has no text' not in e]
    check('PDF import: zero unexpected console errors', not others, others[:3])
    ctx.close()


# RS_PART=desktop|mobile|languages|word|import runs one part, so the parts can run side by side
PART = os.environ.get('RS_PART')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']) if CHROME else p.chromium.launch()
    for mobile in (False, True):
        if PART and PART != ('mobile' if mobile else 'desktop'): continue
        for scheme in ('light', 'dark'):
            scenario(browser, mobile, scheme)
    if PART in (None, 'languages'): i18n(browser)
    if PART in (None, 'word'): word(browser)
    if PART in (None, 'import'): reading(browser)
    browser.close()

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)} of {len(results)} checks passed. Output: {OUT}')
sys.exit(1 if failed else 0)
