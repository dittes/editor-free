// Spreadsheet Studio browser tests (Playwright + Chrome). Every exported file is
// checked independently with Python (openpyxl, csv, pypdf, json) via verify.py.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node tests/run.mjs [http://localhost:8130/spreadsheet/]
//
// Set CHROME=/path/to/chrome and PLAYWRIGHT=/path/to/playwright-core/index.mjs if needed.
// SECTIONS=desktop,kept,local,pivot,dark,phone,lang runs only some parts.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.argv[2] || 'http://localhost:8130/spreadsheet/';
const SECTIONS = (process.env.SECTIONS || 'desktop,kept,local,pivot,dark,phone,lang').split(',');
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const { chromium, devices } = pw.default || pw;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

const results = [];
let failed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info }); console.log(`✓ ${name}${info ? `  ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; results.push({ name, ok: false, error: String(err?.stack || err) }); console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(a === b, `${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args.map(String)], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py ${args.join(' ')}: ${err.stdout || err.message}`); }
};

// ─── Fixtures ─────────────────────────────────────────────────────────────────
fs.writeFileSync(path.join(OUT, 'people.csv'), 'Name,City,Score\n Ann ,Berlin,10\nBob,Paris,7\nAnn,Berlin,10\n\nCara,Prague,12\nbob,paris,7\n');
fs.writeFileSync(path.join(OUT, 'q1.csv'), 'Region,Sales\nNorth,100\nSouth,80\n');
fs.writeFileSync(path.join(OUT, 'q2.csv'), 'Region,Sales\nNorth,120\nEast,60\n');
// Orders for the pivot tables: mixed case, an empty region, dates over two years
{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  let csv = 'Date,Region,Product,Units,Revenue\n';
  for (let i = 0; i < 300; i++) {
    const units = 1 + Math.floor(rnd() * 20);
    csv += `${new Date(Date.UTC(2024, 6, 1) + Math.floor(i * 1.7) * 86400000).toISOString().slice(0, 10)},${pick(['North', 'South', 'west', 'West', 'East', ''])},${pick(['Pen', 'Book', 'Lamp'])},${units},$${(units * rnd() * 30).toFixed(2)}\n`;
  }
  fs.writeFileSync(path.join(OUT, 'orders.csv'), csv);
}

