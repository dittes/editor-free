// Files stay on the device, for every editor. Usage: node shared/tests/private.mjs [app,app… [page]]
// LEARN=1 leaves the server on and prints the library files an editor asks for later (the list LATER in shared/suite.js).
// A first visit online, then the server is switched off and the editor has to open a file, and save it as a PDF, without it.
// All the while every request is written down: none may go to another address or carry data with it, and the
// page's own Content-Security-Policy must not have had to stop anything.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const ROOT = path.resolve(process.env.SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'));   // SITE=folder tests the published form made by _src/speed.mjs
const all = fs.readdirSync(ROOT).filter(d => fs.existsSync(path.join(ROOT, d, 'sw.js')));
const apps = process.argv[2] ? process.argv[2].split(',') : all;

// ─── A server that can be switched off ───────────────────────────────────────
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', wasm: 'application/wasm' };
function serve() {
  const s = { off: false, got: [] };
  s.http = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (s.off) { req.socket.destroy(); return; }
    s.got.push({ method: req.method, path: p, body: Number(req.headers['content-length'] || 0) });
    let f = path.join(ROOT, p);
    if (p.endsWith('/')) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f).slice(1)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => s.http.listen(0, '127.0.0.1', () => r(s)));
}

// ─── One small file per editor ───────────────────────────────────────────────
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w = 60, h = 40) {
  const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(t.length + 8); o.writeUInt32BE(data.length); t.copy(o, 4); o.writeUInt32BE(crc(t), t.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2], 8);
  const rows = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) => [x * 4, y * 6, 120]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
