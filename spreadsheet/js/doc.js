// doc.js
// The document model. A WorkbookDoc holds sheets; a sheet holds cells in a
// Map keyed "r:c" with {raw, value, formula, fmt, style}, plus column widths,
// row heights, merges, frozen panes, conditional formatting, validation and charts.
// Every edit goes through doc.change(label, fn), which records a snapshot for
// undo. Cell objects are never changed in place (except their computed value),
// so a snapshot only has to copy the Maps.

import { Engine, colName, key, unkey, parseInput, shiftFormula, adjustForInsert, renameSheetRefs, rewriteRefs, valueText, isErr, FErr, MAX_ROWS, MAX_COLS, parseRange, rangeAddr, quoteSheet, tokenize, tableArea, renameTableRefs } from './formula.js';
import { render, isDateFormat } from './format.js';
import { LOC, typing, guessDecimal, toLocal, fromLocal, localText } from './locale.js';
import { t } from './i18n.js';
import { adjustKept, tableFormulas } from './keep.js';
import { refreshPivot, clonePivot, remapFields, newId } from './pivot.js';

let counter = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const DEFAULT_COL_W = 96, DEFAULT_ROW_H = 24;

export function newSheet(name, extra = {}) {
  return {
    id: uid('s'), name, cells: new Map(), colWidths: {}, rowHeights: {}, merges: [], frozen: { rows: 0, cols: 0 },
    conditionalRules: [], charts: [], validations: [], pivots: [], tables: [], filter: null, rowLevels: {}, colLevels: {}, keep: null, hiddenRows: {}, hiddenCols: {}, tabColor: null, showGrid: true,
    ...extra,
  };
}

function cloneSheet(s) {
  return {
    ...s, cells: new Map(s.cells), colWidths: { ...s.colWidths }, rowHeights: { ...s.rowHeights }, merges: s.merges.map(m => ({ ...m })),
    frozen: { ...s.frozen }, conditionalRules: structuredClone(s.conditionalRules), charts: structuredClone(s.charts),
    validations: structuredClone(s.validations), filter: s.filter ? structuredClone(s.filter) : null,
    pivots: s.pivots.map(clonePivot), tables: (s.tables || []).map(x => ({ ...x, cols: [...x.cols] })), rowLevels: { ...s.rowLevels }, colLevels: { ...s.colLevels },
    hiddenRows: { ...s.hiddenRows }, hiddenCols: { ...s.hiddenCols }, _ext: null, _filtered: null,
  };
}

const EMPTY_STYLE = {};
const isEmptyCell = c => !c || (c.raw == null && c.formula == null && !c.fmt && !c.note && !c.link && (!c.style || !Object.keys(c.style).length));

