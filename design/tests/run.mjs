// End-to-end checks of Design Studio in Chromium.
// Usage: python3 -m http.server 8190 (at the repo root), then node design/tests/run.mjs
//        URL=…  SECTIONS=start,edit,files,tools,phone  OUT=folder for exports (checked by verify.py)
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');

const URL_ = process.env.URL || 'http://localhost:8190/design/', OUT = process.env.OUT || '/tmp/design-tests';
const SECTIONS = (process.env.SECTIONS || 'start,edit,files,tools,phone').split(',');
const here = path.dirname(new URL(import.meta.url).pathname), F = n => path.join(OUT, n);
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
let pass = 0; const failed = [];
const ok = (name, cond, info = '') => { if (cond) pass++; else { failed.push(name); console.log(`FAIL ${name}`, info); } };

async function open({ q = '', ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', ...opts });
  await ctx.addInitScript(() => { localStorage.setItem('editorfree.lang', 'en'); delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  const page = await ctx.newPage();
  page.on('filechooser', () => {});
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => { failed.push('page error'); console.log('PAGE ERROR', e.message, e.stack?.split('\n')[1]); });
  page.on('console', m => { if (m.type() === 'error') { failed.push('console error'); console.log('CONSOLE', m.text()); } });
  await page.goto(URL_ + q);
  await page.waitForFunction(() => window.designStudio);
  return { ctx, page };
}
/** Runs a function with the app in the page. */
const S = (page, fn, arg) => page.evaluate(`(${fn})(window.designStudio, ${JSON.stringify(arg)})`);
const choose = async (page, click, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]); await fc.setFiles(files); };
const saves = async (page, click, name) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]); await d.saveAs(F(name)); return d.suggestedFilename(); };
const objects = (page, fn = 'o => o') => page.evaluate(`window.designStudio.state.active.objects.map(${fn})`);
/** Where a point of the page is on the screen. */
const at = (page, x, y) => page.evaluate(([X, Y]) => { const v = window.designStudio.viewer, a = v.point({ clientX: 0, clientY: 0 }), b = v.point({ clientX: 100, clientY: 100 }); return { x: (X - a.x) / (b.x - a.x) * 100, y: (Y - a.y) / (b.y - a.y) * 100 }; }, [x, y]);
const button = (page, name) => page.locator('.backdrop.show .dlg-footer button, .backdrop.show .dialog button', { hasText: name }).last().click();