function wav() {
  const n = 8000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(n, 24); b.writeUInt32LE(n * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 4)), 44 + i * 2);
  return b;
}
function zip() {
  const name = Buffer.from('note.txt'), data = Buffer.from('hello'), local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc(data), 14); local.writeUInt32LE(5, 18); local.writeUInt32LE(5, 22); local.writeUInt16LE(8, 26);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc(data), 16); central.writeUInt32LE(5, 20); central.writeUInt32LE(5, 24); central.writeUInt16LE(8, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(54, 12); end.writeUInt32LE(43, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const midi = Buffer.from('4d546864000000060000000100604d54726b0000001000903c4060803c4000904040 60804040'.replace(/\s/g, ''), 'hex');
midi.writeUInt32BE(midi.length - 22 + 4, 18);
const picture = ['x.png', 'image/png', png()], table = ['x.csv', 'text/csv', Buffer.from('Month,Sales\nJan,3\nFeb,5\nMar,4\n')], text = ['x.txt', 'text/plain', Buffer.from('Hello\n\nThis is a text.\n')];
const MIDI = ['x.mid', 'audio/midi', Buffer.concat([midi, Buffer.from('00ff2f00', 'hex')])];
const SAMPLE = {
  pdf: ['x.pdf', 'application/pdf', pdf], document: text, ebook: text, text, spreadsheet: table, chart: table, diagram: ['x.txt', 'text/plain', Buffer.from('Boss\n  Anna\n  Ben\n')],
  photo: picture, design: picture, drawing: picture, meme: picture, animation: picture, color: picture, hex: picture, video: picture, audio: ['x.wav', 'audio/wav', wav()],
  subtitle: ['x.srt', 'application/x-subrip', Buffer.from('1\n00:00:01,000 --> 00:00:03,000\nHello there.\n')], midi: MIDI, music: MIDI, archive: ['x.zip', 'application/zip', zip()], website: ['x.html', 'text/html', Buffer.from('<h1>Hello</h1><p>Text</p>')],
  logo: ['x.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="60" height="60" fill="red"/></svg>')],
  font: ['x.ttf', 'font/ttf', fs.readFileSync(path.join(ROOT, 'resume/vendor/fonts/Inter-Bold.ttf'))],
};
const START = { resume: '?task=new', invoice: '?task=new', presentation: '?new=pitch', 'qr-code': '?' };   // no small file to open: start a new one

const ASKS = new Set(['resume', 'invoice', 'ebook']);   // how to start or import: take what they suggest
const PRINTS = new Set(['ebook', 'website']);   // their PDF comes from the browser's print dialog: only the file itself is checked

// ─── The check ───────────────────────────────────────────────────────────────
const browser = await pw.chromium.launch();
const AT_ONCE = Math.max(2, Math.min(6, os.cpus().length));
let passed = 0, failures = 0;
async function app(id) {
  const s = await serve(), origin = `http://localhost:${s.http.address().port}`, url = `${origin}/${id}/`;
  const ctx = await browser.newContext({ locale: 'en-GB', acceptDownloads: true }), bad = [];
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });   // the editors skip offline use in tests
    delete window.showSaveFilePicker;   // a plain download instead of the system's save dialog
    addEventListener('securitypolicyviolation', e => console.log(`BLOCKED ${e.effectiveDirective} ${e.blockedURI}`));
  });
  ctx.on('request', r => {
    const u = r.url();
    if (/^(blob|data|about):/.test(u)) return;
    if (!u.startsWith(origin)) bad.push(`goes to another address: ${u}`);
    if (r.method() !== 'GET' && r.method() !== 'HEAD') bad.push(`sends data: ${r.method()} ${u}`);
  });
  const page = await ctx.newPage();
  page.on('console', m => m.text().startsWith('BLOCKED') && bad.push(m.text()));
  const failed = new Set();
  page.on('requestfailed', r => s.off && failed.add(r.url().replace(origin, '')));
  page.on('pageerror', e => bad.push(`error: ${e.message}`));
  try {
    await page.goto(url);
    await page.evaluate(async () => { const sw = (await navigator.serviceWorker.ready).active; if (sw.state !== 'activated') await new Promise(r => sw.addEventListener('statechange', () => sw.state === 'activated' && r())); });
    // shared/suite.js then fetches what saving needs, once the page is quiet
    await page.waitForFunction(id => localStorage.getItem(`editorfree.offline.${id}`), id, { timeout: 30000 }).catch(() => bad.push('never got ready for offline use'));
    await page.waitForTimeout(300);
    const link = await page.evaluate(() => document.querySelector('a.sb-privacy')?.href);
    if (link !== `${origin}/private-files/`) bad.push(`link to the test page: ${link}`);
    const stopped = await page.evaluate(() => { // the browser itself has to refuse other addresses; checked here so that nothing is really sent
      const seen = new Promise(r => { addEventListener('securitypolicyviolation', e => { e.stopImmediatePropagation(); r(true); }, { capture: true, once: true }); setTimeout(r, 1500, false); });
      fetch('https://other.invalid/', { method: 'POST', body: 'x' }).catch(() => {});
      return seen;
    });
    if (!stopped) bad.push('the page allows other addresses');
    bad.splice(0, bad.length, ...bad.filter(b => !b.includes('other.invalid')));
    const seen = s.got.length;
    if (!process.env.LEARN) { s.off = true; s.http.closeAllConnections(); }
    let query = START[id] || '';
    if (SAMPLE[id]) {
      const [name, type, bytes] = SAMPLE[id];
      const key = await page.evaluate(async ([name, type, b64]) => (await import('../shared/entry.js')).send([new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type })]), [name, type, bytes.toString('base64')]);
      query = `?task=open&files=${key}`;
    }
    await page.goto(url + query);
    if (query) {
      if (id === 'qr-code') { await page.waitForFunction(() => window.qrStudio); await page.evaluate(() => window.qrStudio.newCode('wifi', { template: 'wifi' })); await page.waitForTimeout(500); await page.keyboard.type('Guest'); await page.waitForTimeout(500); }
      if (ASKS.has(id)) await page.locator('.dialog .btn.primary').last().click({ timeout: 10000 });
      await page.waitForFunction(() => / – [A-Z][\w-]*( Studio)?$/.test(document.title), null, { timeout: 20000 })
        .catch(() => page.title().then(t => bad.push(`the file did not open offline (title: ${t})`)));
      // Some editors ask first (format, pages): take what they suggest
      const saves = async (what, start) => {
        const down = page.waitForEvent('download', { timeout: 15000 }).then(() => true, () => false);
        await page.keyboard.press('Escape');
        await start();
        await page.locator('.dialog .btn.primary').last().click({ timeout: 2500 }).catch(() => {});
        if (!await down) bad.push(`${what} not saved offline: ${(await page.locator('.toast, .dialog').allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 160)}`);
      };
      await saves('its own format', () => page.keyboard.press('Control+s'));
      if (!PRINTS.has(id)) await saves('PDF', () => page.evaluate(async () => { (await import('../shared/export.js')).savePdf(); }));
    } else { // Screen Recorder: nothing to save without a recording, but what saving needs has to be there
      await page.waitForSelector('#suitePop', { state: 'attached' });
      await page.evaluate(() => import('../shared/vendor/pdf-lib/pdf-lib.esm.min.js')).catch(() => bad.push('the PDF library is missing offline'));
    }
    if (process.env.LEARN) console.log(`  ${id} fetched later: ${[...new Set(s.got.slice(seen).map(r => r.path).filter(p => p.includes('/vendor/')))].join(' ')}`);
  } catch (err) { bad.push(err.message.split('\n')[0]); }
  if (s.got.some(r => r.body)) bad.push('the server received data');
  console.log(`${bad.length ? '✗' : '✓'} ${id}${bad.length ? `\n    ${[...new Set(bad)].join('\n    ')}` : ''}${bad.length && failed.size ? `\n    not there without a connection: ${[...failed].join(' ')}` : ''}`);
  bad.length ? failures++ : passed++;
  await ctx.close(); s.http.close(); s.http.closeAllConnections();
}
for (let i = 0; i < apps.length; i += AT_ONCE) await Promise.all(apps.slice(i, i + AT_ONCE).map(app));

