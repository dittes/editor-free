// Opens every menu, dialog, tool and panel in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const url = process.argv[2] || 'http://localhost:8765/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const browser = await chromium.launch();
let fail = 0;
for (const lang of langs) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(l => { localStorage.setItem('logostudio.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const step = s => process.env.V && console.log(' ·', s);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  const closeDlg = async () => { await page.waitForTimeout(350); await page.keyboard.press('Escape'); await page.waitForTimeout(200); };
  // start-screen cards that open dialogs
  for (const task of ['templates', 'monogram', 'emblem']) { await page.click(`[data-task="${task}"]`); await closeDlg(); }
  // documents with every object type
  await page.evaluate(async () => {
    const L = window.logoStudio; const { TEMPLATES } = await import('./js/templates.js');
    await L.actions.applyTemplate(TEMPLATES.find(t => t.id === 'emblem-badge'), { name: 'Acme', tagline: 'Est' }, { newTab: true });
  });
  await page.waitForTimeout(800);
  step('menus');
  // menus: open each top-level menu and hover every submenu
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click();
    await page.waitForTimeout(80);
    const subs = page.locator('.menu .has-sub, .menu [aria-haspopup]');
    const n = await subs.count();
    for (let j = 0; j < n; j++) { try { await subs.nth(j).hover({ timeout: 500 }); await page.waitForTimeout(60); } catch {} }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  step('dialogs');
  // dialogs
  for (const fn of ['exportTool', 'faviconTool', 'variantsTool', 'brandKitTool', 'newDocTool', 'templateTool', 'monogramTool', 'emblemTool']) {
    step(fn); await page.evaluate(f => { window.logoStudio.tools[f](); }, fn);
    await closeDlg();
  }
  await page.evaluate(() => { window.logoStudio.tools.exportTool({ format: 'svg' }); }); await closeDlg();
  await page.evaluate(() => { window.logoStudio.tools.mockupTool(); });
  for (const id of ['cards', 'shirt', 'sign', 'wall', 'mug', 'tote', 'carton', 'notebook']) { await page.click(`.mock-thumb[data-id="${id}"]`); await page.waitForSelector(`.mock-canvas[data-scene="${id}"]`, { timeout: 20000 }); }
  await page.screenshot({ path: `/tmp/i18n-mockups-${lang}.png` }); await closeDlg();
  await page.keyboard.press('?'); await closeDlg();
  step('sidebar tabs');
  // sidebar tabs
  for (const tab of ['layers', 'icons', 'templates']) { await page.evaluate(t => window.logoStudio.sidebar.show(t), tab); await page.waitForTimeout(250); }
  await page.fill('.panel input[type=search], .panel input.search, #sidePanel input', 'zzzzqq').catch(() => {});
  await page.waitForTimeout(200);
  step('each tool');
  // each tool's options
  for (const tool of ['select', 'hand', 'text', 'curvedText', 'rect', 'circle', 'star', 'polygon', 'line', 'pen']) { await page.evaluate(t => window.logoStudio.setTool(t), tool); await page.waitForTimeout(60); }
  await page.evaluate(() => window.logoStudio.setTool('select'));
  step('select each');
  // select each object, then everything; open context menus
  const ids = await page.evaluate(() => window.logoStudio.state.active.all().map(o => o.id));
  for (const id of ids) { await page.evaluate(i => window.logoStudio.select([i]), id); await page.waitForTimeout(60); }
  await page.evaluate(() => window.logoStudio.select(window.logoStudio.state.active.objects.map(o => o.id)));
  await page.waitForTimeout(100);
  const box = await page.locator('#viewer').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' }); await page.waitForTimeout(100); await page.keyboard.press('Escape');
  await page.mouse.click(box.x + 10, box.y + 10, { button: 'right' }); await page.waitForTimeout(100); await page.keyboard.press('Escape');
  step('add the remaining');
  // add the remaining types: rect, line, star, polygon, path, group
  await page.evaluate(async () => {
    const L = window.logoStudio;
    L.newDoc({ artboard: { width: 1000, height: 1000, bgType: 'linear', bgColors: ['#ff0000', '#0000ff'], bgAngle: 45 }, objects: [
      { id: 'a', type: 'rect', x: .1, y: .1, w: .2, h: .2, fill: { type: 'linear', colors: ['#f00', '#00f'], angle: 0 } },
      { id: 'b', type: 'line', x1: .1, y1: .5, x2: .5, y2: .6, stroke: '#000', sw: .01, dash: 'dashed' },
      { id: 'c', type: 'star', x: .5, y: .1, w: .2, h: .2, points: 5, depth: .5, fill: { type: 'radial', colors: ['#fff', '#000'] } },
      { id: 'd', type: 'polygon', x: .7, y: .1, w: .2, h: .2, sides: 6, fill: '#0f0' },
      { id: 'e', type: 'path', x: .1, y: .7, w: .2, h: .2, d: 'M0 0 L1 0 L1 1 Z', fill: '#00f' },
      { id: 'g', type: 'group', children: [{ id: 'g1', type: 'circle', x: .6, y: .6, w: .1, h: .1, fill: '#f0f' }, { id: 'g2', type: 'rect', x: .75, y: .6, w: .1, h: .1, fill: '#0ff', locked: true, hidden: true }] },
    ] }, 'Types');
  });
  await page.waitForTimeout(300);
  for (const id of ['a', 'b', 'c', 'd', 'e', 'g', 'g1']) { await page.evaluate(i => window.logoStudio.select([i]), id); await page.waitForTimeout(80); }
  await page.evaluate(() => window.logoStudio.select(['a', 'c', 'd'])); await page.waitForTimeout(80);
  await page.evaluate(() => window.logoStudio.select([])); await page.waitForTimeout(80);
  await page.evaluate(() => window.logoStudio.sidebar.show('layers')); await page.waitForTimeout(100);
  step('toasts');
  // toasts from actions
  await page.evaluate(async () => { const L = window.logoStudio; L.select(['a', 'g1']); L.actions.group(); await L.actions.outlineText(); L.status?.(''); });
  await page.waitForTimeout(200);
  step('status bar');
  // status bar / about
  await page.evaluate(() => window.logoStudio.app?.showAbout?.());
  await page.locator('#menubar .menubar-item').last().click(); await page.waitForTimeout(80);
  await page.locator('.menu .menu-item').last().click().catch(() => {}); await closeDlg();
  step('close everything');
  // close everything, back to start screen
  await page.evaluate(() => { for (const d of [...window.logoStudio.state.docs]) d.markSaved?.(); });
  const missing = await page.evaluate(() => window.__missingStrings());
  await page.screenshot({ path: `/tmp/i18n-${lang}.png` });
  console.log(lang, 'missing:', missing.length ? JSON.stringify(missing) : 0, '| console:', errors.length ? errors.join(' || ') : 0);
  if (missing.length || errors.length) fail++;
  await ctx.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
