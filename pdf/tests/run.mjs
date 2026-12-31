// PDF Studio browser tests (Playwright + Chrome). Every exported file is checked
// independently with Python (pypdf, pdfplumber) via verify.py.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node tests/run.mjs [http://localhost:8130/pdf/]
//
// ONLY='replace|forms' runs just the steps whose names match.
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
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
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

const TEMPLATE_IDS = await page.evaluate(async () => (await import('./js/templates.js')).TEMPLATES.map(x => x.id));

await step('every template opens on a page of its own and can be saved', async () => {
  const bad = await page.evaluate(async ids => {
    const { makeTemplate } = await import('./js/templates.js');
    const { PDFDocument } = await (await import('./js/lib.js')).pdfLib();
    const out = [];
    for (const id of ids) for (const size of ['a4', 'letter']) {
      const doc = await PDFDocument.load(await makeTemplate(id, { size, year: 2027, month: 4 })), p = doc.getPage(0), fields = doc.getForm().getFields();
      if (doc.getPageCount() !== 1 || Math.round(Math.min(p.getWidth(), p.getHeight())) !== (size === 'a4' ? 595 : 612)) out.push(`${id} ${size}: page`);
      // Fields stay on the page
      for (const f of fields) for (const w of f.acroField.getWidgets()) { const r = w.getRectangle(); if (r.x < 0 || r.y < 20 || r.width < 5 || r.height < 5 || r.x + r.width > p.getWidth() || r.y + r.height > p.getHeight()) out.push(`${id} ${size}: field ${f.getName()}`); }
    }
    return out;
  }, TEMPLATE_IDS);
  assert(TEMPLATE_IDS.length === 14 && !bad.length, bad.slice(0, 5).join('; '));
  return { templates: TEMPLATE_IDS.length };
});

await step('template gallery: pick a form, fill it in on the page, save it', async () => {
  await page.evaluate(() => void window.pdfStudio.newFromTemplate());
  await page.click('.pt-card[data-template="feedback"]');
  await page.click('.pt-dialog .dlg-footer .primary');
  await page.waitForSelector('.annotationLayer input[type=radio]');
  await page.locator('.annotationLayer input[type=text]').first().fill('Łucja Příhodová');
  await page.locator('.annotationLayer textarea').first().fill('Zażółć gęślą jaźń');
  await page.locator('.annotationLayer input[type=radio]').nth(1).check();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.keyboard.press('ControlOrMeta+s')]);
  const file = path.join(OUT, 'template.pdf');
  await dl.saveAs(file);
  return verify(file, '--fields', 'Name (optional)=Łucja Příhodová', 'What did you like most?=Zażółć gęślą jaźń', 'Overall impression=/1');
});

// One line per language, drawn as a picture like a scan, then run through the real dialog.
const SCANS = {
  eng: ['The invoice was paid on Thursday', 'and the parcel arrived this morning.'],
  deu: ['Die Prüfung der Verträge dauert länger,', 'weil größere Beträge geändert wurden.'],
  fra: ['Le garçon a reçu une lettre très étrange', 'à côté de la forêt où naît la rivière.'],
  spa: ['El niño pequeño comió una manzana', 'mañana por la mañana según el señor Núñez.'],
  ces: ['Příliš žluťoučký kůň běžel přes dvůr', 'a řidič čekal u řeky na svého přítele.'],
  pol: ['Zażółcił się liść, a później spadł śnieg', 'i wszyscy źle spędzili część świąt.'],
};

/** Open a two-line "scan" and run Recognise text on it; returns the text a PDF reader finds. */
async function recognise(name, lines, lang, second = '') {
  await page.evaluate(async lines => {
    const c = Object.assign(document.createElement('canvas'), { width: 1650, height: 700 });
    const g = c.getContext('2d');
    g.fillStyle = '#f6f4ee'; g.fillRect(0, 0, c.width, c.height);
    g.rotate(0.006);
    g.fillStyle = '#2b2b2b'; g.font = '56px "DejaVu Serif", "Liberation Serif", serif';
    lines.forEach((l, i) => g.fillText(l, 110, 220 + i * 110));
    const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.6));
    const { PDFDocument } = await (await import('./js/lib.js')).pdfLib();
    const doc = await PDFDocument.create();
    doc.addPage([594, 252]).drawImage(await doc.embedJpg(await jpg.arrayBuffer()), { x: 0, y: 0, width: 594, height: 252 });
    await window.pdfStudio.openBytes(await doc.save(), 'scan.pdf');
  }, lines);
  const done = page.evaluate(() => window.pdfStudio.tools.ocrTool());
  await page.locator('dialog select, .dialog select').nth(0).selectOption(lang);
  await page.locator('dialog select, .dialog select').nth(1).selectOption(second);
  await page.getByRole('button', { name: 'Recognise text', exact: true }).click();
  await done;
  const bytes = await page.evaluate(async () => Array.from(await window.pdfStudio.state.active.exportBytes()));
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(bytes));
  return execFileSync('python3', ['-c', 'import sys; from pypdf import PdfReader; print(" ".join((PdfReader(sys.argv[1]).pages[0].extract_text() or "").split()))', file], { encoding: 'utf8' }).trim();
}

