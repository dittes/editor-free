// app.js
// Application shell: menus, toolbar, tabs, file handling, clipboard,
// shortcuts and the actions every part of the interface calls.

import { state, emit, on, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes, swatch } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems, printDoc } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { TEMPLATES } from './templates.js';
import { WorkbookDoc, uid, DEFAULT_COL_W } from './doc.js';
import { Viewer, refreshNames } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { pivotMenu, showDetails, lockedNote } from './pivot-ui.js';
import * as recent from './recent.js';
import { LOC, hasLocal, isEnglishStyle, setEnglishStyle } from './locale.js';
import { noteDialog, linkDialog, follow as followNotes } from './notes.js';
import { FORMATS, adjustDecimals, render as formatRender } from './format.js';
import { MAX_ROWS, MAX_COLS, key, colName, rangeAddr, todaySerial, shiftFormula } from './formula.js';
import { unsaved } from '../../shared/unsaved.js';

const APP_NAME = 'Spreadsheet Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return viewer.doc || state.active; },
  addDoc, openFile, saveBytesAs, renderChrome, undo: () => undo(),
  pickFiles: pick,
};
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────
// Below 760 px the sidebar turns into a drawer and the inspector into a bottom sheet.

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  const m = mobileQuery.matches;
  document.body.classList.toggle('mobile', m);
  document.body.classList.remove('side-open', 'insp-open');
  if (typeof updateToolbar === 'function' && $('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}
on('close-sheets', closeSheets);

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  if (state.active) viewer.saveView?.();
  state.active = doc;
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  renderChrome();
  if (doc) requestAnimationFrame(() => viewer.focusGrid());
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : APP_NAME;
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – ${APP_NAME}` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon(doc.format === 'csv' || doc.format === 'tsv' ? 'csv' : 'grid', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New workbook', 'data-key': 'Mod+N', 'aria-label': t('New workbook'), html: icon('plus', 16), onclick: () => tools.newBlank() }));
}

// A copy of unsaved work stays in this browser until it is saved or closed
let copied = 0, copyTook = 0; // big workbooks take a while to write: copy them less often
const keeper = unsaved('spreadsheetstudio', {
  write: async doc => {
    if (!doc.undoStack.length && !doc.restored) return null;
    const from = performance.now(), blob = await ops.writeXlsx(doc);
    copied = performance.now(); copyTook = copied - from;
    return blob;
  }, busy: () => !!viewer.editing || performance.now() - copied < copyTook * 40, extra: doc => ({ format: doc.format, csv: doc.csv }),
});
async function openUnsaved(r) {
  try {
    const doc = new WorkbookDoc(r.name, await ops.readWorkbook(new File([r.bytes], 'copy.xlsx')));
    doc.format = r.extra?.format || 'xlsx'; doc.csv = r.extra?.csv || null;
    doc.dirty = true;
    doc.restored = true;
    keeper.replaces(doc, r.id);
    addDoc(doc);
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged.', { name: r.name }), { kind: 'error' }); }
}

function addDoc(doc, { background = false } = {}) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', e => { if (doc === state.active) renderChrome(); if (e.detail?.pivotLocked) lockedNote(); });
  doc.addEventListener('saved', () => renderChrome());
  if (background) renderChrome(); else activate(doc);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  if (doc.dirty && !force) {
    if (doc !== state.active) activate(doc);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: doc.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save' && !(await save())) return false;
  }
  if (viewer.editing) viewer.cancelEdit();
  keeper.close(doc);
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.clipboard?.docId === doc.id) state.clipboard = null;
  if (state.active === doc) { state.active = null; activate(state.docs[Math.min(i, state.docs.length - 1)] || null); }
  else renderChrome();
  doc.destroy();
  return true;
}

// ─── Opening files ────────────────────────────────────────────────────────────

async function openFile(file, { handle = null, recentId = null, background = false } = {}) {
  const existing = handle && (await findOpenByHandle(handle));
  if (existing) { if (!background) activate(existing); return existing; }
  const p = progress('Opening…');
  let data;
  try {
    data = await ops.readWorkbook(file);
  } catch (err) {
    console.error(err);
    p.done();
    toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: err.message }), { kind: 'error', timeout: 6000 });
    return null;
  }
  p.done();
  const doc = new WorkbookDoc(file.name, data);
  doc.fileHandle = handle;
  doc.format = data.format || ops.extOf(file.name);
  doc.csv = data.csv || null; // its own separators, so saving keeps them
  addDoc(doc, { background });
  const rid = recentId || uid('r');
  doc.recentId = rid;
  recent.remember({ id: rid, name: file.name, size: file.size, handle, bytes: handle || file.size > 8 * 1024 * 1024 ? null : new Uint8Array(await file.arrayBuffer()) }).then(id => {
    doc.recentId = id;
    makeThumb(doc, id);
    renderStartIfVisible();
  });
  if (data.warnings?.length) toast(data.warnings.join(' '), { kind: 'warn', timeout: 6000 });
  return doc;
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) last = await openFile(files[i], { handle: handles[i] || null });
  return last;
}

const PICKER_TYPES = [{ description: t('Spreadsheets'), accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm'], 'application/vnd.ms-excel': ['.xls'], 'application/vnd.oasis.opendocument.spreadsheet': ['.ods'], 'text/csv': ['.csv'], 'text/tab-separated-values': ['.tsv', '.tab'], 'application/json': ['.json'], 'text/plain': ['.txt'] } }];

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: PICKER_TYPES });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: ops.OPEN_ACCEPT, multiple: true });
  if (files.length) return openFiles(files);
  return null;
}

/** Run something that needs a workbook; on the start screen, ask for one first. */
async function withDoc(fn) {
  if (!state.active) { await openDialog(); if (!state.active) return; }
  return fn();
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const WRITABLE = ['xlsx', 'ods', 'csv', 'tsv', 'json'];

async function blobFor(doc, format, name = doc.name) {
  const fmt = format === 'xlsm' ? 'xlsx' : format;
  return (await tools.exportAs(doc, fmt, fmt === 'csv' && doc.csv ? doc.csv : { macros: /\.xlsm$/i.test(name) })).blob;
}

/** A text file would lose the pivot table, or worse, put it in place of the data it was made from. */
const needsXlsx = doc => ['csv', 'tsv', 'json'].includes(doc.format) && doc.sheets.some(s => s.pivots.length);

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (viewer.editing) viewer.commitEdit(0, 0);
  const fmt = doc.format === 'xlsm' ? 'xlsx' : doc.format;
  if (needsXlsx(doc)) return saveAs();
  if (doc.fileHandle?.createWritable && !doc.isNew && WRITABLE.includes(fmt)) {
    if ((fmt === 'csv' || fmt === 'tsv') && doc.sheets.length > 1 && !doc.csvWarned) {
      doc.csvWarned = true;
      toast(t('CSV keeps only the active sheet. Use "Save as" to keep all sheets in an .xlsx file.'), { kind: 'warn', timeout: 7000 });
    }
    const p = progress('Saving…');
    try {
      const blob = await blobFor(doc, fmt, doc.fileHandle.name);
      const w = await doc.fileHandle.createWritable();
      await w.write(blob); await w.close();
      doc.markSaved();
      lossNote(doc, fmt);
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    } finally { p.done(); }
  }
  return saveAs();
}

async function saveAs(format = null) {
  const doc = state.active;
  if (!doc) return false;
  if (viewer.editing) viewer.commitEdit(0, 0);
  const keepPivot = !format && needsXlsx(doc);
  const fmt = format || (WRITABLE.includes(doc.format) && !keepPivot ? doc.format : 'xlsx');
  const name = `${ops.stem(doc.name)}.${fmt === 'xlsx' && doc.book?.vba ? 'xlsm' : fmt}`;   // macros need that ending
  const p = progress('Saving…');
  let blob;
  try { blob = await blobFor(doc, fmt, name); } catch (err) { p.done(); toast(t('Saving failed: {msg}', { msg: err.message }), { kind: 'error' }); return false; } finally { p.done(); }
  const handle = await saveBytesAs(blob, name);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; doc.isNew = false; doc.format = ops.extOf(handle.name) || fmt; }
  else { doc.name = name; doc.format = fmt; }
  doc.markSaved();
  lossNote(doc, fmt);
  if (keepPivot) toast(t('Saved as an .xlsx file, because a text file cannot hold a pivot table.'), { timeout: 5000 });
  return true;
}

async function exportFile(format, opts = {}) {
  const doc = state.active;
  if (!doc) return;
  if (format === 'pdf') return tools.pdfDialog();
  if (viewer.editing) viewer.commitEdit(0, 0);
  const p = progress('Exporting…');
  let out;
  try { out = await tools.exportAs(doc, format, opts); } catch (err) { p.done(); toast(t('Export failed: {msg}', { msg: err.message }), { kind: 'error' }); return; } finally { p.done(); }
  await saveBytesAs(out.blob, out.name);
  lossNote(doc, format);
}

/** Other formats hold less than .xlsx: .ods files keep what a pivot table shows, not the pivot itself, and nobody but Excel files keeps the charts. */
function lossNote(doc, format) {
  if (format === 'xlsx' || format === 'pdf') return;
  if (doc.sheets.some(s => s.charts.length)) { toast(t('Charts and pictures are only kept in .xlsx files. Save as .xlsx to keep them.'), { kind: 'warn', timeout: 7000 }); return; }
  if (format === 'ods' && doc.sheets.some(s => s.pivots.length)) toast(t('OpenDocument files keep the values of a pivot table only. Save as .xlsx to keep it live.'), { kind: 'warn', timeout: 7000 });
}

function exportSheetCsv(sheet) {
  const doc = state.active;
  saveBytesAs(LOC.dec === ',' ? ops.writeCSV(sheet, ';', { dec: ',', bom: true }) : ops.writeCSV(sheet, ','), `${ops.stem(doc.name)} - ${sheet.name}.csv`);
}

const MIME_EXT = { 'text/csv': '.csv', 'application/pdf': '.pdf', 'application/json': '.json', 'image/png': '.png', 'image/svg+xml': '.svg', 'text/tab-separated-values': '.tsv' };

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(data, name, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (window.showSaveFilePicker) {
    try {
      const ext = `.${ops.extOf(name)}`;
      const mime = blob.type || 'application/octet-stream';
      const handle = await showSaveFilePicker({ suggestedName: name, types: ext.length > 1 ? [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }] : undefined });
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  void MIME_EXT;
  download(blob, name);
  return null;
}

// ─── Editing actions ──────────────────────────────────────────────────────────

const D = () => viewer.doc;
const sel = () => D().selection;

function afterRestore(label, verb) {
  const doc = D();
  viewer.axesKey = null;
  if (!doc.sheetById(doc.activeSheetId)) doc.activeSheetId = doc.sheets[0].id;
  viewer.renderTabs();
  viewer.resize();
  viewer.renderCharts(true);
  viewer.updateFormulaBar();
  viewer.scrollToCell(doc.activeCell.r, doc.activeCell.c);
  emit('selection');
  emit('sheet');
  toastStatus(verb === 'Undo' ? t('Undo: {action}', { action: t(label) }) : t('Redo: {action}', { action: t(label) }));
}

function undo() {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) { viewer.cancelEdit(); return; }
  const label = doc.undo();
  if (label) afterRestore(label, 'Undo');
}

function redo() {
  const doc = D();
  if (!doc) return;
  const label = doc.redo();
  if (label) afterRestore(label, 'Redo');
}

let statusTimer = 0;
function toastStatus(text) {
  const m = $('#statusMsg');
  if (!m) return;
  m.textContent = text;
  m.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => m.classList.remove('show'), 2600);
}
on('status', toastStatus);

/** Style patch on the selection. */
function style(patch, label = 'Format') {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.commitEdit(0, 0);
  try { doc.change(label, () => doc.applyStyle(doc.selection, patch)); } catch (err) { toast(t('The selection is too large.'), { kind: 'warn' }); }
}

function toggle(k) {
  const doc = D();
  if (!doc) return;
  const a = doc.activeCell;
  const on = !!doc.getCell(a.r, a.c)?.style?.[k];
  const labels = { b: 'Bold', i: 'Italic', u: 'Underline', s: 'Strikethrough', wrap: 'Wrap text' };
  style({ [k]: !on }, labels[k] || 'Format');
}

function setFormat(fmt) {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.commitEdit(0, 0);
  doc.change('Number format', () => doc.setFormat(doc.selection, fmt));
}

function decimals(delta) {
  const doc = D();
  if (!doc) return;
  const a = doc.activeCell;
  const cell = doc.getCell(a.r, a.c);
  let base = cell?.fmt;
  if ((!base || base === 'General') && typeof cell?.value === 'number') {
    const s = String(cell.value);
    const n = s.includes('.') ? Math.min(10, s.split('.')[1].length) : 0;
    base = n ? `0.${'0'.repeat(n)}` : '0';
  }
  setFormat(adjustDecimals(base, delta));
}

function borders(kind) {
  const doc = D();
  if (!doc) return;
  const s = sel();
  const c = state.borderColor || '#94a3b8';
  const line = { w: kind === 'thick' ? 2 : 1, c: kind === 'thick' ? '#0f172a' : c };
  doc.change(kind === 'none' ? 'Remove borders' : 'Borders', () => {
    doc.eachCellIn(s, (r, cc) => {
      const old = doc.getCell(r, cc)?.style || {};
      let b = { ...(old.border || {}) };
      if (kind === 'none') b = {};
      else if (kind === 'all') b = { t: line, b: line, l: line, r: line };
      else {
        if ((kind === 'outer' || kind === 'thick') && r === s.r1) b.t = line;
        if (r === Math.min(s.r2, MAX_ROWS - 1) || (s.r2 >= MAX_ROWS - 1 && r === doc.usedRange().r2)) b.b = line;
        if ((kind === 'outer' || kind === 'thick') && cc === s.c1) b.l = line;
        if ((kind === 'outer' || kind === 'thick') && cc === s.c2) b.r = line;
      }
      const st = { ...old };
      if (Object.keys(b).length) st.border = b; else delete st.border;
      doc.setCell(r, cc, { style: st });
    });
  });
}

function mergeToggle() {
  const doc = D();
  if (!doc) return;
  const s = sel();
  const merged = doc.sheet.merges.some(m => m.r1 <= s.r2 && m.r2 >= s.r1 && m.c1 <= s.c2 && m.c2 >= s.c1);
  if (merged) { doc.change('Unmerge cells', () => doc.unmerge(s)); return; }
  if (s.r1 === s.r2 && s.c1 === s.c2) return;
  if (s.r2 >= MAX_ROWS - 1 || s.c2 >= MAX_COLS - 1) { toast(t('The selection is too large.'), { kind: 'warn' }); return; }
  let filled = 0;
  for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) { const x = doc.getCell(r, c); if (x && (x.raw != null || x.formula != null)) filled++; }
  doc.change('Merge cells', () => doc.merge(s));
  if (filled > 1) toastStatus(t('Only the top-left value is kept in merged cells.'));
  viewer.select(s, { r: s.r1, c: s.c1 }, { scroll: false });
}

function quickCF(type) {
  const doc = D();
  if (!doc) return;
  const s = tools.dataBlock(doc);
  const base = { id: uid('cf'), range: { ...s }, type };
  if (type === 'scale') base.colors = ['#f8696b', '#63be7b'];
  if (type === 'bars') base.colors = ['#16a34a'];
  if (type === 'aboveAvg') base.style = { fill: '#dcfce7', color: '#166534' };
  if (type === 'dup') base.style = { fill: '#fee2e2', color: '#991b1b' };
  doc.change('Conditional format', () => doc.sheet.conditionalRules.push(base));
  toastStatus(t('Rule added to {range}', { range: rangeAddr(s) }));
}

function quickCheckbox() {
  const doc = D();
  const s = { ...sel() };
  if (s.r2 >= MAX_ROWS - 1 || s.c2 >= MAX_COLS - 1) { toast(t('The selection is too large.'), { kind: 'warn' }); return; }
  doc.change('Checkboxes', () => {
    doc.sheet.validations = doc.sheet.validations.filter(v => !(v.range.r1 >= s.r1 && v.range.r2 <= s.r2 && v.range.c1 >= s.c1 && v.range.c2 <= s.c2));
    doc.sheet.validations.push({ id: uid('v'), range: s, type: 'checkbox' });
    for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) {
      const v = doc.value(r, c);
      if (v !== true && v !== false) doc.setValue(r, c, String(v).toUpperCase() === 'TRUE');
    }
    doc.applyStyle(s, { align: 'center' });
  });
}

// Rows and columns
const isWholeCols = s => s.r1 === 0 && s.r2 >= MAX_ROWS - 1;
const isWholeRows = s => s.c1 === 0 && s.c2 >= MAX_COLS - 1;

function insert(axis, after = false) {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.commitEdit(0, 0);
  const s = sel();
  const count = axis === 'row' ? Math.min(1000, s.r2 - s.r1 + 1) : Math.min(100, s.c2 - s.c1 + 1);
  const at = axis === 'row' ? (after ? s.r2 + 1 : s.r1) : (after ? s.c2 + 1 : s.c1);
  doc.change(axis === 'row' ? 'Insert rows' : 'Insert columns', () => doc.shift(axis, at, count));
  if (after) viewer.select(axis === 'row' ? { r1: at, c1: s.c1, r2: at + count - 1, c2: s.c2 } : { r1: s.r1, c1: at, r2: s.r2, c2: at + count - 1 }, undefined, { scroll: false });
}

function remove(axis) {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.cancelEdit();
  const s = sel();
  const used = doc.usedRange();
  const count = axis === 'row' ? Math.min(s.r2, Math.max(s.r1, used.r2)) - s.r1 + 1 : Math.min(s.c2, Math.max(s.c1, used.c2)) - s.c1 + 1;
  doc.change(axis === 'row' ? 'Delete rows' : 'Delete columns', () => doc.shift(axis, axis === 'row' ? s.r1 : s.c1, -count));
}

function hide(axis, hideIt = true) {
  const doc = D();
  const s = sel(), sh = doc.sheet;
  doc.change(hideIt ? (axis === 'row' ? 'Hide rows' : 'Hide columns') : (axis === 'row' ? 'Unhide rows' : 'Unhide columns'), () => {
    if (axis === 'row') {
      const r2 = Math.min(s.r2, doc.usedRange().r2 + 1);
      for (let r = Math.max(0, s.r1 - (hideIt ? 0 : 1)); r <= r2 + (hideIt ? 0 : 1); r++) { if (hideIt) sh.hiddenRows[r] = true; else delete sh.hiddenRows[r]; }
    } else {
      const c2 = Math.min(s.c2, doc.usedRange().c2 + 1);
      for (let c = Math.max(0, s.c1 - (hideIt ? 0 : 1)); c <= c2 + (hideIt ? 0 : 1); c++) { if (hideIt) sh.hiddenCols[c] = true; else delete sh.hiddenCols[c]; }
    }
  });
}

function freeze(kind) {
  const doc = D();
  if (!doc) return;
  const a = doc.activeCell, sh = doc.sheet;
  const next = kind === 'none' ? { rows: 0, cols: 0 } : kind === 'row' ? { rows: 1, cols: 0 } : kind === 'col' ? { rows: 0, cols: 1 } : { rows: a.r, cols: a.c };
  if (kind === 'cell' && !a.r && !a.c) { toastStatus(t('Select the cell below and right of what should stay visible.')); return; }
  doc.change(kind === 'none' ? 'Unfreeze panes' : 'Freeze panes', () => { sh.frozen = next; });
  viewer.scroller.scrollTop = 0; viewer.scroller.scrollLeft = 0;
  viewer.axesKey = null; viewer.requestRender();
}

function autofit(axis, index) {
  const doc = D();
  const s = sel(), sh = doc.sheet;
  const many = axis === 'col' ? (isWholeCols(s) && index >= s.c1 && index <= s.c2 ? [s.c1, Math.min(s.c2, doc.usedRange().c2)] : [index, index]) : (isWholeRows(s) && index >= s.r1 && index <= s.r2 ? [s.r1, Math.min(s.r2, doc.usedRange().r2)] : [index, index]);
  doc.change(axis === 'col' ? 'Autofit columns' : 'Autofit rows', () => {
    for (let i = many[0]; i <= many[1]; i++) {
      if (axis === 'col') sh.colWidths[i] = viewer.fitWidth(i); else sh.rowHeights[i] = viewer.fitHeight(i);
    }
  });
}
on('autofit', ({ axis, index }) => autofit(axis, index));

function autofitSelection() {
  const doc = D();
  if (!doc) return;
  const s = sel(), u = doc.usedRange(), sh = doc.sheet;
  doc.change('Autofit columns', () => { for (let c = s.c1; c <= Math.min(s.c2, u.c2); c++) sh.colWidths[c] = viewer.fitWidth(c); });
}

function fillDir(dir) {
  const doc = D();
  if (!doc) return;
  const s = sel();
  if (dir === 'down') {
    if (s.r1 === s.r2) { if (s.r1 === 0) return; doc.change('Fill down', () => doc.fill({ ...s, r1: s.r1 - 1, r2: s.r1 - 1 }, { ...s, r1: s.r1 - 1 })); return; }
    doc.change('Fill down', () => doc.fill({ ...s, r2: s.r1 }, s));
  } else {
    if (s.c1 === s.c2) { if (s.c1 === 0) return; doc.change('Fill right', () => doc.fill({ ...s, c1: s.c1 - 1, c2: s.c1 - 1 }, { ...s, c1: s.c1 - 1 })); return; }
    doc.change('Fill right', () => doc.fill({ ...s, c2: s.c1 }, s));
  }
}

/** Double-click on the fill handle: fill down as far as the column next to it has data. */
on('fill-down-auto', () => {
  const doc = D();
  const s = sel();
  const has = (r, c) => c >= 0 && doc.value(r, c) !== null;
  const side = has(s.r2 + 1, s.c1 - 1) ? s.c1 - 1 : has(s.r2 + 1, s.c2 + 1) ? s.c2 + 1 : null;
  if (side === null) return;
  let end = s.r2 + 1;
  while (has(end + 1, side) && end < s.r2 + 100000) end++;
  const dest = { ...s, r2: end };
  doc.change('Fill', () => doc.fill(s, dest));
  viewer.select(dest, doc.activeCell, { scroll: false });
});

function insertNow(kind) {
  const doc = D();
  const a = doc.activeCell;
  const now = new Date();
  if (kind === 'date') doc.change('Insert date', () => { doc.setValue(a.r, a.c, todaySerial()); doc.setCell(a.r, a.c, { fmt: LOC.date }); });
  else doc.change('Insert time', () => { doc.setValue(a.r, a.c, (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400); doc.setCell(a.r, a.c, { fmt: 'hh:mm' }); });
}

function clearSel(what) {
  const doc = D();
  if (!doc) return;
  doc.change(what === 'all' ? 'Clear all' : what === 'format' ? 'Clear formats' : 'Clear contents', () => doc.clear(doc.selection, what));
}

// Sheets
function addSheet() {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.commitEdit(0, 0);
  const i = doc.sheets.indexOf(doc.sheet);
  let ns;
  doc.change('Add sheet', () => { ns = doc.addSheet(t('Sheet'), i + 1); });
  viewer.showSheet(ns.id);
}
on('sheet-add', addSheet);

function cycleSheet(dir) {
  const doc = D();
  if (!doc) return;
  const i = doc.sheets.indexOf(doc.sheet);
  const next = doc.sheets[(i + dir + doc.sheets.length) % doc.sheets.length];
  viewer.showSheet(next.id);
}

// Charts
function deleteChart(id) {
  const doc = D();
  if (!doc) return;
  doc.change('Delete chart', () => { doc.sheet.charts = doc.sheet.charts.filter(c => c.id !== id); });
  viewer.selectChart(null);
  viewer.focusGrid();
}
on('chart-delete', deleteChart);
on('chart-edit', id => tools.chartDialog({ id }));
on('define-name', p => tools.defineNameDialog(p));
on('insert-function', () => tools.insertFunctionDialog());
on('pivot-locked', lockedNote);
on('pivot-open', ({ r, c }) => { const p = D()?.pivotAt(r, c); if (p && !showDetails(p, r, c)) lockedNote(); });
on('filtermenu', p => tools.filterMenu(p));

function revealChart(id) {
  const ch = D()?.sheet.charts.find(c => c.id === id);
  if (!ch) return;
  viewer.scroller.scrollLeft = Math.max(0, ch.x * viewer.zoom - 60);
  viewer.scroller.scrollTop = Math.max(0, ch.y * viewer.zoom - 40);
  viewer.selectChart(id);
  if (isMobile()) closeSheets();
}

// ─── Clipboard ────────────────────────────────────────────────────────────────

function clipText(doc, rg) {
  const rows = ops.sheetRows(doc.sheet, { display: true, range: rg });
  const styles = rows.map((r, i) => r.map((_, j) => {
    const st = doc.getCell(rg.r1 + i, rg.c1 + j)?.style;
    if (!st) return '';
    return [st.b ? 'font-weight:bold' : '', st.i ? 'font-style:italic' : '', st.color ? `color:${st.color}` : '', st.fill ? `background:${st.fill}` : '', st.align ? `text-align:${st.align}` : ''].filter(Boolean).join(';');
  }));
  return { text: ops.toTSV(rows), html: ops.toHTMLTable(rows, styles) };
}

function copySelection(cut = false, clipboardData = null) {
  const doc = D();
  if (!doc) return null;
  let rg = { ...doc.selection };
  const u = doc.usedRange();
  rg = { r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, Math.max(rg.r1, u.r2)), c2: Math.min(rg.c2, Math.max(rg.c1, u.c2)) };
  if ((rg.r2 - rg.r1 + 1) * (rg.c2 - rg.c1 + 1) > 1_000_000) { toast(t('The selection is too large.'), { kind: 'warn' }); return null; }
  const clip = doc.copyRange(rg);
  const { text, html } = clipText(doc, rg);
  state.clipboard = { clip, text, cut, docId: doc.id, sheetId: doc.activeSheetId, range: rg };
  if (clipboardData) { clipboardData.setData('text/plain', text); clipboardData.setData('text/html', html); }
  else navigator.clipboard?.writeText(text).catch(() => {});
  viewer.requestRender();
  const n = (rg.r2 - rg.r1 + 1) * (rg.c2 - rg.c1 + 1);
  toastStatus(cut ? t('Cut {n} cells. Paste to move them.', { n: n.toLocaleString() }) : t('Copied {n} cells', { n: n.toLocaleString() }));
  return text;
}

function pasteInternal({ what = 'all', transpose = false } = {}) {
  const doc = D(), cb = state.clipboard;
  if (!doc || !cb) return;
  const target = { ...doc.selection };
  const srcDoc = state.docs.find(d => d.id === cb.docId);
  const srcSheet = srcDoc?.sheetById(cb.sheetId);
  let out;
  doc.change(cb.cut ? 'Move' : 'Paste', () => {
    const moved = cb.cut && srcDoc === doc && srcSheet && !transpose && what === 'all';
    if (moved) doc.clear(cb.range, 'all', srcSheet);
    out = doc.paste(cb.clip, moved ? { r1: target.r1, c1: target.c1, r2: target.r1, c2: target.c1 } : target, { what, transpose });
    // Moving cells keeps their formulas pointing where they pointed, and everything that pointed at them follows
    if (moved) {
      const dr = target.r1 - cb.range.r1, dc = target.c1 - cb.range.c1;
      for (let i = 0; i < cb.clip.rows; i++) for (let j = 0; j < cb.clip.cols; j++) {
        const src = cb.clip.cells[i][j];
        if (src?.formula != null) doc.setCell(target.r1 + i, target.c1 + j, { formula: src.formula, raw: `=${src.formula}`, value: null });
      }
      doc.moveRefs(cb.range, srcSheet, dr, dc, doc.sheet);
    }
  });
  if (cb.cut) state.clipboard = null;
  viewer.select(out, { r: out.r1, c: out.c1 }, { scroll: false });
}

function pasteText(text, html) {
  const doc = D();
  if (!doc) return;
  const cb = state.clipboard;
  if (cb && text != null && norm(text) === norm(cb.text)) return pasteInternal();
  let grid = html ? ops.parseHTMLTable(html) : null;
  if (!grid) grid = ops.parseTSV(text || '');
  if (!grid.length) return;
  const s = doc.selection;
  const single = grid.length === 1 && grid[0].length === 1;
  doc.change('Paste', () => {
    if (single && (s.r1 !== s.r2 || s.c1 !== s.c2) && s.r2 < MAX_ROWS - 1 && s.c2 < MAX_COLS - 1) {
      for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) doc.input(r, c, grid[0][0]);
    } else doc.pasteValues(grid, { r: s.r1, c: s.c1 });
  });
  if (!single) viewer.select({ r1: s.r1, c1: s.c1, r2: s.r1 + grid.length - 1, c2: s.c1 + Math.max(...grid.map(r => r.length)) - 1 }, { r: s.r1, c: s.c1 }, { scroll: false });
}
const norm = s => String(s || '').replace(/\r\n/g, '\n').replace(/\n$/, '');

async function pasteFromMenu() {
  if (state.clipboard) {
    let sys = null;
    try { sys = await navigator.clipboard.readText(); } catch { /* not allowed */ }
    if (sys === null || norm(sys) === norm(state.clipboard.text)) return pasteInternal();
    return pasteText(sys);
  }
  try { pasteText(await navigator.clipboard.readText()); }
  catch { toast(t('Press {key} to paste.', { key: keyLabel('Mod+V') })); }
}

on('copy', ({ cut, clipboardData }) => copySelection(cut, clipboardData));
on('paste', ({ text, html }) => pasteText(text, html));
on('escape', () => { closeSheets(); if (state.painter) togglePainter(); });
on('goto', ref => viewer.gotoName(ref));

// Copy formatting: the next cells that are selected get the look of these
function togglePainter() {
  const doc = D();
  state.painter = state.painter || !doc ? null : { ...doc.selection, r2: Math.min(doc.selection.r2, doc.selection.r1 + 199), c2: Math.min(doc.selection.c2, doc.selection.c1 + 49), sheetId: doc.activeSheetId, docId: doc.id };
  document.body.classList.toggle('painting', !!state.painter);
  if (state.painter) toastStatus(t('Now select the cells that should look the same.'));
  updateToolbar();
}
on('paint-format', () => {
  const p = state.painter, doc = D(), sheet = doc?.sheetById(p?.sheetId);
  togglePainter();
  if (!sheet || p.docId !== doc.id) return;
  const s = doc.selection, clip = doc.copyRange(p, sheet), used = doc.usedRange();
  // The pattern repeats over the whole selection
  const h = p.r2 - p.r1 + 1, w = p.c2 - p.c1 + 1;
  const r2 = Math.max(s.r1 + h - 1, Math.min(s.r2, Math.max(used.r2, s.r1))), c2 = Math.max(s.c1 + w - 1, Math.min(s.c2, Math.max(used.c2, s.c1)));
  doc.change('Copy formatting', () => {
    for (let r = s.r1; r <= Math.min(r2, MAX_ROWS - 1); r++) for (let c = s.c1; c <= Math.min(c2, MAX_COLS - 1); c++) {
      const src = clip.cells[(r - s.r1) % h][(c - s.c1) % w];
      doc.setCell(r, c, { fmt: src?.fmt ?? null, style: { ...(src?.style || {}) } });
    }
  });
});

function englishStyle(on) {
  if (viewer.editing) viewer.commitEdit(0, 0);
  setEnglishStyle(on);
  refreshNames();
  for (const d of state.docs) d.engine.rebuildAll();
  viewer.render(); viewer.updateFormulaBar(); inspector.render(); renderStatus(); buildMenubar();
}

Object.assign(actions, { undo, redo, style, toggle, setFormat, decimals, borders, mergeToggle, quickCF, quickCheckbox, pasteInternal, exportSheetCsv, revealChart, insert, remove, toggleInspector: () => toggleInspector() });

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const view = () => state.opts.view;

function setView(k, value) {
  view()[k] = value;
  saveToolOpts();
  viewer.render();
  updateToolbar();
}

const formatItems = () => [
  ...FORMATS.map(([f, label]) => ({ label, action: () => setFormat(f), checked: () => (D()?.getCell(D().activeCell.r, D().activeCell.c)?.fmt || 'General') === f })),
  '-',
  { label: 'More decimals', icon: 'decInc', action: () => decimals(1) },
  { label: 'Fewer decimals', icon: 'decDec', action: () => decimals(-1) },
];
const borderItems = () => [
  { label: 'All borders', icon: 'borderAll', action: () => borders('all') },
  { label: 'Outside borders', icon: 'borderOuter', action: () => borders('outer') },
  { label: 'Bottom border', icon: 'borderBottom', action: () => borders('bottom') },
  { label: 'Thick outside border', icon: 'border', action: () => borders('thick') },
  { label: 'No borders', icon: 'borderNone', action: () => borders('none') },
];
const colorItems = (k, label) => [
  { label: 'No colour', action: () => style({ [k]: null }, label) },
  '-',
  ...(k === 'fill' ? ['#dcfce7', '#86efac', '#16a34a', '#fef9c3', '#fde68a', '#fee2e2', '#fca5a5', '#dbeafe', '#93c5fd', '#ede9fe', '#f1f5f9', '#0f172a'] : ['#0f172a', '#475569', '#16a34a', '#15803d', '#b45309', '#dc2626', '#2563eb', '#7c3aed', '#ffffff'])
    .map(c => ({ label: c, raw: true, svg: swatch(c), action: () => style({ [k]: c }, label) })),
];
const freezeItems = () => [
  { label: 'Freeze top row', action: () => freeze('row'), checked: () => D()?.sheet.frozen.rows === 1 && !D()?.sheet.frozen.cols },
  { label: 'Freeze first column', action: () => freeze('col'), checked: () => !D()?.sheet.frozen.rows && D()?.sheet.frozen.cols === 1 },
  { label: 'Freeze panes at the selected cell', action: () => freeze('cell') },
  { label: 'Unfreeze panes', action: () => freeze('none'), disabled: () => !D()?.sheet.frozen.rows && !D()?.sheet.frozen.cols },
];
const sumItems = () => ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map(f => ({ label: { SUM: 'Sum', AVERAGE: 'Average', COUNT: 'Count numbers', MAX: 'Max', MIN: 'Min' }[f], action: () => tools.autoSum(f) }))
  .concat(['-', { label: 'More functions…', icon: 'fx', action: () => tools.insertFunctionDialog() }]);
const exportItems = () => [
  { label: 'Excel workbook (.xlsx)', icon: 'grid', action: () => exportFile('xlsx') },
  { label: 'OpenDocument (.ods)', icon: 'grid', action: () => exportFile('ods') },
  { label: 'CSV, this sheet (.csv)', icon: 'csv', action: () => exportFile('csv') },
  ...(LOC.dec === ',' ? [{ label: 'CSV with semicolons, for Excel (.csv)', icon: 'csv', action: () => exportFile('csv', { delimiter: ';', dec: ',', bom: true }) }] : []),
  { label: 'Tab-separated (.tsv)', icon: 'csv', action: () => exportFile('tsv') },
  { label: 'JSON (.json)', icon: 'code', action: () => exportFile('json') },
  { label: 'PDF…', icon: 'sheetPdf', action: () => tools.pdfDialog() },
];

function menus() {
  const doc = D();
  return [
    ['File', [
      { label: 'New workbook', icon: 'filePlus', key: 'Mod+Alt+N', action: tools.newBlank },
      { label: 'New from template…', icon: 'template', action: tools.templateGallery },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: () => saveAs(), disabled: noDoc },
      { label: 'Export', icon: 'download', disabled: noDoc, submenu: exportItems() },
      { label: 'Export print-ready PDF…', icon: 'sheetPdf', action: () => tools.pdfDialog(), disabled: noDoc },
      ...pdfPrintItems(),
      '-',
      { label: 'Convert files…', icon: 'convert', action: () => tools.convertDialog() },
      { label: 'Merge workbooks & CSVs…', icon: 'merge', action: tools.mergeDialog },
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: doc?.undoLabel ? t('Undo {action}', { action: t(doc.undoLabel) }) : t('Undo'), raw: true, icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !D()?.canUndo },
      { label: doc?.redoLabel ? t('Redo {action}', { action: t(doc.redoLabel) }) : t('Redo'), raw: true, icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !D()?.canRedo },
      '-',
      { label: 'Cut', icon: 'cut', key: 'Mod+X', action: () => copySelection(true), disabled: noDoc },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection(false), disabled: noDoc },
      { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu, disabled: noDoc },
      { label: 'Paste special…', key: 'Mod+Shift+V', action: tools.pasteSpecialDialog, disabled: () => !state.clipboard },
      '-',
      { label: 'Fill down', key: 'Mod+D', action: () => fillDir('down'), disabled: noDoc },
      { label: 'Fill right', key: 'Mod+R', action: () => fillDir('right'), disabled: noDoc },
      { label: 'Clear', icon: 'clear', disabled: noDoc, submenu: [
        { label: 'Clear contents', key: 'Delete', action: () => clearSel('content') },
        { label: 'Clear formats', action: () => clearSel('format') },
        { label: 'Clear all', action: () => clearSel('all') },
      ] },
      '-',
      { label: 'Find…', icon: 'search', key: 'Mod+F', action: () => tools.findReplaceDialog(false), disabled: noDoc },
      { label: 'Find & replace…', icon: 'replace', key: 'Mod+H', action: () => tools.findReplaceDialog(true), disabled: noDoc },
      { label: 'Go to…', icon: 'goto', key: 'Mod+G', action: tools.gotoDialog, disabled: noDoc },
      '-',
      { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Gridlines', checked: () => view().gridlines, action: () => setView('gridlines', !view().gridlines) },
      { label: 'Show formulas', key: 'Mod+`', checked: () => view().formulas, action: () => setView('formulas', !view().formulas) },
      hasLocal ? { label: 'English formulas and numbers', checked: isEnglishStyle, action: () => englishStyle(!isEnglishStyle()) } : null,
      { label: 'Freeze', icon: 'freeze', submenu: freezeItems(), disabled: noDoc },
      '-',
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'Mod+Alt+B', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Format panel', icon: 'panelRight', key: 'Mod+Alt+I', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', [
      { label: 'Rows above', icon: 'rowInsert', action: () => insert('row'), disabled: noDoc },
      { label: 'Rows below', action: () => insert('row', true), disabled: noDoc },
      { label: 'Columns left', icon: 'colInsert', action: () => insert('col'), disabled: noDoc },
      { label: 'Columns right', action: () => insert('col', true), disabled: noDoc },
      { label: 'Sheet', icon: 'sheetAdd', key: 'Shift+F11', action: addSheet, disabled: noDoc },
      '-',
      { label: 'Function…', icon: 'fx', key: 'Shift+F3', action: tools.insertFunctionDialog, disabled: noDoc },
      { label: 'AutoSum', icon: 'sigma', key: 'Alt+=', action: () => tools.autoSum('SUM'), disabled: noDoc },
      { label: 'Pivot table…', icon: 'pivot', action: () => tools.pivotDialog(), disabled: noDoc },
      { label: 'Chart…', icon: 'chartBar', action: () => tools.chartDialog(), disabled: noDoc },
      { label: 'Checkboxes', icon: 'check', action: quickCheckbox, disabled: noDoc },
      { label: 'Dropdown list…', icon: 'dropdown', action: tools.validationDialog, disabled: noDoc },
      { label: "Today's date", icon: 'calendar', key: 'Mod+;', action: () => insertNow('date'), disabled: noDoc },
      { label: 'Current time', key: 'Mod+Shift+;', action: () => insertNow('time'), disabled: noDoc },
      { label: 'Define name…', icon: 'name', action: () => tools.defineNameDialog(), disabled: noDoc },
      '-',
      { label: 'Note…', icon: 'note', key: 'Shift+F2', action: () => noteDialog(D()), disabled: noDoc },
      { label: 'Link…', icon: 'link', key: 'Mod+K', action: () => linkDialog(D()), disabled: noDoc },
    ]],
    ['Format', [
      { label: 'Number format', icon: 'hash2', submenu: formatItems(), disabled: noDoc },
      { label: 'Bold', icon: 'bold', key: 'Mod+B', action: () => toggle('b'), disabled: noDoc },
      { label: 'Italic', icon: 'italic', key: 'Mod+I', action: () => toggle('i'), disabled: noDoc },
      { label: 'Underline', icon: 'underline', key: 'Mod+U', action: () => toggle('u'), disabled: noDoc },
      { label: 'Wrap text', icon: 'wrap', action: () => toggle('wrap'), disabled: noDoc },
      { label: 'Merge cells', icon: 'merge', action: mergeToggle, disabled: noDoc },
      { label: 'Borders', icon: 'borderAll', submenu: borderItems(), disabled: noDoc },
      '-',
      { label: 'Conditional formatting…', icon: 'condFormat', action: () => tools.cfDialog(), disabled: noDoc },
      { label: 'Data validation…', icon: 'validation', action: tools.validationDialog, disabled: noDoc },
      '-',
      { label: 'Column width…', action: () => tools.sizeDialog('col'), disabled: noDoc },
      { label: 'Row height…', action: () => tools.sizeDialog('row'), disabled: noDoc },
      { label: 'Autofit column width', icon: 'autofit', action: autofitSelection, disabled: noDoc },
      { label: 'Clear formats', icon: 'clear', action: () => clearSel('format'), disabled: noDoc },
    ]],
    ['Data', [
      { label: 'Sort A to Z', icon: 'sortAsc', action: () => tools.quickSort(false), disabled: noDoc },
      { label: 'Sort Z to A', icon: 'sortDesc', action: () => tools.quickSort(true), disabled: noDoc },
      { label: 'Sort range…', icon: 'sort', action: tools.sortDialog, disabled: noDoc },
      { label: 'Filter', icon: 'filter', key: 'Mod+Shift+L', checked: () => !!D()?.sheet.filter, action: tools.toggleFilter, disabled: noDoc },
      '-',
      { label: 'Clean & deduplicate this sheet…', icon: 'broom', action: () => tools.cleanDialog('sheet'), disabled: noDoc },
      { label: 'Clean & deduplicate a CSV file…', icon: 'dedupe', action: () => tools.cleanDialog() },
      '-',
      { label: 'Create pivot table…', icon: 'pivot', action: () => tools.pivotDialog(), disabled: noDoc },
      { label: 'Create chart…', icon: 'chartBar', action: () => tools.chartDialog(), disabled: noDoc },
      { label: 'Named ranges', icon: 'name', action: () => openSidebarTab('sheets'), disabled: noDoc },
      { label: 'Recalculate', key: 'F9', action: () => { const d = D(); if (d) { d.engine.rebuildAll(); d.emitChange({ structural: true }); toastStatus(t('Recalculated')); } }, disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'Functions', icon: 'fx', action: tools.insertFunctionDialog, disabled: noDoc },
      { label: 'About Spreadsheet Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function buildMenubar() {
  const mb = $('#menuBtn');
  if (!mb.firstChild) {
    mb.innerHTML = icon('menu', 20);
    mb.setAttribute('aria-label', t('Menu'));
    mb.addEventListener('click', () => {
      closeSheets();
      const r = mb.getBoundingClientRect();
      showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2);
    });
  }
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
      b.classList.add('open');
    };
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (b.classList.contains('open')) { closeMenus(); return; }
      if (viewer.editing) viewer.commitEdit(0, 0, { keepFocus: true });
      open();
    });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const cur = () => { const d = D(); return d ? d.getCell(d.activeCell.r, d.activeCell.c) : null; };

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Format panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'painter', icon: 'paintFormat', tip: 'Copy formatting to other cells', run: () => togglePainter(), desk: true },
  { id: 'fmt', icon: 'hash2', tip: 'Number format', menu: formatItems },
  { id: 'currency', icon: 'currency', tip: 'Currency', run: () => setFormat(LOC.currency), desk: true },
  { id: 'percent', icon: 'percent', tip: 'Percent', run: () => setFormat('0%'), desk: true },
  { id: 'decDec', icon: 'decDec', tip: 'Fewer decimals', run: () => decimals(-1), desk: true },
  { id: 'decInc', icon: 'decInc', tip: 'More decimals', run: () => decimals(1), desk: true },
  '|',
  { id: 'bold', icon: 'bold', tip: 'Bold', key: 'Mod+B', run: () => toggle('b') },
  { id: 'italic', icon: 'italic', tip: 'Italic', key: 'Mod+I', run: () => toggle('i') },
  { id: 'textColor', icon: 'textColor', tip: 'Text colour', menu: () => colorItems('color', 'Text colour'), desk: true },
  { id: 'fillColor', icon: 'fillColor', tip: 'Fill colour', menu: () => colorItems('fill', 'Fill colour') },
  { id: 'borders', icon: 'borderAll', tip: 'Borders', menu: borderItems, desk: true },
  '|',
  { id: 'alignLeft', icon: 'alignLeft', tip: 'Align left', run: () => style({ align: cur()?.style?.align === 'left' ? null : 'left' }, 'Align'), desk: true },
  { id: 'alignCenter', icon: 'alignCenter', tip: 'Align centre', run: () => style({ align: cur()?.style?.align === 'center' ? null : 'center' }, 'Align'), desk: true },
  { id: 'alignRight', icon: 'alignRight', tip: 'Align right', run: () => style({ align: cur()?.style?.align === 'right' ? null : 'right' }, 'Align'), desk: true },
  { id: 'wrap', icon: 'wrap', tip: 'Wrap text', run: () => toggle('wrap'), desk: true },
  { id: 'merge', icon: 'merge', tip: 'Merge cells', run: mergeToggle },
  '|',
  { id: 'sort', icon: 'sortAsc', tip: 'Sort A to Z', run: () => tools.quickSort(false) },
  { id: 'filter', icon: 'filter', tip: 'Filter', key: 'Mod+Shift+L', run: tools.toggleFilter },
  { id: 'freeze', icon: 'freeze', tip: 'Freeze', menu: freezeItems, desk: true },
  '|',
  { id: 'sum', icon: 'sigma', tip: 'AutoSum', key: 'Alt+=', menu: sumItems },
  { id: 'chart', icon: 'chartBar', tip: 'Create chart', run: () => tools.chartDialog(), label: 'Chart' },
  { id: 'pivot', icon: 'pivot', tip: 'Create pivot table', run: () => tools.pivotDialog(), label: 'Pivot' },
  { id: 'cf', icon: 'condFormat', tip: 'Conditional formatting', run: () => tools.cfDialog(), desk: true },
  '~',
  { id: 'pdf', icon: 'sheetPdf', tip: 'Export print-ready PDF', key: 'Mod+Alt+P', run: () => tools.pdfDialog(), desk: true },
  { id: 'tools', icon: 'wand', tip: 'All tools', menu: () => [
    { label: 'Clean & deduplicate this sheet…', icon: 'broom', action: () => tools.cleanDialog('sheet') },
    { label: 'Clean & deduplicate a CSV file…', icon: 'dedupe', action: () => tools.cleanDialog() },
    { label: 'Convert files…', icon: 'convert', action: () => tools.convertDialog() },
    { label: 'Merge workbooks & CSVs…', icon: 'merge', action: tools.mergeDialog },
    '-',
    { label: 'Find & replace…', icon: 'replace', action: () => tools.findReplaceDialog(true) },
    { label: 'Sort range…', icon: 'sort', action: tools.sortDialog },
    { label: 'Data validation…', icon: 'validation', action: tools.validationDialog },
    { label: 'Conditional formatting…', icon: 'condFormat', action: () => tools.cfDialog() },
    { label: 'Export', icon: 'download', submenu: exportItems() },
  ] },
  { id: 'inspector', icon: 'panelRight', tip: 'Format panel', key: 'Mod+Alt+I', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector' || item.desk) b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('pointerdown', e => { if (viewer.editing && !item.always) { e.preventDefault(); viewer.commitEdit(0, 0, { keepFocus: true }); } });
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      item.run?.();
      if (!['sidebar', 'inspector', 'open'].includes(item.id)) viewer.focusGrid();
    });
    nodes.push(b);
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const doc = D();
  const c = doc ? cur() : null;
  const st = c?.style || {};
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !doc && !['open', 'sidebar', 'inspector'].includes(id);
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'painter') b.classList.toggle('on', !!state.painter);
    if (id === 'bold') b.classList.toggle('on', !!st.b);
    if (id === 'italic') b.classList.toggle('on', !!st.i);
    if (id === 'wrap') b.classList.toggle('on', !!st.wrap);
    if (id === 'alignLeft') b.classList.toggle('on', st.align === 'left');
    if (id === 'alignCenter') b.classList.toggle('on', st.align === 'center');
    if (id === 'alignRight') b.classList.toggle('on', st.align === 'right');
    if (id === 'filter') b.classList.toggle('on', !!doc?.sheet.filter);
    if (id === 'merge') { const s = doc?.selection; b.classList.toggle('on', !!s && !!doc.sheet.merges.find(m => m.r1 <= s.r2 && m.r2 >= s.r1 && m.c1 <= s.c2 && m.c2 >= s.c1)); }
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    const items = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: Math.abs(viewer.zoom - z) < 0.02 }));
    showMenu(items, r.left, r.top - 8 - items.length * 30);
  });
  bar.replaceChildren(
    el('div.sb-group', el('span.sb-sel', { id: 'sbSel' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('span.sb-size', { id: 'sbCalc' }),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) })),
  );
}

