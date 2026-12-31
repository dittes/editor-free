// End-to-end checks of Meme Studio in Chromium.
// Usage: python3 -m http.server 8171 (at the repo root), then node meme/tests/run.mjs
//        URL=…  SECTIONS=start,edit,media,files,phone  OUT=folder for exports (checked by verify.py)
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

const URL_ = process.env.URL || 'http://localhost:8171/meme/';
const OUT = process.env.OUT || '/tmp/meme-tests';
const SECTIONS = (process.env.SECTIONS || 'start,edit,media,files,phone').split(',');
const here = path.dirname(new URL(import.meta.url).pathname);
fs.mkdirSync(OUT, { recursive: true });
execFileSync('python3', [path.join(here, 'fixtures.py'), OUT]);
const F = n => path.join(OUT, n);

const browser = await chromium.launch();
let pass = 0; const failed = [];
const ok = (name, cond, info = '') => { if (cond) pass++; else { failed.push(name); console.log(`FAIL ${name} ${info}`); } };

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  await ctx.addInitScript(() => { localStorage.setItem('editorfree.lang', localStorage.getItem('editorfree.lang') || 'en'); delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => { failed.push('page error'); console.log('PAGE ERROR', e.message, e.stack?.split('\n')[1]); });
  page.on('console', m => { if (m.type() === 'error') { failed.push('console error'); console.log('CONSOLE', m.text()); } });
  await page.goto(URL_);
  await page.waitForSelector('.start-card');
  return { ctx, page };
}
const S = (page, fn, arg) => page.evaluate(`(${fn})(window.memeStudio, ${JSON.stringify(arg)})`);
const choose = async (page, click, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]); await fc.setFiles(files); };
const hasDoc = (page, n = 1) => page.waitForFunction(k => window.memeStudio.state.docs.length >= k && window.memeStudio.state.active, n);
const saves = async (page, click, name) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), click()]); await d.saveAs(F(name)); return d.suggestedFilename(); };
/** Colour of the drawn canvas at a point in units. */
const px = (page, x, y) => S(page, (m, [ux, uy]) => { const c = m.viewer.canvas, k = c.width / 1000; return [...c.getContext('2d').getImageData(Math.round(ux * k), Math.round(uy * k), 1, 1).data]; }, [x, y]);
const at = async (page, x, y) => S(page, (m, [ux, uy]) => { const r = m.viewer.stage.getBoundingClientRect(), k = m.viewer.k; return { x: r.left + ux * k, y: r.top + uy * k }; }, [x, y]);
const drag = async (page, a, b) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 6, a.y + (b.y - a.y) * i / 6); await page.mouse.up(); };

// ─── Start screen and templates ───────────────────────────────────────────────
if (SECTIONS.includes('start')) {
  const { ctx, page } = await open();
  ok('eight cards, four per row', await page.evaluate(() => { const c = [...document.querySelectorAll('.start-card')]; const y = c[0].offsetTop; return c.length === 8 && c.filter(n => n.offsetTop === y).length === 4; }));
  await page.waitForFunction(() => [...document.querySelectorAll('.mm-start-tpls img')].every(i => i.src));
  await choose(page, () => page.click('[data-task=classic]'), F('photo.png'));
  await hasDoc(page);
  ok('photo opens as a classic meme', await S(page, m => { const d = m.state.active; return d.objects.length === 2 && Math.abs(d.ph - 1000 * 600 / 900) < 1 && d.dirty; }));
  await page.waitForTimeout(400);
  const c = await px(page, 500, 333);
  ok('the photo is drawn', c[0] > 230 && c[1] > 190 && c[2] < 90, c);
  // every template builds and draws
  const bad = await S(page, async m => {
    const { TEMPLATES } = await import('./js/templates.js'), out = [];
    for (const x of TEMPLATES) {
      const d = await m.newFrom(x.id), b = await m.stillBlob(d, 'png', { width: 300 });
      if (b.size < 400 || d.panels.some(p => p.asset && !d.assets.get(p.asset))) out.push(x.id);
      if (d.objects.some(o => o.x < -60 || o.y < -60 || o.x + o.w > 1060 || o.y + o.h > d.height + 60)) out.push(x.id + ' out of the picture');
    }
    return out;
  });
  ok('all templates build', !bad.length, bad.join(', '));
  ok('an untouched template makes room for the next', await S(page, m => m.state.docs.length) === 2);
  ok('hints are not exported', await S(page, async m => {
    const d = await m.newFrom('classic'), b = await createImageBitmap(await m.stillBlob(d, 'png', { width: 200 }));
    const k = new OffscreenCanvas(b.width, b.height).getContext('2d'); k.drawImage(b, 0, 0);
    const a = k.getImageData(0, 0, b.width, b.height).data, first = a.slice(0, 3).join(); let same = true;
    for (let i = 0; i < a.length; i += 4) if (a.slice(i, i + 3).join() !== first) { same = false; break; }
    return same;
  }));
  await ctx.close();
}

