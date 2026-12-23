// pivot.js
// Pivot tables. A pivot is a definition stored on the sheet it is shown on:
//   {id, name, src: {sheet, r1,c1,r2,c2}, auto, at: {r,c},
//    rows, cols, filters: [{f, g, sort: {by, desc}}], values: [{id, f, agg, show, fmt, name}],
//    sel: {"f|g": {hide: [key]} | {only: [key]}}, opts, out, shape, over, error}
// f is the column's offset in the source range, g a date grouping (years,
// quarters, months) or null. compute() turns a definition into a grid of cells;
// refreshPivot() writes that grid into the sheet as ordinary values, so
// formulas, charts, printing and every export just work.

import { key, colName, addr, errOf, FErr, fromSerial, valueText, MAX_ROWS, MAX_COLS } from './formula.js';
import { render, isDateFormat } from './format.js';
import { t, LANG } from './i18n.js';

/** [id, name in menus, default caption]. The ids are the ones .xlsx files use. */
export const AGGS = [
  ['sum', 'Sum', 'Sum of {field}'], ['count', 'Count', 'Count of {field}'], ['average', 'Average', 'Average of {field}'],
  ['max', 'Max', 'Max of {field}'], ['min', 'Min', 'Min of {field}'], ['product', 'Product', 'Product of {field}'],
  ['countNums', 'Count numbers', 'Numbers in {field}'], ['stdDev', 'Standard deviation', 'Standard deviation of {field}'],
];
/** Read from Excel files and kept, but not offered in the menu. */
const MORE_AGGS = { stdDevp: 'Standard deviation of {field}', var: 'Variance of {field}', varp: 'Variance of {field}' };
export const SHOW_AS = [['normal', 'Plain value'], ['percentOfTotal', '% of grand total'], ['percentOfRow', '% of row total'], ['percentOfCol', '% of column total']];
export const GROUPS = [['years', 'Year'], ['quarters', 'Quarter'], ['months', 'Month']];
export const KNOWN_AGGS = new Set([...AGGS.map(a => a[0]), ...Object.keys(MORE_AGGS)]);

export const DEFAULT_OPTS = { layout: 'compact', subtotals: true, grandRow: true, grandCol: true };
const MAX_CELLS = 400000;

const HEAD = { b: true, fill: '#dcfce7' };
const LINE = { w: 1, c: '#86efac' };
const GRAND = { b: true, border: { t: { w: 1, c: '#16a34a' } } };
const SUB = { b: true, border: { t: LINE } };

export const fieldKey = x => `${x.f}|${x.g || ''}`;
let seq = 0;
export const newId = p => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newPivot(patch = {}) {
  return { id: newId('pv'), name: 'PivotTable1', src: null, auto: true, at: { r: 0, c: 0 }, rows: [], cols: [], filters: [], values: [], sel: {}, opts: { ...DEFAULT_OPTS }, out: null, shape: null, over: {}, error: null, ...patch };
}

export function clonePivot(p) {
  const ax = list => list.map(x => ({ ...x, ...(x.sort ? { sort: { ...x.sort } } : {}) }));
  return {
    ...p, src: { ...p.src }, at: { ...p.at }, rows: ax(p.rows), cols: ax(p.cols), filters: ax(p.filters), values: p.values.map(v => ({ ...v })),
    sel: structuredClone(p.sel), opts: { ...p.opts }, out: p.out ? { ...p.out } : null, over: { ...p.over },
  };
}

// ─── Source fields ────────────────────────────────────────────────────────────

const filled = c => !!c && (c.raw != null || c.formula != null) && c.value !== null && c.value !== '';

/** Follows the source down when rows were added right below it, but never into a pivot table standing there. */
export function growSource(doc, p) {
  const sheet = p.src && doc.sheetByName(p.src.sheet);
  if (!sheet || !p.auto) return;
  const rowHas = r => { for (let c = p.src.c1; c <= p.src.c2; c++) if (filled(sheet.cells.get(key(r, c)))) return true; return false; };
  const isPivot = r => sheet.pivots.some(({ out }) => out && r >= out.r1 && r <= out.r2 && out.c1 <= p.src.c2 && out.c2 >= p.src.c1);
  while (p.src.r2 + 1 < MAX_ROWS && rowHas(p.src.r2 + 1) && !isPivot(p.src.r2 + 1)) p.src.r2++;
}

/** True when nothing is typed directly below a range, so new rows there belong to it. */
export function openBelow(sheet, rg) {
  for (let c = rg.c1; c <= rg.c2; c++) if (filled(sheet.cells.get(key(rg.r2 + 1, c)))) return false;
  return true;
}

