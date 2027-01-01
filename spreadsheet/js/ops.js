// ops.js
// Pure operations: bytes in, bytes out. Reading and writing .xlsx/.xls/.ods
// (SheetJS), .csv/.tsv/.json (plain JS), print-ready PDF (pdf-lib), and the
// table clean-up used by "Clean & deduplicate".
// SheetJS's community build does not read or write cell styles, so for .xlsx
// we add them ourselves: styles.xml, frozen panes, grid lines and list
// validation are read from and written into the zip with fflate.

import * as lib from './lib.js';
import { key, unkey, colName, addr, parseRange, rangeAddr, valueText, isErr, errOf, ERRORS, parseInput, FErr, numToText, FUNCTION_NAMES, tokenize, parse, shiftFormula, quoteSheet, tableArea, fullTableRefs } from './formula.js';
import { LOC, typing, guessDecimal, localBool } from './locale.js';
import { matchCond, newSheet, uid, DEFAULT_COL_W, DEFAULT_ROW_H } from './doc.js';
import { render, isDateFormat } from './format.js';
import { writePivots, readPivots } from './pivot-xlsx.js';
import { openParts, readKept, readSheetKeep, writeKept, themeColors, insertPiece } from './keep-xlsx.js';
import { t } from './i18n.js';

export const OPEN_ACCEPT = '.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.tab,.txt,.json';
export const stem = name => String(name || 'Workbook').replace(/\.[^.]+$/, '');
export const extOf = name => (/\.([^.]+)$/.exec(name || '')?.[1] || '').toLowerCase();

// ─── CSV / TSV ────────────────────────────────────────────────────────────────

/** Guesses the delimiter from the first lines: , ; tab or |. */
export function detectDelimiter(text) {
  const sample = text.slice(0, 20000).split(/\r?\n/).slice(0, 20).filter(Boolean);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map(l => splitLine(l, d).length);
    if (!counts.length) continue;
    const min = Math.min(...counts), max = Math.max(...counts);
    const score = min > 1 ? min * 10 - (max - min) : 0;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}
function splitLine(line, d) { return parseCSV(line, d)[0] || []; }

/** RFC 4180 CSV → rows of strings. Quotes, doubled quotes and line breaks in fields are handled. */
export function parseCSV(text, delim = 'auto') {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const d = delim === 'auto' ? detectDelimiter(text) : delim;
  const rows = [];
  let row = [], field = '', q = false, i = 0, quoted = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '' && !quoted) { q = true; quoted = true; i++; continue; }
    if (ch === d) { row.push(field); field = ''; quoted = false; i++; continue; }
    if (ch === '\n' || ch === '\r') {
      row.push(field); rows.push(row); row = []; field = ''; quoted = false;
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++; continue;
    }
    field += ch; i++;
  }
  if (field !== '' || row.length || quoted) { row.push(field); rows.push(row); }
  return rows;
}

export function toCSV(rows, delim = ',', eol = '\r\n') {
  const q = v => {
    const s = v == null ? '' : String(v);
    return s.includes(delim) || /["\r\n]/.test(s) || /^\s|\s$/.test(s) && delim !== '\t' ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map(r => r.map(q).join(delim)).join(eol) + (rows.length ? eol : '');
}

/** Tab-separated text for the clipboard (Excel and Google Sheets use the same). */
export function toTSV(rows) {
  return rows.map(r => r.map(v => { const s = v == null ? '' : String(v); return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join('\t')).join('\n');
}
export function parseTSV(text) {
  const rows = parseCSV(text.replace(/\r?\n$/, ''), '\t');
  return rows.length ? rows : [['']];
}

/** HTML table for the clipboard, so pasting into Word, Mail or Google Docs keeps the table. */
export function toHTMLTable(rows, styles) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<table>${rows.map((r, i) => `<tr>${r.map((v, j) => { const st = styles?.[i]?.[j]; return `<td${st ? ` style="${st}"` : ''}>${esc(v)}</td>`; }).join('')}</tr>`).join('')}</table>`;
}

/** Parses an HTML table from the clipboard into rows of strings. */
export function parseHTMLTable(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  return [...table.rows].map(tr => [...tr.cells].map(td => td.innerText ?? td.textContent ?? ''));
}

// ─── Building sheets from plain rows ──────────────────────────────────────────

/** Rows of strings → a sheet, typing each value as if entered (numbers, dates, booleans). dec: the decimal sign, found out when left out. */
export function sheetFromRows(name, rows, { typed = true, header = false, dec = guessDecimal(rows) } = {}) {
  const how = { ...typing(), dec, keepCodes: true };
  const s = newSheet(name);
  rows.forEach((row, r) => row.forEach((v, c) => {
    if (v === '' || v == null) return;
    if (!typed || (header && r === 0)) { s.cells.set(key(r, c), { raw: String(v), value: String(v), formula: null, fmt: null, style: header && r === 0 ? { b: true } : {} }); return; }
    const p = typeof v === 'string' ? parseInput(v.startsWith('=') ? `'${v}` : v, how) : { value: v };
    s.cells.set(key(r, c), { raw: String(v), value: p.value ?? null, formula: null, fmt: p.fmt || null, style: {} });
  }));
  if (header && rows[0]) s.frozen = { rows: 1, cols: 0 };
  autoWidths(s);
  return s;
}

/** Column widths that fit the content (capped), used after importing CSV. */
export function autoWidths(sheet, max = 320) {
  const widths = {};
  for (const [k, cell] of sheet.cells) {
    const c = unkey(k)[1];
    const text = render(cell.value, cell.fmt).text;
    const w = Math.min(max, Math.round(text.length * 7.2 + 18 + (cell.style?.b ? 6 : 0)));
    if (w > (widths[c] || 0)) widths[c] = w;
  }
  for (const [c, w] of Object.entries(widths)) if (w > DEFAULT_COL_W) sheet.colWidths[c] = w;
}

/** A sheet's used area as rows of values (for CSV/JSON/clean-up). display=true gives formatted text. */
export function sheetRows(sheet, { display = false, range = null } = {}) {
  let r2 = -1, c2 = -1;
  for (const [k, cell] of sheet.cells) {
    if (cell.raw == null && cell.formula == null) continue;
    const [r, c] = unkey(k);
    if (r > r2) r2 = r; if (c > c2) c2 = c;
  }
  const rg = range || { r1: 0, c1: 0, r2, c2 };
  const rows = [];
  for (let r = rg.r1; r <= rg.r2; r++) {
    const row = [];
    for (let c = rg.c1; c <= rg.c2; c++) {
      const cell = sheet.cells.get(key(r, c));
      if (!cell || (cell.raw == null && cell.formula == null)) { row.push(display ? '' : null); continue; }
      row.push(display ? render(cell.value, cell.fmt).text : cell.value);
    }
    rows.push(row);
  }
  return rows;
}

/** Values for CSV: plain numbers (dates as shown), TRUE/FALSE, error codes. */
function csvText(cell, dec) {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' && cell.fmt && isDateFormat(cell.fmt)) return render(v, cell.fmt).text;
  if (dec === ',' && typeof v === 'number') return valueText(v).replace('.', ',');
  if (dec === ',' && typeof v === 'boolean') return localBool(v);
  return valueText(v);
}

export function writeCSV(sheet, delim = ',', { bom = false, dec = '.' } = {}) {
  const rows = [];
  let r2 = -1, c2 = -1;
  for (const [k, cell] of sheet.cells) { if (cell.raw == null && cell.formula == null) continue; const [r, c] = unkey(k); r2 = Math.max(r2, r); c2 = Math.max(c2, c); }
  for (let r = 0; r <= r2; r++) { const row = []; for (let c = 0; c <= c2; c++) row.push(csvText(sheet.cells.get(key(r, c)), dec)); rows.push(row); }
  return new Blob([(bom ? '﻿' : '') + toCSV(rows, delim, delim === '\t' ? '\n' : '\r\n')], { type: delim === '\t' ? 'text/tab-separated-values' : 'text/csv' });
}

// ─── JSON ─────────────────────────────────────────────────────────────────────

const jsonVal = v => (v instanceof FErr ? v.code : v);

/** A sheet as JSON: an array of objects when the first row looks like a header, otherwise an array of arrays. */
export function sheetToJSON(sheet) {
  const rows = sheetRows(sheet).map(r => r.map(jsonVal));
  const head = rows[0] || [];
  const isHeader = rows.length > 1 && head.length && head.every(h => typeof h === 'string' && h.trim()) && new Set(head).size === head.length;
  if (!isHeader) return rows;
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? null])));
}

export function writeJSON(doc) {
  const data = doc.sheets.length === 1 ? sheetToJSON(doc.sheets[0]) : Object.fromEntries(doc.sheets.map(s => [s.name, sheetToJSON(s)]));
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}

export function readJSON(text) {
  const data = JSON.parse(text);
  const toRows = arr => {
    if (!Array.isArray(arr)) return [[JSON.stringify(arr)]];
    if (arr.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
      const cols = [...new Set(arr.flatMap(o => Object.keys(o)))];
      return [cols, ...arr.map(o => cols.map(c => cellish(o[c])))];
    }
    return arr.map(r => (Array.isArray(r) ? r.map(cellish) : [cellish(r)]));
  };
  const cellish = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v);
  if (Array.isArray(data)) return [{ name: 'Sheet1', rows: toRows(data) }];
  if (data && typeof data === 'object') {
    const entries = Object.entries(data);
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) return entries.map(([n, v]) => ({ name: n.slice(0, 31), rows: toRows(v) }));
    return [{ name: 'Sheet1', rows: toRows([data]) }];
  }
  return [{ name: 'Sheet1', rows: [[String(data)]] }];
}

function typedSheet(name, rows, header) {
  const s = newSheet(name);
  rows.forEach((row, r) => row.forEach((v, c) => {
    if (v === '' || v == null) return;
    if (typeof v === 'number' || typeof v === 'boolean') { s.cells.set(key(r, c), { raw: valueText(v), value: v, formula: null, fmt: null, style: {} }); return; }
    const p = parseInput(String(v).startsWith('=') ? `'${v}` : String(v), { keepCodes: true });
    s.cells.set(key(r, c), { raw: String(v), value: p.value ?? null, formula: null, fmt: p.fmt || null, style: header && r === 0 ? { b: true } : {} });
  }));
  if (header) s.frozen = { rows: 1, cols: 0 };
  autoWidths(s);
  return s;
}

