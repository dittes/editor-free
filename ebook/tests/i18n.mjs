// Opens every menu, dialog, panel and view in each language; window.__missingStrings() has to stay
// empty and the console clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const url = process.argv[2] || 'http://localhost:8765/ebook/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const shots = process.argv[4];
const browser = await chromium.launch();
let fail = 0;
for (const lang of langs) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('download', d => d.cancel());
  await page.goto(url); await page.waitForSelector('.start-card');
  const shot = n => shots && page.screenshot({ path: `${shots}/${lang}-${n}.png` });
  const wait = ms => page.waitForTimeout(ms);
  const dlg = async (name, ms = 300) => { void page.evaluate(n => { void window.ebookStudio.tools[n](); }, name); await page.waitForSelector('.backdrop.show .dialog'); await wait(ms); await shot(name); await page.keyboard.press('Escape'); await wait(250); };
  await shot('start');
  await dlg('newBookTool');
  await page.evaluate(() => window.ebookStudio.tools.createNew({ template: 'novel', title: 'Test', author: 'A' })); await wait(500);
  await shot('write');
  const overflow = await page.evaluate(() => { const b = document.querySelector('#toolbar'); return b.scrollWidth - b.clientWidth; });
  // Every kind of page, every theme, table, picture, note, link
  await page.evaluate(async () => {
    const s = window.ebookStudio, d = () => s.state.active, w = s.writer;
    for (const k of ['cover', 'toc', 'foreword', 'preface', 'introduction', 'prologue', 'part', 'epigraph', 'epilogue', 'afterword', 'glossary', 'bibliography', 'appendix', 'other', 'chapter']) { if (k !== 'cover') s.actions.addPage(k); await s.viewer.job; await new Promise(r => setTimeout(r, 40)); }
    w.insertText('Hello world'); w.insertNote(); w.setCaret({ block: 1, off: 3 }); w.insertBreak(); w.insertBreak(true); w.insertTable(2, 2, true); w.table('rowBelow'); w.table('colLeft');
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; c.getContext('2d').fillRect(0, 0, 900, 900);
    const file = new File([await new Promise(r => c.toBlob(r, 'image/jpeg', 1))], 'a.jpg', { type: 'image/jpeg' });
    await s.openFiles([file]); await new Promise(r => setTimeout(r, 300));
    for (const th of ['novel', 'modern', 'elegant', 'textbook', 'poetry', 'classic']) d().change('Design', x => { x.design = { ...x.design, theme: th }; });
    await s.openFiles([new File(['x'], 'a.azw3'), new File(['x'], 'a.zzz'), new File(['nope'], 'a.epub'), new File(['x'], 'x.png')]);
  });
  await page.waitForSelector('[name=alt]'); await shot('picture');
  await page.evaluate(() => window.ebookStudio.writer.selectImage(null));
  for (const tab of ['toc', 'media', 'search', 'pages']) { await page.evaluate(t => window.ebookStudio.sidebar.show(t), tab); await wait(120); await shot(`side-${tab}`); }
  await page.evaluate(() => window.ebookStudio.sidebar.show('toc')); await page.locator('.toc-top input').uncheck(); await wait(100); await shot('toc-hand');
  await page.evaluate(() => { const s = window.ebookStudio.sidebar; s.show('search'); s.focusSearch('Hello'); s.query.r = 'Bye'; s.replaceAll(); });
  for (const tab of ['design', 'book', 'text']) { await page.evaluate(t => window.ebookStudio.inspector.show(t), tab); await wait(120); await shot(`insp-${tab}`); }
  for (const k of ['cover', 'toc']) { await page.evaluate(async x => { const s = window.ebookStudio; await s.viewer.open(s.state.active.chapters.find(c => c.kind === x).id); }, k); await wait(60); }
  await page.evaluate(async () => { const s = window.ebookStudio; await s.viewer.open(s.state.active.chapters.find(c => c.kind === 'chapter').id); });
  for (const m of ['code', 'preview', 'write']) { await page.evaluate(x => window.ebookStudio.actions.mode(x), m); await wait(200); await shot(m); }
  // Something for the book check to find
  await page.evaluate(() => { const s = window.ebookStudio; s.state.active.change('Edit code', d => { const c = d.chapters.find(x => x.kind === 'chapter'); c.html = '<h1>A</h1><h3>B</h3><p><a href="nix.xhtml">x</a> <a href="#nix">y</a> <a href="foo:bar">z</a><img src="http://x.example/a.png"/><img src="../images/none.png" alt=""/></p>'; d.setMeta({ isbn: '123', language: 'xx-', title: '', creators: [] }); d.toc.items.push({ label: '', path: 'x', frag: '', level: 0 }, { label: 'q', path: 'x', frag: '', level: 0 }); }); });
  errors.splice(0, errors.length, ...errors.filter(e => !/none\.png|x\.example|BookError: zip|could not be decoded|ERR_/.test(e)));
  await dlg('checkTool'); await dlg('exportTool'); await dlg('printTool'); await dlg('coverTool', 1200); await dlg('shrinkTool', 1500); await dlg('altTool'); await dlg('linkTool'); await dlg('tableTool'); await dlg('charTool');
  // Import into the open book
  void page.evaluate(() => { void window.ebookStudio.tools.importTool([new File(['# A\n\ntext\n\n# B\n\ntext'], 'a.md')]); }); await page.waitForSelector('.im-list li'); await shot('import'); await page.keyboard.press('Escape'); await wait(250);
  // Undo and redo everything, so that all labels are shown
  await page.evaluate(() => { const s = window.ebookStudio; while (s.state.active.canUndo) s.undo(); while (s.state.active.canRedo) s.redo(); });
  await page.evaluate(async () => { const { t } = await import(new URL('./js/i18n.js', location.href)); for (const l of ['Typing', 'Bold', 'Italic', 'Underline', 'Strikethrough', 'Superscript', 'Subscript', 'Small caps', 'Code', 'Text colour', 'Paragraph style', 'Alignment', 'Bulleted list', 'Numbered list', 'Indent', 'Outdent', 'Insert picture', 'Edit picture', 'Delete picture', 'Scene break', 'Page break', 'Insert table', 'Link', 'Footnote', 'Insert character', 'Clear formatting', 'Paste', 'Move text', 'Replace', 'Replace all', 'Split page', 'Merge pages', 'Rename page', 'Move page', 'Delete page', 'Duplicate page', 'Kind of page']) t(l); });
  // Menus with submenus, shortcuts, about, context menu
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click(); await wait(80); if (i > 2) await shot(`menu-${i}`);
    for (const s of await page.locator('.menu-item:has(.mi-key svg)').all()) await s.hover({ timeout: 400 }).catch(() => {});
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  await page.locator('.pg-row').nth(3).click({ button: 'right' }).catch(() => {}); await page.keyboard.press('Escape');
  await page.click('#addPage').catch(() => {}); await page.keyboard.press('Escape');
  { const k = 6; await page.locator('#menubar .menubar-item').nth(k).click(); await page.locator('.menu-item').first().click(); await wait(300); await shot('keys'); await page.keyboard.press('Escape'); await wait(250); await page.locator('#menubar .menubar-item').nth(k).click(); await page.locator('.menu-item').nth(1).click(); await wait(300); await page.keyboard.press('Escape'); await wait(250); }
  for (const sel of ['#toolbar [data-tip]', '#rail [data-tip]', '#inspector [data-tip]', '#statusbar [data-tip]']) for (const n of await page.locator(sel).all()) { await n.hover({ timeout: 300 }).catch(() => {}); await wait(15); }
  void page.evaluate(() => { void window.ebookStudio.closeDoc(window.ebookStudio.state.active); }); await wait(300); await page.keyboard.press('Escape');
  // Names of languages come translated from the browser; paper sizes and file types stay as they are
  const missing = (await page.evaluate(l => { const names = new Intl.DisplayNames([l], { type: 'language' }), all = new Set(); for (const a of 'abcdefghijklmnopqrstuvwxyz') for (const b of 'abcdefghijklmnopqrstuvwxyz') { const n = names.of(a + b); all.add(n); all.add(n[0].toUpperCase() + n.slice(1)); } return window.__missingStrings().filter(x => !all.has(x)); }, lang)).filter(x => !/^(A\d|\d × \d in|EPUB)$/.test(x));
  const ok = !missing.length && !errors.length && overflow <= 0;
  if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors, toolbar overflow ${Math.max(0, overflow)} px`);
  for (const m of missing) console.log('   missing:', JSON.stringify(m));
  for (const e of errors) console.log('   ', e.slice(0, 300));
  await ctx.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
