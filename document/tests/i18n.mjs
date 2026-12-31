// Opens the menus, dialogs, panels and templates in each language; window.__missingStrings() has to
// stay empty and the console clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir] [report.docx]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const url = process.argv[2] || 'http://localhost:8765/document/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const shots = process.argv[4], docx = process.argv[5];
const browser = await pw.chromium.launch();
let fail = 0;

async function check(lang) {
  const out = [], ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(15000);
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('download', d => d.cancel());
  page.on('filechooser', () => {});   // Playwright catches file dialogs from here on; switched on only with the key press, it now and then comes too late
  await page.goto(url); await page.waitForSelector('.start-card');
  const wait = ms => page.waitForTimeout(ms), shot = n => shots && page.screenshot({ path: `${shots}/${lang}-${n}.png` });
  const esc = async () => { await page.keyboard.press('Escape'); await wait(220); };
  const dlg = async (name, ...args) => { await page.evaluate(([n, a]) => { void window.documentStudio.tools[n](...a); }, [name, args]); await page.waitForSelector('.backdrop.show .dialog'); await wait(250); await shot(name); await esc(); };
  await shot('start');
  await dlg('newTool');
  // All templates, the last one stays open
  for (const id of ['letter', 'invoice', 'minutes', 'essay', 'cancel', 'notice', 'application', 'contract', 'agenda', 'certificate', 'report']) {
    await page.evaluate(async i => { const s = window.documentStudio, d = s.tools.createNew({ template: i }); await d.ready; await s.editor.job; }, id); await wait(150); await shot(`tpl-${id}`);
  }
  const overflow = await page.evaluate(() => { const b = document.querySelector('#toolbar'); return b.scrollWidth - b.clientWidth; });
  // Styles, lists, table, picture, comment, tracked change, notes, header
  await page.evaluate(async () => {
    const s = window.documentStudio, e = s.editor, nap = ms => new Promise(r => setTimeout(r, ms));
    e.select({ p: e.allParas()[8], o: 0 }); e.insertText('Hello world '); await nap(50);
    for (const k of ['bullet', 'decimal']) e.list(k);
    e.indent(1); e.restart(); e.indent(-1); e.formatPara({ al: 'center' }, 'Alignment'); e.toggle('b'); e.format({ font: 'Arial' }, 'Font'); e.clearFormat();
    e.insertBreak('page'); e.insertBreak('section'); e.insertBreak('continuous'); 
    const c = document.createElement('canvas'); c.width = 300; c.height = 200; c.getContext('2d').fillRect(0, 0, 90, 90);
    const blob = await new Promise(r => c.toBlob(r)), bad = new File(['x'], 'x.png', { type: 'image/png' });
    await s.openFiles([new File([blob], 'a.png', { type: 'image/png' })]); await nap(300);
    await s.openFiles([bad]); await s.openFiles([new File(['x'], 'a.pdf')]); await s.openFiles([new File(['x'], 'a.zzz')]); await s.openFiles([new File(['x'], 'a.docx')]);
    await s.openFiles([new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])], 'a.doc')]); await s.openFiles([new File(['PK'], 'a.odt')]);
  });
  await wait(300); await shot('picture');
  const tabs = async n => { for (const tab of ['text', 'page', 'doc']) { await page.evaluate(t => window.documentStudio.inspector.show(t), tab); await wait(90); await shot(`${n}-${tab}`); } };
  await tabs('insp');
  await page.evaluate(() => { const s = window.documentStudio; void s.tools.cropTool(JSON.parse(s.editor.flow.querySelector('[data-i]').dataset.i)); }); await page.waitForSelector('.backdrop.show .crop-box'); await wait(300); await shot('crop'); await esc(); await page.waitForSelector('.backdrop.show', { state: 'detached' });
  if (docx && existsSync(docx)) {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
    await fc.setFiles(docx); await wait(1200); await page.evaluate(() => window.documentStudio.editor.job); await shot('docx');
  }
  await page.evaluate(async () => {
    const s = window.documentStudio, e = s.editor, nap = ms => new Promise(r => setTimeout(r, ms));
    s.actions.track(); e.select({ p: e.allParas()[1], o: 0 }); e.insertText('New '); await nap(50); s.actions.track(); await nap(30);
    e.select({ p: e.allParas()[1], o: 0 }, { p: e.allParas()[1], o: 3 });
    const td = e.flow.querySelector('td p'); s.sidebar.show('review'); await nap(150); if (td) e.select({ p: td, o: 0 }); await nap(80); s.inspector.show('text'); await nap(80);
  });
  await shot('review');
  for (const tab of ['outline', 'review', 'search']) { await page.evaluate(t => window.documentStudio.sidebar.show(t), tab); await wait(150); await shot(`side-${tab}`); }
  await page.evaluate(() => { const e = window.documentStudio.editor; e.select({ p: e.allParas()[1], o: 0 }, { p: e.allParas()[1], o: 3 }); });
  for (const d of ['linkTool', 'tableTool', 'charTool', 'commentTool', 'askName', 'newStyleTool', 'exportTool']) await dlg(d);
  await dlg('editStyleTool', 'Normal');
  await page.evaluate(() => { const e = window.documentStudio.editor; e.select({ p: e.allParas()[1], o: 2 }); e.insertNote('endnote'); }); await wait(300); await shot('endnote'); await esc();
  await page.evaluate(() => { const e = window.documentStudio.editor; e.select({ p: e.allParas()[2], o: 2 }); e.insertNote(); }); await wait(300);
  await page.evaluate(async () => { const s = window.documentStudio; s.tools.pageNumbers('of', 'center'); s.tools.removePageNumbers(); s.actions.hf('hdr'); await new Promise(r => setTimeout(r, 300)); }); await shot('header'); await esc();
  // Menus with their submenus, tips, context menus
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click(); await wait(80); await shot(`menu-${i}`);
    for (const s of await page.locator('.menu-item:has(.mi-key svg)').all()) { await s.hover({ timeout: 400 }).catch(() => {}); await wait(30); }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  for (const k of [0, 1]) { await page.locator('#menubar .menubar-item').nth(tops - 1).click(); await page.locator('.menu-item').nth(k).click(); await wait(250); await shot(`help-${k}`); await esc(); }
  for (const id of ['style', 'font', 'color', 'hl', 'align', 'insert']) { await page.locator(`#toolbar [data-id="${id}"], #tb-${id}`).first().click({ timeout: 500 }).catch(() => {}); await wait(60); await page.keyboard.press('Escape'); }
  for (const sel of ['td p', 'p a', 'img', 'p']) { await page.evaluate(s => window.documentStudio.editor.flow.querySelector(s)?.scrollIntoView({ block: 'center' }), sel); await page.locator(`.flow ${sel}`).first().click({ button: 'right', timeout: 500 }).catch(() => {}); await page.keyboard.press('Escape'); }
  await page.evaluate(() => { for (const n of document.querySelectorAll('[data-tip]')) n.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
  await page.evaluate(() => { const s = window.documentStudio; while (s.state.active.canUndo) s.undo(); while (s.state.active.canRedo) s.redo(); });
  await page.evaluate(() => { void window.documentStudio.closeDoc(window.documentStudio.state.active); }); await wait(250); await shot('close'); await esc();
  // Every text of the table is in use somewhere; names of languages come from the browser
  const missing = (await page.evaluate(l => { const names = new Intl.DisplayNames([l], { type: 'language' }), all = new Set(); for (const c of ['en', 'de', 'fr', 'es', 'cs', 'pl', 'it', 'pt', 'nl', 'da', 'sv', 'en-US', 'en-GB']) { const n = names.of(c); all.add(n); all.add(n[0].toUpperCase() + n.slice(1)); } return window.__missingStrings().filter(x => !all.has(x)); }, lang)).filter(x => !/^([AB]\d|OK|PDF|Arial|Calibri|Cambria|Courier New|Georgia|Inter|Times New Roman|Verdana)$/.test(x));
  // The broken files above are reported on purpose
  errors.splice(0, errors.length, ...errors.filter(e => !/DocxError: (damaged|old)|could not be decoded/.test(e)));
  const ok = !missing.length && !errors.length && overflow <= 0;
  if (!ok) fail++;
  out.push(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors, toolbar overflow ${Math.max(0, overflow)} px`);
  for (const m of missing) out.push(`   missing: ${JSON.stringify(m)}`);
  for (const e of errors) out.push(`   ${e.slice(0, 300)}`);
  await ctx.close();
  console.log(out.join('\n'));
}
await Promise.all(langs.map(l => check(l).catch(e => { fail++; console.log(`✗ ${l}: ${e.stack.split('\n').filter(x => /Error|i18n.mjs/.test(x)).slice(0, 3).join(' | ')}`); })));
await browser.close();
process.exit(fail ? 1 : 0);
