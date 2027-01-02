// Opens every entry page with real files and checks that the right tool opens with them.
//   python3 _src/tests/make-fixtures.py /tmp/fx && node _src/tests/entries.mjs /tmp/fx [language] [screenshot folder]
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [fx, lang = 'en', shots] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 8791 + ['en', 'de', 'fr', 'es', 'cs', 'pl'].indexOf(lang), base = `http://localhost:${PORT}`;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));

const slug = {};
for (const m of fs.readFileSync(path.join(root, `_src/entries/${lang}.txt`), 'utf8').matchAll(/^== ([\w-]+) \| ([\w-]+) \|/gm)) slug[m[1]] = m[2];
const url = id => `${base}${lang === 'en' ? '' : `/${lang}`}/${slug[id]}/`;
const f = (...n) => n.map(x => path.join(fx, x));

// [entry, files, check run in the editor, dialog expected, download expected after pressing the main button]
const S = { pdf: 'pdfStudio', photo: 'photoStudio', video: 'videoStudio', audio: 'audioStudio', text: 'textStudio', site: 'websiteStudio', doc: 'documentStudio',
  meme: 'memeStudio', anim: 'animationStudio', rec: 'screenRecorder', arc: 'archiveStudio', inv: 'invoiceStudio', music: 'musicStudio', col: 'colorStudio', sub: 'subtitleStudio', des: 'designStudio' };
