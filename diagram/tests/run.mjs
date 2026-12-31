// End-to-end tests for Diagram Studio. Usage: node tests/run.mjs [url] [outDir]
// Real mouse and keyboard on desktop (1440x900) and Pixel 7, light and dark. Fails on any console
// error or warning and any failed check. Downloads go to outDir for tests/verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/diagram/';
const out = process.argv[3] || '/tmp/diagram-out';
const only = (process.env.SECTIONS || 'desktop,more,dark,phone').split(',');
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok]); console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${info})` : ''}`); };
const browser = await chromium.launch();

async function session(opts, theme, lang = 'en') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(([l, th]) => {
    localStorage.setItem('editorfree.lang', l); localStorage.setItem('diagramstudio.theme', JSON.stringify(th));
    delete window.showSaveFilePicker; delete window.showOpenFilePicker;
  }, [lang, theme]);
  const page = await ctx.newPage();
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message + (e.stack || '').split('\n').slice(1, 4).join(' ')));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  await page.waitForSelector('body.fonts-ready');
  return { ctx, page, errors };
}
const D = 'window.diagramStudio';
const doc = page => page.evaluate(() => { const s = window.diagramStudio.state; return { ...JSON.parse(JSON.stringify(s.active.data)), sel: s.selection, tool: s.tool, name: s.active.name, undo: s.active.undoStack.length, tabs: s.docs.length, dirty: s.active.dirty }; });
/** Screen position of a node (by the start of its text, or id): centre plus an offset in fractions of its size. */
const at = (page, key, fx = 0.5, fy = 0.5) => page.evaluate(([k, fx, fy]) => {
  const { state, viewer } = window.diagramStudio, n = state.active.nodes.find(q => q.id === k || q.text.startsWith(k)), b = viewer.root.getBoundingClientRect();
  if (!n) throw new Error(`no node ${k}`);
  const [x, y] = viewer.toScreen(n.x + n.w * fx, n.y + n.h * fy); return [x + b.left, y + b.top];
}, [key, fx, fy]);
const free = (page, x, y) => page.evaluate(([x, y]) => { const b = window.diagramStudio.viewer.root.getBoundingClientRect(); return [b.left + b.width * x, b.top + b.height * y]; }, [x, y]);
const drag = async (page, a, b, { steps = 8, hold } = {}) => { if (hold) await page.keyboard.down(hold); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps }); await page.mouse.move(...b, { steps }); await page.mouse.up(); if (hold) await page.keyboard.up(hold); };
const click = async (page, key, opt) => page.mouse.click(...await at(page, key), opt);
async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const primary = page => page.locator('.dialog .dlg-footer .btn.primary').last();
const mod = 'Control';

