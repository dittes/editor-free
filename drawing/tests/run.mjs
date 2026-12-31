// End-to-end tests for Drawing Studio. Usage: node tests/run.mjs [url] [outDir]
// SECTIONS=paint,edit,files,phone,lang picks parts. Fails on any console error or warning,
// any missing translation or any failed check. Exports go to outDir for tests/verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:8140/drawing/';
const out = process.argv[3] || '/tmp/drawing-out';
const sections = (process.env.SECTIONS || 'paint,edit,files,phone,lang').split(',');
fs.mkdirSync(out, { recursive: true });
let failed = 0, passed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${info})` : ''}`); };
const browser = await chromium.launch();

async function session(opts = {}, theme = 'light', lang = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, acceptDownloads: true, ...opts });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('request', r => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) errors.push(`outside request: ${r.url()}`); });
  await page.goto(url);
  await page.waitForSelector('.start-card');
  await page.evaluate(() => {
    const D = window.drawingStudio;
    window.T = {
      px: (x, y) => [...D.state.active.render().getContext('2d').getImageData(x, y, 1, 1).data],
      layerPx: (x, y, l = D.state.active.active) => [...D.readPixels(l.canvas, { x, y, w: 1, h: 1 }).data],
      hash: (c = D.state.active.render()) => { const d = D.readPixels(c, { x: 0, y: 0, w: c.width, h: c.height }).data; let h = 2166136261; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619); return h >>> 0; },
      ink: (l = D.state.active.active, r = D.state.active.full) => { const d = D.readPixels(l.canvas, r).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; },
      at: (x, y) => { const p = D.viewer.toScreen({ x, y }), r = D.viewer.root.getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; },
      steps: () => D.state.active.undoStack.map(s => s.label),
      undo: () => D.undo(), redo: () => D.redo(),
    };
  });
  return { ctx, page, errors, close: async tag => { check(`${tag}: no console errors`, !errors.length, errors.slice(0, 3).join(' | ')); await ctx.close(); } };
}
const Q = (page, fn, arg) => page.evaluate(fn, arg);
const fresh = async (page, o = { w: 600, h: 400 }) => { await Q(page, async o => { const D = drawingStudio; for (const d of [...D.state.docs]) await D.closeDoc(d, { force: true }); D.newSketch(o); D.setTool('brush'); D.setColor('#000000'); }, o); await page.waitForTimeout(60); };
const brush = (page, id, patch = {}, tool = 'brush') => Q(page, ([id, patch, tool]) => { drawingStudio.pickBrush(tool, id); drawingStudio.setBrush(tool, patch); drawingStudio.setTool(tool); }, [id, patch, tool]);
const tool = (page, name) => Q(page, n => drawingStudio.actions.setTool(n), name);
/** Drag through document points. */
async function drag(page, pts, steps = 6, hold = 0) {
  const s = await Q(page, pts => pts.map(p => T.at(...p)), pts);
  await page.mouse.move(...s[0]); await page.mouse.down();
  for (const p of s.slice(1)) await page.mouse.move(...p, { steps });
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up(); await page.waitForTimeout(40);
}
const click = async (page, x, y) => { await page.mouse.click(...await Q(page, p => T.at(...p), [x, y])); await page.waitForTimeout(60); };
const near = (a, b, tol = 6) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const primary = page => page.locator('.dialog .dlg-footer .btn.primary').last();
async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}

