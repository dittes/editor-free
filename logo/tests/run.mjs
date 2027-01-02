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
    // Inkscape keeps its own notes between the drawing's elements
    const ink = await L(page, async () => {
      const { importSVG } = await import('./js/ops.js');
      const r = importSVG(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" viewBox="0 0 100 100">
        <sodipodi:namedview id="base" inkscape:zoom="1"><inkscape:grid type="xygrid"/></sodipodi:namedview><metadata><rdf:RDF/></metadata>
        <g inkscape:groupmode="layer" inkscape:label="Layer 1" transform="translate(10 10)"><rect width="30" height="20" fill="#f00"/><path sodipodi:type="arc" d="M0 0L10 0L5 9Z"/></g></svg>`);
      return JSON.stringify(r).match(/"type":"(rect|path|polygon)"/g)?.length;
    });
    check('SVG import: Inkscape file', ink === 2, String(ink));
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

// ─── Shapes, points, recolouring, pictures and unsaved work ───
{
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.waitForSelector('.start-card');
  const L = (fn, a) => page.evaluate(fn, a);
  const box = () => L(() => { const o = logoStudio.state.active.objects[0]; return { n: logoStudio.state.active.objects.length, b: [o.x, o.y, o.w, o.h].map(v => Math.round(v * 1000)), fill: o.fill }; });
  await L(() => logoStudio.newDoc({ artboard: { width: 1000, height: 1000 }, objects: [
    { id: 'a', type: 'rect', x: 0.1, y: 0.1, w: 0.4, h: 0.4, fill: '#e11d48' }, { id: 'b', type: 'rect', x: 0.3, y: 0.3, w: 0.4, h: 0.4, fill: '#2563eb' }] }, 'shapes'));
  const want = { unite: [100, 100, 600, 600], subtract: [100, 100, 400, 400], intersect: [300, 300, 200, 200], exclude: [100, 100, 600, 600] };
  for (const [op, b] of Object.entries(want)) {
    await L(async o => { logoStudio.select(['a', 'b']); await logoStudio.actions.combine(o); }, op);
    const r = await box();
    check(`shapes: ${op}`, r.n === 1 && r.b.join() === b.join() && r.fill === (op === 'subtract' ? '#e11d48' : '#2563eb'), JSON.stringify(r));
    await L(() => logoStudio.undo());
  }
  await L(async () => { logoStudio.select(['a', 'b']); await logoStudio.actions.combine('exclude'); await logoStudio.actions.splitParts(); });
  check('shapes: split into parts', (await box()).n === 2);
  await L(() => { logoStudio.undo(); logoStudio.undo(); logoStudio.select('a'); return logoStudio.actions.editPoints(); });
  const at = i => L(k => { const v = logoStudio.viewer, n = v.nodes.cs[0].n[k], b = v.root.getBoundingClientRect(), [x, y] = v.toScreen(n.x, n.y); return [x + b.left, y + b.top]; }, i);
  const [x, y] = await at(0);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 31, y - 33, { steps: 4 }); await page.mouse.up();
  const moved = await box();
  check('points: drag a corner', moved.b[0] < 80 && moved.b[1] < 80 && moved.b[0] + moved.b[2] === 500, moved.b.join());
  const [x1, y1] = await at(2), [x2, y2] = await at(3);
  await page.mouse.dblclick((x1 + x2) / 2, (y1 + y2) / 2);
  check('points: double-click adds one', await L(() => logoStudio.viewer.nodes.cs[0].n.length) === 5);
  await page.keyboard.press('Delete');
  check('points: Delete removes it', await L(() => logoStudio.viewer.nodes.cs[0].n.length) === 4);
  await page.keyboard.press('Escape');
  check('points: Escape finishes', await L(() => !logoStudio.viewer.nodes));
  await L(() => logoStudio.select(null));
  await page.locator('.sw-any').first().evaluate(n => { n.value = '#00ff00'; n.dispatchEvent(new Event('input')); n.dispatchEvent(new Event('change')); });
  check('colours: a document colour changes everywhere, one undo step', await L(() => logoStudio.ops.docColors(logoStudio.state.active).includes('#00ff00') && logoStudio.state.active.undoLabel === 'Change colour'));
  await L(async () => {
    const d = logoStudio.newDoc({ artboard: { width: 1000, height: 1000 }, objects: [{ id: 'r', type: 'circle', x: 0.2, y: 0.2, w: 0.6, h: 0.6, fill: null, stroke: '#0d9488', sw: 0.1 }] }, 'stroke');
    logoStudio.select('r'); await logoStudio.actions.strokeToShape(); void d;
  });
  const st = await box();
  check('stroke becomes a shape of the same size', st.fill === '#0d9488' && st.b.every((v, i) => Math.abs(v - [150, 150, 700, 700][i]) <= 1), st.b.join());
  // a JPG with soft edges: exactly its own colours come back
  await L(async () => {
    const c = new OffscreenCanvas(500, 350), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 500, 350); g.fillStyle = '#e11d48'; g.beginPath(); g.arc(150, 170, 110, 0, 7); g.fill();
    g.fillStyle = '#facc15'; g.beginPath(); g.arc(150, 170, 60, 0, 7); g.fill(); g.fillStyle = '#14213d'; g.fillRect(300, 100, 150, 140);
    const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    logoStudio.tools.vectorizeTool(new File([b], 'mark.jpg', { type: 'image/jpeg' }));
  });
  await page.waitForSelector('.vec-out[data-shapes]');
  check('picture to shapes: three colours, no seams', await page.locator('.vec-out[data-shapes]').getAttribute('data-shapes') === '3', await page.locator('.vec-out[data-shapes]').getAttribute('data-shapes'));
  await page.click('.vectorize-dialog .btn.primary'); await page.waitForTimeout(250);
  check('picture to shapes: added as a group', await L(() => logoStudio.state.active.objects.at(-1).children?.length === 3));
  // Two open lines stay open when split
  const split = await page.evaluate(async () => {
    const S = await import('./js/shapes.js'), o = { id: 'z', type: 'path', fill: null, stroke: '#112233', sw: 0.01 };
    S.setContours(o, S.toContours((await import('./js/path.js')).parsePath('M100 100L300 100L300 300M500 500L700 500L700 700')), 1000, 1000);
    const parts = await S.splitParts(o, 1000, 1000);
    return parts.map(p => S.contoursOf(p, 1000, 1000).map(c => c.closed));
  });
  check('split: open lines stay open', JSON.stringify(split) === '[[false],[false]]', JSON.stringify(split));
  // Dragging through a colour that is in use must not take its shapes along
  await L(() => { const d = logoStudio.state.active; d.change('x', () => { d.objects = [{ id: 'r', type: 'rect', x: .1, y: .1, w: .2, h: .2, fill: '#ff0000' }, { id: 'b', type: 'rect', x: .5, y: .1, w: .2, h: .2, fill: '#0000ff' }]; }); logoStudio.select([]); });
  await page.waitForTimeout(200);
  await page.locator('.doc-colors input[aria-label="#ff0000"]').evaluate(e => { for (const [v, n] of [['#0000ff', 'input'], ['#00ff00', 'input'], ['#00ff00', 'change']]) { e.value = v; e.dispatchEvent(new Event(n, { bubbles: true })); } });
  const fills = await L(() => logoStudio.state.active.objects.map(o => o.fill).join());
  check('document colour: passing another colour leaves it alone', fills === '#00ff00,#0000ff', fills);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  check('document colour: one undo step', await L(() => logoStudio.state.active.objects.map(o => o.fill).join()) === '#ff0000,#0000ff');
  await L(() => { logoStudio.tools.recolorTool(); });
  await page.click('.idea >> nth=3'); await page.click('.recolor-dialog .btn.primary'); await page.waitForTimeout(200);
  check('recolour: palette applied', await L(() => logoStudio.ops.docColors(logoStudio.state.active).some(c => ['#1b4332', '#2d6a4f', '#40916c', '#74c69d', '#d8f3dc'].includes(c))));
  await page.waitForTimeout(3500);
  const p2 = await ctx.newPage();
  await p2.goto(url); await p2.waitForSelector('.start-card'); await p2.waitForTimeout(300);
  check('unsaved work: hidden while open elsewhere', await p2.locator('.start-unsaved').count() === 0);
  await page.close({ runBeforeUnload: false }); await p2.waitForTimeout(300); await p2.reload(); await p2.waitForSelector('.start-unsaved');
  check('unsaved work: offered again', await p2.locator('.start-unsaved .recent').count() === 2, String(await p2.locator('.start-unsaved .recent').count()));
  await p2.locator('.start-unsaved .recent').first().click(); await p2.waitForFunction(() => logoStudio.state.active?.objects.length);
  check('shapes and pictures: no errors', errors.length === 0, errors.join(' || '));
  await ctx.close();
}

await browser.close();
const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