// ─── The page that explains the two tests ─────────────────────────────────────
async function pageTest() {
  const s = await serve(), origin = `http://localhost:${s.http.address().port}`, bad = [];
  const ctx = await browser.newContext({ locale: 'de-DE' });
  await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  const page = await ctx.newPage();
  page.on('pageerror', e => bad.push(e.message));
  const is = (what, good) => good || bad.push(what);
  await page.goto(`${origin}/de/`);
  await page.click('.drop-private .check');
  await page.waitForURL('**/de/dateien-bleiben-privat/');
  await page.selectOption('#proofApp', 'photo');
  const [editor] = await Promise.all([ctx.waitForEvent('page'), page.click('#proofOpen')]);
  await page.waitForSelector('#stateReady.good', { timeout: 40000 }).catch(() => bad.push('never says that the editor is ready'));
  is('names the editor', (await page.textContent('#stateReady')).startsWith('Photo Studio'));
  is('editor links back in German', (await editor.getAttribute('.start-privacy .check-note', 'href')).endsWith('/de/dateien-bleiben-privat/') && await editor.textContent('.start-privacy .check-note') === 'So prüfst du das');
  await ctx.setOffline(true);
  await page.waitForSelector('#stateNet.good', { timeout: 5000 }).catch(() => bad.push('does not notice being offline'));
  await ctx.setOffline(false);
  await page.click('#count button');
  is('count switched off', await page.evaluate(() => localStorage.getItem('editorfree.nostats')) === '1');
  await page.click('#count button');
  is('count switched on', await page.evaluate(() => localStorage.getItem('editorfree.nostats')) === null);
  for (const p of ['/private-files/', '/fr/fichiers-prives/', '/es/archivos-privados/', '/cs/soukrome-soubory/', '/pl/prywatne-pliki/']) {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(origin + p);
    is(`${p} fits a phone`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  console.log(`${bad.length ? '✗' : '✓'} the page with the two tests${bad.length ? `\n    ${bad.join('\n    ')}` : ''}`);
  if (bad.length) failures++;
  await ctx.close(); s.http.close(); s.http.closeAllConnections();
}
if (!process.argv[2] || process.argv[3] === 'page') await pageTest();
await browser.close();
console.log(`${passed} of ${apps.length} editors work without a connection and send nothing`);
process.exit(failures ? 1 : 0);
