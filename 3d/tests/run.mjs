// End-to-end tests for 3D Studio. Usage: node tests/run.mjs [url] [outDir]
// Every ready-made model, all tools, files in and out, phone, and every language. Fails on any console error or
// warning, missing translation or failed check. Downloads go to outDir for tests/verify.py. ONLY=desk,files runs parts.
import fs from 'node:fs';
import path from 'node:path';
const { default: pw } = await import(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs');
const { chromium, devices } = pw;
const url = process.argv[2] || 'http://localhost:8765/3d/', out = process.argv[3] || '/tmp/3d-out', only = (process.env.ONLY || '').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
let failed = 0, count = 0;
const check = (name, ok, info = '') => { count++; if (!ok) failed++; if (!ok || process.env.VERBOSE) console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`); };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function session(opts = {}, lang = 'en', query = '') {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, colorScheme: 'light', acceptDownloads: true, ...opts });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.on('filechooser', () => {});
  page.setDefaultTimeout(20000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|CONTEXT_LOST/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.stack}`));
  await page.goto(url + query);
  await page.waitForFunction(() => window.threeStudio);
  return { ctx, page, errors };
}
const near = (a, b, e = 0.02) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= e);
const info = p => p.evaluate(async () => {
  const { boxOf, sizeOfParts, volumeOf } = await import('./js/doc.js'), d = threeStudio.state.active, v = d.visible, b = boxOf(v);
  return { n: d.parts.length, units: d.units().length, sel: d.selection.size, size: sizeOfParts(v), min: b?.min, max: b?.max, vol: v.reduce((a, x) => a + volumeOf(x), 0), ok: v.every(x => x.mesh.info.ok), tri: v.reduce((a, x) => a + x.mesh.idx.length / 3, 0), names: d.parts.map(x => x.name), colors: d.parts.map(x => x.color), p: d.parts.map(x => x.p), dirty: d.dirty, name: d.name, tabs: threeStudio.state.docs.length, gens: Object.values(d.gens).map(g => g.params) };
});
const add = (p, id, params) => p.evaluate(([i, q]) => threeStudio.actions.addModel(i, q), [id, params || {}]);
const act = (p, name, ...args) => p.evaluate(([n, a]) => threeStudio.actions[n](...a), [name, args]);
const fresh = p => p.evaluate(() => { threeStudio.newProject('Test'); });
const settle = (p, ms = 120) => p.waitForTimeout(ms);
const idle = async p => { await settle(p, 60); await p.waitForFunction(() => !document.querySelector('#inspector.building, .progress-backdrop')); await settle(p, 60); };
const close = p => p.evaluate(() => { const s = threeStudio.state; for (const d of s.docs) d.dirty = false; });
async function saveDownload(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]), file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const drop = (page, files) => page.evaluateHandle(list => { const d = new DataTransfer(); for (const f of list) d.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: f.type || '' })); return d; }, files.map(f => ({ name: f.name || path.basename(f), type: f.type, b64: (f.data || fs.readFileSync(f)).toString('base64') })))
  .then(async dt => { for (const type of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent('body', type, { dataTransfer: dt }); });
const finish = async (name, { ctx, page, errors }) => { check(`${name}: no errors in the console`, !errors.length, errors.slice(0, 4).join('\n')); await close(page); await ctx.close(); };

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect x="0" y="0" width="100" height="50" rx="8" fill="#1d4ed8"/><circle cx="30" cy="25" r="15" fill="#facc15"/><path d="M60 10h30v30h-30zM68 18v14h14v-14z" fill="#ef4444" fill-rule="evenodd"/></svg>';
const PNG = p => p.evaluate(() => { const c = Object.assign(document.createElement('canvas'), { width: 120, height: 90 }), g = c.getContext('2d'), r = g.createRadialGradient(60, 45, 5, 60, 45, 60); r.addColorStop(0, '#fff'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, 120, 90); return c.toDataURL().split(',')[1]; }).then(b => Buffer.from(b, 'base64'));

const jobs = {
  // ─── Start page, tools on the plate, undo ───
  async desk() {
    const s = await session(), { page } = s;
    await page.waitForSelector('.start-card');
    check('8 start cards, 4 per row', await page.locator('.start-card').count() === 8 && await page.evaluate(() => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length) === 4);
    check('20 models on the start page', await page.locator('#start .model-card').count() === 20);
    await page.click('#start .start-models .center .btn');
    const all = await page.evaluate(async () => (await import('./js/models/index.js')).TEMPLATES.length);
    check('all models after "Show all"', all > 100 && await page.locator('#start .model-card').count() === all, all);
    await page.fill('#start input[type=search]', 'hook'); check('search finds hooks', await page.locator('#start .model-card').count() > 1);
    await page.fill('#start input[type=search]', 'zzz'); check('search finds nothing', await page.locator('#start .side-hint').count() === 1);
    await page.fill('#start input[type=search]', '');
    await page.click('#start .chip[data-cat="games"]'); check('category', await page.locator('#start .model-card').count() > 5);
    await page.click('#start .chip[data-cat="all"]');
    await page.click('#start .model-card[data-model="name-tag"]'); await page.waitForFunction(() => threeStudio.state.active?.parts.length); await idle(page);
    let i = await info(page);
    check('name tag: two parts on the plate, chosen', i.n === 2 && i.units === 1 && i.sel === 2 && Math.abs(i.min[2]) < 0.01 && i.ok, i);
    check('the project has the name of the model', i.name === 'Name tag for keys', i.name);
    const w0 = i.size[0];
    await page.fill('#inspector [data-field="text"] input', 'Maximilian'); await idle(page); await settle(page, 300);
    i = await info(page); check('a longer name makes a longer tag', i.size[0] > w0 * 1.4, [w0, i.size]);
    check('the text stays in the field', await page.inputValue('#inspector [data-field="text"] input') === 'Maximilian');
    await page.locator('#inspector [data-field="height"] input[type=number], #inspector .set-num input[type=number]').first().fill('20'); await idle(page); await settle(page, 300);
    const i2 = await info(page); check('letter height', i2.size[1] > i.size[1] * 1.3, [i.size, i2.size]);
    await page.click('#toolbar [data-id="undo"]'); await page.click('#toolbar [data-id="undo"]'); await idle(page);
    i = await info(page); check('undo brings the first tag back', Math.abs(i.size[0] - w0) < 0.05 && i.gens[0].text === 'Emma', [i.size, i.gens]);
    await page.click('#toolbar [data-id="redo"]'); i = await info(page); check('redo', i.gens[0].text === 'Maximilian');

    // Boxes with exact sizes
    await fresh(page); await add(page, 'box', { w: 20, d: 30, h: 10 }); await idle(page);
    i = await info(page); check('box 20 × 30 × 10', near(i.size, [20, 30, 10]) && Math.abs(i.vol - 6000) < 1 && i.tri === 12, i);
    const size = n => page.locator('#inspector .insp-sec', { has: page.locator('h3', { hasText: /^Size$/ }) }).locator('.geo-field input').nth(n);
    await size(0).fill('40'); await size(0).press('Enter'); await idle(page);
    i = await info(page); check('size with proportions', near(i.size, [40, 60, 20]), i.size);
    await page.locator('#inspector .check', { hasText: 'Keep proportions' }).click();
    await size(2).fill('50'); await size(2).press('Enter'); await idle(page);
    i = await info(page); check('one side only', near(i.size, [40, 60, 50]) && Math.abs(i.min[2]) < 0.01, i.size);
    await page.locator('#inspector .check', { hasText: 'Keep proportions' }).click();
    await page.click('#inspector [data-turn="X"]'); await idle(page);
    i = await info(page); check('turned by 90° and still on the plate', near(i.size, [40, 50, 60]) && Math.abs(i.min[2]) < 0.01, [i.size, i.min]);
    await act(page, 'moveTo', 0, 30); await act(page, 'moveTo', 2, 5); await idle(page);
    i = await info(page); check('placed by numbers', Math.abs((i.min[0] + i.max[0]) / 2 - 30) < 0.01 && Math.abs(i.min[2] - 5) < 0.01, [i.min, i.max]);
    await page.click('#inspector [data-act="drop"]'); await page.click('#inspector [data-act="center"]'); await idle(page);
    i = await info(page); check('back to the middle', near([i.min[0] + i.max[0], i.min[1] + i.max[1], i.min[2]], [0, 0, 0]), [i.min, i.max]);
    await page.keyboard.press('Escape'); await page.evaluate(() => { document.activeElement?.blur(); threeStudio.viewer.fit(); threeStudio.state.active.select([threeStudio.state.active.parts[0].id]); }); await settle(page, 500);
    await page.click('#viewerWrap .gl', { position: { x: 15, y: 15 } }); await settle(page);
    check('a click beside it clears the selection', (await info(page)).sel === 0);
    const mid = await page.evaluate(() => { const r = document.querySelector('.gl').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.click(...mid); await settle(page); check('a click on it selects', (await info(page)).sel === 1);
    await act(page, 'setMode', 'move'); await page.evaluate(() => threeStudio.viewer.look('top')); await settle(page, 600);
    const p0 = (await info(page)).p[0], spot = [mid[0] + 45, mid[1] + 45]; await page.mouse.move(...spot); await page.mouse.down(); await page.mouse.move(spot[0] + 40, spot[1] - 30, { steps: 5 }); await page.mouse.up(); await settle(page);
    const p1 = (await info(page)).p[0]; check('dragging moves it on the plate in whole steps', p1[0] > p0[0] && p1[1] > p0[1] && Math.abs(p1[2] - p0[2]) < 1e-6 && Number.isInteger(+(p1[0] - p0[0]).toFixed(4)), [p0, p1]);
    await page.keyboard.press('Control+z'); check('one undo takes it back', near((await info(page)).p[0], p0)); await page.evaluate(() => threeStudio.viewer.look('iso'));
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowUp'); i = await info(page);
    check('arrow keys', near([i.min[0] + i.max[0], i.min[1] + i.max[1]], [2, 20]), [i.min, i.max]);
    await page.evaluate(() => document.activeElement?.blur());
    for (const [k, m] of [['r', 'rotate'], ['s', 'scale'], ['m', 'measure'], ['f', 'flat'], ['g', 'move']]) { await page.keyboard.press(k); check(`key ${k}`, await page.evaluate(() => threeStudio.viewer.mode) === m); }
    for (const k of ['0', '2', '3', '4', '1', 'o', 'l']) await page.keyboard.press(k);
    await settle(page, 300); check('overhangs and layers on', await page.evaluate(() => document.body.classList.contains('show-over') && !document.querySelector('.layer-box').hidden));
    await page.keyboard.press('o'); await page.keyboard.press('l');
    await page.keyboard.press('Control+d'); await idle(page); i = await info(page); check('duplicate, not inside the first', i.n === 2 && await page.evaluate(async () => { const { boxOf } = await import('./js/doc.js'), [a, b] = threeStudio.state.active.parts.map(x => boxOf([x])); return [0, 1].some(k => a.max[k] <= b.min[k] + 0.01 || b.max[k] <= a.min[k] + 0.01); }), i);
    await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); await idle(page); check('copy and paste', (await info(page)).n === 3);
    await page.keyboard.press('Delete'); check('delete', (await info(page)).n === 2);
    await page.keyboard.press('Control+a'); await page.keyboard.press('Control+g'); i = await info(page); check('group', i.units === 1 && i.sel === 2, i);
    await page.keyboard.press('Control+Shift+G'); check('ungroup', (await info(page)).units === 2);
    await act(page, 'setColor', '#22c55e'); check('colour', (await info(page)).colors.every(c => c === '#22c55e'));
    await act(page, 'align', 1, 0); i = await info(page); check('align in the middle', await page.evaluate(async () => { const { boxOf } = await import('./js/doc.js'), [a, b] = threeStudio.state.active.parts.map(x => boxOf([x])); return Math.abs(a.min[1] + a.max[1] - b.min[1] - b.max[1]) < 0.01; }));
    // Every menu opens and every entry has a text
    for (const m of await page.locator('.menubar button').all()) { await m.click(); check(`menu ${await m.innerText()}`, await page.locator('.menu').count() > 0 && (await page.locator('.menu').first().innerText()).length > 20); await page.keyboard.press('Escape'); }
    for (const [x] of ['models', 'shapes', 'parts', 'check'].map(x => [x])) { await page.evaluate(q => threeStudio.sidebar.show(q), x); await settle(page, 400); await page.screenshot({ path: path.join(out, `side-${x}.png`) }); }
    check('two parts in the list', await page.evaluate(() => threeStudio.sidebar.show('parts')) === undefined && await page.locator('.part-row').count() === 2);
    await page.locator('.part-row').first().dblclick(); await page.keyboard.type('Base'); await page.keyboard.press('Enter'); check('rename', (await info(page)).names[0] === 'Base', (await info(page)).names);
    await page.locator('.part-row').nth(1).hover(); await page.locator('.part-row').nth(1).locator('.icon-btn').nth(1).click(); check('hide', await page.evaluate(() => threeStudio.state.active.visible.length) === 1);
    await act(page, 'showAll');
    await page.keyboard.press('?'); await page.waitForSelector('.shortcuts'); await page.keyboard.press('Escape');
    // Inches
    await page.evaluate(() => { threeStudio.state.active.select([threeStudio.state.active.parts[0].id]); localStorage.setItem('3dstudio.unit', '"in"'); return import('./js/store.js').then(m => m.emit('unit')); }); await settle(page, 300);
    const inchW = +(await size(0).inputValue()), sz = await page.evaluate(async () => (await import('./js/doc.js')).sizeOfParts(threeStudio.state.active.selected)[0]); check('sizes in inches', Math.abs(inchW * 25.4 - sz) < 0.05, [inchW, sz]);
    await finish('desk', s);
  },

  // ─── Repair, combine, cut, split, simplify ───
  async tools() {
    const s = await session(), { page } = s;
    await page.click('[data-task="repair"]'); await idle(page); await page.waitForSelector('.chk');
    let i = await info(page); check('the practice model is damaged', !i.ok && await page.locator('.chk.bad').count() === 1, i);
    await page.screenshot({ path: path.join(out, 'damaged.png') });
    await page.locator('.chk.bad [data-fix]').first().click(); await idle(page); await page.waitForFunction(() => threeStudio.state.active.visible.every(x => x.mesh.info.ok));
    i = await info(page); check('repaired, on the plate', i.ok && i.vol > 1000, i);
    await settle(page, 400); check('the check says so', await page.locator('.chk.bad').count() === 0 && /Repaired/.test(await page.locator('.chk.good').first().innerText()), await page.locator('.chk-list').innerText());
    // Boxes: volumes are known exactly
    const two = async () => { await fresh(page); await add(page, 'box', { w: 20, d: 20, h: 20 }); await add(page, 'box', { w: 10, d: 10, h: 30 }); await idle(page); await page.evaluate(() => { const d = threeStudio.state.active; d.change('x', x => x.update([d.parts[0].id, d.parts[1].id], () => ({ p: [0, 0, 0] }))); d.change('x', x => x.drop([d.parts[0].id])); d.change('x', x => x.drop([d.parts[1].id])); d.select([d.parts[0].id]); d.select([d.parts[0].id, d.parts[1].id]); }); };
    for (const [op, vol, h] of [['union', 9000, 30], ['subtract', 6000, 20], ['intersect', 2000, 20]]) { await two(); await act(page, 'combine', op); await idle(page); i = await info(page); check(`combine: ${op}`, i.n === 1 && Math.abs(i.vol - vol) < 1 && Math.abs(i.size[2] - h) < 0.01 && i.ok, i); }
    await page.keyboard.press('Control+z'); check('undo of combine', (await info(page)).n === 2);
    // Cut with the bar
    await fresh(page); await add(page, 'box', { w: 40, d: 40, h: 40 }); await idle(page);
    await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('c'); await page.waitForSelector('.tool-bar'); await settle(page, 200); await page.screenshot({ path: path.join(out, 'cut.png') });
    await page.locator('.tool-bar input[type=number]').first().fill('10'); await page.locator('.tool-bar .check').click(); await page.click('#cutGo'); await idle(page);
    i = await info(page); check('cut with pegs: two closed halves side by side on the plate', i.n > 2 && i.ok && Math.abs(i.min[2]) < 0.01 && i.size[2] < 40 && i.names.includes('Pin') && await page.locator('.tool-bar').count() === 0, i);
    for (const [keep, n, top] of [['under', 1, 10], ['over', 2, 40], ['both', 3, 40]]) {
      await fresh(page); await add(page, 'box', { w: 20, d: 20, h: 20 }); await add(page, 'box', { w: 20, d: 20, h: 20 }); await idle(page);
      const q = await page.evaluate(async keep => { const d = threeStudio.state.active, [a, b] = d.parts; d.change('x', x => { x.update([a.id], () => ({ p: [0, 0, 0] })); x.update([b.id], () => ({ p: [0, 0, 30] })); }); d.select([a.id, b.id]); await threeStudio.actions.cutAt({ axis: 2, at: 10, keep, pegs: false, pegSize: 5 }); return { n: d.parts.length, groups: d.units().length }; }, keep), z = (await info(page)).size[2];
      check(`cut with a part beside the plane, keep ${keep}`, q.n === n && q.groups === (keep === 'both' ? 2 : 1) && Math.abs(z - top) < 0.01, { q, z });
    }
    await fresh(page); await add(page, 'box', { w: 40, d: 40, h: 40 }); await idle(page); await act(page, 'cutAt', { axis: 0, at: -10, keep: 'both', pegs: false, pegSize: 5 }); await idle(page);
    i = await info(page); check('cut without pegs keeps the volume', i.n === 2 && Math.abs(i.vol - 64000) < 2 && i.ok, i);
    await page.evaluate(() => { const d = threeStudio.state.active; d.change('x', x => x.move([d.parts[0].id], [-100, 0, 0])); d.select(d.parts.map(p => p.id)); }); await act(page, 'combine', 'union'); await idle(page); check('joined but apart', (await info(page)).n === 1);
    await act(page, 'split'); await idle(page); i = await info(page); check('split into pieces', i.n === 2 && Math.abs(i.vol - 64000) < 2, i);
    await fresh(page); await add(page, 'ball'); await idle(page); const t0 = (await info(page)).tri; await act(page, 'simplify', 0.1); await idle(page); i = await info(page); check('simplify', i.tri < t0 * 0.7 && i.ok, [t0, i.tri]);
    await two(); await page.evaluate(() => threeStudio.sidebar.show('check')); await page.waitForFunction(() => /run into each other/.test(document.querySelector('.sv-check').innerText)); check('the print check finds models inside each other', true);
    await fresh(page); await add(page, 'cone'); await idle(page); await act(page, 'rotate', 0, 180); await act(page, 'bestSide'); await idle(page);
    check('best side: the cone stands on its base again', await page.evaluate(async () => { const d = threeStudio.state.active, { run } = threeStudio, { slim } = await import('./js/actions.js'); return (await run('hang', { parts: slim(d.visible), deg: 50 })).every(a => a < 1); }));
    await act(page, 'copies', 3, 2, 5); await idle(page); check('six copies', (await info(page)).n === 6);
    await act(page, 'arrange'); i = await info(page); check('arranged on the plate', i.min[0] >= -128.1 && i.max[0] <= 128.1, [i.min, i.max]);
    await fresh(page); await add(page, 'box', { w: 100, d: 100, h: 100 }); await idle(page); await act(page, 'scale', [4, 4, 4]); await settle(page, 400); await page.evaluate(() => threeStudio.sidebar.show('check')); await page.waitForSelector('[data-fix="fit"]'); await page.click('[data-fix="fit"]'); await idle(page);
    i = await info(page); check('scaled to fit the printer', Math.max(...i.size) <= 256.01 && i.size[0] > 200, i.size);
    await finish('tools', s);
  },

  // ─── Files out and in again ───
  async files() {
    const s = await session(), { page } = s, { page: p2 } = s;
    await add(page, 'box', { w: 20, d: 30, h: 10 }); await idle(page); await add(page, 'name-tag', { text: 'Žofie' }); await idle(page); await add(page, 'ball'); await idle(page);
    const before = await info(page); check('three models without a project open one', before.units === 3, before);
    await page.evaluate(() => { threeStudio.state.active.name = 'Mix'; });
    for (const f of ['3mf', 'stl', 'obj', 'ply', 'glb']) {
      const file = await saveDownload(page, () => page.evaluate(x => { threeStudio.tools.quickExport(x); }, f), `mix.${f}`);
      check(`${f} written`, fs.statSync(file).size > 1000);
    }
    await page.keyboard.press('Control+e'); await page.waitForSelector('.exp-kind'); await page.screenshot({ path: path.join(out, 'export.png') }); await page.click('.exp-kind[data-f="stl"]'); await page.selectOption('.dialog select', 'each');
    await saveDownload(page, () => page.click('.dlg-footer .primary'), 'each.zip'); await idle(page);
    await saveDownload(page, () => page.keyboard.press('Control+s'), 'project.3mf'); await settle(page, 300);
    check('saved: no dot on the tab', !(await info(page)).dirty && await page.locator('.tab.dirty').count() === 0);
    await p2.evaluate(() => threeStudio.tools.pictureTool().catch(() => {}) && null); await page.waitForSelector('.pic-prev canvas'); await saveDownload(page, () => page.click('.dlg-footer .primary'), 'picture.png');
    fs.writeFileSync(path.join(out, 'want.json'), JSON.stringify({ size: before.size, vol: before.vol, n: before.n }));
    for (const f of ['3mf', 'stl', 'obj', 'ply', 'glb']) {
      const tabs = (await info(page)).tabs;
      await page.evaluate(([b, n]) => threeStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n)), [fs.readFileSync(path.join(out, `mix.${f}`)).toString('base64'), `mix.${f}`]); await idle(page);
      const i = await info(page); check(`${f} opens again with the same size`, i.tabs === tabs + 1 && near(i.size, before.size, 0.1) && Math.abs(i.vol / before.vol - 1) < 0.002 && Math.abs(i.min[2]) < 0.01 && i.ok, [i, before.size, before.vol]);
      if (['3mf', 'glb'].includes(f)) check(`${f} keeps names and colours`, [...i.names].sort().join() === [...before.names].sort().join() && [...i.colors].sort().join() === [...before.colors].sort().join(), [i.names, i.colors]);
    }
    await page.evaluate(b => threeStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'project.3mf')), fs.readFileSync(path.join(out, 'project.3mf')).toString('base64')); await idle(page);
    let i = await info(page); check('own project: places, groups and settings are back', i.units === 3 && i.gens.length === 3 && i.gens.some(g => g.text === 'Žofie') && near(i.p.flat().sort(), before.p.flat().sort(), 0.001), i);
    await page.evaluate(() => { const d = threeStudio.state.active, x = d.parts.find(p => p.name && p.group); d.select([x.id]); d.select(d.parts.filter(p => p.group === x.group).map(p => p.id)); }); await settle(page, 200);
    await page.fill('#inspector [data-field="text"] input', 'Jo'); await idle(page); await settle(page, 300); check('and can still be changed', (await info(page)).gens.some(g => g.text === 'Jo') && (await info(page)).vol < before.vol);
    // Several files on one plate; a file added to the open plate
    await fresh(page); await drop(page, [path.join(out, 'mix.stl')]); await idle(page); i = await info(page); check('a dropped file joins the open plate', i.n === 1 && i.name === 'Test', i);
    await drop(page, [path.join(out, 'mix.3mf')]); await idle(page); i = await info(page); check('and another one', i.units === 4, i);
    // Files as other programs write them: a slicer's 3MF with the bodies in files of their own, text STL, glTF with the data inside
    const extra = await page.evaluate(async () => {
      const { zipSync, strToU8 } = await import('./vendor/fflate/fflate.js'), b64 = a => { let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s); };
      const V = [[0, 0, 0], [10, 0, 0], [10, 20, 0], [0, 20, 0], [0, 0, 30], [10, 0, 30], [10, 20, 30], [0, 20, 30]], F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
      const mesh = `<mesh><vertices>${V.map(v => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join('')}</vertices><triangles>${F.map(f => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('')}</triangles></mesh>`, ns = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"';
      const slicer = zipSync({ '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'), '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
        '3D/3dmodel.model': strToU8(`<?xml version="1.0"?><model unit="millimeter" ${ns} requiredextensions="p"><resources><object id="8" type="model"><components><component p:path="/3D/Objects/a.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/><component p:path="/3D/Objects/a.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 50 0 0"/></components></object></resources><build><item objectid="8" transform="1 0 0 0 1 0 0 0 1 128 128 0"/></build></model>`),
        '3D/Objects/a.model': strToU8(`<?xml version="1.0"?><model unit="millimeter" ${ns}><resources><object id="1" type="model">${mesh}</object></resources><build/></model>`) });
      const ascii = `solid box\n${F.map(f => `facet normal 0 0 0\n outer loop\n${f.map(i => `  vertex ${V[i].map(x => x.toExponential(6)).join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n')}\nendsolid box\n`;
      const bin = new Uint8Array(96 + 72); new Float32Array(bin.buffer, 0, 24).set(V.flatMap(v => [v[0] / 1000, v[2] / 1000, -v[1] / 1000])); new Uint16Array(bin.buffer, 96, 36).set(F.flat());
      const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Block' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: 168, uri: `data:application/octet-stream;base64,${b64(bin)}` }], bufferViews: [{ buffer: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [0, 0, -0.02], max: [0.01, 0.03, 0] }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }] };
      return { 'slicer.3mf': b64(slicer), 'text.stl': btoa(ascii), 'inside.gltf': btoa(JSON.stringify(gltf)) };
    });
    for (const [n, want] of [['slicer.3mf', [60, 20, 30]], ['text.stl', [10, 20, 30]], ['inside.gltf', [10, 20, 30]]]) {
      await page.evaluate(([b, x]) => threeStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], x)), [extra[n], n]); await idle(page); i = await info(page);
      check(`${n}: size and volume`, near(i.size, want, 0.01) && Math.abs(i.vol - (n === 'slicer.3mf' ? 12000 : 6000)) < 1 && i.ok, i);
    }
    await fresh(page); await add(page, 'box'); await idle(page);
    // A mirrored, turned and resized model stays editable after saving
    await fresh(page); await add(page, 'name-tag'); await idle(page);
    const back = await page.evaluate(async () => {
      const s = threeStudio, a = s.actions, box = d => { const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; for (const p of d.parts) for (let i = 0; i < p.mesh.pos.length; i += 3) for (let r = 0; r < 3; r++) { const v = p.m[r * 3] * p.mesh.pos[i] + p.m[r * 3 + 1] * p.mesh.pos[i + 1] + p.m[r * 3 + 2] * p.mesh.pos[i + 2] + p.p[r]; b.min[r] = Math.min(b.min[r], v); b.max[r] = Math.max(b.max[r], v); } return [...b.min, ...b.max]; };
      a.selectAll?.(); s.state.active.select(s.state.active.parts.map(p => p.id)); a.mirror(0); a.scale([1.5, 1.5, 1.5]);
      const d = s.state.active, was = { box: box(d), m: d.parts.map(p => p.m), vol: d.parts.map(p => p.mesh.info.volume) }; await s.openFile(new File([await s.tools.nativeBytes(d)], 'mirrored.3mf'));
      const e = s.state.active; return { was, now: { box: box(e), m: e.parts.map(p => p.m), vol: e.parts.map(p => p.mesh.info.volume) }, gens: Object.keys(e.gens).length, other: d !== e };
    });
    check('mirrored model: same look, still mirrored and editable', back.other && back.gens === 1 && near(back.now.box, back.was.box, 0.01) && back.now.m.every((m, i) => near(m, back.was.m[i], 1e-6) && m[0] < 0) && near(back.now.vol, back.was.vol, 1), back);
    // Broken and wrong files
    for (const [n, data] of [['bad.stl', Buffer.from('solid nothing\nendsolid')], ['bad.3mf', Buffer.from('PK nonsense')], ['bad.glb', Buffer.alloc(40)], ['note.txt', Buffer.from('hello')]]) { await page.evaluate(() => document.querySelectorAll('.toast').forEach(x => x.remove())); const n0 = (await info(page)).n; await drop(page, [{ name: n, data }]); await page.waitForSelector('.toast'); await idle(page); check(`${n}: a message and nothing changed`, (await info(page)).n === n0); }
    // Drawing and picture
    await fresh(page); await drop(page, [{ name: 'flag.svg', data: Buffer.from(SVG), type: 'image/svg+xml' }]); await page.waitForSelector('.pic-prev.svg'); await page.screenshot({ path: path.join(out, 'svg.png') }); await page.click('.dlg-footer .primary'); await idle(page);
    i = await info(page); check('drawing: three colours, 60 mm wide, closed', i.n === 3 && near([i.size[0], i.size[1]], [60, 30], 0.1) && i.ok && new Set(i.colors).size === 3, i);
    await saveDownload(page, () => page.evaluate(() => { threeStudio.tools.quickExport('3mf'); }), 'flag.3mf');
    await fresh(page); await drop(page, [{ name: 'light.png', data: await PNG(page), type: 'image/png' }]); await page.waitForFunction(() => threeStudio.state.active?.parts.length); await idle(page); i = await info(page); check('picture: a closed light picture', i.ok && i.tri > 5000, i); await page.screenshot({ path: path.join(out, 'light.png') });
    await saveDownload(page, () => page.evaluate(() => { threeStudio.tools.quickExport('stl'); }), 'light.stl');
    // PDF sheet
    await saveDownload(page, async () => { await page.click('.menubar button >> nth=0'); await page.locator('.menu button, .menu [role=menuitem]').filter({ hasText: 'PDF' }).first().click(); }, 'sheet.pdf');
    await finish('files', s);
  },

  // ─── Every ready-made model through the real worker ───
  ...Object.fromEntries([0, 1, 2].map(part => [`models${part}`, async () => {
    const s = await session(), { page } = s;
    const bad = await page.evaluate(async q => {
      const { MODELS, settings } = await import('./js/models/index.js'), out = [];
      const list = [...MODELS.values()].filter((_, i) => i % 3 === q);
      for (const m of list) try {
        const r = await threeStudio.run('build', { id: m.id, params: settings(m) }), lo = Math.min(...r.map(b => { let z = 1e9; for (let i = 2; i < b.mesh.pos.length; i += 3) z = Math.min(z, b.mesh.pos[i]); return z + (b.p?.[2] || 0); }));
        if (!r.length || (m.id !== 'broken' && !r.every(b => b.info.ok)) || Math.abs(lo) > 0.02) out.push(`${m.id} ${lo} ${r.map(b => b.info.ok)}`);
        if (!(await fetch(`templates/${m.id}.webp`)).ok) out.push(`${m.id}: no picture`);
      } catch (e) { out.push(`${m.id}: ${e.message}`); }
      return out;
    }, part);
    check(`models ${part + 1}/3: closed, on the plate, with a picture`, !bad.length, bad);
    await finish(`models${part}`, s);
  }])),

  // ─── Phone ───
  async phone() {
    const s = await session(devices['iPhone 13']), { page } = s;
    await page.waitForSelector('.start-card'); await page.screenshot({ path: path.join(out, 'phone-start.png') });
    check('nothing wider than the screen', await page.evaluate(() => document.querySelector('#start').scrollWidth <= innerWidth + 1));
    await page.tap('[data-task="text"]'); await idle(page); await settle(page, 400); await page.screenshot({ path: path.join(out, 'phone-plate.png') });
    check('one part chosen', (await info(page)).sel === 2);
    await page.tap('#toolbar [data-id="inspector"]'); await settle(page, 400); await page.screenshot({ path: path.join(out, 'phone-insp.png') });
    await page.locator('#inspector [data-field="text"] input').fill('Ida'); await idle(page); check('changed on the phone', (await info(page)).gens[0].text === 'Ida');
    await page.evaluate(() => threeStudio.actions.closeSheets()); await settle(page, 400);
    await page.tap('#toolbar [data-id="sidebar"]'); await settle(page, 500); await page.screenshot({ path: path.join(out, 'phone-side.png') });
    await page.locator('.sv-models .model-card').nth(1).tap(); await page.waitForFunction(() => threeStudio.state.active.units().length === 2, null, { timeout: 15000 }).catch(() => {}); await idle(page); check('model added from the sheet', (await info(page)).units === 2);
    await finish('phone', s);
  },

  // ─── Languages: every text translated, in both themes ───
  ...Object.fromEntries(['de', 'fr', 'es', 'cs', 'pl'].map(lang => [lang, async () => {
    const s = await session({ colorScheme: lang === 'fr' ? 'dark' : 'light' }, lang), { page } = s;
    await page.waitForSelector('.start-card'); await page.screenshot({ path: path.join(out, `start-${lang}.png`) });
    await page.click('#start .start-models .center .btn');
    // Names, settings, bodies and choices of every model
    await page.evaluate(async () => {
      const { t } = await import('./js/i18n.js'), { MODELS, CATEGORIES } = await import('./js/models/index.js'), { MESSAGES } = await import('./js/geo.js');
      for (const c of CATEGORIES) t(c[1]);
      for (const m of MODELS.values()) { t(m.name); for (const f of m.fields) { t(f.label); if (f.type === 'pick') f.options.forEach(o => t(o[1])); } }
      Object.values(MESSAGES).forEach(x => t(x));
    });
    await page.click('[data-task="repair"]'); await idle(page); await page.waitForSelector('.chk'); await settle(page, 500);
    await page.evaluate(() => threeStudio.actions.repair()); await idle(page);
    await add(page, 'name-tag'); await idle(page); await add(page, 'dice-tower').catch(() => {}); await idle(page);
    for (const x of ['parts', 'check', 'shapes', 'models']) { await page.evaluate(q => threeStudio.sidebar.show(q), x); await settle(page, 350); }
    await page.evaluate(() => { const d = threeStudio.state.active; d.select(d.parts.map(p => p.id)); }); await settle(page, 200); await page.screenshot({ path: path.join(out, `all-${lang}.png`) });
    await page.evaluate(() => threeStudio.state.active.select([])); await settle(page, 200);
    for (const m of await page.locator('.menubar button').all()) { await m.click(); for (const sub of await page.locator('.menu .has-sub, .menu [aria-haspopup]').all()) { await sub.hover().catch(() => {}); await settle(page, 60); } await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
    await page.evaluate(async () => {
      const { t } = await import('./js/i18n.js'); document.querySelectorAll('[data-tip]').forEach(x => t(x.dataset.tip));
    });
    await page.evaluate(() => { const d = threeStudio.state.active; d.select([d.parts[0].id]); });
    for (const tool of ['exportTool', 'pictureTool', 'copiesTool', 'simplifyTool', 'printerTool']) { await page.evaluate(x => { threeStudio.tools[x](); }, tool); await page.waitForSelector('.dialog'); await settle(page, 80); await page.keyboard.press('Escape'); await settle(page, 250); }
    for (const m of ['flat', 'measure', 'cut', 'move']) { await page.evaluate(x => threeStudio.setMode(x), m); await settle(page, 80); }
    await page.evaluate(v => { threeStudio.tools.svgTool(v, 'a.svg'); }, SVG); await page.waitForSelector('.dialog'); await page.keyboard.press('Escape'); await settle(page, 250);
    await page.evaluate(() => { const d = threeStudio.state.active; while (d.canUndo) threeStudio.undo(); });
    await page.keyboard.press('?'); await settle(page, 200); await page.keyboard.press('Escape'); await settle(page, 200);
    const missing = await page.evaluate(() => [...(window.__missingStrings())]);
    check(`${lang}: every text translated`, !missing.length, missing);
    if (process.env.MISSING) fs.writeFileSync(path.join(out, `missing-${lang}.json`), JSON.stringify(missing));
    await page.addStyleTag({ content: '* { font-family: "DejaVu Sans", Verdana, sans-serif !important; }' }); await settle(page, 200);   // the widest usual system letters
    const wide = await page.evaluate(() => [...document.querySelectorAll('#inspector *, #toolbar *')].filter(x => x.scrollWidth > x.clientWidth + 2 && x.clientWidth && getComputedStyle(x).overflow === 'visible' && !/^(SPAN|INPUT|SVG|svg|path)$/.test(x.tagName)).map(x => `${x.className}: ${x.textContent.slice(0, 40)}`).slice(0, 5));
    check(`${lang}: nothing runs out of its box`, !wide.length, wide);
    await finish(lang, s);
  }])),
};

// Three at a time: drawing 3D without a graphics card needs a processor each.
const queue = Object.entries(jobs).filter(([n]) => !only.length || only.includes(n));
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { const [n, job] = queue.shift(), t0 = Date.now(); try { await job(); } catch (e) { check(`${n} ran to its end`, false, e.stack.split('\n').slice(0, 9).join('\n')); } if (process.env.VERBOSE) console.log(`  ${n}: ${Math.round((Date.now() - t0) / 1000)} s`); } }));
await browser.close();
console.log(`${count - failed} of ${count} checks passed`);
process.exit(failed ? 1 : 0);