// ─── Reading any supported file ───────────────────────────────────────────────

/** File → {sheets, names, format}. */
export async function readWorkbook(file) {
  const ext = extOf(file.name);
  if (['csv', 'tsv', 'tab', 'txt'].includes(ext)) {
    const text = decodeText(new Uint8Array(await file.arrayBuffer()));
    const delimiter = ext === 'tsv' || ext === 'tab' ? '\t' : detectDelimiter(text);
    const rows = parseCSV(text, delimiter), dec = guessDecimal(rows, delimiter === ';' ? LOC.dec : '.');
    const header = looksLikeHeader(rows);
    return { sheets: [sheetFromRows(stem(file.name).slice(0, 31) || 'Sheet1', rows, { header, dec })], names: {}, format: ext === 'tsv' || ext === 'tab' ? 'tsv' : 'csv', csv: { delimiter, dec, bom: text.charCodeAt(0) === 0xFEFF } };
  }
  if (ext === 'json') {
    const text = decodeText(new Uint8Array(await file.arrayBuffer()));
    const parts = readJSON(text);
    return { sheets: parts.map(p => typedSheet(p.name || 'Sheet1', p.rows, looksLikeHeader(p.rows))), names: {}, format: 'json' };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return readSpreadsheet(bytes, ext);
}

export function decodeText(bytes) {
  // The mark at the start of a UTF-8 file is kept, so that saving can write it again
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function looksLikeHeader(rows) {
  if (rows.length < 2) return false;
  const h = rows[0], d = rows[1];
  if (!h.length || h.some(x => String(x).trim() === '')) return false;
  const isNum = x => /^[-+]?[\d.,]+%?$/.test(String(x).trim());
  return h.every(x => !isNum(x)) && (d.some(isNum) || rows.length > 2);
}

const XLFN = ['XLOOKUP', 'XMATCH', 'IFS', 'SWITCH', 'CONCAT', 'TEXTJOIN', 'MAXIFS', 'MINIFS', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'RANK.EQ', 'MODE.SNGL', 'PERCENTILE.INC', 'PERCENTILE.EXC', 'QUARTILE.INC', 'CEILING.MATH', 'FLOOR.MATH', 'IFNA', 'DAYS', 'ISOWEEKNUM', 'NUMBERVALUE', 'UNICHAR', 'UNICODE', 'XOR', 'TEXTBEFORE', 'TEXTAFTER', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'LET', 'FORECAST.LINEAR'];
const xlfnRe = new RegExp(`(?<![\\w.])(${[...XLFN, 'FILTER', 'SORT'].map(f => f.replace('.', '\\.')).join('|')})\\(`, 'gi');
const KNOWN = new Set(FUNCTION_NAMES);
/** Text in quotes stays as it is; everything between is changed by fn. */
const outsideText = (f, fn) => f.split(/("(?:[^"]|"")*")/).map((x, i) => (i % 2 ? x : fn(x))).join('');

/** Excel wants functions newer than 2007 marked, and the names a LET defines too. */
function toExcelFormula(f) {
  if (/\bLET\s*\(/i.test(f)) {
    try {
      const names = new Set();
      const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'fn' && n.name === 'LET') n.args.forEach((x, i) => { if (i % 2 === 0 && i < n.args.length - 1 && x.k === 'name') names.add(x.v.toUpperCase()); }); [n.a, n.b, ...(n.args || [])].forEach(walk); };
      walk(parse(f));
      let out = '', last = 0;
      for (const tk of tokenize(f)) if (tk.t === 'name' && names.has(tk.v.toUpperCase())) { out += `${f.slice(last, tk.s)}_xlpm.`; last = tk.s; }
      f = out + f.slice(last);
    } catch { /* not a formula we understand: leave it alone */ }
  }
  return outsideText(f, x => x.replace(xlfnRe, (m, n) => `_xlfn.${/^(FILTER|SORT)$/i.test(n) ? '_xlws.' : ''}${n.toUpperCase()}(`));
}
const fromExcelFormula = f => outsideText(f, x => {
  const y = x.replace(/(?:_xlfn\.(?:_xlws\.)?|_xlws\.)([A-Z0-9.]+)(?=\()/gi, (m, n) => (KNOWN.has(n.toUpperCase()) ? n : m)).replace(/COM\.MICROSOFT\.(?=[A-Z])/g, '');
  return /LAMBDA\(/.test(f) ? y : y.replace(/_xlpm\./g, '');
});
/** Uses something this app cannot calculate: another file, or a function it doesn't know. */
const beyondUs = f => /\[[^\]]*\]/.test(f) || [...f.replace(/"(?:[^"]|"")*"/g, '').matchAll(/([A-Z_][A-Z0-9_.]*)\(/gi)].some(m => !KNOWN.has(m[1].toUpperCase()));

// OpenDocument has its own names for functions that came from Excel
const ODF = new RegExp(`(?<![\\w.])(${['XLOOKUP', 'XMATCH', 'IFS', 'SWITCH', 'CONCAT', 'TEXTJOIN', 'MAXIFS', 'MINIFS', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'RANK.EQ', 'MODE.SNGL', 'PERCENTILE.INC', 'PERCENTILE.EXC', 'QUARTILE.INC', 'CEILING.MATH', 'FLOOR.MATH', 'FILTER', 'SORT', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'LET', 'FORECAST.LINEAR'].map(f => f.replace('.', '\\.')).join('|')})\\(`, 'g');
const toOdfFormula = f => outsideText(f, x => x.replace(ODF, 'COM.MICROSOFT.$1('));

/** .xlsx / .xls / .ods bytes → {sheets, names, format}. */
export async function readSpreadsheet(bytes, ext = 'xlsx') {
  const XLSX = await lib.xlsx();
  const wb = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true, cellDates: false, dense: false, xlfn: true });
  const extra = ext === 'xlsx' || ext === 'xlsm' ? await readXlsxExtras(bytes).catch(err => { console.warn('styles', err); return null; }) : null;
  const odsObjects = ext === 'ods' && await hasObjects(bytes);
  const sheets = wb.SheetNames.map((name, si) => {
    const ws = wb.Sheets[name];
    const s = newSheet(name);
    const ex = extra?.sheets[si];
    for (const a of Object.keys(ws)) {
      if (a[0] === '!') continue;
      const c = ws[a];
      const m = /^([A-Z]+)(\d+)$/.exec(a);
      if (!m) continue;
      const [first, last] = c.F ? c.F.split(':') : [];
      const r = +m[2] - 1, col = colIndexOf(m[1]);
      const cell = { raw: null, value: null, formula: null, fmt: c.z && c.z !== 'General' ? (ext === 'ods' ? fromOds(String(c.z)) : fromXlsx(String(c.z))) : null, style: {} };
      if (c.f) { cell.formula = fromExcelFormula(c.f); cell.raw = `=${cell.formula}`; }
      else if (c.F && last && first !== a) c.t = 'z'; // filled by the array formula in the first cell
      if (c.t === 'n') cell.value = c.v;
      else if (c.t === 's' || c.t === 'str') cell.value = c.v == null ? '' : String(c.v);
      else if (c.t === 'b') cell.value = !!c.v;
      else if (c.t === 'e') cell.value = errOf(c.w && ERRORS.includes(c.w) ? c.w : '#VALUE!');
      else if (c.t === 'd') cell.value = c.v instanceof Date ? (c.v - Date.UTC(1899, 11, 30)) / 86400000 : c.v;
      if (!c.f && cell.value !== null && cell.value !== '') cell.raw = valueText(cell.value);
      if (!c.f && cell.value === '') cell.value = null;
      if (c.f && beyondUs(cell.formula)) cell.cached = cell.value;
      if (c.t === 's' && c.r && /<r[ >]/.test(c.r) && /<rPr/.test(c.r)) cell.rich = { text: cell.value, xml: c.r };   // words of different looks in one cell
      const note = c.c?.length ? c.c.map(x => (x.t || '').replace(/\r\n?/g, '\n').trim()).filter(Boolean).join('\n\n') : '';
      if (note) cell.note = note;
      const link = cleanTarget(c.l?.Target);
      if (link) cell.link = link;
      const st = ex?.styles.get(a);
      if (st) { Object.assign(cell.style, st.style); if (st.fmt && !cell.fmt) cell.fmt = fromXlsx(st.fmt); }
      if (cell.raw == null && cell.formula == null && !cell.fmt && !cell.note && !cell.link && !Object.keys(cell.style).length) continue;
      s.cells.set(key(r, col), cell);
    }
    (ws['!merges'] || []).forEach(m => s.merges.push({ r1: m.s.r, c1: m.s.c, r2: m.e.r, c2: m.e.c }));
    (ws['!cols'] || []).forEach((col, i) => {
      if (!col) return;
      const w = col.wpx || (col.wch ? Math.round(col.wch * 7 + 5) : col.width ? Math.round(col.width * 7 + 5) : null);
      if (w && Math.abs(w - DEFAULT_COL_W) > 2) s.colWidths[i] = Math.round(w);
      if (col.hidden) s.hiddenCols[i] = true;
      if (col.level) s.colLevels[i] = col.level;
    });
    (ws['!rows'] || []).forEach((row, i) => {
      if (!row) return;
      const h = row.hpx || (row.hpt ? row.hpt * 4 / 3 : null);
      if (h && Math.abs(h - DEFAULT_ROW_H) > 3) s.rowHeights[i] = Math.round(h);
      if (row.hidden) s.hiddenRows[i] = true;
      if (row.level) s.rowLevels[i] = row.level;
    });
    if (ws['!autofilter']?.ref) { const rg = parseRange(ws['!autofilter'].ref); if (rg) s.filter = { ...rg, cols: {} }; }
    if (ex) {
      s.frozen = ex.frozen;
      s.showGrid = ex.showGrid;
      s.validations = ex.validations;
      s.conditionalRules = ex.rules;
      s.keep = ex.keep;
      if (s.filter && ex.filter) s.filter.cols = Object.fromEntries(Object.entries(ex.filter).map(([c, v]) => [s.filter.c1 + +c, v]));
      if (ex.tabColor) s.tabColor = ex.tabColor;
    }
    return s;
  });
  const names = {};
  for (const n of wb.Workbook?.Names || []) {
    if (!n.Ref || n.Name.startsWith('_xlnm')) continue;
    const m = /^(?:'?(.+?)'?!)?(.+)$/.exec(n.Ref);
    const rg = m && parseRange(m[2].replace(/\$/g, ''));
    // A name may count for one sheet only; where the whole workbook has the same one, that one is used
    const local = sheets[n.Sheet]?.id || null, k = n.Name.toUpperCase();
    if (rg && !(names[k] && local)) names[k] = { name: n.Name, label: n.Name, sheet: m[1] || sheets[0].name, ...rg, ...(local ? { local } : {}) };
  }
  let kept = null;
  try { if (extra) kept = readKept(extra.zip, sheets, extra.parts, { names, uid, toFormula: fromExcelFormula, allNames: extra.all }); } catch (err) { console.warn('kept parts', err); }
  if (kept && extra.font) kept.book.font = extra.font;
  const skipped = extra ? readPivots(sheets, extra.parts, extra.parse, extra.numFmt, names) : 0;
  const warnings = skipped ? [t('{n} pivot table(s) use Excel features that are not available here. Their values are kept, but they no longer update.', { n: skipped })] : [];
  if (kept?.lost.length) warnings.push(t('When you save here, the file loses: {list}.', { list: kept.lost.join(', ') }));
  if (ext === 'ods' && odsObjects) warnings.push(t('Charts and pictures in .ods files are not shown here and are lost when you save.'));
  return { sheets, names, warnings, book: kept?.book || null, format: ext === 'xls' ? 'xlsx' : ext === 'ods' ? 'ods' : 'xlsx' };
}

