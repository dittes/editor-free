// Work that was not saved must come back, in every editor.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node shared/tests/unsaved.mjs [http://localhost:8130] [app …]
//
// For each editor: open something, change it and
//  - let the window vanish without a question, like a crash: the next visit offers the work and brings it back
//  - let the window vanish again right after that: it is still there
//  - hide the page right after another change, as a phone does before it closes a tab: that change is kept too
//  - nothing goes to waste unasked: "discard" asks first
//  - when the browser's storage is full, the user is told
// A new editor needs a line in APPS. Screen Recorder stores each recording at once, and is checked for that.

import { createRequire } from 'node:module';
import { starter, GLOBAL } from './start.mjs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire(import.meta.url)('/opt/node22/lib/node_modules/playwright'); }
const [base = 'http://localhost:8130', ...only] = process.argv.slice(2);

// edit: changes document d (k is 1, then 2); read: what has to be the same afterwards
const APPS = {
  pdf: { edit: (d, k) => d.change('x', () => d.pages[0].objects.push({ id: `x${k}`, type: 'text', ...pdfStudio.state.opts.text, text: 'Kept', size: 14, x: 0.1, y: 0.5, w: 0.6, h: 0.1 })), read: d => [d.pages.length, d.pages[0].objects.map(o => o.text)] },
  document: { edit: (d, k) => d.change('x', () => { d.meta = { ...d.meta, title: `Kept ${k}` }; }), read: d => [d.meta.title, d.body] },
  spreadsheet: { edit: (d, k) => d.change('x', () => d.setCell(9, k, { raw: `Kept ${k}`, value: `Kept ${k}` })), read: d => [...d.sheet.cells.values()].map(c => c.value) },
  presentation: { edit: (d, k) => d.change('x', () => { d.slides[0].notes = `Kept ${k}`; }), read: d => [d.slides.length, d.slides[0].notes, d.slides[0].objects.length] },
  chart: { edit: (d, k) => d.change('x', () => { d.spec.title = `Kept ${k}`; }), read: d => [d.spec.title, d.table] },
  diagram: { edit: (d, k) => d.change('x', data => { data.nodes[0].text = `Kept ${k}`; }), read: d => [d.data.nodes.map(n => n.text), d.data.edges.length] },
  'qr-code': { edit: (d, k) => d.change('x', () => { d.fields.url = `https://kept.example/${k}`; }), read: d => d.fields.url },
  resume: { edit: (d, k) => d.change('x', data => { data.profile.title = `Kept ${k}`; }), read: d => d.data, tile: '.recent' },
  invoice: { edit: (d, k) => d.change('x', data => { data.buyer.name = `Kept ${k}`; }), read: d => [d.data.buyer, d.data.meta.number], tile: '.recent' },
  photo: { edit: (d, k) => d.change('x', () => { d.adjustments = { ...d.adjustments, exposure: k }; }), read: d => [d.adjustments.exposure, d.naturalWidth] },
  drawing: { edit: (d, k) => d.pixels('Fill', d.active, { x: 0, y: 0, w: 40, h: 40 }, c => { c.fillStyle = ['#000', '#f00', '#0f0'][k]; c.fillRect(0, 0, 40, 40); }), read: d => { const p = drawingStudio.readPixels(d.render(), { x: 5, y: 5, w: 1, h: 1 }).data; return [d.w, d.h, d.layers.length, ...p]; } },
  design: { edit: (d, k) => d.change('x', () => { d.objects[0].op = k / 10; }), read: d => d.objects.map(o => o.op) },
  meme: { edit: (d, k) => d.change('x', () => { d.objects.find(o => o.type === 'text').text = `Kept ${k}`; }), read: d => d.objects.map(o => o.text) },
  animation: { edit: (d, k) => { animationStudio.ops.addText(d, { text: `Kept ${k}` }); }, read: d => d.s.layers.map(l => l.text) },
  logo: { edit: (d, k) => d.change('x', () => { d.objects[0].opacity = k / 10; }), read: d => d.objects.map(o => o.opacity) },
  color: { edit: (d, k) => d.change('x', () => { d.colors[0].name = `Kept ${k}`; }), read: d => d.colors.map(c => [c.hex, c.name]) },
  '3d': { edit: (d, k) => d.change('x', x => x.update([d.parts[0].id], () => ({ name: `Kept ${k}` }))), read: d => [d.parts.map(p => [p.name, p.color, p.p.map(v => +v.toFixed(3))]), Object.values(d.gens).map(g => g.params)] },
  font: { edit: (d, k) => d.change('x', () => { d.info = { ...d.info, family: `Kept ${k}` }; }), read: d => [d.info.family, d.glyphs.length] },
  video: { edit: (d, k) => d.change('x', () => { d.clips[0].opacity = k / 10; }), read: d => [d.clips.map(c => c.opacity), d.tracks.length] },
  audio: { edit: (d, k) => d.change('x', () => { d.clips[0].gain = -k; }), read: d => d.clips.map(c => c.gain) },
  midi: { edit: (d, k) => d.change('x', () => { d.tracks[0].notes[0].pitch = 60 + k; }), read: d => d.tracks.map(tr => tr.notes.length + tr.notes[0].pitch) },
  music: { edit: (d, k) => d.change('x', () => { d.tracks[0].vol = -k; }), read: d => [d.tracks.map(tr => tr.vol), d.clips.length], tile: '.start-recent .recent' },
  subtitle: { edit: (d, k) => d.change('x', () => d.set(d.cues[0].id, { text: `Kept ${k}` })), read: d => d.cues.map(c => c.text) },
  website: { edit: (d, k) => d.change('x', () => { d.pages[0].title = `Kept ${k}`; }), read: d => [d.pages[0].title, d.pages[0].bodyHtml.length] },
  text: { edit: (d, k) => d.change('x', x => { x.text += `Kept ${k}`; }), read: d => d.text },
  hex: { edit: (d, k) => d.change('x', () => d.overwrite(k, new Uint8Array([k]))), read: async d => [...new Uint8Array(await d.toBlob().slice(0, 9).arrayBuffer())] },
  ebook: { edit: (d, k) => d.change('x', () => { d.meta.title = `Kept ${k}`; }), read: d => [d.meta.title, d.chapters.length] },
  archive: { edit: (d, k) => d.change('x', () => { d.comment = `Kept ${k}`; }), read: async d => [d.comment, d.entries.map(e => e.path), (await d.entries[0].content.data()).size] },
};
// Words typed into a box that is still open: open one with the caret in it, or key: the text tool; text: where its words end up
const TYPING = {
  document: { open: () => documentStudio.editor.focus(), text: d => d.body },
  presentation: { key: 't', text: d => d.slides[0].objects.map(o => o.paras) },
  logo: { key: 't', text: d => d.objects.map(o => o.text) },
  photo: { key: 't', text: d => d.objects.map(o => o.text) },
  diagram: { open: () => diagramStudio.viewer.startEditing(diagramStudio.state.active.data.nodes[0].id), text: d => d.data.nodes.map(n => n.text) },
  design: { open: async () => { await designStudio.actions.addText(); designStudio.viewer.startEdit(designStudio.state.active.objects.at(-1)); }, text: d => d.objects.map(o => o.text) },
  meme: { open: () => memeStudio.viewer.startEdit(memeStudio.state.active.objects.find(o => o.type === 'text')), text: d => d.objects.map(o => o.text) },
  animation: { open: () => animationStudio.viewer.editText(animationStudio.state.active.s.layers.find(l => l.type === 'text')), text: d => d.s.layers.map(l => l.text) },
  resume: { open: () => { const s = resumeStudio.state.active.data.sections.find(x => x.items?.length); resumeStudio.viewer.startEditing(`i:${s.id}:${s.items[0].id}:title`); }, text: d => d.data.sections },
  invoice: { open: () => invoiceStudio.viewer.startEditing(`item.${invoiceStudio.state.active.data.items[0].id}.name`), text: d => d.data.items },
  website: { open: () => { const v = websiteStudio.viewer; v.startEditing(v.fdoc.querySelector('p')); }, text: d => d.pages[0].bodyHtml },
  text: { open: () => document.querySelector('.cm-content, textarea, [contenteditable]')?.focus(), text: d => d.text },
};
const TILE = '.start-unsaved .recent, .start-lost .recent, .mm-lost .recent, .start-drafts .btn.primary';
const DROP = '.start-unsaved .recent-x, .start-lost .recent-x, .mm-lost .recent-x, .start-drafts .btn:not(.primary)';

