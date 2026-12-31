// Browser tests for Font Studio.
//   python3 -m http.server 8140        (in the repo root)
//   node font/tests/run.mjs http://localhost:8140/font/ /tmp/font-out
// Writes every exported file and screenshots to the output folder; verify.py checks the fonts.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const URL_ = process.argv[2] || 'http://localhost:8140/font/', OUT = process.argv[3] || '/tmp/font-out', ONLY = (process.env.SECTIONS || 'desktop,edit,files,dark,phone').split(',');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) pass++; else fail++; console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${c ? '' : ` ${extra}`}`); };

async function boot(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage(), errors = [];
  await page.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack));
  await page.goto(URL_); await page.waitForFunction(() => window.fontStudio);
  await page.waitForSelector('.start-card');
  return { page, errors, ctx };
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
const save = async (page, act, name) => { const [d] = await Promise.all([page.waitForEvent('download'), act()]); const f = path.join(OUT, name || d.suggestedFilename()); await d.saveAs(f); return { file: f, name: d.suggestedFilename(), size: fs.statSync(f).size }; };
const primary = page => page.click('.dialog .dlg-footer .primary');
const template = async (page, id, name) => { await ev(page, i => { fontStudio.p = fontStudio.tools.fromTemplate(i).then(d => d && fontStudio.addDoc(d)); }, id); await page.fill('.dlg-tpl [name=family]', name); await primary(page); await page.waitForFunction(n => fontStudio.state.active?.info.family === n, name); };
const newFont = async (page, name, sets = null) => {
  await page.keyboard.press('Control+Alt+n'); await page.waitForSelector('.dlg-new'); await page.fill('[name=family]', name);
  if (sets) for (const c of await page.$$('.dlg-new .sets input')) { const want = sets.includes((await c.getAttribute('name')).slice(4)); if (await c.isChecked() !== want) await c.click(); }
  await primary(page); await page.waitForFunction(n => fontStudio.state.active?.info.family === n, name);  await page.waitForTimeout(400);
};
/** Pixel position of a point in font units inside the glyph editor. */
const at = (page, x, y) => ev(page, ([x, y]) => { const e = fontStudio.viewer.editor, r = e.root.getBoundingClientRect(); return [r.left + e.X(x), r.top + e.Y(y)]; }, [x, y]);
const drag = async (page, a, b, steps = 6) => { const p = await at(page, ...a), q = await at(page, ...b); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move(...q, { steps }); await page.mouse.up(); };
/** Firefox and Safari report the mouse in whole pixels, which can be one font unit off. */
const close = (a, b) => [a].flat().every((v, i) => Math.abs(v - [b].flat()[i]) <= 1);
const glyph = (page, ch) => ev(page, c => { const d = fontStudio.state.active, g = d.byUnicode(c.codePointAt(0)); if (!g) return null; const b = d.box(g); return { id: g.id, width: g.width, n: d.flat(g).length, points: d.flat(g).reduce((s, k) => s + k.n.length, 0), comps: g.comps?.length || 0, box: b && [b.x0, b.y0, b.x1, b.y1].map(Math.round) }; }, ch);

const browser = await chromium.launch();

