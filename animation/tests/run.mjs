// End-to-end tests for Animation Studio. Usage: node tests/run.mjs [url] [outDir]
// SECTIONS=edit,motion,frames,files,export,phone,lang picks parts. Fails on any console error or
// warning, any missing translation or any failed check. Exports go to outDir for tests/verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:8140/animation/', out = process.argv[3] || '/tmp/animation-out';
const sections = (process.env.SECTIONS || 'press,edit,motion,frames,files,export,phone,lang').split(',');
fs.mkdirSync(out, { recursive: true });
let failed = 0, passed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`); };
const browser = await chromium.launch();

async function session(opts = {}, lang = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...opts });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message} ${e.stack?.split('\n')[1] || ''}`));
  page.on('request', r => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) errors.push(`outside request: ${r.url()}`); });
  await page.goto(url);
  await page.waitForSelector('.start-card');
  await page.evaluate(() => {
    const A = window.animationStudio;
    window.D = () => A.state.active;
    window.T = {
      px: (x, y, t = D().t) => [...A.snapshot(D(), t).getContext('2d').getImageData(x, y, 1, 1).data],
      at: (x, y) => { const p = A.viewer.toScreen({ x, y }), r = A.viewer.root.getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; },
      l: () => D().active,
      /** A picture file made on the spot. */
      file: async (name, color, w = 200, h = 100) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); return new File([await new Promise(r => c.toBlob(r))], name, { type: 'image/png' }); },
      render: async (o, d = D()) => { const r = await A.exporters.render(d, { w: d.s.w, h: d.s.h, ...o }); return r; },
    };
  });
  return { ctx, page, errors, close: async tag => { const miss = await page.evaluate(() => window.__missingStrings()); check(`${tag}: nothing untranslated`, !miss.length, miss.slice(0, 12).join(' | ')); check(`${tag}: no console errors`, !errors.length, errors.slice(0, 3).join(' | ')); await ctx.close(); } };
}
const near = (a, b, d = 12) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const drag = async (page, a, b, opts = {}) => { const [p, q] = await page.evaluate(([m, n]) => [T.at(...m), T.at(...n)], [a, b]); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 }); await page.mouse.move(...q, { steps: 4 }); if (opts.hold) return; await page.mouse.up(); };
const save = async (page, name, run) => { const wait = page.waitForEvent('download', { timeout: 60000 }); await run(); const d = await wait, to = path.join(out, name || d.suggestedFilename()); await d.saveAs(to); return { to, name: d.suggestedFilename(), size: fs.statSync(to).size }; };
/** Pick files in the system dialog that `run` opens. */
const choose = async (page, run, files) => { const wait = page.waitForEvent('filechooser'); await run(); await (await wait).setFiles(files); };
const toDisk = async (page, name, expr) => { const b = await page.evaluate(expr), to = path.join(out, name); fs.writeFileSync(to, Buffer.from(b, 'base64')); return to; };
const B64 = 'const b64 = async b => { const a = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };';

// ─── Clicks at human speed ────────────────────────────────────────────────────
// A person holds the button for about 100 ms. If the element under the pointer is replaced meanwhile, the browser sends no click.
if (sections.includes('press')) {
  const { page, close } = await session();
  const press = async (x, y, rest = 60) => { await page.mouse.move(x, y, { steps: 3 }); await page.waitForTimeout(rest); await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); };
  for (const id of ['hello', 'countdown']) {
    await page.waitForSelector('.start-card'); const tile = page.locator(`.start .tp[data-template=${id}]`); await tile.scrollIntoViewIfNeeded(); const r = await tile.boundingBox();
    await press(r.x + r.width / 2, r.y + 50, 400);
    check(`a normal click opens a template (${id})`, await page.waitForFunction(() => animationStudio.state.active, null, { timeout: 3000 }).then(() => true, () => false));
    await page.goto(url);
  }
  // Every button: does the press arrive as a click? The click itself is held back, so nothing else changes.
  await page.evaluate(() => { window.arrived = null; window.hold = false; addEventListener('click', e => { if (!window.hold) return; window.arrived = e.target; e.stopImmediatePropagation(); e.preventDefault(); }, true); });
  const sweep = async (root, before = null) => {
    const lost = [], n = await page.locator(`${root} button:visible`).count();
    for (let i = 0; i < n; i++) {
      const b = page.locator(`${root} button:visible`).nth(i); if (await b.isDisabled().catch(() => true)) continue;
      await b.scrollIntoViewIfNeeded().catch(() => {}); if (before) await before(i);
      const r = await b.boundingBox(); if (!r) continue;
      await page.evaluate(() => { window.arrived = null; window.hold = true; });
      await press(r.x + r.width / 2, r.y + r.height / 2, 20);
      if (!await page.evaluate(() => !!window.arrived)) lost.push(await b.evaluate(x => x.getAttribute('aria-label') || x.innerText || x.className).catch(() => `#${i}`));
      await page.evaluate(() => { window.hold = false; }); if (before) await page.waitForTimeout(120); // panels redraw shortly after the release
    }
    return { n, lost };
  };
  const report = (name, { n, lost }) => check(`${name}: every press is a click`, n > 0 && !lost.length, lost.length ? lost : n);
  report('start screen', await sweep('#start'));
  await page.evaluate(async () => { const { TEMPLATES } = await import('./js/templates.js'); animationStudio.actions.useTemplate(TEMPLATES.find(x => x.id === 'title')); const d = animationStudio.state.active; d.select(d.s.layers.at(-1).id); });
  for (const tab of ['add', 'move', 'templates']) { await page.evaluate(x => animationStudio.sidebar.show(x), tab); report(`panel "${tab}" while playing`, await sweep('#sidePanel')); }
  await page.evaluate(() => { animationStudio.sidebar.show('add'); if (!animationStudio.state.playing) animationStudio.viewer.play(0); });
  report('toolbar while playing', await sweep('#toolbar')); report('timeline while playing', await sweep('#dock')); report('properties while playing', await sweep('#inspector'));
  // Leaving a changed field redraws the panels just when the next button goes down
  await page.evaluate(() => animationStudio.viewer.stop());
  const edit = async i => { const f = page.locator('#inspector input[type=number]:visible').first(); await f.scrollIntoViewIfNeeded(); await f.fill(String(60 + i % 20)); };
  report('properties after changing a field', await sweep('#inspector', async i => { await edit(i); await page.locator('#inspector button:visible').nth(i).scrollIntoViewIfNeeded(); }));
  report('timeline after changing a field', await sweep('#dock', edit)); report('toolbar after changing a field', await sweep('#toolbar', edit));
  const l = () => page.evaluate(() => { const q = animationStudio.state.active.active; return [q.size, q.bold]; }), [, bold] = await l();
  await page.evaluate(() => { window.hold = false; }); await edit(17); const r = await page.locator('#inspector button[aria-label="Bold"]').boundingBox(); await press(r.x + r.width / 2, r.y + r.height / 2); await page.waitForTimeout(200);
  check('change the size, then click Bold: both count', JSON.stringify(await l()) === JSON.stringify([77, !bold]) && await page.locator('#inspector button[aria-label="Bold"]').getAttribute('aria-pressed') === String(!bold), await l());
  // Two quick clicks: the redraw after the first one must not swallow the second
  await edit(3); const [b1, b2] = await Promise.all(['Bold', 'Italic'].map(n => page.locator(`#inspector button[aria-label="${n}"]`).boundingBox())), was = await page.evaluate(() => { const q = animationStudio.state.active.active; return [!!q.bold, !!q.italic]; });
  await press(b1.x + 8, b1.y + 8); await page.mouse.move(b2.x + 8, b2.y + 8); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(200);
  check('two quick clicks both count', await page.evaluate(([b, i]) => { const q = animationStudio.state.active.active; return !!q.bold === !b && !!q.italic === !i; }, was));
  await close('press');
}

