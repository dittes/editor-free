// Takes the editors' pictures for the main page: assets/shots/<app>.webp
//   node _src/shots.mjs            all of them
//   node _src/shots.mjs pdf chart  only these
// Needs Playwright, ffmpeg, and Pillow for the WebP files. Run it again when an editor looks different. The pictures are
// English and light in every language. Sample pictures in _src/shots/: "Mountain lake" was drawn in Drawing Studio;
// "Coffee" and "Cat" come from scikit-image's sample data (public domain, CC0).
import { createRequire } from 'module';
import { execFileSync, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import os from 'os';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'assets/shots');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-')), PORT = 8787 + process.pid % 1000, W = 1120, H = 700;
const pic = n => path.join(root, '_src/shots', n);
const put = (name, data) => { const f = path.join(tmp, name); fs.writeFileSync(f, data); return f; };

// ─── Sample files ───
/** A podcast-like recording: syllables, words and pauses, so that the waveform looks like speech. */
function speech(name, secs, seed) {
  const sr = 22050, pcm = new Int16Array(sr * secs);
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let t = 0.1; t < secs - 1;) {
    for (let n = 2 + rnd() * 6; n > 0; n--) {
      const len = 0.09 + rnd() * 0.2, vol = 0.25 + rnd() * 0.6, hz = 110 + rnd() * 60;
      for (let i = 0; i < len * sr; i++) { const x = i / sr, k = Math.floor((t + x) * sr); if (k < pcm.length) pcm[k] = 32000 * vol * Math.sin(Math.PI * x / len) ** 1.5 * (Math.sin(6.283 * hz * x) * 0.6 + Math.sin(6.283 * hz * 5 * x) * 0.25 + (rnd() - 0.5) * 0.3); }
      t += len + 0.02;
    }
    t += 0.15 + rnd() * (rnd() < 0.2 ? 1.6 : 0.4);
  }
  const h = Buffer.alloc(44); h.write('RIFF'); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length * 2, 40);
  return put(name, Buffer.concat([h, Buffer.from(pcm.buffer)]));
}
const clip = (picture, name, zoom) => {
  const f = path.join(tmp, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', pic(picture), '-t', '6', '-r', '24', '-vf', `scale=2560:-2,zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1280x720:fps=24`, '-c:v', 'libvpx', '-b:v', '3M', f]);
  return f;
};
const CODE = `import { readFile, writeFile } from 'node:fs/promises';

/** Adds up what each customer has ordered. */
export function totals(orders) {
  const sums = new Map();
  for (const { customer, items } of orders) {
    const sum = items.reduce((n, i) => n + i.price * i.amount, 0);
    sums.set(customer, (sums.get(customer) ?? 0) + sum);
  }
  return [...sums].sort((a, b) => b[1] - a[1]);
}

const orders = JSON.parse(await readFile('orders.json', 'utf8'));
const lines = totals(orders).map(([name, sum]) => \`\${name}: \${sum.toFixed(2)} €\`);
await writeFile('totals.txt', lines.join('\\n'));
console.log(\`\${lines.length} customers\`);
`;
const CODE2 = CODE.replace('/** Adds up what each customer has ordered. */', '/** Adds up what each customer has ordered, without returns. */').replace("    const sum = items.reduce", "    if (items.every(i => i.returned)) continue;\n    const sum = items.reduce").replace("'totals.txt'", "'report/totals.txt'").replace('} customers`', '} customers written`');

// ─── One recipe per editor: address, then what to do there ───
const open = (page, files) => page.evaluate(() => 0).then(async () => {
  const dt = await page.evaluateHandle(list => { const d = new DataTransfer(); for (const { name, type, b64 } of list) d.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type })); return d; },
    files.map(f => ({ name: path.basename(f), type: { jpg: 'image/jpeg', wav: 'audio/wav', webm: 'video/webm', zip: 'application/zip', png: 'image/png' }[f.split('.').pop()] || '', b64: fs.readFileSync(f).toString('base64') })));
  for (const type of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent('body', type, { dataTransfer: dt });
});
const SHOTS = {
  pdf: { q: '?new=registration' },
  document: { q: '?new=letter' },
  spreadsheet: { q: '?new=pnl' },
  presentation: { q: '?new=pitch', run: p => p.evaluate(() => { const d = window.slideStudio.state.active; d.goto(d.slides[3].id); }) },
  chart: { run: p => p.evaluate(() => { const s = window.chartStudio; return s.openSample(s.SAMPLES[0].id); }) },
  invoice: { run: p => p.evaluate(() => window.invoiceStudio.create({ sample: true })) },
  resume: { run: p => p.evaluate(() => { const s = window.resumeStudio; s.addDoc(new s.ResumeDoc(s.sampleData('modern'))); }) },
  ebook: { q: '?new=novel', run: async p => {
    const [title, author] = await p.locator('.dialog input[type=text], .dialog input:not([type])').all();
    await title.fill('The Lighthouse Keeper'); await author.fill('Emma Clarke');
    await p.click('.dialog .dlg-footer .primary');
    await p.waitForTimeout(1500);
    await p.mouse.click(420, 286);
    await p.keyboard.type('The lamp had burned for ninety years, and in all that time only four people had known how to clean it.');
    await p.keyboard.press('Enter');
    await p.keyboard.type('Anna was the fifth. She climbed the hundred and twelve steps each evening with a cloth over her shoulder and a flask of tea in her coat, and she counted them out loud, because her father had.');
    await p.keyboard.press('Enter');
    await p.keyboard.type('On the night the ship came, she stopped at ninety-one.');
  } },
  photo: { run: p => open(p, [pic('Coffee.jpg')]) },
  design: { q: '?new=fl-summer', wait: 3000 },
  drawing: { run: p => open(p, [pic('Mountain lake.jpg')]) },
  meme: { run: async p => {
    await open(p, [pic('Cat.jpg')]);
    await p.waitForFunction(() => window.memeStudio.state.active);
    await p.evaluate(() => { const d = window.memeStudio.state.active, a = d.objects.filter(l => l.type === 'text'); d.change('Text', () => { a[0].text = 'You opened a tin'; a[1].text = 'It was not for me'; }); });
  } },
  logo: { run: p => p.evaluate(async () => { const { TEMPLATES } = await import('/logo/js/templates.js'); await window.logoStudio.actions.applyTemplate(TEMPLATES.find(x => x.id === 'stacked-mountain'), 'Northpeak', { newTab: true }); }) },
  color: { run: p => open(p, [pic('Mountain lake.jpg')]) },
  '3d': { q: '?new=castle', wait: 6000, run: p => p.evaluate(async () => { const s = window.threeStudio; while (!s.state.active?.parts.length) await new Promise(r => setTimeout(r, 100)); await s.actions.addModel('gear'); await s.actions.addModel('name-tag', { text: 'Emma' }); const d = s.state.active, ids = [...d.selection]; d.select([]); s.viewer.fit(); d.select(ids); }) },
  font: { run: p => p.click('.dialog .dlg-footer .primary'), q: '?task=template', wait: 6000 },
  diagram: { q: '?new=flowchart' },
  'qr-code': { run: p => p.evaluate(() => { const s = window.qrStudio; s.newCode('url', { fields: s.SAMPLES.url, template: s.TEMPLATES[4].id }); }) },
  video: { run: async p => { await open(p, [clip('Mountain lake.jpg', 'Lake.webm', '1+in/600'), clip('Coffee.jpg', 'Breakfast.webm', '1.2-in/900')]); } },
  subtitle: { run: async p => { await p.evaluate(() => window.subtitleStudio.actions.openSample('travel').then(() => 1)); } },
  'screen-recorder': { run: async p => {
    // A drawn screen and a drawn person instead of real sources.
    await p.evaluate(async screen => {
      const img = new Image(); img.src = screen; await img.decode();
      const loop = (w, h, draw) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'); const f = () => draw(g); f(); setInterval(f, 40); return c.captureStream(25); };
      const face = g => {
        const bg = g.createLinearGradient(0, 0, 0, 480); bg.addColorStop(0, '#fde68a'); bg.addColorStop(1, '#fb923c'); g.fillStyle = bg; g.fillRect(0, 0, 640, 480);
        const dot = (x, y, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
        dot(320, 500, 170, 150, '#1e3a5f'); dot(320, 205, 108, 112, '#4a2c1a'); dot(320, 240, 90, 105, '#f5c9a3'); dot(320, 150, 96, 44, '#4a2c1a');
        dot(288, 232, 8, 11, '#1c1c21'); dot(352, 232, 8, 11, '#1c1c21');
        g.strokeStyle = '#8b3a2b'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(320, 268, 36, 0.35, 2.8); g.stroke();
      };
      navigator.mediaDevices.getDisplayMedia = async () => loop(1600, 1000, g => g.drawImage(img, 0, 0, 1600, 1000));
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async o => (o.video ? loop(640, 480, face) : real(o));
      window.screenRecorder.setSetting('countdown', 0);
    }, `data:image/webp;base64,${fs.readFileSync(path.join(out, 'website.webp')).toString('base64')}`);
    await p.click('[data-task="both"]');
    await p.waitForTimeout(1500);
    await p.click('#recordBtn');
    await p.waitForTimeout(4000);
    await p.keyboard.press('r');
    await p.waitForFunction(() => window.screenRecorder.state.active.phase === 'ready');
  } },
  animation: { q: '?template=birthday' },
  audio: { run: async p => { await open(p, [speech('Host.wav', 48, 7)]);
    await p.waitForFunction(() => window.audioStudio.state.active);
    const b64 = fs.readFileSync(speech('Guest.wav', 48, 99)).toString('base64');
    await p.evaluate(async b => {
      const s = window.audioStudio; s.actions.addTrack?.();
      const tracks = s.state.active.tracks;
      await s.importFiles([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'Guest.wav', { type: 'audio/wav' })], { trackId: tracks.at(-1).id, at: 0 });
    }, b64);
  } },
  music: { run: p => p.evaluate(() => window.musicStudio.fromTemplate('lofi')) },
  midi: { q: '?new=pop' },
  website: { q: '?new=restaurant' },
  text: { run: p => p.evaluate(([a, b]) => window.textStudio.newComparison(a, b, { name: 'totals.js', language: 'javascript' }), [CODE, CODE2]) },
  hex: { run: p => open(p, [path.join(root, 'assets/icon-192.png')]) },
  archive: { run: async p => {
    const zip = path.join(tmp, 'Holiday.zip');
    execFileSync('python3', ['-c', `import sys, zipfile
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
for n, f in (('Photos/Mountain lake.jpg', 2), ('Photos/Breakfast.jpg', 3), ('Photos/Cat.jpg', 4)): z.write(sys.argv[f], n)
z.writestr('Tickets/Train to Interlaken.pdf', '%PDF-1.4 ' + 'x' * 48213)
z.writestr('Tickets/Hotel booking.pdf', '%PDF-1.4 ' + 'y' * 90122)
z.writestr('Budget.csv', 'Item,Amount\\n' + 'Hotel,120\\n' * 40)
z.writestr('Packing list.txt', 'Boots, rain jacket, sun cream, map\\n' * 9)
z.close()`, zip, pic('Mountain lake.jpg'), pic('Coffee.jpg'), pic('Cat.jpg')]);
    await open(p, [zip]);
    await p.waitForTimeout(800);
    await p.getByText('Photos', { exact: true }).last().dblclick();
    await p.waitForTimeout(500);
    await p.getByText('Mountain lake.jpg').last().click();
  } },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
fs.mkdirSync(out, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
for (const app of names) {
  const s = SHOTS[app], ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'en-US', colorScheme: 'light', deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => console.log(app, 'error:', e.message));
  try {
    await page.goto(`http://localhost:${PORT}/${app}/${s.q || ''}`);
    await page.waitForSelector('#suiteBtn');
    await page.waitForTimeout(1200);
    await s.run?.(page);
    await page.waitForTimeout(s.wait || 2500);
    await page.addStyleTag({ content: '.toast, .toasts, #toasts { display: none !important; }' });
    const png = path.join(tmp, `${app}.png`);
    await page.screenshot({ path: png });
    execFileSync('python3', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").resize((800,500),Image.LANCZOS).save(sys.argv[2],quality=82,method=6)', png, path.join(out, `${app}.webp`)]);
    console.log(app, fs.statSync(path.join(out, `${app}.webp`)).size);
  } catch (err) { console.log('FAIL', app, err.message.split('\n')[0]); }
  await ctx.close();
}
await browser.close();
server.kill();
fs.rmSync(tmp, { recursive: true });
