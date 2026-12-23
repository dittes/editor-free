// End-to-end tests for Logo Studio. Usage: node tests/run.mjs [url] [outDir]
// Desktop and mobile, light and dark. Fails on any console error or warning,
// any missing i18n string, or any failed check. Downloads go to outDir for verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/';
const out = process.argv[3] || '/tmp/logo-out';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(new URL(import.meta.url).pathname);
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok, info]); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` (${info})` : ''}`); };
const browser = await chromium.launch();

async function session(opts, theme, lang = 'en') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true });
  await ctx.addInitScript(([l, th]) => {
    localStorage.setItem('logostudio.lang', l); localStorage.setItem('logostudio.theme', JSON.stringify(th));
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
const L = (page, fn, arg) => page.evaluate(fn, arg);
const objects = page => L(page, () => window.logoStudio.state.active?.objects.length ?? -1);
async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const primary = page => page.locator('.dialog .dlg-footer .btn.primary').last();

// ─── Desktop ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, theme);
  const tag = `desktop-${theme}`;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${tag}-start.png` });
  check(`${tag}: 8 start cards`, (await page.locator('.start-card').count()) === 8);
  check(`${tag}: privacy line on start screen`, /Offline · private/.test(await page.locator('.start-privacy').textContent()));
  check(`${tag}: privacy badge in status bar`, /Offline · private/.test(await page.locator('#statusbar').innerText()));
  check(`${tag}: theme applied`, await L(page, th => document.documentElement.dataset.theme === th || document.body.classList.contains(th) || getComputedStyle(document.body).colorScheme.includes(th), theme));

  if (theme === 'light') {
    // New blank logo through the dialog
    await page.keyboard.press('Control+Alt+n');
    await page.waitForSelector('.dialog');
    await primary(page).click();
    await page.waitForTimeout(400);
    check('new logo dialog creates a document', (await objects(page)) === 0);
    const stage = await page.locator('#viewer .stage').boundingBox();
    const art = await L(page, () => window.logoStudio.state.active.artboard);
    const at = (x, y) => [stage.x + x * stage.width, stage.y + y * stage.height];
    const drag = async (key, a, b, mods = []) => {
      if (key) await page.keyboard.press(key);
      let [x, y] = at(...a); await page.mouse.move(x, y); await page.mouse.down();
      [x, y] = at(...b); await page.mouse.move(x, y, { steps: 6 });
      for (const m of mods) await page.keyboard.down(m);
      await page.mouse.move(x + 1, y + 1, { steps: 2 });
      await page.mouse.up();
      for (const m of mods) await page.keyboard.up(m);
      await page.keyboard.press('Escape');
    };
    await drag('r', [.08, .08], [.3, .25]);
    await drag('o', [.35, .08], [.5, .3], ['Shift']);
    await drag('s', [.55, .08], [.75, .3]);
    await drag('y', [.78, .08], [.95, .3]);
    await drag('l', [.08, .4], [.4, .45]);
    // pen: three clicks, close on the first point
    await page.keyboard.press('p');
    for (const p of [[.5, .4], [.7, .4], [.6, .55]]) { const [x, y] = at(...p); await page.mouse.click(x, y); }
    { const [x, y] = at(.5, .4); await page.mouse.click(x, y); }
    await page.keyboard.press('Escape');
    // text and curved text
    await page.keyboard.press('t');
    { const [x, y] = at(.1, .65); await page.mouse.click(x, y); }
    await page.keyboard.type('Rose Logo');
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    { const [x, y] = at(.75, .75); await page.mouse.click(x, y); }
    await page.keyboard.type('CURVED');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const types = await L(page, () => window.logoStudio.state.active.objects.map(o => o.type));
    check('draw rect, circle, star, polygon, line, path, text, curvedText', ['rect', 'circle', 'star', 'polygon', 'line', 'path', 'text', 'curvedText'].every(t => types.includes(t)), types.join(','));
    const circ = await L(page, () => { const o = window.logoStudio.state.active.objects.find(o => o.type === 'circle'); const a = window.logoStudio.state.active.artboard; return Math.abs(o.w * a.width - o.h * a.height); });
    check('Shift keeps the ellipse a circle', circ < 1.5, `Δ=${circ.toFixed(2)}px`);
    const txt = await L(page, () => window.logoStudio.state.active.objects.filter(o => o.type === 'text' || o.type === 'curvedText').map(o => o.text));
    check('typed text lands in the objects', txt.includes('Rose Logo') && txt.includes('CURVED'), JSON.stringify(txt));
    // icon from the sidebar
    await L(page, () => window.logoStudio.sidebar.show('icons'));
    await page.waitForSelector('.icon-cell');
    check('icon library has 200+ symbols', (await L(page, async () => (await (await import('./js/symbols.js')).allSymbols()).length)) >= 200);
    await page.fill('.search-box input', 'heart');
    await page.waitForTimeout(300);
    await L(page, () => window.logoStudio.select([]));
    await page.locator('.icon-cell').first().click();
    await page.waitForTimeout(200);
    check('icon added from search', (await L(page, () => window.logoStudio.state.active.objects.at(-1).type)) === 'icon');
    // undo / redo
    const n = await objects(page);
    const labels = await L(page, () => window.logoStudio.state.active.undoStack.map(u => u.label).slice(-4).join('/'));
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    const nu = await objects(page);
    await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y');
    const nr = await objects(page);
    check('undo removes, redo restores', nu === n - 2 && nr === n, `${n}→${nu}→${nr} ${labels}`);
    // move with the mouse + undo
    await page.keyboard.press('v');
    const before = await L(page, () => window.logoStudio.state.active.objects[0].x);
    { let [x, y] = at(.19, .16); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = at(.25, .2); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up(); }
    const moved = await L(page, () => window.logoStudio.state.active.objects[0].x);
    await page.keyboard.press('Control+z');
    const back = await L(page, () => window.logoStudio.state.active.objects[0].x);
    check('drag moves the rectangle, undo moves it back', moved > before + 0.03 && Math.abs(back - before) < 1e-9);
    // resize via handle keeps undo step
    { let [x, y] = at(.19, .16); await page.mouse.click(x, y); }
    const hb = await page.locator('.overlay [data-h="se"]').boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down(); await page.mouse.move(hb.x + 60, hb.y + 40, { steps: 5 }); await page.mouse.up();
    check('resize handle', (await L(page, () => window.logoStudio.state.active.undoStack.at(-1).label)) === 'Resize');
    // group / ungroup / align
    await page.keyboard.press('Control+a'); await page.keyboard.press('Control+g');
    check('group all', (await objects(page)) === 1);
    await page.keyboard.press('Control+Shift+g');
    check('ungroup', (await objects(page)) === n);
    // inspector edit: fill colour of the rectangle
    await L(page, () => { const L = window.logoStudio; L.select([L.state.active.objects[0].id]); });
    await page.waitForTimeout(150);
    check('inspector shows selection panel', await page.locator('#inspector').textContent().then(s => /Fill/.test(s) && /Stroke/.test(s)));
    await page.screenshot({ path: `${out}/${tag}-editing.png` });
    // grid and safe zone
    await page.keyboard.press("Control+'");
    check('grid toggle', await L(page, () => window.logoStudio.viewer.grid));
    await page.keyboard.press("Control+'");
    // native save + reopen
    const saved = await download(page, () => page.keyboard.press('Control+s'), 'roundtrip.logo.svg');
    await page.waitForTimeout(400);
    const fc = page.waitForEvent('filechooser');
    await page.keyboard.press('Control+o');
    await (await fc).setFiles(saved);
    await page.waitForTimeout(800);
    const reopened = await L(page, () => ({ n: window.logoStudio.state.active.objects.length, docs: window.logoStudio.state.docs.length }));
    check('native SVG save and reopen keeps every object', reopened.n === n, JSON.stringify(reopened));
    // exports
    await page.keyboard.press('Control+e');
    await page.waitForSelector('.export-dialog');
    await page.locator('.export-dialog .chip', { hasText: '1024 px' }).click();
    await page.waitForTimeout(400);
    await download(page, () => primary(page).click(), 'drawn-1024.png');
    await L(page, () => { window.logoStudio.tools.exportTool({ format: 'svg' }); });
    await page.waitForSelector('.export-dialog'); await page.waitForTimeout(300);
    await download(page, () => primary(page).click(), 'drawn-outlined.svg');
    // outline all text
    await page.keyboard.press('Control+Shift+o');
    await page.waitForTimeout(300);
    check('outline all text leaves no text objects', (await L(page, () => window.logoStudio.state.active.all().filter(o => o.type === 'text' || o.type === 'curvedText').length)) === 0);
    // import fixture SVG
    const fc2 = page.waitForEvent('filechooser');
    await page.keyboard.press('Control+o');
    await (await fc2).setFiles(path.join(here, 'fixtures/import.svg'));
    await page.waitForTimeout(800);
    const imp = await L(page, () => window.logoStudio.state.active.all().map(o => o.type + (o.fill?.type ? ':' + o.fill.type : '')));
    check('SVG import: rect gradient, circle, path, text, image skipped', imp.includes('rect:linear') && imp.some(t => t.startsWith('circle')) && imp.some(t => t.startsWith('path') || t.startsWith('polygon')) && imp.some(t => t.startsWith('text')) && imp.length === 4, imp.join(','));
    await page.screenshot({ path: `${out}/${tag}-import.png` });
    // template gallery, monogram, emblem
    await page.keyboard.press('Escape');
    await L(page, () => { window.logoStudio.tools.templateTool(); });
    await page.waitForSelector('.tpl-card');
    check('12+ templates', (await page.locator('.tpl-card').count()) >= 12);
    await page.locator('.tpl-card[data-id="horizontal-tech"]').click();
    await page.waitForTimeout(800);
    check('template opens', (await objects(page)) > 1);
    await L(page, () => { window.logoStudio.tools.monogramTool(); });
    await page.waitForSelector('.frame-btn'); await page.waitForTimeout(400);
    await primary(page).click(); await page.waitForTimeout(800);
    const mono = await L(page, () => window.logoStudio.state.active.all().map(o => o.type));
    check('monogram maker', mono.includes('text') || mono.includes('path'), mono.join(','));
    await L(page, () => { window.logoStudio.tools.emblemTool(); });
    await page.waitForSelector('.dialog'); await page.waitForTimeout(400);
    await primary(page).click(); await page.waitForTimeout(800);
    const emb = await L(page, () => window.logoStudio.state.active.all().map(o => o.type));
    check('curved text emblem', emb.filter(t => t === 'curvedText').length >= 1, emb.join(','));
    await page.screenshot({ path: `${out}/${tag}-emblem.png` });
    // emblem exports: transparent PNG, outlined SVG, favicon pack, variants, brand kit
    await L(page, () => { window.logoStudio.tools.exportTool({ format: 'png' }); });
    await page.waitForSelector('.export-dialog'); await page.waitForTimeout(400);
    await page.locator('.export-dialog .chip', { hasText: '2048 px' }).click(); await page.waitForTimeout(500);
    await download(page, () => primary(page).click(), 'emblem-2048.png');
    await L(page, () => { window.logoStudio.tools.exportTool({ format: 'svg' }); });
    await page.waitForSelector('.export-dialog'); await page.waitForTimeout(400);
    await download(page, () => primary(page).click(), 'emblem.svg');
    await page.click('#menubar .menubar-item >> nth=0');
    await page.locator('.menu .menu-item', { hasText: 'Export' }).first().hover();
    await page.locator('.menu .menu-item', { hasText: 'Favicon & app icon pack' }).click();
    await page.waitForSelector('.dialog'); await page.waitForTimeout(500);
    await download(page, () => primary(page).click(), 'favicons.zip');
    await L(page, () => { window.logoStudio.tools.variantsTool(); });
    await page.waitForSelector('.dialog'); await page.waitForTimeout(500);
    await download(page, () => primary(page).click(), 'variants.zip');
    await L(page, () => { window.logoStudio.tools.brandKitTool(); });
    await page.waitForSelector('.dialog'); await page.waitForTimeout(500);
    await download(page, () => primary(page).click(), 'brandkit.zip');
    // mockups: every scene shows the logo, colours and dragging change the picture, image and ZIP download
    await page.click('#toolbar [data-id="mockups"]');
    await page.waitForSelector('.mockup-dialog .mock-canvas[data-scene="cards"]');
    await page.waitForFunction(() => document.querySelectorAll('.mock-thumb canvas[data-ready]').length === 8, null, { timeout: 30000 });
    check('8 mockups with thumbnails', (await page.locator('.mock-thumb').count()) === 8);
    const pic = () => L(page, () => { const src = document.querySelector('.mock-canvas'), c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; });
    await page.screenshot({ path: `${out}/${tag}-mockups.png` });
    await page.locator('.mock-thumb[data-id="shirt"]').click();
    await page.waitForSelector('.mock-canvas[data-scene="shirt"]');
    const m0 = await pic();
    await page.locator('.mock-controls .swatches').first().locator('.sw[data-v="#ffffff"]').click(); await page.waitForTimeout(500);
    const m1 = await pic();
    check('mockup: product colour changes the picture', m1 !== m0);
    const cb = await page.locator('.mock-canvas').boundingBox();
    await page.mouse.move(cb.x + cb.width * 0.5, cb.y + cb.height * 0.45); await page.mouse.down(); await page.mouse.move(cb.x + cb.width * 0.56, cb.y + cb.height * 0.55, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(500);
    const m2 = await pic();
    check('mockup: dragging moves the logo', m2 !== m1);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400);
    check('mockup: arrow keys move the logo', (await pic()) !== m2);
    await download(page, () => page.locator('.mockup-dialog .btn.primary').click(), 'mockup-shirt.jpg');
    check('mockup: window stays open after saving', await page.locator('.mockup-dialog').isVisible());
    await page.waitForTimeout(500);
    await download(page, () => page.locator('.mockup-dialog .btn', { hasText: 'All mockups as ZIP' }).click(), 'mockups.zip');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${tag}-final.png` });
  } else {
    await L(page, async () => { const { TEMPLATES } = await import('./js/templates.js'); await window.logoStudio.actions.applyTemplate(TEMPLATES.find(t => t.id === 'retro-sunset'), { name: 'Night Owl', tagline: 'Studio' }, { newTab: true }); });
    await page.waitForTimeout(900);
    await L(page, () => window.logoStudio.select([window.logoStudio.state.active.objects.at(-1).id]));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/${tag}-template.png` });
    await L(page, () => { window.logoStudio.tools.faviconTool(); });
    await page.waitForSelector('.dialog'); await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${tag}-favicon-dialog.png` });
    await page.keyboard.press('Escape');
  }
  const missing = await L(page, () => window.__missingStrings());
  check(`${tag}: no missing strings`, missing.length === 0, missing.join('|'));
  check(`${tag}: zero console errors/warnings`, errors.length === 0, errors.join(' || '));
  await ctx.close();
}

// ─── Mobile ───────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { ctx, page, errors } = await session({ ...devices['Pixel 7'] }, theme);
  const tag = `mobile-${theme}`;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${tag}-start.png` });
  check(`${tag}: mobile layout`, await L(page, () => document.body.classList.contains('mobile')));
  check(`${tag}: privacy line visible`, await page.locator('.start-privacy').isVisible());
  // template from the start screen
  await page.locator('[data-task="templates"]').tap();
  await page.waitForSelector('.tpl-card');
  await page.screenshot({ path: `${out}/${tag}-templates.png` });
  await page.locator('.tpl-card[data-id="monogram-circle"]').tap();
  await page.waitForTimeout(900);
  check(`${tag}: template opened`, (await objects(page)) > 0);
  // hamburger with drill-down
  await page.locator('#menuBtn').tap(); await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${tag}-menu.png` });
  await page.locator('.menu .menu-item', { hasText: 'View' }).first().tap(); await page.waitForTimeout(250);
  const drilled = await page.locator('.menu .menu-item', { hasText: 'Fit artboard' }).isVisible();
  check(`${tag}: hamburger drill-down submenu`, drilled);
  await page.screenshot({ path: `${out}/${tag}-submenu.png` });
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await L(page, () => document.querySelectorAll('.menu').forEach(m => m.remove()));
  // sidebar drawer
  await page.locator('#toolbar [data-id="sidebar"]').tap(); await page.waitForTimeout(300);
  check(`${tag}: sidebar drawer opens`, await L(page, () => document.body.classList.contains('side-open')));
  await page.screenshot({ path: `${out}/${tag}-drawer.png` });
  await page.locator('#mBackdrop').tap({ position: { x: 380, y: 400 } }); await page.waitForTimeout(250);
  check(`${tag}: drawer closes on backdrop`, await L(page, () => !document.body.classList.contains('side-open')));
  // tap to select, coarse handles
  const stage = await page.locator('#viewer .stage').boundingBox();
  const c = await L(page, () => { const d = window.logoStudio.state.active; const o = d.objects[0]; return { x: o.x + o.w / 2, y: o.y + o.h / 2 }; });
  await page.touchscreen.tap(stage.x + c.x * stage.width, stage.y + c.y * stage.height);
  await page.waitForTimeout(250);
  check(`${tag}: tap selects`, (await L(page, () => window.logoStudio.state.selection.length)) === 1);
  const hsize = await page.locator('.overlay [data-h="se"]').boundingBox();
  check(`${tag}: 18px touch handles`, hsize && hsize.width >= 17.5, hsize && hsize.width.toFixed(1));
  // bottom sheet inspector
  await page.locator('#toolbar [data-id="inspector"].m-only, #toolbar [data-id="inspector"]:visible').first().tap(); await page.waitForTimeout(300);
  check(`${tag}: inspector bottom sheet`, await L(page, () => document.body.classList.contains('insp-open')));
  await page.screenshot({ path: `${out}/${tag}-sheet.png` });
  await page.locator('#mBackdrop').tap({ position: { x: 200, y: 60 } }); await page.waitForTimeout(250);
  // touch draw a rectangle (CDP touch events)
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const nBefore = await objects(page);
  await L(page, () => window.logoStudio.setTool('rect'));
  const p0 = [stage.x + 0.1 * stage.width, stage.y + 0.1 * stage.height];
  await touch('touchStart', [p0]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[p0[0] + i * 12, p0[1] + i * 10]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(500); // Chrome suppresses taps for ~300 ms after a fast synthetic swipe (fling)
  check(`${tag}: touch draws a rectangle`, (await objects(page)) === nBefore + 1);
  await page.locator('#toolbar [data-id="undo"]').tap(); await page.waitForTimeout(150);
  check(`${tag}: undo button`, (await objects(page)) === nBefore, await L(page, () => window.logoStudio.state.active.undoStack.map(u => u.label).join('/')));
  // pinch zoom
  const z0 = await L(page, () => window.logoStudio.viewer.zoom);
  const cx = stage.x + stage.width / 2, cy = stage.y + stage.height / 2;
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 40 - i * 12, cy], [cx + 40 + i * 12, cy]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(200);
  const z1 = await L(page, () => window.logoStudio.viewer.zoom);
  check(`${tag}: pinch zoom`, z1 > z0 * 1.5, `${z0.toFixed(2)}→${z1.toFixed(2)}`);
  await page.screenshot({ path: `${out}/${tag}-zoomed.png` });
  // export dialog fits the screen
  await L(page, () => { window.logoStudio.tools.exportTool({ format: 'png' }); });
  await page.waitForSelector('.export-dialog'); await page.waitForTimeout(500);
  const db = await page.locator('.export-dialog').boundingBox();
  const vw = page.viewportSize().width;
  check(`${tag}: export dialog fits the screen`, db.x >= 0 && db.x + db.width <= vw + 1, `${db.width.toFixed(0)} of ${vw}`);
  await page.screenshot({ path: `${out}/${tag}-export.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  // mockups on a phone: fits, and a finger can drag the logo
  await L(page, () => { window.logoStudio.tools.mockupTool(); });
  await page.waitForSelector('.mock-canvas[data-scene]'); await page.waitForTimeout(600);
  const mb = await page.locator('.mockup-dialog').boundingBox();
  check(`${tag}: mockup window fits the screen`, mb.x >= 0 && mb.x + mb.width <= vw + 1 && await L(page, () => { const b = document.querySelector('.mockup-dialog .dlg-body'); return b.scrollWidth <= b.clientWidth + 1; }));
  await page.screenshot({ path: `${out}/${tag}-mockups.png` });
  await page.keyboard.press('Escape');
  const missing = await L(page, () => window.__missingStrings());
  check(`${tag}: no missing strings`, missing.length === 0, missing.join('|'));
  check(`${tag}: zero console errors/warnings`, errors.length === 0, errors.join(' || '));
  await ctx.close();
}

await browser.close();
const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
