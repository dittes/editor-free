// Opens every menu, dialog and panel in each language and checks that window.__missingStrings()
// stays empty and the console stays clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const url = process.argv[2] || 'http://localhost:8765/diagram/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const shots = process.argv[4];
const browser = await chromium.launch();

async function run(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [], clipped = new Set();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const wait = ms => page.waitForTimeout(ms), D = (f, a) => page.evaluate(f, a);
  // buttons and headings whose text does not fit
  const fits = async () => { for (const s of await D(() => [...document.querySelectorAll('.btn, .segmented button, .start-card strong, .tb-label, .section-title, .tpl-name, .quick button')].filter(n => n.offsetParent && n.scrollWidth > n.clientWidth + 1).map(n => n.textContent.trim()))) clipped.add(s); };
  const closeDlg = async () => { for (let i = 0; i < 4 && await page.locator('.backdrop.show').count(); i++) { await page.keyboard.press('Escape'); await wait(230); } };
  await page.goto(url);
  await page.waitForSelector('body.fonts-ready');
  await page.waitForSelector('.start-card');
  await fits();
  if (shots) await page.screenshot({ path: `${shots}/${lang}-start.png` });

  // every template
  for (const id of await D(() => window.diagramStudio.TEMPLATES.map(t => t.id))) await D(i => window.diagramStudio.actions.useTemplate(window.diagramStudio.TEMPLATES.find(t => t.id === i), { newTab: true }), id);
  // menus with their submenus
  const n = await page.locator('#menubar button').count();
  for (let i = 0; i < n; i++) {
    await page.locator('#menubar button').nth(i).click(); await wait(60);
    for (const it of await page.locator('.menu .menu-item').all()) { await it.hover({ timeout: 1000 }).catch(() => {}); await wait(25); }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await wait(60);
  }
  await page.locator('.ef-export').first().click(); await wait(100); await page.keyboard.press('Escape');
  // shapes: every kind, its panel and its tooltip
  await D(() => window.diagramStudio.newDoc() && null);
  for (const b of await page.locator('.shape-cell').all()) { await b.hover(); await b.click(); await wait(15); }
  await fits();
  await D(() => { const s = window.diagramStudio; for (const x of s.state.active.nodes) s.select(x.id); });
  // trees and topics
  for (const k of ['mind', 'org', 'tree']) { await D(q => window.diagramStudio.actions.addTree(q), k); await wait(40); await fits(); await D(() => { const s = window.diagramStudio, id = s.state.selection[0]; s.actions.addChild(id); s.viewer.finishEditing(); s.actions.addSibling(s.state.selection[0]); s.viewer.finishEditing(); s.actions.toggleCollapse(id); s.select(id); }); await fits(); }
  // connector panel, several objects, locked, group
  await D(() => { const s = window.diagramStudio, d = s.state.active, [a, b] = d.nodes; d.change('Add connector', x => { for (const r of ['ortho', 'curve', 'straight']) x.edges.push({ id: `q${r}`, route: r, a: { id: a.id }, b: { id: b.id }, end: 'arrow', text: 'x' }); }); s.select('qortho'); });
  await wait(40); await fits();
  await D(() => { const s = window.diagramStudio; s.select(s.state.active.nodes.slice(0, 3).map(q => q.id)); s.actions.align('left'); s.actions.distribute('y'); s.actions.group(); s.actions.ungroup(); s.actions.toggleLock(); s.actions.toggleLock(); s.actions.duplicate(); s.actions.arrangeFlow(); });
  await wait(40); await fits();
  for (let i = 0; i < 70; i++) await D(() => window.diagramStudio.undo());
  for (let i = 0; i < 70; i++) await D(() => window.diagramStudio.redo());
  if (shots) await page.screenshot({ path: `${shots}/${lang}-editor.png` });
  for (const tool of ['connect', 'text', 'hand', 'shape:round', 'select']) { await D(q => window.diagramStudio.setTool(q), tool); await wait(30); }
  // context menus, toolbar menus, sidebar tabs
  await D(() => window.diagramStudio.select(window.diagramStudio.state.active.nodes[0].id));
  await page.mouse.click(...await D(() => { const b = document.querySelector('#viewer').getBoundingClientRect(); return [b.left + 8, b.top + 8]; }), { button: 'right' }); await wait(60); await page.keyboard.press('Escape');
  await D(() => window.diagramStudio.viewer.fit());
  for (const b of await page.locator('#toolbar .tb-btn.has-menu').all()) if (await b.isEnabled()) { await b.click(); await wait(60); await page.keyboard.press('Escape'); }
  for (const b of await page.locator('#rail button').all()) { await b.hover(); await b.click(); await wait(200); await fits(); }
  await page.keyboard.press('i'); await page.keyboard.type('zzzz'); await wait(250);
  await D(() => document.activeElement.blur());
  // dialogs
  for (const f of ['png', 'jpg', 'webp', 'svg', 'pdf']) { await D(q => { void window.diagramStudio.tools.exportTool({ format: q }); }, f); await wait(350); await fits(); if (shots && f === 'svg') await page.screenshot({ path: `${shots}/${lang}-export.png` }); await closeDlg(); }
  for (const k of ['outline', 'org', 'mermaid']) { await D(q => { void window.diagramStudio.tools.textTool({ kind: q }); }, k); await wait(350); await fits(); if (k === 'org') { await page.fill('.txt-dlg textarea', ''); await wait(300); } if (k === 'mermaid') { await page.fill('.txt-dlg textarea', 'nonsense ]]'); await wait(300); } await closeDlg(); }
  await D(() => { void window.diagramStudio.tools.templateTool(); }); await wait(500); await fits(); await closeDlg();
  await page.keyboard.press('?'); await wait(200); await fits(); if (shots) await page.screenshot({ path: `${shots}/${lang}-keys.png` }); await closeDlg();
  // messages
  await D(async () => { const s = window.diagramStudio; await s.openText('<svg xmlns="http://www.w3.org/2000/svg"/>', 'a.svg'); await s.openText('', 'a.txt'); s.newDoc(); await s.tools.copyImage(); s.actions.arrangeFlow(); });
  await wait(100);
  await page.locator('.tab.on .tab-close').first().click({ timeout: 1500 }).catch(() => {}); await wait(200); await closeDlg();
  const missing = await D(() => window.__missingStrings());
  await ctx.close();
  return { lang, missing, errors, clipped: [...clipped] };
}
let bad = 0;
for (const r of await Promise.all(langs.map(run))) {
  const ok = !r.missing.length && !r.errors.length;
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${r.lang}: ${r.missing.length} missing, ${r.errors.length} console messages${r.clipped.length ? `, too long: ${r.clipped.join(' | ')}` : ''}`);
  if (r.missing.length) console.log(JSON.stringify(r.missing));
  if (r.errors.length) console.log(r.errors.slice(0, 5).join('\n'));
}
await browser.close();
process.exit(bad ? 1 : 0);