for (const [lang, lines] of Object.entries(SCANS)) {
  await step(`text recognition: ${lang}`, async () => {
    const got = await recognise(`ocr-${lang}.pdf`, lines, lang), want = lines.join(' ');
    // ź and Ź differ only in size, so a wrong capital now and then is normal for OCR.
    assert(got.toLowerCase() === want.toLowerCase(), `wanted ${want}\ngot    ${got}`);
  });
}

await step('text recognition: two languages on one page', async () => {
  const lines = [SCANS.pol[0], SCANS.eng[0]];
  const got = await recognise('ocr-pol-eng.pdf', lines, 'pol', 'eng');
  assert(got === lines.join(' '), `wanted ${lines.join(' ')}\ngot    ${got}`);
});

/** A page with a paragraph in an embedded font, as other programs write it. */
async function openLetter() {
  await page.evaluate(async () => {
    const lib = await (await import('./js/lib.js')).pdfLib();
    const doc = await lib.PDFDocument.create();
    const font = await doc.embedFont(lib.StandardFonts.TimesRoman), bold = await doc.embedFont(lib.StandardFonts.HelveticaBold);
    const p = doc.addPage([595, 842]);
    p.drawText('Our contract', { x: 60, y: 760, size: 22, font: bold, color: lib.rgb(0.1, 0.3, 0.7) });
    ['The contract starts in March and ends in June.', 'Both sides may end the contract in writing.', 'A new contract needs a new signature.'].forEach((l, i) => p.drawText(l, { x: 60, y: 700 - i * 16, size: 12, font }));
    p.drawText('Page 1', { x: 280, y: 40, size: 9, font });
    await window.pdfStudio.openBytes(await doc.save(), 'letter.pdf');
  });
}
const exported = async name => {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(await page.evaluate(async () => Array.from(await window.pdfStudio.state.active.exportBytes()))));
  return file;
};
const python = (code, ...args) => JSON.parse(execFileSync('python3', ['-c', code, ...args], { encoding: 'utf8' }));
const CHARS = `
import sys, json, pdfplumber
p = pdfplumber.open(sys.argv[1]).pages[0]
print(json.dumps([[w["text"], round(w["x0"]), round(w["top"]), w["fontname"].split("+")[-1], round(w["size"], 1)] for w in p.extract_words(extra_attrs=["fontname", "size"])]))`;

await step('find and replace: every hit changes, font, size and neighbours stay', async () => {
  await openLetter();
  const before = python(CHARS, await exported('replace-before.pdf'));
  await page.keyboard.press('ControlOrMeta+f');
  await page.fill('.search-box input, .side-search input, input[type=search]', 'contract');
  await page.waitForSelector('.search-replace:not([hidden])');
  await page.fill('.search-replace input', 'agreement');
  await page.getByRole('button', { name: 'Replace all', exact: true }).click();
  await page.waitForFunction(() => window.pdfStudio.state.active.pages[0].objects.length === 2);
  const after = python(CHARS, await exported('replace-after.pdf')), words = after.map(w => w[0]).join(' ');
  assert(!/contract/.test(words) && words.match(/agreement/g).length === 4, words);
  const of = (list, w) => list.find(x => x[0] === w);
  for (const w of ['Our', 'The', 'Page']) assert(JSON.stringify(of(before, w)) === JSON.stringify(of(after, w)), `${w}: ${of(before, w)} became ${of(after, w)}`);
  assert(of(after, 'agreement')[3] === of(before, 'contract')[3] && of(after, 'agreement')[4] === 22, String(of(after, 'agreement')));
  await page.keyboard.press('ControlOrMeta+z');
});

