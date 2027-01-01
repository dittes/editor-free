// tools.js
// Dialogs and one-shot tools: template gallery, format conversion, CSV
// cleaning, merging, charts, PDF export, functions, sorting, conditional
// formatting, validation, find & replace and the auto-filter menu.

import { state, emit, saveToolOpts } from './store.js';
import { plainSelect } from './ui.js';
import { el, dialog, toast, field, selectEl, segmented, checkboxEl, colorRow, progress, showMenu, pickFiles, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { WorkbookDoc, uid, norm } from './doc.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import { CHART_TYPES, PALETTES, paletteName, chartData, renderChart, svgToPng } from './charts.js';
import { FUNCTION_NAMES, SIGNATURES, rangeAddr, parseRange, colName, quoteSheet, key, MAX_ROWS, MAX_COLS } from './formula.js';
import { LOC, localFn, localSignature, toLocal, fromLocal, plainNumber, shownNumber } from './locale.js';
import { render as formatRender } from './format.js';
import { initPivots, pivotDialog, sortPivot, lockedNote } from './pivot-ui.js';

let app = null;
export function initTools(a) { app = a; initPivots(a); }
export { pivotDialog };

const doc = () => app.doc;
export const stem = ops.stem;

// ─── New workbooks ────────────────────────────────────────────────────────────

export function newBlank() {
  const n = state.docs.filter(d => /^Book\d+$/.test(d.name)).length + 1;
  const d = new WorkbookDoc(`Book${n}`);
  d.isNew = true;
  app.addDoc(d);
  return d;
}

export function newFromTemplate(id) {
  const tpl = TEMPLATES.find(x => x.id === id);
  const data = buildTemplate(id);
  const d = new WorkbookDoc(t(tpl.name), data);
  d.isNew = true;
  app.addDoc(d);
  emit('status', t('Template "{name}" loaded', { name: t(tpl.name) }));
  return d;
}

/** A small picture of a template's first sheet. */
function templatePreview(id) {
  const data = buildTemplate(id);
  const s = data.sheets[0];
  const tmp = new WorkbookDoc('preview', data);
  const [rows, cols] = TEMPLATES.find(x => x.id === id).preview || [11, 6];
  const widths = [...Array(cols).keys()].map(c => Math.min(130, s.colWidths[c] ?? 96));
  const total = widths.reduce((a, b) => a + b, 0);
  const table = el('div.tp-grid', { style: { gridTemplateColumns: widths.map(w => `${(w / total) * 100}%`).join(' ') } });
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = s.cells.get(key(r, c));
    const st = cell?.style || {};
    const text = cell ? formatRender(cell.value, cell.fmt).text : '';
    const isNum = typeof cell?.value === 'number';
    const cf = null;
    table.append(el('div.tp-cell', { style: { background: cf || st.fill || '', color: st.color || '', fontWeight: st.b ? '700' : '', textAlign: st.align || (isNum ? 'right' : 'left'), fontSize: st.size ? `${Math.min(13, st.size * 0.55)}px` : '' } }, String(text).slice(0, 22)));
  }
  void tmp;
  return el('div.tp-preview', table);
}

export async function templateGallery() {
  let pick = null;
  const cards = TEMPLATES.map(tpl => {
    const card = el('button.tp-card', { type: 'button', dataset: { id: tpl.id } },
      templatePreview(tpl.id),
      el('div.tp-meta', el('span.tp-icon', { html: icon(tpl.icon, 18) }), el('div', el('strong', t(tpl.name)), el('span', t(tpl.desc)))));
    card.addEventListener('click', () => { pick = tpl.id; close?.('open'); });
    return card;
  });
  let close = null;
  const res = await dialog({
    title: 'Start from a template', width: 900, className: 'tp-dialog',
    body: el('div.tp-gallery', cards),
    buttons: [{ label: 'Blank workbook', value: 'blank' }, { spacer: true }, { label: 'Cancel', value: null }],
    onOpen: (_, c) => { close = c; },
  });
  if (res === 'blank') return newBlank();
  if (res === 'open' && pick) return newFromTemplate(pick);
  return null;
}

// ─── Convert ──────────────────────────────────────────────────────────────────

export const TARGETS = [['xlsx', 'Excel workbook (.xlsx)'], ['ods', 'OpenDocument (.ods)'], ['csv', 'CSV (.csv)'], ['tsv', 'Tab-separated (.tsv)'], ['json', 'JSON (.json)'], ['pdf', 'PDF (.pdf)']];

/** A workbook (or its active sheet) as a file of the given format. */
export async function exportAs(d, target, opts = {}) {
  switch (target) {
    case 'xlsx': return { blob: await ops.writeXlsx(d, opts), name: `${stem(d.name)}.xlsx` };
    case 'ods': return { blob: await ops.writeOds(d), name: `${stem(d.name)}.ods` };
    case 'csv': return { blob: ops.writeCSV(opts.sheet || d.sheet, opts.delimiter || ',', { bom: opts.bom, dec: opts.dec }), name: `${stem(d.name)}${d.sheets.length > 1 ? ` - ${(opts.sheet || d.sheet).name}` : ''}.csv` };
    case 'tsv': return { blob: ops.writeCSV(opts.sheet || d.sheet, '\t', { dec: LOC.dec }), name: `${stem(d.name)}.tsv` };
    case 'json': return { blob: ops.writeJSON(d), name: `${stem(d.name)}.json` };
    case 'pdf': return { blob: await ops.writePdf(d, { ...state.opts.pdf, chartImages: s => chartImages(d, s), ...opts }), name: `${stem(d.name)}.pdf` };
  }
  throw new Error(`Unknown format ${target}`);
}

export async function convertDialog(files = null) {
  if (!files) {
    files = await pickFiles({ accept: ops.OPEN_ACCEPT, multiple: true });
    if (!files.length) return;
  }
  const o = state.opts.convert;
  const list = el('div.file-list', files.map(f => el('div.fl-item', el('span', { html: icon(fileIcon(f.name), 16) }), el('span.fl-name', f.name), el('span.fl-ext', ops.extOf(f.name).toUpperCase()))));
  const target = selectEl(TARGETS, o.target, v => { o.target = v; saveToolOpts(); });
  const res = await dialog({
    title: 'Convert spreadsheet format', width: 480,
    body: el('div.stack', list, field('Convert to', target, 'CSV, TSV and JSON hold values only; CSV and TSV take the first sheet.')),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Convert', value: true, primary: true }],
  });
  if (!res) return;
  const p = progress('Converting…');
  let ok = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      p.set(i / files.length, t('Converting {name}…', { name: files[i].name }));
      await nextFrame();
      try {
        const data = await ops.readWorkbook(files[i]);
        const d = new WorkbookDoc(files[i].name, data);
        const out = await exportAs(d, o.target);
        p.done();
        const saved = await app.saveBytesAs(out.blob, out.name);
        if (saved !== false) ok++;
      } catch (err) {
        console.error(err);
        toast(t('"{name}" could not be converted: {msg}', { name: files[i].name, msg: err.message }), { kind: 'error', timeout: 6000 });
      }
    }
  } finally { p.done(); }
  if (ok) toast(t('{n} file(s) converted', { n: ok }), { kind: 'success' });
}