/** Column titles, made unique the way Excel does it (Sales, Sales2). */
export function fieldNames(doc, src) {
  const sheet = doc.sheetByName(src.sheet);
  const names = [], seen = new Set();
  for (let c = src.c1; c <= src.c2; c++) {
    const cell = sheet?.cells.get(key(src.r1, c));
    const base = (cell ? render(cell.value, cell.fmt).text : '').trim() || t('Column {col}', { col: colName(c) });
    let n = base, i = 2;
    while (seen.has(n.toLowerCase())) n = `${base}${i++}`;
    seen.add(n.toLowerCase());
    names.push(n);
  }
  return names;
}

/** One source column: values (blank = null), number format and what it holds. */
function readColumn(sheet, src, f) {
  const n = Math.max(0, src.r2 - src.r1), values = new Array(n);
  let fmt = null, nums = 0, dates = 0, other = 0, blank = 0;
  for (let i = 0; i < n; i++) {
    const cell = sheet.cells.get(key(src.r1 + 1 + i, src.c1 + f));
    let v = cell?.value ?? null;
    if (v === '') v = null;
    values[i] = v;
    if (v === null) blank++;
    else if (typeof v === 'number') { nums++; if (cell.fmt && isDateFormat(cell.fmt)) dates++; if (!fmt && cell.fmt) fmt = cell.fmt; }
    else other++;
  }
  const kind = nums && !other ? (dates === nums ? 'date' : 'number') : nums > other ? 'number' : 'text';
  return { f, values, fmt, kind, nums, other, blank, pure: !other };
}

/** Everything the panel and the suggestions need to know about the source columns. */
export function sourceFields(doc, src) {
  const sheet = doc.sheetByName(src.sheet);
  if (!sheet) return [];
  return fieldNames(doc, src).map((name, f) => {
    const col = readColumn(sheet, src, f);
    const distinct = new Set();
    for (const v of col.values) if (v !== null) distinct.add(itemKey(v));
    return { f, name, kind: col.kind, fmt: col.fmt, distinct: distinct.size, blank: col.blank, count: col.values.length, col };
  });
}

// ─── Items: the distinct values of a field ────────────────────────────────────

/** Text is compared without upper/lower case, as Excel does. */
export function itemKey(v) {
  if (v === null || v === undefined) return 'z';
  if (typeof v === 'number') return `n${v}`;
  if (typeof v === 'boolean') return `b${v ? 1 : 0}`;
  if (v instanceof FErr) return `e${v.code}`;
  return `s${String(v).toLowerCase()}`;
}

const monthNames = [...Array(12).keys()].map(m => new Intl.DateTimeFormat(LANG, { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, m, 15)));

function groupOf(v, g) {
  if (typeof v !== 'number' || v < 0) return null;
  const d = fromSerial(v);
  return g === 'years' ? d.y : g === 'quarters' ? Math.ceil(d.m / 3) : d.m;
}
export const groupLabel = (n, g) => (g === 'years' ? String(n) : g === 'quarters' ? t('Q{n}', { n }) : monthNames[n - 1]);

function makeItem(v, g, fmt) {
  if (g) {
    const n = groupOf(v, g);
    if (n !== null) return { key: `g${n}`, order: n, value: groupLabel(n, g), fmt: null };
  }
  if (v === null) return { key: 'z', order: null, value: t('(blank)'), fmt: null };
  return { key: itemKey(v), order: v, value: v, fmt: typeof v === 'number' ? fmt : null };
}
export const itemText = it => (typeof it.value === 'string' ? it.value : render(it.value, it.fmt).text);

