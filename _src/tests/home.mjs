// Main page: files get the right suggestions and every suggested editor really opens them; search; all languages.
//   python3 _src/tests/make-fixtures.py /tmp/fx && node _src/tests/home.mjs /tmp/fx
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const fx = path.resolve(process.argv[2]), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 8781, base = `http://localhost:${PORT}`;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const f = n => path.join(fx, n), put = (n, data) => { fs.writeFileSync(f(n), data); return n; };
fs.copyFileSync(path.join(root, 'favicon.svg'), f('icon.svg'));
fs.copyFileSync(path.join(root, 'resume/vendor/fonts/Inter-Regular.ttf'), f('Inter.ttf'));
put('song.mid', Buffer.from('4d546864000000060000000100604d54726b0000001400903c4060803c0000903e4060803e0000ff2f00', 'hex'));
put('flow.mmd', 'flowchart TD\n  A[Start] --> B[End]\n');
put('data.bin', Buffer.from([0, 1, 2, 3, 250, 251]));
put('notes', 'Just some words without an ending.\n');
put('old.qqq', Buffer.from('0102030405ff00fe0102', 'hex'));
put('photos.rar', Buffer.from('526172211a0701000102', 'hex'));
put('photos.7z', Buffer.from('377abcaf271c0004', 'hex'));