function fileIcon(name) {
  const e = ops.extOf(name);
  return e === 'csv' || e === 'tsv' || e === 'txt' ? 'csv' : e === 'json' ? 'code' : 'grid';
}

// ─── Clean & deduplicate CSV ──────────────────────────────────────────────────

export async function cleanDialog(source = null) {
  // Source: a CSV file, or the current sheet when one is open
  let rows, name, delim = LOC.dec === ',' ? ';' : ',', dec = LOC.dec;
  if (source === 'sheet' && doc()) {
    rows = ops.sheetRows(doc().sheet, { display: true });
    name = `${stem(doc().name)} - ${doc().sheet.name}`;
  } else {
    const files = source instanceof File ? [source] : await pickFiles({ accept: '.csv,.tsv,.txt,.tab,.xlsx,.xls,.ods,.json' });
    if (!files.length) return;
    const f = files[0];
    name = stem(f.name);
    try {
      const ext = ops.extOf(f.name);
      if (['csv', 'tsv', 'txt', 'tab'].includes(ext)) { const text = ops.decodeText(new Uint8Array(await f.arrayBuffer())); delim = ext === 'tsv' || ext === 'tab' ? '\t' : ops.detectDelimiter(text); rows = ops.parseCSV(text, delim); dec = undefined; }
      else { const data = await ops.readWorkbook(f); rows = ops.sheetRows(data.sheets[0], { display: true }); }
    } catch (err) { toast(t('"{name}" could not be opened: {msg}', { name: f.name, msg: err.message }), { kind: 'error' }); return; }
  }
  if (!rows.length) { toast(t('There is no data to clean.'), { kind: 'warn' }); return; }
  const o = state.opts.csv;
  const width = Math.max(...rows.map(r => r.length));
  const heads = rows[0] || [];
  const colLabel = i => (o.header && heads[i] ? `${colName(i)} · ${String(heads[i]).slice(0, 24)}` : colName(i));
  const keys = new Set();
  const split = { col: -1, delim: ',' };
  const stats = el('div.clean-stats');
  const preview = el('div.clean-preview');
  let result = null;
  const run = () => {
    let out = ops.cleanRows(rows, { trim: o.trim, dedupe: o.dedupe, emptyRows: o.emptyRows, caseInsensitive: o.caseInsensitive, header: o.header, keys: [...keys] });
    let data = out.rows;
    if (split.col >= 0) data = ops.splitColumn(data, split.col, split.delim, { header: o.header });
    result = data;
    stats.replaceChildren(
      el('span.cs', el('b', String(rows.length)), t('rows in')),
      el('span.cs', el('b', String(out.stats.duplicates)), t('duplicates removed')),
      el('span.cs', el('b', String(out.stats.empty)), t('empty rows removed')),
      el('span.cs', el('b', String(out.stats.trimmed)), t('cells trimmed')),
      el('span.cs.on', el('b', String(data.length)), t('rows out')));
    const show = data.slice(0, 8);
    const w = Math.min(8, Math.max(0, ...show.map(r => r.length)));
    preview.replaceChildren(el('table', show.map((r, i) => el('tr', [...Array(w).keys()].map(j => el(i === 0 && o.header ? 'th' : 'td', String(r[j] ?? '').slice(0, 40)))))));
  };
  const chk = (label, k) => checkboxEl(label, o[k], v => { o[k] = v; saveToolOpts(); run(); });
  const keyList = el('div.chip-row', [...Array(Math.min(width, 30)).keys()].map(i => {
    const b = el('button.chip', { type: 'button', 'aria-pressed': 'false' }, colLabel(i));
    b.addEventListener('click', () => { if (keys.has(i)) keys.delete(i); else keys.add(i); b.setAttribute('aria-pressed', String(keys.has(i))); run(); });
    return b;
  }));
  const splitCol = plainSelect([[-1, t('Don\'t split')], ...[...Array(Math.min(width, 30)).keys()].map(i => [i, colLabel(i)])], -1, v => { split.col = +v; run(); });
  const splitDelim = selectEl([[',', 'Comma'], [';', 'Semicolon'], [' ', 'Space'], ['-', 'Dash'], ['/', 'Slash'], ['|', 'Pipe'], ['@', 'At sign (@)']], ',', v => { split.delim = v; run(); });
  run();
  const res = await dialog({
    title: 'Clean & deduplicate', width: 720,
    body: el('div.stack',
      el('div.clean-opts',
        chk('First row is a header', 'header'),
        chk('Trim spaces and collapse whitespace', 'trim'),
        chk('Remove duplicate rows', 'dedupe'),
        chk('Ignore upper/lower case when comparing', 'caseInsensitive'),
        chk('Remove empty rows', 'emptyRows')),
      field('Compare only these columns (none selected = whole row)', keyList),
      el('div.row2', field('Split column', splitCol), field('at', splitDelim)),
      stats, preview),
    buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Save as CSV', value: 'csv' }, { label: 'Open as workbook', value: 'open', primary: true }],
  });
  if (!res || !result) return;
  if (res === 'csv') {
    await app.saveBytesAs(new Blob([(delim === ';' ? '\ufeff' : '') + ops.toCSV(result, delim === '\t' ? ',' : delim)], { type: 'text/csv' }), `${name}-clean.csv`);
    return;
  }
  const s = ops.sheetFromRows(name.slice(0, 31) || 'Clean', result, { header: o.header, dec });
  const d = new WorkbookDoc(`${name}-clean`, { sheets: [s], format: 'csv' });
  d.isNew = true;
  app.addDoc(d);
}

// ─── Merge ────────────────────────────────────────────────────────────────────