/** Numbers, then text, logicals and errors; blanks always last. */
function cmpItems(a, b, desc) {
  const rank = v => (v === null ? 9 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const ra = rank(a.order), rb = rank(b.order);
  if (ra === 9 || rb === 9) return ra - rb;
  let x = ra - rb;
  if (!x) x = ra === 0 ? a.order - b.order : ra === 1 ? a.order.localeCompare(b.order, undefined, { numeric: true, sensitivity: 'base' }) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : ra === 2 ? a.order - b.order : 0;
  return desc ? -x : x;
}

/** All items of a field in the source, sorted by label, ignoring filters. */
export function fieldItems(doc, p, x, column = null) {
  const sheet = doc.sheetByName(p.src.sheet);
  if (!sheet) return [];
  const col = column || readColumn(sheet, p.src, x.f);
  const map = new Map();
  for (const v of col.values) {
    const it = makeItem(v, x.g, col.fmt);
    const e = map.get(it.key);
    if (e) e.n++; else map.set(it.key, { ...it, n: 1 });
  }
  return [...map.values()].sort((a, b) => cmpItems(a, b, !!x.sort?.desc && x.sort.by === 'label'));
}

export const isShown = (sel, k) => (!sel ? true : sel.only ? sel.only.includes(k) : !sel.hide?.includes(k));

// ─── Totals ───────────────────────────────────────────────────────────────────

const newAcc = () => ({ cnt: 0, n: 0, sum: 0, min: Infinity, max: -Infinity, prod: 1, mean: 0, m2: 0, err: null });
function addTo(a, v) {
  if (v === null) return;
  a.cnt++;
  if (v instanceof FErr) { a.err ||= v; return; }
  if (typeof v !== 'number') return;
  a.n++; a.sum += v; a.prod *= v;
  if (v < a.min) a.min = v;
  if (v > a.max) a.max = v;
  const d = v - a.mean;
  a.mean += d / a.n; a.m2 += d * (v - a.mean);
}
const clean = v => (Number.isFinite(v) ? +v.toPrecision(15) : errOf('#NUM!'));

function result(a, agg) {
  if (!a) return null;
  if (agg === 'count') return a.cnt;
  if (agg === 'countNums') return a.n;
  if (a.err) return a.err;
  if (!a.cnt) return null;
  if (agg === 'sum') return clean(a.sum);
  if (agg === 'average') return a.n ? clean(a.sum / a.n) : errOf('#DIV/0!');
  if (!a.n) return agg.startsWith('std') || agg.startsWith('var') ? errOf('#DIV/0!') : 0;
  if (agg === 'max') return a.max;
  if (agg === 'min') return a.min;
  if (agg === 'product') return clean(a.prod);
  const pop = agg.endsWith('p'), div = pop ? a.n : a.n - 1;
  if (div < 1) return errOf('#DIV/0!');
  const v = a.m2 / div;
  return clean(agg.startsWith('std') ? Math.sqrt(v) : v);
}

export function valueName(v, names) {
  if (v.name) return v.name;
  const pat = AGGS.find(a => a[0] === v.agg)?.[2] || MORE_AGGS[v.agg] || '{field}';
  return t(pat, { field: names[v.f] ?? '?' });
}
export function axisName(x, names) {
  const n = names[x.f] ?? '?';
  return x.g ? `${n} (${t(GROUPS.find(g => g[0] === x.g)[1])})` : n;
}

/** Number format of a value field. */
function valueFmt(v, col) {
  if (v.fmt) return v.fmt === 'General' ? null : v.fmt;
  if (v.show && v.show !== 'normal') return '0.00%';
  if (v.agg === 'count' || v.agg === 'countNums') return null;
  if (col?.fmt) return v.agg.startsWith('var') ? null : col.fmt;
  if (v.agg === 'average' || v.agg.startsWith('std') || v.agg.startsWith('var')) return '#,##0.00';
  return null;
}

// ─── Layout ───────────────────────────────────────────────────────────────────

/**
 * Works out the whole table. Returns {error} or
 * {h, w, cells: [{r, c, value, fmt, style, id, vi, row, col}], loc, lines, leaves, …}.
 * Cell positions are relative to the pivot's top-left corner.
 */
export function compute(doc, p) {
  const sheet = p.src && doc.sheetByName(p.src.sheet);
  if (!sheet) return { error: 'source' };
  const src = p.src, names = fieldNames(doc, src), nf = src.c2 - src.c1 + 1;
  const cols = new Map();
  const col = f => cols.get(f) || cols.set(f, readColumn(sheet, src, f)).get(f);
  const ok = x => x.f >= 0 && x.f < nf;
  const rows = p.rows.filter(ok), colsX = p.cols.filter(ok), filters = p.filters.filter(ok), values = p.values.filter(ok);
  const R = rows.length, C = colsX.length, V = values.length;
  const n = Math.max(0, src.r2 - src.r1);

  // Items per axis field
  const axes = [...rows, ...colsX, ...filters].map(x => {
    const cv = col(x.f).values, fmt = col(x.f).fmt, items = new Map(), of = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = cv[i], raw = x.g && typeof v === 'number' ? `g${groupOf(v, x.g)}` : itemKey(v);
      let it = items.get(raw);
      if (!it) { it = makeItem(v, x.g, fmt); items.set(raw, it); }
      of[i] = it;
    }
    const sel = p.sel[fieldKey(x)];
    for (const it of items.values()) it.shown = isShown(sel, it.key);
    return { x, of, sel, items };
  });
  const rowAx = axes.slice(0, R), colAx = axes.slice(R, R + C), filtered = axes.filter(a => a.sel);

  // Trees of row and column items; every record is added to all of its totals
  const node = (item, parent) => ({ item, parent, depth: parent ? parent.depth + 1 : 0, id: 0, kids: new Map(), path: parent ? (parent.path ? `${parent.path}\u0001${item.key}` : item.key) : '' });
  const rowRoot = node(null, null), colRoot = node(null, null);
  let ids = 1;
  const child = (par, it) => { let k = par.kids.get(it.key); if (!k) { k = node(it, par); k.id = ids++; par.kids.set(it.key, k); } return k; };
  const totals = new Map(); // row node → Map(col node → accumulators)
  const accs = (rn, cn) => {
    let m = totals.get(rn);
    if (!m) totals.set(rn, m = new Map());
    let a = m.get(cn);
    if (!a) m.set(cn, a = values.map(newAcc));
    return a;
  };
  const recs = [];
  const valCols = values.map(v => col(v.f).values);
  next: for (let i = 0; i < n; i++) {
    for (const a of filtered) if (!a.of[i].shown) continue next;
    const rp = [rowRoot], cp = [colRoot];
    for (const a of rowAx) rp.push(child(rp[rp.length - 1], a.of[i]));
    for (const a of colAx) cp.push(child(cp[cp.length - 1], a.of[i]));
    recs.push({ i, row: rp[R], col: cp[C] });
    for (const rn of rp) for (const cn of cp) {
      const a = accs(rn, cn);
      for (let k = 0; k < V; k++) addTo(a[k], valCols[k][i]);
    }
  }
  const agg = (rn, cn, k) => result(totals.get(rn)?.get(cn)?.[k], values[k].agg);
  const shown = (rn, cn, k) => {
    const v = agg(rn, cn, k), show = values[k].show;
    if (!show || show === 'normal' || typeof v !== 'number') return v;
    const base = show === 'percentOfRow' ? agg(rn, colRoot, k) : show === 'percentOfCol' ? agg(rowRoot, cn, k) : agg(rowRoot, colRoot, k);
    return typeof base !== 'number' ? null : base === 0 ? errOf('#DIV/0!') : clean(v / base);
  };
  const sorted = (nd, ax, byCol) => {
    const kids = [...nd.kids.values()], s = ax.x.sort;
    const k = s && s.by !== 'label' ? values.findIndex(v => v.id === s.by) : -1;
    if (k < 0) return kids.sort((a, b) => cmpItems(a.item, b.item, !!s?.desc));
    const val = new Map(kids.map(x => [x, byCol ? agg(rowRoot, x, k) : agg(x, colRoot, k)]));
    return kids.sort((a, b) => {
      const x = val.get(a), y = val.get(b), nx = typeof x === 'number', ny = typeof y === 'number';
      if (!nx || !ny) return ny - nx || cmpItems(a.item, b.item, false);
      return (s.desc ? y - x : x - y) || cmpItems(a.item, b.item, false);
    });
  };

  // Lines down the side and leaves across the top
  const o = { ...DEFAULT_OPTS, ...p.opts }, compact = o.layout !== 'tabular';
  const lines = [];
  const walkRows = nd => {
    for (const k of sorted(nd, rowAx[nd.depth], false)) {
      const last = k.depth === R;
      if (last) { lines.push({ t: 'item', node: k }); continue; }
      if (compact) lines.push({ t: 'head', node: k });
      walkRows(k);
      if (!compact && o.subtotals) lines.push({ t: 'sub', node: k });
    }
  };
  if (R) walkRows(rowRoot);
  if (!R) { if (V && recs.length) lines.push({ t: 'only', node: rowRoot }); } else if (o.grandRow && lines.length) lines.push({ t: 'grand', node: rowRoot });
  const tops = [];
  const walkCols = nd => {
    for (const k of sorted(nd, colAx[nd.depth], true)) {
      if (k.depth === C) { tops.push({ t: 'item', node: k }); continue; }
      walkCols(k);
      if (o.subtotals) tops.push({ t: 'sub', node: k });
    }
  };
  if (C) { walkCols(colRoot); if (o.grandCol && tops.length) tops.push({ t: 'grand', node: colRoot }); }
  else if (V) tops.push({ t: 'only', node: colRoot });
  const vis = V ? [...values.keys()] : [-1];
  const leaves = tops.flatMap(x => vis.map(vi => ({ ...x, vi })));

  const F = filters.length, top = F ? F + 1 : 0;
  const L = R ? (compact ? 1 : R) : C ? 1 : 0;
  const H = C ? 1 + C + (V > 1 ? 1 : 0) : 1;
  const w = Math.max(1, L + leaves.length, F ? 2 : 0), h = top + H + lines.length;
  if (w * h > MAX_CELLS || p.at.r + h > MAX_ROWS || p.at.c + w > MAX_COLS) return { error: 'big' };

  const cells = [];
  const put = (r, c, value, style, id, fmt = null, extra = null) => cells.push({ r, c, value, style, fmt, id, vi: -1, ...extra });
  const empty = !R && !C && !V && !F;
  if (empty) {
    put(0, 0, t('Choose fields in the panel to build the pivot table.'), { i: true, color: '#64748b' }, 'hint');
    return { h: 1, w: 1, cells, empty, names, rows, cols: colsX, filters, values, lines: [], leaves: [], recs, top: 0, H: 1, L: 0, axes, column: col };
  }
  // Report filters
  filters.forEach((x, i) => {
    const a = axes[R + C + i], all = [...a.items.values()], on = all.filter(it => it.shown);
    put(i, 0, axisName(x, names), { b: true }, `F${i}n`);
    const one = a.sel && on.length === 1 ? on[0] : null;
    put(i, 1, one ? one.value : on.length === all.length ? t('(All)') : t('(Multiple items)'), {}, `F${i}v`, one ? one.fmt : null, { filter: x });
  });
  // Header
  const vnames = values.map(v => valueName(v, names));
  const headRow = top + H - 1;
  for (let r = top; r <= headRow; r++) for (let c = 0; c < L + Math.max(leaves.length, L ? 0 : 1); c++) {
    let v = null, fmt = null, extra = null;
    if (c < L) {
      if (r === headRow && R) { v = compact ? rows.map(x => axisName(x, names)).join(' / ') : axisName(rows[c], names); extra = { axis: rows[compact ? 0 : c] }; }
      else if (r === top && c === 0 && C && V === 1) v = vnames[0];
    } else {
      const lf = leaves[c - L], d = r - top, prev = leaves[c - L - 1];
      if (!lf) { /* a pivot with report filters only */ }
      else if (!C) { v = lf.vi >= 0 ? vnames[lf.vi] : null; extra = { head: lf.vi }; }
      else if (d === 0) { if (c === L) { v = compact ? colsX.map(x => axisName(x, names)).join(' / ') : axisName(colsX[0], names); extra = { axis: colsX[0] }; } else if (!compact && c - L < C) { v = axisName(colsX[c - L], names); extra = { axis: colsX[c - L] }; } }
      else if (d <= C) {
        const at = lf.t === 'grand' ? 1 : lf.t === 'sub' ? lf.node.depth : 0;
        const first = !prev || prev.node !== lf.node || prev.t !== lf.t;
        if (lf.t === 'item') {
          let nd = lf.node; while (nd.depth > d) nd = nd.parent;
          let pn = prev && prev.t === 'item' ? prev.node : null; while (pn && pn.depth > d) pn = pn.parent;
          if (nd !== pn) { v = nd.item.value; fmt = nd.item.fmt; }
        } else if (first && d === at) v = lf.t === 'grand' ? t('Grand total') : t('{name} total', { name: itemText(lf.node.item) });
      } else { v = vnames[lf.vi]; extra = { head: lf.vi }; }
    }
    const style = c >= L && r > top - 1 && leaves[c - L]?.vi >= 0 ? { ...HEAD, align: 'right' } : HEAD;
    const lfId = c < L ? `L${c}` : leaves[c - L] ? `${leaves[c - L].t}${leaves[c - L].node.path}\u0002${values[leaves[c - L].vi]?.id ?? ''}` : 'x';
    put(r, c, v, C && r === top && c >= L ? HEAD : style, `H${r - top}\u0002${lfId}`, fmt, extra);
  }
  // Body
  const fmts = values.map(v => valueFmt(v, col(v.f)));
  let prevItem = null;
  lines.forEach((ln, i) => {
    const r = top + H + i, base = ln.t === 'grand' ? GRAND : ln.t === 'sub' ? SUB : ln.t === 'head' ? { b: true } : null;
    const rid = `${ln.t}${ln.node.path}`;
    for (let c = 0; c < L; c++) {
      let v = null, fmt = null, style = base || {}, extra = null;
      if (ln.t === 'grand') { if (!c) v = t('Grand total'); }
      else if (ln.t === 'only') { if (!c) v = V === 1 ? vnames[0] : t('Total'); style = { b: true }; }
      else if (compact) {
        ({ value: v, fmt } = ln.node.item);
        extra = { axis: rows[ln.node.depth - 1] };
        if (R > 1 && ln.node.depth > 1) style = { ...style, indent: ln.node.depth - 1 };
        if (typeof v === 'number') style = { ...style, align: 'left' };
      } else if (ln.t === 'sub') { if (c === ln.node.depth - 1) v = t('{name} total', { name: itemText(ln.node.item) }); }
      else {
        let nd = ln.node; while (nd.depth > c + 1) nd = nd.parent;
        let pn = prevItem; while (pn && pn.depth > c + 1) pn = pn.parent;
        if (nd !== pn) ({ value: v, fmt } = nd.item);
        if (typeof v === 'number') style = { ...style, align: 'left' };
        extra = { axis: rows[c] };
      }
      put(r, c, v, style, `${rid}\u0002L${c}`, fmt, extra);
    }
    if (ln.t === 'item') prevItem = ln.node; else if (ln.t === 'sub') prevItem = null;
    const blankHead = ln.t === 'head' && !o.subtotals;
    leaves.forEach((lf, j) => {
      if (lf.vi < 0) { if (base) put(r, L + j, null, base, `${rid}\u0002${lf.t}${lf.node.path}`); return; }
      const style = lf.t === 'grand' || lf.t === 'sub' ? { ...(base || {}), b: true } : base || {};
      put(r, L + j, blankHead ? null : shown(ln.node, lf.node, lf.vi), style, `${rid}\u0002${lf.t}${lf.node.path}\u0002${values[lf.vi].id}`, fmts[lf.vi], { vi: lf.vi, row: ln.node, col: lf.node });
    });
  });
  return { h, w, cells, empty, names, rows, cols: colsX, filters, values, vnames, fmts, lines, leaves, tops, recs, top, H, L, axes, rowAx, colAx, column: col, compact, opts: o };
}