export class WorkbookDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.sheets = data.sheets?.length ? data.sheets : [newSheet('Sheet1')];
    this.names = data.names || {};
    this.book = data.book || null;   // what an Excel file holds besides its sheets, see keep.js
    this.activeSheetId = this.sheets[0].id;
    this.selection = { r1: 0, c1: 0, r2: 0, c2: 0 };
    this.activeCell = { r: 0, c: 0 };
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.version = 0;
    this.savedVersion = 0;
    this.fileHandle = null;
    this.recentId = null;
    this.format = data.format || 'xlsx';
    this.engine = new Engine(this);
    this.touched = null;
    this.structural = false;
    this.engine.rebuildAll();
    this.syncPivots(null, { fromFile: true });
    this.refilter();
    this.views = {}; // per sheet scroll position and selection
  }

  get sheet() { return this.sheets.find(s => s.id === this.activeSheetId) || this.sheets[0]; }
  sheetById(id) { return this.sheets.find(s => s.id === id); }
  sheetByName(n) { const l = n.toLowerCase(); return this.sheets.find(s => s.name.toLowerCase() === l); }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() {
    return { sheets: this.sheets.map(cloneSheet), names: structuredClone(this.names), book: this.book, activeSheetId: this.activeSheetId, selection: { ...this.selection }, activeCell: { ...this.activeCell } };
  }

  restore(s) {
    this.sheets = s.sheets.map(cloneSheet);
    this.names = structuredClone(s.names);
    this.book = s.book;
    if (this.sheetById(s.activeSheetId)) this.activeSheetId = s.activeSheetId;
    this.selection = { ...s.selection };
    this.activeCell = { ...s.activeCell };
    this.engine.rebuildAll();
    // RAND, NOW… have new values now, and pivots may read them
    if (this.engine.volatile.size && this.sheets.some(x => x.pivots.length)) this.syncPivots(null);
    this.refilter();
  }

  /** Run fn as one undoable step called `label`. */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    this.touched = [];
    this.structural = false;
    let res;
    try { res = fn(); this.syncTables(before); }
    finally {
      const touched = this.touched;
      this.touched = null;
      let dirty = null;
      if (this.structural) this.engine.rebuildAll();
      else if (touched.length) dirty = this.engine.recalc(touched);
      if (this.sheets.some(s => s.pivots.length)) { if (this.syncPivots(this.structural ? null : { touched, dirty })) detail = { ...detail, pivotLocked: true }; }
      let hidden = false;
      for (const s of this.sheets) if (s.filter || s._filtered) { const was = JSON.stringify(s._filtered); this.applyFilter(s); hidden ||= was !== JSON.stringify(s._filtered); }
      // SUBTOTAL counts only the rows a filter leaves
      if (hidden && this.engine.volatile.size) this.engine.recalc([]);
    }
    this.undoStack.push({ label, snap: before });
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    // The saved state was on the redo branch that this edit just discarded: it can't come back.
    if (this.savedVersion > this.version) this.savedVersion = -1;
    this.version++;
    this.dirty = this.version !== this.savedVersion;
    this.emitChange({ label, ...detail });
    return res;
  }

  // ─── Tables (Excel's "Format as table") ─────────────────────────────────────
  // { name, r1, c1, r2, c2, header, totals, cols }: cols are the names in the header row. Formulas use them.

  /** Every formula in the workbook through fn(formula, cell's sheet, r, c). */
  eachFormula(fn, sheets = this.sheets) {
    for (const s of sheets) for (const tb of s.tables || []) tableFormulas(tb, f => fn(f, s, tb.r1 + (tb.header ? 1 : 0), tb.c1));
    for (const s of sheets) for (const [k, cell] of s.cells) {
      if (cell.formula == null) continue;
      const [r, c] = unkey(k), f = fn(cell.formula, s, r, c);
      if (f !== cell.formula) { s.cells.set(k, { ...cell, formula: f, raw: `=${f}` }); this.touched?.push({ sheet: s, r, c }); }
    }
  }
  /** The ranges that lists and other input rules take their values from, through fn(formula, own sheet's name). */
  fixValidations(fn, sheets = this.sheets) {
    for (const s of sheets) s.validations = s.validations.map(v => {
      if (!v.source && !v.xl) return v;
      return { ...v, ...(v.source ? { source: fn(v.source, s.name) } : {}), ...(v.xl ? { xl: { ...v.xl, f1: v.xl.f1 && fn(v.xl.f1, s.name), f2: v.xl.f2 && fn(v.xl.f2, s.name) } } : {}) };
    });
  }
  tableAt(r, c, sheet = this.sheet) { return (sheet.tables || []).find(x => r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2) || null; }
  uniqueTableName(base) {
    const taken = new Set([...Object.keys(this.names), ...this.sheets.flatMap(s => (s.tables || []).map(x => x.name.toUpperCase()))]);
    let name = base, n = 2;
    while (taken.has(name.toUpperCase())) name = `${base}_${n++}`;
    return name;
  }

  /** After an edit: names of columns follow the header row, and a table grows when someone writes right below it. */
  syncTables(before) {
    if (!this.sheets.some(s => s.tables?.length)) return;
    const touched = [...this.touched];
    for (const s of this.sheets) for (const tb of s.tables || []) {
      if (!this.structural && !touched.some(x => x.sheet === s && x.c >= tb.c1 && x.c <= tb.c2 && (x.r === tb.r1 || x.r > tb.r2))) continue;
      const was = before.sheets.find(x => x.id === s.id);
      while (!tb.totals && was && !this.structural) {
        const r = tb.r2 + 1, cols = Array.from({ length: tb.c2 - tb.c1 + 1 }, (_, i) => tb.c1 + i);
        const typed = cols.some(c => touched.some(x => x.sheet === s && x.r === r && x.c === c) && !isEmptyCell(s.cells.get(key(r, c))) && s.cells.get(key(r, c)).raw != null);
        if (!typed || cols.some(c => was.cells.get(key(r, c))?.raw != null) || s.tables.some(o => o !== tb && r >= o.r1 && r <= o.r2 && o.c1 <= tb.c2 && o.c2 >= tb.c1)) break;
        tb.r2 = r;
        this.grown = true;
      }
      if (!tb.header) continue;
      const map = {}, seen = new Set();
      tb.cols.forEach((old, i) => {
        const c = tb.c1 + i, cell = s.cells.get(key(tb.r1, c));
        let base = cell && cell.value != null && cell.value !== '' ? String(typeof cell.value === 'string' ? cell.value : this.display(tb.r1, c, s).text) : '', name = base || old, n = 2;
        while (seen.has(name.toLowerCase())) name = `${base || old}${n++}`;
        seen.add(name.toLowerCase());
        if (name !== base) this.setCell(tb.r1, c, { raw: name, value: name, formula: null }, s);
        if (name !== old) { map[old.toLowerCase()] = name; tb.cols[i] = name; }
      });
      if (Object.keys(map).length) this.eachFormula((f, sh, r, c) => renameTableRefs(f, { cols: { [tb.name.toLowerCase()]: map }, own: sh === s && this.tableAt(r, c, s) === tb ? tb.name : null }));
    }
    if (this.grown) { this.grown = false; this.structural = true; }
  }

  /** The table becomes a plain range: its references turn into addresses. */
  dropTable(sheet, tb) {
    this.eachFormula((f, s, r, c) => {
      if (!/\[/.test(f) && !f.toLowerCase().includes(tb.name.toLowerCase())) return f;
      let toks;
      try { toks = tokenize(f); } catch { return f; }
      let out = '', last = 0;
      for (const tk of toks) {
        const hit = (tk.t === 'table' || tk.t === 'name') && (tk.v ? tk.v.toLowerCase() === tb.name.toLowerCase() : s === sheet && this.tableAt(r, c, s) === tb);
        if (!hit || (tk.t === 'name' && this.names[tk.v.toUpperCase()])) continue;
        const a = tableArea(this, tk.v, tk.spec, { sheet: s, r, c });
        out += f.slice(last, tk.s) + (typeof a === 'string' ? '#REF!' : (s === sheet ? '' : `${quoteSheet(sheet.name)}!`) + rangeAddr(a).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2'));
        last = tk.e;
      }
      return out + f.slice(last);
    });
    sheet.tables = sheet.tables.filter(x => x !== tb);
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get undoLabel() { return this.undoStack.at(-1)?.label; }
  get redoLabel() { return this.redoStack.at(-1)?.label; }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version--;
    this.dirty = this.version !== this.savedVersion;
    this.emitChange({ undo: true });
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version++;
    this.dirty = this.version !== this.savedVersion;
    this.emitChange({ redo: true });
    return step.label;
  }

  markSaved() { this.savedVersion = this.version; this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }
  destroy() { this.undoStack = []; this.redoStack = []; }

  // ─── Pivot tables ──────────────────────────────────────────────────────────

  /** The pivot table shown at a cell. */
  pivotAt(r, c, sheet = this.sheet) { return sheet.pivots.find(p => p.out && r >= p.out.r1 && r <= p.out.r2 && c >= p.out.c1 && c <= p.out.c2) || null; }
  pivotById(id) { for (const sheet of this.sheets) { const pivot = sheet.pivots.find(p => p.id === id); if (pivot) return { sheet, pivot }; } return null; }

  /**
   * Refreshes the pivots whose source, definition or output changed.
   * changed: {touched, dirty} from an edit, or null for all of them.
   * Returns true when the edit had overwritten cells of a pivot (they are put back).
   */
  syncPivots(changed, { fromFile = false } = {}) {
    const outer = this.touched;
    let locked = false, list = changed;
    // A pivot can feed another one, so go round until nothing changes
    for (let round = 0; round < 6; round++) {
      const cells = list && [...list.touched.map(x => [typeof x.sheet === 'string' ? x.sheet : x.sheet.id, x.r, x.c]),
        ...[...(list.dirty || [])].map(id => { const i = id.indexOf('|'); return [id.slice(0, i), ...unkey(id.slice(i + 1))]; })];
      const hit = (sheetId, rg, below = 0) => !cells || cells.some(([s, r, c]) => s === sheetId && r >= rg.r1 && r <= rg.r2 + below && c >= rg.c1 && c <= rg.c2);
      this.touched = [];
      for (const sheet of this.sheets) for (const p of sheet.pivots) {
        const src = this.sheetByName(p.src.sheet);
        const own = round === 0 && !!cells && !!p.out && hit(sheet.id, p.out);
        const fresh = p.dirty || p.error || (src && hit(src.id, p.src, p.auto ? 1 : 0)) || !src;
        if (cells ? !(own || fresh) : round > 0) continue;
        const before = own && !p.dirty ? this.pivotContent(sheet, p.out) : null;
        refreshPivot(this, sheet, p, { fromFile, harvest: own && !p.dirty });
        if (before !== null && !fresh && before !== this.pivotContent(sheet, p.out)) locked = true;
        delete p.dirty;
      }
      const touched = this.touched;
      if (!touched.length) break;
      list = { touched, dirty: this.engine.recalc(touched, { volatile: false }) };
    }
    this.touched = outer;
    return locked;
  }

  pivotContent(sheet, rg) {
    let s = '';
    for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) { const x = sheet.cells.get(key(r, c)); s += x ? `${x.formula ?? ''}\u0001${valueText(x.value)}\u0002` : '\u0002'; }
    return s;
  }

  uniquePivotName() {
    const used = new Set(this.sheets.flatMap(s => s.pivots.map(p => p.name.toLowerCase())));
    let n = 1;
    while (used.has(`pivottable${n}`)) n++;
    return `PivotTable${n}`;
  }

  /** Removes a pivot with everything it shows. */
  deletePivot(p, sheet) {
    sheet.pivots = sheet.pivots.filter(x => x !== p);
    if (p.out) this.clear(p.out, 'all', sheet);
    for (const s of this.sheets) for (const ch of s.charts) if (ch.pivot === p.id) delete ch.pivot;
  }

  // ─── Cells ─────────────────────────────────────────────────────────────────

  getCell(r, c, sheet = this.sheet) { return sheet.cells.get(key(r, c)); }
  value(r, c, sheet = this.sheet) { return sheet.cells.get(key(r, c))?.value ?? null; }

  /** Text shown in a cell, with its number format applied: {text, color}. */
  display(r, c, sheet = this.sheet) {
    const cell = sheet.cells.get(key(r, c));
    if (!cell) return { text: '' };
    if (cell.formula == null && cell.raw == null) return { text: '' };
    return render(cell.value, cell.fmt);
  }

  /** What the formula bar shows for a cell. */
  editText(r, c, sheet = this.sheet) {
    const cell = sheet.cells.get(key(r, c));
    if (!cell) return '';
    if (cell.formula != null) return `=${toLocal(cell.formula)}`;
    const v = cell.value;
    if (typeof v === 'number' && cell.fmt && isDateFormat(cell.fmt)) {
      const f = /h|s/.test(cell.fmt) && v % 1 ? (Math.floor(v) ? 'yyyy-mm-dd hh:mm:ss' : 'hh:mm:ss') : LOC.date;
      return render(v, f).text;
    }
    if (typeof v === 'number' && /%/.test(cell.fmt || '')) return `${localText(1.5, String(+(v * 100).toPrecision(12)))}%`;
    if (typeof v === 'string' && cell.raw?.startsWith("'")) return cell.raw;
    // Text that would turn into a number or date when typed again keeps its mark
    if (typeof v === 'string' && v && typeof parseInput(v, typing()).value !== 'string') return `'${v}`;
    return localText(v, valueText(v));
  }

  /** Replace a cell with patch merged in. Records the cell for recalculation. */
  setCell(r, c, patch, sheet = this.sheet) {
    const k = key(r, c);
    const old = sheet.cells.get(k);
    const cell = { raw: null, value: null, formula: null, fmt: null, style: EMPTY_STYLE, ...(old || {}), ...patch };
    if ('formula' in patch || 'value' in patch) { if (!patch.spill) delete cell.spill; if (patch.cached === undefined) delete cell.cached; }
    if (isEmptyCell(cell)) sheet.cells.delete(k); else sheet.cells.set(k, cell);
    this.touch(sheet, r, c);
    return cell;
  }

  touch(sheet, r, c) { this.touched?.push({ sheet, r, c }); }

  /** What the user typed into a cell, in the way their country writes numbers and formulas. */
  input(r, c, text, sheet = this.sheet, how = typing()) {
    if (typeof text === 'string' && text.startsWith('=') && text.length > 1) text = `=${fromLocal(text.slice(1))}`;
    return this.enter(r, c, text, sheet, how);
  }

  /** Same, for text in the English form ("1.5", "=SUM(A1,B1)"). */
  enter(r, c, text, sheet = this.sheet, how = undefined) {
    const p = parseInput(text, how);
    const old = sheet.cells.get(key(r, c));
    const patch = { raw: text === '' ? null : text, formula: p.formula ?? null, value: p.formula != null ? null : p.value };
    if (p.fmt && (!old?.fmt || old.fmt === 'General')) patch.fmt = p.fmt;
    if (p.text) patch.fmt = old?.fmt || null;
    return this.setCell(r, c, patch, sheet);
  }

  setValue(r, c, value, sheet = this.sheet) {
    if (typeof value === 'string' && value.startsWith('=')) return this.enter(r, c, value, sheet);
    return this.setCell(r, c, { raw: value === null || value === undefined ? null : valueText(value), value: value ?? null, formula: null }, sheet);
  }

  forRange(rg, fn, sheet = this.sheet) {
    const ext = this.usedRange(sheet);
    const r2 = Math.min(rg.r2, Math.max(rg.r1, ext.r2 + 1)), c2 = Math.min(rg.c2, Math.max(rg.c1, ext.c2 + 1));
    for (let r = rg.r1; r <= r2; r++) for (let c = rg.c1; c <= c2; c++) fn(r, c);
  }

  /** Last used row and column (data or formatting). */
  usedRange(sheet = this.sheet) {
    const ext = this.engine.extent(sheet.id);
    let r2 = ext.rows - 1, c2 = ext.cols - 1;
    if (!sheet.cells.size) { r2 = 0; c2 = 0; }
    return { r1: 0, c1: 0, r2, c2 };
  }

  /** Bounding box of cells that hold data (no formatting-only cells). */
  dataRange(sheet = this.sheet) {
    let r2 = -1, c2 = -1, r1 = Infinity, c1 = Infinity;
    for (const [k, cell] of sheet.cells) {
      if (cell.raw == null && cell.formula == null) continue;
      const [r, c] = unkey(k);
      if (r > r2) r2 = r; if (c > c2) c2 = c; if (r < r1) r1 = r; if (c < c1) c1 = c;
    }
    return r2 < 0 ? null : { r1, c1, r2, c2 };
  }

  // ─── Formatting ────────────────────────────────────────────────────────────

  applyStyle(rg, patch, sheet = this.sheet) {
    this.eachCellIn(rg, (r, c) => {
      const old = sheet.cells.get(key(r, c));
      const style = { ...(old?.style || {}) };
      for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined || v === false) delete style[k]; else style[k] = v; }
      this.setCell(r, c, { style }, sheet);
    }, sheet);
  }

  setFormat(rg, fmt, sheet = this.sheet) {
    this.eachCellIn(rg, (r, c) => this.setCell(r, c, { fmt: fmt === 'General' ? null : fmt }, sheet), sheet);
  }

  /** Visits every cell of a range; whole rows/columns are limited to the used area. */
  eachCellIn(rg, fn, sheet = this.sheet) {
    const used = this.usedRange(sheet);
    const r2 = rg.r2 >= MAX_ROWS - 1 ? Math.max(rg.r1, used.r2) : rg.r2;
    const c2 = rg.c2 >= MAX_COLS - 1 ? Math.max(rg.c1, used.c2) : rg.c2;
    if ((r2 - rg.r1 + 1) * (c2 - rg.c1 + 1) > 2_000_000) throw new Error('Range too large');
    for (let r = rg.r1; r <= r2; r++) for (let c = rg.c1; c <= c2; c++) fn(r, c);
  }

  /** what: 'all' | 'content' | 'format' */
  clear(rg, what = 'content', sheet = this.sheet) {
    // Emptying a whole pivot table removes it, as in Excel
    if (what !== 'format') for (const p of sheet.pivots.filter(x => x.out && contains(rg, x.out))) this.deletePivot(p, sheet);
    const keys = [...sheet.cells.keys()];
    for (const k of keys) {
      const [r, c] = unkey(k);
      if (r < rg.r1 || r > rg.r2 || c < rg.c1 || c > rg.c2) continue;
      if (what === 'all') { sheet.cells.delete(k); this.touch(sheet, r, c); }
      else if (what === 'content') this.setCell(r, c, { raw: null, value: null, formula: null }, sheet);
      else this.setCell(r, c, { fmt: null, style: EMPTY_STYLE }, sheet);
    }
    if (what !== 'content') {
      sheet.conditionalRules = sheet.conditionalRules.filter(cf => !contains(rg, cf.range));
      sheet.merges = sheet.merges.filter(m => !overlaps(rg, m));
    }
  }

  // ─── Merges ────────────────────────────────────────────────────────────────

  mergeAt(r, c, sheet = this.sheet) { return sheet.merges.find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) || null; }

  merge(rg, sheet = this.sheet) {
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) return;
    sheet.merges = sheet.merges.filter(m => !overlaps(rg, m));
    sheet.merges.push({ r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 });
    // Keep the top-left value, as Excel does
    for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) {
      if (r === rg.r1 && c === rg.c1) continue;
      if (sheet.cells.has(key(r, c))) this.setCell(r, c, { raw: null, value: null, formula: null }, sheet);
    }
    const first = sheet.cells.get(key(rg.r1, rg.c1));
    if (!first?.style?.align) this.applyStyle({ r1: rg.r1, c1: rg.c1, r2: rg.r1, c2: rg.c1 }, { align: 'center' }, sheet);
  }

  unmerge(rg, sheet = this.sheet) { sheet.merges = sheet.merges.filter(m => !overlaps(rg, m)); }

  /** Grows a range so it doesn't cut through merged cells. */
  expandToMerges(rg, sheet = this.sheet) {
    let out = { ...rg }, grew = true;
    while (grew) {
      grew = false;
      for (const m of sheet.merges) {
        if (!overlaps(out, m)) continue;
        const n = { r1: Math.min(out.r1, m.r1), c1: Math.min(out.c1, m.c1), r2: Math.max(out.r2, m.r2), c2: Math.max(out.c2, m.c2) };
        if (n.r1 !== out.r1 || n.c1 !== out.c1 || n.r2 !== out.r2 || n.c2 !== out.c2) { out = n; grew = true; }
      }
    }
    return out;
  }

  // ─── Rows & columns ────────────────────────────────────────────────────────

  /** axis 'row' | 'col'; count > 0 inserts before `at`, < 0 deletes -count from `at`. */
  shift(axis, at, count, sheet = this.sheet) {
    this.structural = true;
    const isRow = axis === 'row', gone = i => count < 0 && i >= at && i < at - count;
    for (const tb of [...sheet.tables]) {
      const left = (a, b) => { let n = 0; for (let i = a; i <= b; i++) if (!gone(i)) n++; return n; };
      if (isRow ? (tb.header && gone(tb.r1)) || !left(tb.r1 + (tb.header ? 1 : 0), tb.r2 - (tb.totals ? 1 : 0)) : !left(tb.c1, tb.c2)) this.dropTable(sheet, tb);
      else if (isRow && tb.totals && gone(tb.r2)) tb.totals = false;
    }
    // Charts and pictures behind this row or column move along
    const size = i => (isRow ? (sheet.hiddenRows[i] ? 0 : sheet.rowHeights[i] ?? DEFAULT_ROW_H) : (sheet.hiddenCols[i] ? 0 : sheet.colWidths[i] ?? DEFAULT_COL_W));
    const edge = i => { let p = 0; const map = isRow ? [sheet.rowHeights, sheet.hiddenRows] : [sheet.colWidths, sheet.hiddenCols]; for (const k of new Set(map.flatMap(m => Object.keys(m)))) if (+k < i) p += size(+k) - (isRow ? DEFAULT_ROW_H : DEFAULT_COL_W); return p + i * (isRow ? DEFAULT_ROW_H : DEFAULT_COL_W); };
    const from = edge(at), to = count < 0 ? edge(at - count) : 0, axisKey = isRow ? 'y' : 'x';
    for (const ch of sheet.charts) {
      if (count > 0) { if (ch[axisKey] >= from && at > 0) ch[axisKey] += count * (isRow ? DEFAULT_ROW_H : DEFAULT_COL_W); }
      else if (ch[axisKey] >= to) ch[axisKey] -= to - from;
      else if (ch[axisKey] > from) ch[axisKey] = from;
    }
    const moved = new Map();
    for (const [k, cell] of sheet.cells) {
      let [r, c] = unkey(k);
      const i = isRow ? r : c;
      if (count < 0 && i >= at && i < at - count) continue;
      const ni = i >= at ? i + count : i;
      if (ni < 0) continue;
      if (isRow) r = ni; else c = ni;
      moved.set(key(r, c), cell);
    }
    sheet.cells = moved;
    // Formulas everywhere that point at this sheet
    for (const s of this.sheets) {
      for (const [k, cell] of s.cells) {
        if (cell.formula == null) continue;
        const f = adjustForInsert(cell.formula, s.name, sheet.name, axis, at, count);
        if (f !== cell.formula) s.cells.set(k, { ...cell, formula: f, raw: `=${f}` });
      }
    }
    const shiftMap = obj => {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        const i = +k;
        if (count < 0 && i >= at && i < at - count) continue;
        out[i >= at ? i + count : i] = v;
      }
      return out;
    };
    if (isRow) { sheet.rowLevels = shiftMap(sheet.rowLevels); sheet.rowHeights = shiftMap(sheet.rowHeights); sheet.hiddenRows = shiftMap(sheet.hiddenRows); }
    else { sheet.colLevels = shiftMap(sheet.colLevels); sheet.colWidths = shiftMap(sheet.colWidths); sheet.hiddenCols = shiftMap(sheet.hiddenCols); }
    const moveRange = rg => {
      const a = isRow ? 'r1' : 'c1', b = isRow ? 'r2' : 'c2';
      const out = { ...rg };
      if (count > 0) { if (rg[a] >= at) out[a] += count; if (rg[b] >= at) out[b] += count; return out; }
      const del = -count, end = at + del - 1;
      if (rg[a] >= at && rg[b] <= end) return null;
      out[a] = rg[a] < at ? rg[a] : rg[a] > end ? rg[a] - del : at;
      out[b] = rg[b] < at ? rg[b] : rg[b] > end ? rg[b] - del : at - 1;
      if (out[b] < out[a]) return null;
      return out;
    };
    sheet.merges = sheet.merges.map(moveRange).filter(m => m && (m.r1 !== m.r2 || m.c1 !== m.c2));
    sheet.conditionalRules = sheet.conditionalRules.map(cf => { const rg = moveRange(cf.range); return rg ? { ...cf, range: rg, ...(cf.type === 'formula' ? { a: `=${adjustForInsert(String(cf.a).replace(/^=/, ''), sheet.name, sheet.name, axis, at, count)}` } : {}) } : null; }).filter(Boolean);
    sheet.tables = sheet.tables.map(tb => {
      const rg = moveRange(tb), cols = [...tb.cols];
      if (!isRow && count < 0) return { ...tb, ...rg, cols: cols.filter((_, i) => !gone(tb.c1 + i)) };
      if (!isRow && at > tb.c1 && at <= tb.c2) {
        const taken = new Set(cols.map(c => c.toLowerCase())), add = [];
        for (let n = 1; add.length < count; n++) { const name = t('Column {n}', { n }); if (!taken.has(name.toLowerCase())) add.push(name); }
        cols.splice(at - tb.c1, 0, ...add);
        if (tb.header) add.forEach((name, i) => sheet.cells.set(key(tb.r1, at + i), { ...(sheet.cells.get(key(tb.r1, at + i)) || { fmt: null, style: {} }), raw: name, value: name, formula: null }));
      }
      return { ...tb, ...rg, cols };
    });
    sheet.validations = sheet.validations.map(v => { const rg = moveRange(v.range); return rg ? { ...v, range: rg } : null; }).filter(Boolean);
    this.fixValidations((f, own) => adjustForInsert(f, own, sheet.name, axis, at, count));
    for (const [k, n] of Object.entries(this.names || {})) {
      if (n.sheet !== sheet.name) continue;
      const rg = moveRange(n);
      if (rg) this.names[k] = rg; else delete this.names[k];
    }
    // Pivot tables: the place they are shown at and the source they read
    sheet.pivots = sheet.pivots.filter(p => {
      const rg = p.out ? moveRange(p.out) : { r1: p.at.r, c1: p.at.c };
      if (!rg) return false;
      if (p.out) p.out = rg;
      p.at = { r: rg.r1, c: rg.c1 };
      return true;
    });
    for (const s of this.sheets) for (const p of s.pivots) {
      if (p.src.sheet.toLowerCase() !== sheet.name.toLowerCase()) continue;
      const old = p.src, rg = moveRange(old);
      if (!rg || (isRow && count < 0 && old.r1 >= at && old.r1 < at - count)) { p.src = { ...old, sheet: '' }; continue; }
      p.src = { ...rg, sheet: old.sheet };
      if (!isRow) remapFields(p, f => {
        const c = old.c1 + f;
        if (count < 0 && c >= at && c < at - count) return null;
        return (c >= at ? c + count : c) - rg.c1;
      });
    }
    if (sheet.filter) { const rg = moveRange(sheet.filter); sheet.filter = rg ? { ...sheet.filter, ...rg, ...(isRow ? {} : { cols: shiftMap(sheet.filter.cols || {}) }) } : null; }
    for (const s of this.sheets) for (const ch of s.charts) {
      const bang = (ch.range || '').lastIndexOf('!'), on = bang > 0 ? ch.range.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'") : s.name;
      if (ch.type === 'object' || on !== sheet.name) continue;
      for (const k of ['range', 'values']) {
        const rg = typeof ch[k] === 'string' && parseRange(ch[k].replace(/^.*!/, '').replace(/\$/g, '')), m = rg && moveRange(rg);
        if (m) ch[k] = (ch[k].includes('!') ? ch[k].slice(0, ch[k].lastIndexOf('!') + 1) : '') + rangeAddr(m);
      }
    }
    adjustKept(this, (f, own) => adjustForInsert(f, own, sheet.name, axis, at, count), (rg, s) => (s === sheet ? moveRange(rg) : rg));
    const fz = isRow ? 'rows' : 'cols';
    if (sheet.frozen[fz] > at) sheet.frozen[fz] = Math.max(at, sheet.frozen[fz] + count);
  }

  // ─── Sheets ────────────────────────────────────────────────────────────────

  uniqueSheetName(base) {
    let name = base, n = 2;
    while (this.sheetByName(name)) name = `${base} ${n++}`;
    return name;
  }

  addSheet(name, at = this.sheets.length) {
    const s = newSheet(this.uniqueSheetName(name));
    this.sheets.splice(at, 0, s);
    this.structural = true;
    return s;
  }

  renameSheet(sheet, name) {
    const old = sheet.name;
    if (old === name) return;
    sheet.name = name;
    for (const s of this.sheets) for (const [k, cell] of s.cells) {
      if (cell.formula == null) continue;
      const f = renameSheetRefs(cell.formula, old, name);
      if (f !== cell.formula) s.cells.set(k, { ...cell, formula: f, raw: `=${f}` });
    }
    for (const s of this.sheets) for (const ch of s.charts) if (ch.range?.startsWith(`${quoteSheet(old)}!`)) ch.range = `${quoteSheet(name)}!${ch.range.slice(ch.range.lastIndexOf('!') + 1)}`;
    for (const s of this.sheets) for (const p of s.pivots) if (p.src.sheet.toLowerCase() === old.toLowerCase()) p.src.sheet = name;
    for (const n of Object.values(this.names)) if (n.sheet === old) n.sheet = name;
    this.fixValidations(f => renameSheetRefs(f, old, name));
    adjustKept(this, f => renameSheetRefs(f, old, name));
    this.structural = true;
  }

  deleteSheet(sheet) {
    if (this.sheets.length < 2) return false;
    const i = this.sheets.indexOf(sheet);
    const lost = new Set(sheet.tables.map(x => x.name.toLowerCase()));
    if (lost.size) this.eachFormula(f => {
      let toks;
      try { toks = tokenize(f); } catch { return f; }
      for (const tk of toks.reverse()) if ((tk.t === 'table' || tk.t === 'name') && lost.has(tk.v.toLowerCase())) f = `${f.slice(0, tk.s)}#REF!${f.slice(tk.e)}`;
      return f;
    }, this.sheets.filter(s => s !== sheet));
    this.sheets.splice(i, 1);
    if (this.activeSheetId === sheet.id) this.activeSheetId = this.sheets[Math.max(0, i - 1)].id;
    this.structural = true;
    return true;
  }

  duplicateSheet(sheet) {
    const copy = cloneSheet(sheet);
    copy.id = uid('s');
    copy.name = this.uniqueSheetName(`${sheet.name} (2)`);
    const twin = new Map();
    copy.pivots.forEach(p => { const id = newId('pv'); twin.set(p.id, id); p.id = id; p.name = ''; });
    copy.charts = copy.charts.map(ch => ({ ...ch, id: uid('c'), ...(ch.pivot ? { pivot: twin.get(ch.pivot) || ch.pivot } : {}) }));
    this.sheets.splice(this.sheets.indexOf(sheet) + 1, 0, copy);
    const names = {};
    for (const tb of copy.tables) { const was = tb.name; tb.name = this.uniqueTableName(was); names[was.toLowerCase()] = tb.name; }
    if (copy.tables.length) this.eachFormula(f => renameTableRefs(f, { names }), [copy]);
    this.fixValidations(f => renameSheetRefs(f, sheet.name, copy.name), [copy]);
    adjustKept(this, f => renameSheetRefs(f, sheet.name, copy.name), undefined, copy);
    for (const p of copy.pivots) p.name = this.uniquePivotName();
    this.structural = true;
    return copy;
  }

  moveSheet(sheet, to) {
    const i = this.sheets.indexOf(sheet);
    this.sheets.splice(i, 1);
    this.sheets.splice(Math.max(0, Math.min(to, this.sheets.length)), 0, sheet);
  }

  // ─── Copy, paste and fill ──────────────────────────────────────────────────

  /** A copy of a range: {rows, cols, cells: [[cell|null]], origin:{r,c}, sheetName}. */
  copyRange(rg, sheet = this.sheet) {
    const cells = [];
    for (let r = rg.r1; r <= rg.r2; r++) {
      const row = [];
      for (let c = rg.c1; c <= rg.c2; c++) { const cell = sheet.cells.get(key(r, c)); row.push(cell ? { ...cell } : null); }
      cells.push(row);
    }
    const merges = sheet.merges.filter(m => contains(rg, m)).map(m => ({ r1: m.r1 - rg.r1, c1: m.c1 - rg.c1, r2: m.r2 - rg.r1, c2: m.c2 - rg.c1 }));
    return { rows: rg.r2 - rg.r1 + 1, cols: rg.c2 - rg.c1 + 1, cells, origin: { r: rg.r1, c: rg.c1 }, sheetName: sheet.name, merges };
  }

  /** Paste a copy at (r, c); formulas move with the cells. what: 'all' | 'values' | 'formats'. Repeats to fill a larger target. */
  paste(clip, target, { what = 'all', sheet = this.sheet, transpose = false } = {}) {
    let rows = clip.rows, cols = clip.cols;
    if (transpose) [rows, cols] = [cols, rows];
    const tr = target.r2 - target.r1 + 1, tc = target.c2 - target.c1 + 1;
    const repR = tr > rows && tr % rows === 0 ? tr / rows : 1, repC = tc > cols && tc % cols === 0 ? tc / cols : 1;
    for (let rr = 0; rr < repR; rr++) for (let cc = 0; cc < repC; cc++) {
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        let src = transpose ? clip.cells[j][i] : clip.cells[i][j];
        const r = target.r1 + rr * rows + i, c = target.c1 + cc * cols + j;
        if (r >= MAX_ROWS || c >= MAX_COLS) continue;
        const anchor = src?.spill && what === 'all' ? src.spill.split('|')[1].split(':') : null;
        if (anchor && anchor[0] >= clip.origin.r && anchor[1] >= clip.origin.c) src = { ...src, value: null, raw: null, spill: undefined }; // its formula comes along and fills it again
        const srcR = clip.origin.r + (transpose ? j : i), srcC = clip.origin.c + (transpose ? i : j);
        if (!src) { if (what !== 'formats') this.setCell(r, c, { raw: null, value: null, formula: null }, sheet); if (what !== 'values') this.setCell(r, c, { fmt: null, style: EMPTY_STYLE }, sheet); continue; }
        const patch = {};
        if (what !== 'formats') {
          if (src.formula != null && what === 'all') {
            const f = shiftFormula(src.formula, r - srcR, c - srcC);
            Object.assign(patch, { formula: f, raw: `=${f}`, value: null });
          } else Object.assign(patch, { formula: null, value: src.value, raw: src.value == null ? null : valueText(src.value) });
        }
        if (what !== 'values' || src.formula != null) { patch.fmt = src.fmt; }
        if (what !== 'values') patch.style = src.style;
        if (what === 'all') { patch.note = src.note; patch.link = src.link; }
        this.setCell(r, c, patch, sheet);
      }
      if (!transpose) for (const m of clip.merges || []) this.merge({ r1: target.r1 + rr * rows + m.r1, c1: target.c1 + cc * cols + m.c1, r2: target.r1 + rr * rows + m.r2, c2: target.c1 + cc * cols + m.c2 }, sheet);
    }
    return { r1: target.r1, c1: target.c1, r2: target.r1 + rows * repR - 1, c2: target.c1 + cols * repC - 1 };
  }

  /**
   * Cells moved from `rg` by (dr, dc), maybe to another sheet: every formula, name and chart
   * that pointed at them follows, as in Excel.
   */
  moveRefs(rg, from, dr, dc, to = from) {
    const inside = (own, sheet, x) => (sheet == null ? own : sheet).toLowerCase() === from.name.toLowerCase() && contains(rg, x);
    for (const s of this.sheets) for (const [k, cell] of s.cells) {
      if (cell.formula == null) continue;
      const [r, c] = unkey(k);
      const wasFrom = s === to && r >= rg.r1 + dr && r <= rg.r2 + dr && c >= rg.c1 + dc && c <= rg.c2 + dc;
      const own = wasFrom ? from.name : s.name;
      const f = rewriteRefs(cell.formula, (tk, n) => {
        const x = n.k === 'ref' ? { r1: n.r, c1: n.c, r2: n.r, c2: n.c } : { r1: n.a.r, c1: n.a.c, r2: n.b.r, c2: n.b.c };
        const hit = inside(own, tk.sheet, x);
        const sheet = hit ? to.name : tk.sheet ?? own;
        const prefix = sheet.toLowerCase() === s.name.toLowerCase() && !(tk.sheet && !hit) ? '' : `${quoteSheet(sheet)}!`;
        if (!hit) return prefix && tk.sheet == null ? prefix + tk.ref : undefined;
        const at = p => `${p.ca ? '$' : ''}${colName(p.c + dc)}${p.ra ? '$' : ''}${p.r + dr + 1}`;
        return prefix + (n.k === 'ref' ? at(n) : `${at(n.a)}:${at(n.b)}`);
      });
      if (f !== cell.formula) this.setCell(r, c, { formula: f, raw: `=${f}`, value: null }, s);
    }
    const move = x => ({ ...x, r1: x.r1 + dr, r2: x.r2 + dr, c1: x.c1 + dc, c2: x.c2 + dc });
    for (const [k, n] of Object.entries(this.names)) if (inside(from.name, n.sheet, n)) this.names[k] = { ...move(n), sheet: to.name };
    const own = from.tables.filter(tb => contains(rg, tb));
    from.tables = from.tables.filter(tb => !own.includes(tb));
    to.tables = [...to.tables.filter(tb => !contains(move(rg), tb)), ...own.map(move)];
    if (to === from) {
      for (const list of ['conditionalRules', 'validations']) from[list] = from[list].map(x => (contains(rg, x.range) ? { ...x, range: move(x.range) } : x));
      for (const ch of from.charts) for (const k of ['range', 'values']) {
        const x = typeof ch[k] === 'string' && !ch[k].includes('!') && parseRange(ch[k].replace(/\$/g, ''));
        if (x && contains(rg, x)) ch[k] = rangeAddr(move(x));
      }
    }
    this.structural = true;
  }

  /** Paste plain text values (a 2-D array of strings), typed as if entered. */
  pasteValues(grid, at, sheet = this.sheet) {
    // A table from an English page keeps its decimal points, whatever the language here
    const how = { ...typing(), dec: guessDecimal(grid) };
    grid.forEach((row, i) => row.forEach((v, j) => this.input(at.r + i, at.c + j, v, sheet, how)));
    return { r1: at.r, c1: at.c, r2: at.r + grid.length - 1, c2: at.c + Math.max(...grid.map(r => r.length)) - 1 };
  }

  /** Fill handle: extend src into dest (which contains src), continuing series. */
  fill(src, dest, sheet = this.sheet) {
    const down = dest.r2 > src.r2, up = dest.r1 < src.r1, right = dest.c2 > src.c2, left = dest.c1 < src.c1;
    if (down || up) {
      for (let c = src.c1; c <= src.c2; c++) {
        const seq = [];
        for (let r = src.r1; r <= src.r2; r++) seq.push({ r, c, cell: sheet.cells.get(key(r, c)) });
        const targets = [];
        if (down) for (let r = src.r2 + 1; r <= dest.r2; r++) targets.push(r);
        else for (let r = src.r1 - 1; r >= dest.r1; r--) targets.push(r);
        this.fillSeries(seq, targets.map((r, k) => ({ r, c, k: down ? k + 1 : -(k + 1) })), 'row', sheet);
      }
    } else if (right || left) {
      for (let r = src.r1; r <= src.r2; r++) {
        const seq = [];
        for (let c = src.c1; c <= src.c2; c++) seq.push({ r, c, cell: sheet.cells.get(key(r, c)) });
        const targets = [];
        if (right) for (let c = src.c2 + 1; c <= dest.c2; c++) targets.push(c);
        else for (let c = src.c1 - 1; c >= dest.c1; c--) targets.push(c);
        this.fillSeries(seq, targets.map((c, k) => ({ r, c, k: right ? k + 1 : -(k + 1) })), 'col', sheet);
      }
    }
  }

  fillSeries(seq, targets, axis, sheet) {
    const n = seq.length;
    const series = detectSeries(seq.map(s => s.cell));
    for (const t of targets) {
      // k counts from the end of the source (forward) or the start (backward)
      const idx = t.k > 0 ? n - 1 + t.k : t.k;
      const srcPos = ((idx % n) + n) % n;
      const src = seq[srcPos];
      const cell = src.cell;
      if (!cell) { this.setCell(t.r, t.c, { raw: null, value: null, formula: null, fmt: null, style: EMPTY_STYLE }, sheet); continue; }
      const base = { fmt: cell.fmt, style: cell.style };
      if (cell.formula != null) {
        const f = shiftFormula(cell.formula, t.r - src.r, t.c - src.c);
        this.setCell(t.r, t.c, { ...base, formula: f, raw: `=${f}`, value: null }, sheet);
        continue;
      }
      const v = series ? series(idx, srcPos) : cell.value;
      this.setCell(t.r, t.c, { ...base, formula: null, value: v, raw: v == null ? null : valueText(v) }, sheet);
    }
  }

  // ─── Sort & filter ─────────────────────────────────────────────────────────

  /** Sorts the rows of a range by one or more keys [{c, desc}]. */
  sort(rg, keys, { header = false } = {}, sheet = this.sheet) {
    const r1 = rg.r1 + (header ? 1 : 0);
    if (r1 >= rg.r2 + 1) return;
    const rows = [];
    for (let r = r1; r <= rg.r2; r++) {
      const cells = [];
      for (let c = rg.c1; c <= rg.c2; c++) cells.push(sheet.cells.get(key(r, c)) || null);
      rows.push({ r, cells });
    }
    const cmp = (a, b) => {
      for (const { c, desc } of keys) {
        const va = a.cells[c - rg.c1]?.value ?? null, vb = b.cells[c - rg.c1]?.value ?? null;
        const x = sortCompare(va, vb);
        if (x) return desc && va !== null && vb !== null ? -x : x;
      }
      return a.r - b.r;
    };
    rows.sort(cmp);
    rows.forEach((row, i) => {
      const r = r1 + i;
      row.cells.forEach((cell, j) => {
        const c = rg.c1 + j;
        if (!cell) { sheet.cells.delete(key(r, c)); this.touch(sheet, r, c); return; }
        let patch = { ...cell };
        if (cell.formula != null && row.r !== r) { const f = shiftFormula(cell.formula, r - row.r, 0); patch = { ...patch, formula: f, raw: `=${f}` }; }
        sheet.cells.set(key(r, c), patch);
        this.touch(sheet, r, c);
      });
    });
    this.structural = true;
  }

  /** Filters again after the formulas were built, then the subtotals that leave out filtered rows. */
  refilter() {
    for (const s of this.sheets) { this.adoptFilter(s); this.applyFilter(s); }
    if (this.engine.volatile.size && this.sheets.some(s => s._filtered)) this.engine.recalc([]);
  }

  /** Works out which rows the auto filter hides. */
  /** A filter read from an Excel file becomes one of ours, if it hides only rows the file hides too. Else it stays as it is. */
  adoptFilter(sheet) {
    const f = sheet.filter, read = Object.entries(f?.cols || {}).filter(([, v]) => v.xl && (v.only || v.cond));
    if (!read.length) return;
    const was = f.cols;
    f.cols = { ...was };
    for (const [c, v] of read) {
      if (v.cond) { f.cols[c] = { hidden: [], cond: v.cond }; continue; }
      const only = new Set(v.only.map(x => x.toLowerCase()));
      f.cols[c] = { hidden: this.columnValues(+c, sheet).filter(x => !(x.text === '' ? v.blank : only.has(x.text.toLowerCase()) || only.has(String(x.value).toLowerCase()))).map(x => x.text), cond: null };
    }
    this.applyFilter(sheet);
    const rows = Object.keys(sheet._filtered || {});
    if (rows.every(r => sheet.hiddenRows[r])) { for (const r of rows) delete sheet.hiddenRows[r]; return; }
    f.cols = Object.fromEntries(Object.entries(was).map(([c, v]) => [c, { xl: v.xl }]));
  }
  /** Without a filter that is only kept, the rows it hid come back. */
  clearFilter(sheet, c = null) {
    const f = sheet.filter;
    if (!f) return;
    if (Object.entries(f.cols || {}).some(([k, v]) => v?.xl && (c === null || +k === c))) for (let r = f.r1 + 1; r <= f.r2; r++) delete sheet.hiddenRows[r];
    if (c !== null) { f.cols = { ...f.cols }; delete f.cols[c]; }
  }

  applyFilter(sheet) {
    const f = sheet.filter;
    sheet._filtered = null;
    if (!f) return;
    const hidden = {};
    const crit = Object.entries(f.cols || {}).filter(([, v]) => v && (v.hidden?.length || v.cond));
    if (!crit.length) return;
    for (let r = f.r1 + 1; r <= f.r2; r++) {
      for (const [c, v] of crit) {
        const cell = sheet.cells.get(key(r, +c));
        const text = cell ? this.display(r, +c, sheet).text : '';
        if (v.hidden?.includes(text)) { hidden[r] = true; break; }
        if (v.cond && !matchCond(cell?.value ?? null, text, v.cond)) { hidden[r] = true; break; }
      }
    }
    sheet._filtered = hidden;
  }

  isRowHidden(r, sheet = this.sheet) { return !!(sheet.hiddenRows[r] || sheet._filtered?.[r]); }
  isColHidden(c, sheet = this.sheet) { return !!sheet.hiddenCols[c]; }

  /** Unique display values of a column inside the filter range, with counts. */
  columnValues(c, sheet = this.sheet) {
    const f = sheet.filter;
    if (!f) return [];
    const map = new Map();
    for (let r = f.r1 + 1; r <= f.r2; r++) {
      const text = this.display(r, c, sheet).text;
      const v = sheet.cells.get(key(r, c))?.value ?? null;
      const e = map.get(text) || { text, value: v, n: 0 };
      e.n++;
      map.set(text, e);
    }
    return [...map.values()].sort((a, b) => sortCompare(a.value, b.value));
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function overlaps(a, b) { return a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1; }
export function contains(outer, inner) { return inner.r1 >= outer.r1 && inner.r2 <= outer.r2 && inner.c1 >= outer.c1 && inner.c2 <= outer.c2; }
export const norm = rg => ({ r1: Math.min(rg.r1, rg.r2), c1: Math.min(rg.c1, rg.c2), r2: Math.max(rg.r1, rg.r2), c2: Math.max(rg.c1, rg.c2) });

/** Sort order: numbers, then text (case-insensitive, natural), then logicals, errors, blanks last. */
export function sortCompare(a, b) {
  const rank = v => (v === null || v === '' ? 5 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return a - b;
  if (ra === 1) return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  if (ra === 2) return (a ? 1 : 0) - (b ? 1 : 0);
  return 0;
}

export function matchCond(value, text, cond) {
  const { op, a } = cond;
  const n = typeof value === 'number' ? value : parseFloat(text);
  switch (op) {
    case 'gt': return n > +a;
    case 'lt': return n < +a;
    case 'eq': return String(text).toLowerCase() === String(a).toLowerCase();
    case 'contains': return String(text).toLowerCase().includes(String(a).toLowerCase());
    case 'notEmpty': return text !== '';
    default: return true;
  }
}

const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS_EN = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const LISTS = [MONTHS_EN, MONTHS_EN.map(m => m.slice(0, 3)), DAYS_EN, DAYS_EN.map(d => d.slice(0, 3)),
  ...['de', 'fr', 'es', 'cs', 'pl'].flatMap(l => ['long', 'short'].flatMap(w => [
    Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(l, { month: w, timeZone: 'UTC' }).format(Date.UTC(2021, i, 1)).toLowerCase()),
    Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(l, { weekday: w, timeZone: 'UTC' }).format(Date.UTC(2021, 0, 4 + i)).toLowerCase())])),
  ['q1', 'q2', 'q3', 'q4']];

