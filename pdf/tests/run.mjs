// PDF Studio browser tests (Playwright + Chrome). Every exported file is checked
// independently with Python (pypdf, pdfplumber) via verify.py.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node tests/run.mjs [http://localhost:8130/pdf/]
//
// Set CHROME=/path/to/chrome and PLAYWRIGHT=/path/to/playwright-core/index.mjs if needed.
//
// Text with letters outside Western European encoding (ł, ř, Cyrillic, Greek) is
// written with the embedded DejaVu Sans font; these tests cover every feature that does so.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.argv[2] || 'http://localhost:8130/pdf/';
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const { chromium } = pw.default || pw;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

const TEXT = 'Zażółć gęślą jaźń – Příliš žluťoučký kůň úpěl ďábelské ódy';
const TEXT2 = 'Съешь же ещё этих мягких французских булок, Ξεσκεπάζω την ψυχοφθόρα';

let failed = 0;
async function step(name, fn) {
  try { const info = await fn(); console.log(`✓ ${name}${info ? `  ${JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py: ${err.stdout || err.message}`); }
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
await page.addInitScript(() => {
  Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
});
await page.goto(URL_);
await page.waitForFunction(() => window.pdfStudio);

/** Run one function of js/ops.js on a blank page (or a page with a form field) and check the result. */
async function runOp(name, fn, args) {
  const bytes = await page.evaluate(async ([fn, args]) => {
    const ops = await import('./js/ops.js');
    const { PDFDocument } = await (await import('./js/lib.js')).pdfLib();
    const doc = await PDFDocument.create();
    const p = doc.addPage([842, 595]);
    if (fn === 'fillForm') doc.getForm().createTextField('name').addToPage(p, { x: 40, y: 300, width: 760, height: 30 });
    return Array.from(await ops[fn](await doc.save(), ...args));
  }, [fn, args]);
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(bytes));
  return file;
}

await step('text added on the page: saved PDF shows every letter', async () => {
  await page.evaluate(async ([a, b]) => {
    const { PDFDocument } = await (await import('./js/lib.js')).pdfLib();
    const blank = await PDFDocument.create();
    blank.addPage([842, 595]);
    const { state, openBytes } = window.pdfStudio;
    await openBytes(await blank.save(), 'letters.pdf');
    state.active.change('Add text', () => [a, b].forEach((text, i) => state.active.pages[0].objects.push({
      id: `test${i}`, type: 'text', ...state.opts.text, text, size: 16, bold: i === 1, x: 0.05, y: 0.1 + i * 0.15, w: 0.9, h: 0.1,
    })));
  }, [TEXT, TEXT2]);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.keyboard.press('ControlOrMeta+s')]);
  const file = path.join(OUT, 'letters.pdf');
  await dl.saveAs(file);
  return verify(file, TEXT, TEXT2);
});

await step('watermark shows every letter', async () => verify(await runOp('watermark.pdf', 'watermark', [{ text: TEXT, size: 24, opacity: 1, color: '#334455' }]), TEXT));

await step('page numbers with accented text show every letter', async () => verify(await runOp('numbers.pdf', 'pageNumbers', [{ format: 'Část {n} z {total} – řádek', startAt: 1 }]), 'Část 1 z 1 – řádek'));

await step('filled and flattened form shows every letter', async () => verify(await runOp('form.pdf', 'fillForm', [{ name: TEXT }, { flatten: true }])));

await step('no console errors', async () => assert(!errors.length, errors.join('\n')));

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
