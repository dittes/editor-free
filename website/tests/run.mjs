// End-to-end tests for Website Studio. Usage: node tests/run.mjs [url] [outDir]
// Desktop (1440×900) and phone (Pixel 7), light and dark. Fails on any console error
// or warning, any missing i18n string, or any failed check. Exports go to outDir for verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:8790/';
const out = process.argv[3] || '/tmp/website-out';
const SECTIONS = (process.env.SECTIONS || 'desktop,check,import,email,sites,dark,safety,phone').split(',');
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(new URL(import.meta.url).pathname);
const fixture = name => path.join(here, 'fixtures', name);
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok, info]); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` (${info})` : ''}`); };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

async function session(opts, theme, lang = 'en') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true });
  await ctx.addInitScript(([l, th]) => {
    localStorage.setItem('websitestudio.lang', l); localStorage.setItem('websitestudio.theme', JSON.stringify(th));
    delete window.showSaveFilePicker; delete window.showOpenFilePicker;
  }, [lang, theme]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  return { ctx, page, errors };
}
const W = (page, fn, arg) => page.evaluate(fn, arg);
const body = page => W(page, () => window.websiteStudio.state.active?.page.bodyHtml ?? '');
const sections = page => W(page, () => window.websiteStudio.viewer.container().children.length);
const frame = page => page.frameLocator('#viewer iframe, .viewer iframe').first();
const primary = page => page.locator('.dialog .dlg-footer .btn.primary').last();
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
async function openFile(page, file, trigger) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await fc.setFiles(file);
  await page.waitForTimeout(900);
}
async function finish(name, s) {
  const missing = await W(s.page, () => window.__missingStrings ? window.__missingStrings() : []);
  check(`${name}: no missing translations`, missing.length === 0, missing.slice(0, 5).join(' | '));
  check(`${name}: no console errors`, s.errors.length === 0, s.errors.slice(0, 4).join(' | '));
  await s.ctx.close();
}
async function newTemplate(page, idx = 0, name) {
  await page.locator('.start-card[data-task=new]').click();
  await page.waitForSelector('.tpl-card');
  if (name) await page.locator('.dialog input.input').first().fill(name);
  await page.locator('.tpl-card').nth(idx).click();
  await primary(page).click();
  await page.waitForTimeout(1200);
}

// ─── Desktop: build a landing page ────────────────────────────────────────────
if (SECTIONS.includes('desktop')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  const { page } = s;
  check('desktop: 8 start task cards', await page.locator('.start-card').count() === 8);
  check('desktop: privacy badge in status bar', await page.locator('.sb-privacy').isVisible());
  check('desktop: privacy note on start screen', await page.locator('.start-privacy').isVisible());
  await shot(page, 'desktop-start');

  await newTemplate(page, 0, 'Acme Rockets');
  const b0 = await body(page);
  check('template: SaaS page created', /class="hero/.test(b0) && b0.includes('Acme Rockets'));
  check('template: theme colour variable set', await W(page, () => /--color-primary:\s*#ea580c/i.test(window.websiteStudio.state.active.css)));

  // Visual text edit: click selects, double-click edits, Escape commits
  const h1 = frame(page).locator('h1').first();
  await h1.click();
  check('select: click selects the heading', await W(page, () => window.websiteStudio.state.selection?.tagName) === 'H1');
  check('inspector: text field shows heading text', (await page.locator('#inspector textarea').first().inputValue()).length > 5);
  await h1.dblclick();
  await page.waitForTimeout(200);
  check('edit: double-click starts text editing', await h1.getAttribute('contenteditable') === 'true');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Rockets for everyone');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const b1 = await body(page);
  check('edit: edited text in the model', b1.includes('Rockets for everyone'));
  check('edit: no editor attributes in the model', !/contenteditable|data-ws-/.test(b1));


  // Block insert from the sidebar, undo/redo
  await W(page, () => window.websiteStudio.select(null));
  const n0 = await sections(page);
  await page.locator('.rail-btn[data-tab=blocks]').click();
  await page.locator('.block-card[data-block=gallery]').click();
  await page.waitForTimeout(500);
  check('blocks: click inserts a section', await sections(page) === n0 + 1);
  check('blocks: block CSS added once', await W(page, () => (window.websiteStudio.state.active.css.match(/block: gallery/g) || []).length) === 1);
  check('blocks: placeholder images stored as assets', await W(page, () => window.websiteStudio.state.active.assets.length) >= 4);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check('undo: block removed', await sections(page) === n0);
  check('undo: block CSS removed in the same step', await W(page, () => !window.websiteStudio.state.active.css.includes('block: gallery')));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check('undo: text edit reverted', !(await body(page)).includes('Rockets for everyone'));
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(300);
  check('redo: text edit back', (await body(page)).includes('Rockets for everyone'));
  check('redo: preview updated', (await frame(page).locator('h1').first().textContent()).includes('Rockets for everyone'));
  await page.keyboard.press('Control+y'); await page.waitForTimeout(300);
  check('redo: block back', await sections(page) === n0 + 1);

  // Inspector: padding preset on the selected heading, undoable
  await frame(page).locator('h1').first().click();
  await page.locator('#inspector .presets button').nth(2).click();
  await page.waitForTimeout(200);
  check('inspector: padding preset styles the heading', /padding/.test(await frame(page).locator('h1').first().getAttribute('style') || ''));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check('inspector: style change undone', !/padding/.test(await frame(page).locator('h1').first().getAttribute('style') || ''));

  // Drag a block onto the page
  const before = await sections(page);
  // (in small steps: Firefox and WebKit only report the drop place once the mouse has moved over it)
  await page.locator('.block-card[data-block=faq]').hover();
  const dev = await page.locator('#viewer .vw-device').first().boundingBox();
  await page.mouse.down();
  await page.mouse.move(dev.x + 200, dev.y + 80, { steps: 8 });
  await page.mouse.move(dev.x + 300, dev.y + 60, { steps: 4 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(500);
  check('blocks: drag and drop inserts a section', await sections(page) === before + 1);

  // Keyboard: move and delete a section
  await frame(page).locator('section').nth(1).click({ position: { x: 5, y: 5 } });
  const selTag = await W(page, () => window.websiteStudio.state.selection?.tagName);
  await page.keyboard.press('Delete'); await page.waitForTimeout(300);
  check('delete: Delete key removes the selection', selTag && await sections(page) === before);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);

  // Code view: typing HTML updates the page
  await page.keyboard.press('Alt+3').catch(() => {});
  await W(page, () => window.websiteStudio.viewer.setViewMode('split'));
  await page.waitForTimeout(400);
  await W(page, () => window.websiteStudio.viewer.setViewMode('code'));
  const ta = page.locator('.code-editor textarea').first();
  await ta.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n<p id="from-code">Typed in code view</p>');
  await page.waitForTimeout(800);
  check('code: HTML typed in code view reaches the model', (await body(page)).includes('Typed in code view'));
  await W(page, () => window.websiteStudio.viewer.setViewMode('visual'));
  await page.waitForTimeout(400);
  check('code: preview shows the new paragraph', await frame(page).locator('#from-code').count() === 1);
  await shot(page, 'desktop-editor');

  // Viewports
  await W(page, () => window.websiteStudio.viewer.setViewport('mobile'));
  await page.waitForTimeout(400);
  check('viewport: phone frame is 375 px', await W(page, () => parseInt(document.querySelector('#viewer iframe, .viewer iframe').style.width)) === 375);
  await W(page, () => window.websiteStudio.viewer.setViewport('desktop'));

  // SEO dialog
  await page.locator('#toolbar .tb-btn:has-text("SEO")').first().click();
  await page.waitForSelector('.seo-dlg .g-card');
  await page.locator('.dialog textarea').first().fill('Acme builds friendly rockets for families, schools and hobby clubs. Order online, launch on the weekend, smile all week.');
  await primary(page).click();
  await page.waitForTimeout(300);
  check('seo: description saved', (await W(page, () => window.websiteStudio.state.active.page.meta.description)).startsWith('Acme builds'));

  // Responsive preview
  await W(page, () => { window.websiteStudio.actions.run('responsive'); });
  await page.waitForTimeout(800);
  check('responsive: three device frames', await page.locator('.rp iframe').count() === 3);
  await shot(page, 'desktop-responsive');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Exports
  await W(page, () => { window.websiteStudio.actions.run('export'); });
  await page.waitForSelector('.dialog .choice');
  await shot(page, 'desktop-export');
  const zip = await download(page, () => primary(page).click(), 'landing.zip');
  check('export: static ZIP downloaded', fs.statSync(zip).size > 1000);
  await W(page, () => { window.websiteStudio.actions.run('exportSingle'); });
  await page.waitForSelector('.dialog .choice');
  const single = await download(page, () => primary(page).click(), 'landing-single.html');
  check('export: single HTML downloaded', fs.readFileSync(single, 'utf8').includes('Rockets for everyone'));
  await finish('desktop', s);
}

// ─── Open an existing HTML file and a ZIP site ────────────────────────────────
if (SECTIONS.includes('import')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  const { page } = s;
  await openFile(page, fixture('page.html'), () => page.locator('.start-card[data-task=open]').click());
  check('open: HTML file opened', await W(page, () => window.websiteStudio.state.active?.page.title) === 'Bäckerei Sonne');
  check('open: language kept', await W(page, () => window.websiteStudio.state.active.lang) === 'de');
  check('open: script paused in the editor', await frame(page).locator('script[type="text/x-inert"]').count() === 1);
  const h1 = frame(page).locator('h1').first();
  await h1.dblclick();
  await page.keyboard.press('End');
  await page.keyboard.type(' und Brötchen');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('open: edit in imported page', (await body(page)).includes('Frisches Brot und Brötchen'));

  // Clean tool applied to the page (removes Word junk and the empty span)
  await W(page, () => { window.websiteStudio.actions.run('clean'); });
  await page.waitForSelector('.dialog .choice');
  await primary(page).click();
  await page.waitForTimeout(400);
  const cleaned = await body(page);
  check('clean: Word markup removed', !/MsoNormal|o:p|mso-/.test(cleaned));
  check('clean: script kept (not selected)', /<script/.test(cleaned));

  const saved = await download(page, () => page.keyboard.press('Control+s'), 'edited-page.html');
  const html = fs.readFileSync(saved, 'utf8');
  check('save: script restored on export', html.includes("function track(x)") && html.includes('onclick="track'));
  check('save: style block kept', html.includes('.hero h1'));

  // ZIP site
  await openFile(page, fixture('site.zip'), () => page.keyboard.press('Control+o'));
  check('zip: two pages imported', await W(page, () => window.websiteStudio.state.active?.pages.length) === 2);
  check('zip: image imported as asset', await W(page, () => window.websiteStudio.state.active.assets.some(a => a.filename === 'dot.png')));
  check('zip: image shows in editor', await frame(page).locator('img').evaluate(i => i.complete && i.naturalWidth > 0));
  await page.locator('.page-row').nth(1).click();
  await page.waitForTimeout(500);
  check('zip: second page opens', (await frame(page).locator('h1').textContent()) === 'About us');
  await frame(page).locator('p').first().dblclick();
  await page.keyboard.press('End');
  await page.keyboard.type(' Very small.');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const zip2 = await download(page, () => page.keyboard.press('Control+s'), 'site-roundtrip.zip');
  check('zip: saved', fs.statSync(zip2).size > 300);
  await shot(page, 'import-zip');
  await finish('import', s);
}

// ─── Complete sites: restaurant, event, craft business, club, wedding ─────────
if (SECTIONS.includes('sites')) {
  for (const lang of (process.env.LANGS || 'en,de,fr,es,cs,pl').split(',')) {
    const s = await session({ viewport: { width: 1440, height: 900 } }, 'light', lang);
    const { page } = s;
    const sites = await W(page, async () => {
      const B = await import('./js/blocks.js'), O = await import('./js/ops.js'), { t } = await import('./js/i18n.js');
      return B.TEMPLATES.filter(x => x.sample).map(x => {
        t(x.name); t(x.desc);
        const d = B.buildTemplate(x.id, { name: 'Muster & Co' }), html = O.pageDocument(d, d.pages[0], { css: 'inline' });
        return { id: x.id, html, files: d.assets.map(a => a.filename) };
      });
    });
    check(`sites ${lang}: five complete sites`, sites.length === 5);
    for (const { id, html, files } of sites) {
      const p = await s.ctx.newPage();
      await p.setViewportSize({ width: 360, height: 800 });
      await p.setContent(html);
      const bad = await p.evaluate(files => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('wider than a phone');
        for (const a of document.querySelectorAll('a[href^="#"]')) if (a.getAttribute('href') !== '#' && !document.querySelector(a.getAttribute('href'))) out.push('dead link ' + a.getAttribute('href'));
        for (const i of document.images) { if (!files.includes(i.getAttribute('src').replace('assets/', ''))) out.push('no picture ' + i.getAttribute('src')); if (!i.alt) out.push('no alt text'); }
        if (/\{\w+\}|undefined|NaN/.test(document.body.innerText + document.title)) out.push('placeholder left in the text');
        if (!document.title.includes('Muster & Co')) out.push('name not in the title');
        return out;
      }, files);
      check(`sites ${lang}: ${id}`, !bad.length, bad.join(' | '));
      await p.close();
    }
    if (lang === 'en') {
      await newTemplate(page, 4);
      check('sites: restaurant opens with its sample name', (await body(page)).includes('Trattoria Olivia'));
      await W(page, () => { document.querySelector('.rail-btn[data-tab=blocks]').click(); });
      const n = await sections(page);
      await page.locator('.block-card[data-block=programme]').click();
      await page.waitForTimeout(400);
      check('sites: programme block can be added', await sections(page) === n + 1);
    }
    s.errors = s.errors.filter(e => !/Failed to load resource|ERR_/.test(e)); // the test pages have no pictures behind them
    await finish(`sites ${lang}`, s);
  }
}

// ─── HTML e-mail ──────────────────────────────────────────────────────────────
if (SECTIONS.includes('email')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  const { page } = s;
  await page.locator('.start-card[data-task=email]').click();
  await page.waitForSelector('.tpl-card');
  await page.locator('.tpl-card').nth(1).click();
  check('email: a template can be picked', await page.locator('.tpl-card').nth(1).getAttribute('aria-pressed') === 'true');
  await primary(page).click();
  await page.waitForTimeout(1000);
  check('email: e-mail document created', await W(page, () => window.websiteStudio.state.active?.kind) === 'email');
  check('email: e-mail blocks in sidebar', await W(page, () => { document.querySelector('.rail-btn[data-tab=blocks]').click(); return document.querySelectorAll('.block-card[data-block^="e-"]').length; }) >= 5);
  await page.locator('.block-card[data-block=e-button]').click();
  await page.waitForTimeout(400);
  await W(page, () => { window.websiteStudio.actions.run('inline'); });
  await page.waitForSelector('.dialog .stat');
  await shot(page, 'email-inline');
  const file = await download(page, () => page.locator('.dialog .dlg-footer .btn:has-text("Download")').click(), 'email.html');
  check('email: inlined HTML downloaded', /style="[^"]+"/.test(fs.readFileSync(file, 'utf8')));
  await page.keyboard.press('Escape');
  await finish('email', s);
}

// ─── Dark theme ───────────────────────────────────────────────────────────────
if (SECTIONS.includes('dark')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'dark');
  const { page } = s;
  check('dark: dark theme active', await W(page, () => document.documentElement.dataset.theme === 'dark' || getComputedStyle(document.body).backgroundColor !== 'rgb(255, 255, 255)'));
  await shot(page, 'dark-start');
  await newTemplate(page, 1);
  await frame(page).locator('h1').first().click();
  await shot(page, 'dark-editor');
  check('dark: portfolio template created', (await body(page)).includes('gallery'));
  await finish('dark', s);
}

// ─── Opened pages can't run code ──────────────────────────────────────────────
if (SECTIONS.includes('safety')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  const { page } = s;
  await W(page, () => {
    const run = n => `(top.__ran = top.__ran || []).push('${n}')`, tag = 'script';
    const html = `<!doctype html><html lang="en&quot;&gt;&lt;${tag}&gt;${run('lang').replace(/&/g, '&amp;')}&lt;/${tag}&gt;"><head><${tag}>${run('head')}</${tag}></head><body onload="${run('body')}"><h1>Hi</h1>
      <img src="nope.png" onerror="${run('img')}"><video src="nope.mp4" onerror="${run('video')}"></video><svg onload="${run('svg')}"></svg>
      <details open ontoggle="${run('toggle')}">d</details><a href="javascript:${run('link')}">link</a><${tag}>${run('body script')}</${tag}></body></html>`;
    return window.websiteStudio.openBytes(new TextEncoder().encode(html), 'page.html');
  });
  await page.waitForTimeout(3500);   // the start screen's thumbnail is drawn after 2.5 s
  await frame(page).locator('a').click();
  await page.waitForTimeout(200);
  check('safety: page opened', (await body(page)).includes('ontoggle='));
  const ran = await W(page, () => window.__ran || []);
  check('safety: nothing in the page ran', ran.length === 0, ran.join(', '));
  await s.ctx.close();
}

// ─── Phone ───────────────────────────────────────────────────────────────────
if (SECTIONS.includes('phone')) {
  for (const theme of ['light', 'dark']) {
    const s = await session({ ...devices['Pixel 7'] }, theme);
    const { page } = s;
    const tag = `phone ${theme}`;
    check(`${tag}: mobile layout`, await W(page, () => document.body.classList.contains('mobile')));
    check(`${tag}: no horizontal overflow on start`, await W(page, () => document.documentElement.scrollWidth <= innerWidth + 1));
    await shot(page, `phone-${theme}-start`);
    await newTemplate(page, 2, 'Kim');
    check(`${tag}: link-in-bio page created`, (await body(page)).includes('Kim'));
    check(`${tag}: preview uses the phone viewport`, await W(page, () => window.websiteStudio.state.active.viewport) === 'mobile');
    const h1 = frame(page).locator('h1, .bio-name').first();
    await h1.tap();
    await page.waitForTimeout(300);
    check(`${tag}: tap selects`, !!(await W(page, () => window.websiteStudio.state.selection?.tagName)));
    await h1.tap();
    await page.waitForTimeout(500);
    check(`${tag}: second tap edits text`, await h1.getAttribute('contenteditable') === 'true');
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await W(page, () => window.websiteStudio.viewer.finishEditing());
    await page.waitForTimeout(300);
    check(`${tag}: edit reaches the model`, (await body(page)).includes('Kim!'));
    await shot(page, `phone-${theme}-editor`);
    // Inspector bottom sheet
    await page.locator('#toolbar .tb-btn.m-only[data-id=inspector]').click();
    await page.waitForTimeout(400);
    check(`${tag}: properties sheet opens`, await W(page, () => document.body.classList.contains('insp-open')));
    await shot(page, `phone-${theme}-inspector`);
    await W(page, () => document.body.classList.remove('insp-open'));
    // Hamburger menu
    await page.locator('#menuBtn').tap();
    await page.waitForTimeout(300);
    check(`${tag}: menu opens`, await page.locator('.menu, .m-menu').first().isVisible());
    await shot(page, `phone-${theme}-menu`);
    await page.keyboard.press('Escape');
    await W(page, () => document.querySelectorAll('.menu').forEach(m => m.remove()));
    check(`${tag}: no horizontal overflow in editor`, await W(page, () => document.documentElement.scrollWidth <= innerWidth + 1));
    if (theme === 'light') {
      await W(page, () => { window.websiteStudio.actions.run('export'); });
      await page.waitForSelector('.dialog .choice');
      const zip = await download(page, () => primary(page).click(), 'phone.zip');
      check(`${tag}: ZIP export`, fs.statSync(zip).size > 500);
    }
    await finish(tag, s);
  }
}

// ─── Find and replace, website check, sample texts ────────────────────────────
if (SECTIONS.includes('check')) {
  const s = await session({ viewport: { width: 1440, height: 900 } }, 'light', 'de');
  const { page } = s;
  const r = await W(page, async () => {
    const C = await import(new URL('js/check.js', location.href)), B = await import(new URL('js/blocks.js', location.href));
    const rep = (h, a, b, o) => C.replaceInHtml(h, a, b, o);
    const bad = {};
    for (const x of B.TEMPLATES) { const d = B.buildTemplate(x.id, { name: 'Muster & Co' }); bad[x.id] = C.findProblems({ ...d, kind: 'site' }).filter(p => p.level === 'bad' && !/form does not/.test(p.text)).map(p => `${p.text} ${JSON.stringify(p.params)}`); }
    const saas = B.buildTemplate('saas', { name: 'Muster & Co' });
    return {
      bad, lang: saas.lang, html: saas.pages[0].bodyHtml,
      plain: rep('<p class="old">Old &amp; old</p><style>.old{}</style><!-- old -->', 'old', 'new <1>'),
      cased: rep('<p>Old old</p>', 'old', 'x', { matchCase: true }),
      spaces: rep('<p>two\n   words</p>', 'two words', 'one'),
      amp: rep('<p>A &amp; B</p>', 'A & B', 'C & D'),
      attrs: rep('<img alt="An old cat" src="old.png"><a href="mailto:old@x.de">x</a>', 'old', 'new'),
      links: rep('<a href="mailto:old@x.de" title="a > b old">x</a>', 'old', 'new', { links: true }),
      dollar: rep('<p>5</p>', '5', '$&'),
    };
  });
  for (const [id, list] of Object.entries(r.bad)) check(`check: ${id} has no dead links or missing files`, !list.length, list.join(' | '));
  check('samples: German page is marked as German', r.lang === 'de');
  check('samples: German texts and euro', /Funktionen/.test(r.html) && /19(\s|&nbsp;)€/.test(r.html) && !/Get started|\$19/.test(r.html));
  check('replace: only visible text', r.plain.count === 2 && r.plain.html === '<p class="old">new &lt;1&gt; &amp; new &lt;1&gt;</p><style>.old{}</style><!-- old -->', r.plain.html);
  check('replace: match case', r.cased.html === '<p>Old x</p>');
  check('replace: across a line break', r.spaces.html === '<p>one</p>', r.spaces.html);
  check('replace: special characters', r.amp.html === '<p>C &amp; D</p>' && r.dollar.html === '<p>$&amp;</p>', r.dollar.html);
  check('replace: descriptions, not addresses', r.attrs.html === '<img alt="An new cat" src="old.png"><a href="mailto:old@x.de">x</a>', r.attrs.html);
  check('replace: addresses when asked', r.links.html === '<a href="mailto:new@x.de" title="a > b new">x</a>', r.links.html);
  // In the window: two pages, one broken link
  await W(page, () => window.websiteStudio.newDoc({ pages: [{ title: 'Eins', bodyHtml: '<h1>Muster GmbH</h1><p>Muster</p>' }, { filename: 'zwei.html', title: 'Muster', bodyHtml: '<p>a</p><p><a href="weg.html">Muster</a></p><img src="assets/x.png" alt="">' }] }, 'Probe'));
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+f');
  await page.locator('.dialog input.input').nth(0).fill('Muster');
  await page.locator('.dialog input.input').nth(1).fill('Beispiel');
  check('replace: counts over all pages', /4-mal auf 2 Seiten/.test(await page.locator('.dialog').innerText()), await page.locator('.dialog .field-hint').innerText());
  await primary(page).click();
  await page.waitForTimeout(500);
  check('replace: all pages changed', await W(page, () => { const p = window.websiteStudio.state.active.pages; return p[0].bodyHtml === '<h1>Beispiel GmbH</h1><p>Beispiel</p>' && p[1].title === 'Beispiel' && p[1].bodyHtml.includes('>Beispiel</a>'); }));
  check('replace: the preview shows it', /Beispiel GmbH/.test(await frame(page).locator('body').innerText()));
  await W(page, () => window.websiteStudio.undo());
  check('replace: one undo step', await W(page, () => window.websiteStudio.state.active.pages.every(p => /Muster/.test(p.bodyHtml))));
  await W(page, () => { window.websiteStudio.actions.run('check'); });
  await page.waitForSelector('.check-list');
  check('check: lists the dead link and the missing picture', await page.locator('.check-list li').count() === 2, await page.locator('.check-list').innerText());
  await shot(page, 'check-de');
  await page.locator('.check-list button').first().click();
  await page.waitForFunction(() => window.websiteStudio.state.selection?.localName === 'a');
  check('check: a click goes to the element on its page', await W(page, () => window.websiteStudio.state.active.page.filename === 'zwei.html'));
  await finish('check', s);
}

await browser.close();
const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