// ─── Selecting, moving, text, undo ────────────────────────────────────────────
if (sections.includes('edit')) {
  const { page, close } = await session();
  await page.click('#startNew');
  check('new animation is 1080 × 1080, 3 s, saved', await page.evaluate(() => D().s.w === 1080 && D().s.dur === 3000 && !D().dirty));
  await page.click('.sp-shape[aria-label=Rectangle]');
  check('shape is added and selected', await page.evaluate(() => T.l()?.shape === 'rect' && D().dirty));
  const p0 = await page.evaluate(() => T.l().pos);
  await drag(page, p0, [p0[0] + 200, p0[1] - 100]);
  check('dragging moves the layer', await page.evaluate(p => Math.abs(T.l().pos[0] - p[0] - 200) < 6 && Math.abs(T.l().pos[1] - p[1] + 100) < 6, p0), await page.evaluate(() => T.l().pos));
  check('one drag is one undo step', await page.evaluate(() => D().undoStack.length) === 2);
  const h = await page.evaluate(() => { const v = animationStudio.viewer, q = v.handles(T.l()).list.se, r = v.root.getBoundingClientRect(); return [q.x + r.left, q.y + r.top, T.l().w, v.view.z]; });
  await page.mouse.move(h[0], h[1]); await page.mouse.down(); await page.mouse.move(h[0] + 30, h[1] + 30, { steps: 5 }); await page.mouse.up();
  check('corner handle resizes', await page.evaluate(([, , w, z]) => Math.abs(T.l().w - w - 30 / z) < 6, h), await page.evaluate(() => T.l().w));
  const rot = await page.evaluate(() => { const v = animationStudio.viewer, q = v.handles(T.l()).list.rot, r = v.root.getBoundingClientRect(), m = T.at(...T.l().pos); return [q.x + r.left, q.y + r.top, ...m]; });
  await page.mouse.move(rot[0], rot[1]); await page.mouse.down(); await page.mouse.move(rot[2] + 100, rot[3], { steps: 6 }); await page.mouse.up();
  check('rotate handle turns by 90°', await page.evaluate(() => T.l().rot) === 90);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  check('undo brings size and angle back', await page.evaluate(w => T.l().rot === 0 && Math.abs(T.l().w - w) < 1, h[2]));
  await page.keyboard.press('Control+y');
  check('redo works', await page.evaluate(w => T.l().w > w + 10, h[2]));
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+d');
  check('duplicate', await page.evaluate(() => D().s.layers.length) === 2);
  await page.keyboard.press('Delete');
  check('delete', await page.evaluate(() => D().s.layers.length) === 1);
  await page.keyboard.press('t');
  await page.waitForSelector('.av-text');
  await page.keyboard.press('Control+a'); await page.keyboard.type('Hallo Welt'); await page.keyboard.press('Escape');
  check('typing on the canvas', await page.evaluate(() => T.l()?.text) === 'Hallo Welt');
  check('typing did not trigger shortcuts', await page.evaluate(() => D().s.layers.length) === 2);
  await page.locator('.inspector textarea').fill('Zwei\nZeilen');
  check('editing in the panel', await page.evaluate(() => T.l().text) === 'Zwei\nZeilen');
  await page.keyboard.press('Escape');
  await page.click('.viewer', { position: { x: 5, y: 5 } });
  await page.waitForSelector('.inspector >> text=Pictures per second');
  await page.click('.insp-sec:has-text("Background") .sw[data-v="#ef4444"]');
  check('background colour', near(await page.evaluate(() => T.px(3, 3)), [239, 68, 68, 255], 2));
  await page.click('.insp-sec:has-text("Background") .sw.none');
  check('transparent background', (await page.evaluate(() => T.px(3, 3)))[3] === 0);
  // Copy and paste, order, align, arrange
  await page.focus('#viewer'); await page.keyboard.press('Control+a');
  check('select all', await page.evaluate(() => D().sel.length) === 2);
  await page.evaluate(() => { animationStudio.copyLayers(); animationStudio.pasteLayers(); });
  check('copy and paste layers', await page.evaluate(() => D().s.layers.length === 4 && new Set(D().s.layers.map(l => l.id)).size === 4));
  await page.evaluate(() => { D().select(D().s.layers[0].id); animationStudio.ops.reorder(D(), 99); animationStudio.ops.align(D(), 'left'); });
  check('to front and align left', await page.evaluate(() => { const l = D().s.layers.at(-1); return l.id === D().sel[0] && Math.abs(l.pos[0] - l.w / 2) < 1; }));
  // Whole project
  await page.evaluate(() => { animationStudio.ops.rotateAll(D(), 1); animationStudio.ops.flipAll(D(), 'x'); animationStudio.ops.setSize(D(), 540, 270); });
  check('rotate, flip and size', await page.evaluate(() => D().s.w === 540 && D().s.h === 270));
  void page.evaluate(() => { void animationStudio.actions.cropTool(); });
  await page.waitForSelector('.cr-stage'); await page.click('.dialog .segmented button:has-text("1:1")'); await page.click('.dlg-footer .primary');
  check('crop to a square', await page.evaluate(() => `${D().s.w}x${D().s.h}`) === '270x270');
  void page.evaluate(() => { void animationStudio.actions.sizeTool(); });
  await page.waitForSelector('.size-row'); await page.fill('.size-row input >> nth=0', '512');
  check('proportions stay', await page.inputValue('.size-row input >> nth=1') === '512'); await page.click('.dlg-footer .primary');
  check('size dialog', await page.evaluate(() => D().s.w) === 512);
  void page.evaluate(() => { void animationStudio.tools.newDialog(); });
  await page.click('.size-card:has-text("Sticker")'); await page.click('.dlg-footer .primary');
  check('new from size card', await page.evaluate(() => D().s.w === 512 && D().s.bg === null && animationStudio.state.docs.length === 2));
  for (const m of ['File', 'Edit', 'View', 'Layer', 'Frames', 'Help']) { await page.click(`#menubar >> text=${m}`); check(`menu ${m}`, await page.locator('.menu .menu-item').count() > 3); await page.keyboard.press('Escape'); }
  for (const f of ['Keyboard shortcuts', 'How movement works', 'About Animation Studio']) { await page.click('#menubar >> text=Help'); await page.click(`.menu >> text=${f}`); await page.waitForSelector('.dialog'); await page.keyboard.press('Escape'); await page.waitForSelector('.dialog', { state: 'detached' }); }
  await close('edit');
}