const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const { context, active, start } = await starter(browser, base);
let bad = 0;

async function check(app) {
  const { edit, read, tile = TILE } = APPS[app], g = GLOBAL[app], ctx = await context(), errors = [];
  let what = 'open';
  const change = (page, k) => page.evaluate(`(async () => { const d = window.${g}.state.active; await (${edit})(d, ${k}); })()`);
  const now = async page => JSON.stringify(await page.evaluate(`(async () => (${read})(window.${g}.state.active))()`));
  const must = (good, info) => { if (!good) throw new Error(info); };
  const visit = async () => { const p = await ctx.newPage(); await p.goto(`${base}/${app}/`); await p.waitForFunction(k => window[k]?.state, g); return p; };
  const back = async (page, want) => {
    await page.locator(tile).first().click({ timeout: 6000 });
    await active(page, app, 15000);
    await page.waitForFunction(k => window[k].state.active.dirty, g, { timeout: 3000 });
    const got = await now(page);
    must(got === want, `came back as ${got.slice(0, 200)}, was ${want.slice(0, 200)}`);
  };
  const vanish = page => { errors.push(...page.errors.filter(e => !/Failed to load resource/.test(e))); return page.close({ runBeforeUnload: false }); };
  try {
    let page = await start(ctx, app);
    const at = await now(page);
    what = 'the change comes back after a crash';
    await change(page, 1);
    const one = await now(page);
    must(one !== at, `nothing changed: ${one.slice(0, 100)}`);
    await page.waitForTimeout(4800);
    await vanish(page);
    page = await visit();
    await back(page, one);
    what = 'it is still there after a crash right after restoring';
    await vanish(page);
    page = await visit();
    await back(page, one);
    what = 'a change right before the page is hidden is kept';
    await page.waitForTimeout(1200);
    await change(page, 2);
    const two = await now(page);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(900);
    await vanish(page);
    page = await visit();
    await back(page, two);
    if (TYPING[app]) {
      what = 'words typed into an open box are kept';
      if (TYPING[app].key) {      // the text tool, and a click where the text goes
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press(TYPING[app].key);
        await page.mouse.click(640, 460);
      } else await page.evaluate(`(${TYPING[app].open})()`);
      await page.waitForTimeout(400);
      await page.keyboard.type('typed words');
      await page.waitForTimeout(4600);
      await vanish(page);
      page = await visit();
      await page.locator(tile).first().click({ timeout: 6000 });
      await active(page, app, 15000);
      const text = JSON.stringify(await page.evaluate(`(${TYPING[app].text})(window.${g}.state.active)`));
      must(text.includes('typed words'), text.slice(0, 200));
      await page.waitForTimeout(300);
    }
    what = 'full storage is reported';
    await page.evaluate(() => {
      window.realPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    });
    await change(page, 1);
    await page.locator('.toast', { hasText: 'This browser has no room' }).waitFor({ timeout: 8000 });
    await page.evaluate(() => { IDBObjectStore.prototype.put = window.realPut; });
    what = 'the last copy is still there, and discarding asks first';
    await vanish(page);
    page = await visit();
    const x = page.locator(tile === TILE ? DROP : `${tile} .recent-x`).first();
    await x.waitFor({ state: 'attached', timeout: 6000 });
    await x.evaluate(n => n.click());
    await page.locator('.dialog .btn.danger, .dialog .danger').first().waitFor({ timeout: 4000 });
    await page.locator('.dialog .btn.danger, .dialog .danger').first().click();
    await page.waitForFunction(s => !document.querySelector(s), tile, { timeout: 6000 });
    await vanish(page);
    what = 'no errors';
    must(!errors.length, errors.join(' | '));
    console.log(`✓ ${app}`);
  } catch (err) { bad++; console.log(`✗ ${app}: ${what}: ${err.message.split('\n').slice(0, 2).join(' ')}`); }
  await ctx.close();
}