async function newPage({ lang = 'en', theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage();
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}\n${e.stack}`));
  await page.addInitScript(([lang, theme]) => {
    localStorage.setItem('editorfree.lang', lang);
    localStorage.setItem('sheetstudio.theme', JSON.stringify(theme));
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  }, [lang, theme]);
  await page.goto(URL_);
  await page.waitForFunction(() => window.sheetStudio);
  page.errors = errors;
  return page;
}

const S = (page, fn, arg) => page.evaluate(fn, arg);
const cellText = (page, ref, sheet) => S(page, ([ref, sheet]) => {
  const s = window.sheetStudio, d = s.state.active;
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return d.display(+m[2] - 1, c - 1, sheet ? d.sheetByName(sheet) : d.sheet).text;
}, [ref, sheet]);
const editText = (page, ref) => S(page, ref => {
  const d = window.sheetStudio.state.active;
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return d.editText(+m[2] - 1, c - 1);
}, ref);

/** Screen point at the middle of a cell. */
async function cellPoint(page, ref) {
  return S(page, ref => {
    const v = window.sheetStudio.viewer;
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
    v.scrollToCell(+m[2] - 1, c - 1); v.render();
    const rc = v.cellRect(+m[2] - 1, c - 1);
    const b = v.body.getBoundingClientRect();
    return { x: b.left + rc.x + rc.w / 2, y: b.top + rc.y + rc.h / 2, rx: b.left + rc.x + rc.w, ry: b.top + rc.y + rc.h };
  }, ref);
}
async function clickCell(page, ref, opts = {}) { const p = await cellPoint(page, ref); await page.mouse.click(p.x, p.y, opts); await page.waitForTimeout(40); }
async function typeIn(page, ref, text) { await clickCell(page, ref); await page.keyboard.type(text); await page.keyboard.press('Enter'); await page.waitForTimeout(30); }

async function openFile(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
  await chooser.setFiles(path.join(OUT, file));
  await page.waitForFunction(n => window.sheetStudio.state.active?.name === n, file, { timeout: 20000 });
  await page.waitForTimeout(200);
}

async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), trigger()]);
  const file = path.join(OUT, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}

async function menu(page, top, ...items) {
  await page.click(`.menubar-item:text-is("${top}")`);
  for (const [i, label] of items.entries()) {
    const row = page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).last();
    if (i < items.length - 1) await row.hover(); else await row.click();
    await page.waitForTimeout(60);
  }
}
const dialogBtn = (page, label) => page.click(`.backdrop.show .dlg-footer .btn:text-is("${label}")`);

// ─── Desktop ──────────────────────────────────────────────────────────────────
if (SECTIONS.includes('desktop')) {
  const page = await newPage();

  await step('start screen: 8 tool cards, privacy note, no errors', async () => {
    const cards = await page.$$eval('.start-card', n => n.map(x => x.querySelector('strong').textContent));
    eq(cards.length, 8, 'cards');
    assert(await page.isVisible('.sd-privacy'), 'privacy note');
    assert(await page.isVisible('.sb-privacy'), 'status bar badge');
    await page.screenshot({ path: path.join(OUT, 'desktop-start.png') });
    assert(!page.errors.length, page.errors.join('\n'));
    return cards.join(' | ');
  });

  await step('blank workbook: typing, formulas and live recalculation', async () => {
    await page.click('.start-card:has-text("New blank spreadsheet")');
    await page.waitForSelector('.sv-canvas');
    await typeIn(page, 'A1', '10');
    await page.keyboard.type('20'); await page.keyboard.press('Enter');
    await page.keyboard.type('=A1+A2*2'); await page.keyboard.press('Enter');
    eq(await cellText(page, 'A3'), '50', 'A3');
    await typeIn(page, 'A1', '15');
    eq(await cellText(page, 'A3'), '55', 'A3 after edit');
    // F2 edit, formula with a function and a range
    await typeIn(page, 'B1', '=SUM(A1:A3)');
    eq(await cellText(page, 'B1'), '90', 'SUM');
    await clickCell(page, 'B1'); await page.keyboard.press('F2'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await page.keyboard.type('2)*2'); await page.keyboard.press('Enter');
    eq(await editText(page, 'B1'), '=SUM(A1:A2)*2', 'F2 edit');
    eq(await cellText(page, 'B1'), '70', 'F2 value');
    // Errors
    await typeIn(page, 'C1', '=1/0'); eq(await cellText(page, 'C1'), '#DIV/0!', 'div0');
    await typeIn(page, 'C2', '=FOO(1)'); eq(await cellText(page, 'C2'), '#NAME?', 'name');
    await typeIn(page, 'C3', '=C3+1'); eq(await cellText(page, 'C3'), '#CYCLE!', 'cycle');
  });
  await step('undo and redo', async () => {
    await typeIn(page, 'A1', '100');
    eq(await cellText(page, 'A3'), '140', 'after edit');
    await page.keyboard.press('ControlOrMeta+z');
    eq(await cellText(page, 'A3'), '55', 'after undo');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    eq(await cellText(page, 'A3'), '140', 'after redo');
    await page.keyboard.press('ControlOrMeta+z'); await page.keyboard.press('ControlOrMeta+y');
    eq(await cellText(page, 'A3'), '140', 'after Ctrl+Y redo');
    eq(await editText(page, 'A1'), '100', 'A1 intact');
  });
  await step('keyboard: Tab/Enter, Shift+Arrow selection, Delete', async () => {
    await clickCell(page, 'E1');
    await page.keyboard.type('x'); await page.keyboard.press('Tab'); await page.keyboard.type('y'); await page.keyboard.press('Enter');
    const a = await S(page, () => window.sheetStudio.state.active.activeCell);
    eq(JSON.stringify(a), JSON.stringify({ r: 1, c: 4 }), 'Enter returns to the column where Tab started');
    await clickCell(page, 'E1'); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
    const s = await S(page, () => window.sheetStudio.state.active.selection);
    eq(JSON.stringify(s), JSON.stringify({ r1: 0, c1: 4, r2: 1, c2: 5 }), 'selection');
    await page.keyboard.press('Delete');
    eq(await cellText(page, 'E1') + await cellText(page, 'F1'), '', 'cleared');
  });
  await step('copy/paste (TSV clipboard) moves relative references', async () => {
    await clickCell(page, 'A1'); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('ControlOrMeta+c');
    await clickCell(page, 'D1');
    await page.keyboard.press('ControlOrMeta+v');
    await page.waitForTimeout(100);
    eq(await editText(page, 'D3'), '=D1+D2*2', 'shifted formula');
    eq(await cellText(page, 'D3'), '140', 'pasted value ' + JSON.stringify([await editText(page, 'A1'), await editText(page, 'D1'), await editText(page, 'D2')]));
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    assert(!clip || clip.startsWith('100\n20'), 'clipboard tsv: ' + JSON.stringify(clip));
  });

  await step('fill handle: series and relative formulas', async () => {
    await typeIn(page, 'H1', '1'); await page.keyboard.type('3'); await page.keyboard.press('Enter');
    await typeIn(page, 'I1', '=H1*10');
    await clickCell(page, 'H1'); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowRight');
    const from = await cellPoint(page, 'I2'), to = await cellPoint(page, 'I5');
    await page.mouse.move(from.rx - 1, from.ry - 1); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(100);
    eq(await cellText(page, 'H5'), '9', 'series continues 1,3,5,7,9');
    eq(await editText(page, 'I5'), '=H5*10', 'formula shifted');
    eq(await cellText(page, 'I5'), '90', 'formula value');
  });

  await step('template gallery: load Monthly Budget, live totals', async () => {
    await S(page, () => { window.sheetStudio.tools.templateGallery(); });
    await page.waitForSelector('.tp-card');
    eq(await page.locator('.tp-card').count(), 12, 'twelve templates');
    await page.click('.tp-card[data-id="budget"]');
    await page.waitForFunction(() => window.sheetStudio.state.active?.name === 'Monthly Budget');
    await page.waitForSelector('.backdrop', { state: 'detached' }).catch(() => {});
    await page.waitForTimeout(250);
    eq(await cellText(page, 'B8'), '$4,900.00', 'income total');
    await typeIn(page, 'B5', '5000');
    eq(await cellText(page, 'B8'), '$5,700.00', 'recalculated total ' + JSON.stringify([await editText(page, 'B5'), await editText(page, 'B8'), await S(page, () => window.sheetStudio.state.active.activeCell)]));
    eq(await cellText(page, 'B23'), '$1,905.00', 'left over');
    await page.screenshot({ path: path.join(OUT, 'desktop-budget.png') });
  });

  await step('every template builds without formula errors', async () => {
    const out = await S(page, async () => {
      const s = window.sheetStudio, res = {};
      for (const tpl of ['budget', 'invoice', 'project', 'pnl', 'expenses', 'inventory', 'pipeline', 'timesheet', 'loan', 'shifts', 'calendar', 'tracker']) {
        const d = s.tools.newFromTemplate(tpl);
        await new Promise(r => setTimeout(r, 120));
        const errs = [];
        for (const sh of d.sheets) for (const [k, c] of sh.cells) if (c.value && c.value.code) errs.push(`${sh.name}!${k}:${c.formula}=${c.value.code}`);
        res[tpl] = { sheets: d.sheets.length, charts: d.sheets.reduce((n, x) => n + x.charts.length, 0), errs };
      }
      return res;
    });
    for (const [k, v] of Object.entries(out)) assert(!v.errs.length, `${k}: ${v.errs.slice(0, 5).join(', ')}`);
    await page.screenshot({ path: path.join(OUT, 'desktop-tracker.png') });
    return Object.entries(out).map(([k, v]) => `${k}:${v.sheets}s/${v.charts}c`).join(' ');
  });

  await step('sort, filter, freeze, merge, formats from the UI', async () => {
    await S(page, () => { window.sheetStudio.tools.newBlank(); });
    await page.waitForTimeout(100);
    for (const [i, row] of [['Fruit', 'Qty'], ['pear', '3'], ['apple', '9'], ['fig', '1']].entries()) { await typeIn(page, `A${i + 1}`, row[0]); await typeIn(page, `B${i + 1}`, row[1]); }
    await clickCell(page, 'B2');
    await page.click('.tb-btn[data-id="sort"]');
    eq(await cellText(page, 'A2') + await cellText(page, 'A4'), 'figapple', 'sorted by Qty ascending, header kept');
    await page.click('.tb-btn[data-id="filter"]');
    const f = await S(page, () => window.sheetStudio.state.active.sheet.filter);
    assert(f && f.r1 === 0 && f.r2 === 3, 'filter range ' + JSON.stringify(f));
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('Filter', () => { d.sheet.filter.cols[0] = { hidden: ['pear'] }; }); });
    eq(await S(page, () => window.sheetStudio.state.active.isRowHidden(2)), true, 'pear row hidden');
    // Bold, currency, merge
    await clickCell(page, 'A1'); await page.keyboard.press('Shift+ArrowRight');
    await page.click('.tb-btn[data-id="bold"]');
    await page.click('.tb-btn[data-id="merge"]');
    await clickCell(page, 'B2'); await page.click('.tb-btn[data-id="currency"]');
    eq(await cellText(page, 'B2'), '$1.00', 'currency');
    await menu(page, 'View', 'Freeze', 'Freeze top row');
    eq(await S(page, () => window.sheetStudio.state.active.sheet.frozen.rows), 1, 'frozen row');
    await page.screenshot({ path: path.join(OUT, 'desktop-sorted.png') });
  });

  await step('insert and delete rows keep formulas right', async () => {
    await typeIn(page, 'D1', '=SUM(B2:B4)');
    const before = await cellText(page, 'D1');
    await clickCell(page, 'A3');
    await menu(page, 'Insert', 'Rows above');
    eq(await editText(page, 'D1'), '=SUM(B2:B5)', 'range grew');
    eq(await cellText(page, 'D1'), before, 'same total');
    await menu(page, 'Insert', 'Columns left');
    eq(await editText(page, 'E1'), '=SUM(C2:C5)', 'moved right');
  });

  await step('lists that go away, notes on them, and subtotals after undo', async () => {
    const res = await S(page, () => {
      const { WorkbookDoc } = window.sheetStudio, put = (d, list) => d.change('x', () => { for (const [r, c, v] of list) d.input(r, c, v); }), val = (d, r, c) => d.sheet.cells.get(`${r}:${c}`)?.value ?? null;
      const d = new WorkbookDoc('a.xlsx', {}), out = {};
      put(d, [[0, 0, '=SEQUENCE(3)'], [0, 2, '=A2*10']]);
      out.before = val(d, 0, 2);
      d.change('note', () => { const c = d.sheet.cells.get('1:0'); d.setCell(1, 0, { ...c, note: 'hello', link: 'https://example.com' }); });
      d.change('sheet', () => { d.addSheet('Other'); });
      const kept = d.sheet.cells.get('1:0');
      out.kept = [kept?.value, kept?.note, kept?.link].join();
      put(d, [[0, 0, '']]);
      out.after = val(d, 0, 2);
      const f = new WorkbookDoc('b.xlsx', {});
      put(f, [[0, 0, 'n'], [1, 0, '10'], [2, 0, '20'], [0, 3, '=SUBTOTAL(9,A2:A3)']]);
      f.change('filter', () => { f.sheet.filter = { r1: 0, c1: 0, r2: 2, c2: 0, cols: { 0: { hidden: ['20'] } } }; });
      out.sub = [val(f, 0, 3)];
      put(f, [[0, 4, '=SUBTOTAL(9,A2)+SUBTOTAL(9,A3)'], [0, 5, '=DOLLAR(1234.567,-2)'], [0, 6, '=DOLLAR(1234.567,1)']]); out.one = [val(f, 0, 4), val(f, 0, 5), val(f, 0, 6)]; f.undo();
      put(f, [[5, 5, 'x']]); f.undo(); out.sub.push(val(f, 0, 3)); f.redo(); out.sub.push(val(f, 0, 3)); f.undo(); f.undo(); out.sub.push(val(f, 0, 3));
      return out;
    });
    eq(res.before, 20, 'reads the list');
    eq(res.kept, '2,hello,https://example.com', 'note and link stay');
    eq(res.after, 0, 'follows when the list is cleared');
    eq(res.one.join('|'), '10|$1,200|$1,234.6', 'subtotals of single cells, rounded amounts');
    eq(res.sub.join(), '10,10,10,30', 'subtotal of the filtered rows after undo and redo');
  });

  await step('chart from selection (dialog), shown live on the sheet', async () => {
    await S(page, () => { window.sheetStudio.tools.newFromTemplate('pnl'); });
    await page.waitForTimeout(200);
    await clickCell(page, 'A4'); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight');
    await page.click('.tb-btn[data-id="chart"]');
    await page.waitForSelector('.ch-preview svg');
    await page.click('.ch-type:nth-child(3)');
    await dialogBtn(page, 'Insert chart');
    await page.waitForTimeout(250);
    const n = await S(page, () => window.sheetStudio.state.active.sheet.charts.length);
    assert(n >= 2, 'chart added');
    assert(await page.locator('.sv-chart').count() >= 2, 'chart overlay');
    await page.screenshot({ path: path.join(OUT, 'desktop-chart.png') });
  });

  let xlsxPath;
  await step('export .xlsx: formulas, values, sheets, styles (openpyxl)', async () => {
    await S(page, () => { window.sheetStudio.tools.newFromTemplate('pipeline'); });
    await page.waitForTimeout(200);
    const names = await S(page, () => window.sheetStudio.state.active.sheets.map(s => s.name));
    xlsxPath = await download(page, () => menu(page, 'File', 'Export', 'Excel workbook (.xlsx)'), 'pipeline.xlsx');
    const chk = await S(page, () => { const d = window.sheetStudio.state.active; return { f: d.editText(3, 6), v: d.display(3, 6).text }; });
    const res = verify('xlsx', xlsxPath, `sheets=${names.join(',')}`, 'formulas>=10');
    return { ...res, sample: chk };
  });

  await step('export .xlsx from a typed workbook: exact formulas and values', async () => {
    await S(page, () => { window.sheetStudio.tools.newBlank(); });
    await page.waitForTimeout(100);
    await typeIn(page, 'A1', 'Item'); await typeIn(page, 'B1', 'Price');
    await typeIn(page, 'A2', 'Pen'); await typeIn(page, 'B2', '1.5');
    await typeIn(page, 'A3', 'Book'); await typeIn(page, 'B3', '12');
    await typeIn(page, 'B4', '=SUM(B2:B3)');
    await typeIn(page, 'C4', '=IF(B4>10,"big","small")');
    await clickCell(page, 'A1'); await page.click('.tb-btn[data-id="bold"]');
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('x', () => { d.applyStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { fill: '#dcfce7' }); d.merge({ r1: 5, c1: 0, r2: 5, c2: 2 }); }); });
    await S(page, () => window.sheetStudio.viewer.showSheet(window.sheetStudio.state.active.sheet.id));
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('Add sheet', () => { const s = d.addSheet('Data 2'); d.input(0, 0, '=Sheet1!B4*2', s); }); });
    const file = await download(page, () => menu(page, 'File', 'Export', 'Excel workbook (.xlsx)'), 'typed.xlsx');
    return verify('xlsx', file, 'sheets=Sheet1,Data 2', 'Sheet1!B4==SUM(B2:B3)', 'Sheet1!B4=13.5', 'Sheet1!C4=big', "Data 2!A1==Sheet1!B4*2", 'Data 2!A1=27', 'bold:Sheet1!A1', 'fill:Sheet1!A2=dcfce7', 'merged:Sheet1!A6:C6');
  });

  await step('export .csv, .tsv, .json, .ods (Python csv/json/zip)', async () => {
    const csvFile = await download(page, () => menu(page, 'File', 'Export', 'CSV, this sheet (.csv)'), 'typed.csv');
    const a = verify('csv', csvFile, 'rows=4', '0,0=Item', '3,1=13.5', '3,2=big');
    const jsonFile = await download(page, () => menu(page, 'File', 'Export', 'JSON (.json)'), 'typed.json');
    const b = verify('json', jsonFile, 'Sheet1.1.0=Pen', 'Sheet1.2.1=12', 'Data 2.0.0=27');
    const odsFile = await download(page, () => menu(page, 'File', 'Export', 'OpenDocument (.ods)'), 'typed.ods');
    const c = verify('ods', odsFile, 'sheets=2', 'text=Book');
    return { csv: a, json: b, ods: c };
  });

  await step('export print-ready PDF (text, and every letter drawn)', async () => {
    await S(page, () => { window.sheetStudio.tools.newFromTemplate('invoice'); });
    await page.waitForTimeout(200);
    await page.click('.tb-btn[data-id="pdf"]');
    await page.waitForSelector('.backdrop.show .dialog');
    const file = await download(page, () => dialogBtn(page, 'Export PDF'), 'invoice.pdf');
    return verify('pdf', file, 'pages>=1', 'text=INVOICE');
  });

  await step('open the exported .xlsx again: formulas, styles and charts survive', async () => {
    await openFile(page, 'typed.xlsx');
    eq(await editText(page, 'B4'), '=SUM(B2:B3)', 'formula');
    eq(await cellText(page, 'B4'), '13.5', 'value');
    const info = await S(page, () => { const d = window.sheetStudio.state.active; return { sheets: d.sheets.map(s => s.name), bold: !!d.getCell(0, 0)?.style?.b, fill: d.getCell(1, 0)?.style?.fill, merges: d.sheet.merges.length }; });
    eq(info.sheets.join(','), 'Sheet1,Data 2', 'sheets');
    assert(info.bold, 'bold kept'); eq((info.fill || '').toLowerCase(), '#dcfce7', 'fill kept'); eq(info.merges, 1, 'merge kept');
    await typeIn(page, 'B2', '2.5');
    eq(await cellText(page, 'A1', 'Data 2'), '29', 'cross-sheet recalc after import');
  });

  await step('open a pipeline .xlsx with charts and validation', async () => {
    await openFile(page, 'pipeline.xlsx');
    const info = await S(page, () => { const d = window.sheetStudio.state.active; return { sheets: d.sheets.length, vals: d.sheets[0].validations.length, frozen: d.sheets[0].frozen }; });
    assert(info.sheets >= 2, 'sheets'); assert(info.vals >= 1, 'validations kept');
    return info;
  });

  await step('clean & deduplicate CSV tool', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), S(page, () => { window.sheetStudio.tools.cleanDialog(); })]);
    await chooser.setFiles(path.join(OUT, 'people.csv'));
    await page.waitForSelector('.clean-stats');
    await page.click('.backdrop.show .check:has-text("Ignore upper/lower case") input');
    const stats = await page.$$eval('.clean-stats .cs b', n => n.map(x => x.textContent));
    eq(stats.join(','), '7,2,1,1,4', 'in, duplicates, empty, trimmed, out');
    const file = await download(page, () => dialogBtn(page, 'Save as CSV'), 'people-clean.csv');
    return verify('csv', file, 'rows=4', '1,0=Ann', '3,0=Cara');
  });

  await step('merge two CSVs into one stacked table', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), S(page, () => { window.sheetStudio.tools.mergeDialog(); })]);
    await chooser.setFiles([path.join(OUT, 'q1.csv'), path.join(OUT, 'q2.csv')]);
    await page.waitForSelector('.backdrop.show .file-list');
    await page.click('.backdrop.show .segmented button:nth-child(2)');
    await dialogBtn(page, 'Merge');
    await page.waitForFunction(() => window.sheetStudio.state.active?.name === 'Merged workbook');
    eq(await cellText(page, 'C1'), 'Source', 'source column');
    eq(await cellText(page, 'A5'), 'East', 'rows stacked');
  });

  await step('convert CSV to XLSX', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), S(page, () => { window.sheetStudio.tools.convertDialog(); })]);
    await chooser.setFiles(path.join(OUT, 'q1.csv'));
    await page.waitForSelector('.backdrop.show select');
    await page.selectOption('.backdrop.show select', 'xlsx');
    const file = await download(page, () => dialogBtn(page, 'Convert'), 'q1.xlsx');
    return verify('xlsx', file, 'q1!B2=100', 'q1!A3=South');
  });

  await step('no console errors on desktop', async () => { assert(!page.errors.length, page.errors.join('\n')); });
  await page.context().close();
}

// ─── Pivot tables ─────────────────────────────────────────────────────────────
if (SECTIONS.includes('kept')) {
  // ─── Files from Excel: what the app shows but doesn't edit goes back into the file ─────
  // tests/make-kept.py makes the file; verify.py compares the parts of both files.
  const orig = path.join(here, 'kept.xlsm');
  const open = (page, edit) => S(page, async ([b64, edit]) => {
    const a = window.sheetStudio;
    for (const d of [...a.state.docs]) d.dirty = false;
    await a.openFile(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'kept.xlsm'));
    if (edit) await new Function('d', `return (async () => { ${edit} })()`)(a.state.active);
  }, [fs.readFileSync(orig).toString('base64'), edit]);
  const save = async (page, name, macros = false) => {
    const b64 = await S(page, async macros => {
      const blob = await (await import('./js/ops.js')).writeXlsx(window.sheetStudio.state.active, { macros });
      let s = ''; for (const b of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(b); return btoa(s);
    }, macros);
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    return file;
  };
  const page = await newPage();
  await step('kept: an Excel file keeps its charts, pictures, tables, sparklines, icons, filter, rules, page setup and macros', async () => {
    await open(page);
    eq(await S(page, () => window.sheetStudio.state.active.sheets[0].charts.length), 3, 'chart, picture and box on the sheet');
    const r = verify('kept', orig, await save(page, 'kept.xlsm', true), 'text=operator="lessThan"', 'text=Whole numbers', 'text=My header', 'text=<filter val="North"/>', 'text=macroEnabled');
    assert(!page.errors.length, page.errors.join('\n'));
    return r;
  });
  await step('kept: without macros it is a plain .xlsx', async () => {
    const file = await save(page, 'kept.xlsx');
    const r = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(any("vba" in n for n in z.namelist()), b"macroEnabled" in z.read("[Content_Types].xml"))', file], { encoding: 'utf8' }).trim();
    eq(r, 'False False', 'macro parts');
  });
  await step('kept: the filter of the file works here: cleared, all rows come back', async () => {
    const r = await S(page, () => { const d = window.sheetStudio.state.active, n = () => Array.from({ length: 12 }, (_, i) => d.isRowHidden(i + 1, d.sheets[0])).filter(Boolean).length, a = n(); d.change('Clear filter', () => d.clearFilter(d.sheets[0], 0)); const b = n(); d.undo(); return [a, b, n()]; });
    eq(JSON.stringify(r), '[8,0,8]', 'hidden rows');
  });
  await step('kept: rules from Excel: a whole number is checked, a rule with a formula lets everything through', async () => {
    const r = await S(page, () => { const a = window.sheetStudio, s = a.state.active.sheets[0], v = a.viewer, whole = v.validationAt(1, 1, s), other = v.validationAt(1, 2, s); return [whole.type, v.validInput(whole, '0'), v.validInput(whole, '4'), other.type, v.validInput(other, '99')]; });
    eq(JSON.stringify(r), '["number",false,true,"other",true]', 'rules');
  });
  await step('kept: SUM(Costs[X]) follows a changed value, a new header and a new row', async () => {
    await open(page, `
      const s = d.sheetByName('Table');
      d.change('Typing', () => d.input(1, 1, '1000', s));
      window.__a = d.value(0, 4, s);
      d.change('Typing', () => d.input(0, 1, 'Cost', s));
      d.change('Insert', () => d.shift('row', 2, 1, s));
      d.change('Typing', () => d.input(2, 1, '7', s));
    `);
    const r = await S(page, () => { const d = window.sheetStudio.state.active, s = d.sheetByName('Table'); return [window.__a, d.value(0, 4, s), s.cells.get('0:4').formula, s.tables[0].r2]; });
    eq(JSON.stringify(r), '[1008,1015,"SUM(Costs[Cost])",5]', 'table');
    verify('xlsx', await save(page, 'kept-table.xlsx'), 'Table!E1==SUM(Costs[Cost])');
  });
  await step('kept: the formulas of a table follow a new header and a new sheet name', async () => {
    await open(page, `
      const s = d.sheetByName('Table'), tb = s.tables[0];
      tb.xml = tb.xml.replace('name="Y"/>', 'name="Y"><calculatedColumnFormula>Costs[[#This Row],[X]]*Table!$G$1</calculatedColumnFormula></tableColumn>');
      d.change('Typing', () => d.input(0, 1, 'Cost', s));
      d.change('Rename', () => d.renameSheet(s, 'Prices'));
    `);
    const part = file => execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(*[z.read(n).decode() for n in z.namelist() if "xl/tables/" in n])', file], { encoding: 'utf8' });
    const xml = part(await save(page, 'kept-column.xlsx'));
    assert(xml.includes('<calculatedColumnFormula>Costs[[#This Row],[Cost]]*Prices!$G$1</calculatedColumnFormula>'), xml);
    await S(page, () => { const d = window.sheetStudio.state.active; d.undo(); d.undo(); });
    const back = part(await save(page, 'kept-column.xlsx'));
    assert(back.includes('Costs[[#This Row],[X]]*Table!$G$1'), back);
  });
  await step('kept: charts, sparklines and rules follow new rows and a new sheet name; undo brings all back', async () => {
    await open(page, `
      const s = d.sheets[0];
      d.change('Insert', () => d.shift('row', 1, 2, s));
      d.change('Rename', () => d.renameSheet(s, 'New name'));
    `);
    verify('kept', orig, await save(page, 'kept-moved.xlsm', true), "text='New name'!$D$4:$D$15", "text='New name'!B4:D4", 'text=<formula1>$B$22</formula1>', 'no=Data!').ok;
    await S(page, () => { const d = window.sheetStudio.state.active; d.undo(); d.undo(); });
    verify('kept', orig, await save(page, 'kept-undone.xlsm', true), 'text=Data!$D$2:$D$13', 'text=<formula1>$B$20</formula1>', 'no=New name');
  });
  await step('kept: charts made here are real Excel charts in the file', async () => {
    await open(page, `
      const s = d.sheets[0];
      d.change('Chart', () => { for (const type of ['bar', 'line', 'pie']) s.charts.push({ id: 'own' + type, type, range: 'A1:B13', x: 40, y: 400, w: 400, h: 260, title: 'Own ' + type, legend: true }); });
    `);
    verify('kept', orig, await save(page, 'kept-charts.xlsm', true), 'text=Own bar', 'text=<c:lineChart>', 'text=<c:pieChart>', 'text=Totals');
  });
  await step('kept: a file with something that gets lost says so when it opens', async () => {
    const r = await S(page, async b64 => {
      const f = await import('./vendor/fflate/fflate.js').catch(() => null) || window.fflate, ops = await import('./js/ops.js');
      const files = f.unzipSync(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
      files['xl/connections.xml'] = f.strToU8('<connections xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>');
      return [(await ops.readWorkbook(new File([f.zipSync(files)], 'x.xlsx'))).warnings, (await ops.readWorkbook(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'x.xlsm'))).warnings.length];
    }, fs.readFileSync(orig).toString('base64'));
    assert(/data connections/.test(r[0][0]) && r[1] === 0, JSON.stringify(r));
  });
  await page.context().close();
}

if (SECTIONS.includes('pivot')) {
  const page = await newPage();
  /** The active sheet's pivot as plain data, and its grid as text. */
  const pivot = () => S(page, () => {
    const d = window.sheetStudio.state.active, p = d.sheet.pivots[0];
    if (!p) return null;
    const rows = [];
    for (let r = p.out.r1; r <= p.out.r2; r++) { rows.push([]); for (let c = p.out.c1; c <= p.out.c2; c++) rows.at(-1).push(d.display(r, c).text); }
    return { rows, out: p.out, src: p.src, sel: p.sel, error: p.error || null, fields: { rows: p.rows.map(x => x.g || x.f), cols: p.cols.map(x => x.g || x.f), filters: p.filters.map(x => x.f), values: p.values.map(v => v.agg) } };
  });
  const row = (p, label) => p.rows.find(r => r[0].trim() === label);
  const num = s => +s.replace(/[$,]/g, '');
  const chip = (zone, n = 1) => page.click(`.pv-zone[data-zone="${zone}"] .pv-chip:nth-child(${n})`);
  const pick = async (...labels) => {
    for (const [i, label] of labels.entries()) {
      const item = page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).last();
      if (i < labels.length - 1) await item.hover(); else await item.click();
      await page.waitForTimeout(80);
    }
  };

  await step('pivot: dialog finds the whole table and suggests layouts', async () => {
    await openFile(page, 'orders.csv');
    await page.click('.tb-btn[data-id="pivot"]');
    await page.waitForSelector('.pv-card');
    assert((await page.inputValue('.pv-dialog .input.mono')).endsWith('!A1:E301'), 'source ' + await page.inputValue('.pv-dialog .input.mono'));
    const cards = await page.$$eval('.pv-card strong', n => n.map(x => x.textContent));
    assert(cards.includes('Revenue by Region and Product'), cards.join(' | '));
    await page.screenshot({ path: path.join(OUT, 'pivot-dialog.png') });
    await page.click('.pv-card:has-text("Revenue by Region and Product")');
    await dialogBtn(page, 'Create');
    await page.waitForSelector('.pv-panel');
    const p = await pivot();
    eq(JSON.stringify(p.fields), JSON.stringify({ rows: [1], cols: [2], filters: [], values: ['sum'] }), 'fields');
    eq(p.rows.filter(r => /^west$/i.test(r[0].trim())).length, 1, 'west and West are one entry');
    assert(row(p, '(blank)'), 'orders without a region are kept');
    await page.screenshot({ path: path.join(OUT, 'pivot-panel.png') });
    return cards.join(' | ');
  });

  await step('pivot: totals agree with a separate calculation, saved as a live Excel pivot', async () => {
    const file = await download(page, () => page.keyboard.press('Control+s'), 'orders-pivot.xlsx');
    assert(await S(page, () => window.sheetStudio.state.active.name) === 'orders.xlsx', 'a CSV with a pivot is saved as .xlsx');
    return verify('pivot', file, 'orders', 'Pivot', 'Region', 'Product', 'Revenue', 'sum');
  });

  await step('pivot: follows edits and new rows in the source, one undo step', async () => {
    const before = num(row(await pivot(), 'Grand total').at(-1));
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[0].id); });
    await typeIn(page, 'B302', 'Island');
    await typeIn(page, 'C302', 'Pen');
    await typeIn(page, 'E302', '1000');
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[1].id); });
    let p = await pivot();
    eq(p.src.r2, 301, 'source has grown');
    eq(num(row(p, 'Island').at(-1)), 1000, 'new region');
    assert(Math.abs(num(row(p, 'Grand total').at(-1)) - before - 1000) < 0.011, 'grand total');
    await page.keyboard.press('Control+z');
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[1].id); });
    p = await pivot();
    assert(Math.abs(num(row(p, 'Grand total').at(-1)) - before) < 0.011, 'undone');
    await page.keyboard.press('Control+y');
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[1].id); });
    eq(num(row(await pivot(), 'Island').at(-1)), 1000, 'redone');
  });

  await step('pivot: calculated cells cannot be overwritten', async () => {
    await clickCell(page, 'B4');
    const was = await cellText(page, 'B4');
    await page.keyboard.type('9');
    await page.keyboard.press('Enter');
    eq(await cellText(page, 'B4'), was, 'value kept');
    await page.waitForSelector('.toast:has-text("belong to a pivot table")');
  });

  await step('pivot: tick, drag, group by month, average, share of total, sort', async () => {
    await clickCell(page, 'A2');
    await page.click('.pv-field:has-text("Product") input');
    eq((await pivot()).fields.cols.length, 0, 'product removed');
    await page.dragAndDrop('.pv-field:has-text("Date")', '.pv-zone[data-zone="cols"]');
    await page.waitForTimeout(100);
    eq((await pivot()).fields.cols.join(), 'years,months', 'dates are grouped when dropped');
    await chip('cols', 2); await pick('Month');
    eq((await pivot()).fields.cols.join(), 'years', 'months off');
    await page.dragAndDrop('.pv-zone[data-zone="cols"] .pv-chip', '.pv-zone[data-zone="rows"]', { targetPosition: { x: 60, y: 48 } });
    await page.waitForTimeout(100);
    eq((await pivot()).fields.rows.join(), '1,years', 'dragged below Region');
    await chip('values'); await pick('Average');
    eq((await pivot()).fields.values.join(), 'average', 'average');
    await chip('values'); await pick('Sum');
    await chip('values'); await pick('Show as', '% of grand total');
    eq(row(await pivot(), 'Grand total').at(-1), '100.00%', 'share');
    await chip('values'); await pick('Show as', 'Plain value');
    await chip('rows', 2); await pick('Remove field');
    await chip('rows'); await pick('Sum of Revenue: largest first');
    const v = (await pivot()).rows.slice(1, -1).map(r => num(r[1]));
    assert(v.every((x, i) => !i || x <= v[i - 1]), 'sorted ' + v);
    await page.screenshot({ path: path.join(OUT, 'pivot-edited.png') });
  });

  await step('pivot: filter dialog', async () => {
    const n = (await pivot()).rows.length;
    await chip('rows'); await pick('Filter entries…');
    await page.waitForSelector('.pv-items');
    await page.click('.pv-items .check:has-text("North")');
    await dialogBtn(page, 'Apply');
    await page.waitForTimeout(100);
    const p = await pivot();
    eq(p.rows.length, n - 1, 'one row less');
    assert(!row(p, 'North') && await page.isVisible('.pv-filtered'), 'North hidden, chip marked');
    await page.keyboard.press('Control+z');
    eq((await pivot()).rows.length, n, 'undo');
  });

  await step('pivot: double-click shows the rows behind a value', async () => {
    const p = await pivot(), r = p.rows.findIndex(x => x[0].trim() === 'South'), want = num(p.rows[r][1]);
    await page.waitForSelector('.backdrop', { state: 'detached' });
    const at = await cellPoint(page, `B${p.out.r1 + r + 1}`);
    await page.mouse.dblclick(at.x, at.y);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, 'pivot-details.png') });
    const got = await S(page, () => { const d = window.sheetStudio.state.active, u = d.usedRange(); let sum = 0; const regions = new Set(); for (let i = 1; i <= u.r2; i++) { sum += d.sheet.cells.get(`${i}:4`)?.value || 0; regions.add(d.sheet.cells.get(`${i}:1`)?.value); } return { name: d.sheet.name, sum, regions: [...regions] }; });
    eq(got.name, 'Details', 'sheet');
    eq(got.regions.join(), 'South', 'regions');
    assert(Math.abs(got.sum - want) < 0.006, `${got.sum} != ${want}`);
    await page.keyboard.press('Control+z');
  });

  await step('pivot: chart follows the pivot', async () => {
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[1].id); });
    await clickCell(page, 'A2');
    await page.click('.pv-panel .btn:has-text("Chart")');
    await page.waitForTimeout(200);
    const ch = await S(page, () => { const s = window.sheetStudio.state.active.sheet; return { n: s.charts.length, linked: s.charts[0].pivot === s.pivots[0].id }; });
    assert(ch.n === 1 && ch.linked, JSON.stringify(ch));
    await page.screenshot({ path: path.join(OUT, 'pivot-chart.png') });
    await S(page, () => window.sheetStudio.viewer.selectChart(null));
  });

  await step('pivot: renamed source, reopened file stays live', async () => {
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('Rename sheet', () => d.renameSheet(d.sheets[0], "Bob's orders")); });
    const before = await pivot();
    const file = await download(page, () => page.keyboard.press('Control+s'), 'orders-pivot2.xlsx');
    verify('pivot', file, "Bob's orders", 'Pivot', 'Region', '-', 'Revenue', 'sum');
    await openFile(page, 'orders-pivot2.xlsx');
    await S(page, () => { const s = window.sheetStudio; s.viewer.showSheet(s.state.active.sheets[1].id); });
    const again = await pivot();
    eq(JSON.stringify(again.rows), JSON.stringify(before.rows), 'same table');
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('x', () => d.setCell(301, 4, { raw: '5', value: 5 }, d.sheets[0])); });
    eq(num(row(await pivot(), 'Island').at(-1)), 5, 'still live');
  });

  await step('pivot: delete removes the table only', async () => {
    await clickCell(page, 'A2');
    await page.click('.pv-panel .btn:has-text("Delete pivot table")');
    eq(await pivot(), null, 'pivot');
    eq(await cellText(page, 'A2'), '', 'cells');
    eq(await S(page, () => window.sheetStudio.state.active.sheets[0].cells.size > 1000), true, 'source kept');
    await page.keyboard.press('Control+z');
    assert(row(await pivot(), 'Grand total'), 'undo brings it back');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await step('pivot: directly below its source, without reading itself', async () => {
    const res = await S(page, async () => {
      const s = window.sheetStudio, { createPivot } = await import('./js/pivot-ui.js');
      await s.openFile(new File(['K,V\na,1\nb,2\n'], 'below.csv'));
      const d = s.state.active, p = createPivot(d, { sheet: 'below', r1: 0, c1: 0, r2: 2, c2: 1 }, { rows: [{ f: 0, g: null }], values: [{ id: 'v', f: 1, agg: 'sum' }] }, { sheet: d.sheets[0], r: 3, c: 0 });
      d.change('x', () => d.setCell(1, 1, { raw: '5', value: 5 }));
      return p ? JSON.stringify([p.error, p.src.r2, d.sheets[0].cells.get(`${p.out.r2}:1`)?.value]) : 'refused';
    });
    eq(res, '[null,2,7]', 'pivot below its source');
  });
  await step('pivot: agrees with RAND() in its source, and survives merging workbooks', async () => {
    const res = await S(page, async () => {
      const s = window.sheetStudio, { createPivot } = await import('./js/pivot-ui.js');
      const agree = d => d.sheets.flatMap(x => x.pivots.map(p => [p.error || null, p.src.sheet, d.sheets.find(y => y.name === p.src.sheet).cells.get('1:1').value.toPrecision(12) === x.cells.get('1:1').value.toPrecision(12)]));
      await s.openFile(new File(['K,V\na,1\n'], 'rnd.csv'));
      const d = s.state.active, out = [];
      d.change('x', () => d.setCell(1, 1, { raw: '=RAND()', formula: 'RAND()', value: null }));
      createPivot(d, { sheet: 'rnd', r1: 0, c1: 0, r2: 1, c2: 1 }, { rows: [{ f: 0, g: null }], values: [{ id: 'v', f: 1, agg: 'sum' }] });
      out.push(agree(d));
      d.change('x', () => d.setCell(5, 5, { raw: '1', value: 1 }));
      out.push(agree(d));
      d.undo(); out.push(agree(d));
      d.change('x', () => d.setCell(1, 1, { raw: '3', value: 3, formula: null }, d.sheets[0]));
      const blob = await s.ops.writeXlsx(d), read = async name => ({ name, data: await s.ops.readWorkbook(new File([blob], name)) });
      const m = new s.WorkbookDoc('m', s.ops.mergeWorkbooks([await read('a.xlsx'), await read('b.xlsx')], 'sheets'));
      out.push(agree(m));
      m.change('x', () => m.setCell(1, 1, { raw: '8', value: 8 }, m.sheets[2]));
      out.push(agree(m), m.sheets[3].cells.get('1:1').value, m.sheets[1].cells.get('1:1').value);
      return JSON.stringify(out);
    });
    const one = '[[null,"rnd",true]]', two = '[[null,"a rnd",true],[null,"b rnd",true]]';
    eq(res, `[${one},${one},${one},${two},${two},8,3]`, 'pivots agree with their source');
    assert(!page.errors.length, page.errors.join('\n'));
  });

  await page.context().close();

  for (const mobile of [false, true]) {
    const p2 = await newPage({ theme: 'dark', mobile });
    await step(`pivot: dark${mobile ? ' phone' : ''} dialog and panel`, async () => {
      await S(p2, async csv => { await window.sheetStudio.openFile(new File([csv], 'orders.csv')); }, fs.readFileSync(path.join(OUT, 'orders.csv'), 'utf8'));
      await p2.waitForTimeout(300);
      await S(p2, () => { window.sheetStudio.tools.pivotDialog(); });
      await p2.waitForSelector('.pv-card');
      await p2.waitForTimeout(250);
      await p2.screenshot({ path: path.join(OUT, `pivot-dark-dialog${mobile ? '-phone' : ''}.png`) });
      await dialogBtn(p2, 'Create');
      await p2.waitForSelector('.pv-panel');
      await p2.waitForTimeout(350);
      await p2.screenshot({ path: path.join(OUT, `pivot-dark-panel${mobile ? '-phone' : ''}.png`) });
      assert(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      assert(!p2.errors.length, p2.errors.join('\n'));
    });
    await p2.context().close();
  }
}

// ─── Dark theme ───────────────────────────────────────────────────────────────
if (SECTIONS.includes('dark')) {
  const page = await newPage({ theme: 'dark' });
  await step('dark theme: start, template, chart and dialogs', async () => {
    eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'theme');
    await page.screenshot({ path: path.join(OUT, 'dark-start.png') });
    await S(page, () => { window.sheetStudio.tools.newFromTemplate('project'); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'dark-project.png') });
    await S(page, () => { window.sheetStudio.tools.newFromTemplate('inventory'); });
    await page.waitForTimeout(300);
    await S(page, () => { window.sheetStudio.tools.cfDialog(); });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, 'dark-dialog.png') });
    await page.keyboard.press('Escape');
    await typeIn(page, 'E5', '0');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Phone (Pixel 7) ──────────────────────────────────────────────────────────
if (SECTIONS.includes('phone')) {
  for (const theme of ['light', 'dark']) {
    const page = await newPage({ theme, mobile: true });
    await step(`phone ${theme}: start screen, template, tap-to-edit, drawer and sheet`, async () => {
      assert(await page.evaluate(() => document.body.classList.contains('mobile')), 'mobile layout');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-start.png`) });
      await page.tap('.start-card:has-text("Start from a template")');
      await page.waitForSelector('.tp-card');
      await page.tap('.tp-card[data-id="budget"]');
      await page.waitForFunction(() => window.sheetStudio.state.active);
      await page.waitForTimeout(300);
      // Tap a cell, then the formula bar, type a value
      const p = await cellPoint(page, 'B6');
      await page.touchscreen.tap(p.x, p.y);
      await page.waitForTimeout(100);
      await page.tap('.fb-input');
      await page.fill('.fb-input', '900');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      eq(await cellText(page, 'B6'), '$900.00', 'edited from the formula bar');
      eq(await cellText(page, 'B8'), '$5,200.00', 'recalculated');
      // Inputs are at least 16px (no zoom on focus)
      const fs16 = await page.$eval('.fb-input', n => parseFloat(getComputedStyle(n).fontSize));
      assert(fs16 >= 16, 'formula bar font ' + fs16);
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-grid.png`) });
      await page.tap('.tb-btn[data-id="sidebar"]');
      await page.waitForTimeout(300);
      assert(await page.evaluate(() => document.body.classList.contains('side-open')), 'drawer open');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-drawer.png`) });
      await page.tap('#mBackdrop', { position: { x: 380, y: 400 } }).catch(() => page.evaluate(() => document.getElementById('mBackdrop').click()));
      await page.waitForTimeout(250);
      await page.tap('.tb-btn[data-id="inspector"]');
      await page.waitForTimeout(300);
      assert(await page.evaluate(() => document.body.classList.contains('insp-open')), 'bottom sheet open');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-inspector.png`) });
      await page.evaluate(() => document.getElementById('mBackdrop').click());
      await page.tap('#menuBtn');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-menu.png`) });
      await page.keyboard.press('Escape');
      // Undo from the toolbar
      await page.tap('.tb-btn[data-id="undo"]');
      eq(await cellText(page, 'B6'), '$600.00', 'undo on phone');
      assert(!page.errors.length, page.errors.join('\n'));
    });
    await page.context().close();
  }
}

