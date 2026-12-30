// "Open in…": makes something in every editor, sends it through the menu to every editor listed there
// and checks that it arrives. Usage: node shared/tests/open-in.mjs [baseUrl] [editor,editor…] [screenshot folder]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = process.argv[2] || 'http://localhost:8765', shots = process.argv[4];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let passed = 0; const failed = [];
const ok = (what, good, info = '') => { if (good) passed++; else failed.push(what); console.log(good ? '✓' : '✗', what, good ? info : `← ${info}`); };

/** The object every editor puts on the window for tests. */
const GLOBAL = Object.fromEntries(fs.readdirSync(ROOT).filter(d => fs.existsSync(path.join(ROOT, d, 'sw.js')))
  .map(d => [d, /^window\.(\w+(?:Studio|Recorder)) = \{/m.exec(fs.readFileSync(path.join(ROOT, d, 'js/app.js'), 'utf8'))[1]]));

// ─── Something to start with ──────────────────────────────────────────────────
const enc = s => Buffer.from(s);
const wav = () => {
  const n = 44100, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / 16)), 44 + i * 2);
  return b;
};
const CSV = 'Month,Sales\nJanuary,120\nFebruary,180\nMarch,150\n';
const TEXT = '# A small report\n\nThe first paragraph says hello to Zoë.\n\n- one\n- two\n';
const HTML = '<!DOCTYPE html><html lang="en"><head><title>Bakery</title></head><body><section><h1>Bakery Müller</h1><p>Fresh bread every day.</p></section></body></html>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><circle cx="100" cy="100" r="80" fill="#e11d48"/><rect x="60" y="60" width="80" height="80" fill="#1d4ed8"/></svg>';
const RESUME = JSON.stringify({ basics: { name: 'Ada Example', label: 'Engineer', email: 'ada@example.com' }, work: [{ name: 'Acme', position: 'Engineer', startDate: '2020-01' }] });
/** Files that only a browser can make: a picture, a PDF and a short video with sound. */
async function browserFiles() {
  const page = await browser.newPage();
  await page.goto(`${base}/imprint/`);
  const files = await page.evaluate(async () => {
    const b64 = async blob => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    document.body.append(c);
    const g = c.getContext('2d'), draw = k => { g.fillStyle = `hsl(${k * 3} 70% 60%)`; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.fillRect(100 + k * 2, 150, 200, 150); };
    draw(0);
    const png = await b64(await new Promise(r => c.toBlob(r)));
    const L = await import('/shared/vendor/pdf-lib/pdf-lib.esm.min.js'), pdf = await L.PDFDocument.create(), font = await pdf.embedFont('Helvetica');
    for (const s of ['First page of the report', 'Second page of the report']) pdf.addPage([595, 842]).drawText(s, { x: 60, y: 740, size: 24, font });
    const ctx = new AudioContext(), osc = ctx.createOscillator(), dest = ctx.createMediaStreamDestination();
    osc.connect(dest); osc.start();
    const rec = new MediaRecorder(new MediaStream([...c.captureStream(25).getTracks(), ...dest.stream.getTracks()]), { mimeType: 'video/webm;codecs=vp8,opus' }), parts = [];
    rec.ondataavailable = e => parts.push(e.data);
    rec.start();
    for (let k = 0; k < 40; k++) { draw(k); await new Promise(r => setTimeout(r, 40)); }
    await new Promise(r => { rec.onstop = r; rec.stop(); });
    return { png, pdf: await b64(new Blob([await pdf.save()])), webm: await b64(new Blob(parts)) };
  });
  await page.close();
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v, 'base64')]));
}
const F = await browserFiles();
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
const PNG = file('holiday.png', 'image/png', F.png);
/** What each editor starts with: a file, an address or a script in the page. */
const START = {
  pdf: file('report.pdf', 'application/pdf', F.pdf), document: file('notes.md', 'text/markdown', enc(TEXT)), spreadsheet: file('sales.csv', 'text/csv', enc(CSV)), chart: file('sales.csv', 'text/csv', enc(CSV)),
  presentation: PNG, resume: file('ada.json', 'application/json', enc(RESUME)), invoice: '@invoiceStudio.create({ sample: true })', photo: PNG, drawing: PNG, meme: PNG,
  animation: '?new=320x240', video: file('clip.webm', 'video/webm', F.webm), 'screen-recorder': '@record', audio: file('tone.wav', 'audio/wav', wav()), midi: '@midi', music: '?new=beat',
  logo: file('mark.svg', 'image/svg+xml', enc(SVG)), color: PNG, font: '?task=template', website: file('index.html', 'text/html', enc(HTML)), text: file('table.csv', 'text/csv', enc(CSV)),
  hex: PNG, diagram: file('plan.mmd', 'text/plain', enc('flowchart TD\n  a["Start"] --> b["End"]\n')), 'qr-code': '@qr', ebook: file('book.md', 'text/markdown', enc(TEXT)), archive: '@archive',
};