// ─── Recordings: a tab that dies in the middle of one ─────────────────────────
const TAKES = {
  audio: { begin: async p => { await p.evaluate(() => { audioStudio.toggleRecord(); }); await p.waitForFunction(() => audioStudio.state.recording); }, length: () => { const d = audioStudio.state.active; return d.end(d.clips[0]) - d.clips[0].startSec; }, tile: TILE },
  music: { begin: async p => { await p.evaluate(() => { const m = musicStudio; m.state.countIn = 0; m.blankSong(); m.actions.addTrack('audio'); m.record(); }); await p.waitForFunction(() => musicStudio.state.recording && musicStudio.recorder.take); }, length: () => { const s = musicStudio.state.active; return s.clips[0].len * s.spb; }, tile: '.start-recent .recent' },
};
async function recording(app) {
  const ctx = await context(), { begin, length, tile } = TAKES[app];
  try {
    let page = await ctx.newPage();
    await page.goto(`${base}/${app}/`);
    await page.waitForFunction(g => window[g]?.state, GLOBAL[app]);
    await begin(page);
    await page.waitForTimeout(5000);
    const other = await ctx.newPage();
    await other.goto(`${base}/${app}/`); await other.waitForTimeout(800);
    if (await other.locator(tile, { hasText: /Recording|Voice/ }).count()) throw new Error('offered while it is still running');
    await other.close();
    await page.close({ runBeforeUnload: false });
    page = await ctx.newPage();
    await page.goto(`${base}/${app}/`);
    await page.locator(tile, { hasText: /Recording|Voice/ }).first().click({ timeout: 8000 });
    await active(page, app, 15000);
    const seconds = await page.evaluate(length);
    if (!(seconds > 2.8 && seconds < 7)) throw new Error(`${seconds} seconds came back`);
    if (page.errors.length) throw new Error(page.errors.join(' | '));
    console.log(`✓ ${app}: a recording cut off by a crash comes back (${seconds.toFixed(1)} s)`);
  } catch (err) { bad++; console.log(`✗ ${app}: recording: ${err.message.split('\n')[0]}`); }
  await ctx.close();
}

const missing = Object.keys(GLOBAL).filter(a => !APPS[a] && a !== 'screen-recorder');
if (missing.length) { bad++; console.log(`✗ not checked: ${missing.join(', ')}. Add them to APPS.`); }
const jobs = [...Object.keys(APPS).filter(a => !only.length || only.includes(a)).map(a => () => check(a)), ...Object.keys(TAKES).filter(a => !only.length || only.includes(a)).map(a => () => recording(a))];
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); }));
await browser.close();
if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('All fine');