/** Does an .ods file hold charts or pictures? */
async function hasObjects(bytes) {
  const { unzipSync } = await lib.fflate();
  let found = false;
  try { unzipSync(bytes, { filter: f => { if (/^(Object \d+|Pictures)\/./.test(f.name)) found = true; return false; } }); } catch { /* not a zip */ }
  return found;
}

const cleanTarget = u => (/^(https?|mailto|tel):/i.test(u || '') || u?.startsWith('#') ? u : null);

function colIndexOf(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }

// ─── .xlsx extras: styles, panes, grid lines, validation ─────────────────────

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const BUILTIN_FMT = { 0: null, 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'm/d/yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@' };
const OFFICE = ['#FFFFFF', '#000000', '#E7E6E6', '#44546A', '#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];
let THEME = OFFICE;

function xmlColor(node) {
  if (!node) return null;
  const rgb = node.getAttribute('rgb');
  if (rgb) return `#${rgb.slice(-6).toLowerCase()}`;
  const th = node.getAttribute('theme');
  if (th !== null) {
    let c = THEME[+th] || null;
    const tint = +(node.getAttribute('tint') || 0);
    if (c && tint) c = tintColor(c, tint);
    return c?.toLowerCase() || null;
  }
  const idx = node.getAttribute('indexed');
  if (idx !== null) return ({ 8: '#000000', 9: '#ffffff', 10: '#ff0000', 11: '#00ff00', 12: '#0000ff', 13: '#ffff00' })[idx] || null;
  return null;
}
function tintColor(hex, tint) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint));
  return `#${ch.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

const rid = () => `v${Math.random().toString(36).slice(2, 8)}`;

/** Colour scales, data bars and icons have more settings than the app shows: as long as the colours stay, the original is written. */
const original = cr => { const n = cr.cloneNode(true); n.removeAttribute('priority'); return { type: cr.getAttribute('type'), xml: new XMLSerializer().serializeToString(n).replaceAll(` xmlns="${NS}"`, ''), colors: JSON.stringify([...cr.getElementsByTagNameNS(NS, 'color')].map(xmlColor).filter(Boolean)) }; };

/** Conditional formats of a sheet. Excel's most important rule comes first, ours last. */
function readRules(sx, kids, dxfs) {
  const found = [];
  for (const box of kids(sx, 'conditionalFormatting')) {
    const ranges = (box.getAttribute('sqref') || '').split(/\s+/).map(x => parseRange(x)).filter(Boolean);
    if (!ranges.length) continue;
    for (const cr of kids(box, 'cfRule')) {
      const attr = n => cr.getAttribute(n), f = kids(cr, 'formula').map(n => fromExcelFormula(n.textContent));
      const plain = x => (/^-?[\d.]+(E[-+]?\d+)?$/i.test(x || '') ? x : /^"(?:[^"]|"")*"$/.test(x || '') ? x.slice(1, -1).replace(/""/g, '"') : null);
      const style = dxfs[+(attr('dxfId') ?? -1)] || {}, tl = addr(ranges[0].r1, ranges[0].c1);
      const own = formula => ({ type: 'formula', a: `=${formula}` });
      let r = null;
      switch (attr('type')) {
        case 'cellIs': {
          const op = attr('operator'), kind = { greaterThan: 'gt', lessThan: 'lt', equal: 'eq', notEqual: 'neq', between: 'between' }[op], a = plain(f[0]), b = plain(f[1]);
          if (kind && a !== null && (kind !== 'between' || b !== null)) r = { type: kind, a, b: b ?? '' };
          else if (/etween$/.test(op)) r = own(op === 'between' ? `AND(${tl}>=${f[0]},${tl}<=${f[1]})` : `OR(${tl}<${f[0]},${tl}>${f[1]})`);
          else r = own(`${tl}${{ greaterThan: '>', lessThan: '<', equal: '=', notEqual: '<>', greaterThanOrEqual: '>=', lessThanOrEqual: '<=' }[op] || '='}${f[0]}`);
          break;
        }
        case 'containsText': r = attr('text') ? { type: 'contains', a: attr('text') } : own(f[0]); break;
        case 'containsBlanks': r = { type: 'empty' }; break;
        case 'notContainsBlanks': r = { type: 'notEmpty' }; break;
        case 'duplicateValues': r = { type: 'dup' }; break;
        case 'uniqueValues': r = { type: 'unique' }; break;
        case 'top10': if (attr('percent') !== '1') r = { type: attr('bottom') === '1' ? 'bottom' : 'top', a: attr('rank') || '10' }; break;
        case 'aboveAverage': r = { type: attr('aboveAverage') === '0' ? 'belowAvg' : 'aboveAvg' }; break;
        case 'colorScale': r = { type: 'scale', colors: kids(cr, 'color').map(xmlColor).filter(Boolean), xl: original(cr) }; break;
        case 'dataBar': r = { type: 'bars', colors: kids(cr, 'color').map(xmlColor).filter(Boolean), xl: original(cr) }; break;
        case 'iconSet': {
          const box = kids(cr, 'iconSet')[0];
          r = { type: 'icons', set: box?.getAttribute('iconSet') || '3TrafficLights1', reverse: box?.getAttribute('reverse') === '1', only: box?.getAttribute('showValue') === '0', levels: kids(box, 'cfvo').map(v => ({ t: v.getAttribute('type'), v: v.getAttribute('val'), gt: v.getAttribute('gte') === '0' })), xl: original(cr) };
          break;
        }
        default: if (f[0]) r = own(f[0]);
      }
      if (!r || (r.colors && !r.colors.length)) continue;
      const prio = +(attr('priority') || 0);
      ranges.forEach(rg => found.push({ prio, rule: { id: rid(), range: rg, style, ...r, ...(r.type === 'formula' ? { a: `=${shiftFormula(r.a.slice(1), rg.r1 - ranges[0].r1, rg.c1 - ranges[0].c1)}` } : {}) } }));
    }
  }
  return found.sort((x, y) => y.prio - x.prio).map(x => x.rule);
}

async function readXlsxExtras(bytes) {
  const { unzipSync, strFromU8 } = await lib.fflate();
  const names = [];
  const files = unzipSync(bytes, { filter: f => { names.push(f.name); return !/sharedStrings|pivotCacheRecords|printerSettings|calcChain/.test(f.name); } });
  const zip = openParts(files, strFromU8);
  const themed = Object.keys(files).find(n => /^xl\/theme\/theme\d*\.xml$/.test(n));
  THEME = (themed && themeColors(zip.xml(themed))) || OFFICE;
  const parseX = name => (files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml') : null);
  const kids = (node, tag) => (node ? [...node.getElementsByTagNameNS(NS, tag)] : []);
  const styles = parseX('xl/styles.xml');
  const numFmts = new Map(kids(styles, 'numFmt').map(n => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode')]));
  const fonts = kids(kids(styles, 'fonts')[0], 'font').map(f => ({
    b: !!f.getElementsByTagNameNS(NS, 'b')[0] && f.getElementsByTagNameNS(NS, 'b')[0].getAttribute('val') !== '0',
    i: !!f.getElementsByTagNameNS(NS, 'i')[0] && f.getElementsByTagNameNS(NS, 'i')[0].getAttribute('val') !== '0',
    u: !!f.getElementsByTagNameNS(NS, 'u')[0],
    s: !!f.getElementsByTagNameNS(NS, 'strike')[0],
    color: xmlColor(f.getElementsByTagNameNS(NS, 'color')[0]),
    size: +(f.getElementsByTagNameNS(NS, 'sz')[0]?.getAttribute('val') || 11),
    name: f.getElementsByTagNameNS(NS, 'name')[0]?.getAttribute('val') || 'Calibri',
    double: /double/i.test(f.getElementsByTagNameNS(NS, 'u')[0]?.getAttribute('val') || ''),
    script: f.getElementsByTagNameNS(NS, 'vertAlign')[0]?.getAttribute('val') || null,
  }));
  const base = fonts[0] || { size: 11, name: 'Calibri' };
  const fills = kids(kids(styles, 'fills')[0], 'fill').map(f => {
    const p = f.getElementsByTagNameNS(NS, 'patternFill')[0];
    if (!p || p.getAttribute('patternType') !== 'solid') return null;
    return xmlColor(p.getElementsByTagNameNS(NS, 'fgColor')[0]);
  });
  const borders = kids(kids(styles, 'borders')[0], 'border').map(b => {
    const out = {};
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const n = b.getElementsByTagNameNS(NS, side)[0];
      const st = n?.getAttribute('style');
      if (st) out[side[0]] = { w: /medium|thick/.test(st) ? (st === 'thick' ? 3 : 2) : 1, c: xmlColor(n.getElementsByTagNameNS(NS, 'color')[0]) || '#000000', ...(/^(thin|medium|thick)$/.test(st) ? {} : { s: st }) };
    }
    return Object.keys(out).length ? out : null;
  });
  const xfs = kids(kids(styles, 'cellXfs')[0], 'xf').map(x => {
    const style = {};
    const font = fonts[+(x.getAttribute('fontId') || 0)] || {};
    if (font.b) style.b = true;
    if (font.i) style.i = true;
    if (font.u) style.u = true;
    if (font.s) style.s = true;
    if (font.color && font.color !== '#000000') style.color = font.color;
    if (font.size && (font.size !== 11 || base.size !== 11)) style.size = font.size;
    if (font.name && font.name !== 'Calibri' || base.name !== 'Calibri') style.fn = font.name;
    if (font.double) style.uu = true;
    if (font.script && font.script !== 'baseline') style.script = font.script;
    const fill = fills[+(x.getAttribute('fillId') || 0)];
    if (fill && fill !== '#ffffff') style.fill = fill;
    const border = borders[+(x.getAttribute('borderId') || 0)];
    if (border) style.border = border;
    const al = x.getElementsByTagNameNS(NS, 'alignment')[0];
    if (al) {
      const h = al.getAttribute('horizontal'), v = al.getAttribute('vertical');
      if (h && ['left', 'center', 'right'].includes(h)) style.align = h;
      else if (h && h !== 'general') style.ha = h;
      if (['justify', 'distributed'].includes(v)) style.va = v;
      if (+(al.getAttribute('textRotation') || 0)) style.rot = +al.getAttribute('textRotation');
      if (al.getAttribute('shrinkToFit') === '1') style.shrink = true;
      if (v && ['top', 'center'].includes(v)) style.valign = v === 'center' ? 'middle' : 'top';
      if (al.getAttribute('wrapText') === '1') style.wrap = true;
      if (+(al.getAttribute('indent') || 0)) style.indent = +al.getAttribute('indent');
    }
    const pr = x.getElementsByTagNameNS(NS, 'protection')[0];
    if (pr?.getAttribute('locked') === '0') style.unlocked = true;
    if (pr?.getAttribute('hidden') === '1') style.hideF = true;
    const id = +(x.getAttribute('numFmtId') || 0);
    return { style, fmt: numFmts.get(id) || BUILTIN_FMT[id] || null };
  });
  const dxfs = kids(kids(styles, 'dxfs')[0], 'dxf').map(x => {
    const st = {}, font = kids(x, 'font')[0], fill = kids(x, 'patternFill')[0];
    const b = kids(font, 'b')[0], col = xmlColor(kids(font, 'color')[0]);
    if (b && b.getAttribute('val') !== '0') st.b = true;
    if (col) st.color = col;
    const bg = xmlColor(kids(fill, 'bgColor')[0]) || (fill?.getAttribute('patternType') === 'solid' ? xmlColor(kids(fill, 'fgColor')[0]) : null);
    if (bg) st.fill = bg;
    return st;
  });
  // Sheet order from workbook.xml and its relationships
  const wbx = parseX('xl/workbook.xml'), rels = parseX('xl/_rels/workbook.xml.rels');
  const relMap = new Map([...(rels?.getElementsByTagName('Relationship') || [])].map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheetEls = kids(wbx, 'sheet');
  const out = { sheets: [], parts: [], zip, all: names, font: base.name !== 'Calibri' || base.size !== 11 ? { name: base.name, size: base.size } : null, parse: parseX, numFmt: id => numFmts.get(id) || BUILTIN_FMT[id] || null };
  for (const se of sheetEls) {
    const rid = se.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || se.getAttribute('r:id');
    let target = relMap.get(rid) || '';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const sx = parseX(`xl/${target}`);
    out.parts.push(`xl/${target}`);
    const info = { styles: new Map(), frozen: { rows: 0, cols: 0 }, showGrid: true, validations: [], rules: [], tabColor: null, keep: null };
    if (sx) {
      for (const c of kids(sx, 'c')) {
        const s = +(c.getAttribute('s') || 0);
        if (s && xfs[s]) info.styles.set(c.getAttribute('r'), xfs[s]);
      }
      const sv = kids(sx, 'sheetView')[0];
      if (sv?.getAttribute('showGridLines') === '0') info.showGrid = false;
      const pane = kids(sx, 'pane')[0];
      if (pane && /frozen/.test(pane.getAttribute('state') || '')) info.frozen = { rows: +(pane.getAttribute('ySplit') || 0), cols: +(pane.getAttribute('xSplit') || 0) };
      const tc = kids(sx, 'tabColor')[0];
      if (tc) info.tabColor = xmlColor(tc);
      info.rules = readRules(sx, kids, dxfs);
      info.keep = readSheetKeep(sx);
      info.filter = readFilter(kids(sx, 'autoFilter')[0]);
      // Lists that sit on another sheet are kept in an extension block
      const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', XM = 'http://schemas.microsoft.com/office/excel/2006/main';
      for (const ns of [X14, NS]) for (const dv of sx.getElementsByTagNameNS(ns, 'dataValidation')) {
        const f = n => dv.getElementsByTagNameNS(ns, `formula${n}`)[0]?.textContent ?? '';
        const refs = (ns === X14 ? dv.getElementsByTagNameNS(XM, 'sqref')[0]?.textContent : dv.getAttribute('sqref')) || '';
        info.validations.push(...readValidation(dv, f(1), f(2), refs.split(/\s+/).map(x => parseRange(x)).filter(Boolean)));
      }
    }
    out.sheets.push(info);
  }
  return out;
}

/** What an autofilter picks, by column: a list of texts or one condition. Anything else is only kept (`xl`). */
function readFilter(node) {
  if (!node) return null;
  const out = {};
  for (const col of node.children) {
    if (col.localName !== 'filterColumn') continue;
    const xl = new XMLSerializer().serializeToString(col).replace(/ xmlns(:\w+)?="[^"]*"/g, ''), how = col.children[0], parts = [...(how?.children || [])];
    const v = { xl };
    if (how?.localName === 'filters' && parts.every(p => p.localName === 'filter')) { v.only = parts.map(p => p.getAttribute('val') || ''); v.blank = /^(1|true)$/.test(how.getAttribute('blank') || ''); }
    else if (how?.localName === 'customFilters' && parts.length === 1) {
      const op = parts[0].getAttribute('operator') || 'equal', val = parts[0].getAttribute('val') || '', num = val.trim() !== '' && !isNaN(+val);
      const cond = op === 'notEqual' && val === ' ' ? { op: 'notEmpty', a: '' } : op === 'greaterThan' && num ? { op: 'gt', a: val } : op === 'lessThan' && num ? { op: 'lt', a: val }
        : op === 'equal' && /^\*[^*?~]+\*$/.test(val) ? { op: 'contains', a: val.slice(1, -1) } : op === 'equal' && val && !/[*?~]/.test(val) ? { op: 'eq', a: val } : null;
      if (cond) v.cond = cond;
    }
    out[col.getAttribute('colId')] = v;
  }
  return out;
}
/** The same for the file. Excel takes a list or a condition for a column, not both. */
function filterColumns(doc, s) {
  const f = s.filter;
  return Object.entries(f.cols || {}).sort((a, b) => a[0] - b[0]).map(([c, v]) => {
    if (!v || +c < f.c1 || +c > f.c2) return '';
    const id = +c - f.c1, wrap = x => `<filterColumn colId="${id}">${x}</filterColumn>`;
    if (!v.hidden?.length && !v.cond) return v.xl ? v.xl.replace(/colId="\d+"/, `colId="${id}"`) : '';
    if (!v.hidden?.length) {
      const a = xesc(String(v.cond.a ?? ''));
      return wrap(`<customFilters><customFilter${{ gt: ' operator="greaterThan"', lt: ' operator="lessThan"', notEmpty: ' operator="notEqual"' }[v.cond.op] || ''} val="${v.cond.op === 'notEmpty' ? ' ' : v.cond.op === 'contains' ? `*${a}*` : a}"/></customFilters>`);
    }
    const left = doc.columnValues(+c, s).filter(x => !v.hidden.includes(x.text) && (!v.cond || matchCond(x.value, x.text, v.cond)));
    return wrap(`<filters${left.some(x => x.text === '') ? ' blank="1"' : ''}>${left.filter(x => x.text !== '').map(x => `<filter val="${xesc(x.text)}"/>`).join('')}</filters>`);
  }).join('');
}

/** One rule for what may be typed, for each of its ranges. `xl` holds it as the file has it; a rule the app can't check has the type 'other'. */
function readValidation(dv, f1, f2, ranges) {
  const kind = dv.getAttribute('type') || 'none', op = dv.getAttribute('operator') || 'between';
  const attrs = [...dv.attributes].filter(a => a.name !== 'sqref' && !a.prefix && !/^xmlns/.test(a.name)).map(a => ` ${a.name}="${xesc(a.value)}"`).join('');
  const soft = /^(warning|information)$/.test(dv.getAttribute('errorStyle') || '') || !/^(1|true)$/.test(dv.getAttribute('showErrorMessage') || '');
  const fixed = x => x.trim() !== '' && !isNaN(+x);
  return ranges.map(range => {
    const by = f => (f ? shiftFormula(f, range.r1 - ranges[0].r1, range.c1 - ranges[0].c1) : f);
    const v = { id: `v${Math.random().toString(36).slice(2, 8)}`, range, type: 'other', xl: { attrs, f1: by(f1), f2: by(f2), soft } };
    if (kind === 'list') {
      Object.assign(v, { type: 'list', list: [], source: null });
      if (/^".*"$/.test(f1)) v.list = f1.slice(1, -1).split(',').map(x => x.trim());
      else v.source = v.xl.f1.replace(/\$/g, '');
    } else if (/^(whole|decimal)$/.test(kind)) {
      if (op === 'between' && fixed(f1) && fixed(f2)) Object.assign(v, { type: 'number', min: f1, max: f2 });
      else if (op === 'greaterThanOrEqual' && fixed(f1)) Object.assign(v, { type: 'number', min: f1, max: '' });
      else if (op === 'lessThanOrEqual' && fixed(f1)) Object.assign(v, { type: 'number', min: '', max: f1 });
    }
    return v;
  });
}

// ─── Writing .xlsx and .ods ───────────────────────────────────────────────────

function buildSheetJS(XLSX, doc, { forOds = false } = {}) {
  const wb = XLSX.utils.book_new();
  for (const s of doc.sheets) {
    const ws = {};
    let r2 = 0, c2 = 0;
    for (const [k, cell] of s.cells) {
      const [r, c] = unkey(k);
      r2 = Math.max(r2, r); c2 = Math.max(c2, c);
      const a = addr(r, c);
      const v = cell.value;
      const o = {};
      if (v === null || v === undefined) { o.t = cell.formula != null ? 'n' : 'z'; o.v = cell.formula != null ? 0 : undefined; }
      else if (typeof v === 'number') { o.t = 'n'; o.v = v; }
      else if (typeof v === 'boolean') { o.t = 'b'; o.v = v; }
      else if (v instanceof FErr) { o.t = 'e'; o.v = { '#NULL!': 0, '#DIV/0!': 7, '#VALUE!': 15, '#REF!': 23, '#NAME?': 29, '#NUM!': 36, '#N/A': 42 }[v.code] ?? 15; o.w = v.code; }
      else { o.t = 's'; o.v = String(v); }
      if (cell.formula != null) {
        o.f = forOds ? toOdfFormula(plainRefs(doc, s, r, c, cell.formula)) : toExcelFormula(tableRefs(doc, s, r, c, cell.formula));
        // Results that fill several cells, or formulas that calculate with whole ranges
        if (doc.engine?.needsArray(cell.formula)) {
          const area = doc.engine.spills.get(`${s.id}|${k}`);
          o.F = area && !area.blocked ? rangeAddr(area.r, area.c, area.r2, area.c2) : `${a}:${a}`;
          if (!forOds) o.D = true;
        }
      } else if (cell.spill && doc.engine?.spills.has(cell.spill)) {
        const x = doc.engine.spills.get(cell.spill);
        o.F = rangeAddr(x.r, x.c, x.r2, x.c2);
      }
      if (cell.note) { o.c = [{ a: 'Spreadsheet Studio', t: cell.note }]; o.c.hidden = true; }
      if (cell.link) o.l = { Target: cell.link };
      if (!forOds && o.t !== 's' && s.tables.some(tb => tb.header && r === tb.r1 && c >= tb.c1 && c <= tb.c2)) { o.t = 's'; o.v = s.tables.find(tb => r === tb.r1 && c >= tb.c1 && c <= tb.c2).cols[c - s.tables.find(tb => r === tb.r1 && c >= tb.c1 && c <= tb.c2).c1]; delete o.f; }
      if (cell.fmt) o.z = forOds ? odsFormat(cell.fmt) : xlsxFormat(cell.fmt);
      if (o.t === 'z' && !cell.fmt && !cell.note && !cell.link && !Object.keys(cell.style || {}).length) continue;
      ws[a] = o;
    }
    ws['!ref'] = rangeAddr(0, 0, Math.max(r2, 0), Math.max(c2, 0));
    if (s.merges.length) ws['!merges'] = s.merges.map(m => ({ s: { r: m.r1, c: m.c1 }, e: { r: m.r2, c: m.c2 } }));
    const maxC = Math.max(c2, ...Object.keys(s.colWidths).map(Number), ...Object.keys(s.hiddenCols).map(Number), ...Object.keys(s.colLevels).map(Number), 0);
    ws['!cols'] = Array.from({ length: maxC + 1 }, (_, c) => (s.keep && s.colWidths[c] == null && !s.hiddenCols[c] && !s.colLevels[c] ? null : { wpx: s.colWidths[c] ?? DEFAULT_COL_W, ...(s.hiddenCols[c] ? { hidden: true } : {}), ...(s.colLevels[c] ? { level: s.colLevels[c] } : {}) }));
    const hide = forOds ? s.hiddenRows : { ...s.hiddenRows, ...(s._filtered || {}) };   // Excel doesn't filter again when it opens a file
    const rowKeys = [...Object.keys(s.rowHeights), ...Object.keys(hide), ...Object.keys(s.rowLevels)].map(Number);
    if (rowKeys.length) {
      const maxR = Math.max(...rowKeys);
      ws['!rows'] = Array.from({ length: maxR + 1 }, (_, r) => (s.rowHeights[r] || hide[r] || s.rowLevels[r] ? { ...(s.rowHeights[r] || hide[r] ? { hpx: s.rowHeights[r] ?? DEFAULT_ROW_H } : {}), ...(hide[r] ? { hidden: true } : {}), ...(s.rowLevels[r] ? { level: s.rowLevels[r] } : {}) } : null));
    }
    if (s.filter) ws['!autofilter'] = { ref: rangeAddr(s.filter) };
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const names = Object.values(doc.names || {});
  if (names.length) wb.Workbook = { Names: names.map(n => ({ ...(n.local && doc.sheets.some(s => s.id === n.local) ? { Sheet: doc.sheets.findIndex(s => s.id === n.local) } : {}), Name: n.name || n.label, Ref: `'${n.sheet.replace(/'/g, "''")}'!${absRange(n)}` })) };
  return wb;
}
/** Table references the way files hold them. What no table answers to any more must not get into the file. */
function tableRefs(doc, sheet, r, c, f) {
  if (!f.includes('[')) return f;
  const own = doc.tableAt?.(r, c, sheet)?.name;
  return eachTable(f, tk => (tableArea(doc, tk.v, tk.spec, { sheet, r, c }) === '#NAME?' ? '#REF!' : undefined), x => fullTableRefs(x, own));
}
/** OpenDocument files don't have them: plain addresses. */
function plainRefs(doc, sheet, r, c, f) {
  if (!doc.sheets.some(s => s.tables?.length)) return f;
  return eachTable(f, tk => { const a = tableArea(doc, tk.v, tk.spec, { sheet, r, c }); return typeof a === 'string' ? '#REF!' : `${a.sheet === sheet ? '' : `${quoteSheet(a.sheet.name)}!`}${absRange(a)}`; });
}
function eachTable(f, fn, after = x => x) {
  let toks;
  try { toks = tokenize(f); } catch { return f; }
  let out = '', last = 0;
  for (const tk of toks) { if (tk.t !== 'table') continue; const to = fn(tk); if (to === undefined) continue; out += f.slice(last, tk.s) + to; last = tk.e; }
  return after(out + f.slice(last));
}
const absRange = rg => rangeAddr(rg).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');