const CASES = [
  ['merge-pdf', f('a.pdf', 'b.pdf'), `${S.pdf}.state.active.pages.length === 5 && document.body.classList.contains('organize')`],
  ['merge-pdf', f('a.pdf', 'x.jpg'), `${S.pdf}.state.active.pages.length === 4`],
  ['compress-pdf', f('a.pdf'), `${S.pdf}.state.active.name === 'a.pdf'`, 1],
  ['sign-pdf', f('a.pdf'), `!!document.querySelector('.sig-dialog')`, 1],
  ['split-pdf', f('a.pdf'), `${S.pdf}.state.active.pages.length === 3`, 1, /-split\.zip$/],
  ['jpg-to-pdf', f('x.jpg', 'y.jpg'), `true`, 1, null, `${S.pdf}.state.active?.pages.length === 2`],
  ['pdf-to-jpg', f('a.pdf'), `[...document.querySelectorAll('.dialog [aria-checked="true"]')].some(b => b.textContent === 'JPG')`, 1, /-images\.zip$/],
  ['pdf-to-word', f('a.pdf'), `${S.pdf}.state.active.name === 'a.pdf'`, 1, /a\.docx$/],
  ['word-to-pdf', f('w.docx'), `${S.doc}.state.active.name.startsWith('w')`, 1, /w\.pdf$/],
  ['csv', f('d.csv'), `(window.sheetStudio || window.spreadsheetStudio).state.active.name.startsWith('d')`],
  ['compress-image', f('x.jpg'), `${S.photo}.state.active.name === 'x.jpg'`, 1, /x.*\.jpe?g$/],
  ['compress-image', f('x.jpg', 'y.jpg'), `document.querySelectorAll('.batch-item').length === 2`, 1, /\.zip$/],
  ['resize-image', f('x.jpg'), `${S.photo}.state.active.name === 'x.jpg'`, 1],
  ['heic-to-jpg', f('p.heic'), `document.querySelector('.format-card.on strong').textContent === 'JPG'`, 1, /p\.jpg$/],
  ['heic-to-jpg', f('p.heic', 'q.heic'), `document.querySelectorAll('.batch-item').length === 2`, 1, /\.zip$/],
  ['jpg', f('x.jpg'), `${S.photo}.state.active.name === 'x.jpg'`],
  // The real model: the cat stays, the corner of the picture becomes transparent.
  ['remove-background', f('cat.jpg'), `${S.photo}.state.active.name === 'cat.jpg'`, 1, null,
    `${S.photo}.state.active.cutout && (() => { const d = ${S.photo}.state.active, s = d.outputSize, c = ${S.photo}.ops.renderDoc(d, { width: s.w, height: s.h }), x = c.getContext('2d'), a = (u, v) => x.getImageData(Math.round(u * s.w), Math.round(v * s.h), 1, 1).data[3]; return a(.02, .02) < 5 && a(.5, .6) > 250; })()`],
  ['compress-video', f('v.webm'), `${S.video}.state.active.clips.length > 0 && !!document.querySelector('.res-est')`, 1],
  ['trim-video', f('v.webm'), `!!document.querySelector('.trim-track')`, 1],
  ['add-subtitles', f('v.webm', 's.srt'), `${S.sub}.state.active.media.kind === 'video' && ${S.sub}.state.active.cues.length === 2`, 1],
  ['shift-subtitles', f('s.srt'), `${S.sub}.state.active.cues.length === 2`, 1],
  ['srt-to-vtt', f('s.srt'), `document.querySelector('.exp-prev').textContent.startsWith('WEBVTT')`, 1, /s\.vtt$/],
  ['translate-subtitles', f('s.srt'), `${S.sub}.state.view === 'translate'`, 1],
  ['mp4-to-gif', f('v.webm'), `[...document.querySelectorAll('.dialog [aria-checked="true"]')].some(b => b.textContent === 'GIF')`, 1, /\.gif$/],
  ['mp4-to-mp3', f('v.webm'), `${S.audio}.state.active.name.endsWith('.mp3')`, 1, /v\.mp3$/],
  ['mp3', f('s.mp3'), `${S.audio}.state.active.name.startsWith('s')`],
  ['json-formatter', f('d.json'), `${S.text}.state.active.language === 'json' && !!document.querySelector('.valid.ok')`, 1],
  ['xml', f('d.xml'), `${S.text}.state.active.language === 'xml'`],
  ['sql', f('d.sql'), `${S.text}.state.active.language === 'sql'`],
  ['compare-text', f('t1.txt', 't2.txt'), `${S.text}.state.active.viewMode === 'diff' && ${S.text}.state.active.diffRightText.includes('2')`],
  ['html', f('h.html'), `${S.site}.state.active.pages.length === 1`],
  ['meme-maker', f('x.jpg'), `${S.meme}.state.active.name === 'x' && ${S.meme}.state.active.assets.size === 1`],
  ['gif-caption', f('g.gif'), `${S.meme}.timing(${S.meme}.state.active).dur > 0`],
  ['gif-editor', f('g.gif'), `${S.anim}.state.active.s.layers[0].frames.length === 10`],
  ['images-to-gif', f('x.jpg', 'y.jpg'), `document.querySelectorAll('.pc-strip > *').length === 2`, 1, null, `${S.anim}.state.active?.s.layers[0].frames.length === 2`],
  ['compress-gif', f('g.gif'), `document.querySelector('.ex-tabs [aria-checked=true]').dataset.format === 'gif' && !document.querySelector('.export-dlg .primary').disabled`, 1, /g\.gif$/],
  ['open-zip', f('z.zip'), `${S.arc}.state.active.root.count === 2`],
  ['open-rar', [path.join(root, 'archive/tests/files/rar5.rar')], `${S.arc}.state.active.root.count === 6`],
  ['open-7z', ['vol.7z.001', 'vol.7z.002'].map(n => path.join(root, 'archive/tests/files', n)), `${S.arc}.state.active.root.count === 6`],
  ['create-zip', f('t1.txt', 'x.jpg'), `${S.arc}.state.active.root.count === 2 && ${S.arc}.state.active.dirty`],
  ['zip-password', f('z.zip'), `!!document.querySelector('.dialog input[type=password]') && ${S.arc}.state.active.root.count === 2`, 1],
  ['zip-password', f('t1.txt', 't2.txt'), `!!document.querySelector('.dialog input[type=password]') && ${S.arc}.state.active.dirty`, 1],
  ['open-xrechnung', f('xr.xml'), `!!${S.inv}.state.active && ${S.inv}.state.active.data.items.length > 0`],
  ['palette-from-image', f('x.jpg'), `${S.col}.state.view === 'image' && ${S.col}.state.active.colors.length === 5`],
];
const BLANK = [['json-formatter', `${S.text}.state.active.language === 'json'`], ['xml', `!!${S.text}.state.active`], ['sql', `${S.text}.state.active.language === 'sql'`],
  ['compare-text', `${S.text}.state.active.viewMode === 'diff'`], ['html', `!!document.querySelector('.tpl-grid')`],
  ['meme-maker', `!!${S.meme}.state.active && ${S.meme}.sidebar.view !== 'layers'`], ['create-invoice', `!!document.querySelector('.gal-dialog')`],
  ['record-screen', `${S.rec}.state.active.phase === 'setup' && ${S.rec}.state.active.want.screen && ${S.rec}.state.active.want.camera`],
  ['record-webcam', `${S.rec}.state.active.phase === 'setup' && !${S.rec}.state.active.want.screen && ${S.rec}.state.active.want.camera`],
  ['song-generator', `document.querySelectorAll('.make-dlg .tiles:first-of-type .tile').length >= 10`],
  ...[['flyer-maker', 'flyer'], ['business-card-maker', 'card'], ['certificate-maker', 'certificate']].map(([id, cat]) => [id, `document.querySelector('.chip[aria-pressed=true]')?.dataset.cat === '${cat}'`]),
  ['contrast-checker', `${S.col}.state.view === 'contrast'`], ['gradient-generator', `${S.col}.state.view === 'gradient'`]];