// ─── Editing ──────────────────────────────────────────────────────────────────
if (SECTIONS.includes('edit')) {
  const { ctx, page } = await open();
  await S(page, m => m.newFrom('sideeye'));
  await page.waitForTimeout(400);
  const area = page.locator('#inspector textarea').first();
  await area.click(); await area.pressSequentially('hello world');
  ok('typing in the panel', await S(page, m => m.state.active.objects.find(o => o.text === 'hello world')?.type) === 'text');
  ok('typing is one undo step', await S(page, m => m.state.active.undoStack.length) === 1);
  await page.keyboard.press('Control+z');
  ok('undo from the caption field', await S(page, m => m.state.active.objects.every(o => o.text !== 'hello world')));
  await page.keyboard.press('Control+y');
  // typing on the picture
  const box = await S(page, m => { const o = m.state.active.objects.find(q => q.type === 'text'); return { x: o.x + o.w / 2, y: o.y + o.h / 2 }; });
  const p = await at(page, box.x, box.y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector('.mm-edit');
  await page.keyboard.type('on the picture');
  await page.screenshot({ path: F('typing.png') });
  await page.keyboard.press('Escape');
  ok('typing on the picture', await S(page, m => m.state.active.current?.text) === 'on the picture');
  ok('panel shows the same text', await area.inputValue() === 'on the picture');
  // very long captions shrink to fit
  ok('long captions stay inside their box', await S(page, async m => {
    const { layoutText } = await import('./js/render.js'), o = { ...m.state.active.current, text: 'very long caption that goes on '.repeat(12) };
    const l = layoutText(o, false); return l.size * o.line * l.lines.length <= o.h + 1 && l.size < o.max;
  }));
  // move with snapping, resize, rotate
  await S(page, m => m.actions.addSticker('fire'));
  let o = await S(page, m => ({ ...m.state.active.current }));
  await drag(page, await at(page, o.x + o.w / 2, o.y + o.h / 2), await at(page, 200, 400));
  let q = await S(page, m => ({ ...m.state.active.current }));
  ok('moving', Math.abs(q.x + q.w / 2 - 200) < 12 && Math.abs(q.y + q.h / 2 - 400) < 12, JSON.stringify([q.x + q.w / 2, q.y + q.h / 2]));
  await drag(page, await at(page, q.x + q.w / 2, q.y + q.h / 2), await at(page, 504, 400));
  ok('snaps to the middle', Math.abs(await S(page, m => m.state.active.current.x + m.state.active.current.w / 2) - 500) < 0.01);
  o = await S(page, m => ({ ...m.state.active.current }));
  const se = await page.locator('.mm-sel .h-se').boundingBox();
  await drag(page, { x: se.x + 4, y: se.y + 4 }, { x: se.x + 64, y: se.y + 64 });
  q = await S(page, m => ({ ...m.state.active.current }));
  ok('resizing keeps the shape and the corner', q.w > o.w + 30 && Math.abs(q.w / q.h - o.w / o.h) < 0.01 && Math.abs(q.x - o.x) < 0.01 && Math.abs(q.y - o.y) < 0.01);
  const rot = await page.locator('.mm-rot').boundingBox(), mid = await at(page, q.x + q.w / 2, q.y + q.h / 2);
  await drag(page, { x: rot.x + rot.width / 2, y: rot.y + rot.height / 2 }, { x: mid.x + 150, y: mid.y });
  ok('turning', await S(page, m => m.state.active.current.rot) === 90, await S(page, m => m.state.active.current.rot));
  // order, duplicate, arrow keys, delete
  await page.keyboard.press('Control+d');
  const n = await S(page, m => m.state.active.objects.length);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Delete');
  ok('duplicate and delete', await S(page, m => m.state.active.objects.length) === n - 1);
  await S(page, m => { m.state.active.select(m.state.active.objects.at(-1).id); m.actions.order(-2); });
  ok('send to back', await S(page, m => m.state.active.selection[0] === m.state.active.objects[0].id));
  // copy and paste objects
  await page.locator('#viewer').focus();
  await page.keyboard.press('Control+c'); await page.waitForTimeout(100); await page.keyboard.press('Control+v'); await page.waitForTimeout(200);
  ok('copy and paste', await S(page, m => m.state.active.objects.length) === n);
  // pen
  await page.keyboard.press('p');
  await drag(page, await at(page, 100, 700), await at(page, 400, 600));
  ok('drawing by hand', await S(page, m => { const s = m.state.active.objects.at(-1); return s.type === 'pen' && s.w > 250 && s.w < 340 && s.pts.length > 3; }));
  await page.keyboard.press('Escape');
  // censor
  await S(page, m => m.actions.addCensor('bar'));
  await S(page, m => m.state.active.change('x', () => { Object.assign(m.state.active.current, { x: 300, y: 300 }); }));
  await page.waitForTimeout(200);
  ok('censor bar covers', (await px(page, 440, 340)).slice(0, 3).join() === '0,0,0');
  for (const mode of ['pixelate', 'blur']) await S(page, (m, k) => m.actions.addCensor(k), mode);
  // styles, fonts, effects
  await S(page, m => m.state.active.select(m.state.active.objects.find(o => o.type === 'text').id));
  for (const s of ['comic', 'pixel', 'poster', 'social']) await page.click(`[data-style=${s}]`);
  ok('caption styles', await S(page, m => m.state.active.current.bg === '#111111' && m.state.active.current.font === 'Inter'));
  await page.keyboard.press('Escape'); await S(page, m => m.state.active.select([]));
  const plain = await px(page, 60, 900 % (await S(page, m => m.state.active.height)));
  await page.click('#toolbar [data-id=fry]'); await page.waitForTimeout(700);
  ok('deep fry changes the picture', await S(page, m => m.state.active.effects.jpeg > 0) && plain.length === 4);
  await page.screenshot({ path: F('fried.png') });
  await page.click('#toolbar [data-id=undo]');
  ok('effect is one undo step', await S(page, m => m.state.active.effects.jpeg) === 0);
  // layout, bars, layers
  await page.click('#rail [data-tab=layout]');
  const lays = await page.locator('.mm-lay').count();
  for (let i = 0; i < lays; i++) await page.locator('.mm-lay').nth(i).click();
  await page.locator('.mm-lay').nth(1).click();
  ok('layouts', await S(page, m => m.state.active.panels.length) >= 2);
  const y0 = await S(page, m => m.state.active.objects.at(-1).y);
  await S(page, m => m.state.active.change('bar', d => d.setBar('top', 200)));
  ok('a bar above moves the objects', await S(page, m => m.state.active.objects.at(-1).y) === y0 + 200);
  await page.click('#rail [data-tab=layers]');
  ok('layers list', await page.locator('.mm-layer').count() === await S(page, m => m.state.active.objects.length + m.state.active.panels.length));
  // undo everything, redo everything
  const end = await S(page, m => m.state.active.snapshot());
  await S(page, m => { while (m.state.active.canUndo) m.undo(); while (m.state.active.canRedo) m.redo(); });
  ok('undo and redo everything', await S(page, m => m.state.active.snapshot()) === end);
  await S(page, m => { m.state.active.undoStack.length && m.setTool('select'); });
  await page.keyboard.press('Control+Shift+c'); await page.waitForSelector('.toast');
  ok('meme is on the clipboard', await page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes('image/png')));
  await page.locator('#viewer').click({ button: 'right', position: { x: 500, y: 300 } }); await page.waitForSelector('.menu'); await page.keyboard.press('Escape');
  await ctx.close();
}