// ─── Movements, keyframes, timeline ───────────────────────────────────────────
if (sections.includes('motion')) {
  const { page, close } = await session();
  await page.click('#startNew');
  await page.click('.sp-shape[aria-label=Rectangle]');
  await page.click('.rail-btn[aria-label=Movements]');
  await page.click('.mv:has-text("From the left")');
  check('movement in', await page.evaluate(() => T.l().anim.in?.id) === 'flyLeft');
  await page.waitForTimeout(200);
  check('the movement is shown at once', await page.evaluate(() => animationStudio.state.playing));
  await page.evaluate(() => { animationStudio.viewer.stop(); D().seek(0); });
  check('starts outside, ends in place', await page.evaluate(() => T.px(540, 540, 0)[0] === 255 && T.px(540, 540, 0)[2] === 255 && T.px(540, 540, 1500)[2] < 40));
  await page.click('.segmented >> text=While visible'); await page.click('.mv:has-text("Spin")');
  check('movement while visible', await page.evaluate(() => T.l().anim.loop?.id) === 'spin');
  // Seamless loop: the picture just before the end is close to the start of the next round
  check('every loop is seamless', await page.evaluate(async () => {
    const { LOOP, modsAt } = await import('./js/anim.js'), l = structuredClone(T.l()); l.anim.in = null; const bad = [];
    for (const [id, d] of Object.entries(LOOP)) { l.anim.loop = { id, period: d.period * 1.13, amt: 1 }; const a = modsAt(l, l.start, D().s), b = modsAt(l, l.end - 0.001, D().s); for (const k of ['dx', 'dy', 'rot', 's', 'op']) { const x = +(a[k] ?? 0), y = +(b[k] ?? 0), diff = Math.abs(x - y) % 360; if (Math.min(diff, 360 - diff) > 1.5 && !(id === 'blink')) bad.push(`${id}.${k} ${x}/${y}`); } }
    return bad.join();
  }) === '', await page.evaluate(() => ''));
  await page.click('.mv:has-text("None")');
  // Recording movement
  await page.evaluate(() => { animationStudio.viewer.stop(); T.l().anim.in = null; D().seek(0); });
  await page.click('.dk-rec');
  await page.evaluate(() => D().seek(1000));
  await drag(page, [540, 540], [840, 540]);
  check('recording stores keyframes', await page.evaluate(() => T.l().keys.pos?.map(k => Math.round(k.t)).join()) === '0,1000');
  check('between keyframes the layer is on its way', await page.evaluate(() => { const x = animationStudio.valueAt(T.l(), 'pos', 500)[0]; return x > 600 && x < 790; }));
  check('keyframe rows show in the timeline', await page.locator('.tl-key').count() === 2);
  await page.click('.dk-rec');
  const k = await page.locator('.tl-key').nth(1).boundingBox();
  await page.mouse.move(k.x + 8, k.y + 8); await page.mouse.down(); await page.mouse.move(k.x + 108, k.y + 8, { steps: 5 }); await page.mouse.up();
  check('dragging a keyframe', await page.evaluate(() => T.l().keys.pos[1].t > 1200), await page.evaluate(() => T.l().keys.pos[1].t));
  await page.click('.insp-sec:has(h3:text-is("Keyframes")) >> text=Delete keyframe');
  check('delete a keyframe', await page.evaluate(() => (T.l().keys.pos || []).length) === 1);
  await page.click('.insp-sec:has(h3:text-is("Position and look")) .kf >> nth=3');
  check('diamond sets a keyframe', await page.evaluate(() => (T.l().keys.opacity || []).length) === 1);
  await page.waitForTimeout(150);
  // Trimming and moving in the timeline
  const bar = await page.locator('.tl-bar').first().boundingBox();
  await page.mouse.move(bar.x + bar.width - 3, bar.y + 10); await page.mouse.down(); await page.mouse.move(bar.x + bar.width / 2, bar.y + 10, { steps: 5 }); await page.mouse.up();
  check('trim the end', await page.evaluate(() => Math.abs(T.l().end - 1500) < 80), await page.evaluate(() => T.l().end));
  await page.mouse.move(bar.x + 60, bar.y + 10); await page.mouse.down(); await page.mouse.move(bar.x + 60 + bar.width / 4, bar.y + 10, { steps: 5 }); await page.mouse.up();
  check('move in time', await page.evaluate(() => Math.abs(T.l().start - 750) < 80 && Math.abs(T.l().end - T.l().start - 1500) < 80), await page.evaluate(() => [T.l().start, T.l().end]));
  check('hidden before its start', await page.evaluate(() => T.px(540, 540, 100)[2]) === 255);
  await page.focus('#viewer'); await page.evaluate(() => D().seek(1400)); await page.keyboard.press('s');
  check('split', await page.evaluate(() => D().s.layers.length === 2 && D().s.layers[0].end === D().s.layers[1].start));
  // Playing with the space bar
  await page.keyboard.press('Home'); await page.keyboard.press('Space'); await page.waitForTimeout(400);
  check('space plays', await page.evaluate(() => animationStudio.state.playing && D().t > 0)); await page.keyboard.press('Space');
  check('space stops', !(await page.evaluate(() => animationStudio.state.playing)));
  await page.keyboard.press('Control+a');
  void page.evaluate(() => { void animationStudio.actions.stagger(); }); await page.fill('.dialog input', '0.3'); await page.click('.dlg-footer .primary');
  check('one after the other', await page.evaluate(() => { const [a, b] = D().s.layers; return Math.round(b.start - a.start); }) === 300);
  await page.evaluate(() => animationStudio.ops.setDuration(D(), 1500, true));
  check('twice as fast', await page.evaluate(() => D().s.dur) === 1500);
  // Every movement and template draws without an error
  check('all movements draw', await page.evaluate(async () => {
    const { ENTER, LOOP, fits } = await import('./js/anim.js'), { textLayer, shapeLayer } = await import('./js/doc.js'); let n = 0;
    for (const [defs, way] of [[ENTER, 'in'], [ENTER, 'out'], [LOOP, 'loop']]) for (const [id, d] of Object.entries(defs)) for (const make of [s => textLayer(s, { text: 'Ab 👍 c' }), s => shapeLayer(s, 'star')]) {
      const doc = new (D().constructor)({ w: 100, h: 100 }), l = make(doc.s); if (!fits(d, l)) continue; l.anim[way] = way === 'loop' ? { id, period: 900, amt: 1 } : { id, dur: 800 }; doc.s.layers.push(l);
      for (const t of [0, 200, 1500, 2700, 2999]) animationStudio.snapshot(doc, t); n++;
    } return n;
  }) > 40);
  check('templates: moving, looping, not empty', await page.evaluate(async () => {
    const { TEMPLATES } = await import('./js/templates.js'), bad = [];
    for (const q of TEMPLATES) { const d = q.build(), px = t => animationStudio.snapshot(d, t, 100 / d.s.w).getContext('2d').getImageData(0, 0, 100, Math.floor(d.s.h * 100 / d.s.w)).data, a = px(d.s.dur * 0.5), b = px(d.s.dur * 0.04); let diff = 0, ink = 0; for (let i = 0; i < a.length; i++) { diff += Math.abs(a[i] - b[i]); ink += a[i]; } if (!diff || !ink || !d.smooth) bad.push(q.id); }
    return bad.join() || TEMPLATES.length;
  }) === 12);
  await close('motion');
}