/** Small, stable fingerprint of which cell sits where. */
function shapeOf(lay) {
  let a = 2166136261;
  const eat = s => { for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); } };
  eat(`${lay.h}x${lay.w}`);
  for (const c of lay.cells) eat(c.id);
  return a >>> 0;
}

const sameStyle = (a, b) => { const s = x => JSON.stringify(Object.entries(x || {}).sort((m, n) => (m[0] < n[0] ? -1 : 1))); return a === b || s(a) === s(b); };

// ─── Writing into the sheet ───────────────────────────────────────────────────

/**
 * Recomputes a pivot and writes it into its sheet. Changed cells go to
 * doc.touch(). Returns false (with p.error set) when it can't be shown.
 * harvest: the user just formatted cells of the pivot, so remember how they look.
 */
export function refreshPivot(doc, sheet, p, { harvest = false, fromFile = false } = {}) {
  growSource(doc, p);
  let lay = compute(doc, p);
  const fail = (code, at = null) => { p.error = { code, at }; return false; };
  if (lay.error) return fail(lay.error);
  const at = p.at, old = p.out;
  const inOld = (r, c) => old && r >= old.r1 && r <= old.r2 && c >= old.c1 && c <= old.c2;
  // Never write over other data
  const others = sheet.pivots.filter(x => x !== p && x.out);
  const srcHere = doc.sheetByName(p.src.sheet) === sheet ? p.src : null;
  const hitsRange = (rg, r, c) => rg && r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2;
  for (let r = at.r; r < at.r + lay.h; r++) for (let c = at.c; c < at.c + lay.w; c++) {
    if (hitsRange(srcHere, r, c) || others.some(x => hitsRange(x.out, r, c))) return fail('blocked', addr(r, c));
    if (!inOld(r, c) && filled(sheet.cells.get(key(r, c)))) return fail('blocked', addr(r, c));
  }
  // Formatting the user gave cells of this pivot is kept, by item rather than by position
  const shape = shapeOf(lay);
  const sameSpot = old && old.r1 === at.r && old.c1 === at.c && old.r2 - old.r1 + 1 === lay.h && old.c2 - old.c1 + 1 === lay.w;
  if (sameSpot && (fromFile || (harvest && p.shape === shape))) {
    const refit = new Set();
    for (const x of lay.cells) {
      const cell = sheet.cells.get(key(at.r + x.r, at.c + x.c));
      if (fromFile && !cell) continue;
      const st = cell?.style || {}, fmt = cell?.fmt || null;
      if (sameStyle(st, x.style)) delete p.over[x.id];
      else if (!fromFile || Object.keys(st).length) p.over[x.id] = st;
      if (x.vi >= 0 && x.value !== null && fmt !== x.fmt) {
        const v = p.values.find(y => y.id === lay.values[x.vi].id);
        if (!refit.has(v.id)) { v.fmt = fmt || 'General'; refit.add(v.id); }
      }
    }
    if (refit.size) lay = compute(doc, p);
  }
  const wanted = new Set();
  const widths = {};
  for (const x of lay.cells) {
    const r = at.r + x.r, c = at.c + x.c, k = key(r, c), style = p.over[x.id] || x.style;
    const prev = sheet.cells.get(k);
    wanted.add(k);
    if (x.value !== null) {
      const len = render(x.value, x.fmt).text.length * 7.2 + 20 + (style.b ? 6 : 0) + (style.indent || 0) * 10;
      if (len > (widths[c] || 0) && !(x.id === 'hint')) widths[c] = len;
    }
    const raw = x.value === null ? null : typeof x.value === 'string' && /^['=]/.test(x.value) ? `'${x.value}` : valueText(x.value);
    if (prev && prev.formula == null && prev.value === x.value && prev.raw === raw && (prev.fmt || null) === x.fmt && sameStyle(prev.style, style)) continue;
    if (x.value === null && !x.fmt && !Object.keys(style).length) { if (prev) { sheet.cells.delete(k); doc.touch(sheet, r, c); } continue; }
    sheet.cells.set(k, { raw, value: x.value, formula: null, fmt: x.fmt, style });
    doc.touch(sheet, r, c);
  }
  if (old) for (let r = old.r1; r <= old.r2; r++) for (let c = old.c1; c <= old.c2; c++) {
    const k = key(r, c);
    if (!wanted.has(k) && sheet.cells.delete(k)) doc.touch(sheet, r, c);
  }
  for (const [c, px] of Object.entries(widths)) {
    const want = Math.min(320, Math.round(px));
    if (want > (sheet.colWidths[c] ?? 96)) sheet.colWidths[c] = want;
  }
  const out = { r1: at.r, c1: at.c, r2: at.r + lay.h - 1, c2: at.c + lay.w - 1 };
  sheet.merges = sheet.merges.filter(m => m.r1 > out.r2 || m.r2 < out.r1 || m.c1 > out.c2 || m.c2 < out.c1);
  chartCache.delete(p);
  p.out = out; p.shape = shapeOf(lay); p.error = null;
  // Charts drawn from this pivot follow it
  for (const s of doc.sheets) for (const ch of s.charts) if (ch.pivot === p.id) ch.range = chartRange(sheet, s, p, lay);
  return true;
}

/** The part of a pivot a chart should show: labels, one header row and the items, no grand totals. */
export function chartRange(sheet, onSheet, p, lay) {
  const r1 = p.at.r + lay.top + lay.H - 1, grandR = lay.lines.at(-1)?.t === 'grand' ? 1 : 0;
  const grandC = lay.leaves.filter(x => x.t === 'grand').length;
  const r2 = p.at.r + lay.h - 1 - grandR, c1 = p.at.c + Math.max(0, lay.L - 1), c2 = Math.max(c1, p.at.c + lay.L + lay.leaves.length - 1 - grandC);
  const a = `${addr(r1, c1)}:${addr(Math.max(r1, r2), c2)}`;
  return sheet === onSheet ? a : `'${sheet.name.replace(/'/g, "''")}'!${a}`;
}