// A check may throw while the editor is still loading: that means "not yet".
const soon = c => `(() => { try { return !!(${c}); } catch { return false; } })()`;
const browser = await chromium.launch();
let bad = 0;
const report = (ok, name, note = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, note); };

const jobs = [];
const session = fn => jobs.push(() => run(fn));
async function run(fn) {
  const ctx = await browser.newContext({ acceptDownloads: true, locale: 'en-US' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  // Playwright cannot answer the native save dialog; without it the editors download the file.
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push(`${r.status()} ${r.url()}`); });
  try { await fn(page, errors); } finally { await ctx.close(); }
}

for (const [id, files, check, dialog, download, after] of CASES) session(async (page, errors) => {
  const name = `${id} (${files.map(x => path.basename(x)).join(', ')})`;
  try {
    await page.goto(url(id));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#choose')]);
    await chooser.setFiles(files);
    await page.waitForURL(u => !u.pathname.includes(slug[id]));
    if (dialog) await page.waitForSelector('.dialog', { timeout: 20000 });
    await page.waitForFunction(soon(check), null, { timeout: 20000 });
    const left = await page.evaluate(() => new Promise(r => { const q = indexedDB.open('editorfree-entry', 1); q.onsuccess = () => { const g = q.result.transaction('files').objectStore('files').count(); g.onsuccess = () => r(g.result); }; }));
    if (left) throw new Error('the file is still in the hand-over store');
    if (page.url().includes('?')) throw new Error(`address not cleaned: ${page.url()}`);
    if (lang !== await page.evaluate(() => document.documentElement.lang)) throw new Error('editor opened in another language');
    const untranslated = await page.evaluate(() => window.__missingStrings ? window.__missingStrings().filter(s => !/^([A-Z0-9]+|Logo|ZUGFeRD|XRechnung|English|Deutsch|Français|Español|Čeština|Polski)$/.test(s)) : []);
    if (lang !== 'en' && untranslated.length) throw new Error(`untranslated: ${untranslated.slice(0, 5).join(' / ')}`);
    if (shots) { await page.waitForTimeout(600); await page.screenshot({ path: path.join(shots, `${lang}-${id}-${files.length}.png`) }); }
    let note = '';
    if (download || after) {
      const got = download && page.waitForEvent('download', { timeout: 60000 });
      await page.locator('.dialog .dlg-footer .primary, .dialog button.primary').last().click();
      if (got) { note = (await got).suggestedFilename(); if (!download.test(note)) throw new Error(`downloaded ${note}`); }
      if (after) await page.waitForFunction(soon(after), null, { timeout: id === 'remove-background' ? 120000 : 20000 });
    }
    report(!errors.length, name, errors.join(' | ') || note);
  } catch (err) { report(false, name, `${err.message.split('\n')[0]} ${errors.join(' | ')}`); }
});

for (const [id, check] of BLANK) session(async (page, errors) => {
  try {
    await page.goto(url(id));
    await page.click('.drop .blank, .drop.start .btn');
    await page.waitForFunction(soon(check), null, { timeout: 15000 });
    if (lang !== await page.evaluate(() => document.documentElement.lang)) throw new Error('editor opened in another language');
    if (shots) { await page.waitForTimeout(800); await page.screenshot({ path: path.join(shots, `${lang}-${id}-0.png`) }); }
    report(!errors.length, `${id} without a file`, errors.join(' | '));
  } catch (err) { report(false, `${id} without a file`, `${err.message.split('\n')[0]} ${errors.join(' | ')}`); }
});