const browser = await chromium.launch();
let bad = 0;
const report = (ok, name, note = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, note); };
const jobs = [];
const test = (name, fn, opts = {}) => jobs.push(async () => {
  const ctx = await browser.newContext({ locale: 'en-US', ...opts }), page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push(`${r.status()} ${r.url()}`); });
  try { const note = await fn(page); report(!errors.length, name, errors.join(' | ') || note || ''); } catch (err) { report(false, name, `${err.message.split('\n')[0]} ${errors.join(' | ')}`); }
  await ctx.close();
});
const is = (got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${JSON.stringify(got)} instead of ${JSON.stringify(want)}`); };
const choose = async (page, files) => { await page.setInputFiles('#file', files.map(f)); await page.waitForSelector('#result:not([hidden])'); };
const offered = page => page.$$eval('.fit', n => n.map(x => x.querySelector('img').getAttribute('src').split('/')[1]));
const quick = page => page.$$eval('.quick .task span', n => n.map(x => x.textContent));

// Files and the editors offered for them, best first. An editor with "?" depends on the content and is not opened here.
const CASES = [
  [['a.pdf'], ['pdf', 'resume?', 'invoice?']], [['w.docx'], ['document', 'ebook', 'resume?']], [['d.csv'], ['spreadsheet', 'chart', 'text', 'diagram']],
  [['d.json'], ['text', 'spreadsheet', 'chart', 'resume?']], [['x.jpg'], ['photo', 'pdf', 'design', 'drawing', 'meme', 'logo', 'animation', 'color', 'video', 'qr-code?', '3d?']], [['p.heic'], ['photo']],
  [['g.gif'], ['animation', 'meme', 'photo', 'drawing']], [['v.webm'], ['video', 'animation', 'audio', 'meme', 'subtitle']], [['s.mp3'], ['audio', 'music', 'video', 'subtitle']], [['s.srt'], ['subtitle', 'text', 'video']],
  [['icon.svg'], ['logo', 'drawing', 'text', 'color', '3d?']], [['Inter.ttf'], ['font']], [['song.mid'], ['midi', 'music']], [['z.zip'], ['archive', 'website?']],
  [['h.html'], ['website', 'text', 'document', 'ebook']], [['xr.xml'], ['text', 'invoice', 'diagram?']], [['flow.mmd'], ['diagram', 'text']], [['data.bin'], ['hex']], [['notes'], ['text', 'document', 'ebook']],
  [['a.pdf', 'x.jpg'], ['pdf']], [['x.jpg', 'y.jpg'], ['photo', 'pdf', 'design', 'drawing', 'meme', 'logo', 'animation', 'color', 'video', 'qr-code?', '3d?']],
];
for (const [files, want] of CASES) {
  test(`${files.join(' + ')}: suggestions`, async page => { await page.goto(base); await choose(page, files); is(await offered(page), want.map(x => x.replace('?', ''))); });
  // With two files only the ones that treat them differently from one file.
  for (const app of want.filter(x => !x.endsWith('?') && (files.length === 1 || ['photo', 'pdf', 'animation'].includes(x)))) {
    test(`${files.join(' + ')} opens in ${app}`, async page => {
      await page.goto(`${base}/de/`);
      await choose(page, files);
      await page.click(`.fit:has(img[src="/${app}/icons/icon.svg"])`);
      await page.waitForURL(u => u.pathname === `/${app}/`);
      await page.waitForFunction(() => document.querySelector('.dialog') || Object.entries(window).some(([k, v]) => /(Studio|Recorder)$/.test(k) && v?.state?.active));
      is(await page.evaluate(() => document.documentElement.lang), 'de');
      await page.waitForFunction(() => !location.search);
    });
  }
}
test('tasks for one PDF, two PDFs and mixed files', async page => {
  await page.goto(base);
  await choose(page, ['a.pdf']); is(await quick(page), ['Merge PDF', 'Compress PDF', 'Sign PDF', 'Split PDF', 'PDF to Word', 'PDF to JPG', 'Create ZIP']);
  await choose(page, ['a.pdf', 'b.pdf']); await page.waitForFunction(() => document.querySelector('.file-row h2').textContent.includes('2 files')); is(await quick(page), ['Merge PDF', 'Create ZIP']);
  await page.click('.quick .task >> text=Merge PDF');
  await page.waitForFunction(() => { try { return window.pdfStudio.state.active.pages.length === 5; } catch { return false; } });
});
test('files that fit no editor together, and unknown files', async page => {
  await page.goto(base);
  await choose(page, ['s.mp3', 'a.pdf']);
  is([await offered(page), await quick(page), (await page.textContent('.no-fit')).includes('ZIP')], [[], ['Create ZIP'], true]);
  await choose(page, ['old.qqq']);
  await page.waitForFunction(() => document.querySelector('.file-row h2').textContent.includes('old.qqq'));
  is([await offered(page), (await page.textContent('.no-fit')).startsWith('There is no editor')], [[], true]);
  await page.click('.general button');
  await page.waitForFunction(() => { try { return window.hexStudio.state.active.name === 'old.qqq'; } catch { return false; } });
});
test('RAR and 7z go to Archive Studio', async page => {
  await page.goto(base);
  for (const name of ['photos.rar', 'photos.7z']) { await choose(page, [name]); await page.waitForFunction(n => document.querySelector('.file-row h2').textContent.includes(n), name); is(await offered(page), ['archive']); }
});
test('a new ZIP keeps the names of files without an ending', async page => {
  await page.goto(base);
  await choose(page, ['notes', 'a.pdf']);
  await page.click('.quick .task >> text=Create ZIP');
  await page.waitForFunction(() => { try { return window.archiveStudio.state.active.entries.length === 2; } catch { return false; } });
  is(await page.evaluate(() => window.archiveStudio.state.active.entries.map(e => e.path).sort()), ['a.pdf', 'notes']);
});
test('drop, folder and paste', async page => {
  await page.goto(base);
  const send = (type, name) => page.evaluate(([t, n]) => {
    const d = new DataTransfer(); d.items.add(new File(['a,b\n1,2\n'], n, { type: 'text/csv' }));
    document.body.dispatchEvent(t === 'paste' ? new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }) : new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true }));
  }, [type, name]);
  await send('dragenter', 'one.csv');
  is(await page.evaluate(() => document.body.classList.contains('dragging')), true);
  await send('drop', 'one.csv');
  await page.waitForSelector('text=Open one.csv with');
  is(await page.evaluate(() => [document.body.classList.contains('dragging'), document.activeElement.tagName]), [false, 'H2']);
  await send('paste', 'two.csv');
  await page.waitForSelector('text=Open two.csv with');
  await page.evaluate(() => { DataTransferItem.prototype.webkitGetAsEntry = () => ({ isDirectory: true }); });
  await send('drop', 'folder');
  await page.waitForSelector('.drop-note');
});
test('back button', async page => {
  await page.goto(base);
  await choose(page, ['d.csv']);
  await page.click('.fit.first');
  await page.waitForURL('**/spreadsheet/**');
  await page.goBack();
  is(await page.evaluate(() => document.querySelector('#drop').classList.contains('busy')), false);
});
test('search', async page => {
  await page.goto(base);
  const top = async q => { await page.fill('#search', q); return page.$$eval('#hits a', n => n.map(x => x.getAttribute('href'))); };
  const want = { sign: '/sign-pdf/', excel: '/spreadsheet/', 'powerpoint': '/presentation/', '.mp4': '/video/', mp3: '/audio/', docx: '/document/', pdf: '/pdf/', photoshop: '/photo/', 'qr': '/qr-code/', lebenslauf: '/resume/', 'merge pdf': '/merge-pdf/', epub: '/ebook/', psd: '/drawing/', notepad: '/text/' };
  const wrong = [];
  for (const [q, first] of Object.entries(want)) { const got = await top(q); if (got[0] !== first) wrong.push(`${q}: ${got.slice(0, 3)}`); }
  is(wrong, []);
  is((await top('sign')).includes('/website/'), false);
  is(await top('zzzz'), []);
  is(await page.isVisible('.no-fit'), true);
  await page.press('#search', 'Escape');
  is(await page.isVisible('#groups'), true);
  await page.keyboard.press('Tab'); await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  await page.keyboard.type('excel');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/spreadsheet/');
});
test('a link to one editor opens its features', async page => { await page.goto(`${base}/#pdf`); await page.waitForFunction(() => { const d = document.getElementById('pdf'); return d.open && Math.abs(d.getBoundingClientRect().top) < 400; }); });
const ui = { de: ['unterschreiben', '/de/pdf-unterschreiben/'], fr: ['signer', '/fr/signer-pdf/'], es: ['firmar', '/es/firmar-pdf/'], cs: ['podepsat', '/cs/podepsat-pdf/'], pl: ['podpisz', null], en: ['sign', '/sign-pdf/'] };
for (const [lang, [q, href]] of Object.entries(ui)) for (const w of [360, 820, 1280]) {
  test(`${lang} at ${w} px`, async page => {
    await page.goto(`${base}/${lang === 'en' ? '' : `${lang}/`}`);
    const fits = async what => is([what, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)], [what, true]);
    await fits('page');
    await page.fill('#search', q);
    if (href) is(await page.$$eval('#hits a', (n, h) => n.slice(0, 2).some(x => x.getAttribute('href') === h), href), true);
    await fits('search');
    await choose(page, ['x.jpg']);
    await fits('result');
    is(await page.$$eval('img', n => n.filter(i => i.complete && !i.naturalWidth).length), 0);
    is(await page.evaluate(() => /undefined|\{\w+\}/.test(document.body.innerText)), false);
  }, { viewport: { width: w, height: 800 } });
}
test('without JavaScript', async page => { await page.goto(base); is([await page.isVisible('#searchBox'), await page.getAttribute('#choose', 'href'), await page.locator('.shot-card').count() > 25], [false, '#apps', true]); }, { javaScriptEnabled: false });

await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await jobs.shift()(); }));
await browser.close();
server.kill();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