const chartCache = new WeakMap();

/** What a chart of a pivot draws: the innermost entries only, without subtotals and grand totals. */
export function pivotChartData(doc, p) {
  if (chartCache.has(p)) return chartCache.get(p);
  const lay = compute(doc, p);
  if (lay.error || !lay.values.length) return null;
  const at = new Map(lay.cells.map(x => [`${x.r}:${x.c}`, x.value]));
  const label = nd => { const out = []; for (; nd?.item; nd = nd.parent) out.unshift(itemText(nd.item)); return out.join(' · '); };
  const lines = lay.lines.map((ln, i) => ({ ...ln, i })).filter(x => x.t === 'item' || x.t === 'only').slice(0, 400);
  const leaves = lay.leaves.map((lf, j) => ({ ...lf, j })).filter(x => x.t === 'item' || x.t === 'only').slice(0, 400);
  const value = (ln, lf) => { const v = at.get(`${lay.top + lay.H + ln.i}:${lay.L + lf.j}`); return typeof v === 'number' ? v : null; };
  const leafName = lf => [label(lf.node), lf.t === 'only' || lay.values.length > 1 ? lay.vnames[lf.vi] : ''].filter(Boolean).join(' · ');
  const data = lay.rows.length
    ? { categories: lines.map(ln => label(ln.node)), series: leaves.slice(0, 60).map(lf => ({ name: leafName(lf), values: lines.map(ln => value(ln, lf)) })) }
    : { categories: leaves.map(leafName), series: lines.map(ln => ({ name: lay.vnames.join(', '), values: leaves.map(lf => value(ln, lf)) })) };
  Object.assign(data, { xs: null, fmt: lay.fmts[0] });
  chartCache.set(p, data);
  return data;
}

