// Opens every menu, dialog, panel and view in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
//   node font/tests/i18n.mjs [url] [langs] [screenshot folder]
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:8140/font/', langs = (process.argv[3] || 'de,fr,es,cs,pl').split(','), shots = process.argv[4];
const browser = await chromium.launch();
let fail = 0;
async function check(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack));
  await page.goto(url); await page.waitForSelector('.start-card');
  const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${lang}-${n}.png` }); };
  const wide = n => page.evaluate(() => [...document.querySelectorAll('.dlg-body')].some(b => b.scrollWidth > b.clientWidth + 1)).then(w => { if (w) errors.push(`dialog too wide: ${n}`); });
  const close = async n => { await page.waitForTimeout(200); await wide(n); await shot(n); for (let i = 0; i < 3 && await page.$('.backdrop.show'); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); } };
  const F = (fn, arg) => page.evaluate(fn, arg);
  const menus = async () => {
    const n = await page.locator('#menubar .menubar-item').count();
    for (let i = 0; i < n; i++) {
      await page.locator('#menubar .menubar-item').nth(i).click(); await page.waitForTimeout(40);
      const subs = page.locator('.menu [aria-haspopup], .menu .has-sub');
      for (let j = 0, m = await subs.count(); j < m; j++) await subs.nth(j).hover({ timeout: 400 }).catch(() => {});
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    }
  };
  await shot('start');
  await menus();
  await F(() => { fontStudio.tools.newFont(); }); await close('new');
  await F(() => { fontStudio.tools.newFont({ tool: 'brush' }); }); await close('new-brush');
  await F(() => { fontStudio.tools.batchConvert(); }); await close('convert');
  for (const id of ['round', 'pixel', 'dots', 'slab']) { await F(i => { fontStudio.tools.fromTemplate(i); }, id); await close(`template-${id}`); }
  await F(() => fontStudio.openFile(new File(['x'], 'x.ttf')));
  await F(() => { fontStudio.tools.fromTemplate('round').then(d => fontStudio.addDoc(d)); }); await page.click('.dialog .dlg-footer .primary'); await page.waitForFunction(() => fontStudio.state.active);
  await page.waitForTimeout(300); await shot('overview');
  await menus();
  await F(() => { fontStudio.actions.transform([fontStudio.state.active.byUnicode(65).id]); }); await close('transform');
  await F(() => { fontStudio.tools.handwriting(); }); await page.waitForTimeout(300); await close('handwriting');
  for (const d of ['exportFont', 'webKit', 'fontInfo', 'addChars', 'spacing']) { await F(k => { fontStudio.tools[k](); }, d); await page.waitForTimeout(500); await F(() => document.querySelectorAll('.dialog details').forEach(x => { x.open = true; })); await close(d); }
  await F(() => { const s = fontStudio; s.actions.pick([s.state.active.byUnicode(65).id, s.state.active.byUnicode(66).id]); }); await page.waitForTimeout(80);
  await F(() => { const s = fontStudio; s.actions.pick([s.state.active.byUnicode(0xe4).id]); }); await page.waitForTimeout(80);
  await page.click('.gl-view, .grid-view, #viewer', { button: 'right', position: { x: 200, y: 200 } }).catch(() => {}); await page.keyboard.press('Escape');
  for (const m of ['edit', 'spacing', 'preview']) { await page.click(`.vw-tab[data-mode=${m}]`); await page.waitForTimeout(400); await shot(m); }
  for (const tab of ['kern', 'check', 'chars']) { await page.click(`.rail-btn[data-tab=${tab}]`); await page.waitForTimeout(150); }
  await F(() => { fontStudio.viewer.openGlyph(fontStudio.state.active.byUnicode(65).id); });
  for (const k of ['pen', 'brush', 'rect', 'ellipse', 'select']) { await F(x => fontStudio.setTool(x), k); await page.waitForTimeout(60); }
  await F(() => { fontStudio.setOption('brush', { ...fontStudio.options.brush, nib: true }); fontStudio.setTool('brush'); }); await page.waitForTimeout(80);
  await F(() => fontStudio.setTool('select')); await page.keyboard.press('Control+a'); await page.waitForTimeout(80);
  await F(() => { const a = fontStudio.actions; a.reversePaths(); a.fixPaths(); a.combine('unite'); });
  await page.keyboard.press('Alt+2'); await page.click('.ed', { button: 'right', position: { x: 300, y: 260 } }); await page.waitForTimeout(80); await page.keyboard.press('Escape');
  await F(async () => { fontStudio.tools.importDrawing([new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>'], 'a.svg', { type: 'image/svg+xml' })]); }); await page.waitForTimeout(300); await close('import');
  await page.keyboard.press('Alt+1');
  await F(async () => { const s = fontStudio, d = s.state.active; d.change('Clear drawing', x => x.setGlyph(x.byUnicode(65).id, { contours: [], comps: [] })); s.tools.buildAccents(); s.actions.nextEmpty(); });
  await page.waitForTimeout(150); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); await page.click('.rail-btn[data-tab=check]'); await page.waitForTimeout(200); await shot('check');
  await page.keyboard.press('Alt+1'); await page.keyboard.press('Delete'); await close('delete');
  await page.keyboard.press('?'); await close('shortcuts');
  await page.locator('#menubar .menubar-item').last().click(); await page.locator('.menu [role=menuitem], .menu .menu-item').last().click().catch(() => {}); await close('help');
  for (const sel of ['#toolbar [data-tip]', '.rail [data-tip]', '.inspector [data-tip]', '#statusbar [data-tip]']) {
    const els = page.locator(sel);
    for (let i = 0, n = Math.min(40, await els.count()); i < n; i++) await els.nth(i).hover({ timeout: 250 }).catch(() => {});
  }
  await F(() => { const d = fontStudio.state.active; d.dirty = true; fontStudio.closeDoc(d); }); await close('close');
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