await step('forms: drop-down list and option buttons', async () => {
  await openLetter();
  await page.evaluate(() => {
    const { state } = window.pdfStudio;
    state.active.change('Add', () => state.active.pages[0].objects.push(
      { id: 'l1', type: 'field', kind: 'select', name: 'Colour', options: ['Red', 'Żółty'], x: 0.1, y: 0.4, w: 0.3, h: 0.03 },
      { id: 'r1', type: 'field', kind: 'radio', name: 'Answer', value: 'Yes', x: 0.1, y: 0.5, w: 0.03, h: 0.02 },
      { id: 'r2', type: 'field', kind: 'radio', name: 'Answer', value: 'No', x: 0.2, y: 0.5, w: 0.03, h: 0.02 }));
  });
  const got = python('import sys, json; from pypdf import PdfReader; f = PdfReader(sys.argv[1]).get_fields(); print(json.dumps({k: [v["/FT"], len(v.get("/Kids") or []), [str(o) for o in v.get("/Opt", [])]] for k, v in f.items() if v.get("/FT")}))', await exported('fields.pdf'));
  assert(got.Colour[0] === '/Ch' && got.Colour[2].length === 2 && got.Answer[0] === '/Btn' && got.Answer[1] === 2, JSON.stringify(got));
});

await step('placing options by clicking: they form one group', async () => {
  await openLetter();
  const box = await page.locator('.page').first().boundingBox();
  for (const x of [0.3, 0.5]) {
    await page.evaluate(() => window.pdfStudio.actions.tool('radioField'));
    await page.mouse.click(box.x + box.width * x, box.y + box.height * 0.5);
  }
  const got = await page.evaluate(() => window.pdfStudio.state.active.pages[0].objects.map(o => [o.name, o.value]));
  assert(got.length === 2 && got[0][0] === got[1][0] && got[0][1] !== got[1][1], JSON.stringify(got));
});

await step('a scanned page offers text recognition when Edit is chosen', async () => {
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    c.getContext('2d').fillRect(20, 20, 100, 10);
    const { PDFDocument } = await (await import('./js/lib.js')).pdfLib();
    const doc = await PDFDocument.create();
    doc.addPage([600, 400]).drawImage(await doc.embedPng(c.toDataURL()), { x: 0, y: 0, width: 600, height: 400 });
    await window.pdfStudio.openBytes(await doc.save(), 'scan0.pdf');
    window.pdfStudio.actions.tool('editText');
  });
  await page.getByText('This page is a scan').waitFor({ timeout: 5000 });
});

await step('unsaved work comes back after a crash, and goes once saved', async () => {
  const two = await ctx.newPage();
  await two.addInitScript(() => { Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }); });
  await two.goto(URL_);
  await two.waitForFunction(() => window.pdfStudio);
  await two.evaluate(async () => {
    const lib = await (await import('./js/lib.js')).pdfLib();
    const doc = await lib.PDFDocument.create();
    doc.addPage([400, 300]).drawText('Kept text', { x: 40, y: 200, size: 20 });
    const { state, openBytes } = window.pdfStudio;
    await openBytes(await doc.save(), 'crash.pdf');
    state.active.change('Add text', () => state.active.pages[0].objects.push({ id: 'x', type: 'text', ...state.opts.text, text: 'My unsaved words', size: 14, x: 0.1, y: 0.5, w: 0.6, h: 0.1 }));
  });
  const kept = async p => { for (let i = 0; i < 40; i++, await p.waitForTimeout(250)) if ((await p.evaluate(async () => (await (await import('./js/drafts.js')).list()).some(d => d.name.startsWith('crash')))) === (p === two)) return; throw new Error(p === two ? 'nothing was kept' : 'the draft is still there after saving'); };
  await kept(two);
  // Words typed into a box that is still open count as well
  await two.evaluate(() => window.pdfStudio.viewer.startEditing('x'));
  await two.keyboard.press('End'); await two.keyboard.type(' still typing');
  for (let i = 0; !(await two.evaluate(async () => JSON.stringify(await (await import('./js/drafts.js')).list()).includes('still typing'))); i++) { assert(i < 40, 'typed words are not kept'); await two.waitForTimeout(250); }
  await two.close({ runBeforeUnload: false });
  const three = await ctx.newPage();
  await three.addInitScript(() => { Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }); });
  await three.goto(URL_);
  await three.click('.start-lost .recent[title^="crash"]');
  await three.waitForFunction(() => window.pdfStudio.state.active?.pages[0].objects.length === 1);
  fs.writeFileSync(path.join(OUT, 'recovered.pdf'), Buffer.from(await three.evaluate(async () => Array.from(await window.pdfStudio.state.active.exportBytes()))));
  const words = python(CHARS, path.join(OUT, 'recovered.pdf')).map(w => w[0]).join(' ');
  assert(/Kept text/.test(words) && /My unsaved words/.test(words) && /still typing/.test(words), words);
  await Promise.all([three.waitForEvent('download'), three.keyboard.press('ControlOrMeta+s')]);
  await kept(three);
  await three.close();
});

await step('no console errors', async () => assert(!errors.length, errors.join('\n')));

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