/** Source rows behind a cell of the pivot, as absolute row numbers (null when the cell isn't a value). */
export function recordsAt(doc, p, r, c) {
  const lay = compute(doc, p);
  if (lay.error) return null;
  const x = lay.cells.find(y => p.at.r + y.r === r && p.at.c + y.c === c);
  if (!x || x.vi < 0 || x.value === null) return null;
  const under = (nd, anc) => { while (nd && nd !== anc) nd = nd.parent; return !!nd; };
  return lay.recs.filter(q => under(q.row, x.row) && under(q.col, x.col)).map(q => p.src.r1 + 1 + q.i);
}

export function cellAt(doc, p, r, c) {
  const lay = compute(doc, p);
  return lay.error ? null : lay.cells.find(y => p.at.r + y.r === r && p.at.c + y.c === c) || null;
}

// ─── Changing the definition ──────────────────────────────────────────────────

export const ZONES = ['filters', 'cols', 'rows', 'values'];

/** Takes a field off the report (every use, or one place). */
export function removeField(p, zone, i) {
  const [x] = p[zone].splice(i, 1);
  if (!x) return;
  if (zone === 'values') { for (const a of [...p.rows, ...p.cols]) if (a.sort?.by === x.id) delete a.sort; return; }
  delete p.sel[fieldKey(x)];
}