// ─── Frame by frame ───────────────────────────────────────────────────────────
if (sections.includes('frames')) {
  const { page, close } = await session();
  await page.click('[data-task=draw]');
  await drag(page, [100, 100], [300, 100]);
  check('drawing on the first frame', (await page.evaluate(() => T.px(200, 100)))[0] < 80);
  await page.keyboard.press('n');
  check('a new frame is empty', (await page.evaluate(() => T.px(200, 100)))[0] === 255 && await page.evaluate(() => D().strip.frames.length) === 2);
  check('the frame before shines through', await page.evaluate(async () => { animationStudio.viewer.drawNow(); const [x, y] = T.at(200, 100), v = animationStudio.viewer, r = v.root.getBoundingClientRect(), d = v.ctx.getImageData((x - r.left) * v.dpr, (y - r.top) * v.dpr, 1, 1).data; return d[0] > d[2] + 15; }));
  await drag(page, [100, 200], [300, 200]);
  await page.evaluate(() => animationStudio.setTool('fill'));
  const [fx, fy] = await page.evaluate(() => T.at(600, 500)); await page.mouse.click(fx, fy);
  check('fill area', (await page.evaluate(() => T.px(700, 550)))[0] < 80);
  await page.keyboard.press('Control+z');
  check('undo the fill', (await page.evaluate(() => T.px(700, 550)))[0] === 255);
  await page.keyboard.press('e'); await drag(page, [180, 200], [220, 200]);
  check('eraser', (await page.evaluate(() => T.px(200, 200)))[0] === 255 && (await page.evaluate(() => T.px(120, 200)))[0] < 80);
  await page.keyboard.press('Control+d');
  check('duplicate frame', await page.evaluate(() => { const f = D().strip.frames; return f.length === 3 && f[1].asset === f[2].asset && f[1].id !== f[2].id; }));
  check('the length follows the frames', await page.evaluate(() => D().s.dur) === 360);
  await page.locator('.fr').first().click(); await page.locator('.fr').nth(1).click({ modifiers: ['Shift'] });
  check('choosing several frames', await page.locator('.fr.chosen').count() === 2);
  void page.evaluate(() => { void animationStudio.actions.frameDelay(); }); await page.fill('.dialog input[type=number]', '0.5'); await page.click('.dlg-footer .primary');
  check('duration for two frames', await page.evaluate(() => D().strip.frames.map(f => f.delay).join()) === '500,500,120');
  check('splitting repeated frames keeps the cycle', await page.evaluate(async () => {
    const { AnimDoc } = await import('./js/doc.js'), { framesLayer } = await import('./js/formats.js'), { split } = await import('./js/ops.js'), { frameAt } = await import('./js/render.js');
    const run = (at, once) => {
      const d = new AnimDoc({ name: 'x', w: 10, h: 10 }), l = framesLayer(d.s, () => 0, [1, 2, 3, 4].map(() => ({ delay: 100 })), 10, 10, { once });
      l.frames.forEach((f, i) => { f.asset = i; }); d.s.dur = l.end = 1200; d.s.layers.push(l); d.sel = [l.id]; d.t = at;
      const shown = () => Array.from({ length: 60 }, (_, k) => { const t = k * 20 + 5, q = d.s.layers.find(x => t >= x.start && t < x.end); return q.frames[frameAt(q, t - q.start)].asset; }).join('');
      const was = shown(); split(d); return d.s.layers.length === 2 && shown() === was;
    };
    return [150, 200, 550, 800].every(t => run(t, false)) && [150, 700].every(t => run(t, true));
  }));
  await page.click('.dk-head [aria-label="Boomerang: play forwards and back"]');
  check('boomerang', await page.evaluate(() => D().strip.frames.length === 4 && D().s.dur === 1620));
  await page.locator('.fr').nth(3).click(); await page.keyboard.press('Delete');
  check('delete a frame', await page.evaluate(() => D().strip.frames.length) === 3);
  await page.waitForFunction(() => document.querySelectorAll('.fr').length === 3); // the strip redraws one animation frame later
  const ids = await page.evaluate(() => D().strip.frames.map(f => f.id)), a = await page.locator('.fr').first().boundingBox(), c = await page.locator('.fr').nth(2).boundingBox();
  await page.mouse.move(a.x + 30, a.y + 30); await page.mouse.down(); await page.mouse.move(c.x + c.width - 4, c.y + 30, { steps: 8 }); await page.mouse.up();
  check('sort frames by dragging', await page.evaluate(() => D().strip.frames.map(f => f.id).join()) === [ids[1], ids[2], ids[0]].join());
  await page.evaluate(() => { D().seek(0); }); await page.keyboard.press('.');
  check('next frame with a key', await page.evaluate(() => Math.abs(D().t - D().strip.frames[0].delay) < 1), await page.evaluate(() => D().t));
  check('the frame timing is kept', await page.evaluate(() => D().times().map(f => Math.round(f.delay)).join()) === '500,120,500');
  await page.evaluate(() => { animationStudio.ops.mergeSame(D()); });
  check('remove duplicates', await page.evaluate(() => D().strip.frames.length) === 2);
  await page.evaluate(async () => { animationStudio.ops.insertPictures(D(), [await createImageBitmap(await T.file('a.png', '#00aa00'))].map(b => { const k = document.createElement('canvas'); k.width = b.width; k.height = b.height; k.getContext('2d').drawImage(b, 0, 0); return k; })); });
  check('add pictures as frames', await page.evaluate(() => D().strip.frames.length === 3 && T.px(400, 300)[1] > 150));
  await close('frames');
}