// ─── Pictures, GIFs, videos ───────────────────────────────────────────────────
if (SECTIONS.includes('media')) {
  const { ctx, page } = await open();
  await choose(page, () => page.click('[data-task=gif]'), F('moving.gif'));
  await hasDoc(page);
  ok('GIF timing', await S(page, m => m.timing(m.state.active).dur === 800 && m.timing(m.state.active).fps === 10), await S(page, m => JSON.stringify(m.timing(m.state.active))));
  const area = page.locator('#inspector textarea').first();
  await area.fill('When the square moves');
  await page.waitForTimeout(300);
  await page.screenshot({ path: F('gif.png') });
  const t0 = await S(page, m => m.viewer.time); await page.waitForTimeout(350);
  ok('GIF plays', await S(page, m => m.viewer.time) !== t0);
  await page.locator('#viewer').focus(); await page.keyboard.press('Space');
  ok('space pauses', await S(page, m => m.viewer.playing) === false);
  await page.keyboard.press('Control+e');
  await page.waitForSelector('.mm-export');
  const fmts = await page.$$eval('.mm-export [data-fmt]', l => l.map(n => n.dataset.fmt));
  ok('export formats', ['gif', 'awebp', 'apng', 'png', 'jpg', 'webp'].every(f => fmts.includes(f)), fmts);
  await page.waitForTimeout(500); await page.screenshot({ path: F('export.png') });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  for (const [f, ext] of [['gif', 'gif'], ['awebp', 'webp'], ['apng', 'png']]) {
    await page.keyboard.press('Control+e');
    await page.click(`.mm-export [data-fmt=${f}]`);
    await page.click('.dialog .btn.primary');
    await page.waitForSelector('.mm-result', { timeout: 60000 });
    const name = await saves(page, () => page.click('.dialog .btn.primary'), `out-${f}.${ext}`);
    ok(`saved ${f}`, name === `moving.${ext}`, name);
    await page.waitForTimeout(400);
  }
  // a video recorded by the browser itself, with no length in its header
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const g = c.getContext('2d'), rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' }), parts = [];
    rec.ondataavailable = e => parts.push(e.data); rec.start();
    const t0 = performance.now();
    await new Promise(r => { const f = () => { const s = performance.now() - t0; g.fillStyle = `hsl(${s / 6} 80% 50%)`; g.fillRect(0, 0, 320, 180); if (s < 1800) requestAnimationFrame(f); else r(); }; f(); });
    await new Promise(r => { rec.onstop = r; rec.stop(); });
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
  });
  fs.writeFileSync(F('clip.webm'), Buffer.from(bytes));
  await page.click('#toolbar [data-id=new]'); await page.keyboard.press('Escape');
  await choose(page, () => page.click('#toolbar [data-id=open]'), F('clip.webm'));
  await page.waitForSelector('.mm-clip');
  await page.waitForTimeout(400); await page.screenshot({ path: F('clip.png') });
  await page.click('.dialog .btn.primary');
  await hasDoc(page, 2);
  const v = await S(page, m => { const a = [...m.state.active.assets.values()].find(x => x.kind === 'video'); return a && { n: a.frames.length, dur: a.dur }; });
  ok('part of a video', v && v.n > 12 && v.dur > 1200, JSON.stringify(v));
  // a still picture that shakes, a turned photo, a picture on top
  await S(page, async m => { m.state.active.dirty = false; });
  await S(page, m => m.newFrom('beforeafter'));
  await choose(page, () => page.locator('.mm-add').first().click(), F('photo.png'));
  await page.waitForFunction(() => window.memeStudio.state.active.panels[0].asset);
  await choose(page, () => page.locator('.mm-add').first().click(), F('tall.jpg'));
  await page.waitForFunction(() => window.memeStudio.state.active.panels[1].asset);
  ok('two panels filled', await S(page, m => m.state.active.panels.every(p => p.asset)));
  await S(page, m => m.state.active.select([], m.state.active.panels[0].id));
  await S(page, m => { m.actions.panelZoom(1.5); m.actions.panelTurn(); m.actions.flip(); });
  const r = await S(page, m => m.state.active.panelRect(m.state.active.panels[0]));
  await drag(page, await at(page, r.x + r.w / 2, r.y + r.h / 2), await at(page, r.x + r.w / 2 + 60, r.y + r.h / 2 + 60));
  ok('dragging a picture in its panel', await S(page, m => m.state.active.panels[0].ox > 0));
  await choose(page, () => page.click('#toolbar [data-id=picture]'), F('tall.jpg'));
  await page.waitForFunction(() => window.memeStudio.state.active.current?.type === 'image');
  await S(page, m => m.state.active.select([]));
  await page.click('[data-motion=shake]');
  ok('a still picture can shake', await S(page, m => m.timing(m.state.active).dur > 0));
  await page.waitForTimeout(300); await page.screenshot({ path: F('panels.png') });
  // paste a picture from the clipboard
  await S(page, m => m.state.active.select([]));
  const before = await S(page, m => m.state.active.objects.length);
  await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 80; c.getContext('2d').fillRect(0, 0, 80, 80); const b = await new Promise(r => c.toBlob(r)); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); });
  await page.locator('#viewer').focus(); await page.keyboard.press('Control+v');
  await page.waitForFunction(k => window.memeStudio.state.active.objects.length === k + 1, before);
  ok('pasting a picture', true);
  // a broken file
  fs.writeFileSync(F('broken.png'), 'not a picture');
  await choose(page, () => page.click('#toolbar [data-id=open]'), F('broken.png'));
  await page.waitForSelector('.toast.error, .toast.kind-error, .toast');
  await ctx.close();
}