/** Puts a source column in a zone. Labels live in one place at a time; values can repeat. */
export function addField(p, zone, fld, { g = null, at = null, agg = null } = {}) {
  if (zone === 'values') {
    const v = { id: newId('v'), f: fld.f, agg: agg || (fld.kind === 'number' ? 'sum' : 'count'), show: 'normal' };
    p.values.splice(at ?? p.values.length, 0, v);
    return v;
  }
  for (const z of ['filters', 'cols', 'rows']) {
    const had = p[z].findIndex(x => x.f === fld.f && (x.g || null) === g);
    if (had >= 0) { if (z === zone && at !== null && had < at) at--; p[z].splice(had, 1); }
    // Either every date on its own or date groups, not both
    p[z] = p[z].filter(x => x.f !== fld.f || !!x.g === !!g || (delete p.sel[fieldKey(x)], false));
  }
  const x = { f: fld.f, g };
  p[zone].splice(at ?? p[zone].length, 0, x);
  return x;
}

/** Years and months for long date columns, single dates for short ones. */
export function dateGroups(fld) {
  if (fld.kind !== 'date') return [null];
  const years = new Set(), months = new Set();
  for (const v of fld.col.values) if (typeof v === 'number') { const d = fromSerial(v); years.add(d.y); months.add(d.y * 12 + d.m); }
  if (fld.distinct <= 12 && months.size < 2) return [null];
  if (years.size > 1) return months.size > 1 && months.size <= 36 ? ['years', 'months'] : ['years'];
  return months.size > 1 ? ['months'] : [null];
}

