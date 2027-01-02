// Opens any editor with something in it. Used by open-in.mjs and names.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The object every editor puts on the window for tests. */
export const GLOBAL = Object.fromEntries(fs.readdirSync(ROOT).filter(d => fs.existsSync(path.join(ROOT, d, 'sw.js')))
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
async function browserFiles(browser, base) {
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
/** Everything needed to start editors in one browser. `lang` is the language of the interface. */
export async function starter(browser, base, lang = 'en') {
  const F = await browserFiles(browser, base);
  const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
  const PNG = file('holiday.png', 'image/png', F.png);
  /** What each editor starts with: a file, an address or a script in the page. */
  const START = {
    pdf: file('report.pdf', 'application/pdf', F.pdf), document: file('notes.md', 'text/markdown', enc(TEXT)), spreadsheet: file('sales.csv', 'text/csv', enc(CSV)), chart: file('sales.csv', 'text/csv', enc(CSV)),
    presentation: PNG, resume: file('ada.json', 'application/json', enc(RESUME)), invoice: '@invoiceStudio.create({ sample: true })', photo: PNG, design: PNG, drawing: PNG, meme: PNG,
    animation: '?new=320x240', video: file('clip.webm', 'video/webm', F.webm), subtitle: file('talk.srt', 'application/x-subrip', enc('1\n00:00:01,000 --> 00:00:03,000\nHello there.\n\n2\n00:00:04,000 --> 00:00:06,000\nHow are you?\n')), 'screen-recorder': '@record', audio: file('tone.wav', 'audio/wav', wav()), midi: '@midi', music: '?new=beat',
    logo: file('mark.svg', 'image/svg+xml', enc(SVG)), color: PNG, font: '?task=template', '3d': '?new=name-tag', website: file('index.html', 'text/html', enc(HTML)), text: file('table.csv', 'text/csv', enc(CSV)),
    hex: PNG, diagram: file('plan.mmd', 'text/plain', enc('flowchart TD\n  a["Start"] --> b["End"]\n')), 'qr-code': '@qr', ebook: file('book.md', 'text/markdown', enc(TEXT)), archive: '@archive',
  };

  async function context(more = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, locale: 'en-GB', ...more });
    await ctx.addInitScript(l => { if (location.protocol === 'about:') return; localStorage.setItem('editorfree.lang', l); localStorage.setItem('screenrecorder.settings', '{"countdown":0}'); }, lang);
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
      const id = await input.evaluate(async i => (await import('/shared/entry.js')).send(i.files));
      await page.goto(`${base}/${app}/?task=open&files=${id}`);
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
  return { START, context, active, agree, start };
}