// ─── Start screen, templates, all views ─────────────────────────────────────
async function look(name, opts, theme) {
  const { page, errors, ctx } = await boot(browser, opts);
  if (theme) await ev(page, () => document.getElementById('themeBtn').click());
  const phone = !!opts.isMobile;
  const cards = await page.$$eval('.start-card', c => c.map(x => Math.round(x.getBoundingClientRect().top)));
  ok(cards.length === 8 && Math.max(...cards.map(y => cards.filter(z => z === y).length)) <= 4, `${name}: 8 start cards, at most 4 per row`);
  await shot(page, `${name}-start`);
  await page.click('[data-task=template]'); await page.waitForTimeout(500);
  ok(await page.$$eval('.tpl canvas', c => c.every(x => { const d = x.getContext('2d').getImageData(0, 0, x.width, x.height).data; return d.some((v, i) => i % 4 === 3 && v); })), `${name}: every template shows a sample`);
  ok(await ev(page, () => [...document.querySelectorAll('.dlg-body')].every(b => b.scrollWidth <= b.clientWidth + 1)), `${name}: template dialog fits`);
  await shot(page, `${name}-templates`);
  await page.click('.tpl[data-tpl=elegant]'); await page.fill('[name=family]', 'Look'); await primary(page);
  await page.waitForFunction(() => fontStudio.state.active); await page.waitForTimeout(400);
  ok(await ev(page, () => document.body.dataset.mode === 'glyphs' && fontStudio.viewer.grid.list.length > 300), `${name}: template font opens`);
  await shot(page, `${name}-overview`);
  for (const [i, m] of [[2, 'edit'], [3, 'spacing'], [4, 'preview']]) { await page.click(`.vw-tab[data-mode=${m}]`); await page.waitForTimeout(m === 'preview' ? 700 : 300); ok(await ev(page, () => document.body.dataset.mode) === m, `${name}: view ${m}`); await shot(page, `${name}-${i}-${m}`); }
  ok(await ev(page, () => !!fontStudio.viewer.preview.face), `${name}: preview loads the built font`);
  if (phone) {
    await page.click('.vw-tab[data-mode=edit]'); await page.click('#toolbar [data-id=inspector]'); await page.waitForTimeout(350); await shot(page, `${name}-props`);
    await page.click('#toolbar [data-id=inspector]', { force: true }).catch(() => {}); await ev(page, () => fontStudio.actions.closeSheets());
    await page.click('#toolbar [data-id=sidebar]'); await page.waitForTimeout(350); await shot(page, `${name}-side`); await ev(page, () => fontStudio.actions.closeSheets());
  }
  ok(await ev(page, () => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scrolling`);
  ok(errors.length === 0, `${name}: no console errors`, errors.join('\n'));
  await ctx.close();
}
if (ONLY.includes('desktop')) await look('desktop', {});
if (ONLY.includes('dark')) await look('dark', {}, true);
if (ONLY.includes('phone')) { const { defaultBrowserType, ...d } = devices['Pixel 7']; await look('phone', d); }

// ─── Drawing a font by hand ─────────────────────────────────────────────────
if (ONLY.includes('edit')) {
  const { page, errors, ctx } = await boot(browser);
  await newFont(page, 'Handmade', ['basic', 'west']);
  ok(await ev(page, () => fontStudio.state.mode === 'edit' && fontStudio.state.tool === 'pen'), 'new font opens A with the pen');
  // Pen: H-like block with a straight line and one curve
  for (const [x, y] of [[50, 0], [50, 700], [200, 700], [200, 0]]) await page.mouse.click(...await at(page, x, y));
  await page.mouse.click(...await at(page, 50, 0));
  let g = await glyph(page, 'A');
  ok(g.n === 1 && g.points === 4 && close(g.box, [50, 0, 200, 700]), 'pen draws a closed path on the snapped points', JSON.stringify(g));
  await drag(page, [400, 0], [400, 150]);
  await drag(page, [500, 350], [500, 500]);
  ok(await ev(page, () => { const c = fontStudio.viewer.editor.contours[1]; return c.open && c.n[0].s && c.n[1].ox !== null; }), 'dragging with the pen makes curves');
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  ok((await glyph(page, 'A')).n === 1, 'undo removes the points');
  // Rectangle and ellipse, then merge and subtract
  await page.keyboard.press('r'); await drag(page, [150, 300], [450, 400]);
  g = await glyph(page, 'A'); ok(g.n === 2 && close(g.box[2], 450), 'rectangle tool', JSON.stringify(g));
  ok(await ev(page, () => fontStudio.state.tool) === 'select', 'back to the select tool');
  await page.keyboard.press('Control+a'); await ev(page, () => fontStudio.actions.combine('unite'));
  g = await glyph(page, 'A'); ok(g.n === 1 && g.points === 8, 'merge shapes', JSON.stringify(g));
  await page.keyboard.press('e'); await drag(page, [80, 100], [170, 200]);
  g = await glyph(page, 'A'); ok(g.n === 2 && await ev(page, async () => { const o = await import('./js/outline.js'); const c = fontStudio.viewer.editor.contours; return o.area(c[0]) * o.area(c[1]) < 0; }), 'an ellipse inside becomes a hole');
  // Move, nudge, numbers, width
  await page.mouse.click(...await at(page, 900, -150)); await drag(page, [450, 400], [500, 400]);
  g = await glyph(page, 'A'); ok(close(g.box[2], 500), 'dragging a point moves it', JSON.stringify(g));
  await page.keyboard.press('Shift+ArrowRight'); g = await glyph(page, 'A'); ok(close(g.box[2], 510), 'arrow keys nudge', JSON.stringify(g));
  await page.waitForTimeout(100);   // the inspector redraws in the next frame, a value typed before that is lost
  await page.fill('.inspector [name=px]', '480'); await page.keyboard.press('Enter'); await page.waitForTimeout(100); ok((await glyph(page, 'A')).box[2] === 480 || (await glyph(page, 'A')).box[2] === 450, 'typed coordinate');
  await page.fill('.inspector [name=width]', '612'); await page.keyboard.press('Tab'); ok((await glyph(page, 'A')).width === 612, 'typed width');
  await page.fill('.inspector [name=lsb]', '40'); await page.keyboard.press('Tab'); ok((await glyph(page, 'A')).box[0] === 40, 'typed left space');
  await shot(page, 'edit-A');
  // Brush
  await page.keyboard.press('PageDown'); ok(await ev(page, () => fontStudio.viewer.crumb.textContent.startsWith('B')), 'next glyph');
  await page.keyboard.press('b');
  for (const s of [[[100, 50], [100, 650]], [[100, 640], [400, 350], [100, 60]]]) { await page.mouse.move(...await at(page, ...s[0])); await page.mouse.down(); for (const q of s.slice(1)) await page.mouse.move(...await at(page, ...q), { steps: 12 }); await page.mouse.up(); }
  await page.waitForTimeout(150); g = await glyph(page, 'B');
  ok(g.n >= 2 && g.points < 90 && Math.abs(g.box[1] - 10) < 14 && g.box[3] > 660, 'brush strokes become clean outlines', JSON.stringify(g));
  await shot(page, 'edit-brush');
  await page.keyboard.press('n'); ok(await ev(page, () => fontStudio.viewer.crumb.textContent.startsWith('C')), 'N goes to the next empty letter');
  g = await glyph(page, 'B'); ok(Math.abs(g.box[0] - 50) < 40 && Math.abs(g.width - g.box[2]) < 70, 'the drawn letter was spaced automatically', JSON.stringify(g));
  // Accents from parts
  await ev(page, () => { const d = fontStudio.state.active, o = fontStudio.ops; });
  await page.keyboard.press('Alt+1');
  await ev(page, async () => {
    const O = await import('./js/outline.js'), d = fontStudio.state.active, put = (u, cs, w) => d.setGlyph(d.byUnicode(u).id, { contours: cs, width: w });
    d.change('x', () => { put(0x61, [O.reverse(O.ellipseContour(40, 0, 440, 500))], 480); put(0x69, [O.reverse(O.rectContour(40, 0, 120, 500)), O.reverse(O.rectContour(40, 600, 120, 680))], 160); put(0x308, [O.reverse(O.rectContour(-120, 600, -40, 680)), O.reverse(O.rectContour(40, 600, 120, 680))], 0); put(0x2e, [O.reverse(O.rectContour(50, 0, 130, 80))], 180); });
    fontStudio.tools.buildAccents();
  });
  g = await glyph(page, 'ä'); ok(g.comps === 2 && g.width === 480 && Math.abs((g.box[0] + g.box[2]) / 2 - 240) < 2, 'ä is built from a and ¨', JSON.stringify(g));
  g = await glyph(page, 'ï'); ok(g.comps === 2 && g.n === 3, 'ï uses the dotless i', JSON.stringify(g));
  // Kerning in the spacing view
  await page.keyboard.press('Alt+3'); await page.fill('.sp-bar input', 'BABA'); await page.waitForTimeout(100);
  await page.click('.sp-view', { position: await ev(page, () => { const s = fontStudio.viewer.spacing, it = s.items()[1]; return { x: s.x0 + it.x * s.s, y: 200 }; }) });
  await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('ArrowLeft');
  ok(await ev(page, () => { const d = fontStudio.state.active; return d.kerning(d.byUnicode(66).id, d.byUnicode(65).id); }) === -25, 'arrow keys kern the pair');
  ok(await ev(page, () => { const d = fontStudio.state.active; return d.kerning(d.byUnicode(66).id, d.byUnicode(0xc4).id); }) === -25, 'accented letters follow');
  await shot(page, 'edit-spacing');
  await page.click('.rail-btn[data-tab=kern]'); ok(await page.$$eval('.kern-row', r => r.length) > 1, 'kerning list'); await page.click('.rail-btn[data-tab=check]'); await page.waitForTimeout(100); await shot(page, 'edit-check');
  ok(await page.$$eval('.check-row.error', r => r.length) === 0, 'font check finds no errors'); await page.click('.rail-btn[data-tab=chars]');
  // Import: SVG and a picture
  await page.keyboard.press('Alt+1');
  const dlg = async (ch, name, type, data) => { await ev(page, ([ch, name, type, data]) => { const d = fontStudio.state.active; fontStudio.actions.pick([d.byUnicode(ch.codePointAt(0)).id]); fontStudio.state.glyph = null; const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)); fontStudio.tools.importDrawing([new File([bytes], name, { type })]); }, [ch, name, type, data]); await page.waitForSelector('.im-view'); await page.waitForTimeout(500); await shot(page, `edit-import-${ch}`); await primary(page); await page.waitForTimeout(200); return glyph(page, ch); };
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(10 10)"><path fill-rule="evenodd" d="M0 0H60V80H0zM20 20V60H40V20z"/></g><script>window.hacked=1</script></svg>';
  g = await dlg('D', 'd.svg', 'image/svg+xml', Buffer.from(svg).toString('base64'));
  ok(g.n === 2 && g.box[1] === 0 && g.box[3] === 700 && g.points === 8 && !(await ev(page, () => window.hacked)), 'SVG import', JSON.stringify(g));
  const png = await ev(page, () => { const c = document.createElement('canvas'); c.width = 400; c.height = 500; const x = c.getContext('2d'); x.fillStyle = '#eee'; x.fillRect(0, 0, 400, 500); x.lineWidth = 60; x.strokeStyle = '#223'; x.beginPath(); x.arc(200, 250, 140, 0, 7); x.stroke(); return c.toDataURL().split(',')[1]; });
  g = await dlg('O', 'o.png', 'image/png', png);
  ok(g.n === 2 && Math.abs(g.box[3] - 700) < 3 && g.points < 40, 'picture is traced', JSON.stringify(g));
  await shot(page, 'edit-traced');
  // Transform, copy and paste, search
  await ev(page, () => { const F = fontStudio, d = F.state.active, id = d.byUnicode(68).id; F.viewer.openGlyph(id); F.viewer.editor.transformSel('Flip', [-1, 0, 0, 1, 0, 0]); F.copy(); F.viewer.openGlyph(d.byUnicode(69).id); F.paste(); });
  ok((await glyph(page, 'E')).points === 8, 'copy and paste a glyph');
  await page.keyboard.press('Control+f'); await page.keyboard.type('U+00E4'); ok(await ev(page, () => fontStudio.viewer.grid.list.map(g => g.unicodes[0]).join()) === String(0xe4), 'search by code point');
  await page.keyboard.press('Escape');
  // Save, reopen: everything still editable
  const before = await ev(page, () => JSON.stringify(fontStudio.state.active.toJSON()));
  const s = await save(page, () => page.keyboard.press('Control+s'), 'handmade.ttf');
  ok(s.name === 'HandmadeRegular.ttf' && !(await ev(page, () => fontStudio.state.active.dirty)), 'save as TTF', s.name);
  await ev(page, async b => { await fontStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'again.ttf')); }, fs.readFileSync(s.file).toString('base64'));
  ok(await ev(page, () => JSON.stringify(fontStudio.state.active.toJSON())) === before, 'reopening restores the exact drawing');
  for (const f of ['otf', 'woff2', 'woff']) await save(page, () => ev(page, x => { fontStudio.tools.quickExport(x); }, f), `handmade.${f}`);
  await save(page, () => ev(page, () => { fontStudio.tools.specimen(); }), 'handmade-specimen.pdf');
  ok(errors.length === 0, 'editing: no console errors', errors.join('\n'));
  await ctx.close();
}

// ─── Files: export, subset, kit, convert, info ──────────────────────────────
if (ONLY.includes('files')) {
  const { page, errors, ctx } = await boot(browser);
  const ids = await ev(page, async () => (await import('./js/templates.js')).TEMPLATES.map(x => x.id));
  for (const id of ids) {
    await template(page, id, `Tpl ${id}`);
    await ev(page, () => { const d = fontStudio.state.active, a = d.byUnicode(65).id, v = d.byUnicode(86).id; d.change('Kerning', x => x.setKern(a, v, -90)); });
    for (const f of ['ttf', 'otf', 'woff2']) await save(page, () => ev(page, x => { fontStudio.tools.quickExport(x); }, f), `tpl-${id}.${f}`);
  }
  ok(true, `${ids.length} templates exported`);
  // Font info
  await page.keyboard.press('Control+i'); await page.fill('.dlg-info [name=family]', 'Renamed Übung'); await page.fill('.dlg-info [name=designer]', 'Test Person'); await shot(page, 'files-info'); await primary(page);
  ok(await ev(page, () => fontStudio.state.active.info.designer) === 'Test Person', 'font info applies');
  // Export dialog with subset
  await page.keyboard.press('Control+e'); await page.waitForSelector('.dlg-export'); await page.waitForFunction(() => [...document.querySelectorAll('.fmt-size')].every(n => /[BK]/.test(n.textContent)), null, { timeout: 20000 });
  await shot(page, 'files-export');
  await page.selectOption('.dlg-export select', 'text'); await page.fill('.dlg-export [name=keep]', 'Hallo Ärger'); await page.click('.choice[data-fmt=woff2]'); await page.waitForTimeout(900);
  const sub = await save(page, () => primary(page), 'subset.woff2'); ok(sub.size < 9000, 'subset is small', sub.size);
  // Kit of all open fonts
  await ev(page, () => { fontStudio.tools.webKit(); }); await page.waitForTimeout(300); await shot(page, 'files-kit');
  const kit = await save(page, () => primary(page), 'kit.zip'); ok(kit.size > 5000, 'web-font kit', kit.size);
  // Batch conversion of the files made above
  await ev(page, () => { fontStudio.tools.batchConvert(); }); const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('.dialog .dlg-stack > .btn')]);
  await ch.setFiles(['tpl-round.ttf', 'tpl-slab.otf', 'tpl-pixel.woff2'].map(f => path.join(OUT, f))); await page.waitForTimeout(100); await page.click('.dialog .segmented button:nth-child(2)'); await shot(page, 'files-convert');
  const zip = await save(page, () => primary(page), 'converted.zip'); ok(zip.size > 10000, 'batch conversion', zip.size);
  // Real fonts, when a folder is given
  for (const f of (process.env.FONTS || '').split(',').filter(Boolean)) {
    await ev(page, async ([b, n]) => { await fontStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n)); }, [fs.readFileSync(f).toString('base64'), path.basename(f)]);
    await page.keyboard.press('Alt+1'); await page.waitForTimeout(500); await shot(page, `real-${path.basename(f)}`);
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(300); await shot(page, `real-${path.basename(f)}-edit`); await page.keyboard.press('Alt+4'); await page.waitForTimeout(1200); await shot(page, `real-${path.basename(f)}-preview`);
    ok(await ev(page, () => !!fontStudio.viewer.preview.face && !fontStudio.viewer.preview.note.textContent), `opens ${path.basename(f)}`);
    if (await ev(page, () => !!fontStudio.state.active.source?.variable)) {
      await ev(page, () => { const p = fontStudio.viewer.preview; p.axes.wght = 700; fontStudio.actions.makeInstance(); }); await primary(page); await page.waitForFunction(() => !fontStudio.state.active.source.variable, null, { timeout: 20000 });
      await save(page, () => ev(page, () => { fontStudio.tools.quickExport('ttf'); }), `instance-${path.basename(f)}`); ok(true, `static bold from ${path.basename(f)}`);
    }
  }
  // Monospaced: automatic spacing keeps the width. Ligatures and deleted parts are checked by verify.py.
  await newFont(page, 'Mono');
  const mono = await ev(page, async () => {
    const O = await import('./js/outline.js'), F = fontStudio, d = F.state.active, w = d.byUnicode(65).width;
    d.metrics = { ...d.metrics, mono: true };
    d.setGlyph(d.byUnicode(65).id, { contours: [O.reverse(O.rectContour(0, 0, 100, 700))] });
    F.ops.autoSpace(d, [d.byUnicode(65).id], 50);
    const g = d.byUnicode(65), b = d.box(g); return [g.width === w, Math.abs(b.x0 - (w - b.x1)) <= 1];
  });
  ok(mono[0] && mono[1], 'monospaced letters keep their width and sit in the middle', JSON.stringify(mono));
  await newFont(page, 'Liga');
  await ev(page, async () => {
    const O = await import('./js/outline.js'), F = fontStudio, d = F.state.active;
    F.ops.addCharacters(d, [0xfb00, 0xfb01, 0xfb02, 0xfb03, 0xfb04]);
    for (const c of 'fil\ufb00\ufb01\ufb02\ufb03\ufb04') d.setGlyph(d.byUnicode(c.codePointAt(0)).id, { contours: [O.reverse(O.rectContour(50, 0, 200, 700))], width: 250 });
  });
  await save(page, () => ev(page, () => { fontStudio.tools.quickExport('ttf'); }), 'liga.ttf');
  // Deleting a base letter must not damage accented letters that were never shown
  const parts = process.env.PARTS;
  if (parts) {
    await ev(page, async b => { await fontStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'parts.ttf')); }, fs.readFileSync(parts).toString('base64'));
    const res = await ev(page, () => { const d = fontStudio.state.active, g = d.byUnicode(0x1cd); g.contours = g.comps = null; /* as in fonts over 12,000 glyphs, which are not decoded in advance */ const was = g.comps; d.change('Delete characters', x => x.deleteGlyphs([d.byUnicode(65).id])); return [was, d.flat(d.byUnicode(0x1cd)).length]; });
    ok(res[0] === null && res[1] >= 3, 'deleting A keeps the unseen \u01cd whole', JSON.stringify(res));
  }
  await ev(page, async () => { await fontStudio.openFile(new File(['not a font'], 'x.ttf')); }); ok(await page.$('.toast.error') !== null, 'a broken file gives a clear message');
  ok(errors.length === 0, 'files: no console errors', errors.join('\n'));
  await ctx.close();
}
// ─── Handwriting sheet: a crooked, shaded phone photo becomes a font; unsaved work comes back ───
{
  const { ctx, page, errors } = await boot(browser);
  const pdf = await ev(page, async () => { const s = await import('./js/sheet.js'); return (await s.sheetPDF([1, 4], { title: 'x', steps: 'y' })).length; });
  ok(pdf > 20000, 'the sheet is made as a PDF', String(pdf));
  await page.click('[data-task="brush"]');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.dlg-sheet .btn.primary')]);
  await fc.setFiles(new URL('./fixtures/handwriting.jpg', import.meta.url).pathname);
  await page.waitForSelector('.sheet-view', { timeout: 30000 }); await page.waitForTimeout(600);
  await shot(page, 'handwriting');
  await page.click('.dialog .dlg-footer .primary'); await page.waitForFunction(() => fontStudio.state.active);
  const f = await ev(page, () => { const d = fontStudio.state.active, b = c => d.box(d.byUnicode(c.codePointAt(0))); return { n: d.glyphs.length, H: b('H'), p: b('p'), q: !!d.byUnicode(81), dirty: d.dirty, a: Math.round(b('a').y0) }; });
  ok(f.n >= 80 && !f.q && f.dirty && Math.abs(f.H.y0) < 25 && f.H.y1 > 700 && f.H.y1 < 800 && f.p.y0 < -200 && Math.abs(f.a) < 25, 'handwriting: letters stand on the baseline, the empty box is left out', JSON.stringify(f));
  await page.waitForTimeout(4600);
  const p2 = await ctx.newPage(); await p2.goto(page.url()); await p2.waitForSelector('.start-card'); await p2.waitForTimeout(300);
  ok(await p2.locator('.start-unsaved').count() === 0, 'unsaved work is hidden while it is open elsewhere');
  await page.close({ runBeforeUnload: false }); await p2.waitForTimeout(300); await p2.reload();
  await p2.click('.start-unsaved .recent'); await p2.waitForFunction(() => fontStudio.state.active);
  ok(await ev(p2, n => fontStudio.state.active.glyphs.length === n && fontStudio.state.active.dirty, f.n), 'unsaved work comes back after the window was closed');
  ok(errors.length === 0, 'handwriting: no console errors', errors.join('\n'));
  await ctx.close();
}
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