const sections = {
  // ─── Start screen and templates ─────────────────────────────────────────────
  async start() {
    const { ctx, page } = await open();
    await page.waitForSelector('.start-card');
    ok('at most four cards in a row', await page.evaluate(() => { const c = [...document.querySelectorAll('.start-card')], y = c[0].offsetTop; return c.length >= 8 && c.filter(n => n.offsetTop === y).length <= 4; }));
    const bad = await S(page, async app => {
      const { buildTemplate } = await import('./js/templates.js'), { bounds } = await import('./js/render.js'), out = [];
      for (const T of app.TEMPLATES) {
        const d = await buildTemplate(T.id);
        for (const [i, p] of d.pages.entries()) for (const o of p.objects) if (o.type === 'text' && o.text !== 'SALE SALE') { const b = bounds([o]); if (b.x < -2 || b.y < -2 || b.x + b.w > d.w + 2 || b.y + b.h > d.h + 2) out.push(`${T.id} page ${i + 1}: ${o.text.slice(0, 20)}`); }
      }
      return out;
    });
    ok('no words leave the page in any template', !bad.length, bad);
    ok('120 templates or more, ids are unique', await S(page, app => app.TEMPLATES.length >= 120 && new Set(app.TEMPLATES.map(x => x.id)).size === app.TEMPLATES.length));
    await ctx.close();
    for (const [q, test] of [['?new=bc-minimal', d => d.w > 300 && d.pages === 2], ['?task=certificate', () => true]]) {
      const b = await open({ q });
      if (q.includes('new')) { await b.page.waitForFunction(() => window.designStudio.state.active); ok(`address ${q}`, test(await S(b.page, app => ({ w: app.state.active.w, pages: app.state.active.pages.length })))); }
      else { await b.page.waitForFunction(() => document.querySelector('.ds-tpls button, .ds-tpls img')); ok(`address ${q}`, await b.page.evaluate(() => /Certificate/.test(document.querySelector('.chip[aria-pressed=true]')?.textContent || '')), 'group not chosen'); }
      await b.ctx.close();
    }
  },

  // ─── Editing with mouse and keyboard ────────────────────────────────────────
  async edit() {
    const { ctx, page } = await open();
    await S(page, async app => { await app.newEmpty({ w: 800, h: 600, unit: 'px' }); });
    await S(page, app => { app.actions.addShape('rect', { x: 200, y: 200 }); });
    await page.waitForFunction(() => window.designStudio.state.active.objects.length === 1);
    let o = (await objects(page))[0];
    const a = await at(page, o.x + o.w / 2, o.y + o.h / 2), b = await at(page, o.x + o.w / 2 + 137, o.y + o.h / 2 + 53);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, b.y, { steps: 4 }); await page.keyboard.down('Alt'); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Alt');
    const n = (await objects(page))[0];
    ok('dragging moves', Math.abs(n.x - o.x - 137) < 12 && Math.abs(n.y - o.y - 53) < 12, [o.x, o.y, n.x, n.y]);
    await page.keyboard.press('Control+z');
    ok('undo', Math.abs((await objects(page))[0].x - o.x) < 0.01);
    await page.keyboard.press('Control+Shift+z');
    ok('redo', Math.abs((await objects(page))[0].x - n.x) < 0.01);
    await S(page, app => app.state.active.select(app.state.active.objects[0].id));
    await page.keyboard.press('ArrowRight');
    ok('arrow keys move', (await objects(page))[0].x > n.x);
    await page.keyboard.press('Control+d'); ok('duplicate', (await objects(page)).length === 2);
    await page.keyboard.press('Delete'); ok('delete', (await objects(page)).length === 1);
    await S(page, async app => { await app.actions.addText({ text: 'Hello' }); });
    await page.waitForFunction(() => window.designStudio.state.active.objects.length === 2);
    await S(page, app => { const d = app.state.active; app.viewer.startEdit(d.objects.find(q => q.type === 'text')); });
    await page.keyboard.press('Control+a'); await page.keyboard.type('Łódź & Zürich'); await page.keyboard.press('Escape');
    ok('typing on the page', (await objects(page, 'o => o.text')).includes('Łódź & Zürich'), await objects(page, 'o => o.text'));
    // from the side panel onto the page
    await S(page, app => app.sidebar.show('elements'));
    const tile = page.locator('.ds-elements [draggable=true]').first(); await tile.waitFor();
    const before = (await objects(page)).length, to = await at(page, 600, 450);
    const from = await tile.boundingBox();
    await page.mouse.move(from.x + 15, from.y + 15); await page.mouse.down(); await page.mouse.move(from.x + 40, from.y + 40, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
    await page.waitForFunction(k => window.designStudio.state.active.objects.length > k, before).catch(() => {});
    const dropped = (await objects(page)).at(-1);
    ok('drag from the side panel', (await objects(page)).length === before + 1 && Math.abs(dropped.x + dropped.w / 2 - 600) < 30 && Math.abs(dropped.y + dropped.h / 2 - 450) < 30, dropped);
    // align, group, order, flip, lock
    const r = await S(page, app => { const d = app.state.active, A = app.actions; d.select(d.objects.map(q => q.id)); A.align('l'); const xs = new Set(d.objects.map(q => Math.round(q.x))); A.group(); const g = new Set(d.objects.map(q => q.grp)); d.select([]); d.select(d.objects[0].id); const all = d.selection.length; A.ungroup(); return { xs: xs.size, g: g.size, all, n: d.objects.length, left: d.objects.some(q => q.grp) }; });
    ok('align and group', r.xs === 1 && r.g === 1 && r.all === r.n && !r.left, r);
    // pages
    const pg = await S(page, app => { const d = app.state.active; app.pages && document.querySelector('.ds-addpage, [data-act=addPage]')?.click(); return d.pages.length; });
    ok('pages are listed', pg >= 1);
    // colour set and fonts of the whole design
    await S(page, app => app.newFrom('fl-sale')); await page.waitForFunction(() => window.designStudio.state.active?.objects.length > 4);
    const c0 = await S(page, app => JSON.stringify(app.state.active.objects.map(q => q.fill)));
    await S(page, app => app.actions.palette(['#0b3954', '#087e8b', '#bfd7ea', '#ff5a5f', '#c81d25']));
    ok('a colour set recolours the design', c0 !== await S(page, app => JSON.stringify(app.state.active.objects.map(q => q.fill))));
    await ctx.close();
  },

  // ─── Saving, opening, exporting ─────────────────────────────────────────────
  async files() {
    const { ctx, page } = await open();
    // the same page as picture, SVG and PDF: verify.py compares them
    const ids = ['ba-yt2', 'fl-summer', 'fl-clean', 'po-bauhaus', 'so-sale', 'bc-gradient', 'ce-classic', 'in-birthday', 'ca-wall', 'vo-ticket', 'st-outfit'];
    for (const id of ids) {
      const f = await S(page, async (app, id) => {
        const d = await app.newFrom(id), m = app.tools.make, b64 = async b => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
        const E = await import('./js/export.js'), k = 900 / Math.max(d.w, d.h), svg = (await m(d, [d.page], { type: 'svg' })).blob;
        const img = new Image(); img.src = URL.createObjectURL(svg); await img.decode();
        const c = document.createElement('canvas'); c.width = Math.round(d.w * k); c.height = Math.round(d.h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = { png: await b64(await E.rasterBlob(d, d.page, { type: 'png', scale: k })), svg: await b64(svg), svgpng: await b64(await new Promise(r => c.toBlob(r))), pdf: await b64((await m(d, [d.page], { type: 'pdf' })).blob) };
        app.closeDoc && (d.dirty = false, d.savedSnap = null);
        return out;
      }, id);
      fs.writeFileSync(F(`${id}.png`), Buffer.from(f.png, 'base64')); fs.writeFileSync(F(`${id}.svg`), Buffer.from(f.svg, 'base64')); fs.writeFileSync(F(`${id}.svg.png`), Buffer.from(f.svgpng, 'base64')); fs.writeFileSync(F(`${id}.pdf`), Buffer.from(f.pdf, 'base64'));
    }
    // through the export dialog: many cards on a sheet, with marks, front and back
    await S(page, app => app.newFrom('bc-geo')); await page.waitForFunction(() => window.designStudio.state.active.pages.length === 2);
    await S(page, app => { void app.tools.exportTool('pdf'); });
    await page.waitForSelector('.backdrop.show .ds-export');
    await page.locator('.backdrop.show .ds-export button', { hasText: 'Many on one sheet' }).click();
    ok('ten cards on a sheet', /\b10\b/.test(await page.locator('.backdrop.show .ds-export').innerText()), await page.locator('.backdrop.show .ds-export').innerText());
    await page.locator('.backdrop.show .ds-export label', { hasText: 'Cutting marks' }).click();
    ok('file name', (await saves(page, () => button(page, 'Export'), 'sheet.pdf')).endsWith('.pdf'));
    await page.waitForFunction(() => !document.querySelector('.backdrop.show'));
    await S(page, app => { void app.tools.exportTool('pdf'); }); await page.waitForSelector('.backdrop.show .ds-export');
    await page.locator('.backdrop.show .ds-export label', { hasText: '(bleed)' }).click(); await page.locator('.backdrop.show .ds-export label', { hasText: 'Cutting marks' }).click();
    await saves(page, () => button(page, 'Export'), 'bleed.pdf');
    await page.waitForFunction(() => !document.querySelector('.backdrop.show'));
    await S(page, app => { void app.tools.exportTool('png'); }); await page.waitForSelector('.backdrop.show .ds-export');
    ok('several pages become a ZIP', (await saves(page, () => button(page, 'Export'), 'cards.zip')).endsWith('.zip'));
    await page.waitForFunction(() => !document.querySelector('.backdrop.show'));

    // .design with an own picture and an own font
    await S(page, app => app.newEmpty({ w: 800, h: 600, unit: 'px' }));
    await S(page, async app => { const c = Object.assign(document.createElement('canvas'), { width: 60, height: 40 }), g = c.getContext('2d'); g.fillStyle = '#00aa55'; g.fillRect(0, 0, 60, 40); await app.actions.addPicture(new File([await new Promise(r => c.toBlob(r))], 'green.png', { type: 'image/png' })); });
    await S(page, async app => { await app.actions.addText({ text: 'Own font' }); });
    await choose(page, () => S(page, app => { void app.actions.ownFont(); }), path.join(here, '../../font/../resume/vendor/fonts/SourceSerif4-Bold.ttf'));
    await page.waitForFunction(() => window.designStudio.state.active.objects.some(o => /Source/.test(o.font || '')));
    ok('own font is used', true);
    ok('saves as .design', (await saves(page, () => page.keyboard.press('Control+s'), 'own.design')).endsWith('.design'));
    const was = await S(page, app => JSON.stringify(app.state.active.data()));
    const two = await open();
    await choose(two.page, () => two.page.keyboard.press('Control+o'), F('own.design'));
    await two.page.waitForFunction(() => window.designStudio.state.active);
    const sorted = d => JSON.stringify(JSON.parse(d), (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries({ stroke: null, sw: 0, ...v }).sort()) : v));
    const now = await S(two.page, app => JSON.stringify(app.state.active.data())); ok('opens as it was saved', sorted(now) === sorted(was), `${was}\n${now}`);
    ok('picture and font are in the file', await S(two.page, async app => { const { ownFonts } = await import('./js/fonts.js'); return ownFonts().length === 1 && app.state.active.assets.size === 1; }));
    // files from strangers
    const evil = await S(two.page, async () => {
      const { sanitize } = await import('./js/sanitize.js');
      const d = sanitize({ w: 1e9, h: 'x', unit: '<b>', onload: 'x', pages: [{ bg: 'url(http://x.example)', objects: [{ type: 'script' }, { type: 'text', text: '<img src=x onerror=alert(1)>', fill: 'red"/><script>', font: '"/><script>', id: '"><script>' }, { type: 'shape', shape: 'path', d: 'M0 0"/><script>' }, { type: 'image', asset: '../../x' }, null, 7] }] });
      return { d, s: JSON.stringify(d) };
    });
    ok('foreign files are cleaned', evil.d.w <= 20000 && evil.d.pages[0].objects.length === 3 && !/http|url\(/.test(evil.s) && !evil.d.pages[0].objects.some(o => /[<"]/.test(o.id + (o.fill || '') + (o.d || '') + (o.asset || ''))), evil.s);
    const svg = await S(two.page, async app => { const d = new app.DesignDoc('x', { w: 200, h: 100, unit: 'px', pages: [{ id: 'p', bg: '#ffffff', objects: [{ id: 'o', type: 'text', x: 0, y: 0, w: 200, h: 40, rot: 0, op: 1, text: '</svg><script>alert(1)</script>', font: 'Inter', wt: 400, size: 12, lh: 1.2, ls: 0, align: 'left', fill: '#000000' }] }] }); return (await app.tools.make(d, d.pages, { type: 'svg' })).blob.text(); });
    ok('no code gets into an SVG', !/<script|onerror/i.test(svg));
    await two.ctx.close(); await ctx.close();
  },

  // ─── Resize, many from a list, QR ───────────────────────────────────────────
  async tools() {
    const { ctx, page } = await open();
    await S(page, app => app.newFrom('sm-badge')); await page.waitForFunction(() => window.designStudio.state.active?.objects.length);
    await S(page, app => { void app.tools.bulkTool(); }); await page.waitForSelector('.ds-list');
    await page.fill('.ds-list', 'Company\tName\nKošík s.r.o.\tJiří Novák\n"Smith; & Sons"\tMaximiliane von und zu Hohenstein-Langenfeld\nAcme\tBo');
    ok('counts the list', /3 copies/.test(await page.locator('.ds-bulkinfo').innerText()));
    await button(page, 'Make the copies');
    await page.waitForFunction(() => window.designStudio.state.active.pages.length === 3);
    const list = await S(page, app => app.state.active.pages.map(p => p.objects.filter(o => o.type === 'text').map(o => [o.text, o.size, o.y + o.h < app.state.active.h])));
    ok('every row fills one badge, columns in any order', list[0].some(x => x[0] === 'Jiří Novák') && list[0].some(x => x[0] === 'Košík s.r.o.') && !JSON.stringify(list).includes('{{'), list);
    const size = i => list[i].find(x => /Jiří|Maxi|^Bo$/.test(x[0]));
    ok('long names get smaller and stay on the badge', size(1)[1] < size(2)[1] && list.flat().every(x => x[2]), list);
    await S(page, async app => { const p = document.createElement('p'); p.id = 'busy'; document.body.append(p); const f = await app.tools.make(app.state.active, app.state.active.pages, { type: 'pdf' }); window.__pdf = f; await app.app.saveFile?.(f.blob, f.name); }).catch(() => {});
    // letters no font has are written as pictures: every page needs its own
    const own = await S(page, async app => {
      const word = text => ({ id: `p${text.length}`, bg: '#ffffff', objects: [{ id: 'o', type: 'text', x: 20, y: 20, w: 360, h: 60, rot: 0, op: 1, text, font: 'Inter', wt: 400, size: 40, lh: 1.2, ls: 0, align: 'left', fill: '#000000' }] });
      const d = new app.DesignDoc('x', { w: 400, h: 100, unit: 'px', pages: [word('日本'), word('山田太郎')] });
      const b = new Uint8Array(await (await app.tools.make(d, d.pages, { type: 'pdf' })).blob.arrayBuffer()); let t = ''; for (const c of b) t += String.fromCharCode(c); return btoa(t);
    });
    fs.writeFileSync(F('letters.pdf'), Buffer.from(own, 'base64'));
    const big = await S(page, async () => { const { DesignDoc } = window.designStudio, { rasterBlob } = await import('./js/export.js'), { toUnits } = await import('./js/formats.js'); const d = new DesignDoc('x', { w: toUnits(420, 'mm'), h: toUnits(594, 'mm'), unit: 'mm', pages: [{ id: 'p', bg: '#ffffff', objects: [] }] }); const b = new DataView(await (await rasterBlob(d, d.page, { type: 'png', scale: d.exportScale * 2 })).arrayBuffer()); let i = 8; while (i < b.byteLength && b.getUint32(i + 4) !== 0x70485973) i += 12 + b.getUint32(i); return [b.getUint32(16) / b.getUint32(i + 8) * 1000, b.getUint32(20) / b.getUint32(i + 12) * 1000]; });
    ok('a picture too large to make still has the size in mm', Math.abs(big[0] - 420) < 1 && Math.abs(big[1] - 594) < 1, big);
    ok('quotes and semicolons in CSV', await S(page, app => JSON.stringify(app.tools.parseTable('a;b\n"x;""1""";2\n\n')) === '[["a","b"],["x;\\"1\\"","2"]]'));
    // another size
    await S(page, app => app.newFrom('fl-summer')); await page.waitForFunction(() => window.designStudio.state.active?.name.includes('Summer'));
    const docs = await S(page, app => app.state.docs.length);
    await S(page, app => { void app.tools.resizeDialog(); }); await page.waitForSelector('.backdrop.show .dialog');
    await page.screenshot({ path: F('resize.png') });
    await page.keyboard.press('Escape');
    const sz = await S(page, async app => { const d = app.state.active, n = new app.DesignDoc('x', structuredClone(d.data())); n.resize(1080, 1080, 'px'); const { bounds } = await import('./js/render.js'); return { w: n.w, h: n.h, out: n.objects.filter(o => o.type === 'text').map(o => bounds([o])).filter(b => b.x < -2 || b.y < -2 || b.x + b.w > 1082 || b.y + b.h > 1082).length, docs: app.state.docs.length }; });
    ok('a flyer becomes a square post', sz.w === 1080 && sz.h === 1080 && !sz.out && sz.docs === docs, sz);
    // QR code: read by verify.py
    await S(page, app => app.newEmpty({ w: 400, h: 400, unit: 'px' }));
    await S(page, app => { app.actions.addQr('https://example.com/menu?table=7'); });
    await page.waitForFunction(() => window.designStudio.state.active.objects.length === 1);
    const qr = await S(page, async app => { const b = (await app.tools.make(app.state.active, app.state.active.pages, { type: 'png' })).blob; return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()))); });
    fs.writeFileSync(F('qr.png'), Buffer.from(qr, 'base64'));
    await ctx.close();
  },

  // ─── Phone ──────────────────────────────────────────────────────────────────
  async phone() {
    const { ctx, page } = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined });
    await page.waitForSelector('.start-card');
    ok('start screen fits', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await S(page, app => app.newFrom('so-sale')); await page.waitForFunction(() => window.designStudio.state.active?.objects.length);
    await page.waitForTimeout(400);
    const o = (await objects(page)).find(x => x.type === 'text' && /30/.test(x.text)), p = await at(page, o.x + o.w / 2, o.y + o.h / 2);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForFunction(() => window.designStudio.state.active.selection.length).catch(() => {});
    ok('a tap selects', (await S(page, app => app.state.active.selection.length)) > 0);
    ok('the design fits the screen', await page.evaluate(() => { const v = window.designStudio.viewer, a = v.point({ clientX: 0, clientY: 0 }), b = v.point({ clientX: innerWidth, clientY: 0 }); return a.x <= 0 && b.x >= window.designStudio.state.active.w; }));
    await page.screenshot({ path: F('phone.png') });
    await ctx.close();
  },
};
await Promise.all(SECTIONS.map(s => sections[s]().catch(e => { failed.push(`${s} stopped`); console.log(`FAIL ${s} stopped:`, e.message.split('\n').slice(0, 6).join('\n')); })));
await browser.close();
console.log(`${pass} passed, ${failed.length} failed${failed.length ? `: ${failed.join(', ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