/** macros: for a file with the ending .xlsm, which keeps the macros it came with. */
export async function writeXlsx(doc, { macros = false } = {}) {
  const XLSX = await lib.xlsx();
  const wb = buildSheetJS(XLSX, doc);
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true, sheetStubs: true });
  const bytes = await addXlsxStyles(new Uint8Array(out), doc, macros).catch(err => { console.warn('xlsx styles', err); return new Uint8Array(out); });
  return new Blob([bytes], { type: macros ? 'application/vnd.ms-excel.sheet.macroEnabled.12' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// Excel names the country of a currency sign with a number
const COUNTRY = { '€': '407', 'Kč': '405', 'zł': '415' };
const xlsxFormat = f => f.replace(/\[\$(€|Kč|zł)-x\]/g, (m, s) => `[$${s}-${COUNTRY[s]}]`);
const fromXlsx = f => f.replace(/\[\$(€|Kč|zł)-(407|405|415)\]/g, (m, s, n) => (COUNTRY[s] === n ? `[$${s}-x]` : m));

// SheetJS writes text in a number format only where it stands in quotes, right beside the digits
const odsFormat = f => (isDateFormat(f) ? f.replace(/(?<=[dmy])([. ,-]+)(?=[dmyh])/gi, '"$1"') : f.replace(/\[\$([^\]-]+)[^\]]*\]/g, '"$1"').replace(/(?<=[0#%])(\s+)"/, '"$1').replace(/"(\s+)(?=[#0])/, '$1"'));
const fromOds = f => f.replace(/"([./,\s-]+)"/g, '$1').replace(/"([\s\u00a0]*)(€|Kč|zł)"$/, ' [$$$2-x]').replace(/([0#])[\s\u00a0]+(€|Kč|zł)$/, '$1 [$$$2-x]').replace(/\s+(?=\[\$)/, ' ');

export async function writeOds(doc) {
  const XLSX = await lib.xlsx();
  const wb = buildSheetJS(XLSX, doc, { forOds: true });
  let out = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'ods' }));
  // It also marks months as words where they are numbers
  const { unzipSync, zipSync, strFromU8, strToU8 } = await lib.fflate();
  const files = unzipSync(out);
  if (files['content.xml']) files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(/ number:textual="false"/g, ''));
  const { mimetype, ...rest } = files;
  out = zipSync({ mimetype: [mimetype, { level: 0 }], ...rest }, { level: 6 });
  return new Blob([out], { type: 'application/vnd.oasis.opendocument.spreadsheet' });
}

const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const argb = c => `FF${(c || '#000000').replace('#', '').toUpperCase().padStart(6, '0').slice(-6)}`;

const SIMPLE = {
  unique: ['uniqueValues', () => ''], top: ['top10', r => ` rank="${Math.max(1, +r.a || 10)}"`], bottom: ['top10', r => ` bottom="1" rank="${Math.max(1, +r.a || 10)}"`],
  aboveAvg: ['aboveAverage', () => ''], belowAvg: ['aboveAverage', () => ' aboveAverage="0"'], empty: ['containsBlanks', () => ''], notEmpty: ['notContainsBlanks', () => ''],
};
const listSource = v => {
  const bang = v.source.lastIndexOf('!'), rg = parseRange(v.source.slice(bang + 1).replace(/\$/g, ''));
  return rg ? (bang > 0 ? `${quoteSheet(v.source.slice(0, bang).replace(/^'|'$/g, ''))}!` : '') + absRange(rg) : v.source;
};

/** Writes styles.xml (fonts, fills, borders, number formats) and points every cell at its style. */
async function addXlsxStyles(bytes, doc, macros) {
  const { unzipSync, zipSync, strFromU8, strToU8 } = await lib.fflate();
  const files = unzipSync(bytes);
  const std = doc.book?.font || { name: 'Calibri', size: 11 };
  const fonts = [`<font><sz val="${std.size}"/><color theme="1"/><name val="${xesc(std.name)}"/><family val="2"/>${doc.book?.font ? '' : '<scheme val="minor"/>'}</font>`];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  const numFmts = [];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const idx = (list, xml) => { let i = list.indexOf(xml); if (i < 0) { i = list.length; list.push(xml); } return i; };
  const fmtIds = new Map(Object.entries(BUILTIN_FMT).filter(([, v]) => v).map(([k, v]) => [v, +k]));
  const fmtId = fmt => {
    if (!fmt || fmt === 'General') return 0;
    if (fmtIds.has(fmt)) return fmtIds.get(fmt);
    const id = 164 + numFmts.length;
    numFmts.push(`<numFmt numFmtId="${id}" formatCode="${xesc(xlsxFormat(fmt))}"/>`);
    fmtIds.set(fmt, id);
    return id;
  };
  const xfCache = new Map();
  const xfFor = cell => {
    const st = cell.style || {};
    const sig = JSON.stringify([cell.fmt || null, st]);
    if (xfCache.has(sig)) return xfCache.get(sig);
    const font = (st.b || st.i || st.u || st.s || st.color || st.size || st.fn || st.script)
      ? idx(fonts, `<font>${st.b ? '<b/>' : ''}${st.i ? '<i/>' : ''}${st.s ? '<strike/>' : ''}${st.u ? (st.uu ? '<u val="double"/>' : '<u/>') : ''}${st.script ? `<vertAlign val="${st.script}"/>` : ''}<sz val="${st.size || std.size}"/>${st.color ? `<color rgb="${argb(st.color)}"/>` : '<color theme="1"/>'}<name val="${xesc(st.fn || std.name)}"/><family val="2"/></font>`) : 0;
    const fill = st.fill ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(st.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (n, b) => (b ? `<${n} style="${b.s ? b.s : b.w >= 3 ? 'thick' : b.w === 2 ? 'medium' : 'thin'}"><color rgb="${argb(b.c)}"/></${n}>` : `<${n}/>`);
    const bd = st.border ? idx(borders, `<border>${side('left', st.border.l)}${side('right', st.border.r)}${side('top', st.border.t)}${side('bottom', st.border.b)}<diagonal/></border>`) : 0;
    const nf = fmtId(cell.fmt);
    const pr = st.unlocked || st.hideF ? `<protection${st.unlocked ? ' locked="0"' : ''}${st.hideF ? ' hidden="1"' : ''}/>` : '';
    const ha = st.align || st.ha || (st.indent ? 'left' : '');
    const al = ha || st.valign || st.va || st.wrap || st.rot || st.shrink
      ? `<alignment${ha ? ` horizontal="${ha}"` : ''}${st.indent ? ` indent="${st.indent}"` : ''}${st.valign ? ` vertical="${st.valign === 'middle' ? 'center' : st.valign}"` : st.va ? ` vertical="${st.va}"` : ''}${st.rot ? ` textRotation="${st.rot}"` : ''}${st.shrink ? ' shrinkToFit="1"' : ''}${st.wrap ? ' wrapText="1"' : ''}/>` : '';
    const xml = `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${bd}" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${bd ? ' applyBorder="1"' : ''}${al ? ' applyAlignment="1"' : ''}${pr ? ' applyProtection="1"' : ''}${al || pr ? `>${al}${pr}</xf>` : '/>'}`;
    const i = idx(xfs, xml);
    xfCache.set(sig, i);
    return i;
  };
  // Which sheet file belongs to which sheet: SheetJS writes them in order as sheet1.xml, sheet2.xml, …
  const dxfs = [...(doc.book?.dxfs || [])];       // styles of tables point at these by number
  doc.sheets.forEach((s, si) => {
    const path = `xl/worksheets/sheet${si + 1}.xml`;
    if (!files[path]) return;
    let xml = strFromU8(files[path]);
    const styleOf = new Map();
    for (const [k, cell] of s.cells) {
      if (!cell.fmt && !(cell.style && Object.keys(cell.style).length)) continue;
      const [r, c] = unkey(k);
      styleOf.set(addr(r, c), xfFor(cell));
    }
    xml = xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)(\/?)>/g, (m, a, attrs, close) => {
      const clean = attrs.replace(/\s+s="\d+"/, '');
      const s2 = styleOf.get(a);
      return `<c r="${a}"${clean}${s2 ? ` s="${s2}"` : ''}${close}>`;
    });
    xml = xml.replace(/<col [^>]*>/g, m => m.replace(/ level="\d+"/, ''));
    if (s.keep?.format) xml = xml.replace(/<sheetFormatPr[^>]*\/>/, '').replace(/<cols>|<sheetData/, m => s.keep.format + m);
    const picks = s.filter && filterColumns(doc, s);
    if (picks) xml = xml.replace(/<autoFilter ([^>]*?)\/>/, `<autoFilter $1>${picks}</autoFilter>`);
    // Frozen panes and grid lines
    const fr = s.frozen || {};
    let view = `<sheetView workbookViewId="0"${s.showGrid === false ? ' showGridLines="0"' : ''}${si === 0 ? ' tabSelected="1"' : ''}`;
    if (fr.rows || fr.cols) {
      const tl = addr(fr.rows || 0, fr.cols || 0);
      const pane = fr.rows && fr.cols ? 'bottomRight' : fr.rows ? 'bottomLeft' : 'topRight';
      view += `><pane${fr.cols ? ` xSplit="${fr.cols}"` : ''}${fr.rows ? ` ySplit="${fr.rows}"` : ''} topLeftCell="${tl}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${tl}" sqref="${tl}"/></sheetView>`;
    } else view += '/>';
    if (/<sheetViews>[\s\S]*?<\/sheetViews>/.test(xml)) xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, `<sheetViews>${view}</sheetViews>`);
    else xml = xml.replace(/(<sheetFormatPr|<cols|<sheetData)/, `<sheetViews>${view}</sheetViews>$1`);
    if (s.tabColor) xml = xml.replace(/<sheetPr([^>]*)\/>/, `<sheetPr$1><tabColor rgb="${argb(s.tabColor)}"/></sheetPr>`).replace(/<worksheet([^>]*)>(?!<sheetPr)/, `<worksheet$1><sheetPr><tabColor rgb="${argb(s.tabColor)}"/></sheetPr>`);
    // Conditional formatting (value rules and colour scales)
    let cf = '';
    let prio = (s.conditionalRules || []).length;
    for (const rule of s.conditionalRules || []) {
      const ref = rangeAddr(rule.range);
      const dxf = () => { return idx(dxfs, `<dxf>${rule.style?.b || rule.style?.color ? `<font>${rule.style.b ? '<b/>' : ''}${rule.style.color ? `<color rgb="${argb(rule.style.color)}"/>` : ''}</font>` : ''}${rule.style?.fill ? `<fill><patternFill><bgColor rgb="${argb(rule.style.fill)}"/></patternFill></fill>` : ''}</dxf>`); };
      const ops = { gt: 'greaterThan', lt: 'lessThan', eq: 'equal', neq: 'notEqual', between: 'between' };
      const val = v => (v === '' || v == null ? '0' : isNaN(+v) ? `"${String(v).replace(/"/g, '""')}"` : String(+v));
      if (ops[rule.type]) cf += `<conditionalFormatting sqref="${ref}"><cfRule type="cellIs" dxfId="${dxf()}" priority="${prio--}" operator="${ops[rule.type]}"><formula>${xesc(val(rule.a))}</formula>${rule.type === 'between' ? `<formula>${xesc(val(rule.b))}</formula>` : ''}</cfRule></conditionalFormatting>`;
      else if (rule.type === 'contains') cf += `<conditionalFormatting sqref="${ref}"><cfRule type="containsText" dxfId="${dxf()}" priority="${prio--}" operator="containsText" text="${xesc(rule.a)}"><formula>NOT(ISERROR(SEARCH("${xesc(String(rule.a).replace(/"/g, '""'))}",${addr(rule.range.r1, rule.range.c1)})))</formula></cfRule></conditionalFormatting>`;
      else if (rule.xl && (rule.type === 'icons' || (rule.xl.type === { scale: 'colorScale', bars: 'dataBar' }[rule.type] && rule.xl.colors === JSON.stringify(rule.colors || [])))) cf += `<conditionalFormatting sqref="${ref}">${rule.xl.xml.replace('<cfRule', `<cfRule priority="${prio--}"`)}</conditionalFormatting>`;
      else if (rule.type === 'scale') cf += `<conditionalFormatting sqref="${ref}"><cfRule type="colorScale" priority="${prio--}"><colorScale><cfvo type="min"/>${rule.colors?.length > 2 ? '<cfvo type="percentile" val="50"/>' : ''}<cfvo type="max"/>${(rule.colors?.length ? rule.colors : ['#f8696b', '#63be7b']).slice(0, 3).map(c => `<color rgb="${argb(c)}"/>`).join('')}</colorScale></cfRule></conditionalFormatting>`;
      else if (rule.type === 'bars') cf += `<conditionalFormatting sqref="${ref}"><cfRule type="dataBar" priority="${prio--}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${argb(rule.colors?.[0] || '#16a34a')}"/></dataBar></cfRule></conditionalFormatting>`;
      else if (SIMPLE[rule.type]) cf += `<conditionalFormatting sqref="${ref}"><cfRule type="${SIMPLE[rule.type][0]}" dxfId="${dxf()}" priority="${prio--}"${SIMPLE[rule.type][1](rule)}>${/lanks/.test(SIMPLE[rule.type][0]) ? `<formula>LEN(TRIM(${addr(rule.range.r1, rule.range.c1)}))${rule.type === 'empty' ? '=' : '&gt;'}0</formula>` : ''}</cfRule></conditionalFormatting>`;
      else if (rule.type === 'formula' && rule.a) cf += `<conditionalFormatting sqref="${ref}"><cfRule type="expression" dxfId="${dxf()}" priority="${prio--}"><formula>${xesc(toExcelFormula(String(rule.a).replace(/^=/, '')))}</formula></cfRule></conditionalFormatting>`;
      else if (rule.type === 'dup') cf += `<conditionalFormatting sqref="${ref}"><cfRule type="duplicateValues" dxfId="${dxf()}" priority="${prio--}"/></conditionalFormatting>`;
    }
    // List validation and checkboxes (as TRUE/FALSE lists)
    const dv = (s.validations || []).map(v => {
      const ref = rangeAddr(v.range);
      if (v.xl) return `<dataValidation${v.xl.attrs} sqref="${ref}">${v.xl.f1 ? `<formula1>${xesc(v.xl.f1)}</formula1>` : ''}${v.xl.f2 ? `<formula2>${xesc(v.xl.f2)}</formula2>` : ''}</dataValidation>`;
      if (v.type === 'list') return `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${ref}"><formula1>${xesc(v.source ? listSource(v) : `"${(v.list || []).join(',')}"`)}</formula1></dataValidation>`;
      if (v.type === 'checkbox') return `<dataValidation type="list" allowBlank="1" sqref="${ref}"><formula1>"TRUE,FALSE"</formula1></dataValidation>`;
      if (v.type === 'number') return `<dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="1" sqref="${ref}"><formula1>${xesc(v.min === '' ? '-1E+300' : v.min)}</formula1><formula2>${xesc(v.max === '' ? '1E+300' : v.max)}</formula2></dataValidation>`;
      return '';
    }).join('');
    if (cf) xml = insertPiece(xml, 'conditionalFormatting', cf);
    if (dv) xml = insertPiece(xml, 'dataValidations', `<dataValidations count="${(s.validations || []).length}">${dv}</dataValidations>`);
    // Words of different looks in one cell
    for (const [k, cell] of s.cells) {
      if (!cell.rich || cell.rich.text !== cell.value || cell.formula != null) continue;
      const a = addr(...unkey(k));
      xml = xml.replace(new RegExp(`(<c r="${a}"[^>]*?) t="\\w+"([^>]*)><v>[^<]*</v></c>`), (m, x, y) => `${x}${y} t="inlineStr"><is>${cell.rich.xml}</is></c>`);
    }
    files[path] = strToU8(xml);
  });
  writePivots(doc, files, fmtId, { strFromU8, strToU8 });
  writeKept(doc, files, { strFromU8, strToU8, macros });
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="${NS}">`
    + (numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.join('')}</numFmts>` : '')
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>`
    + `<borders count="${borders.length}">${borders.join('')}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + `<dxfs count="${dxfs.length}">${dxfs.join('')}</dxfs>${doc.book?.tableStyles || '<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>'}${doc.book?.colors || ''}</styleSheet>`;
  files['xl/styles.xml'] = strToU8(stylesXml);
  // Excel recalculates formulas when the file opens
  if (files['xl/workbook.xml']) {
    let w = strFromU8(files['xl/workbook.xml']);
    if (!/<calcPr/.test(w)) w = w.replace(/<pivotCaches>|<\/workbook>/, m => `<calcPr calcId="191029" fullCalcOnLoad="1"/>${m}`);
    files['xl/workbook.xml'] = strToU8(w);
  }
  return zipSync(files, { level: 6 });
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

const PAPER = { a4: [595.28, 841.89], letter: [612, 792], a3: [841.89, 1190.55], legal: [612, 1008] };

function hexRgb(rgb, hex) {
  const n = parseInt((hex || '#000000').replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Print-ready PDF of one sheet, a range, or every sheet.
 * opts: {orientation, paper, fit: 'width'|'page'|'none', gridlines, headings, title, scope, range, chartImages}
 * chartImages(sheet) → [{png: Uint8Array, x, y, w, h}] in sheet pixels (drawn where they sit).
 */
export async function writePdf(doc, opts = {}) {
  const { PDFDocument, rgb } = await lib.pdfLib();
  const [fk, fonts] = await Promise.all([lib.fontkit(), lib.font()]);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fk);
  const F = await pdf.embedFont(fonts.regular, { subset: true });
  const FB = await pdf.embedFont(fonts.bold, { subset: true });
  pdf.setTitle(stem(doc.name));
  pdf.setCreator('Spreadsheet Studio (editor-free.com)');
  let [pw, ph] = PAPER[opts.paper] || PAPER.a4;
  if (opts.orientation === 'landscape') [pw, ph] = [ph, pw];
  const M = 36;
  const sheets = opts.scope === 'all' ? doc.sheets : [doc.sheet];
  let pageCount = 0;
  const pages = [];
  for (const sheet of sheets) {
    let rg = opts.scope === 'selection' && opts.range ? opts.range : doc.dataRange(sheet);
    const charts = opts.chartImages ? await opts.chartImages(sheet) : [];
    if (!rg && !charts.length) continue;
    if (!rg) rg = { r1: 0, c1: 0, r2: 0, c2: 0 };
    // Extend the area over charts so they print
    for (const ch of charts) {
      let x = 0, c = 0; while (x < ch.x + ch.w && c < 200) { x += colW(sheet, c); c++; }
      let y = 0, r = 0; while (y < ch.y + ch.h && r < 5000) { y += rowH(sheet, r); r++; }
      if (opts.scope !== 'selection') { rg.r2 = Math.max(rg.r2, r - 1); rg.c2 = Math.max(rg.c2, c - 1); }
    }
    for (const m of sheet.merges) if (m.r1 <= rg.r2 && m.r2 >= rg.r1 && m.c1 <= rg.c2 && m.c2 >= rg.c1) { rg = { r1: Math.min(rg.r1, m.r1), c1: Math.min(rg.c1, m.c1), r2: Math.max(rg.r2, m.r2), c2: Math.max(rg.c2, m.c2) }; }
    const cols = [], rows = [];
    for (let c = rg.c1; c <= rg.c2; c++) if (!sheet.hiddenCols[c]) cols.push(c);
    for (let r = rg.r1; r <= rg.r2; r++) if (!doc.isRowHidden(r, sheet)) rows.push(r);
    const PX = 0.75; // CSS pixels → points
    const headW = opts.headings ? 30 : 0, headH = opts.headings ? 16 : 0;
    const titleH = opts.title ? 26 : 0;
    const totalW = cols.reduce((s, c) => s + colW(sheet, c) * PX, 0) + headW;
    const totalH = rows.reduce((s, r) => s + rowH(sheet, r) * PX, 0) + headH;
    const availW = pw - 2 * M, availH = ph - 2 * M - titleH - 14;
    let scale = 1;
    if (opts.fit === 'width') scale = Math.min(1, availW / totalW);
    else if (opts.fit === 'page') scale = Math.min(1, availW / totalW, availH / totalH);
    // Split columns and rows into pages
    const colPages = [], rowPages = [];
    { let cur = [], w = headW * scale; for (const c of cols) { const cw = colW(sheet, c) * PX * scale; if (cur.length && w + cw > availW + 0.5) { colPages.push(cur); cur = []; w = headW * scale; } cur.push(c); w += cw; } if (cur.length) colPages.push(cur); }
    { let cur = [], h = headH * scale; for (const r of rows) { const rh = rowH(sheet, r) * PX * scale; if (cur.length && h + rh > availH + 0.5) { rowPages.push(cur); cur = []; h = headH * scale; } cur.push(r); h += rh; } if (cur.length) rowPages.push(cur); }
    const xOf = {}, yOf = {};
    { let x = 0; for (const c of cols) { xOf[c] = x; x += colW(sheet, c); } }
    { let y = 0; for (const r of rows) { yOf[r] = y; y += rowH(sheet, r); } }
    for (const rp of rowPages) for (const cp of colPages) {
      const page = pdf.addPage([pw, ph]);
      pages.push({ page, sheet });
      pageCount++;
      const top = ph - M - titleH;
      if (opts.title) page.drawText(sheets.length > 1 || doc.sheets.length > 1 ? `${stem(doc.name)} – ${sheet.name}` : stem(doc.name), { x: M, y: ph - M - 14, size: 12, font: FB, color: rgb(0.1, 0.1, 0.12) });
      const ox = M + headW * scale, oy = top - headH * scale;
      const cx = {}, cy = {};
      { let x = ox; for (const c of cp) { cx[c] = x; x += colW(sheet, c) * PX * scale; } cx.end = x; }
      { let y = oy; for (const r of rp) { cy[r] = y; y -= rowH(sheet, r) * PX * scale; } cy.end = y; }
      const fs = 10 * scale;
      // Headings
      if (opts.headings) {
        const hc = rgb(0.95, 0.95, 0.96), tc = rgb(0.4, 0.4, 0.45);
        page.drawRectangle({ x: M, y: oy, width: cx.end - M, height: headH * scale, color: hc });
        page.drawRectangle({ x: M, y: cy.end, width: headW * scale, height: oy - cy.end, color: hc });
        for (const c of cp) { const w = colW(sheet, c) * PX * scale, t = colName(c); page.drawText(t, { x: cx[c] + (w - F.widthOfTextAtSize(t, fs * 0.9)) / 2, y: oy + 4 * scale, size: fs * 0.9, font: F, color: tc }); }
        for (const r of rp) { const h = rowH(sheet, r) * PX * scale, t = String(r + 1); page.drawText(t, { x: M + (headW * scale - F.widthOfTextAtSize(t, fs * 0.9)) / 2, y: cy[r] - h / 2 - fs * 0.32, size: fs * 0.9, font: F, color: tc }); }
      }
      // Fills
      const inPage = (r, c) => cx[c] !== undefined && cy[r] !== undefined;
      const mergeOf = (r, c) => sheet.merges.find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
      const box = (r, c) => {
        const m = mergeOf(r, c);
        if (!m) return { x: cx[c], y: cy[r], w: colW(sheet, c) * PX * scale, h: rowH(sheet, r) * PX * scale };
        let w = 0, h = 0;
        for (let cc = m.c1; cc <= m.c2; cc++) if (!sheet.hiddenCols[cc]) w += colW(sheet, cc) * PX * scale;
        for (let rr = m.r1; rr <= m.r2; rr++) if (!doc.isRowHidden(rr, sheet)) h += rowH(sheet, rr) * PX * scale;
        return { x: cx[m.c1] ?? cx[c], y: cy[m.r1] ?? cy[r], w, h };
      };
      for (const r of rp) for (const c of cp) {
        const cell = sheet.cells.get(key(r, c));
        const st = cell?.style;
        const m = mergeOf(r, c);
        if (m && (m.r1 !== r || m.c1 !== c)) continue;
        if (st?.fill) { const b = box(r, c); page.drawRectangle({ x: b.x, y: b.y - b.h, width: b.w, height: b.h, color: hexRgb(rgb, st.fill) }); }
      }
      // Grid lines
      if (opts.gridlines) {
        const gc = rgb(0.83, 0.83, 0.86), th = 0.4;
        for (const c of [...cp, 'end']) page.drawLine({ start: { x: cx[c], y: oy }, end: { x: cx[c], y: cy.end }, thickness: th, color: gc });
        for (const r of [...rp, 'end']) page.drawLine({ start: { x: ox, y: cy[r] }, end: { x: cx.end, y: cy[r] }, thickness: th, color: gc });
      }
      // Borders and text
      for (const r of rp) for (const c of cp) {
        const m = mergeOf(r, c);
        if (m && (m.r1 !== r || m.c1 !== c)) continue;
        const cell = sheet.cells.get(key(r, c));
        if (!cell) continue;
        const st = cell.style || {};
        const b = box(r, c);
        if (st.border) {
          const ln = (side, x1, y1, x2, y2) => { const s = st.border[side]; if (s) page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: (s.w || 1) * 0.6, color: hexRgb(rgb, s.c) }); };
          ln('t', b.x, b.y, b.x + b.w, b.y); ln('b', b.x, b.y - b.h, b.x + b.w, b.y - b.h); ln('l', b.x, b.y, b.x, b.y - b.h); ln('r', b.x + b.w, b.y, b.x + b.w, b.y - b.h);
        }
        const { text, color } = doc.display(r, c, sheet);
        if (!text) continue;
        const font = st.b ? FB : F;
        const size = (st.size ? st.size * 0.91 : 10) * scale;
        const isNum = typeof cell.value === 'number';
        const align = st.align || (isNum || cell.value instanceof FErr || typeof cell.value === 'boolean' ? (typeof cell.value === 'boolean' || cell.value instanceof FErr ? 'center' : 'right') : 'left');
        const pad = 3 * scale;
        const lines = st.wrap ? wrapText(text, font, size, b.w - 2 * pad) : [text];
        // Text may run into empty cells on the right, as on screen
        let maxW = b.w - 2 * pad;
        if (!st.wrap && align === 'left' && !isNum && !m) { let cc = cp.indexOf(c) + 1; while (cc < cp.length && !sheet.cells.get(key(r, cp[cc]))?.raw && !sheet.cells.get(key(r, cp[cc]))?.formula) { maxW += colW(sheet, cp[cc]) * PX * scale; cc++; } }
        const lh = size * 1.22;
        const blockH = lines.length * lh;
        const va = st.valign || 'bottom';
        let y = va === 'top' ? b.y - pad - size * 0.85 : va === 'middle' ? b.y - b.h / 2 + blockH / 2 - size * 0.85 : b.y - b.h + pad + (lines.length - 1) * lh + size * 0.12;
        for (let line of lines) {
          let w = font.widthOfTextAtSize(line, size);
          if (w > maxW && !st.wrap) {
            if (isNum) { line = '#'.repeat(Math.max(1, Math.floor(maxW / font.widthOfTextAtSize('#', size)))); w = font.widthOfTextAtSize(line, size); }
            else { while (line.length > 1 && font.widthOfTextAtSize(line, size) > maxW) line = line.slice(0, -1); w = font.widthOfTextAtSize(line, size); }
          }
          const x = align === 'right' ? b.x + b.w - pad - w : align === 'center' ? b.x + (b.w - w) / 2 : b.x + pad;
          page.drawText(line, { x, y, size, font, color: hexRgb(rgb, color || st.color || '#1c1c21') });
          if (st.u) page.drawLine({ start: { x, y: y - size * 0.12 }, end: { x: x + w, y: y - size * 0.12 }, thickness: size * 0.06, color: hexRgb(rgb, color || st.color || '#1c1c21') });
          y -= lh;
        }
      }
      // Charts that sit on this page
      for (const ch of charts) {
        const c0 = cols.find(c => xOf[c] + colW(sheet, c) > ch.x) ?? cols[0];
        const r0 = rows.find(r => yOf[r] + rowH(sheet, r) > ch.y) ?? rows[0];
        if (!cp.includes(c0) || !rp.includes(r0)) continue;
        const img = await pdf.embedPng(ch.png);
        const x = cx[c0] + (ch.x - xOf[c0]) * PX * scale, y = cy[r0] - (ch.y - yOf[r0]) * PX * scale;
        page.drawImage(img, { x, y: y - ch.h * PX * scale, width: ch.w * PX * scale, height: ch.h * PX * scale });
      }
    }
  }
  if (!pageCount) pdf.addPage([pw, ph]);
  const all = pdf.getPages();
  all.forEach((p, i) => { const t = `${i + 1} / ${all.length}`; p.drawText(t, { x: pw - M - F.widthOfTextAtSize(t, 8), y: M / 2, size: 8, font: F, color: rgb(0.55, 0.55, 0.6) }); });
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

function wrapText(text, font, size, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (font.widthOfTextAtSize(test.trimEnd(), size) > maxW && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = test;
    }
    out.push(line.trimEnd());
  }
  return out;
}