let statusRaf = 0;
function renderStatus() {
  if (statusRaf) return;
  statusRaf = requestAnimationFrame(() => { statusRaf = 0; renderStatusNow(); });
}
function renderStatusNow() {
  const doc = D();
  document.body.classList.toggle('no-doc', !state.active);
  const selEl = $('#sbSel');
  if (!selEl) return;
  if (!doc) { selEl.textContent = ''; $('#zoomVal').textContent = ''; $('#sbCalc').textContent = ''; return; }
  const s = doc.selection;
  let text = '';
  if (s.r1 !== s.r2 || s.c1 !== s.c2) {
    const st = inspector.stats(doc, s);
    if (st) {
      const m = Object.fromEntries(st);
      text = m.Sum !== undefined ? `${t('Sum')}: ${m.Sum}   ${t('Average')}: ${m.Average}   ${t('Count')}: ${m.Count}` : `${t('Count')}: ${m.Count}`;
    }
  }
  selEl.textContent = text;
  $('#sbCalc').textContent = doc.sheets.length === 1 ? t('1 sheet') : t('{n} sheets', { n: doc.sheets.length });
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
}

on('selection', () => { renderStatus(); updateToolbar(); followNotes(viewer); });
on('zoom', renderStatus);
on('sheet', () => { renderStatus(); updateToolbar(); });