function matchCase(word, like) {
  if (like === like.toUpperCase()) return word.toUpperCase();
  if (like[0] === like[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}

/**
 * Looks at the source cells of a fill and returns (idx, srcPos) → value for a
 * continuing series, or null to repeat the cells as they are.
 */
export function detectSeries(cells) {
  const vals = cells.map(c => (c && c.formula == null ? c.value : undefined));
  if (vals.some(v => v === undefined || v === null)) return null;
  const n = vals.length;
  if (vals.every(v => typeof v === 'number')) {
    const isDate = cells.some(c => c.fmt && isDateFormat(c.fmt));
    if (n === 1) return isDate ? idx => vals[0] + idx : null;
    // Linear trend (least squares, as Excel's fill does)
    const xs = vals.map((_, i) => i), mx = (n - 1) / 2, my = vals.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0;
    xs.forEach(x => { sxy += (x - mx) * (vals[x] - my); sxx += (x - mx) ** 2; });
    const step = sxy / sxx, start = my - step * mx;
    return idx => +(start + step * idx).toPrecision(15);
  }
  if (vals.every(v => typeof v === 'string')) {
    // Month and weekday names
    for (const list of LISTS) {
      const ix = vals.map(v => list.indexOf(v.toLowerCase()));
      if (ix.every(i => i >= 0)) {
        const step = n > 1 ? ix[1] - ix[0] : 1;
        return idx => matchCase(list[(((ix[0] + step * idx) % list.length) + list.length) % list.length], vals[0]);
      }
    }
    // Text with a trailing number: "Item 1", "Q1 2024" (last number counts)
    const m = vals.map(v => /^(.*?)(\d+)(\D*)$/.exec(v));
    if (m.every(Boolean) && m.every(x => x[1] === m[0][1] && x[3] === m[0][3])) {
      const nums = m.map(x => +x[2]);
      const step = n > 1 ? nums[1] - nums[0] : 1;
      const pad = m[0][2].startsWith('0') ? m[0][2].length : 0;
      return idx => { const v = nums[0] + step * idx; return `${m[0][1]}${pad ? String(Math.max(0, v)).padStart(pad, '0') : v}${m[0][3]}`; };
    }
  }
  return null;
}

export { key, unkey, isErr, FErr, parseRange, rangeAddr };