// ─── Opening and saving ───────────────────────────────────────────────────────
if (sections.includes('files')) {
  const { page, close } = await session();
  await page.click('.start .tp[data-template=title]'); await page.evaluate(() => animationStudio.viewer.stop());
  await page.evaluate(async () => { await animationStudio.openFiles([await T.file('Logo.png', '#ff0000')], [], { add: true }); });
  check('dropping a picture adds a layer', await page.evaluate(() => T.l()?.type === 'image' && T.l().name === 'Logo'));
  const before = await page.evaluate(() => JSON.stringify(D().s)), f = await save(page, 'title.anim', () => page.keyboard.press('Control+s'));
  check('saving a project', f.name.endsWith('.anim') && f.size > 500 && !(await page.evaluate(() => D().dirty)), f);
  await page.evaluate(() => animationStudio.closeDoc(D())); await page.waitForSelector('.start-card');
  await choose(page, () => page.keyboard.press('Control+o'), f.to); await page.waitForFunction(() => D()?.s.layers.length);
  check('a project opens exactly as saved', await page.evaluate(b => { const drop = s => JSON.stringify(s, (k, v) => (k === 'asset' ? 0 : v)); return drop(D().s) === drop(JSON.parse(b)) && !D().dirty; }, before));
  check('its picture is back', await page.evaluate(() => { const l = D().s.layers.find(x => x.type === 'image'); return D().asset(l.asset)?.width; }) === 200);
  check('a later transparent frame keeps the background transparent', await page.evaluate(async () => {
    const { docFromFrames } = await import('./js/formats.js'), pic = hole => { const c = document.createElement('canvas'); c.width = c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 400, 400); if (hole) x.clearRect(200, 200, 3, 3); return { canvas: c, delay: 100 }; };
    const bg = holes => docFromFrames('x', { width: 400, height: 400, frames: holes.map(pic) }, 'x').s.bg;
    return bg([0, 0, 0, 0, 1]) === null && bg([0, 0, 0, 0, 0]) === '#ffffff';
  }));
  // A GIF with own timing, made here and read back
  const gif = await toDisk(page, 'in.gif', `(async () => { ${B64} const { encodeGif } = await import('../shared/anim/index.js'); const c = document.createElement('canvas'); c.width = 120; c.height = 80; const x = c.getContext('2d'); return b64(await encodeGif({ width: 120, height: 80, loop: 3, count: 5, transparent: true, frame: async i => { x.clearRect(0, 0, 120, 80); x.fillStyle = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff'][i]; x.fillRect(i * 20, 20, 30, 40); return { canvas: c, delay: 100 + i * 50 }; } })); })()`);
  await page.evaluate(() => animationStudio.closeDoc(D())); await page.waitForSelector('.start-card');
  await choose(page, () => page.click('[data-task=gif]'), gif); await page.waitForFunction(() => D()?.strip);
  check('GIF: frames, times, loop, transparency', await page.evaluate(() => D().strip.frames.map(q => q.delay).join() === '100,150,200,250,300' && D().s.loop === 3 && D().s.bg === null && D().s.w === 120), await page.evaluate(() => [D().strip.frames.map(q => q.delay), D().s.loop, D().s.bg]));
  check('GIF: colours', near(await page.evaluate(() => T.px(30, 40, 120)), [0, 255, 0, 255], 4));
  check('GIF: frame view opens', await page.locator('.fr').count() === 5);
  await page.evaluate(() => { animationStudio.ops.addText(D(), { text: 'Hi', size: 20 }); });
  check('text over a GIF keeps the timing', await page.evaluate(() => D().times().length) === 5);
  // Pictures to an animation
  await page.evaluate(async () => { void animationStudio.openFiles([await T.file('b10.png', '#0000ff'), await T.file('b2.png', '#00ff00'), await T.file('b1.png', '#ff0000')]); });
  await page.waitForSelector('.pc'); await page.fill('.dialog input[type=number] >> nth=0', '0.4'); await page.click('.dlg-footer .primary');
  await page.waitForFunction(() => animationStudio.state.docs.length === 2);
  check('pictures: sorted by number, 0.4 s each', await page.evaluate(() => D().strip.frames.length === 3 && D().s.dur === 1200 && T.px(5, 5, 0)[0] === 255 && T.px(5, 5, 500)[1] === 255 && T.px(5, 5, 900)[2] === 255));
  await page.waitForSelector('.dialog', { state: 'detached' });
  await page.evaluate(async () => { void animationStudio.openFiles([await T.file('1.png', '#0000ff'), await T.file('2.png', '#00ff00')]); });
  await page.waitForSelector('.pc'); await page.selectOption('.dialog select >> nth=1', 'fade'); await page.click('.dlg-footer .primary'); await page.waitForFunction(() => animationStudio.state.docs.length === 3);
  check('pictures: fading over', await page.evaluate(() => { const p = T.px(5, 5, 650); return p[1] > 60 && p[1] < 230 && p[2] > 30; }), await page.evaluate(() => T.px(5, 5, 650)));
  // Video
  const webm = await toDisk(page, 'in.webm', `(async () => { ${B64} const A = animationStudio, d = new (D().constructor)({ w: 320, h: 180, dur: 2000, fps: 25, bg: '#ff0000' }), l = (await import('./js/doc.js')).shapeLayer(d.s, 'rect', { w: 320, h: 180, fill: '#0000ff', start: 1000, end: 2000 }); d.s.layers.push(l); return b64((await A.exporters.render(d, { format: 'webm', w: 320, h: 180, fps: 25, quality: 0.9 })).blob); })()`);
  await page.evaluate(() => { for (const d of [...animationStudio.state.docs]) d.savedStep = d.undoStack.at(-1); });
  while (await page.evaluate(() => !!D())) await page.evaluate(() => animationStudio.closeDoc(D()));
  await page.waitForSelector('.start-card');
  await choose(page, () => page.click('[data-task=video]'), webm);
  await page.waitForSelector('.vd-video'); await page.selectOption('.dialog select >> nth=1', '10'); await page.click('.dlg-footer .primary'); await page.waitForFunction(() => D()?.strip);
  check('video to frames', await page.evaluate(() => D().strip.frames.length === 20 && D().s.w === 320 && T.px(100, 100, 500)[0] > 200 && T.px(100, 100, 1500)[2] > 200), await page.evaluate(() => [D().strip.frames.length, D().s.w, T.px(100, 100, 500), T.px(100, 100, 1500)]));
  // Not a picture, broken file
  await page.evaluate(async () => { await animationStudio.openFiles([new File(['hello'], 'note.txt', { type: 'text/plain' })]); });
  check('a wrong file gives a message', await page.locator('.toast:has-text("note.txt")').count() === 1);
  await page.evaluate(async () => { await animationStudio.openFiles([new File(['hello'], 'bad.gif', { type: 'image/gif' })]); await animationStudio.openFiles([new File(['hello'], 'bad.anim')]); });
  check('broken files give a message', await page.locator('.toast:has-text("bad.")').count() === 2);
  // Unsaved work survives a reload
  await page.evaluate(() => { animationStudio.ops.addText(D(), { text: 'Kept' }); }); await page.waitForTimeout(5200);
  page.on('dialog', d => d.accept()); await page.reload(); await page.waitForSelector('.start-lost .recent');
  await page.click('.start-lost .recent'); await page.waitForFunction(() => animationStudio.state.active);
  check('unsaved work comes back', await page.evaluate(() => { const d = animationStudio.state.active; return d.dirty && d.s.layers.at(-1).text === 'Kept' && d.s.layers[0].frames.length === 20; }));
  await close('files');
}