// ─── Context menus ────────────────────────────────────────────────────────────

on('ctxmenu', ({ x, y, kind, id }) => {
  const doc = D();
  if (!doc) return;
  if (kind === 'chart' && doc.sheet.charts.find(c => c.id === id)?.type === 'object') { showMenu([{ label: 'Delete object', icon: 'trash', action: () => deleteChart(id) }], x, y); return; }
  if (kind === 'chart') {
    showMenu([
      { label: 'Edit chart…', icon: 'edit', action: () => tools.chartDialog({ id }) },
      { label: 'Export as SVG or PNG…', icon: 'download', action: () => tools.chartDialog({ id, exportOnly: true }) },
      '-',
      { label: 'Delete chart', icon: 'trash', action: () => deleteChart(id) },
    ], x, y);
    return;
  }
  if (kind === 'sheet') { showMenu(sidebar.sheetMenu(doc.sheetById(id)), x, y); return; }
  const common = [
    { label: 'Cut', icon: 'cut', key: 'Mod+X', action: () => copySelection(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection(false) },
    { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu },
    { label: 'Paste special…', action: tools.pasteSpecialDialog, disabled: !state.clipboard },
    '-',
  ];
  if (kind === 'row') {
    showMenu([...common,
      { label: 'Insert rows above', icon: 'rowInsert', action: () => insert('row') },
      { label: 'Insert rows below', action: () => insert('row', true) },
      { label: 'Delete rows', icon: 'rowDelete', action: () => remove('row') },
      { label: 'Clear contents', action: () => clearSel('content') },
      '-',
      { label: 'Row height…', action: () => tools.sizeDialog('row') },
      { label: 'Hide rows', icon: 'eyeOff', action: () => hide('row') },
      { label: 'Unhide rows', icon: 'eye', action: () => hide('row', false) },
      { label: 'Freeze up to this row', icon: 'freeze', action: () => { const d = D(); d.change('Freeze panes', () => { d.sheet.frozen = { rows: d.selection.r2 + 1, cols: d.sheet.frozen.cols }; }); } },
    ], x, y);
    return;
  }
  if (kind === 'col') {
    showMenu([...common,
      { label: 'Insert columns left', icon: 'colInsert', action: () => insert('col') },
      { label: 'Insert columns right', action: () => insert('col', true) },
      { label: 'Delete columns', icon: 'colDelete', action: () => remove('col') },
      { label: 'Clear contents', action: () => clearSel('content') },
      '-',
      { label: 'Sort A to Z', icon: 'sortAsc', action: () => tools.quickSort(false) },
      { label: 'Sort Z to A', icon: 'sortDesc', action: () => tools.quickSort(true) },
      { label: 'Column width…', action: () => tools.sizeDialog('col') },
      { label: 'Autofit column width', icon: 'autofit', action: autofitSelection },
      { label: 'Hide columns', icon: 'eyeOff', action: () => hide('col') },
      { label: 'Unhide columns', icon: 'eye', action: () => hide('col', false) },
      { label: 'Freeze up to this column', icon: 'freeze', action: () => { const d = D(); d.change('Freeze panes', () => { d.sheet.frozen = { rows: d.sheet.frozen.rows, cols: d.selection.c2 + 1 }; }); } },
    ], x, y);
    return;
  }
  const pv = doc.pivotAt(doc.activeCell.r, doc.activeCell.c);
  if (pv) { showMenu([common[1], '-', ...pivotMenu(pv, doc.activeCell.r, doc.activeCell.c)], x, y); return; }
  showMenu([...common,
    { label: 'Insert', icon: 'plus', submenu: [
      { label: 'Rows above', icon: 'rowInsert', action: () => insert('row') },
      { label: 'Rows below', action: () => insert('row', true) },
      { label: 'Columns left', icon: 'colInsert', action: () => insert('col') },
      { label: 'Columns right', action: () => insert('col', true) },
    ] },
    { label: 'Delete', icon: 'trash', submenu: [
      { label: 'Delete rows', icon: 'rowDelete', action: () => remove('row') },
      { label: 'Delete columns', icon: 'colDelete', action: () => remove('col') },
    ] },
    { label: 'Clear contents', icon: 'clear', key: 'Delete', action: () => clearSel('content') },
    '-',
    { label: 'Sort A to Z', icon: 'sortAsc', action: () => tools.quickSort(false) },
    { label: 'Sort Z to A', icon: 'sortDesc', action: () => tools.quickSort(true) },
    { label: 'Filter', icon: 'filter', action: tools.toggleFilter, checked: !!doc.sheet.filter },
    '-',
    { label: 'Create pivot table…', icon: 'pivot', action: () => tools.pivotDialog() },
    { label: 'Create chart…', icon: 'chartBar', action: () => tools.chartDialog() },
    { label: 'Conditional formatting…', icon: 'condFormat', action: () => tools.cfDialog() },
    { label: 'Dropdown list…', icon: 'dropdown', action: tools.validationDialog },
    { label: 'Define name…', icon: 'name', action: () => tools.defineNameDialog() },
    { label: 'Merge cells', icon: 'merge', action: mergeToggle },
    '-',
    { label: 'Note…', icon: 'note', key: 'Shift+F2', action: () => noteDialog(D()) },
    { label: 'Link…', icon: 'link', key: 'Mod+K', action: () => linkDialog(D()) },
    isMobile() ? '-' : null,
    isMobile() ? { label: 'Edit cell', icon: 'edit', action: () => { const a = D().activeCell; viewer.startEdit('edit', D().editText(a.r, a.c)); } } : null,
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function openSidebarTab(tab) {
  sidebar.show(tab);
  if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); }
}

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'sheets');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'sheets'); else sidebar.show(null);
}