/** Ticking a field: numbers are added up, everything else labels the rows. */
export function autoAdd(p, fld) {
  if (fld.kind === 'number') { addField(p, 'values', fld); return; }
  for (const g of dateGroups(fld)) addField(p, 'rows', fld, { g });
}

export const usesOf = (p, f) => ZONES.flatMap(z => p[z].map((x, i) => ({ zone: z, i, x })).filter(u => u.x.f === f));

/** Column inserted into or deleted from the source: field offsets move along. */
export function remapFields(p, map) {
  for (const z of ZONES) p[z] = p[z].map(x => ({ ...x, f: map(x.f) })).filter(x => x.f !== null);
  const sel = {};
  for (const [k, v] of Object.entries(p.sel)) { const [f, g] = k.split('|'), nf = map(+f); if (nf !== null) sel[`${nf}|${g}`] = v; }
  p.sel = sel;
  for (const a of [...p.rows, ...p.cols]) if (a.sort && a.sort.by !== 'label' && !p.values.some(v => v.id === a.sort.by)) delete a.sort;
}

// ─── Suggestions ──────────────────────────────────────────────────────────────

const MONEY = /amount|total|revenue|sales|turnover|cost|price|value|betrag|summe|umsatz|erlös|kosten|preis|wert|montant|ventes|chiffre|prix|coût|importe|ventas|precio|coste|částka|celkem|tržb|cena|náklad|kwota|suma|sprzeda|koszt|wartość/i;
const ID_LIKE = /(^|[^a-z])(id|no|nr|num|number|nummer|zip|plz|code|year|jahr|phone|tel)\.?$/i;

/** Up to five ready-made pivots for a table: [{title, def}]. */
export function suggest(fields) {
  const rows = fields[0]?.count || 0;
  if (!rows) return [];
  const nums = fields.filter(f => f.kind === 'number' && !ID_LIKE.test(f.name) && !(f.distinct === f.count && f.count > 5 && f.col.values.every((v, i, a) => !i || v === a[i - 1] + 1)));
  const isPct = f => /%/.test(f.fmt || '');
  const plain = nums.filter(f => !isPct(f));
  const main = plain.find(f => MONEY.test(f.name)) || plain.find(f => /[$€£¥]/.test(f.fmt || '')) || plain.at(-1) || nums[0] || null;
  const cats = fields.filter(f => f.kind === 'text' && f.distinct >= 2 && f.distinct <= Math.max(3, Math.min(40, rows * 0.7)));
  const date = fields.find(f => f.kind === 'date' && f.distinct > 1);
  const out = [];
  const add = (title, build) => { const p = { rows: [], cols: [], filters: [], values: [], sel: {} }; build(p); out.push({ title, def: p }); };
  const measure = p => (main ? addField(p, 'values', main, { agg: isPct(main) ? 'average' : 'sum' }) : addField(p, 'values', cats[0] || fields[0], { agg: 'count' }));
  const mName = main ? main.name : t('Count');
  const [a, b] = cats;
  if (a) add(t('{value} by {field}', { value: mName, field: a.name }), p => { const v = measure(p); addField(p, 'rows', a).sort = { by: v.id, desc: true }; });
  if (date) add(t('{value} over time', { value: mName }), p => { measure(p); for (const g of dateGroups(date)) addField(p, 'rows', date, { g }); });
  if (a && b) {
    const [side, top] = a.distinct >= b.distinct ? [a, b] : [b, a];
    if (top.distinct <= 12) add(t('{value} by {field} and {other}', { value: mName, field: side.name, other: top.name }), p => { measure(p); addField(p, 'rows', side); addField(p, 'cols', top); });
  }
  if (b) add(t('{value} by {field}', { value: mName, field: b.name }), p => { const v = measure(p); addField(p, 'rows', b).sort = { by: v.id, desc: true }; });
  // Counting skips empty cells, so rows are counted in a column that has none
  const full = [a, main, ...fields].find(f => f && !f.blank);
  if (a && main && full) add(t('Number of rows and average by {field}', { field: a.name }), p => { addField(p, 'rows', a); addField(p, 'values', full, { agg: 'count' }); addField(p, 'values', main, { agg: 'average' }); });
  return out.slice(0, 5);
}