// Dropping a file, and a browser that cannot store the file: the tool waits for one opened in the editor.
session(async (page, errors) => {
  try {
    await page.goto(url('compress-pdf'));
    const dt = await page.evaluateHandle(b64 => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'a.pdf', { type: 'application/pdf' })); return d; }, fs.readFileSync(f('a.pdf')[0]).toString('base64'));
    await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
    await page.waitForSelector('.dialog .compress-now', { timeout: 15000 });
    await page.goto(`${base}/pdf/?task=compress`);
    await page.waitForSelector('.start-card');
    if (await page.$('.dialog')) throw new Error('dialog without a document');
    const bytes = [...fs.readFileSync(f('a.pdf')[0])];
    await page.evaluate(b => window.pdfStudio.openBytes(new Uint8Array(b), 'a.pdf'), bytes);
    await page.waitForSelector('.dialog .compress-now', { timeout: 15000 });
    report(!errors.length, 'drop and fallback', errors.join(' | '));
  } catch (err) { report(false, 'drop and fallback', err.message.split('\n')[0]); }
});

// Text on GIF without a stored file: the picture opened in the editor is used, no second file picker.
session(async (page, errors) => {
  try {
    let pickers = 0;
    page.on('filechooser', () => { pickers++; });
    await page.goto(`${base}/meme/?task=gif`);
    await page.waitForSelector('.start-card');
    await page.evaluate(b => window.memeStudio.openFile(new File([new Uint8Array(b)], 'x.jpg', { type: 'image/jpeg' })), [...fs.readFileSync(f('x.jpg')[0])]);
    await page.waitForFunction(() => window.memeStudio.state.active?.motion.kind === 'shake');
    report(!pickers && !errors.length, 'text on GIF fallback', errors.join(' | '));
  } catch (err) { report(false, 'text on GIF fallback', err.message.split('\n')[0]); }
});

// Switching the page back to English also switches the editors.
session(async (page, errors) => {
  try {
    await page.goto(`${base}/de/pdf-zusammenfuegen/`);
    await page.evaluate(() => localStorage.setItem('editorfree.lang', 'de'));
    await page.click('details.lang summary');
    await page.click('.lang-menu a[hreflang=en]');
    await page.waitForURL(u => u.pathname === '/merge-pdf/');
    await page.goto(`${base}/pdf/`);
    await page.waitForSelector('.start-card');
    const got = await page.evaluate(() => document.documentElement.lang);
    report(got === 'en' && !errors.length, 'language switch', got);
  } catch (err) { report(false, 'language switch', err.message.split('\n')[0]); }
});

// Every template link opens a document or a dialog.
const templates = fs.readFileSync(path.join(root, new URL(url('templates')).pathname, 'index.html'), 'utf8').match(/<section class="[^"]*tpl-sec[\s\S]*<\/section>/)[0];
for (const [, l] of templates.matchAll(/href="([^"]+\?[^"]+)"/g)) session(async (page, errors) => {
  try {
    await page.goto(base + l.replaceAll('&amp;', '&'));
    await page.waitForFunction(() => document.querySelector('.dialog') || Object.keys(window).some(k => /Studio$/.test(k) && window[k]?.state?.active), null, { timeout: 15000 });
    report(!errors.length, l, errors.join(' | '));
  } catch (err) { report(false, l, `${err.message.split('\n')[0]} ${errors.join(' | ')}`); }
});

// Four at a time: more makes the video cases slow enough to time out.
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); }));

// Links of all generated pages point to something that exists.
{
  const pages = ['index.html', ...['de', 'fr', 'es', 'cs', 'pl'].map(l => `${l}/index.html`)];
  for (const u of fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8').matchAll(/<loc>https:\/\/editor-free\.com(\/[^<]*)<\/loc>/g)) pages.push(`${u[1].slice(1)}index.html`);
  const missing = new Set();
  for (const p of new Set(pages)) {
    if (!fs.existsSync(path.join(root, p))) { missing.add(p); continue; }
    for (const m of fs.readFileSync(path.join(root, p), 'utf8').matchAll(/(?:href|src)="(?:https:\/\/editor-free\.com)?(\/[^"?#]*)/g)) {
      const t = path.join(root, m[1].endsWith('/') ? `${m[1]}index.html` : m[1]);
      if (!fs.existsSync(t)) missing.add(`${p} → ${m[1]}`);
    }
  }
  report(!missing.size, `links on ${new Set(pages).size} pages`, [...missing].slice(0, 10).join(', '));
}

await browser.close();
server.kill();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