function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
    if (open) inspector.render();
    updateToolbar();
    return;
  }
  document.body.classList.toggle('insp-collapsed');
  prefs('inspector', !document.body.classList.contains('insp-collapsed'));
  updateToolbar();
  emit('layout');
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
}

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-label', t(btn.dataset.tip)); }
  viewer?.doc && viewer.render();
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

// Sidebar splitter
(() => {
  const split = $('#sideSplitter');
  const saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel');
    const start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => { const w = Math.max(200, Math.min(520, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Editing', [['Enter', 'Confirm and move down'], ['Tab', 'Confirm and move right'], ['F2', 'Edit the cell'], ['Escape', 'Cancel editing'], ['Alt+Enter', 'New line in a cell'], ['Mod+Enter', 'Fill the selection with the entry'], ['F4', 'Toggle $ in a reference'], ['Shift+F2', 'Add or edit a note'], ['Mod+K', 'Add or edit a link'], ['Delete', 'Clear contents'], ['Mod+D', 'Fill down'], ['Mod+R', 'Fill right'], ['Mod+;', "Today's date"], ['Alt+=', 'AutoSum']]],
    ['Moving & selecting', [['←↑→↓', 'Move one cell'], ['Shift+←↑→↓', 'Extend the selection'], ['Mod+←↑→↓', 'Jump to the edge of the data'], ['Mod+A', 'Select the table, then all'], ['Shift+Space', 'Select the row'], ['Ctrl+Space', 'Select the column'], ['PageUp', 'Page up'], ['PageDown', 'Page down'], ['Mod+Home', 'Go to the first cell'], ['Mod+G', 'Go to…'], ['Mod+PageDown', 'Next sheet']]],
    ['Workbook', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+X', 'Cut'], ['Mod+V', 'Paste'], ['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+F', 'Find'], ['Mod+H', 'Replace'], ['Mod+Shift+L', 'Filter'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+P', 'Print'], ['Mod+Alt+P', 'Export PDF'], ['Shift+F11', 'New sheet']]],
  ];
  const label = k => (/^(Mod|Shift|Alt|Ctrl)\+/.test(k) && !k.includes('←') ? keyLabel(k.replace('Ctrl+', 'Ctrl+')) : k.replace('Shift+', isMac ? '⇧' : `${t('Shift')}+`).replace('Mod+', isMac ? '⌘' : `${t('Ctrl')}+`));
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', label(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Spreadsheet Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP_NAME),
      el('p', t('A spreadsheet editor that runs entirely in your browser. Workbooks are opened, calculated and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Reads and writes Excel, OpenDocument, CSV and JSON, with 200 functions, charts, conditional formatting and PDF export. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'grid', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      const f = await r.handle.getFile();
      return openFile(f, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name), { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

/** A tiny picture of the top-left of the first sheet, for the recent-files grid. */
async function makeThumb(doc, id) {
  try {
    const s = doc.sheets[0];
    const c = document.createElement('canvas');
    c.width = 160; c.height = 110;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 160, 110);
    const cw = 40, rh = 11;
    for (let r = 0; r < 10; r++) for (let cc = 0; cc < 4; cc++) {
      const cell = s.cells.get(key(r, cc));
      if (cell?.style?.fill) { g.fillStyle = cell.style.fill; g.fillRect(cc * cw, r * rh, cw, rh); }
      if (cell && (cell.raw != null || cell.formula != null)) {
        g.fillStyle = cell.style?.color || '#334155';
        g.font = `${cell.style?.b ? 'bold ' : ''}7px sans-serif`;
        g.fillText(formatRender(cell.value, cell.fmt).text.slice(0, 9), cc * cw + 2, r * rh + 8);
      }
    }
    g.strokeStyle = '#e2e8f0';
    for (let x = 0; x <= 160; x += cw) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, 110); g.stroke(); }
    for (let y = 0; y <= 110; y += rh) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(160, y + 0.5); g.stroke(); }
    await recent.setThumb(id, c.toDataURL('image/png'), null);
  } catch { /* ignore */ }
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('grid', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [formatBytes(r.size || 0), new Date(r.date).toLocaleDateString()].join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP_NAME), el('p', t('Spreadsheets with formulas, charts and templates. Everything happens on your computer; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved spreadsheets from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('grid', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('grid', 34) }),
      el('div.sd-title', t('Drop an Excel, ODS or CSV file here')),
      el('div.sd-sub', t('or')),
      el('button.btn.primary.lg', { onclick: openDialog }, t('Open a spreadsheet…')),
      el('div.sd-keys', keyLabel('Mod+O')),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your data never leaves this device.'), checkNote())),
    el('div.start-grid',
      card('filePlus', 'New blank spreadsheet', 'An empty workbook with live formulas', tools.newBlank),
      card('template', 'Start from a template', 'Budget, invoice, timesheet, loan, calendar and more', tools.templateGallery),
      card('open', 'Open Excel, ODS or CSV', '.xlsx, .xls, .ods, .csv and .tsv files', openDialog),
      card('convert', 'Convert format', 'XLSX ↔ ODS ↔ CSV ↔ JSON, or to PDF', () => tools.convertDialog()),
      card('broom', 'Clean & deduplicate CSV', 'Remove duplicates, trim spaces, split columns', () => tools.cleanDialog()),
      card('merge', 'Merge workbooks & CSVs', 'Combine files into sheets or one long table', () => tools.mergeDialog()),
      card('chartBar', 'Create chart from data', 'Bar, line and pie charts, export SVG or PNG', () => withDoc(() => tools.chartDialog())),
      card('sheetPdf', 'Export print-ready PDF', 'Orientation, fit to page, gridlines', () => withDoc(() => tools.pdfDialog()))),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop to open in a new tab'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isGridInput = n => n === viewer.editor || n === viewer.scroller;
const isTyping = n => n && (isGridInput(n) ? !!viewer.editing : (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)));

document.addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (e.target === viewer.fbInput || e.target === viewer.nameBox) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      p: () => printDoc(),
      f: () => state.active && tools.findReplaceDialog(false),
      h: () => state.active && tools.findReplaceDialog(true),
      g: () => state.active && tools.gotoDialog(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', 'g', 'f', 'h'].includes(k))) { e.preventDefault(); handled(); return; }
    if (!typing && state.active) {
      const gridKeys = {
        z: () => (e.shiftKey ? redo() : undo()), y: redo,
        b: () => toggle('b'), i: () => toggle('i'), u: () => toggle('u'),
        d: () => fillDir('down'), r: () => fillDir('right'),
        l: () => e.shiftKey && tools.toggleFilter(),
        ';': () => insertNow(e.shiftKey ? 'time' : 'date'), ':': () => insertNow('time'),
        '`': () => setView('formulas', !view().formulas),
        pagedown: () => cycleSheet(1), pageup: () => cycleSheet(-1),
        v: () => e.shiftKey && tools.pasteSpecialDialog(),
        n: () => tools.newBlank(),
        k: () => linkDialog(D()),
      }[k];
      if (gridKeys && (k !== 'v' || e.shiftKey) && (k !== 'n' || !isMac || true)) { e.preventDefault(); gridKeys(); return; }
    }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); tools.newBlank(); return; }
  if (mod && e.altKey && e.code === 'KeyB') { e.preventDefault(); toggleSidebar(); return; }
  if (mod && e.altKey && e.code === 'KeyI') { e.preventDefault(); toggleInspector(); return; }
  if (e.altKey && !mod && (e.key === '=' || e.code === 'Equal') && state.active && !typing) { e.preventDefault(); tools.autoSum('SUM'); return; }
  if (e.key === 'F11' && e.shiftKey && state.active) { e.preventDefault(); addSheet(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (e.key === 'F3' && e.shiftKey && state.active) { e.preventDefault(); tools.insertFunctionDialog(); return; }
  if (e.key === 'F2' && e.shiftKey && state.active && !typing) { e.preventDefault(); noteDialog(D()); return; }
  if (e.key === 'F9' && state.active) { e.preventDefault(); const d = D(); d.engine.rebuildAll(); d.emitChange({ structural: true }); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (e.key === '?' && !typing && !viewer.editing && (!state.active || e.target !== viewer.editor)) { showShortcuts(); return; }
  if (typing || !state.active) return;
  // Keys pressed while focus is on the toolbar or page body go to the grid
  if (e.target !== viewer.editor && !e.target.closest?.('.dialog, .menu, .inspector, .sidebar, .filter-pop')) {
    if (e.key.length === 1 && !mod && !e.altKey && !isMobile()) { viewer.focusGrid(); viewer.startEdit('enter', e.key); e.preventDefault(); return; }
    if (/^Arrow|^Page|^Home$|^End$|^Enter$|^Tab$|^F2$|^Delete$|^Backspace$/.test(e.key)) { viewer.focusGrid(); viewer.onKey(e); }
  }
});

// Clipboard events outside the grid editor (e.g. on phones, where focus sits on the grid)
document.addEventListener('copy', e => {
  if (!state.active || isTyping(e.target) || e.target === viewer.editor) return;
  if (e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  e.preventDefault();
  copySelection(false, e.clipboardData);
});
document.addEventListener('cut', e => {
  if (!state.active || isTyping(e.target) || e.target === viewer.editor) return;
  if (e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  e.preventDefault();
  copySelection(true, e.clipboardData);
});
document.addEventListener('paste', e => {
  if (!state.active || isTyping(e.target) || e.target === viewer.editor) return;
  if (e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  e.preventDefault();
  pasteText(e.clipboardData?.getData('text/plain'), e.clipboardData?.getData('text/html'));
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle });
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  if (!isMobile()) return;
  if (e.target.closest('.tpl-item, .sh-item, .nm-body, .chl-item')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.sheetStudio = { state, app, viewer, sidebar, inspector, openFile, save, saveAs, actions, tools, ops, WorkbookDoc, exportFile, copySelection, pasteText, undo, redo, DEFAULT_COL_W, colName, shiftFormula };

// The window itself never scrolls; focus moves into off-screen helpers must not shift the app.
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: Object.fromEntries(['xlsx', 'csv'].map(f => [f, () => { if (viewer.editing) viewer.commitEdit(0, 0); return tools.exportAs(state.active, f); }])),
  enabled: () => !!state.active,
  ownPrintKey: true,
  savePdf: () => tools.pdfDialog(),
  items: () => exportItems().filter(i => i.label !== 'PDF…'),
  pages: async () => {
    const d = D();
    const out = await tools.exportAs(d, 'pdf', { scope: 'sheet', range: { ...d.selection } });
    return { name: d.name, pdf: new Uint8Array(await out.blob.arrayBuffer()) };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({ active: () => state.active, tasks: { open: openFiles } });
{
  const id = new URLSearchParams(location.search).get('new');
  if (TEMPLATES.some(x => x.id === id)) tools.newFromTemplate(id);
}
