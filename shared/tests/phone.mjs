// Editing on a phone (shared/phone.js) in Invoice, Resume, Document and PDF Studio: large fields or flowing text at
// first, the page on request, and one field of the page at a readable size above the keyboard.
// Usage: node shared/tests/phone.mjs http://localhost:8765
import { createRequire } from 'node:module';
import { starter } from './start.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const ORIGIN = (process.argv[2] || 'http://localhost:8765').replace(/\/$/, '');
const browser = await pw.chromium.launch();
const S = await starter(browser, ORIGIN, 'de');   // German labels are longer
let n = 0, bad = 0;
const ok = (name, v, info = '') => { n++; if (!v) bad++; console.log(v ? '✓' : '✗', name, v ? '' : info); };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const phone = width => S.context({ viewport: { width, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
const ctx = await phone(390);

/** No bar may run off the screen, and what one types in has letters of 16 px or more. */
const bars = p => p.evaluate(() => ['#toolbar', '#statusbar', '.titlebar'].filter(s => { const e = document.querySelector(s); return e.scrollWidth > e.clientWidth + 1; }));
const letters = p => p.evaluate(() => parseFloat(getComputedStyle(document.activeElement).fontSize));
const tall = (p, sel) => p.evaluate(s => Math.min(...[...document.querySelectorAll(s)].filter(e => e.offsetParent && !/^(checkbox|radio|range|color)$/.test(e.type)).map(e => e.offsetHeight)), sel);
async function app(name, glob, run) {
  const p = await ctx.newPage(); p.on('filechooser', () => {}); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  try { await p.goto(`${ORIGIN}/${name}/`); await p.waitForFunction(g => window[g], glob); await run(p, async (ms = 300) => p.waitForTimeout(ms)); } catch (e) { ok(`${name} runs through`, false, e.stack.slice(0, 500)); }
  eq(`${name}: no errors`, errors, []);
  await p.setViewportSize({ width: 320, height: 640 }); await p.waitForTimeout(300); eq(`${name}: the bars fit 320 px`, await bars(p), []);
  await p.close();
}

await app('invoice', 'invoiceStudio', async (p, wait) => {
  await p.evaluate(() => { const I = invoiceStudio; I.addDoc(new I.InvoiceDoc(I.sampleData('invoice'))); }); await wait(600);
  eq('invoice: the bars fit', await bars(p), []);
  ok('invoice: starts with the form', await p.locator('.m-row').count() > 1);
  const items = () => p.evaluate(() => invoiceStudio.state.active.data.items.map(i => i.name));
  await p.locator('.m-row').nth(1).tap(); await wait(); ok('invoice: fields of an item are 44 px high', await tall(p, '#inspector .input') >= 44, await tall(p, '#inspector .input'));
  await p.locator('#inspector .input').first().fill('Beratung'); await p.locator('.m-back .btn').tap(); eq('invoice: typed in the form', (await items())[1], 'Beratung');
  const count = (await items()).length; await p.locator('#inspector .btn.primary').first().tap(); await wait(); await p.keyboard.type('Neu'); await p.locator('.m-back .btn').tap(); await wait();
  eq('invoice: add an item', [(await items()).length, (await items()).at(-1)], [count + 1, 'Neu']);
  await p.locator('[data-view=page]').tap(); await wait();
  await p.locator('.rb-field[data-bind^="item"][data-bind$=".name"]').first().tap(); await wait(); ok('invoice: a field of the page opens large', await letters(p) >= 16 && await p.locator('.dock').isVisible());
  await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Erste'); await p.locator('.dock .icon-btn').nth(1).tap(); await wait(); ok('invoice: on to the next field', await p.locator('.dock').isVisible());
  await p.locator('.dock .btn').tap(); await wait(); eq('invoice: typed on the page', [(await items())[0], await p.locator('.dock').count()], ['Erste', 0]);
});

await app('resume', 'resumeStudio', async (p, wait) => {
  await p.evaluate(() => { const R = resumeStudio; R.addDoc(new R.ResumeDoc(R.sampleData())); }); await wait(600);
  eq('resume: the bars fit', await bars(p), []);
  const name = () => p.evaluate(() => resumeStudio.state.active.data.profile.fullName);
  await p.locator('.m-row').first().tap(); await wait(); ok('resume: fields are 44 px high', await tall(p, '#inspector .input') >= 44);
  await p.locator('#inspector [data-bind="p:fullName"]').fill('Ada Form'); await p.locator('.m-back .btn').tap(); await wait(); eq('resume: typed in the form', await name(), 'Ada Form');
  await p.locator('[data-view=page]').tap(); await wait(); await p.locator('.rb-field[data-bind="p:fullName"]').tap(); await wait();
  ok('resume: a field of the page opens large', await letters(p) >= 16 && await p.locator('.dock').isVisible());
  await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Ada Page'); await p.locator('.dock .btn').tap(); await wait(); eq('resume: typed on the page', await name(), 'Ada Page');
});

await app('document', 'documentStudio', async (p, wait) => {
  await p.evaluate(async () => { const text = Array.from({ length: 60 }, (_, i) => `Absatz ${i} mit genug Text, damit die Zeile am Rand des Bildschirms umbrechen muss.`).join('\n\n'); await documentStudio.openFile(new File([`# Titel\n\n${text}`], 'a.md')); }); await wait(700);
  eq('document: the bars fit', await bars(p), []);
  const view = () => p.evaluate(() => { const v = document.querySelector('#viewer'), q = documentStudio.editor.flow.querySelectorAll('p')[3], r = q.getBoundingClientRect(); return { sheets: documentStudio.editor.pager.pages.length, wide: v.scrollWidth - v.clientWidth, px: parseFloat(getComputedStyle(q).fontSize) * r.width / q.offsetWidth }; });
  const a = await view(); ok('document: text as wide as the screen, at a readable size', a.sheets === 1 && a.wide <= 0 && a.px >= 15, JSON.stringify(a));
  const size = () => p.evaluate(async () => (await documentStudio.tools.pdfBytes()).length);
  const inText = await size(); eq('document: still in the text view after an export', (await view()).sheets, 1);
  const spare = z => p.evaluate(z => { const e = documentStudio.editor; if (z) e.setZoom(z); const k = e.zoom || e.view.zoom, s = e.pager.pages[0].h, f = e.flow.getBoundingClientRect(), last = [...e.flow.querySelectorAll('p')].at(-1).getBoundingClientRect(); return Math.round(s - (last.bottom - f.top) / k); }, z);
  const gap = await spare(), larger = await spare(1.8), smaller = await spare(0.8); await spare(1.1);
  ok('document: the sheet ends below the text at every zoom', Math.abs(larger - gap) < 40 && Math.abs(smaller - gap) < 40, [gap, larger, smaller].join(' '));
  await p.locator('[data-view=pages]').tap(); await wait(500); const c = await view(); ok('document: pages on request', c.sheets > 1 && c.wide <= 0, JSON.stringify(c));
  const inPages = await size(); ok('document: the same PDF from both views', Math.abs(inText / inPages - 1) < 0.02, `${inText} ${inPages}`);
  await p.locator('[data-view=text]').tap(); await wait(400); await p.locator('.flow p').nth(1).tap(); await p.keyboard.type('Getippt '); ok('document: typing', /Getippt/.test(await p.evaluate(() => documentStudio.editor.flow.textContent)));
});

await app('pdf', 'pdfStudio', async (p, wait) => {
  await p.evaluate(() => void pdfStudio.newFromTemplate()); await p.locator('.pt-card[data-template="feedback"]').tap(); await p.locator('.pt-dialog .dlg-footer .primary').tap(); await p.waitForSelector('.annotationLayer input[type=radio]'); await wait();
  eq('pdf: the bars fit', await bars(p), []);
  const fields = p.locator('.annotationLayer :is(input[type=text], textarea)'), values = () => fields.evaluateAll(l => l.slice(0, 2).map(f => f.value));
  await fields.first().tap(); await wait(); ok('pdf: a form field opens large', await letters(p) >= 16 && await p.locator('.dock').isVisible());
  await p.keyboard.type('Łucja'); await p.keyboard.press('Enter'); await wait(100); await p.keyboard.type('heute'); eq('pdf: filled in, Enter goes on', await values(), ['Łucja', 'heute']);
  await p.locator('.dock .btn').tap(); await wait(); eq('pdf: done', await p.locator('.dock').count(), 0);
  const radio = p.locator('.annotationLayer input[type=radio]').first(), r = await radio.boundingBox(); await p.touchscreen.tap(r.x + r.width + 7, r.y + r.height / 2); ok('pdf: a tap next to a small button counts', await radio.isChecked());
  const objects = () => p.evaluate(() => pdfStudio.state.active.pages[0].objects.map(o => o.text));
  await p.locator('#toolbar [data-tool=editText]').tap(); await p.waitForSelector('.et-text'); const t = await p.locator('.et-text').first().boundingBox(); await p.touchscreen.tap(t.x + t.width - 2, t.y + t.height / 2); await p.waitForSelector('.dock'); await wait();
  ok('pdf: text of the page opens large', await letters(p) >= 16); const before = (await objects())[0]; await p.keyboard.type('QX');
  ok('pdf: the page shows it while typing', (await objects())[0].replace('QX', '') === before && /QX/.test(await p.locator('.page .obj.t-text').textContent()), (await objects())[0]);
  await p.locator('.dock .btn').tap(); await wait(); await p.locator('#toolbar [data-id=undo]').tap(); await wait(); eq('pdf: undo takes it back', await objects(), []);
});

await ctx.close();
// Nothing of this on a large screen
const desk = await S.context({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
for (const a of ['invoice', 'resume', 'document', 'pdf']) {
  const p = await desk.newPage(); await p.goto(`${ORIGIN}/${a}/`); await p.waitForSelector('#toolbar .tb-btn', { state: 'attached' });
  eq(`${a}: large screens keep the whole toolbar`, await p.evaluate(() => [[...document.querySelectorAll('#toolbar .p-hide')].filter(b => getComputedStyle(b).display === 'none').length, [...document.querySelectorAll('.m-views')].filter(b => b.offsetParent).length]), [0, 0]);
  await p.close();
}
await browser.close();
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