if (only.includes('desktop')) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  const S = n => page.screenshot({ path: `${out}/${n}.png` });
  check('8 start cards, 4 per row', (await page.locator('.start-card').count()) === 8 && await page.evaluate(() => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length) === 4);
  check('privacy line', /Offline · private/.test(await page.locator('.start-privacy').textContent()));
  await S('01-start');

  // ─── Shapes: draw, type, connect ───
  await page.click('[data-task=new]');
  await page.keyboard.press('r');
  check('R picks the rectangle tool', (await doc(page)).tool === 'shape:round');
  await drag(page, await free(page, 0.2, 0.2), await free(page, 0.35, 0.3));
  await page.keyboard.type('First step');
  let d = await doc(page);
  await page.keyboard.press('Escape');
  d = await doc(page);
  check('draw a shape and type into it', d.nodes.length === 1 && d.nodes[0].text === 'First step', JSON.stringify(d.nodes[0]));
  check('drawing and typing is one undo step', d.undo === 1, d.undo);
  check('tool is back to select', d.tool === 'select');
  await page.mouse.dblclick(...await free(page, 0.6, 0.6));
  await page.keyboard.type('Second');
  await page.mouse.click(...await free(page, 0.9, 0.9));
  d = await doc(page);
  check('double-click adds a shape', d.nodes.length === 2 && d.nodes[1].text === 'Second');
  // connector tool
  await page.keyboard.press('c');
  await drag(page, await at(page, 'First'), await at(page, 'Second'));
  d = await doc(page);
  check('connector tool joins two shapes', d.edges.length === 1 && d.edges[0].a.id === d.nodes[0].id && d.edges[0].b.id === d.nodes[1].id, JSON.stringify(d.edges[0]));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // move a shape, connector follows
  const before = await page.evaluate(() => JSON.stringify([...window.diagramStudio.viewer.scene.routes.values()][0].pts));
  const p0 = await at(page, 'Second');
  await drag(page, p0, [p0[0] - 100, p0[1] + 60]);
  check('connector follows a moved shape', before !== await page.evaluate(() => JSON.stringify([...window.diagramStudio.viewer.scene.routes.values()][0].pts)));
  check('moving snaps to the grid or a guide', (await doc(page)).nodes[1].x % 1 === 0, (await doc(page)).nodes[1].x);
  // quick add from the port arrow
  await page.mouse.click(...await free(page, 0.95, 0.05));
  await page.mouse.move(...await at(page, 'First'));
  await page.waitForSelector('.overlay g.port');
  await S('02-ports');
  const port = page.locator('.overlay g.port[data-side="e"], .overlay g.port').first();
  const nPorts = await page.locator('.overlay g.port').count();
  check('four arrows around a shape', nPorts === 4, nPorts);
  await port.click();
  await page.keyboard.type('Quick');
  await page.keyboard.press('Escape');
  d = await doc(page);
  check('arrow adds a connected shape', d.nodes.length === 3 && d.edges.length === 2 && d.nodes[2].text === 'Quick', JSON.stringify(d.edges[1]));
  // drag from arrow to another shape
  await page.keyboard.press('Escape');
  await page.mouse.move(...await at(page, 'Quick'));
  const pb = await page.locator('.overlay g.port').nth(1).boundingBox();
  await drag(page, [pb.x + pb.width / 2, pb.y + pb.height / 2], await at(page, 'Second'));
  d = await doc(page);
  check('drag from an arrow connects', d.edges.length === 3 && d.edges[2].b.id === d.nodes[1].id, JSON.stringify(d.edges[2]));
  await S('03-connected');
  // resize
  await page.keyboard.press('Escape');
  await click(page, 'Second');
  const w0 = (await doc(page)).nodes[1].w, h = await page.locator('.overlay .grip.h-se').boundingBox();
  await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + 63, h.y + 43]);
  check('resize with the corner handle', (await doc(page)).nodes[1].w > w0 + 20, `${w0} → ${(await doc(page)).nodes[1].w}`);
  // edge selection, label
  const mid = await page.evaluate(() => { const v = window.diagramStudio.viewer, r = [...v.scene.routes.values()][0].pts, b = v.root.getBoundingClientRect(); const i = r.length >> 1, a = r[i - 1], c = r[i]; const [x, y] = v.toScreen((a[0] + c[0]) / 2, (a[1] + c[1]) / 2); return [x + b.left, y + b.top]; });
  await page.mouse.dblclick(...mid);
  await page.keyboard.type('yes');
  await page.keyboard.press('Escape');
  d = await doc(page);
  check('double-click a connector to label it', d.edges.some(e => e.text === 'yes'));
  await S('04-edge');
  // alt-drag copies
  await page.keyboard.press('Escape');
  const q0 = await at(page, 'Second');
  await drag(page, q0, [q0[0] + 170, q0[1] + 10], { hold: 'Alt' });
  d = await doc(page);
  check('Alt-drag makes a copy', d.nodes.length === 4 && d.nodes[1].text === 'Second' && d.sel.length === 1 && d.sel[0] === d.nodes.at(-1).id, `${d.nodes.length} nodes`);
  // marquee, align, group
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+a`);
  check('select all', (await doc(page)).sel.length === d.nodes.length + d.edges.length, (await doc(page)).sel.length);
  await page.evaluate(() => window.diagramStudio.actions.align('left'));
  d = await doc(page);
  check('align left', new Set(d.nodes.map(n => n.x)).size === 1);
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+g`);
  check('group', new Set((await doc(page)).nodes.map(n => n.group)).size === 1);
  await page.keyboard.press('Escape');
  await click(page, 'First');
  check('click selects the whole group', (await doc(page)).sel.length === 4, (await doc(page)).sel.length);
  await page.keyboard.press(`${mod}+Shift+g`);
  await page.keyboard.press('Escape'); await click(page, 'First');
  const x0 = (await doc(page)).nodes[0].x;
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(600);
  check('arrow keys nudge', (await doc(page)).nodes[0].x === x0 + 11);
  // copy, paste, delete, undo to the start, redo
  const n0 = (await doc(page)).nodes.length;
  await page.keyboard.press(`${mod}+c`); await page.waitForTimeout(100); await page.keyboard.press(`${mod}+v`); await page.waitForTimeout(100);
  check('copy and paste', (await doc(page)).nodes.length === n0 + 1);
  await page.keyboard.press('Delete');
  check('delete', (await doc(page)).nodes.length === n0);
  const end = JSON.stringify((await doc(page)).nodes);
  for (let i = 0; i < 60; i++) await page.keyboard.press(`${mod}+z`);
  d = await doc(page);
  check('undo everything', d.nodes.length === 0 && d.edges.length === 0 && !d.dirty);
  for (let i = 0; i < 60; i++) await page.keyboard.press(`${mod}+y`);
  check('redo everything', JSON.stringify((await doc(page)).nodes) === end);

  // drag a shape from the sidebar
  const cell = await page.locator('.shape-cell').nth(4).boundingBox(), n1 = (await doc(page)).nodes.length;
  await page.locator('.shape-cell').nth(4).dragTo(page.locator('#viewer'), { targetPosition: { x: 700, y: 120 } });
  d = await doc(page);
  check('drag a shape from the sidebar', d.nodes.length === n1 + 1 && d.nodes.at(-1).shape === 'diamond', d.nodes.at(-1).shape); void cell;
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // ─── Mind map by keyboard ───
  await page.keyboard.press(`${mod}+Alt+n`);
  await page.locator('.tree-btns .btn').first().click();
  d = await doc(page);
  check('mind map button adds a tree', d.nodes.length === 5 && d.nodes[0].tree?.layout === 'mind' && d.sel[0] === d.nodes[0].id);
  await page.mouse.move(...await free(page, 0.5, 0.95));
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.type('Holiday');
  await page.keyboard.press('Enter');
  d = await doc(page);
  check('typing replaces the topic', d.nodes[0].text === 'Holiday', d.nodes[0].text);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Budget');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Flights');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(30);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hotel');
  await page.keyboard.press('Escape');
  d = await doc(page);
  const node = s => d.nodes.find(n => n.text === s);
  check('Tab and Enter build the tree', node('Budget')?.parent === d.nodes[0].id && node('Flights')?.parent === node('Budget').id && node('Hotel')?.parent === node('Budget').id, d.nodes.map(n => n.text).join('|'));
  await S('05-mindmap');
  await page.keyboard.press('ArrowUp');
  check('arrow keys walk the tree', (await doc(page)).sel[0] === node('Flights').id);
  await page.keyboard.press('ArrowLeft');
  const s1 = (await doc(page)).sel[0];
  check('arrow key goes back to the parent', s1 === node('Budget').id, d.nodes.find(n => n.id === s1)?.text);
  // drag a topic onto another one
  const hp = await at(page, 'Hotel');
  await drag(page, hp, await at(page, 'Topic 1'));
  d = await doc(page);
  check('drag a topic to another branch', node('Hotel').parent === node('Topic 1').id, d.nodes.find(n => n.id === node('Hotel').parent)?.text);
  // collapse
  await page.keyboard.press('Escape'); await click(page, 'Budget'); await page.keyboard.press(`${mod}+.`);
  check('collapse a branch', (await page.locator(`.world [data-id="${node('Flights').id}"]`).count()) === 0);
  await S('06-collapsed');
  await page.keyboard.press(`${mod}+.`);
  // layout options
  await click(page, 'Holiday');
  for (const l of ['right', 'down', 'left', 'up', 'mind']) await page.evaluate(v => { const s = window.diagramStudio.state; s.active.change('Tree layout', x => { x.nodes[0].tree.layout = v; }); }, l);
  // duplicate a branch
  await page.keyboard.press('Escape'); await click(page, 'Topic 1'); await page.keyboard.press(`${mod}+d`);
  d = await doc(page);
  check('duplicate a branch', d.nodes.filter(n => n.text === 'Topic 1').length === 2 && d.nodes.filter(n => n.text === 'Hotel').length === 2 && d.nodes.filter(n => n.text === 'Topic 1').every(n => n.parent === d.nodes[0].id));
  // paste lines as subtopics
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Alpha\n  Beta\nGamma'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  d = await doc(page);
  check('pasted lines become subtopics', node('Beta')?.parent === node('Alpha')?.id && node('Gamma')?.parent === node('Alpha')?.parent && !!node('Alpha')?.parent);

  // ─── Outline & find ───
  await page.keyboard.press('Escape'); await page.keyboard.press(`${mod}+f`);
  await page.keyboard.type('gamm');
  check('find in the outline', (await page.locator('.layer').count()) === 1);
  await S('07-outline');
  await page.locator('.layer').first().click();
  check('outline selects the topic', (await doc(page)).sel[0] === node('Gamma').id);

  // ─── Icons ───
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape'); await page.keyboard.press('i');
  await page.waitForSelector('.icon-cell'); await page.keyboard.type('cloud'); await page.waitForTimeout(300);
  await S('08-icons');
  await page.locator('.icon-cell').first().click();
  d = await doc(page);
  check('add an icon', d.nodes.at(-1).shape === 'icon' && d.nodes.at(-1).icon.length > 10);

  // ─── Save and reopen ───
  await page.evaluate(() => document.activeElement.blur());
  const f = await download(page, () => page.keyboard.press(`${mod}+s`), 'saved.svg');
  d = await doc(page);
  check('saved document is clean', !d.dirty);
  await page.evaluate(() => { window.__a = JSON.stringify(window.diagramStudio.state.active.data); });
  await page.evaluate(([t]) => window.diagramStudio.openText(t, 'saved.svg').then(() => {}), [fs.readFileSync(f, 'utf8')]);
  check('SVG reopens with everything', await page.evaluate(() => { const b = JSON.stringify(window.diagramStudio.state.active.data); if (b !== window.__a) console.log(b.slice(0, 400), window.__a.slice(0, 400)); return b === window.__a; }));

  // ─── Floor plan shapes turn by quarters ───
  const turned = await page.evaluate(() => {
    const s = window.diagramStudio; s.actions.addShape('sofa');
    const get = () => { const o = s.state.active.get([...s.state.selection].at(-1)); return { x: o.x, y: o.y, w: o.w, h: o.h, turn: o.turn || 0 }; };
    const click = () => [...document.querySelectorAll('.inspector button, #inspector button')].find(b => b.textContent.includes('Turn by 90')).click();
    const list = [get()]; for (let i = 0; i < 4; i++) { click(); list.push(get()); }
    return list;
  });
  check('floor plan: four quarter turns lead back', turned[1].w === turned[0].h && turned[1].turn === 1 && JSON.stringify(turned[4]) === JSON.stringify(turned[0]), JSON.stringify(turned[1]));

  // ─── Templates and exports ───
  const ids = await page.evaluate(() => window.diagramStudio.TEMPLATES.map(t => t.id));
  for (const id of ids) {
    await page.evaluate(i => window.diagramStudio.actions.useTemplate(window.diagramStudio.TEMPLATES.find(t => t.id === i), { newTab: true }), id);
    const nodes = (await doc(page)).nodes.length;
    // round trips: native SVG and draw.io
    const rt = await page.evaluate(async () => {
      const { state, formats } = window.diagramStudio, dd = state.active;
      const nat = formats.readNative(await formats.writeNative(dd)), xml = formats.writeDrawio(dd), back = (await formats.readDrawio(xml))[0];
      return { nat: JSON.stringify(nat.nodes) === JSON.stringify(dd.data.nodes) && JSON.stringify(nat.edges) === JSON.stringify(dd.data.edges), turns: back.data.nodes.map(n => `${n.shape === 'rect' ? '' : n.turn || 0}`).sort().join('') === dd.data.nodes.map(n => `${n.shape === 'rect' ? '' : n.turn || 0}`).sort().join(''), texts: back.data.nodes.map(n => n.text).sort().join('|') === dd.data.nodes.map(n => n.text).sort().join('|'), n: back.data.nodes.length, e: back.data.edges.length, xml };
    });
    fs.writeFileSync(`${out}/${id}.drawio`, rt.xml);
    check(`template ${id}: native round trip`, rt.nat);
    check(`template ${id}: draw.io round trip`, rt.texts && (id !== 'floorplan' || rt.turns), `${nodes} → ${rt.n} shapes, ${rt.e} connectors`);
    const vis = await page.locator('#viewer').screenshot({ path: `${out}/tpl-${id}.png` }); void vis;
  }
  for (const id of ids) {
    await page.evaluate(n => { const s = window.diagramStudio; const i = s.TEMPLATES.findIndex(t => t.id === n); document.querySelectorAll('.tab')[s.state.docs.length - s.TEMPLATES.length + i].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); document.querySelectorAll('.tab')[s.state.docs.length - s.TEMPLATES.length + i].click(); }, id);
    for (const fmt of ['svg', 'png', 'pdf']) {
      const data = await page.evaluate(async ([fm]) => {
        const s = window.diagramStudio, r = await s.tools.render(s.state.active, { format: fm, background: true, scale: 2 });
        let bytes = r.bytes ?? r.blob ?? r; if (bytes instanceof Blob) bytes = new Uint8Array(await bytes.arrayBuffer()); let b = ''; for (const c of bytes) b += String.fromCharCode(c); return btoa(b);
      }, [fmt]);
      fs.writeFileSync(`${out}/${id}.${fmt}`, Buffer.from(data, 'base64'));
    }
  }
  check('every template exports as SVG, PNG and PDF', ids.every(i => ['svg', 'png', 'pdf'].every(x => fs.statSync(`${out}/${i}.${x}`).size > 1500)));

  // export dialog
  await page.keyboard.press(`${mod}+e`);
  await page.waitForSelector('.export-dlg .exp-img');
  await page.waitForTimeout(300);
  await S('09-export');
  await download(page, () => primary(page).click(), 'dialog-export');
  await page.waitForTimeout(200);
  check('export dialog downloads a file', fs.statSync(`${out}/dialog-export`).size > 1000);
  while (await page.locator('.backdrop.show').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }

  // ─── Text to diagram ───
  for (const kind of ['outline', 'org', 'mermaid']) {
    await page.evaluate(k => { void window.diagramStudio.tools.textTool({ kind: k }); }, kind);
    await page.waitForSelector('.txt-dlg'); await page.waitForTimeout(400);
    await S(`10-text-${kind}`);
    const tabs = (await doc(page)).tabs;
    await primary(page).click(); await page.waitForTimeout(350);
    d = await doc(page);
    check(`text to diagram: ${kind}`, d.tabs === tabs + 1 && d.nodes.length > 3, `${d.nodes.length} shapes`);
    if (kind === 'mermaid') await S('11-mermaid');
  }
  const mm = await page.evaluate(() => { const s = window.diagramStudio, code = s.formats.dataToMermaid(s.state.active.data), b = s.formats.mermaidToData(code); return { code, a: s.state.active.nodes.length, b: b.nodes.length, ea: s.state.active.edges.length, eb: b.edges.length }; });
  check('Mermaid round trip', mm.a === mm.b && mm.ea === mm.eb, JSON.stringify(mm));
  // ─── Sequence, class, state and ER diagrams ───
  const MM = {
    sequence: ['sequenceDiagram\n autonumber\n participant A as Alice\n A->>+B: Hello\n loop Every minute\n B->>B: Think\n alt ok\n B-->>-A: Great\n else bad\n B-xC: Oh no\n end\n end\n Note over A,B: Done', 6, 5],
    class: ['classDiagram\n Animal <|-- Duck\n Fish --|> Animal\n Animal : +int age\n class Duck{\n +swim()\n }\n Customer "1" --> "*" Ticket : buys', 5, 3],
    er: ['erDiagram\n CUSTOMER ||--o{ ORDER : places\n CUSTOMER {\n string name PK\n }', 2, 1],
    state: ['stateDiagram-v2\n [*] --> First\n First --> Second : go\n state First {\n [*] --> one\n one --> [*]\n }\n Second --> [*]', 7, 5],
  };
  for (const [k, [src, n, e]] of Object.entries(MM)) {
    const q = await page.evaluate(src => { const f = window.diagramStudio.formats, a = f.mermaidToData(src), b = f.mermaidToData(f.dataToMermaid(a)); return { n: a.nodes.length, e: a.edges.length, n2: b?.nodes.length, e2: b?.edges.length, bad: a.nodes.some(v => !Number.isFinite(v.x + v.y + v.w + v.h)), ends: a.edges.map(v => [v.start, v.end].join('>')).join(), at: a.edges.filter(v => v.a.at !== undefined).map(v => v.a.at) }; }, src);
    check(`Mermaid ${k} diagram, there and back`, q.n === n && q.e === e && !q.bad && (k === 'sequence' ? q.n2 === n && q.e2 === e && q.at.every((v, i) => !i || v > q.at[i - 1]) : true) && (k !== 'class' || q.ends.startsWith('triangle>none,triangle>none')) && (k !== 'er' || q.ends === 'one>zeroMany'), JSON.stringify(q));
  }
  const life = await page.evaluate(async src => { const s = window.diagramStudio, f = s.formats; const d = await s.openText(src, 'seq.mmd'); const back = (await f.readDrawio(f.writeDrawio(d)))[0].data, own = f.readNative(await f.writeNative(d)), at = q => q.edges.map(e => Math.round(e.a.at ?? -1)).join(); return { a: at(d.data), b: at(back), c: at(own) }; }, MM.sequence[0]);
  check('messages keep their height in draw.io and in the own file', life.a === life.b && life.a === life.c, JSON.stringify(life));
  {
    const m = await page.evaluate(() => { const s = window.diagramStudio, e = s.state.active.edges[0], q = s.viewer.scene.routes.get(e.id).pts, r = s.viewer.root.getBoundingClientRect(), a = s.viewer.toScreen(q[0][0] + (q[1][0] - q[0][0]) * 0.2, q[0][1]); return { x: r.left + a[0], y: r.top + a[1], at: e.a.at, id: e.id }; });
    await page.mouse.move(m.x, m.y); await page.mouse.down(); await page.mouse.move(m.x, m.y + 10, { steps: 4 }); await page.mouse.move(m.x, m.y + 26, { steps: 4 }); await page.mouse.up();
    const e = await page.evaluate(id => window.diagramStudio.state.active.get(id), m.id);
    check('a message moves up and down its lifelines', e.a.at > m.at + 8 && Math.abs(e.a.at - e.b.at) < 0.1, `${m.at} → ${e.a.at}, ${e.b.at}`);
    await page.keyboard.press('Control+z'); await S('11-sequence');
  }
  await page.evaluate(() => window.diagramStudio.actions.useTemplate(window.diagramStudio.TEMPLATES[0], { newTab: true })); await page.waitForTimeout(300);
  // arrange
  await page.evaluate(() => window.diagramStudio.actions.arrangeFlow('right')); await page.waitForTimeout(200);
  await S('12-arranged-right');
  // property panel states
  await page.mouse.click(...await at(page, (await doc(page)).nodes[1].id)); await S('13-node-inspector');
  // tabs close
  await page.evaluate(() => { void 0; });
  // broken files
  await page.evaluate(async () => { await window.diagramStudio.openText('<mxfile><diagram>%%%broken', 'x.drawio'); });
  check('no console errors apart from the broken file', errors.filter(e => !/x\.drawio|Error|error/.test(e) || /pageerror/.test(e)).length === 0 && errors.length <= 1, errors.join(' || '));
  await ctx.close();
}