// ─── Export ───────────────────────────────────────────────────────────────────
if (sections.includes('export')) {
  const { page, close } = await session();
  await page.click('.start .tp[data-template=hello]'); await page.evaluate(() => animationStudio.viewer.stop());
  await page.keyboard.press('Control+e'); await page.waitForSelector('.ex-tabs');
  const ready = () => page.waitForSelector('.dlg-footer .primary:not([disabled])', { timeout: 90000 }), tab = async id => { await page.click(`.ex-tabs [data-format=${id}]`); await page.waitForSelector('.dlg-footer .primary[disabled]'); await ready(); };
  await ready();
  const info = () => page.evaluate(() => document.querySelector('.ex-stat').innerText.replace(/\n/g, ' ')), sizes = {};
  for (const [id, ext] of [['gif', 'gif'], ['webp', 'webp'], ['apng', 'png'], ['mp4', 'mp4'], ['webm', 'webm'], ['zip', 'zip'], ['sheet', 'png']]) {
    if (id !== 'gif') await tab(id);
    const text = await info(), f = await save(page, `hello-${id}.${ext}`, () => page.click('.dlg-footer .primary'));
    sizes[id] = f.size; check(`${id}: saved`, f.size > 1000 && f.name.endsWith(`.${ext}`), `${f.name} ${f.size} · ${text}`);
    await page.waitForSelector('.dialog', { state: 'detached' });
    await page.keyboard.press('Control+e'); await page.waitForSelector('.ex-tabs'); await ready();
  }
  await tab('sticker');
  for (const id of ['whatsapp', 'telegram', 'telegramEmoji', 'discord', 'discordEmoji', 'slack']) {
    if (id !== 'whatsapp') { await page.evaluate(i => { const list = Object.keys(animationStudio.exporters.TARGETS); document.querySelectorAll('.choice input')[list.indexOf(i)].click(); }, id); await page.waitForSelector('.dlg-footer .primary[disabled]'); await ready(); }
    const kb = await page.evaluate(i => animationStudio.exporters.TARGETS[i].kb, id), ext = { webp: 'webp', webm: 'webm', apng: 'png', gif: 'gif' }[await page.evaluate(i => animationStudio.exporters.TARGETS[i].format, id)];
    const f = await save(page, `sticker-${id}.${ext}`, () => page.click('.dlg-footer .primary'));
    check(`${id}: at most ${kb} KB`, f.size <= kb * 1024, `${(f.size / 1024).toFixed(1)} KB`);
    await page.waitForSelector('.dialog', { state: 'detached' }); await page.evaluate(() => { void animationStudio.tools.exportTool('sticker'); }); await page.waitForSelector('.ex-tabs'); await ready();
  }
  await page.keyboard.press('Escape'); await page.waitForSelector('.dialog', { state: 'detached' });
  // A size limit on a heavy animation; a long one for a short sticker
  await page.evaluate(async () => { const { TEMPLATES } = await import('./js/templates.js'); animationStudio.actions.useTemplate(TEMPLATES.find(q => q.id === 'birthday')); animationStudio.viewer.stop(); });
  await page.evaluate(() => { void animationStudio.tools.exportTool('gif'); }); await page.waitForSelector('.ex-tabs'); await ready();
  await page.selectOption('.ex-side select >> nth=-1', '250'); await page.waitForSelector('.dlg-footer .primary[disabled]'); await ready();
  const small = await save(page, 'limit.gif', () => page.click('.dlg-footer .primary')); check('GIF below 250 KB', small.size <= 250 * 1024, `${(small.size / 1024).toFixed(0)} KB`);
  await page.waitForSelector('.dialog', { state: 'detached' });
  // Own frame timing, transparent, loop count
  await page.evaluate(async () => { const { docFromFrames } = animationStudio.formats, mk = c => { const k = document.createElement('canvas'); k.width = 64; k.height = 48; const x = k.getContext('2d'); x.fillStyle = c; x.fillRect(8, 8, 40, 30); return k; }; animationStudio.app.addDoc(docFromFrames('timing', { width: 64, height: 48, loop: 2, frames: [['#ff0000', 70], ['#00ff00', 330], ['#0000ff', 1000]].map(([c, delay]) => ({ canvas: mk(c), delay })) }, 'x')); });
  for (const fmt of ['gif', 'webp', 'apng']) await toDisk(page, `timing.${fmt === 'apng' ? 'png' : fmt}`, `(async () => { ${B64} return b64((await T.render({ format: '${fmt}' })).blob); })()`);
  check('exports read back with the same timing', await page.evaluate(async () => { const { decodeAnimation } = await import('../shared/anim/index.js'), bad = []; for (const f of ['gif', 'webp', 'apng']) { const a = await decodeAnimation((await T.render({ format: f })).blob); if (a.frames.map(q => q.delay).join() !== '70,330,1000' || a.loop !== 2) bad.push(`${f} ${a.frames.map(q => q.delay)} ${a.loop}`); } return bad.join() || 'ok'; }) === 'ok');
  // Shared Export button: PDF and print list
  await page.click('.titlebar >> text=Export'); check('title bar export menu', await page.locator('.menu .menu-item').count() >= 10); await page.keyboard.press('Escape');
  const pdf = await save(page, 'page.pdf', () => page.keyboard.press('Control+Alt+p')); check('Save as PDF', pdf.size > 500 && fs.readFileSync(pdf.to).subarray(0, 5).toString() === '%PDF-', pdf.size);
  const still = await save(page, 'still.png', () => page.evaluate(() => { void animationStudio.tools.saveStill(); })); check('single picture', still.size > 80);
  await close('export');
}