async function context() {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, locale: 'en-GB' });
  await ctx.addInitScript(() => { if (location.protocol === 'about:') return; localStorage.setItem('editorfree.lang', 'en'); localStorage.setItem('screenrecorder.settings', '{"countdown":0}'); });
  ctx.on('page', page => {
    page.errors = [];
    page.setDefaultTimeout(30000);
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('console', m => m.type() === 'error' && page.errors.push(m.text()));
  });
  return ctx;
}
const active = (page, app, timeout = 45000) => page.waitForFunction(([g, id]) => {
  if (!window[g]) return false;
  const s = window[g].state, d = s.active || s.docs?.find(x => x);
  return !!d && (id !== 'video' || d.clips.length > 0) && !document.querySelector('.progress-backdrop');
}, [GLOBAL[app], app], { timeout });
/** Editors that ask something first get their suggested answer. */
const agree = async page => { const b = page.locator('.dialog .btn.primary, dialog .btn.primary'); if (await b.count()) await b.last().click().catch(() => {}); };

async function start(ctx, app) {
  const s = START[app], page = await ctx.newPage();
  await page.goto(`${base}/${app}/${typeof s === 'string' && s[0] === '?' ? s : ''}`);
  await page.waitForFunction(g => window[g] && document.querySelector('#efExport'), GLOBAL[app]);
  if (typeof s !== 'string') {
    const input = await page.evaluateHandle(() => { const i = document.createElement('input'); i.type = 'file'; document.body.append(i); return i; });
    await input.setInputFiles(s);
    await input.evaluate(async i => { const { send } = await import('/shared/entry.js'); location.assign(`?task=open&files=${await send(i.files)}`); });
    await page.waitForTimeout(300);
    await page.waitForFunction(g => window[g], GLOBAL[app]);
  } else if (s === '@record') {
    await page.click('[data-task="camera"]');
    await page.waitForFunction(() => screenRecorder.state.active?.session?.streams.camera);
    await page.waitForTimeout(500);
    await page.click('#recordBtn');
    await page.waitForTimeout(2500);
    await page.click('#stopBtn');
    await page.waitForFunction(() => screenRecorder.state.active?.phase === 'ready');
  } else if (s === '@qr') {
    await page.evaluate(() => { qrStudio.newCode('url', { fields: { url: 'https://example.com' } }); });
  } else if (s === '@midi') {
    await page.goto(`${base}/midi/?new=${/id: '([\w-]+)'/.exec(fs.readFileSync(path.join(ROOT, 'midi/js/templates.js'), 'utf8'))[1]}`);
  } else if (s === '@archive') {
    await page.evaluate(async png => {
      const { newArchive, addItems, ops } = archiveStudio;
      newArchive();
      await addItems(ops.fromFileList([new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], 'holiday.png', { type: 'image/png' })]));
    }, F.png.toString('base64'));
    await page.waitForFunction(() => archiveStudio.state.active?.entries.length);
    await page.evaluate(() => archiveStudio.viewer.showEntries([archiveStudio.state.active.entries[0].id]));
  } else if (s[0] === '@') await page.evaluate(code => { void eval(code); }, s.slice(1));
  for (let i = 0; i < 40 && !await page.evaluate(g => !!window[g]?.state.active, GLOBAL[app]); i++) { await agree(page); await page.waitForTimeout(250); }
  await active(page, app);
  await page.waitForTimeout(500);
  return page;
}

const rows = page => page.evaluate(() => [...document.querySelectorAll('.menu .submenu .menu-item')].map(n => ({ name: n.querySelector('.mi-label').textContent, hint: n.querySelector('.mi-key').textContent, icon: n.querySelector('img')?.src || '' })));
async function openMenu(page) {
  await page.keyboard.press('Escape');
  await page.click('#efExport');
  await page.locator('.menu > .menu-item', { hasText: 'Open in…' }).hover();
  await page.waitForSelector('.menu .submenu .menu-item', { timeout: 5000 });
  return rows(page);
}
const toasts = page => page.evaluate(() => [...document.querySelectorAll('.toast.error, .toast.warn')].map(n => n.textContent));