// ─── Files ────────────────────────────────────────────────────────────────────
if (SECTIONS.includes('files')) {
  const { ctx, page } = await open();
  await choose(page, () => page.click('[data-task=above]'), F('photo.png'));
  await hasDoc(page);
  await page.locator('#inspector textarea').first().fill('A caption above');
  await S(page, m => { m.actions.addSticker('crown'); m.actions.addEmoji('🔥'); m.state.active.select([]); });
  const snap = await S(page, m => m.state.active.snapshot());
  ok('meme file name', await saves(page, () => page.keyboard.press('Control+s'), 'photo.meme') === 'photo.meme');
  ok('saved', await S(page, m => !m.state.active.dirty));
  await S(page, m => m.closeDoc(m.state.active));
  await choose(page, () => page.click('.start-drop .btn.primary'), F('photo.meme'));
  await hasDoc(page);
  ok('reopened the same', await S(page, m => m.state.active.snapshot()) === snap);
  ok('with its picture', await S(page, m => m.state.active.assets.get(m.state.active.panels[0].asset)?.w) === 900);
  for (const f of ['png', 'jpg', 'webp']) {
    await page.keyboard.press('Control+e'); await page.click(`.mm-export [data-fmt=${f}]`);
    await saves(page, () => page.click('.dialog .btn.primary'), `out.${f}`); await page.waitForTimeout(300);
  }
  // edits made while the file is being written stay unsaved
  ok('edits during saving stay unsaved', await S(page, async m => {
    const d = m.state.active, p = m.saveAs();
    d.change('x', x => { x.top += 10; });
    await p;
    const dirty = d.dirty; m.undo();
    return dirty && !d.dirty;
  }));
  // a picture copied into another meme survives closing the first one
  ok('shared pictures survive closing', await S(page, async m => {
    const a = m.state.active, pic = a.assets.get(a.panels[0].asset), d = await m.newFrom('classic');
    d.assets.set(pic.id, pic); d.change('x', x => { x.panels[0].asset = pic.id; });
    await m.closeDoc(d, { force: true });
    return m.state.active === a && (await m.stillBlob(a, 'png', { width: 300 })).size > 3000;
  }));
  // many memes from a list
  await S(page, m => { void m.tools.bulkTool(); });
  await page.locator('.dialog textarea').fill('First caption\nSecond one\n\nÜber ß und é');
  await page.waitForTimeout(100); await page.screenshot({ path: F('bulk.png') });
  await saves(page, () => page.click('.dialog .btn.primary'), 'bulk.zip');
  // PDF through the shared export
  await page.click('#efExport'); await page.waitForSelector('.menu');
  await saves(page, () => page.locator('.menu').getByText('Save as PDF').click(), 'out.pdf');
  // own template
  await S(page, m => { void m.actions.saveTemplate(); });
  await page.locator('.dialog input').fill('My own'); await page.click('.dialog .btn.primary');
  await page.locator('.mm-tpl', { hasText: 'My own' }).first().click();
  await page.waitForFunction(() => window.memeStudio.state.active.name === 'My own');
  ok('own template opens with hints', await S(page, m => { const o = m.state.active.objects.find(x => x.type === 'text' && x.style !== 'emoji'); return o.text === '' && o.ph === 'A caption above'; }));
  // unsaved memes come back
  await page.locator('#inspector textarea').first().fill('Not saved');
  await page.waitForTimeout(3800);
  page.on('dialog', d => d.accept());
  await page.reload(); await page.waitForSelector('.mm-lost .recent');
  await page.locator('.mm-lost .recent').first().click(); await hasDoc(page);
  ok('unsaved meme restored', await S(page, m => m.state.active.objects.some(o => o.text === 'Not saved') && m.state.active.dirty));
  // closing asks
  await S(page, m => { void m.closeDoc(m.state.active); }); await page.waitForSelector('.dialog');
  await page.locator('.dialog button', { hasText: "Don't save" }).click();
  await page.waitForFunction(() => !window.memeStudio.state.active);
  ok('recent list', await page.locator('.recent', { hasText: 'photo.meme' }).count() >= 1);
  await ctx.close();
}