// ─── Phone ────────────────────────────────────────────────────────────────────
if (sections.includes('phone')) {
  const iphone = { ...devices['iPhone 13'] }; delete iphone.defaultBrowserType;
  const { page, close } = await session({ ...iphone, viewport: { width: 390, height: 664 } });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#exportBtn, .titlebar-right')?.getBoundingClientRect().right <= innerWidth + 1);
  check('start fits', await fits());
  await page.tap('.start .tp[data-template=hello]'); await page.waitForTimeout(300); await page.evaluate(() => { animationStudio.viewer.stop(); D().seek(1200); });
  check('editor fits', await fits());
  await page.tap('[data-id=sidebar]'); await page.waitForTimeout(300); await page.tap('.sp-shape[aria-label=Star]'); await page.waitForTimeout(300);
  check('adding closes the panel', await page.evaluate(() => T.l()?.shape === 'star' && !document.body.classList.contains('side-open')));
  await page.tap('[data-id=inspector]'); await page.waitForTimeout(300); check('properties open', await page.locator('.inspector .insp-title').isVisible());
  await page.evaluate(() => document.body.classList.remove('insp-open'));
  await page.evaluate(() => { void animationStudio.tools.exportTool('gif'); }); await page.waitForSelector('.dlg-footer .primary:not([disabled])', { timeout: 60000 });
  check('export dialog fits', await page.evaluate(() => { const r = document.querySelector('.dialog').getBoundingClientRect(); return r.right <= innerWidth + 1 && [...document.querySelectorAll('.dialog :is(select,button,label)')].every(n => n.getBoundingClientRect().right <= innerWidth + 1); }));
  await close('phone');
}