export async function mergeDialog(files = null) {
  if (!files) files = await pickFiles({ accept: ops.OPEN_ACCEPT, multiple: true });
  if (!files.length) return;
  let mode = 'sheets';
  const order = [...files];
  const list = el('div.file-list.sortable');
  const draw = () => list.replaceChildren(...order.map((f, i) => el('div.fl-item',
    el('span', { html: icon(fileIcon(f.name), 16) }), el('span.fl-name', f.name),
    el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Move up', disabled: i === 0, html: icon('chevronUp', 14), onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(); } }),
    el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Remove', html: icon('close', 14), onclick: () => { order.splice(i, 1); draw(); } }))));
  draw();
  const add = el('button.btn.sm', { type: 'button', onclick: async () => { order.push(...(await pickFiles({ accept: ops.OPEN_ACCEPT, multiple: true }))); draw(); } }, t('Add files…'));
  const res = await dialog({
    title: 'Merge workbooks & CSVs', width: 520,
    body: el('div.stack', list, add,
      field('How to merge', segmented([['sheets', 'One sheet per file'], ['stack', 'Stack rows in one sheet']], mode, v => { mode = v; })),
      el('p.dlg-hint', t('Stacking matches files that share a header row and adds a "Source" column.'))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Merge', value: true, primary: true }],
  });
  if (!res || !order.length) return;
  const p = progress('Merging…');
  try {
    const parts = [];
    for (const f of order) parts.push({ name: f.name, data: await ops.readWorkbook(f) });
    const data = ops.mergeWorkbooks(parts, mode);
    const d = new WorkbookDoc(t('Merged workbook'), data);
    d.isNew = true;
    p.done();
    app.addDoc(d);
    toast(t('{n} files merged', { n: parts.length }), { kind: 'success' });
  } catch (err) {
    console.error(err);
    toast(t('Merging failed: {msg}', { msg: err.message }), { kind: 'error' });
  } finally { p.done(); }
}

// ─── Charts ───────────────────────────────────────────────────────────────────

/** PNG pictures of a sheet's charts, for the PDF. */
export async function chartImages(d, sheet) {
  const out = [];
  for (const ch of sheet.charts) {
    const svg = renderChart(chartData(d, { ...ch, sheetId: sheet.id }), ch);
    out.push({ png: await svgToPng(svg, ch.w, ch.h, 2), x: ch.x, y: ch.y, w: ch.w, h: ch.h });
  }
  return out;
}

/** Chart dialog: new chart from the selection, or edit an existing one. Also exports SVG / PNG. */
export async function chartDialog({ id = null, type = null, exportOnly = false } = {}) {
  const d = doc();
  if (!d) return;
  const sheet = d.sheet;
  const existing = id ? sheet.charts.find(c => c.id === id) : null;
  let sel = d.selection;
  if (!existing && sel.r1 === sel.r2 && sel.c1 === sel.c2) {
    const region = app.viewer.currentRegion(sel.r1, sel.c1);
    if (region) sel = region;
  }
  const clip = rg => ({ r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, d.usedRange().r2), c2: Math.min(rg.c2, d.usedRange().c2) });
  if (existing?.type === 'object') return;              // kept from an Excel file as it is
  const ch = existing ? { ...existing } : { type: type || state.opts.chart.type, range: rangeAddr(clip(sel)), title: '', legend: true, palette: 'forest', w: 480, h: 300 };
  if (!existing) {
    // Title from the header above the first value column
    const data = chartData(d, { ...ch, sheetId: sheet.id });
    if (data.series.length === 1 && data.series[0].name && !/^Series/.test(data.series[0].name)) ch.title = data.series[0].name;
  }
  const preview = el('div.ch-preview');
  const msg = el('div.ch-msg');
  const draw = () => {
    const data = chartData(d, { ...ch, sheetId: sheet.id });
    preview.innerHTML = renderChart(data, { ...ch, w: 480, h: 300 });
    msg.textContent = data.series.length ? '' : t('No numbers in this range');
  };
  const types = el('div.ch-types', CHART_TYPES.map(([v, label, ic]) => {
    const b = el('button.ch-type', { type: 'button', 'aria-pressed': String(ch.type === v), html: icon(ic, 22) }, el('span', t(label)));
    b.addEventListener('click', () => { if (/pie|donut/.test(ch.type) !== /pie|donut/.test(v)) ch.colors = undefined; ch.type = v; state.opts.chart.type = v; saveToolOpts(); types.querySelectorAll('.ch-type').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
    return b;
  }));
  const range = el('input.input', { value: ch.range, spellcheck: false });
  range.addEventListener('input', () => { ch.range = range.value.trim(); ch.values = ch.pivot = ch.names = ch.seriesBy = undefined; draw(); });
  const title = el('input.input', { value: ch.title || '', placeholder: t('Chart title') });
  title.addEventListener('input', () => { ch.title = title.value; draw(); });
  const palette = el('div.ch-palettes', Object.entries(PALETTES).map(([k, cols]) => {
    const b = el('button.ch-pal', { type: 'button', 'aria-pressed': String((ch.palette || 'forest') === k), 'data-tip': paletteName(k) }, cols.slice(0, 5).map(c => el('span', { style: { background: c } })));
    b.addEventListener('click', () => { ch.palette = k; ch.colors = undefined; palette.querySelectorAll('.ch-pal').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
    return b;
  }));
  const opts = el('div.row2',
    checkboxEl('Legend', ch.legend !== false, v => { ch.legend = v; draw(); }),
    checkboxEl('Data labels', !!ch.labels, v => { ch.labels = v; draw(); }),
    checkboxEl('Stacked', !!ch.stacked, v => { ch.stacked = v; draw(); }));
  draw();
  const buttons = [{ label: 'SVG', value: 'svg' }, { label: 'PNG', value: 'png' }, { spacer: true }, { label: 'Cancel', value: null }];
  if (!exportOnly) buttons.push({ label: existing ? 'Apply' : 'Insert chart', value: 'insert', primary: true });
  const res = await dialog({
    title: existing ? 'Edit chart' : 'Create chart', width: 820, className: 'ch-dialog',
    body: el('div.ch-layout',
      el('div.ch-side', field('Chart type', types), field('Data range', range, 'Categories in the first column, one series per column.'), field('Title', title), field('Colours', palette), opts),
      el('div.ch-main', preview, msg)),
    buttons,
  });
  if (!res) return;
  const svg = renderChart(chartData(d, { ...ch, sheetId: sheet.id }), { ...ch, w: ch.w || 480, h: ch.h || 300 });
  const base = (ch.title || 'chart').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'chart';
  if (res === 'svg') { await app.saveBytesAs(new Blob([svg], { type: 'image/svg+xml' }), `${base}.svg`); return; }
  if (res === 'png') { await app.saveBytesAs(new Blob([await svgToPng(svg, ch.w || 480, ch.h || 300, 2)], { type: 'image/png' }), `${base}.png`); return; }
  if (!parseRange(ch.range.replace(/^.*!/, '').replace(/\$/g, ''))) { toast(t('"{ref}" is not a cell, range or name.', { ref: ch.range }), { kind: 'warn' }); return; }
  if (existing) {
    d.change('Edit chart', () => { const c = d.sheet.charts.find(x => x.id === id); Object.assign(c, ch); });
  } else {
    // Place it to the right of the data, in view
    const v = app.viewer;
    const x = Math.max(20, Math.round(v.cols.pos(Math.min(sel.c2 + 1, 200)) / v.zoom + 24));
    const y = Math.round(v.rows.pos(sel.r1) / v.zoom);
    const nc = { id: uid('c'), ...ch, x, y, w: 480, h: 300 };
    d.change('Insert chart', () => { d.sheet.charts.push(nc); });
    v.selectChart(nc.id);
    v.scroller.scrollLeft = Math.max(0, x * v.zoom - 200);
  }
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

export async function pdfDialog(d = doc()) {
  if (!d) return;
  const o = state.opts.pdf;
  const sel = d.selection;
  const hasSel = sel.r1 !== sel.r2 || sel.c1 !== sel.c2;
  const set = k => v => { o[k] = v; saveToolOpts(); };
  const res = await dialog({
    title: 'Export print-ready PDF', width: 480,
    body: el('div.stack',
      field('Print', segmented([['sheet', 'This sheet'], ['all', 'All sheets'], ...(hasSel ? [['selection', 'Selection']] : [])], hasSel ? o.scope : o.scope === 'selection' ? 'sheet' : o.scope, set('scope'))),
      el('div.row2',
        field('Orientation', segmented([['portrait', 'Portrait'], ['landscape', 'Landscape']], o.orientation, set('orientation'))),
        field('Paper', selectEl([['a4', 'A4'], ['letter', 'US Letter'], ['a3', 'A3'], ['legal', 'US Legal']], o.paper, set('paper')))),
      field('Scaling', segmented([['none', 'Actual size'], ['width', 'Fit all columns on one page'], ['page', 'Fit sheet on one page']], o.fit, set('fit'))),
      el('div.check-col',
        checkboxEl('Gridlines', o.gridlines, set('gridlines')),
        checkboxEl('Row and column headings', o.headings, set('headings')),
        checkboxEl('Sheet name as page title', o.title, set('title')))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export PDF', value: true, primary: true }],
  });
  if (!res) return;
  const p = progress('Creating PDF…');
  try {
    const out = await exportAs(d, 'pdf', { scope: o.scope === 'selection' && !hasSel ? 'sheet' : o.scope, range: { ...sel } });
    p.done();
    await app.saveBytesAs(out.blob, out.name);
  } catch (err) {
    console.error(err);
    toast(t('The PDF could not be created: {msg}', { msg: err.message }), { kind: 'error' });
  } finally { p.done(); }
}

// ─── Functions ────────────────────────────────────────────────────────────────

const CATS = {
  Math: 'ABS CEILING CEILING.MATH COMBIN DEGREES EVEN EXP FACT FLOOR FLOOR.MATH GCD INT LCM LN LOG LOG10 MOD MROUND ODD PI POWER PRODUCT QUOTIENT RADIANS RAND RANDBETWEEN ROMAN ROUND ROUNDDOWN ROUNDUP SEQUENCE SIGN SQRT SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ TRUNC SIN COS TAN ASIN ACOS ATAN ATAN2',
  Statistics: 'AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS CORREL COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS FORECAST GEOMEAN INTERCEPT LARGE MAX MAXIFS MEDIAN MIN MINIFS MODE MODE.SNGL PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERMUT QUARTILE QUARTILE.INC RANK RANK.EQ RSQ SLOPE SMALL STDEV STDEV.P STDEV.S STDEVP VAR VAR.P VAR.S VARP',
  Lookup: 'ADDRESS CHOOSE COLUMN COLUMNS FILTER HLOOKUP HYPERLINK INDEX INDIRECT LOOKUP MATCH OFFSET ROW ROWS SORT SORTBY TRANSPOSE UNIQUE VLOOKUP XLOOKUP XMATCH',
  Logical: 'AND FALSE IF IFERROR IFNA IFS LET NOT OR SWITCH TRUE XOR',
  Text: 'CHAR CLEAN CODE CONCAT CONCATENATE DOLLAR EXACT FIND FIXED LEFT LEN LOWER MID NUMBERVALUE PROPER REPLACE REPT RIGHT SEARCH SUBSTITUTE T TEXT TEXTAFTER TEXTBEFORE TEXTJOIN TRIM UNICHAR UNICODE UPPER VALUE',
  'Date & time': 'DATE DATEDIF DATEVALUE DAY DAYS DAYS360 EDATE EOMONTH HOUR ISOWEEKNUM MINUTE MONTH NETWORKDAYS NOW SECOND TIME TIMEVALUE TODAY WEEKDAY WEEKNUM WORKDAY YEAR YEARFRAC',
  Financial: 'EFFECT FV IPMT IRR NOMINAL NPER NPV PMT PPMT PV RATE SLN XIRR XNPV',
  Information: 'ERROR.TYPE ISBLANK ISERR ISERROR ISEVEN ISLOGICAL ISNA ISNONTEXT ISNUMBER ISODD ISREF ISTEXT N NA TYPE',
};

export async function insertFunctionDialog() {
  const d = doc();
  if (!d) return;
  let cat = 'All', q = '', chosen = 'SUM';
  const list = el('div.fn-list', { tabindex: 0 });
  const sig = el('div.fn-sig');
  const search = el('input.input', { placeholder: t('Search functions'), type: 'search' });
  const flat = s => s.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '');
  const names = () => (cat === 'All' ? FUNCTION_NAMES : CATS[cat].split(' ')).filter(n => n.includes(q.toUpperCase()) || flat(localFn(n)).includes(flat(q))).sort((a, b) => localFn(a).localeCompare(localFn(b)));
  let close;
  const draw = () => {
    const ns = names();
    if (!ns.includes(chosen)) chosen = ns[0] || '';
    list.replaceChildren(...ns.map(n => el(`div.fn-item${n === chosen ? '.on' : ''}`, { onclick: () => { chosen = n; draw(); }, ondblclick: () => close?.(true), title: localFn(n) === n ? null : n }, localFn(n))));
    sig.textContent = localSignature(SIGNATURES[chosen]) || (chosen ? `${localFn(chosen)}(…)` : '');
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  search.addEventListener('input', () => { q = search.value.trim(); draw(); });
  search.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const ns = names(); const i = ns.indexOf(chosen); chosen = ns[Math.max(0, Math.min(ns.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] || chosen; draw(); }
  });
  const catSel = selectEl([['All', 'All functions'], ...Object.keys(CATS).map(c => [c, c])], 'All', v => { cat = v; draw(); });
  draw();
  const res = await dialog({
    title: 'Insert function', width: 520,
    body: el('div.stack', el('div.row2', search, catSel), list, sig),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Insert', value: true, primary: true }],
    onOpen: (_, c) => { close = c; },
  });
  if (!res || !chosen) return;
  const v = app.viewer, fname = localFn(chosen);
  if (v.editing && v.editor.value.startsWith('=')) {
    const inp = v.editor;
    const pos = inp.selectionStart ?? inp.value.length;
    inp.value = `${inp.value.slice(0, pos)}${fname}(${inp.value.slice(pos)}`;
    inp.focus();
    inp.setSelectionRange(pos + fname.length + 1, pos + fname.length + 1);
    v.onEditorInput();
  } else {
    // Suggest a range: the numbers above, or to the left
    const a = d.activeCell;
    let arg = '';
    if (['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN', 'MEDIAN', 'PRODUCT', 'COUNTA'].includes(chosen)) arg = autoSumRange(d, a.r, a.c) || '';
    v.startEdit('enter', `=${fname}(${arg}`);
  }
}

/** The block of numbers directly above (or left of) a cell, as AutoSum picks it. */
export function autoSumRange(d, r, c) {
  const num = (rr, cc) => typeof d.value(rr, cc) === 'number';
  let r0 = r - 1;
  while (r0 >= 0 && !num(r0, c) && d.value(r0, c) === null && r - r0 < 2) r0--;
  if (r0 >= 0 && num(r0, c)) {
    let top = r0;
    while (top - 1 >= 0 && (num(top - 1, c) || (d.value(top - 1, c) === null && num(top - 2, c)))) top--;
    return rangeAddr({ r1: top, c1: c, r2: r0, c2: c });
  }
  let c0 = c - 1;
  if (c0 >= 0 && num(r, c0)) {
    let left = c0;
    while (left - 1 >= 0 && num(r, left - 1)) left--;
    return rangeAddr({ r1: r, c1: left, r2: r, c2: c0 });
  }
  return null;
}

export function autoSum(fn = 'SUM') {
  const d = doc();
  if (!d) return;
  const v = app.viewer;
  const s = d.selection;
  // A selected block of numbers: totals go below each column
  if (s.r1 !== s.r2 || s.c1 !== s.c2) {
    const r = s.r2 + 1;
    d.change('AutoSum', () => { for (let c = s.c1; c <= s.c2; c++) d.enter(r, c, `=${fn}(${rangeAddr({ r1: s.r1, c1: c, r2: s.r2, c2: c })})`); });
    v.select({ r1: r, c1: s.c1, r2: r, c2: s.c2 });
    return;
  }
  const rg = autoSumRange(d, s.r1, s.c1);
  v.startEdit('enter', `=${localFn(fn)}(${rg || ''}${rg ? ')' : ''}`);
}

// ─── Names & go to ────────────────────────────────────────────────────────────

export async function defineNameDialog(preset = {}) {
  const d = doc();
  if (!d) return;
  const name = el('input.input', { value: preset.name || '', placeholder: 'TaxRate', spellcheck: false });
  const ref = el('input.input', { value: `${quoteSheet(d.sheet.name)}!${rangeAddr(preset.range || d.selection)}`, spellcheck: false });
  const res = await dialog({
    title: 'Define name', width: 420,
    body: el('div.stack', field('Name', name, 'Letters, numbers, dots and underscores; it can\'t look like a cell address.'), field('Refers to', ref)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Define', value: true, primary: true }],
    validate: () => {
      const n = name.value.trim();
      if (!/^[A-Za-z_][\w.]*$/.test(n) || /^[A-Za-z]{1,3}\d+$/.test(n) || /^(TRUE|FALSE)$/i.test(n)) { name.classList.add('bad'); toast(t('That isn\'t a valid name.'), { kind: 'warn' }); return false; }
      return true;
    },
  });
  if (!res) return;
  const txt = ref.value.trim().replace(/^=/, '');
  const bang = txt.lastIndexOf('!');
  const sheetName = bang > 0 ? txt.slice(0, bang).replace(/^'|'$/g, '') : d.sheet.name;
  const rg = parseRange(txt.slice(bang + 1).replace(/\$/g, ''));
  if (!rg || !d.sheetByName(sheetName)) { toast(t('"{ref}" is not a cell, range or name.', { ref: txt }), { kind: 'warn' }); return; }
  const n = name.value.trim().toUpperCase();
  d.change('Define name', () => { d.names[n] = { sheet: d.sheetByName(sheetName).name, ...norm(rg), name: name.value.trim(), label: name.value.trim() }; d.structural = true; });
  emit('status', t('Name "{name}" defined', { name: name.value.trim() }));
}

export async function gotoDialog() {
  const d = doc();
  if (!d) return;
  const input = el('input.input', { placeholder: 'B12, Sheet2!A1:C9, TaxRate', spellcheck: false });
  const names = Object.values(d.names);
  const list = names.length ? el('div.chip-row', names.map(n => el('button.chip', { type: 'button', onclick: () => { input.value = n.label || ''; } }, n.label))) : null;
  const res = await dialog({ title: 'Go to', width: 400, body: el('div.stack', field('Cell, range or name', input), list ? field('Names', list) : null) });
  if (res && input.value.trim()) app.viewer.gotoName(input.value);
}

// ─── Sort ─────────────────────────────────────────────────────────────────────

/** The range a sort or filter applies to: the selection, or the data around the cursor. */
export function dataBlock(d = doc()) {
  const s = d.selection;
  if (s.r1 !== s.r2 || s.c1 !== s.c2) {
    const u = d.usedRange();
    return { r1: s.r1, c1: s.c1, r2: Math.min(s.r2, u.r2), c2: Math.min(s.c2, u.c2) };
  }
  return app.viewer.currentRegion(s.r1, s.c1) || s;
}

const guessHeader = (d, rg) => {
  if (rg.r2 <= rg.r1) return false;
  let text = 0, num = 0;
  for (let c = rg.c1; c <= rg.c2; c++) { const v = d.value(rg.r1, c), w = d.value(rg.r1 + 1, c); if (typeof v === 'string') text++; if (typeof w === 'number') num++; }
  const bold = d.getCell(rg.r1, rg.c1)?.style?.b;
  return text === rg.c2 - rg.c1 + 1 && (num > 0 || bold);
};

export function quickSort(desc) {
  const d = doc();
  if (!d) return;
  const pv = d.pivotAt(d.activeCell.r, d.activeCell.c);
  if (pv) { sortPivot(pv, desc); return; }
  const rg = dataBlock(d);
  const header = d.sheet.filter && d.sheet.filter.r1 === rg.r1 ? true : guessHeader(d, rg);
  const c = d.activeCell.c;
  d.change(desc ? 'Sort Z to A' : 'Sort A to Z', () => d.sort(rg, [{ c, desc }], { header }));
  emit('status', t('Sorted by column {col}', { col: colName(c) }));
}

export async function sortDialog() {
  const d = doc();
  if (!d) return;
  if (d.pivotAt(d.activeCell.r, d.activeCell.c)) { lockedNote(); return; }
  const rg = dataBlock(d);
  let header = guessHeader(d, rg);
  const colLabel = c => (header ? `${colName(c)} · ${d.display(rg.r1, c).text || ''}` : t('Column {col}', { col: colName(c) }));
  const keys = [{ c: d.activeCell.c >= rg.c1 && d.activeCell.c <= rg.c2 ? d.activeCell.c : rg.c1, desc: false }];
  const box = el('div.sort-keys');
  const draw = () => box.replaceChildren(...keys.map((k, i) => el('div.sort-key',
    el('span.sk-label', i === 0 ? t('Sort by') : t('Then by')),
    plainSelect([...Array(rg.c2 - rg.c1 + 1).keys()].map(j => [rg.c1 + j, colLabel(rg.c1 + j)]), k.c, v => { k.c = +v; }),
    segmented([['asc', 'A → Z'], ['desc', 'Z → A']], k.desc ? 'desc' : 'asc', v => { k.desc = v === 'desc'; }),
    i ? el('button.icon-btn.sm', { type: 'button', html: icon('close', 14), 'data-tip': 'Remove', onclick: () => { keys.splice(i, 1); draw(); } }) : el('span'))));
  draw();
  box.querySelectorAll('select option').forEach(o => { o.textContent = colLabel(+o.value); });
  const res = await dialog({
    title: 'Sort range', width: 520,
    body: el('div.stack', el('p.dlg-text', t('Range: {range}', { range: rangeAddr(rg) })),
      checkboxEl('My data has a header row', header, v => { header = v; draw(); box.querySelectorAll('select option').forEach(o => { o.textContent = colLabel(+o.value); }); }),
      box,
      el('button.btn.sm', { type: 'button', onclick: () => { if (keys.length < 4) { keys.push({ c: rg.c1, desc: false }); draw(); } } }, t('Add level'))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Sort', value: true, primary: true }],
  });
  if (!res) return;
  d.change('Sort', () => d.sort(rg, keys, { header }));
}

// ─── Auto filter ──────────────────────────────────────────────────────────────

export function toggleFilter() {
  const d = doc();
  if (!d) return;
  const s = d.sheet;
  if (s.filter) { d.change('Remove filter', () => { d.clearFilter(s); s.filter = null; s._filtered = null; }); emit('status', t('Filter removed')); return; }
  const rg = dataBlock(d);
  if (rg.r2 <= rg.r1) { toast(t('Select a table with a header row first.'), { kind: 'warn' }); return; }
  d.change('Filter', () => { s.filter = { ...rg, cols: {} }; });
  emit('status', t('Filter buttons added to row {row}', { row: rg.r1 + 1 }));
}

export function filterMenu({ c, x, y }) {
  const d = doc();
  const s = d.sheet, f = s.filter;
  if (!f) return;
  const colF = f.cols[c] || {};
  const values = d.columnValues(c);
  const hidden = new Set(colF.hidden || []);
  const search = el('input.input.sm', { type: 'search', placeholder: t('Search') });
  const list = el('div.fm-list');
  const checks = [];
  const draw = () => {
    const q = search.value.toLowerCase();
    list.replaceChildren(...values.filter(v => !q || v.text.toLowerCase().includes(q)).map(v => {
      const cb = checkboxEl('', !hidden.has(v.text), on => { if (on) hidden.delete(v.text); else hidden.add(v.text); });
      cb.querySelector('span').textContent = v.text === '' ? t('(Blanks)') : v.text;
      cb.append(el('em', String(v.n)));
      checks.push(cb);
      return cb;
    }));
  };
  search.addEventListener('input', draw);
  draw();
  const all = el('button.link-btn', { type: 'button', onclick: () => { const allOn = hidden.size > 0; hidden.clear(); if (!allOn) values.forEach(v => hidden.add(v.text)); draw(); } }, t('Select all / none'));
  const condOp = selectEl([['', 'No condition'], ['gt', 'Greater than'], ['lt', 'Less than'], ['eq', 'Equal to'], ['contains', 'Contains'], ['notEmpty', 'Not empty']], colF.cond?.op || '', null);
  const condVal = el('input.input.sm', { value: shownNumber(colF.cond?.a) });
  const apply = () => {
    const cond = condOp.value ? { op: condOp.value, a: condOp.value === 'contains' ? condVal.value : plainNumber(condVal.value) } : null;
    d.change('Filter', () => { d.clearFilter(s, c); s.filter.cols[c] = { hidden: [...hidden], cond }; });
    close();
  };
  const sortBtn = desc => el('button.fm-sort', { type: 'button', onclick: () => {
    d.change(desc ? 'Sort Z to A' : 'Sort A to Z', () => { d.sort({ r1: f.r1, c1: f.c1, r2: f.r2, c2: f.c2 }, [{ c, desc }], { header: true }); s.filter.sort = { c, desc }; });
    close();
  } }, el('span', { html: icon(desc ? 'sortDesc' : 'sortAsc', 16) }), t(desc ? 'Sort Z to A' : 'Sort A to Z'));
  const pop = el('div.menu.filter-pop', { role: 'dialog' },
    sortBtn(false), sortBtn(true),
    el('div.menu-sep'),
    el('div.fm-cond', condOp, condVal),
    search, all, list,
    el('div.fm-foot',
      el('button.btn.sm', { type: 'button', onclick: () => { d.change('Clear filter', () => d.clearFilter(s, c)); close(); } }, t('Clear')),
      el('div.grow'),
      el('button.btn.sm', { type: 'button', onclick: () => close() }, t('Cancel')),
      el('button.btn.sm.primary', { type: 'button', onclick: apply }, t('OK'))));
  document.body.append(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  pop.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  const outside = e => { if (!pop.contains(e.target)) close(); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') apply(); };
  function close() { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); app.viewer.focusGrid(); }
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  document.addEventListener('keydown', key, true);
  search.focus();
}

// ─── Conditional formatting ───────────────────────────────────────────────────

export const CF_TYPES = [
  ['gt', 'Greater than'], ['lt', 'Less than'], ['between', 'Between'], ['eq', 'Equal to'], ['neq', 'Not equal to'],
  ['contains', 'Text contains'], ['empty', 'Is empty'], ['notEmpty', 'Is not empty'],
  ['top', 'Top N values'], ['bottom', 'Bottom N values'], ['aboveAvg', 'Above average'], ['belowAvg', 'Below average'],
  ['dup', 'Duplicate values'], ['unique', 'Unique values'], ['formula', 'Custom formula'],
  ['scale', 'Colour scale'], ['bars', 'Data bars'], ['icons', 'Icons'],
];
const CF_STYLES = [
  ['green', 'Green fill, dark green text', { fill: '#dcfce7', color: '#166534' }],
  ['red', 'Red fill, dark red text', { fill: '#fee2e2', color: '#991b1b' }],
  ['yellow', 'Yellow fill, dark yellow text', { fill: '#fef9c3', color: '#854d0e' }],
  ['blue', 'Blue fill, dark blue text', { fill: '#dbeafe', color: '#1e40af' }],
  ['bold', 'Bold text', { b: true }],
  ['redText', 'Red text', { color: '#dc2626' }],
];

export async function cfDialog(rule = null) {
  const d = doc();
  if (!d) return;
  const r = rule ? structuredClone(rule) : { type: 'gt', a: '', b: '', style: CF_STYLES[0][2], colors: ['#f8696b', '#63be7b'], range: { ...d.selection } };
  const rangeIn = el('input.input', { value: rangeAddr(r.range), spellcheck: false });
  const a = el('input.input', { value: r.type === 'formula' && r.a ? `=${toLocal(String(r.a).replace(/^=/, ''))}` : shownNumber(r.a) }), b = el('input.input', { value: shownNumber(r.b) });
  const styleSel = selectEl(CF_STYLES.map(([k, l]) => [k, l]), CF_STYLES.find(s => JSON.stringify(s[2]) === JSON.stringify(r.style))?.[0] || 'green', v => { r.style = CF_STYLES.find(s => s[0] === v)[2]; });
  const c1 = el('input.sw-custom', { type: 'color', value: r.colors?.[0] || '#f8696b' }), c2 = el('input.sw-custom', { type: 'color', value: r.colors?.at(-1) || '#63be7b' });
  const valueRow = el('div.row2', field('Value', a), field('and', b));
  const fmtRow = field('Format with', styleSel);
  const colorsRow = field('Colours', el('div.row2', c1, c2));
  const typeSel = selectEl(CF_TYPES.filter(x => x[0] !== 'icons' || r.type === 'icons'), r.type, v => { r.type = v; sync(); });
  const sync = () => {
    const needA = ['gt', 'lt', 'between', 'eq', 'neq', 'contains', 'top', 'bottom', 'formula'].includes(r.type);
    valueRow.hidden = !needA;
    b.parentElement.hidden = r.type !== 'between';
    a.placeholder = r.type === 'formula' ? '=A1>100' : r.type === 'top' || r.type === 'bottom' ? '10' : '';
    fmtRow.hidden = ['scale', 'bars', 'icons'].includes(r.type);
    colorsRow.hidden = !(r.type === 'scale' || r.type === 'bars');
    c2.hidden = r.type === 'bars';
  };
  sync();
  const res = await dialog({
    title: rule ? 'Edit conditional format' : 'New conditional format', width: 460,
    body: el('div.stack', field('Apply to range', rangeIn), field('Format cells if', typeSel), valueRow, fmtRow, colorsRow,
      el('p.dlg-hint', t('Custom formulas are written for the top-left cell of the range and move with each cell.'))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Done', value: true, primary: true }],
  });
  if (!res) return;
  const rg = parseRange(rangeIn.value.trim().replace(/\$/g, '').replace(/^.*!/, ''));
  if (!rg) { toast(t('"{ref}" is not a cell, range or name.', { ref: rangeIn.value }), { kind: 'warn' }); return; }
  Object.assign(r, { range: rg, a: r.type === 'formula' ? (a.value.trim() ? `=${fromLocal(a.value.trim().replace(/^=/, ''))}` : '') : r.type === 'contains' ? a.value : plainNumber(a.value), b: plainNumber(b.value), colors: r.type === 'bars' ? [c1.value] : r.colors?.length > 2 ? [c1.value, r.colors[1], c2.value] : [c1.value, c2.value] });
  d.change(rule ? 'Edit conditional format' : 'Conditional format', () => {
    const list = d.sheet.conditionalRules;
    if (rule) { const i = list.findIndex(x => x.id === rule.id); if (i >= 0) list[i] = { ...r, id: rule.id }; }
    else list.push({ ...r, id: uid('cf') });
  });
}

// ─── Data validation ──────────────────────────────────────────────────────────

export async function validationDialog() {
  const d = doc();
  if (!d) return;
  const sel = { ...d.selection };
  const existing = app.viewer.validationAt(sel.r1, sel.c1);
  const v = existing && existing.type !== 'other' ? structuredClone(existing) : { type: 'list', list: [], source: '' };
  const listIn = el('textarea.input', { rows: 4, placeholder: t('One item per line') }, (v.list || []).join('\n'));
  const srcIn = el('input.input', { value: v.source || '', placeholder: 'Sheet2!A2:A10', spellcheck: false });
  const min = el('input.input', { value: shownNumber(v.min), type: 'text', inputmode: 'decimal' }), max = el('input.input', { value: shownNumber(v.max), type: 'text', inputmode: 'decimal' });
  const listRow = el('div.stack', field('Items', listIn), field('…or take the items from a range', srcIn));
  const numRow = el('div.row2', field('Minimum', min), field('Maximum', max));
  const typeSel = segmented([['list', 'Dropdown list'], ['checkbox', 'Checkbox'], ['number', 'Number range']], v.type, x => { v.type = x; sync(); });
  const sync = () => { listRow.hidden = v.type !== 'list'; numRow.hidden = v.type !== 'number'; };
  sync();
  const buttons = [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }];
  if (existing) buttons.unshift({ label: 'Remove validation', value: 'remove' }, { spacer: true });
  const res = await dialog({
    title: 'Data validation', width: 460,
    body: el('div.stack', el('p.dlg-text', t('Range: {range}', { range: rangeAddr(sel) })), field('Allow', typeSel), listRow, numRow),
    buttons,
  });
  if (!res) return;
  d.change(res === 'remove' ? 'Remove validation' : 'Data validation', () => {
    const s = d.sheet;
    // Cut the new range out of existing rules (a simple approach: drop rules fully inside, keep others)
    s.validations = s.validations.filter(x => !(x.range.r1 >= sel.r1 && x.range.r2 <= sel.r2 && x.range.c1 >= sel.c1 && x.range.c2 <= sel.c2) && x.id !== existing?.id);
    if (res === 'remove') return;
    const nv = { id: uid('v'), range: sel, type: v.type };
    if (v.type === 'list') { nv.list = listIn.value.split('\n').map(x => x.trim()).filter(Boolean); if (srcIn.value.trim()) nv.source = srcIn.value.trim().replace(/^=/, ''); }
    if (v.type === 'number') { nv.min = plainNumber(min.value.trim()); nv.max = plainNumber(max.value.trim()); }
    s.validations.push(nv);
    if (v.type === 'checkbox') {
      for (let r = sel.r1; r <= Math.min(sel.r2, sel.r1 + 5000); r++) for (let c = sel.c1; c <= Math.min(sel.c2, sel.c1 + 100); c++) {
        const val = d.value(r, c);
        if (val !== true && val !== false) d.setValue(r, c, String(val).toUpperCase() === 'TRUE');
        d.applyStyle({ r1: r, c1: c, r2: r, c2: c }, { align: 'center' });
      }
    }
  });
}

// ─── Find & replace ───────────────────────────────────────────────────────────

export async function findReplaceDialog(replace = false) {
  const d = doc();
  if (!d) return;
  const find = el('input.input', { placeholder: t('Find'), value: state.lastFind || '' });
  const repl = el('input.input', { placeholder: t('Replace with') });
  const opts = { matchCase: false, whole: false, formulas: false, all: false };
  const count = el('div.dlg-hint');
  const matches = () => {
    const q = find.value;
    if (!q) return [];
    const out = [];
    const norm2 = s => (opts.matchCase ? s : s.toLowerCase());
    const needle = norm2(q);
    for (const s of opts.all ? d.sheets : [d.sheet]) {
      const keys = [...s.cells.keys()].map(k => k.split(':').map(Number)).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      for (const [r, c] of keys) {
        const cell = s.cells.get(key(r, c));
        if (cell.raw == null && cell.formula == null) continue;
        const text = opts.formulas && cell.formula != null ? `=${toLocal(cell.formula)}` : d.display(r, c, s).text;
        const hay = norm2(String(text));
        if (opts.whole ? hay === needle : hay.includes(needle)) out.push({ s, r, c });
      }
    }
    return out;
  };
  let idx = -1;
  const step = dir => {
    const m = matches();
    count.textContent = m.length ? t('{n} matches', { n: m.length }) : t('No matches');
    if (!m.length) return;
    const a = d.activeCell;
    const cur = m.findIndex(x => x.s === d.sheet && x.r === a.r && x.c === a.c);
    idx = cur < 0 ? (dir > 0 ? 0 : m.length - 1) : (cur + dir + m.length) % m.length;
    const hit = m[idx];
    if (hit.s !== d.sheet) app.viewer.showSheet(hit.s.id);
    app.viewer.selectCell(hit.r, hit.c);
  };
  const replaceIn = (text, q, w) => {
    if (opts.whole) return w;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.matchCase ? 'g' : 'gi');
    return String(text).replace(re, () => w);
  };
  const replaceOne = () => {
    const a = d.activeCell;
    const m = matches().find(x => x.s === d.sheet && x.r === a.r && x.c === a.c);
    if (m) d.change('Replace', () => d.input(m.r, m.c, replaceIn(d.editText(m.r, m.c), find.value, repl.value)));
    step(1);
  };
  const replaceAll = () => {
    const m = matches();
    if (!m.length) return;
    d.change('Replace all', () => { for (const x of m) d.input(x.r, x.c, replaceIn(d.editText(x.r, x.c, x.s), find.value, repl.value), x.s); });
    count.textContent = t('{n} cells replaced', { n: m.length });
  };
  find.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); state.lastFind = find.value; step(e.shiftKey ? -1 : 1); } });
  await dialog({
    title: replace ? 'Find & replace' : 'Find', width: 460,
    body: el('div.stack', find, replace ? repl : null,
      el('div.check-col',
        checkboxEl('Match case', false, v => { opts.matchCase = v; }),
        checkboxEl('Match entire cell', false, v => { opts.whole = v; }),
        checkboxEl('Search in formulas', false, v => { opts.formulas = v; }),
        checkboxEl('All sheets', false, v => { opts.all = v; })),
      el('div.row-btns',
        el('button.btn', { type: 'button', onclick: () => step(-1) }, t('Previous')),
        el('button.btn', { type: 'button', onclick: () => step(1) }, t('Next')),
        replace ? el('button.btn', { type: 'button', onclick: replaceOne }, t('Replace')) : null,
        replace ? el('button.btn', { type: 'button', onclick: replaceAll }, t('Replace all')) : null),
      count),
    buttons: [{ label: 'Close', value: true, primary: true }],
  });
  state.lastFind = find.value;
}

// ─── Paste special ────────────────────────────────────────────────────────────

export async function pasteSpecialDialog() {
  const cb = state.clipboard;
  if (!cb) { toast(t('Copy some cells first.'), { kind: 'warn' }); return; }
  let what = 'values', transpose = false;
  const res = await dialog({
    title: 'Paste special', width: 400,
    body: el('div.stack', field('Paste', segmented([['all', 'Everything'], ['values', 'Values only'], ['formats', 'Formats only']], what, v => { what = v; })), checkboxEl('Transpose rows and columns', false, v => { transpose = v; })),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Paste', value: true, primary: true }],
  });
  if (res) app.actions.pasteInternal({ what, transpose });
}

// ─── Small prompts ────────────────────────────────────────────────────────────

export async function sizeDialog(axis) {
  const d = doc();
  if (!d) return;
  const s = d.sheet, sel = d.selection;
  const cur = axis === 'col' ? s.colWidths[sel.c1] ?? 96 : s.rowHeights[sel.r1] ?? 24;
  const input = el('input.input', { type: 'number', value: cur, min: 0, max: axis === 'col' ? 1200 : 600 });
  const res = await dialog({ title: axis === 'col' ? 'Column width' : 'Row height', width: 340, body: field(axis === 'col' ? 'Width in pixels' : 'Height in pixels', input) });
  if (!res) return;
  const v = Math.max(0, Math.round(+input.value || 0));
  d.change(axis === 'col' ? 'Column width' : 'Row height', () => {
    if (axis === 'col') for (let c = sel.c1; c <= Math.min(sel.c2, 2000); c++) s.colWidths[c] = v;
    else for (let r = sel.r1; r <= Math.min(sel.r2, 100000); r++) s.rowHeights[r] = v;
  });
}

export { showMenu, MAX_ROWS, MAX_COLS };