// ─── Local numbers and functions, notes, links, array formulas, what Excel files keep ───
if (SECTIONS.includes('local')) {
  const page = await newPage({ lang: 'de' });
  const read = refs => S(page, refs => { const d = window.sheetStudio.state.active; return refs.map(a => { const m = /^([A-Z])(\d+)$/.exec(a), c = d.getCell(+m[2] - 1, m[1].charCodeAt(0) - 65); return c?.formula ?? c?.value ?? null; }); }, refs);
  await step('German: 1,5 and =SUMME(A1;A2) work, the file holds the English form', async () => {
    await S(page, () => window.sheetStudio.tools.newBlank());
    for (const [ref, v] of [['A1', '1,5'], ['A2', '1.234,50 €'], ['A3', '=SUMME(A1;A2)'], ['A4', '=WENN(A1>1,4;"ja";"nein")'], ['A5', '=SUM(A1,A2)'], ['A6', '24.12.2026'], ['A7', '=A6+1'], ['A8', 'wahr'], ['A9', '=1/0+#NV']]) await typeIn(page, ref, v);
    eq(await cellText(page, 'A2'), '1.234,50 €', 'money'); eq(await cellText(page, 'A3'), '1236', 'SUMME'); eq(await cellText(page, 'A4'), 'ja', 'WENN'); eq(await cellText(page, 'A5'), '1236', 'English formula');
    eq(await cellText(page, 'A8'), 'WAHR', 'boolean'); eq(await editText(page, 'A1'), '1,5', 'edit text'); eq(await editText(page, 'A4'), '=WENN(A1>1,4;"ja";"nein")', 'edit formula');
    eq(JSON.stringify(await read(['A1', 'A3', 'A4', 'A6'])), JSON.stringify([1.5, 'SUM(A1,A2)', 'IF(A1>1.4,"ja","nein")', 46380]), 'stored');
  });
  await step('results that fill several cells: SORT, UNIQUE, FILTER, #SPILL!', async () => {
    for (const [ref, v] of [['C1', '3'], ['C2', '1'], ['C3', '3'], ['C4', '2'], ['D1', '=SORTIEREN(EINDEUTIG(C1:C4))'], ['E1', '=FILTER(C1:C4;C1:C4>1)'], ['F1', '=SEQUENZ(3)']]) await typeIn(page, ref, v);
    eq((await Promise.all(['D1', 'D2', 'D3', 'D4', 'E1', 'E2', 'E3', 'F3'].map(r => cellText(page, r)))).join(), '1,2,3,,3,3,2,3', 'filled');
    await typeIn(page, 'F2', 'im Weg'); eq(await cellText(page, 'F1'), '#ÜBERLAUF!', 'blocked');
    await S(page, () => window.sheetStudio.undo()); eq(await cellText(page, 'F2'), '2', 'free again');
    await typeIn(page, 'G1', '=SUMMENPRODUKT(1/ZÄHLENWENN(C1:C4;C1:C4))'); eq(await cellText(page, 'G1'), '3', 'how many different');
    await typeIn(page, 'C2', '9'); eq(await cellText(page, 'D3'), '9', 'follows its source');
  });
  await step('cut and paste: formulas follow the cells they point at, also to another sheet', async () => {
    await S(page, () => { const s = window.sheetStudio, d = s.state.active; d.change('x', () => { d.addSheet('Zwei'); d.enter(0, 7, '5'); d.enter(1, 7, '=H1*2'); d.enter(2, 7, '=H2+H1'); }); s.viewer.gotoName('H1:H2'); s.copySelection(true); s.viewer.gotoName('J5'); s.actions.pasteInternal(); });
    eq(await S(page, () => { const d = window.sheetStudio.state.active; return [d.getCell(5, 9).formula, d.getCell(2, 7).formula, d.value(2, 7)].join(); }), 'J5*2,J6+J5,15', 'same sheet');
    await S(page, () => { const s = window.sheetStudio, d = s.state.active; s.viewer.gotoName('J5'); s.copySelection(true); s.viewer.showSheet(d.sheets[1].id); s.viewer.gotoName('B2'); s.actions.pasteInternal(); s.viewer.showSheet(d.sheets[0].id); });
    eq(await S(page, () => { const d = window.sheetStudio.state.active; return [d.getCell(5, 9).formula, d.value(2, 7)].join(); }), 'Zwei!B2*2,15', 'other sheet');
  });
  await step('note and link from the dialogs, shown beside the cell', async () => {
    await clickCell(page, 'A1'); await page.keyboard.press('Shift+F2');
    await page.fill('.backdrop.show textarea', 'Geschätzt'); await dialogBtn(page, 'Speichern'); await page.waitForTimeout(250);
    await clickCell(page, 'B3'); await page.keyboard.press('ControlOrMeta+k');
    await page.fill('.backdrop.show .field:nth-child(1) input', 'javascript:alert(1)'); await dialogBtn(page, 'Speichern');
    assert(await page.isVisible('.backdrop.show'), 'unsafe address refused');
    await page.fill('.backdrop.show .field:nth-child(1) input', 'example.com/x'); await dialogBtn(page, 'Speichern'); await page.waitForTimeout(250);
    eq(await S(page, () => window.sheetStudio.state.active.getCell(2, 1).link), 'https://example.com/x', 'link'); eq(await cellText(page, 'B3'), 'example.com/x', 'text');
    await clickCell(page, 'A1'); await page.waitForSelector('.note-card'); eq(await page.textContent('.note-card'), 'Geschätzt', 'card');
  });
  await step('copy formatting to other cells', async () => {
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('x', () => d.setCell(0, 0, { style: { b: true, fill: '#dcfce7' } })); });
    await clickCell(page, 'A1'); await page.click('.tb-btn[data-id="painter"]'); await clickCell(page, 'C2');
    eq(await S(page, () => JSON.stringify([window.sheetStudio.state.active.getCell(1, 2).style, window.sheetStudio.state.active.value(1, 2)])), '[{"b":true,"fill":"#dcfce7"},9]', 'C2');
  });
  await step('.xlsx keeps notes, links, colour rules, array and LET formulas; checked with openpyxl', async () => {
    await S(page, () => { const d = window.sheetStudio.state.active; d.change('x', () => {
      d.enter(10, 0, '=LET(x,A1*2,x+1)'); d.enter(11, 0, '=SUM(C1:C4*C1:C4)');
      const g = { r1: 0, c1: 2, r2: 3, c2: 2 };
      d.sheet.conditionalRules.push({ id: 'a', range: g, type: 'top', a: '2', style: { fill: '#fee2e2' } }, { id: 'b', range: g, type: 'scale', colors: ['#f8696b', '#ffeb84', '#63be7b'] }, { id: 'c', range: g, type: 'formula', a: '=C1>IFS(1,2)', style: { b: true } });
      d.names.STEUER = { sheet: d.sheet.name, r1: 0, c1: 0, r2: 0, c2: 0, name: 'Steuer', label: 'Steuer' }; }); });
    await download(page, () => S(page, () => { window.sheetStudio.exportFile('xlsx'); }), 'local.xlsx');
    const v = JSON.parse(execFileSync('python3', ['-c', `import openpyxl,json,sys
w=openpyxl.load_workbook(sys.argv[1]);s=w.worksheets[0]
f=lambda a:getattr(s[a].value,'text',s[a].value)
print(json.dumps(dict(note=s['A1'].comment.text,link=s['B3'].hyperlink.target,let=f('A11'),arr=f('D1'),ref=s['D1'].value.ref,names=list(w.defined_names.keys()),rules=[r.type for g in s.conditional_formatting for r in g.rules])))`, path.join(OUT, 'local.xlsx')], { encoding: 'utf8' }));
    eq(JSON.stringify(v), JSON.stringify({ note: 'Geschätzt', link: 'https://example.com/x', let: '=_xlfn.LET(_xlpm.x,A1*2,_xlpm.x+1)', arr: '=_xlfn._xlws.SORT(_xlfn.UNIQUE(C1:C4))', ref: 'D1:D3', names: ['Steuer'], rules: ['top10', 'colorScale', 'expression'] }), 'openpyxl');
    await openFile(page, 'local.xlsx');
    eq(await S(page, () => { const d = window.sheetStudio.state.active, s = d.sheet; return JSON.stringify([s.cells.get('0:0').note, s.cells.get('2:1').link, s.cells.get('10:0').formula, d.value(10, 0), s.cells.get('0:3').formula, !!s.cells.get('1:3').spill, d.value(11, 0), s.conditionalRules.map(r => r.type), s.conditionalRules[1].colors.length]); }),
      JSON.stringify(['Geschätzt', 'https://example.com/x', 'LET(x,A1*2,x+1)', 4, 'SORT(UNIQUE(C1:C4))', true, 103, ['top', 'scale', 'formula'], 3]), 'read back');
  });
  await step('a formula this app cannot calculate keeps its result and its text', async () => {
    execFileSync('python3', ['-c', `import openpyxl,sys,zipfile,re
w=openpyxl.Workbook();s=w.active;s['A1']='=_xlfn.BYROW(B1:B2,_xlfn.LAMBDA(_xlpm.r,SUM(_xlpm.r)))';w.save(sys.argv[1]+'.t')
i=zipfile.ZipFile(sys.argv[1]+'.t');o=zipfile.ZipFile(sys.argv[1],'w')
for n in i.namelist():
  d=i.read(n)
  if n.endswith('sheet1.xml'): d=d.replace(b'<v></v>',b'<v>42</v>').replace(b'<v />',b'<v>42</v>').replace(b'<v/>',b'<v>42</v>')
  o.writestr(n,d)
o.close()`, path.join(OUT, 'beyond.xlsx')]);
    await openFile(page, 'beyond.xlsx'); eq(await cellText(page, 'A1'), '42', 'result');
    await download(page, () => S(page, () => { window.sheetStudio.exportFile('xlsx'); }), 'beyond2.xlsx');
    const f = execFileSync('python3', ['-c', "import openpyxl,sys;v=openpyxl.load_workbook(sys.argv[1]).active['A1'].value;print(getattr(v,'text',v))", path.join(OUT, 'beyond2.xlsx')], { encoding: 'utf8' }).trim();
    eq(f, '=_xlfn.BYROW(B1:B2,_xlfn.LAMBDA(_xlpm.r,SUM(_xlpm.r)))', 'formula');
  });
  await step('CSV: semicolons and decimal commas in and out, post codes stay', async () => {
    fs.writeFileSync(path.join(OUT, 'de.csv'), '\ufeffOrt;PLZ;Preis\r\nDresden;01067;1234,5\r\nBonn;53111;7,25\r\n');
    await openFile(page, 'de.csv');
    eq(JSON.stringify(await read(['B2', 'C2', 'C3'])), '["01067",1234.5,7.25]', 'read');
    const out = await S(page, async () => { const s = window.sheetStudio, d = s.state.active; return (await s.tools.exportAs(d, 'csv', d.csv)).blob.text(); });
    eq(out.replace(/^\ufeff/, ''), 'Ort;PLZ;Preis\r\nDresden;01067;1234,5\r\nBonn;53111;7,25\r\n', 'written the same way');
    fs.writeFileSync(path.join(OUT, 'en.csv'), 'Item,Price\nPen,1.25\nBook,"1,234.50"\n');
    await openFile(page, 'en.csv'); eq(JSON.stringify(await read(['B2', 'B3'])), '[1.25,1234.5]', 'English file in German');
  });
  await step('switching to English formulas and back', async () => {
    await S(page, () => { const s = window.sheetStudio; s.tools.newBlank(); const d = s.state.active; d.change('x', () => { d.enter(0, 0, '1.5'); d.enter(1, 0, '=SUM(A1,2.5)'); }); });
    eq(await editText(page, 'A2'), '=SUMME(A1;2,5)', 'German');
    await page.locator('.menubar-item', { hasText: 'Ansicht' }).dispatchEvent('pointerdown'); await page.click('.menu-item:has-text("Englische Formeln")'); await page.waitForTimeout(100);
    eq(await editText(page, 'A2'), '=SUM(A1,2.5)', 'English'); eq(await cellText(page, 'A1'), '1.5', 'number');
    await typeIn(page, 'A3', '=ROUND(A1,0)'); eq(await cellText(page, 'A3'), '2', 'typed');
  });
  await step('a chain of 20,000 formulas calculates', async () => {
    eq(await S(page, () => { const s = window.sheetStudio; s.tools.newBlank(); const d = s.state.active; d.change('x', () => { d.setValue(0, 0, 1); for (let r = 1; r < 20000; r++) d.enter(r, 0, `=A${r}+1`); }); d.change('y', () => d.setValue(0, 0, 2)); return d.value(19999, 0); }), 20001, 'last');
  });
  assert(!page.errors.length, page.errors.join('\n'));
  await page.context().close();
}