const parts = {
  // ─── Painting ───────────────────────────────────────────────────────────────
  async paint() {
    const { page, ctx, close } = await session();
    check('start: 8 task cards', await page.locator('.start-card').count() === 8);
    check('start: 4 cards per row', await Q(page, () => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length) === 4);
    await page.screenshot({ path: `${out}/start-light.png` });
    await page.click('#startNew');
    check('start drawing opens a page', await Q(page, () => !!drawingStudio.state.active));

    await fresh(page);
    const all = await Q(page, async () => { const m = await import(new URL('js/brushes.js', location.href)); return { brush: m.PRESETS.map(b => b.id), eraser: m.ERASERS.map(b => b.id), smudge: m.SMUDGERS.map(b => b.id) }; });
    check('25 brushes', all.brush.length === 25);
    const h0 = await Q(page, () => T.hash()), bad = [];
    for (const id of all.brush) {
      await brush(page, id, id === 'pixel' ? { size: 6 } : {});
      await drag(page, [[100, 200], [300, 150], [500, 250]]);
      const r = await Q(page, () => { const a = T.hash(), ink = T.ink(); T.undo(); const b = T.hash(); T.redo(); const c = T.hash(); T.undo(); return { a, b, c, ink }; });
      if (r.ink < 40 || r.a === h0 || r.b !== h0 || r.c !== r.a) bad.push(`${id}:${JSON.stringify(r)}`);
    }
    check('every brush paints, undoes and redoes exactly', !bad.length, bad.join(' '));

    await Q(page, () => { const l = drawingStudio.state.active.active; l.ctx.fillStyle = '#d33'; l.ctx.fillRect(0, 0, 300, 400); l.ctx.fillStyle = '#33d'; l.ctx.fillRect(300, 0, 300, 400); drawingStudio.state.active.invalidate(); });
    const h1 = await Q(page, () => T.hash());
    bad.length = 0;
    for (const [kind, ids] of [['eraser', all.eraser], ['smudge', all.smudge]]) for (const id of ids) {
      await brush(page, id, id === 'e-pixel' ? { size: 10 } : {}, kind);
      await drag(page, [[200, 200], [400, 210]]);
      const r = await Q(page, () => { const a = T.hash(), p = T.layerPx(300, 205); T.undo(); return { a, p, b: T.hash() }; });
      if (r.a === h1 || r.b !== h1 || (kind === 'eraser' && r.p[3] > 240) || (kind === 'smudge' && r.p[3] < 250)) bad.push(`${id}:${JSON.stringify(r)}`);
    }
    check('erasers and smudgers work and undo exactly', !bad.length, bad.join(' '));
    await brush(page, 's-soft', { size: 80, flow: 1 }, 'smudge');
    await drag(page, [[180, 200], [420, 200]], 20);
    const mixed = await Q(page, () => T.layerPx(330, 200));
    check('smudging drags red into blue', mixed[0] > 60 && mixed[2] > 60, mixed);

    // Pen pressure through real pen events
    await fresh(page);
    await brush(page, 'inkpen', { size: 40, smoothing: 0, taper: 0 });
    const cdp = await ctx.newCDPSession(page);
    const pen = async (pts, extra = {}) => {
      const s = await Q(page, pts => pts.map(p => [...T.at(p[0], p[1]), p[2]]), pts);
      const ev = (type, [x, y, force], buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, force, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1, pointerType: 'pen', ...extra });
      await ev('mousePressed', s[0], 1);
      for (const p of s.slice(1)) await ev('mouseMoved', p, 1);
      await ev('mouseReleased', s.at(-1), 0);
      await page.waitForTimeout(60);
    };
    const line = (y, f) => Array.from({ length: 20 }, (_, i) => [100 + i * 20, y, f(i / 19)]);
    await pen(line(100, () => 0.15)); await pen(line(200, () => 0.95)); await pen(line(300, u => 0.1 + 0.85 * u));
    const width = (x, y) => Q(page, ([x, y]) => T.ink(undefined, { x, y: y - 45, w: 1, h: 90 }), [x, y]);
    const w = [await width(300, 100), await width(300, 200), await width(150, 300), await width(450, 300)];
    check('pen pressure sets the line width', w[1] > w[0] * 2 && w[3] > w[2] * 1.6, w.join('/'));
    check('pen use is noticed for palm rejection', await Q(page, () => drawingStudio.state.penSeen === true));
    await brush(page, 'softpencil', { size: 14, smoothing: 0 });
    await Q(page, () => drawingStudio.actions.clear());
    await pen(line(100, () => 0.7)); await pen(line(250, () => 0.7), { tiltX: 60 });
    const wt = [await width(300, 100), await width(300, 250)];
    check('tilting the pen widens the pencil', wt[1] > wt[0] * 1.4, wt.join('/'));

    // Symmetry, guides, straight lines, perfect shapes
    await fresh(page); await brush(page, 'technical', { size: 6 });
    await Q(page, () => { drawingStudio.state.active.guides.symmetry = 'vertical'; });
    await drag(page, [[100, 100], [200, 150]]);
    check('mirror symmetry', await Q(page, () => Math.abs(T.ink(undefined, { x: 0, y: 0, w: 300, h: 400 }) - T.ink(undefined, { x: 300, y: 0, w: 300, h: 400 })) < 40 && T.ink() > 400));
    await Q(page, () => { const D = drawingStudio, g = D.state.active.guides; g.symmetry = 'none'; g.grid = 'persp1'; g.assist = true; g.vp = [{ x: 300, y: 200 }, { x: 900, y: 200 }]; D.actions.clear(); });
    await drag(page, [[100, 60], [160, 105], [200, 125]]);
    const slope = await Q(page, () => { const d = drawingStudio.readPixels(drawingStudio.state.active.active.canvas, { x: 180, y: 0, w: 1, h: 400 }).data; let s = 0, n = 0; for (let y = 0; y < 400; y++) if (d[y * 4 + 3] > 100) { s += y; n++; } return s / n; });
    check('drawing assist snaps to the vanishing point', Math.abs(slope - 116) < 5, slope);
    await fresh(page); await brush(page, 'technical', { size: 6 });
    const circle = Array.from({ length: 25 }, (_, i) => [300 + 100 * Math.cos(i / 24 * 6.28) + (i % 3) * 3, 200 + 96 * Math.sin(i / 24 * 6.28)]);
    await drag(page, circle, 2, 900);
    check('holding still turns a rough circle into a clean one', await Q(page, () => T.steps().length) === 1 && await Q(page, () => { const b = drawingStudio.state.active.contentBounds(drawingStudio.state.active.active); return Math.abs(b.w - b.h) < 14 && b.w > 170; }), JSON.stringify(await Q(page, () => drawingStudio.state.active.contentBounds(drawingStudio.state.active.active))));
    await fresh(page); await brush(page, 'technical', { size: 6 });
    await click(page, 100, 100); await page.keyboard.down('Shift'); await click(page, 400, 300); await page.keyboard.up('Shift');
    check('Shift+click draws a straight line', (await Q(page, () => T.layerPx(250, 200)))[3] > 200);

    // Keys
    await page.keyboard.press(']'); check('] makes the brush larger', await Q(page, () => drawingStudio.state.brushes.brush.size) > 6);
    await page.keyboard.press('5'); check('5 sets half opacity', await Q(page, () => drawingStudio.state.brushes.brush.opacity) === 0.5);
    await page.keyboard.press('0'); await page.keyboard.press('x');
    check('X swaps colours', await Q(page, () => drawingStudio.state.color) === '#ffffff');
    await Q(page, () => { drawingStudio.setColor('#e11d48'); drawingStudio.actions.fillAll(); drawingStudio.setColor('#000000'); });
    await page.keyboard.down('Alt'); await click(page, 300, 200); await page.keyboard.up('Alt');
    check('Alt+click picks a colour', await Q(page, () => drawingStudio.state.color) === '#e11d48', await Q(page, () => drawingStudio.state.color));

    // Speed: a long stroke on a big page stays responsive
    await fresh(page, { w: 3508, h: 2480 }); await brush(page, 'softpencil', { size: 30 });
    const ms = await Q(page, async () => {
      const v = drawingStudio.viewer.root, r = v.getBoundingClientRect(), at = (type, i, b) => v.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'pen', pressure: b ? 0.6 : 0, button: type === 'pointermove' ? -1 : 0, buttons: b, clientX: r.left + 100 + i * 2, clientY: r.top + 300 + Math.sin(i / 20) * 100 }));
      v.setPointerCapture = () => {}; at('pointerdown', 0, 1); const t0 = performance.now(); for (let i = 1; i < 300; i++) at('pointermove', i, 1); const ms = (performance.now() - t0) / 300; at('pointerup', 300, 0); return ms;
    });
    check('a stroke point on A4 costs under 6 ms', ms < 6, ms.toFixed(2));
    await close('paint');
  },

  // ─── Layers, selections, transforms, adjustments ────────────────────────────
  async edit() {
    const { page, close } = await session({}, 'dark');
    await page.screenshot({ path: `${out}/start-dark.png` });
    const block = (color, x, y, w, h) => Q(page, a => { const D = drawingStudio, l = D.state.active.active; D.state.active.pixels('Fill', l, { x: a[1], y: a[2], w: a[3], h: a[4] }, c => { c.fillStyle = a[0]; c.fillRect(...a.slice(1)); }); }, [color, x, y, w, h]);
    await fresh(page); await block('#cc0000', 100, 100, 200, 200);
    await page.keyboard.press('Control+Shift+N');
    check('new layer goes on top and is active', await Q(page, () => { const d = drawingStudio.state.active; return d.layers.length === 2 && d.layers[1] === d.active; }));
    await block('#0000cc', 200, 200, 300, 150);
    await page.keyboard.press('Control+Alt+g');
    check('clipping shows only what covers the layer below', near(await Q(page, () => T.px(250, 250)), [0, 0, 204, 255]) && near(await Q(page, () => T.px(400, 250)), [255, 255, 255, 255]));
    await Q(page, () => { const l = drawingStudio.state.active.active; drawingStudio.state.active.change('Layer opacity', () => { l.opacity = 0.5; }); });
    const before = await Q(page, () => [T.px(250, 250), T.px(400, 250), T.px(150, 150)]);
    await page.keyboard.press('Control+Shift+E');
    const after = await Q(page, () => [T.px(250, 250), T.px(400, 250), T.px(150, 150)]);
    check('merge down keeps the look', before.every((p, i) => near(p, after[i], 2)) && await Q(page, () => drawingStudio.state.active.layers.length) === 1, JSON.stringify([before, after]));
    await page.keyboard.press('Control+z'); check('undo brings both layers back', await Q(page, () => drawingStudio.state.active.layers.length) === 2);
    await Q(page, () => drawingStudio.actions.mergeVisible());
    check('merge visible keeps the look', near(await Q(page, () => T.px(250, 250)), before[0], 2));
    // Merging onto a faded layer, and what cannot be merged without changing the look
    await fresh(page); await block('#0000cc', 100, 100, 200, 200);
    await Q(page, () => { const D = drawingStudio, d = D.state.active; d.active.opacity = 0.5; D.actions.addLayer(); d.invalidate(); });
    await block('#cc0000', 200, 100, 200, 200);
    const pts = () => Q(page, () => [T.px(150, 200), T.px(250, 200), T.px(350, 200)]), faded = await pts();
    await Q(page, () => drawingStudio.actions.mergeDown());
    check('merging onto a half-transparent layer keeps the look', (await pts()).every((p, i) => near(p, faded[i], 2)) && await Q(page, () => drawingStudio.state.active.layers.length) === 1, JSON.stringify([faded, await pts()]));
    await Q(page, () => { const D = drawingStudio; D.actions.addLayer(); D.state.active.layers[0].visible = false; D.actions.mergeDown(); });
    check('a hidden layer below is not merged', await Q(page, () => drawingStudio.state.active.layers.length) === 2);
    await Q(page, () => { const D = drawingStudio, d = D.state.active; d.layers[0].visible = true; d.active.clip = true; D.actions.addLayer(); d.active.clip = false; D.actions.mergeDown(); });
    check('a clipped layer below is not merged', await Q(page, () => drawingStudio.state.active.layers.length) === 3);
    await fresh(page); await block('#cc0000', 0, 0, 100, 50);
    await page.keyboard.press('Control+j'); check('duplicate', await Q(page, () => drawingStudio.state.active.layers.length) === 2);
    await Q(page, () => drawingStudio.actions.deleteLayer()); check('delete', await Q(page, () => drawingStudio.state.active.layers.length) === 1);

    // Layer list
    await Q(page, () => { drawingStudio.actions.addLayer(); drawingStudio.actions.addLayer(); });
    const names = () => Q(page, () => drawingStudio.state.active.layers.map(l => l.name).join());
    const n0 = await names(), rows = page.locator('.layer-list .layer-row'), a = await rows.nth(0).boundingBox(), c = await rows.nth(2).boundingBox();
    await page.mouse.move(a.x + 110, a.y + 20); await page.mouse.down(); await page.mouse.move(c.x + 110, c.y + 35, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(80);
    check('layers can be dragged', await names() !== n0, `${n0} -> ${await names()}`);
    await page.locator('.layer-list .layer-row').first().dblclick({ position: { x: 100, y: 20 } });
    await page.keyboard.press('Control+a'); await page.keyboard.type('Sky'); await page.keyboard.press('Enter');
    check('layers can be renamed', (await names()).includes('Sky'), await names());
    await Q(page, () => drawingStudio.actions.solo(drawingStudio.state.active.active));
    check('show only this layer', await Q(page, () => drawingStudio.state.active.layers.filter(l => l.visible).length) === 1);

    // Alpha lock and locked layers
    await fresh(page); await block('#cc0000', 100, 100, 200, 200); await page.keyboard.press('/'); await brush(page, 'round', { size: 60, hardness: 1, flow: 1 });
    await Q(page, () => drawingStudio.setColor('#00aa00')); await drag(page, [[150, 200], [400, 200]]);
    check('lock transparency', near(await Q(page, () => T.layerPx(200, 200)), [0, 170, 0, 255], 12) && (await Q(page, () => T.layerPx(350, 200)))[3] === 0);
    await page.keyboard.press('/'); await Q(page, () => { drawingStudio.state.active.active.locked = true; });
    const n = await Q(page, () => T.steps().length); await drag(page, [[300, 300], [400, 300]]);
    check('a locked layer cannot be painted', await Q(page, () => T.steps().length) === n);

    // Selections
    await fresh(page); await page.keyboard.press('Shift+M'); await drag(page, [[100, 100], [300, 300]]);
    check('rectangle selection', near(Object.values(await Q(page, () => drawingStudio.state.active.selection?.bounds) || {}), [100, 100, 200, 200], 1), JSON.stringify(await Q(page, () => drawingStudio.state.active.selection?.bounds)));
    await brush(page, 'round', { size: 40, hardness: 1 }); await drag(page, [[50, 200], [500, 200]]);
    check('painting stays inside the selection', (await Q(page, () => T.layerPx(200, 200)))[3] > 200 && (await Q(page, () => T.layerPx(60, 200)))[3] === 0 && (await Q(page, () => T.layerPx(400, 200)))[3] === 0);
    await page.keyboard.press('Control+Shift+i'); await Q(page, () => { drawingStudio.setColor('#ff8800'); drawingStudio.actions.fillAll(); });
    check('invert selection and fill', near(await Q(page, () => T.layerPx(50, 50)), [255, 136, 0, 255]) && (await Q(page, () => T.layerPx(200, 120)))[3] === 0);
    await page.keyboard.press('Control+d'); check('deselect', await Q(page, () => !drawingStudio.state.active.selection));
    await page.keyboard.press('w'); await click(page, 200, 120);
    const wand = await Q(page, () => drawingStudio.state.active.selection?.bounds);
    check('magic wand', wand && Math.abs(wand.w - 200) < 6, JSON.stringify(wand));
    await page.keyboard.press('Delete'); await page.keyboard.press('Control+d');
    await page.keyboard.press('l'); await drag(page, [[100, 100], [300, 110], [200, 300], [100, 100]]);
    check('lasso', await Q(page, () => { const b = drawingStudio.state.active.selection?.bounds; return b && b.w > 190 && b.h > 185; }));

    // Fill
    await fresh(page); await brush(page, 'technical', { size: 8 });
    await tool(page, 'shape'); await Q(page, () => drawingStudio.setOpt('shape', 'kind', 'rect')); await drag(page, [[100, 100], [300, 300]]);
    await page.keyboard.press('g'); await Q(page, () => drawingStudio.setColor('#22aa66')); await click(page, 200, 200);
    check('fill stops at the lines', near(await Q(page, () => T.px(200, 200)), [34, 170, 102, 255]) && near(await Q(page, () => T.px(400, 200)), [255, 255, 255, 255]));
    check('no gap between fill and line', await Q(page, () => { for (let x = 100; x < 120; x++) { const p = T.px(x, 200); if (p[0] > 150 && p[1] > 200) return false; } return true; }));
    await tool(page, 'gradient'); await drag(page, [[0, 200], [599, 200]]);
    check('gradient', await Q(page, () => { const a = T.px(20, 380), b = T.px(300, 380), c = T.px(580, 380); return a[0] < b[0] && b[0] < c[0]; }));

    // Transform
    await fresh(page); await block('#cc0000', 100, 100, 100, 100);
    const h = await Q(page, () => T.hash());
    await page.keyboard.press('v'); await page.waitForTimeout(80);
    check('transform starts', await Q(page, () => !!drawingStudio.viewer.xf));
    await drag(page, [[150, 150], [350, 250]]); await page.keyboard.press('Escape');
    check('Escape cancels a transform', await Q(page, () => T.hash()) === h && await Q(page, () => T.steps().length) === 1);
    await page.keyboard.press('v'); await page.waitForTimeout(80); await drag(page, [[150, 150], [350, 250]]); await page.keyboard.press('Enter');
    check('moving', near(await Q(page, () => T.px(350, 250)), [204, 0, 0, 255]) && near(await Q(page, () => T.px(150, 150)), [255, 255, 255, 255]), JSON.stringify(await Q(page, () => drawingStudio.state.active.contentBounds(drawingStudio.state.active.active))));
    await page.keyboard.press('v'); await page.waitForTimeout(80); await drag(page, [[400, 300], [500, 400]]); await page.keyboard.press('Enter');
    const b2 = await Q(page, () => drawingStudio.state.active.contentBounds(drawingStudio.state.active.active));
    check('scaling from a corner', Math.abs(b2.w - 200) < 6 && Math.abs(b2.h - 200) < 6, JSON.stringify(b2));
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    check('undo restores everything', await Q(page, () => T.hash()) === h);

    // Copy, cut, paste, pictures
    await Q(page, () => { const D = drawingStudio; void D.actions.copy(true); }); await page.waitForTimeout(150);
    check('cut', await Q(page, () => T.ink()) === 0);
    await Q(page, () => { void drawingStudio.actions.paste(); }); await page.waitForTimeout(400); await page.keyboard.press('Enter');
    check('paste puts it back in place on a new layer', near(await Q(page, () => T.px(150, 150)), [204, 0, 0, 255]) && await Q(page, () => drawingStudio.state.active.layers.length) === 2);
    await page.keyboard.press('Control+z');
    const pasted = await Q(page, async () => {   // another picture that happens to have the same size
      const D = drawingStudio, c = document.createElement('canvas'); c.width = c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#00aa00'; x.fillRect(0, 0, 100, 100);
      await D.actions.paste(await new Promise(r => c.toBlob(r))); D.viewer.applyTransform({ leave: true });
      const p = T.px(300, 200); T.undo(); return p;
    });
    check('a different picture of the same size is pasted as itself', near(pasted, [0, 170, 0, 255]), pasted);
    await Q(page, () => { void drawingStudio.actions.paste(); }); await page.waitForTimeout(400); await page.keyboard.press('Enter');
    await page.keyboard.press('Control+z'); check('one undo removes the pasted layer', await Q(page, () => drawingStudio.state.active.layers.length) === 1);
    await Q(page, () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 300; c.getContext('2d').fillRect(0, 0, 1200, 300); drawingStudio.app.place(c, 'Pic', { fit: true }); });
    await page.keyboard.press('Control+z'); check('undo while placing removes the picture', await Q(page, () => drawingStudio.state.active.layers.length === 1 && !drawingStudio.viewer.xf));

    // Text
    await tool(page, 'text'); await click(page, 300, 200); await page.waitForSelector('.text-area'); await page.fill('.text-area', 'Hello'); await primary(page).click(); await page.waitForTimeout(250); await page.keyboard.press('Enter');
    check('text becomes a layer', await Q(page, () => drawingStudio.state.active.layers.length === 2 && T.ink() > 300));

    // Whole drawing
    await fresh(page); await block('#cc0000', 0, 0, 100, 50);
    await Q(page, () => drawingStudio.tools.rotateCanvas(1));
    check('rotate right', await Q(page, () => { const d = drawingStudio.state.active; return d.w === 400 && d.h === 600; }) && near(await Q(page, () => T.px(395, 5)), [204, 0, 0, 255]));
    await page.keyboard.press('Control+z'); check('undo a rotation', await Q(page, () => drawingStudio.state.active.w === 600) && near(await Q(page, () => T.px(5, 5)), [204, 0, 0, 255]));
    await Q(page, () => drawingStudio.tools.flipCanvas('x')); check('flip', near(await Q(page, () => T.px(595, 5)), [204, 0, 0, 255]));
    await Q(page, () => { void drawingStudio.tools.canvasSizeTool(); }); await page.waitForSelector('.dialog [name=w], .dialog input[type=number]');
    await page.locator('.dialog input[type=number]').nth(0).fill('800'); await primary(page).click(); await page.waitForTimeout(150);
    check('canvas size adds room around', await Q(page, () => drawingStudio.state.active.w === 800) && near(await Q(page, () => T.px(695, 5)), [204, 0, 0, 255]));
    await Q(page, () => { void drawingStudio.tools.imageSizeTool(); }); await page.waitForTimeout(200);
    await page.locator('.dialog input[type=number]').nth(0).fill('400'); await primary(page).click(); await page.waitForTimeout(200);
    check('image size keeps the proportions', await Q(page, () => `${drawingStudio.state.active.w}x${drawingStudio.state.active.h}`) === '400x200');
    await Q(page, () => drawingStudio.actions.trim()); check('trim', await Q(page, () => drawingStudio.state.active.w) < 60, await Q(page, () => `${drawingStudio.state.active.w}x${drawingStudio.state.active.h}`));

    // Adjustments
    await fresh(page); await block('#cc0000', 100, 100, 200, 200);
    await page.keyboard.press('Control+u'); await page.waitForTimeout(200);
    await page.locator('.dialog input[type=range]').first().fill('120'); await page.waitForTimeout(150);
    const live = await Q(page, () => T.px(200, 200)); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    check('adjustments preview live and cancel cleanly', live[1] > 150 && near(await Q(page, () => T.px(200, 200)), [204, 0, 0, 255]), live);
    await page.keyboard.press('Control+i'); check('invert colours', near(await Q(page, () => T.px(200, 200)), [51, 255, 255, 255]));
    await fresh(page, { w: 300, h: 200 });
    await Q(page, () => { const x = drawingStudio.state.active.active.ctx, g = x.createLinearGradient(0, 0, 300, 0); g.addColorStop(0, '#f5f0e0'); g.addColorStop(1, '#b8b4a8'); x.fillStyle = g; x.fillRect(0, 0, 300, 200); x.fillStyle = '#333'; x.fillRect(0, 95, 300, 5); drawingStudio.state.active.invalidate(); void drawingStudio.tools.lineArtTool(); });
    await page.waitForTimeout(300); await primary(page).click(); await page.waitForTimeout(200);
    check('line art: shaded paper goes, line stays', await Q(page, () => [10, 290].every(x => T.layerPx(x, 30)[3] < 12 && T.layerPx(x, 97)[3] > 170)), JSON.stringify(await Q(page, () => [10, 290].map(x => [T.layerPx(x, 30)[3], T.layerPx(x, 97)[3]]))));

    // Levels and curves, sharpen, changing the selection
    const slide = (i, v) => page.locator('.live-dlg input[type=range]').nth(i).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await fresh(page); await block('#646464', 100, 100, 100, 100);
    await page.keyboard.press('Control+l'); await page.waitForTimeout(250); await slide(2, 200); await page.waitForTimeout(80);
    check('levels: preview', near(await Q(page, () => T.px(150, 150)), [128, 128, 128, 255]), String(await Q(page, () => T.px(150, 150))));
    const cb = await page.locator('.live-dlg .curve-box').boundingBox();
    await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await page.mouse.down(); await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 4, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(100);
    await page.screenshot({ path: `${out}/levels.png` });
    await primary(page).click(); await page.waitForTimeout(200);
    check('levels and curve together', near(await Q(page, () => T.px(150, 150)), [192, 192, 192, 255], 6) && await Q(page, () => T.steps().length) === 2, String(await Q(page, () => T.px(150, 150))));
    await Q(page, () => { const D = drawingStudio; D.viewer.select('x', 'new', c => c.fillRect(200, 200, 100, 100)); });
    const change = async (kind, size, end = 'ok') => { await Q(page, k => { void drawingStudio.tools.selectionTool(k); }, kind); await page.waitForTimeout(200); await slide(0, size); await page.waitForTimeout(120); if (end === 'ok') await primary(page).click(); else await page.keyboard.press('Escape'); await page.waitForTimeout(200); return Q(page, () => { const s = drawingStudio.state.active.selection; return s && { ...s.bounds, mid: T.layerPx(200, 250, { canvas: s.mask })[3] }; }); };
    const g1 = await change('grow', 10), g2 = await change('shrink', 20), g3 = await change('shrink', 30, 'esc'), g4 = await change('soft', 10);
    check('selection grows', g1.x === 190 && g1.w === 120 && g1.h === 120, JSON.stringify(g1));
    check('selection shrinks; Escape keeps it', g2.x === 210 && g2.w === 80 && g3.x === 210 && g3.w === 80, JSON.stringify([g2, g3]));
    check('selection gets a soft edge', g4.x < 205 && g4.mid > 8 && g4.mid < 110, JSON.stringify(g4));
    await Q(page, () => { const D = drawingStudio; D.viewer.selectAll(); });
    const g5 = await change('shrink', 20); check('shrinking also works from the canvas edge', g5.x === 20 && g5.y === 20, JSON.stringify(g5));
    const g6 = await change('border', 10); check('border keeps a ring', g6.x === 15 && await Q(page, () => T.layerPx(300, 200, { canvas: drawingStudio.state.active.selection.mask })[3]) === 0, JSON.stringify(g6));
    await fresh(page); await block('#808080', 100, 100, 100, 100); await block('#a0a0a0', 200, 100, 100, 100);
    await Q(page, () => { void drawingStudio.tools.sharpenTool(); }); await page.waitForTimeout(300); await primary(page).click(); await page.waitForTimeout(200);
    check('sharpen raises the edge only', await Q(page, () => T.px(199, 150)[0] < 124 && T.px(200, 150)[0] > 164 && T.px(150, 150)[0] === 128), JSON.stringify(await Q(page, () => [199, 200, 150].map(x => T.px(x, 150)[0]))));

    // View
    await fresh(page); await Q(page, () => { drawingStudio.viewer.rotateView(30); drawingStudio.viewer.flipView(); }); await brush(page, 'technical', { size: 10 });
    await drag(page, [[200, 200], [300, 200]]);
    check('drawing on a turned, mirrored view lands in the right place', (await Q(page, () => T.layerPx(250, 200)))[3] > 200);
    await page.keyboard.press('Tab'); check('Tab hides the panels', !await page.locator('#sidebar').isVisible()); await page.keyboard.press('Tab');
    // Guides panel, reference, every rail tab
    for (const id of ['settings', 'guides', 'reference', 'brushes']) { await Q(page, id => drawingStudio.sidebar.show(id), id); await page.waitForTimeout(50); }
    await page.screenshot({ path: `${out}/edit-dark.png` });
    await close('edit');
  },

  // ─── Files ──────────────────────────────────────────────────────────────────
  async files() {
    const { page, close, ctx } = await session();
    const art = () => Q(page, () => {
      const D = drawingStudio, d = D.state.active, a = d.active; a.name = 'Base & <lines>'; a.ctx.fillStyle = '#2266cc'; a.ctx.fillRect(20, 20, 300, 200); a.version++;
      const l = d.makeLayer('Shade'); l.ctx.fillStyle = 'rgba(255,120,0,.6)'; l.ctx.beginPath(); l.ctx.arc(250, 200, 120, 0, 7); l.ctx.fill(); Object.assign(l, { blend: 'multiply', opacity: 0.8, clip: true }); d.insertAbove(l);
      const m = d.makeLayer('Hidden'); m.ctx.fillRect(0, 0, 50, 50); m.visible = false; d.insertAbove(m); d.savedStep = null; d.guides.symmetry = 'radial'; d.invalidate(); d.emitChange({ structure: true });
    });
    await fresh(page, { w: 600, h: 400, dpi: 300, name: 'Fox' }); await art();
    const h = await Q(page, () => T.hash());
    const ora = await download(page, () => page.keyboard.press('Control+s'), 'fox.ora');
    await page.waitForTimeout(200);
    check('saving clears the unsaved mark', await Q(page, () => !drawingStudio.state.active.dirty));
    const info = () => Q(page, () => { const d = drawingStudio.state.active; return JSON.stringify([d.w, d.h, d.dpi, d.bg, d.layers.map(l => [l.name, l.blend, l.opacity, l.clip, l.visible]), d.guides.symmetry]); });
    const i0 = await info();
    const reopen = async file => { await Q(page, async () => { for (const d of [...drawingStudio.state.docs]) await drawingStudio.closeDoc(d, { force: true }); }); const [fc] = await Promise.all([page.waitForEvent('filechooser'), Q(page, () => document.querySelector('.start-drop .btn:not(.primary)').click())]); await fc.setFiles(file); await page.waitForFunction(() => window.drawingStudio.state.active); await page.waitForTimeout(250); };
    await reopen(ora);
    check('ORA: pixels identical after reopening', await Q(page, () => T.hash()) === h);
    check('ORA: layers, resolution and guides survive', await info() === i0, await info());
    check('ORA: opened file counts as saved', await Q(page, () => !drawingStudio.state.active.dirty));
    const exp = async (fmt, name, prep) => { await page.keyboard.press('Control+e'); await page.waitForSelector('.export-dlg'); await page.click(`.export-dlg [data-fmt=${fmt}], .export-dlg label:has(input[value=${fmt}])`); await prep?.(); const f = await download(page, () => primary(page).click(), name); await page.waitForTimeout(100); return f; };
    await exp('png', 'fox.png'); await exp('jpg', 'fox.jpg'); await exp('webp', 'fox.webp');
    await exp('png', 'fox-clear.png', () => page.locator('.export-dlg input[type=checkbox]').first().check());
    await exp('zip', 'fox-layers.zip'); const psd = await exp('psd', 'fox.psd');
    fs.writeFileSync(`${out}/expected.json`, JSON.stringify(await Q(page, () => [[100, 100], [250, 150], [10, 10], [340, 200]].map(p => [p, T.px(...p)]))));
    await reopen(psd);
    check('PSD: looks the same after reopening', await Q(page, () => [T.px(100, 100), T.px(250, 150), T.px(10, 10), T.px(340, 200)]).then(p => p.every((v, i) => near(v, JSON.parse(fs.readFileSync(`${out}/expected.json`))[i][1], 3))), await info());
    check('PSD: layers survive', await Q(page, () => drawingStudio.state.active.layers.some(l => l.name === 'Shade' && l.blend === 'multiply' && l.clip)));

    // PDF through the suite's Export button
    await page.click('.ef-export'); await page.waitForTimeout(150);
    await download(page, () => page.locator('.menu .menu-item', { hasText: 'PDF' }).first().click(), 'fox.pdf');

    // Pictures
    await reopen(`${out}/fox.png`); check('PNG opens as a drawing', await Q(page, () => `${drawingStudio.state.active.w}x${drawingStudio.state.active.h}`) === '600x400' && await Q(page, () => T.hash()) === h);
    for (const [task, ok] of [['trace', d => d.layers[0].opacity === 0.4 && d.layers.length === 2 && d.active === d.layers[1]], ['color', d => d.layers[1].blend === 'multiply' && d.active === d.layers[0]]]) {
      await Q(page, async () => { for (const d of [...drawingStudio.state.docs]) await drawingStudio.closeDoc(d, { force: true }); });
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(`[data-task=${task}]`)]); await fc.setFiles(`${out}/fox.png`); await page.waitForFunction(() => window.drawingStudio.state.active?.layers.length === 2);
      check(`task: ${task}`, await Q(page, `(${ok})(drawingStudio.state.active)`));
    }
    await Q(page, async () => { await drawingStudio.openFile(new File(['no'], 'x.txt')); await drawingStudio.openFile(new File(['broken'], 'x.ora')); await drawingStudio.openFile(new File(['broken'], 'x.png', { type: 'image/png' })); });
    check('broken files are refused with a message', await page.locator('.toast').count() > 0 && await Q(page, () => drawingStudio.state.docs.length) === 1);

    // Time-lapse
    await fresh(page); await brush(page, 'inkpen'); for (let i = 0; i < 6; i++) await drag(page, [[50, 50 + i * 50], [500, 80 + i * 50]], 12);
    await Q(page, () => { void drawingStudio.tools.timelapseTool(); }); await page.waitForSelector('.lapse-stage'); await page.locator('.dialog .segmented button').first().click();
    const vid = await download(page, () => primary(page).click()); fs.renameSync(vid, `${out}/lapse${path.extname(vid)}`);
    check('time-lapse video is written', fs.statSync(`${out}/lapse${path.extname(vid)}`).size > 5000, `${path.extname(vid)} ${fs.statSync(`${out}/lapse${path.extname(vid)}`).size}`);

    // A stroke made while the file is being written keeps its safety copy
    await Q(page, async () => {
      const D = drawingStudio, d = D.state.active, saving = D.save();
      d.pixels('Fill', d.active, { x: 0, y: 0, w: 40, h: 40 }, c => c.fillRect(0, 0, 40, 40));
      await saving;
    });
    check('edits made during a save stay unsaved', await Q(page, () => drawingStudio.state.active.dirty));

    // A crash: the drawing comes back
    const h2 = await Q(page, () => T.hash());
    await page.waitForTimeout(5500);
    page.on('dialog', d => d.accept()); await page.reload(); await page.waitForSelector('.start-lost .recent');
    await page.click('.start-lost .recent'); await page.waitForFunction(() => window.drawingStudio.state.active);
    const back = await Q(page, () => { const c = drawingStudio.state.active.render(), d = drawingStudio.readPixels(c, { x: 0, y: 0, w: c.width, h: c.height }).data; let h = 2166136261; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619); return h >>> 0; });
    check('an unsaved drawing survives a reload', back === h2);
    check('and is still marked unsaved', await Q(page, () => drawingStudio.state.active.dirty));
    void ctx;
    await close('files');
  },

  // ─── Phone ──────────────────────────────────────────────────────────────────
  async phone() {
    for (const theme of ['light', 'dark']) {
      const { page, ctx, close } = await session({ ...devices['Pixel 7'] }, theme);
      const wide = () => Q(page, () => document.documentElement.scrollWidth <= innerWidth);
      check(`phone-${theme}: start fits`, await wide()); await page.screenshot({ path: `${out}/phone-${theme}-start.png` });
      await page.tap('#startNew'); await page.waitForTimeout(200);
      const cdp = await ctx.newCDPSession(page), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const swipe = async (a, b, n = 12) => { await touch('touchStart', a); for (let i = 1; i <= n; i++) await touch('touchMove', a.map((p, k) => [p[0] + (b[k][0] - p[0]) * i / n, p[1] + (b[k][1] - p[1]) * i / n])); await touch('touchEnd', []); await page.waitForTimeout(80); };
      await swipe([[100, 350]], [[300, 400]]); check(`phone-${theme}: finger draws`, await Q(page, () => T.steps().length) === 1);
      const z = await Q(page, () => drawingStudio.viewer.zoom); await swipe([[180, 350], [230, 400]], [[80, 250], [330, 500]]);
      check(`phone-${theme}: pinch zooms without painting`, await Q(page, () => drawingStudio.viewer.zoom) > z * 2 && await Q(page, () => T.steps().length) === 1);
      await swipe([[180, 350], [280, 350]], [[195, 300], [265, 400]]); check(`phone-${theme}: two fingers turn the canvas`, await Q(page, () => Math.abs(drawingStudio.viewer.view.rot)) > 0.3);
      await touch('touchStart', [[180, 400], [240, 400]]); await touch('touchEnd', []); await page.waitForTimeout(120);
      check(`phone-${theme}: two-finger tap undoes`, await Q(page, () => T.steps().length) === 0);
      await touch('touchStart', [[150, 400], [200, 400], [250, 400]]); await touch('touchEnd', []); await page.waitForTimeout(120);
      check(`phone-${theme}: three-finger tap redoes`, await Q(page, () => T.steps().length) === 1);
      await page.tap('#toolbar [data-id=sidebar]'); await page.waitForTimeout(300); await page.tap('.br-card >> nth=6'); await page.screenshot({ path: `${out}/phone-${theme}-brushes.png` });
      check(`phone-${theme}: brush picked`, await Q(page, () => drawingStudio.state.brushes.brush.id) === 'technical', await Q(page, () => drawingStudio.state.brushes.brush.id));
      if (await Q(page, () => document.body.classList.contains('side-open'))) await page.tap('#toolbar [data-id=sidebar]');
      await page.waitForTimeout(300); await page.tap('#toolbar .m-only[data-id=inspector]'); await page.waitForTimeout(300); await page.screenshot({ path: `${out}/phone-${theme}-colour.png` });
      await page.tap('#toolbar .m-only[data-id=inspector]'); await page.waitForTimeout(300);
      const bar = [];
      for (const n of ['fill', 'gradient', 'shape', 'select', 'transform']) { await tool(page, n); await page.waitForTimeout(80); const r = await page.locator('#optbar').boundingBox(); if (!r || r.x < 0 || r.x + r.width > 412.5) bar.push(n); if (n === 'transform') { const a = await page.locator('#optbar .btn.primary').boundingBox(); if (a.x + a.width > 412) bar.push('apply hidden'); } }
      check(`phone-${theme}: tool options stay on screen`, !bar.length, bar.join()); await page.screenshot({ path: `${out}/phone-${theme}-transform.png` });
      check(`phone-${theme}: nothing overflows`, await wide());
      await close(`phone-${theme}`);
    }
  },

  // ─── Languages: walk through every panel, menu and dialog ───────────────────
  async lang() {
    await Promise.all((process.env.LANGS || 'de,fr,es,cs,pl').split(',').map(async lang => {
      const { page, close } = await session({}, 'light', lang);
      await page.screenshot({ path: `${out}/lang-${lang}-start.png` });
      await page.click('#startNew'); await brush(page, 'inkpen'); await drag(page, [[300, 300], [900, 600]]);
      for (let i = 0; i < await page.locator('#menubar .menubar-item').count(); i++) {
        await page.locator('#menubar .menubar-item').nth(i).click(); await page.waitForTimeout(50);
        for (const s of await page.locator('.menu .has-sub, .menu .submenu').all()) { await s.hover().catch(() => {}); await page.waitForTimeout(220); }
        await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      }
      for (const id of ['settings', 'guides', 'reference', 'brushes']) { await Q(page, id => drawingStudio.sidebar.show(id), id); if (id === 'guides') for (const b of await page.locator('.pick-card').all()) await b.click(); await page.waitForTimeout(40); if (id !== 'brushes') await page.screenshot({ path: `${out}/lang-${lang}-${id}.png` }); }
      for (const n of ['eraser', 'smudge', 'fill', 'gradient', 'shape', 'text', 'picker', 'select', 'transform']) { await tool(page, n); await page.waitForTimeout(60); }
      await page.screenshot({ path: `${out}/lang-${lang}-app.png` });
      await tool(page, 'brush');
      for (const n of ['newDialog', 'exportTool', 'hueTool', 'brightnessTool', 'levelsTool', 'sharpenTool', 'selectionTool', 'blurTool', 'lineArtTool', 'imageSizeTool', 'canvasSizeTool', 'penTool', 'timelapseTool', 'textTool']) { await Q(page, n => { void drawingStudio.tools[n]({ x: 100, y: 100 }); }, n); await page.waitForTimeout(250); if (['exportTool', 'newDialog', 'penTool'].includes(n)) await page.screenshot({ path: `${out}/lang-${lang}-${n}.png` }); if (n === 'exportTool') for (const l of await page.locator('.export-dlg label.choice').all()) { await l.click(); await page.waitForTimeout(80); } await page.keyboard.press('Escape'); await page.waitForTimeout(180); }
      await Q(page, () => { const D = drawingStudio; for (const s of [...D.state.active.undoStack]) D.undo(); });
      const miss = await Q(page, () => window.__missingStrings?.() || []);
      if (miss.length) fs.writeFileSync(`${out}/missing-${lang}.json`, JSON.stringify(miss, null, 1));
      check(`${lang}: nothing untranslated on screen`, !miss.length, miss.slice(0, 12).join(' | '));
      await close(lang);
    }));
  },
};

const guard = async name => { try { await parts[name](); } catch (e) { check(`${name}: finished`, false, e.message.slice(0, 600)); } };
await Promise.all(sections.map(guard));
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