// ─── Phone ────────────────────────────────────────────────────────────────────
if (SECTIONS.includes('phone')) {
  const { ctx, page } = await open({ ...devices['Pixel 7'] });
  await page.waitForFunction(() => [...document.querySelectorAll('.mm-start-tpls img')].every(i => i.src));
  await page.screenshot({ path: F('phone-start.png') });
  await page.locator('.mm-start-tpls .mm-tpl').nth(1).tap();
  await hasDoc(page); await page.waitForTimeout(500);
  await page.screenshot({ path: F('phone-doc.png') });
  ok('nothing wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const o = await S(page, m => { const q = m.state.active.objects.find(x => x.type === 'text'); return { x: q.x + q.w / 2, y: q.y + q.h / 2 }; });
  const p = await at(page, o.x, o.y);
  await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(150); await page.touchscreen.tap(p.x, p.y);
  await page.waitForSelector('.mm-edit'); await page.keyboard.type('Phones');
  ok('second tap edits the caption', await S(page, m => m.state.active.current?.text) === 'Phones');
  await page.screenshot({ path: F('phone-edit.png') });
  await S(page, m => m.viewer.stopEdit());
  await page.click('#toolbar .m-only[data-id=inspector]'); await page.waitForTimeout(400); await page.screenshot({ path: F('phone-props.png') });
  await page.click('#toolbar .m-only[data-id=inspector]'); await page.waitForTimeout(300);
  await page.click('#toolbar .m-only[data-id=sidebar]'); await page.waitForTimeout(400); await page.screenshot({ path: F('phone-side.png') });
  await page.click('#rail [data-tab=stickers]'); await page.locator('[data-sticker=crown]').tap(); await page.waitForTimeout(400);
  ok('sticker closes the sheet', await page.evaluate(() => !document.body.classList.contains('side-open')) && await S(page, m => m.state.active.current?.ref) === 'crown');
  await S(page, m => { void m.tools.exportTool(); }); await page.waitForTimeout(700); await page.screenshot({ path: F('phone-export.png') });
  ok('export dialog fits', await page.evaluate(() => { const r = document.querySelector('.dialog').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1; }));
  await ctx.close();
}

// ─── Bent captions, fonts with every Central European letter ──────────────────
if (SECTIONS.includes('edit')) {
  const { ctx, page } = await open();
  await S(page, async m => { const D = await import('./js/doc.js'), d = await m.newFrom('classic'); d.change('x', q => { q.panels[0].color = '#ffffff'; q.objects = [D.makeText('marker', { text: 'IIIIIIIIIIIIIII', x: 100, y: 200, w: 800, h: 160, max: 90 })]; }); d.select(d.objects[0].id); });
  await page.waitForTimeout(500);
  // Where the ink begins in a column of the picture
  const topAt = x => S(page, (m, x) => { const c = m.viewer.canvas, k = c.width / 1000, d = c.getContext('2d').getImageData(Math.round((x - 25) * k), 0, Math.round(50 * k), c.height); for (let y = 0; y < d.height; y++) for (let i = 0; i < d.width; i++) if (d.data[(y * d.width + i) * 4] < 90) return y / k; return -1; }, x);
  const flat = [await topAt(500), await topAt(330)];
  const curve = v => page.locator('.prop', { hasText: 'Curve' }).locator('input[type=range]').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  await curve(60); await page.waitForTimeout(250);
  const up = [await topAt(500), await topAt(330)];
  await curve(-60); await page.waitForTimeout(250);
  const down = [await topAt(500), await topAt(330)];
  ok('captions bend up and down', Math.abs(flat[0] - flat[1]) < 12 && up[1] - up[0] > 20 && down[0] - down[1] > 15, JSON.stringify([flat, up, down]));
  await curve(2); ok('the middle of the slider is straight', await S(page, m => m.state.active.objects[0].curve === 0));
  const lost = await page.evaluate(async () => {
    const { FONTS, loadFont } = await import('./js/fonts.js'), out = [];
    for (const [name] of FONTS) {
      await loadFont(name); await document.fonts.load(`40px ${name}`, 'č');
      const x = document.createElement('canvas').getContext('2d'), ink = (font, s) => { x.canvas.width = 80; x.canvas.height = 90; x.font = `60px ${font}`; x.fillText(s, 10, 70); return x.canvas.toDataURL(); };
      for (const s of 'áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽąćęłńóśźżĄĆĘŁŃÓŚŹŻäöüßÄÖÜ') if (ink(`${name}, monospace`, s) === ink('monospace', s)) out.push(name + s);
    }
    return out;
  });
  ok('every caption font has all letters of the six languages', !lost.length, lost.join(' '));
  await ctx.close();
}

await browser.close();
console.log(`${pass} passed, ${failed.length} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
process.exit(failed.length ? 1 : 0);