// ─── Every language: menus, dialogs and panels, no missing strings ────────────
if (SECTIONS.includes('lang')) {
  for (const lang of (process.env.LANGS || 'en,de,fr,es,cs,pl').split(',')) {
    for (const mobile of [false, true]) {
      const page = await newPage({ lang, mobile });
      await step(`${lang}${mobile ? ' phone' : ''}: all views and dialogs translated`, async () => {
        await page.waitForTimeout(200);
        await S(page, () => { window.sheetStudio.tools.newFromTemplate('pipeline'); });
        await page.waitForTimeout(250);
        if (!mobile) {
          for (const b of await page.$$('.menubar-item')) {
            await b.dispatchEvent('pointerdown'); await page.waitForTimeout(60);
            for (const s of await page.$$('.menu .menu-item:has(.mi-key svg)')) { await s.hover().catch(() => {}); await page.waitForTimeout(40); }
            await page.keyboard.press('Escape');
          }
          for (const b of await page.$$('.tb-btn.has-menu')) { if (await b.isVisible()) { await b.click(); await page.waitForTimeout(50); await page.keyboard.press('Escape'); } }
          for (const b of await page.$$('.rail-btn')) { await b.click(); await page.waitForTimeout(120); }
        } else {
          await page.tap('#menuBtn'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
          await page.tap('.tb-btn[data-id="sidebar"]'); await page.waitForTimeout(200);
          for (const b of await page.$$('.rail-btn')) { await b.click(); await page.waitForTimeout(120); }
          await page.evaluate(() => document.getElementById('mBackdrop').click());
        }
        const dialogs = [
          'templateGallery()', 'chartDialog()', 'pdfDialog()', 'insertFunctionDialog()', 'sortDialog()', 'cfDialog()', 'validationDialog()',
          'findReplaceDialog(true)', 'gotoDialog()', 'defineNameDialog()', 'sizeDialog("col")',
          'convertDialog([new File(["a,b\\n1,2"], "x.csv")])', 'cleanDialog(new File(["a,b\\n1,2\\n1,2"], "x.csv"))', 'mergeDialog([new File(["a\\n1"], "m.csv")])',
        ];
        for (const call of dialogs) {
          await page.evaluate(c => { new Function('t', `t.${c}`)(window.sheetStudio.tools); }, call);
          await page.waitForSelector('.backdrop.show .dialog');
          await page.waitForTimeout(150);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        }
        // Context menus, filter menu, chart inspector, shortcuts, about
        await S(page, () => { const s = window.sheetStudio; s.copySelection(false); });
        await S(page, () => { window.sheetStudio.tools.pasteSpecialDialog(); }); await page.waitForTimeout(120); await page.keyboard.press('Escape');
        for (const kind of ['cell', 'row', 'col', 'sheet']) {
          await S(page, k => { const s = window.sheetStudio; const d = s.state.active; window.dispatchEvent(new Event('x')); import('./js/store.js').then(m => m.emit('ctxmenu', { x: 200, y: 200, kind: k, id: d.sheet.id })); }, kind);
          await page.waitForTimeout(120);
          await page.keyboard.press('Escape');
        }
        await S(page, () => { const s = window.sheetStudio; const d = s.state.active; if (!d.sheet.filter) s.tools.toggleFilter(); s.tools.filterMenu({ c: 0, x: 100, y: 100 }); });
        await page.waitForTimeout(150); await page.keyboard.press('Escape');
        await S(page, () => { const s = window.sheetStudio; const ch = s.state.active.sheet.charts[0]; if (ch) s.viewer.selectChart(ch.id); });
        await page.waitForTimeout(150);
        if (mobile) { await page.tap('.tb-btn[data-id="inspector"]'); await page.waitForTimeout(200); }
        await S(page, () => { window.sheetStudio.viewer.selectChart(null); window.sheetStudio.viewer.select({ r1: 1, c1: 1, r2: 4, c2: 3 }); });
        await page.waitForTimeout(150);
        if (lang !== 'en' && !mobile) await page.screenshot({ path: path.join(OUT, `lang-${lang}.png`) });
        // Pivot tables: dialog, panel, chip menus, filter, context menu
        await S(page, async csv => { await window.sheetStudio.openFile(new File([csv], 'orders.csv')); }, fs.readFileSync(path.join(OUT, 'orders.csv'), 'utf8'));
        await page.waitForTimeout(200);
        await S(page, () => { window.sheetStudio.tools.pivotDialog(); });
        await page.waitForSelector('.pv-card');
        await page.click('.pv-card:nth-child(2)');
        await page.click('.backdrop.show .dlg-footer .btn.primary');
        await page.waitForSelector('.pv-panel');
        await page.waitForTimeout(250);
        if (!mobile) await page.screenshot({ path: path.join(OUT, `lang-pivot-${lang}.png`) });
        for (const sel of ['.pv-zone[data-zone="rows"] .pv-chip', '.pv-zone[data-zone="values"] .pv-chip', '.pv-zone[data-zone="cols"] .icon-btn', '.pv-field .icon-btn']) {
          await page.click(sel); await page.waitForTimeout(80);
          for (const m of await page.$$('.menu .menu-item:has(.mi-key svg)')) { await m.hover().catch(() => {}); await page.waitForTimeout(40); }
          await page.keyboard.press('Escape');
        }
        await S(page, async () => {
          const d = window.sheetStudio.state.active, U = await import('./js/pivot-ui.js');
          U.filterDialog(d.sheet.pivots[0].id, d.sheet.pivots[0].rows[0]);
          import('./js/store.js').then(m => m.emit('ctxmenu', { x: 200, y: 200, kind: 'cell', id: d.sheet.id }));
        });
        await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
        await page.keyboard.press('?'); await page.waitForTimeout(100); await page.keyboard.press('Escape');
        const missing = await page.evaluate(() => window.__missingStrings());
        if (missing.length && process.env.MISSING_OUT) fs.writeFileSync(process.env.MISSING_OUT + `-${mobile ? 'm' : 'd'}.json`, JSON.stringify(missing));
        assert(!missing.length, 'missing translations: ' + JSON.stringify(missing));
        assert(!page.errors.length, page.errors.join('\n'));
      });
      await page.context().close();
    }
  }
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