// ─── Languages ────────────────────────────────────────────────────────────────
if (sections.includes('lang')) for (const lang of (process.env.LANGS || 'de,fr,es,cs,pl').split(',')) {
  const { page, close } = await session({}, lang);
  await page.evaluate(async () => {
    const A = animationStudio, { TEMPLATES } = await import('./js/templates.js'), wait = ms => new Promise(r => setTimeout(r, ms)), shut = async () => { await wait(60); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('.backdrop .dlg-x, .backdrop .dlg-head button')?.click(); await wait(260); };
    for (const q of TEMPLATES) q.build();
    A.newDoc();
    for (const s of ['add', 'move', 'templates']) A.sidebar.show(s);
    for (const l of [A.ops.addText(D()), A.ops.addShape(D(), 'rect'), A.ops.addShape(D(), 'line'), A.ops.addShape(D(), 'symbol', { d: 'M0 0h9v9z' })]) { A.sidebar.show('move'); for (const w of ['in', 'loop', 'out']) { A.sidebar.way = w; A.sidebar.render(); } A.ops.each(D(), 'Shadow', q => { q.shadow = { x: 0, y: 1, blur: 3, color: '#000000' }; q.fill2 = q.fill && '#ff0000'; q.box = q.type === 'text' ? { color: '#ff0000' } : undefined; q.anim.in = { id: 'fade', dur: 500 }; q.anim.loop = { id: 'pulse', period: 900, amt: 1 }; }); A.actions.toggleKey(l, 'pos'); A.actions.toggleKey(D().active, 'pos'); await wait(60); A.actions.toggleKey(D().active, 'rot'); D().seek(500); A.actions.toggleKey(D().active, 'rot'); D().seek(0); await wait(60); }
    await A.openFiles([await T.file('x.png', '#123456')], [], { add: true }); await wait(60);
    D().select(D().s.layers.map(l => l.id)); await wait(60);
    D().select(D().s.layers[0].id); A.ops.each(D(), 'Lock', q => { q.locked = true; }); await wait(60);
    A.ops.addDrawing(D()); A.dock.show('frames'); await wait(60); A.ops.addFrame(D()); for (const q of ['brush', 'eraser', 'fill', 'select']) { A.setTool(q); await wait(40); } A.actions.mergeSame();
    for (const k of document.querySelectorAll('#menubar button')) { k.click(); await wait(30); for (const sub of document.querySelectorAll('.menu .menu-item')) sub.dispatchEvent(new PointerEvent('pointerenter')); await wait(30); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(20); }
    for (const run of [() => A.tools.newDialog(), () => A.actions.sizeTool(), () => A.actions.cropTool(), () => A.actions.stagger(), () => A.actions.frameDelay()]) { void run(); await shut(); }
    void A.tools.picturesTool([await T.file('1.png', '#fff'), await T.file('2.png', '#000')]); await wait(500); await shut();
    void A.tools.exportTool(); await wait(500); for (const f of ['webp', 'apng', 'mp4', 'webm', 'sticker', 'zip', 'sheet', 'gif']) { document.querySelector(`.ex-tabs [data-format=${f}]`).click(); await wait(120); } await wait(900); await shut();
    await A.openFiles([new File(['x'], 'a.txt'), new File(['x'], 'a.gif', { type: 'image/gif' })]);
  });
  for (const [i, n] of [[0, 'k'], [1, 'm'], [2, 'a']]) { await page.click('#menubar button >> nth=-1'); await page.click(`.menu .menu-item >> nth=${i}`); await page.waitForSelector('.dialog'); await page.keyboard.press('Escape'); await page.waitForSelector('.dialog', { state: 'detached' }); void n; }
  const tables = await page.evaluate(async l => { const m = (await import(`./js/i18n-${l}.js`)).default; return Object.keys(m).length; }, lang);
  check(`${lang}: table`, tables > 200, tables);
  // Buttons and labels are not cut off
  const cut = await page.evaluate(async () => { D().select([]); await new Promise(r => setTimeout(r, 100)); return [...document.querySelectorAll('.btn, .dk-tabs button, .quick-btn, .segmented button, .mv span')].filter(n => n.offsetWidth && n.scrollWidth > n.clientWidth + 2).map(n => n.textContent); });
  check(`${lang}: no text is cut off`, !cut.length, cut.join(' | '));
  await page.screenshot({ path: path.join(out, `ui-${lang}.png`) });
  await close(lang);
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