async function run(app) {
  const ctx = await context();
  try {
    const page = await start(ctx, app), list = await openMenu(page);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${app}.png`) }); }
    ok(`${app}: menu`, list.length > 0, list.map(r => `${r.name}${r.hint ? ` ${r.hint}` : ''}`).join(', '));
    for (const [i, row] of list.entries()) {
      const to = new URL(row.icon).pathname.split('/').at(-3), what = `${app} → ${to}${row.hint ? ` (${row.hint})` : ''}`;
      try {
        if (i) await openMenu(page);
        const popup = ctx.waitForEvent('page', { timeout: 90000 });
        await page.locator('.menu .submenu .menu-item').nth(i).click();
        // When making the file took too long for the browser, one more click is needed
        const again = page.locator('.btn.primary', { hasText: /^Open / });
        const asked = again.waitFor({ timeout: 90000 }).then(() => again.click(), () => {});
        const tab = await popup;
        void asked;
        await tab.waitForFunction(g => window[g], GLOBAL[to]);
        for (let k = 0; k < 60 && !await tab.evaluate(g => !!window[g].state.active, GLOBAL[to]); k++) { await agree(tab); await tab.waitForTimeout(250); }
        await active(tab, to);
        await tab.waitForTimeout(400);
        const info = await tab.evaluate(g => window[g].state.active.name, GLOBAL[to]), bad = [...await toasts(tab), ...await toasts(page), ...tab.errors, ...page.errors];
        ok(what, !bad.length && !/[?&](task|files)=/.test(tab.url()), bad.join(' | ') || info);
        if (shots) await tab.screenshot({ path: path.join(shots, `${app}-${to}.png`) });
        page.errors.length = 0;
        await tab.close();
      } catch (err) {
        ok(what, false, `${err.message.split('\n')[0]} ${(await toasts(page)).join(' | ')} ${page.errors.join(' | ')}`);
        for (const p of ctx.pages()) if (p !== page) await p.close();
        page.errors.length = 0;
      }
    }
  } catch (err) { ok(app, false, err.message.split('\n')[0]); }
  await ctx.close();
}

/** Work without an open document, a blocked tab, blocked storage and every language. */
async function special() {
  const ctx = await context(), page = await ctx.newPage();
  await page.goto(`${base}/photo/`);
  await page.waitForFunction(() => window.photoStudio && document.querySelector('#efExport'));
  await page.click('#efExport');
  ok('nothing open: menu entry is grey', await page.locator('.menu > .menu-item.disabled', { hasText: 'Open in…' }).count() === 1);
  await page.close();
  const work = await start(ctx, 'photo');
  await work.evaluate(() => { const real = window.open; window.open = () => { window.open = real; return null; }; });
  await openMenu(work);
  await work.locator('.menu .submenu .menu-item', { hasText: 'Meme Studio' }).click();
  const popup = ctx.waitForEvent('page');
  await work.locator('.btn.primary', { hasText: 'Open Meme Studio' }).click();
  const tab = await popup;
  await tab.waitForFunction(() => window.memeStudio);
  await active(tab, 'meme');
  ok('blocked tab: one more click opens it', true);
  await tab.close();
  await work.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new Error('off'); }; });
  await openMenu(work);
  await work.locator('.menu .submenu .menu-item', { hasText: 'Meme Studio' }).click();
  await work.waitForSelector('.toast.error');
  ok('no storage: says what to do instead', /Export it/.test(await work.textContent('.toast.error')));
  // On a phone the menu drills down instead of opening beside
  await work.setViewportSize({ width: 390, height: 800 });
  await work.waitForFunction(() => document.body.classList.contains('mobile'));
  await work.keyboard.press('Escape');
  await work.click('#efExport');
  await work.locator('.menu > .menu-item', { hasText: 'Open in…' }).click();
  await work.waitForSelector('.menu > .menu-back');
  ok('phone: menu fits', await work.evaluate(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.querySelectorAll('.menu > .menu-item img').length > 3; }));
  if (shots) await work.screenshot({ path: path.join(shots, 'phone.png') });
  await ctx.close();
  const src = fs.readFileSync(path.join(ROOT, 'shared/open-in.js'), 'utf8'), TEXT = new Function(`return ${/const TEXT = (\{[^]*?\n\});/.exec(src)[1]}`)();
  const keys = o => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map(x => `${k}.${x}`) : k));
  for (const l of ['de', 'fr', 'es', 'cs', 'pl']) ok(`${l}: texts complete`, TEXT[l] && keys(TEXT[l]).join() === keys(TEXT.en).join());
}

const apps = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : Object.keys(GLOBAL);
const missing = Object.keys(GLOBAL).filter(a => !START[a]);
ok('every editor is tested', !missing.length, missing.join(', '));
const queue = [...apps, ...(apps.length > 5 || apps.includes('photo') ? [special] : [])];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const x = queue.shift(); await (typeof x === 'string' ? run(x) : x().catch(err => ok('special cases', false, err.message.split('\n')[0]))); } }));
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed${failed.length ? `:\n  ${failed.join('\n  ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