export const colW = (sheet, c) => (sheet.hiddenCols[c] ? 0 : sheet.colWidths[c] ?? DEFAULT_COL_W);
export const rowH = (sheet, r) => (sheet.hiddenRows[r] || sheet._filtered?.[r] ? 0 : sheet.rowHeights[r] ?? DEFAULT_ROW_H);

// ─── Clean & deduplicate ──────────────────────────────────────────────────────

/**
 * Cleans rows of strings. opts: {trim, collapse, dedupe, keys: [col indexes] | null, caseInsensitive, emptyRows, header}
 * Returns {rows, stats: {trimmed, duplicates, empty}}.
 */
export function cleanRows(rows, opts = {}) {
  const stats = { trimmed: 0, duplicates: 0, empty: 0 };
  let out = rows.map(r => r.map(v => {
    let s = v == null ? '' : String(v);
    if (opts.trim) { const t = opts.collapse !== false ? s.replace(/[ \s]+/g, ' ').trim() : s.trim(); if (t !== s) stats.trimmed++; s = t; }
    return s;
  }));
  const head = opts.header && out.length ? [out[0]] : [];
  let body = opts.header ? out.slice(1) : out;
  if (opts.emptyRows) { const before = body.length; body = body.filter(r => r.some(v => v !== '')); stats.empty = before - body.length; }
  if (opts.dedupe) {
    const seen = new Set();
    const before = body.length;
    body = body.filter(r => {
      const k = JSON.stringify((opts.keys?.length ? opts.keys.map(i => r[i] ?? '') : r).map(v => (opts.caseInsensitive ? v.toLowerCase() : v)));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    stats.duplicates = before - body.length;
  }
  out = [...head, ...body];
  // Trailing empty columns
  const width = Math.max(0, ...out.map(r => { let n = r.length; while (n && r[n - 1] === '') n--; return n; }));
  return { rows: out.map(r => r.slice(0, width)), stats };
}

/** Splits one column into several at a delimiter; the new columns are inserted after it. */
export function splitColumn(rows, col, delim, { header = false } = {}) {
  const d = delim === 'space' ? /\s+/ : delim;
  const parts = rows.map((r, i) => (header && i === 0 ? [r[col] ?? ''] : String(r[col] ?? '').split(d)));
  const n = Math.max(1, ...parts.map(p => p.length));
  return rows.map((r, i) => {
    const p = parts[i];
    const fill = header && i === 0 ? Array.from({ length: n }, (_, k) => (k === 0 ? p[0] : `${p[0]} ${k + 1}`)) : Array.from({ length: n }, (_, k) => (p[k] ?? '').trim());
    return [...r.slice(0, col), ...fill, ...r.slice(col + 1)];
  });
}

// ─── Merging files ────────────────────────────────────────────────────────────

/** Many workbooks → one. mode 'sheets' keeps every sheet; 'stack' appends all rows to one sheet (one header). */
export function mergeWorkbooks(parts, mode = 'sheets') {
  if (mode === 'sheets') {
    const used = new Set(), pivotNames = new Set();
    const sheets = [];
    for (const p of parts) {
      const renamed = new Map();
      for (const s of p.data.sheets) {
        let name = (p.data.sheets.length === 1 ? stem(p.name) : `${stem(p.name)} ${s.name}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
        let n = 2; const base = name.slice(0, 28);
        while (used.has(name.toLowerCase())) name = `${base} ${n++}`;
        used.add(name.toLowerCase());
        // Formulas that point at other sheets of the source can't follow; keep their values
        for (const [k, cell] of s.cells) if (cell.formula != null && /!/.test(cell.formula)) s.cells.set(k, { ...cell, formula: null, raw: valueText(cell.value) });
        renamed.set(s.name.toLowerCase(), name);
        s.name = name;
        sheets.push(s);
      }
      // Pivot tables keep reading their own workbook's sheets
      for (const s of p.data.sheets) for (const pv of s.pivots || []) {
        pv.src = { ...pv.src, sheet: renamed.get(pv.src.sheet.toLowerCase()) || pv.src.sheet };
        const stemName = pv.name; let n = 2;
        while (pivotNames.has(pv.name.toLowerCase())) pv.name = `${stemName}_${n++}`;
        pivotNames.add(pv.name.toLowerCase());
      }
    }
    return { sheets, names: {} };
  }
  const rows = [];
  let header = null;
  for (const p of parts) for (const s of p.data.sheets) {
    const r = sheetRows(s, { display: true });
    if (!r.length) continue;
    const hasHead = looksLikeHeader(r);
    if (hasHead) {
      if (!header) { header = [...r[0], 'Source']; rows.push(header); }
      r.slice(1).forEach(x => rows.push([...x, p.data.sheets.length > 1 ? `${p.name} – ${s.name}` : p.name]));
    } else r.forEach(x => rows.push([...x, p.name]));
  }
  return { sheets: [sheetFromRows('Merged', rows, { header: !!header, dec: LOC.dec })], names: {} };
}

export function readCellText(v) { return v instanceof FErr ? v.code : numToText(v); }
export { isErr };