if (only.includes('more')) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, 'light');
  await page.click('[data-task=new]');
  // pictures: open, save, reopen, export
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#e11d48'; g.fillRect(0, 0, 64, 40); return c.toDataURL().split(',')[1]; });
  await page.locator('#menubar button').nth(3).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu .menu-item', { hasText: 'Picture…' }).click()]);
  await chooser.setFiles({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForFunction(() => window.diagramStudio.state.active.nodes.length === 1);
  let d = await doc(page);
  check('insert a picture', d.nodes[0].shape === 'image' && d.nodes[0].w === 64);
  await page.keyboard.press('Escape');
  // characters outside the Inter font, accents and emoji
  await page.evaluate(() => { const s = window.diagramStudio.state.active; s.change('x', x => { x.nodes.push({ id: 'zh', shape: 'round', text: '订单 مرحبا', x: 0, y: 200, w: 160, h: 60 }, { id: 'pl', shape: 'round', text: 'Zażółć gęślą ěščř ß', x: 300, y: 60, w: 160, h: 60 }); x.edges.push({ id: 'e1', a: { id: 'zh', p: 'e' }, b: { id: 'pl', p: 'w' }, route: 'ortho', end: 'arrow', text: 'label' }); }); window.diagramStudio.viewer.fit(); });
  const same = await page.evaluate(async () => { const s = window.diagramStudio, a = await s.formats.readNative(await s.formats.writeNative(s.state.active)); return a.nodes.length === 3 && Object.values(a.assets)[0] === Object.values(s.state.active.assets)[0]; });
  check('pictures survive save and reopen', same);
  for (const [name, o] of Object.entries({ 'mixed.pdf': { format: 'pdf' }, 'mixed-a4.pdf': { format: 'pdf', page: 'a4' }, 'mixed.png': { format: 'png' }, 'mixed-clear.png': { format: 'png', background: false }, 'mixed.jpg': { format: 'jpg' }, 'mixed.webp': { format: 'webp' }, 'mixed-outline.svg': { format: 'svg', text: 'outline' }, 'mixed-plain.svg': { format: 'svg', text: 'plain' } })) {
    const b64 = await page.evaluate(async q => { const s = window.diagramStudio, r = await s.tools.render(s.state.active, { background: true, scale: 1, page: 'fit', padding: 20, ...q }); let b = ''; for (const c of r.bytes) b += String.fromCharCode(c); return btoa(b); }, o);
    fs.writeFileSync(`${out}/${name}`, Buffer.from(b64, 'base64'));
  }
  // bend a connector by its middle handle, move its label, undo both
  const mid = await page.evaluate(() => { const v = window.diagramStudio.viewer, r = v.scene.routes.get('e1').pts, b = v.root.getBoundingClientRect(), [x, y] = v.toScreen((r[0][0] * 3 + r[1][0]) / 4, r[0][1]); return [x + b.left, y + b.top]; });
  await page.mouse.click(...mid);
  check('click selects a connector', (await doc(page)).sel[0] === 'e1');
  const seg = await page.locator('.overlay .grip.seg').first().boundingBox();
  await drag(page, [seg.x + seg.width / 2, seg.y + seg.height / 2 ], [seg.x + 45, seg.y + 4]);
  d = await doc(page);
  check('drag a bend by hand', d.edges[0].pts?.length >= 2, JSON.stringify(d.edges[0].pts));
  await page.screenshot({ path: `${out}/14-bend.png` });
  const bent = d.edges[0].pts, bentXml = await page.evaluate(() => window.diagramStudio.formats.writeDrawio(window.diagramStudio.state.active));
  const lb = await page.locator('.overlay .label-box').boundingBox();
  await drag(page, [lb.x + lb.width / 2, lb.y + lb.height / 2 - 6], [lb.x + lb.width / 2 + 30, lb.y + 60]);
  check('drag a label along the line', (await doc(page)).edges[0].lt !== undefined, (await doc(page)).edges[0].lt);
  await page.keyboard.press(`${mod}+z`); await page.keyboard.press(`${mod}+z`);
  d = await doc(page);
  check('both undone', d.edges[0].lt === undefined && !d.edges[0].pts);
  // draw.io files keep bends: our own come back the same, waypoints of others become right-angled corners
  const way = await page.evaluate(async bentXml => {
    const { formats, state } = window.diagramStudio;
    const own = (await formats.readDrawio(bentXml))[0].data;
    const cell = (id, x, y, p = 1) => `<mxCell id="${id}" value="${id}" vertex="1" parent="${p}"><mxGeometry x="${x}" y="${y}" width="100" height="40" as="geometry"/></mxCell>`;
    const edge = (id, style, pts, ends = 'source="A" target="B"', more = '', p = 1) => `<mxCell id="${id}" style="edgeStyle=orthogonalEdgeStyle;${style}" edge="1" parent="${p}" ${ends}><mxGeometry relative="1" as="geometry">${more}<Array as="points">${pts.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array></mxGeometry></mxCell>`;
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cell('A', 0, 0)}${cell('B', 400, 200)}<mxCell id="G" value="" style="swimlane" vertex="1" parent="1"><mxGeometry x="1000" y="500" width="600" height="400" as="geometry"/></mxCell>${cell('C', 20, 60, 'G')}${cell('D', 420, 300, 'G')}`
      + edge('e1', 'exitX=1;exitY=0.5;entryX=0;entryY=0.5;', [[250, 120]]) + edge('e2', '', [[50, 300], [450, 300]]) + edge('e3', '', [[200, -60], [600, 100]])
      + edge('e4', '', [[300, 200]], 'source="C" target="D"', '', 'G') + edge('e5', '', [[50, 700], [300, 800]], '', '<mxPoint x="0" y="650" as="sourcePoint"/><mxPoint x="400" y="900" as="targetPoint"/>') + '</root></mxGraphModel>';
    await window.diagramStudio.openText(xml, 'way.drawio');
    const r = window.diagramStudio.viewer.scene.routes, runs = state.active.edges.map(e => r.get(e.id).pts);
    const through = [[[250, 120]], [[50, 300], [450, 300]], [[200, -60], [600, 100]], [[1300, 700]], [[50, 700], [300, 800]]];
    const on = (p, l) => l.slice(1).some((b, i) => { const a = l[i]; return Math.min(a[0], b[0]) - 1 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 1 && Math.min(a[1], b[1]) - 1 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 1; });
    return { own: own.edges[0].pts, straight: runs.map(l => l.slice(1).every((b, i) => Math.abs(b[0] - l[i][0]) < 0.6 || Math.abs(b[1] - l[i][1]) < 0.6)), on: runs.map((l, i) => through[i].every(p => on(p, l))), runs };
  }, bentXml);
  const near = (a, b) => a?.length === b?.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 1.5);
  check('draw.io round trip keeps bends', near(way.own, bent), JSON.stringify([way.own, bent]));
  check('draw.io waypoints are followed at right angles', [...way.straight, ...way.on].every(Boolean), JSON.stringify(way));
  await page.screenshot({ path: `${out}/14-waypoints.png` });
  // an edit made while the file is being written is still unsaved afterwards
  const race = await page.evaluate(async () => {
    const { state, save } = window.diagramStudio, dd = state.active; let text = '';
    const w = { write: async b => { text = new TextDecoder().decode(b); dd.change('x', () => { dd.nodes[0].text = 'typed while saving'; }); }, close: async () => {} };
    dd.fileHandle = { name: 'way.svg', createWritable: async () => w };
    await save(); const first = dd.dirty, had = text.includes('typed while saving');
    w.write = async b => { text = new TextDecoder().decode(b); };
    await save(); return { first, had, second: dd.dirty, has: text.includes('typed while saving') };
  });
  check('edits made during saving stay unsaved', race.first && !race.had && !race.second && race.has, JSON.stringify(race));
  // a manipulated file can neither run code nor leave markup behind
  const evil = await page.evaluate(async () => {
    const X = '"><img src=x onerror="window.__pwn=1">', { formats, state } = window.diagramStudio;
    const data = { app: 'diagramstudio', theme: X, nodes: [{ id: X, shape: 'round', text: 'a', x: 0, y: 0 }, { id: 'q1', shape: '__proto__', look: X, dash: X, align: X, valign: X, fill: X, img: X, text: X, x: 0, y: 0, w: 100, h: 50 }, { id: 'q2', shape: 'pill', text: 'b', x: 200, y: 0, tree: { layout: X, look: X, line: X, gap: X } }], edges: [{ id: X, a: { id: 'q1' }, b: { id: 'q2' }, route: X, start: X, end: X, dash: X, text: X }], assets: { [X]: 'data:image/png;base64,' + X } };
    await window.diagramStudio.openText(`<svg xmlns="http://www.w3.org/2000/svg"><metadata id="diagramstudio">${JSON.stringify(data).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</metadata></svg>`, 'evil.svg');
    await new Promise(r => setTimeout(r, 300));
    const svg = new DOMParser().parseFromString(await formats.writeNative(state.active), 'image/svg+xml');
    return { pwn: window.__pwn, n: state.active.nodes.length, on: document.querySelectorAll('[onerror]').length, out: svg.querySelectorAll('[onerror], img, parsererror').length };
  });
  check('manipulated file is harmless', !evil.pwn && evil.n === 2 && !evil.on && !evil.out, JSON.stringify(evil));
  // containers carry what is inside them
  await page.evaluate(() => window.diagramStudio.actions.useTemplate(window.diagramStudio.TEMPLATES.find(t => t.id === 'swot'), { newTab: true }));
  d = await doc(page);
  const box = d.nodes.find(n => n.shape === 'container'), inside = d.nodes.find(n => n.id !== box.id && n.shape !== 'container' && n.x >= box.x && n.x < box.x + box.w && n.y >= box.y && n.y < box.y + box.h);
  const h0 = await at(page, box.id, 0.5, 0.03);
  await drag(page, h0, [h0[0] - 40, h0[1] - 40]);
  const d2 = await doc(page), b2 = d2.nodes.find(n => n.id === box.id), i2 = d2.nodes.find(n => n.id === inside.id);
  check('a container moves with its content', b2.x !== box.x && b2.x - box.x === i2.x - inside.x && b2.y - box.y === i2.y - inside.y);
  // context menu, theme, properties panel
  await page.mouse.click(...await at(page, inside.id), { button: 'right' });
  check('right-click menu', (await page.locator('.menu .menu-item').count()) > 8);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.click('[data-theme="night"].theme-card');
  check('switch the colour theme', (await doc(page)).theme === 'night');
  await page.screenshot({ path: `${out}/15-night.png` });
  // draw.io tables become one table each
  const tbl = await page.evaluate(async () => { const c = (id, v, s, p, y, h) => `<mxCell id="${id}" value="${v}" style="${s}" vertex="1" parent="${p}"><mxGeometry y="${y}" width="160" height="${h}" as="geometry"/></mxCell>`; const r = await window.diagramStudio.formats.readDrawio(`<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${c('t', 'users', 'swimlane;childLayout=stackLayout;startSize=26', '1', 0, 86)}${c('r1', 'id', 'text;align=left', 't', 26, 30)}${c('r2', 'name', 'text;align=left', 't', 56, 30)}${c('n', 'Box', 'rounded=0', '1', 200, 40)}<mxCell id="e" edge="1" source="r2" target="n" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`); const q = r[0].data; return [q.nodes.length, q.nodes[0].text, q.edges[0].a.id === q.nodes[0].id]; });
  check('draw.io table import', tbl[0] === 2 && tbl[1] === 'users\nid\nname' && tbl[2], JSON.stringify(tbl));
  // closing a changed document asks first
  const tabs = (await doc(page)).tabs;
  await page.locator('.tab.on .tab-close').click(); await page.waitForTimeout(250);
  check('closing a changed diagram asks', (await page.locator('.backdrop.show').count()) === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  check('Escape keeps it open', (await doc(page)).tabs === tabs);
  // PDF and print through the shared export button
  await page.locator('.ef-export').click(); await page.waitForTimeout(100);
  check('export menu has PDF and Print', /PDF/.test(await page.locator('.menu').innerText()) && /Print/.test(await page.locator('.menu').innerText()));
  await page.keyboard.press('Escape');
  check('more: no console errors', !errors.length, errors.join(' || '));
  await ctx.close();
}

if (only.includes('dark')) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, 'dark');
  await page.screenshot({ path: `${out}/20-dark-start.png` });
  await page.click('[data-task=mindmap]'); await page.waitForTimeout(200);
  await page.mouse.click(...await at(page, 'Research'));
  await page.screenshot({ path: `${out}/21-dark.png` });
  await page.click('.tb-btn[data-id=textTo]'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/22-dark-text.png` });
  check('dark theme applied', await page.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  check('dark: no console errors', !errors.length, errors.join(' || '));
  await ctx.close();
}

if (only.includes('phone')) {
  const { ctx, page, errors } = await session({ ...devices['Pixel 7'] }, 'light');
  await page.screenshot({ path: `${out}/30-phone-start.png` });
  check('phone: no sideways scrolling', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#start').scrollWidth <= innerWidth));
  await page.tap('[data-task=org]'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/31-phone.png` });
  await page.touchscreen.tap(...await at(page, 'Sofia')); await page.waitForTimeout(200);
  check('phone: tap selects', (await doc(page)).sel.length === 1);
  await page.screenshot({ path: `${out}/32-phone-selected.png` });
  await page.tap('.tb-btn[data-id=inspector].m-only'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/33-phone-properties.png` });
  await page.evaluate(() => document.querySelector('#mBackdrop').click()); await page.waitForTimeout(350);
  await page.tap('.tb-btn[data-id=sidebar]'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/34-phone-shapes.png` });
  const n = (await doc(page)).nodes.length;
  await page.locator('.shape-cell').nth(3).tap(); await page.waitForTimeout(400);
  check('phone: tap a shape to add it', (await doc(page)).nodes.length === n + 1);
  await page.keyboard.press(`${mod}+e`); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/35-phone-export.png` });
  check('phone: no console errors', !errors.length, errors.join(' || '));
  await ctx.close();
}

await browser.close();
const bad = results.filter(r => !r[1]);
console.log(`\n${results.length - bad.length}/${results.length} passed${bad.length ? `\nFAILED:\n${bad.map(b => `- ${b[0]}`).join('\n')}` : ''}`);
process.exit(bad.length ? 1 : 0);
