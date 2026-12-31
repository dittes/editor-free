// Opens every menu, dialog, panel and view in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
//   node archive/tests/i18n.mjs [url] [langs] [screenshot folder] [folder with the fixtures]
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:8140/archive/', langs = (process.argv[3] || 'de,fr,es,cs,pl').split(','), shots = process.argv[4], IN = process.argv[5] || '/tmp/arc/in';
const browser = await chromium.launch();
let fail = 0;
async function check(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); for (const k of ['showSaveFilePicker', 'showOpenFilePicker', 'showDirectoryPicker']) delete window[k]; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack));
  await page.goto(url); await page.waitForSelector('.start-card');
  const wait = ms => page.waitForTimeout(ms), F = (fn, arg) => page.evaluate(fn, arg);
  const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${lang}-${n}.png` }); };
  // Text that does not fit is a layout error in that language.
  const wide = n => F(() => [...document.querySelectorAll('.dlg-body, .insp-sec, .quick-btn, .check-list, .start-card, .side-head')].filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b => `${b.className}: ${b.textContent.slice(0, 40)}`)).then(w => { if (w.length) errors.push(`too wide in ${n}: ${w.join(' | ')}`); });
  const close = async n => { await wait(220); await wide(n); await shot(n); for (let i = 0; i < 3 && await page.$('.backdrop.show'); i++) { await page.keyboard.press('Escape'); await wait(200); } };
  const load = async (n, name = n) => { await F(async ([n, b]) => { await archiveStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n)); }, [name, readFileSync(`${IN}/${n}`).toString('base64')]); await wait(120); };
  const menus = async () => {
    for (let i = 0, n = await page.locator('#menubar .menubar-item').count(); i < n; i++) {
      await page.locator('#menubar .menubar-item').nth(i).click(); await wait(40);
      const subs = page.locator('.menu [aria-haspopup], .menu .has-sub');
      for (let j = 0, m = await subs.count(); j < m; j++) await subs.nth(j).hover({ timeout: 400 }).catch(() => {});
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    }
  };
  const pick = async name => { await page.locator('.fl-row', { has: page.locator(`bdi:text-is("${name}")`) }).click(); await wait(260); await wide(`inspector ${name}`); };
  const rowMenu = async () => { await page.locator('.fl-row').first().click({ button: 'right' }); await wait(40); await page.keyboard.press('Escape'); await page.locator('.fl-list').click({ button: 'right', position: { x: 300, y: 500 } }); await wait(40); await page.keyboard.press('Escape'); };
  await wide('start'); await shot('start'); await menus();
  await F(() => archiveStudio.openFile(new File(['no archive at all'], 'x.zip')));
  await F(() => archiveStudio.openFile(new File([new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 7, 1, 0, 0, 0, 0, 0])], 'x.rar')));

  await load('basic.zip'); await wide('archive'); await shot('archive'); await menus();
  for (const n of ['readme.txt', 'pics', 'noise.bin']) await pick(n);
  await shot('file'); await rowMenu(); await F(() => archiveStudio.viewer.selectAll()); await wait(120); await wide('selection'); await shot('selection');
  for (const c of ['size', 'csize', 'type', 'mtime', 'name']) await page.click(`.fl-head [data-col=${c}]`);
  await F(() => { archiveStudio.actions.moveDialog(); }); await close('move');
  await F(() => { archiveStudio.tools.exportZip(archiveStudio.state.active); }); await wait(100); await page.fill('.dialog input[name=password]', 'a'); await close('export');
  await F(() => { archiveStudio.actions.password(); }); await wait(150); await page.fill('.dialog input[name=password]', 'a'); await page.click('.dlg-footer .primary'); await close('password');
  await F(() => { archiveStudio.tools.splitTool(archiveStudio.state.active); }); await wait(100); await page.selectOption('.dialog select', 'own'); await close('split');
  await F(() => { archiveStudio.actions.newFolder(); }); await close('new-folder');
  await F(() => { archiveStudio.actions.newText(); }); await close('new-text');
  await F(() => { archiveStudio.tools.clashDialog(3); }); await close('clash'); await F(() => { archiveStudio.tools.clashDialog(3, 'folder'); }); await close('clash-folder');
  await F(() => { archiveStudio.addItems([{ path: 'new.txt', file: new File(['x'], 'new.txt') }, { path: '.DS_Store', file: new File(['x'], '.DS_Store') }], { folder: '' }); }); await wait(250); await pick('new.txt');
  await F(() => { const a = archiveStudio; a.copy(); a.copy(true); a.viewer.open('pics'); a.paste(); a.undo(); a.redo(); a.viewer.selectAll(); a.actions.deleteSelected(); a.undo(); a.viewer.open(''); a.cleanJunk(); a.cleanJunk(); });
  await F(() => { const v = archiveStudio.viewer; v.search.value = 'zzz'; v.search.dispatchEvent(new Event('input')); }); await wait(60); await shot('nothing'); await F(() => archiveStudio.viewer.clearSearch());
  await F(() => { const a = archiveStudio, n = a.viewer.rows.find(r => r.name === 'readme.txt'); a.actions.renameTo(n, 'page.html'); a.actions.renameTo(n, 'a/b'); a.actions.openRow(n); }); await page.waitForSelector('.pv-text'); await page.type('.pv-text', 'x'); await shot('viewer'); await page.keyboard.press('Escape'); await wait(200); await shot('keep'); await wide('keep'); await page.click('.dlg-footer .btn'); await wait(250);
  await F(() => { const a = archiveStudio; a.actions.openRow(a.viewer.rows.find(r => r.name === 'noise.bin')); }); await page.waitForSelector('.pv-hex'); await close('hex');
  await F(() => { archiveStudio.actions.extractAll(); }); await wait(900);
  await page.click('.rail-btn[data-tab=check]'); await F(() => archiveStudio.actions.testArchive()); await wait(120); await wide('check'); await shot('check');
  await page.locator('#menubar .menubar-item').nth(0).click(); await page.keyboard.press('Escape');
  await F(() => { archiveStudio.closeDoc(archiveStudio.state.active); }); await close('close');

  await load('messy.zip'); await wide('check messy'); await shot('messy'); await load('flipped.zip'); await F(() => archiveStudio.actions.testArchive()); await wait(120);
  await F(() => { archiveStudio.actions.extractAll(); }); await wait(400); await close('failed');
  await load('aes256.zip'); await pick('secret.txt'); await shot('locked'); await F(() => { archiveStudio.actions.unlock(); }); await wait(250); await page.fill('.dialog input', 'no'); await page.click('.dlg-footer .primary'); await wait(400); await shot('unlock'); await page.fill('.dialog input', 'geheim ü'); await page.click('.dlg-footer .primary'); await wait(400);
  await F(() => { archiveStudio.actions.password(); }); await close('change-password'); await F(() => archiveStudio.actions.removePassword()); await F(() => archiveStudio.viewer.select([])); await wait(80);
  await load('lzma.zip'); await pick('l.txt'); await load('nested.zip'); await F(() => { const a = archiveStudio, d = a.state.active; return a.openNested(d, d.entries.find(e => /\.zip$/.test(e.path))).then(() => { a.newArchive(); }); }); await wait(120); await shot('empty');
  await F(async list => { await archiveStudio.openFiles(list.map(([n, b]) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n))); }, ['rar5.rar', 'plain.7z'].map(n => [n, readFileSync(new URL(`files/${n}`, import.meta.url)).toString('base64')])); await wait(200); await wide('7z'); await F(() => { archiveStudio.actions.password(); }); await wait(100); await close('7z-password'); await F(() => { archiveStudio.tools.exportZip(archiveStudio.state.active, '7z'); }); await wait(100); await page.fill('.dialog input[name=password]', 'a'); await close('7z-export'); await F(() => archiveStudio.activate(archiveStudio.state.docs.at(-2))); await wait(100); await wide('rar'); await shot('rar');
  await load('t.tar.gz'); await F(() => archiveStudio.actions.password()); await F(() => { archiveStudio.tools.exportAs(archiveStudio.state.active, 'tar'); }); await wait(200); await wide('tar');
  await F(() => { for (const code of ['password', 'crc', 'data', 'method', 'read', 'worker', 'memory', 'split']) archiveStudio.tools.explain({ code }); });
  await F(() => archiveStudio.tools.exportList(archiveStudio.state.active));
  await page.keyboard.press('?'); await close('shortcuts');
  await page.locator('#menubar .menubar-item').last().click(); await page.locator('.menu .menu-item, .menu [role=menuitem]').nth(1).click(); await close('about');
  for (const sel of ['#toolbar [data-tip]', '.rail [data-tip]', '.side-pane.on [data-tip]', '.fl-bar [data-tip]', '#statusbar [data-tip]', '.titlebar-right [data-tip]']) {
    const els = page.locator(sel);
    for (let i = 0, n = Math.min(30, await els.count()); i < n; i++) await els.nth(i).hover({ timeout: 250 }).catch(() => {});
  }
  // Every fixed text of the code, also those that only show up in rare cases.
  await F(async () => {
    const { t } = await import('/archive/js/i18n.js');
    for (const f of ['app', 'tools', 'viewer', 'sidebar', 'inspector', 'preview', 'ops']) {
      const src = await (await fetch(`js/${f}.js`)).text();
      for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) t(m[1].replace(/\\(.)/g, '$1'));
      for (const m of src.matchAll(/(?:label|title|fix|tip): '((?:[^'\\]|\\.)*)'/g)) t(m[1].replace(/\\(.)/g, '$1'));
      for (const m of src.matchAll(/push\('\w+', '\w+', '([^']*)'/g)) t(m[1]);
    }
  });
  const missing = await F(() => window.__missingStrings());
  if (missing.length || errors.length) fail++;
  console.log(`${missing.length || errors.length ? 'FAIL' : 'ok  '} ${lang}: ${missing.length} missing, ${errors.length} errors`);
  for (const m of missing) console.log('   missing:', JSON.stringify(m));
  for (const e of errors) console.log('   ', e);
  await ctx.close();
}
for (const l of langs) await check(l);
await browser.close();
process.exit(fail ? 1 : 0);
