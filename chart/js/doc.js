// doc.js
// The document: one table and one chart made from it. Every edit goes through doc.change(label, fn), which
// records an undo step. Tables are never changed in place (setCell copies the row), so undo steps share them.

import { profile } from './data.js';
import { suggest, findPlaces } from './suggest.js';
import { loadPlaces, placesReady } from './geo.js';
import { LOOKS, PALETTES } from './theme.js';
import { t, LANG } from './i18n.js';

let counter = 0;
export const uid = (p = 'c') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const MAX_ROWS = 200000, MAX_COLS = 200;

/** Kinds of chart in the picker: id, name, icon, spec that makes it, and how to find columns for it. */
export const TYPES = [
  ['column', 'Columns', { type: 'column', stack: 'group' }], ['column-stack', 'Stacked columns', { type: 'column', stack: 'stack' }], ['column-full', 'Columns to 100 %', { type: 'column', stack: 'full' }],
  ['bar', 'Bars', { type: 'bar', stack: 'group' }], ['bar-stack', 'Stacked bars', { type: 'bar', stack: 'stack' }], ['bar-full', 'Bars to 100 %', { type: 'bar', stack: 'full' }],
  ['line', 'Lines', { type: 'line' }], ['area', 'Areas', { type: 'area', stack: 'stack' }], ['slope', 'Before and after', { type: 'slope' }],
  ['combo', 'Columns and lines', { type: 'combo' }], ['radar', 'Radar', { type: 'radar' }],
  ['donut', 'Ring', { type: 'pie', hole: 0.6 }], ['pie', 'Pie', { type: 'pie', hole: 0 }], ['treemap', 'Treemap', { type: 'treemap' }],
  ['scatter', 'Points', { type: 'scatter', size: null }], ['bubble', 'Bubbles', { type: 'scatter' }], ['heatmap', 'Heatmap', { type: 'heatmap' }],
  ['histogram', 'Histogram', { type: 'histogram' }], ['box', 'Box plot', { type: 'box' }], ['calendar', 'Calendar', { type: 'calendar' }],
  ['waterfall', 'Waterfall', { type: 'waterfall' }], ['funnel', 'Funnel', { type: 'funnel' }], ['sankey', 'Flows (Sankey)', { type: 'sankey' }],
  ['gantt', 'Timeline (Gantt)', { type: 'gantt' }], ['map', 'Map: areas', { type: 'map' }], ['points', 'Map: circles', { type: 'points' }],
];
export function kindOf(s) {
  if (s.type === 'column' || s.type === 'bar') return s.stack && s.stack !== 'group' ? `${s.type}-${s.stack}` : s.type;
  if (s.type === 'pie') return s.hole === 0 ? 'pie' : 'donut';
  return s.type === 'scatter' && s.size !== null && s.size !== undefined ? 'bubble' : s.type;
}

export const SIZES = [['960x540', 'Presentation 16:9'], ['800x800', 'Square 1:1'], ['720x900', 'Portrait 4:5'], ['540x960', 'Story 9:16'], ['960x680', 'A4 landscape'], ['680x960', 'A4 portrait'], ['1200x480', 'Wide 5:2']];
const COLS = ['x', 's', 'size', 'label', 'start', 'end', 'lat', 'lon'], NUMS = ['min', 'max', 'limit', 'hole', 'bins', 'dec', 'scale', 'target'], TEXTS = ['targetName', 'title', 'subtitle', 'source', 'xTitle', 'yTitle', 'focus', 'agg', 'bucket', 'sort', 'legend', 'map', 'align', 'stack', 'look', 'palette', 'steps'], FLAGS = ['labels', 'grid', 'smooth', 'zero', 'dots', 'trend', 'swap', 'mean', 'total', 'clear', 'rest', 'chain', 'right'];
const LOOK_KEYS = ['look', 'palette', 'w', 'h', 'scale', 'align', 'clear', 'colors'];
export const DEFAULTS = { type: 'column', x: null, y: [], s: null, title: '', subtitle: '', source: '', look: 'clean', w: 960, h: 540 };

/** Takes only what a chart description may hold, so an opened file cannot bring anything else. */
export function cleanSpec(o = {}, cols = 0) {
  const s = { ...DEFAULTS, y: [] }, col = v => (Number.isInteger(v) && v >= 0 && v < cols ? v : null);
  if (TYPES.some(k => k[2].type === o.type)) s.type = o.type;
  for (const k of COLS) if (k in o) s[k] = col(o[k]);
  s.y = (Array.isArray(o.y) ? o.y : []).map(col).filter(v => v !== null);
  if (Array.isArray(o.line)) s.line = o.line.map(col).filter(v => v !== null);
  for (const k of NUMS) if (Number.isFinite(o[k])) s[k] = o[k];
  for (const k of TEXTS) if (typeof o[k] === 'string') s[k] = o[k].slice(0, 400);
  for (const k of FLAGS) if (typeof o[k] === 'boolean') s[k] = o[k];
  for (const k of ['agg', 'bucket', 'sort', 'legend', 'map', 'align', 'stack', 'look', 'palette', 'steps']) if (s[k] in {}) delete s[k];   // names such as "constructor"
  if (!LOOKS[s.look]) s.look = 'clean';
  if (s.palette && !PALETTES[s.palette]) delete s.palette;
  for (const k of ['w', 'h']) if (Number.isFinite(o[k])) s[k] = Math.round(Math.min(2400, Math.max(240, o[k])));
  if (o.colors && typeof o.colors === 'object') { s.colors = {}; for (const [k, v] of Object.entries(o.colors).slice(0, 200)) if (/^#[0-9a-f]{6}$/i.test(v)) s.colors[k] = v; }
  return s;
}
function cleanTable(o = {}) {
  const columns = (Array.isArray(o.columns) ? o.columns : []).slice(0, MAX_COLS).map(c => ({ name: String(c?.name ?? '').slice(0, 300), ...(['text', 'number', 'date'].includes(c?.type) ? { type: c.type } : {}), ...(c?.percent ? { percent: true } : {}), ...(/^[A-Z]{3}$/.test(c?.currency) ? { currency: c.currency } : {}) }));
  const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, MAX_ROWS).map(r => ({ c: columns.map((_, i) => { const v = r?.c?.[i]; return typeof v === 'number' && Number.isFinite(v) ? v : v === null || v === undefined ? '' : String(v); }), ...(r?.off ? { off: 1 } : {}) }));
  return { columns, rows };
}

export class ChartDoc extends EventTarget {
  constructor(name, { table, spec, title = '', auto = false } = {}) {
    super();
    this.id = uid('d'); this.name = name;
    this.table = cleanTable(table);
    this.spec = cleanSpec(spec, this.table.columns.length);
    this.ownTitle = title;         // the heading found above the table
    this.auto = auto;              // a table typed in by hand: the best proposal follows it until a chart is chosen
    this.sheets = null;            // other sheets of an opened workbook
    this.undoStack = []; this.redoStack = [];
    this.dirty = false; this.fileHandle = null; this.recentId = null;
    this.savedSnap = this.snapshot();
  }

  /** Columns with types and values; worked out once per version of the table. */
  get p() {
    if (this._table !== this.table) { this._table = this.table; this._p = profile(this.table, LANG); this._ideas = null; this._placed = false; }
    if (!this._placed && placesReady()) { findPlaces(this._p); this._placed = true; this._ideas = null; }
    return this._p;
  }
  get ideas() { const p = this.p; return (this._ideas ||= suggest(p, LANG, t)); }
  /** Maps are loaded only when a column could hold places. */
  get wantsPlaces() { return this.p.cols.some(c => c.type === 'text' && c.role !== 'text' || c.role === 'lat'); }
  async ready() { if (this.wantsPlaces || this.spec.type === 'map' || this.spec.type === 'points') await loadPlaces().catch(err => console.warn('maps', err)); }

  /** Use a proposal; look, size and own texts stay. */
  applyIdea(spec) {
    const keep = Object.fromEntries(LOOK_KEYS.filter(k => this.spec[k] !== undefined).map(k => [k, this.spec[k]]));
    this.spec = cleanSpec({ ...spec, ...keep, title: this.ownTitle || spec.title, subtitle: this.spec.subtitle, source: this.spec.source }, this.table.columns.length);
  }
  /** What setKind would make, without changing anything. */
  trial(id) { const old = this.spec; try { this.setKind(id); return this.spec; } finally { this.spec = old; } }
  /** Switch the kind of chart and find columns for what it needs. */
  setKind(id) {
    const def = TYPES.find(k => k[0] === id)[2], s = { ...this.spec, ...def }, p = this.p, c = i => p.cols[i], used = () => new Set([s.x, s.s, ...s.y].filter(v => v !== null && v !== undefined));
    if (kindOf(this.spec) === id) return;
    const idea = this.ideas.find(i => kindOf(i.spec) === id);
    const free = f => p.cols.find(q => q.count && !used().has(q.i) && f(q)) || p.cols.find(q => q.count && f(q));
    const num = q => q.type === 'number' && q.role !== 'id' && q.role !== 'lat' && q.role !== 'lon', word = q => q.type === 'text' && q.role !== 'text';
    const special = ['gantt', 'sankey', 'scatter', 'histogram', 'map', 'points', 'calendar', 'box', 'slope', 'combo', 'radar'].includes(s.type) || ['gantt', 'sankey', 'scatter', 'histogram', 'points', 'calendar', 'box'].includes(this.spec.type);
    if (special && idea) { const title = this.titleIsAuto ? idea.spec.title : s.title; this.applyIdea(idea.spec); this.spec.title = title; return; }
    delete s.swap; delete s.focus; delete s.min; delete s.max;
    if (def.type !== 'scatter') s.size = null; else if (id === 'bubble') s.size = free(q => num(q) && q.min >= 0)?.i ?? null;
    s.y = s.y.filter(i => c(i)?.type === 'number');
    if (['histogram', 'pie', 'waterfall', 'funnel', 'calendar', 'map', 'points', 'treemap', 'scatter', 'sankey'].includes(s.type)) s.y = s.y.slice(0, 1);
    if (!s.y.length && ['histogram', 'box', 'scatter', 'waterfall'].includes(s.type)) { const q = free(num); if (q) s.y = [q.i]; }
    if (s.type === 'scatter' && c(s.x)?.type !== 'number') { const old = s.x; s.x = p.cols.find(q => num(q) && !s.y.includes(q.i))?.i ?? null; if (s.s === null || s.s === undefined) { if (c(old)?.distinct <= 8) s.s = old; else if (c(old)?.type === 'text') s.label = old; } }
    if (s.type === 'gantt') { const d = p.cols.filter(q => q.type === 'date'); s.start = d[0]?.i ?? null; s.end = d[1]?.i ?? null; s.x = c(s.x)?.type === 'text' ? s.x : free(word)?.i ?? null; }
    if (s.type === 'calendar') s.x = p.cols.find(q => q.type === 'date')?.i ?? null;
    if (s.type === 'sankey') { if (c(s.x)?.type !== 'text') s.x = p.cols.find(word)?.i ?? null; if (s.s === null || s.s === undefined || s.s === s.x) s.s = p.cols.find(q => word(q) && q.i !== s.x)?.i ?? null; }
    if (s.type === 'map') s.x = (p.cols.find(q => q.place && q.place.map !== 'points') || p.cols.find(word))?.i ?? null;
    if (s.type === 'points') { s.lat = p.cols.find(q => q.role === 'lat')?.i ?? null; s.lon = p.cols.find(q => q.role === 'lon')?.i ?? null; if (s.lat === null) s.x = (p.cols.find(q => q.place) || p.cols.find(word))?.i ?? null; }
    if (s.type === 'slope' && s.y.length > 1) s.swap = true;
    delete s.line; delete s.right;
    if (s.type === 'combo') { s.s = null; delete s.stack; if (s.y.length < 2) for (const q of p.cols) if (s.y.length < 2 && q.count && num(q) && !s.y.includes(q.i) && q.i !== s.x) s.y = [...s.y, q.i]; if (c(s.x)?.type === 'number') s.x = (p.cols.find(q => q.type === 'date') || p.cols.find(word))?.i ?? s.x; s.line = s.y.slice(-1); }
    if (s.type === 'radar') { delete s.stack; if (s.y.length < 3 && (s.s === null || s.s === undefined)) { const more = p.cols.filter(q => q.count && num(q)).slice(0, 12); if (more.length > 2) s.y = more.map(q => q.i); } s.swap = s.y.length > 2; }
    if (['heatmap'].includes(s.type) && s.y.length < 2 && (s.s === null || s.s === undefined)) s.s = p.cols.find(q => word(q) && q.i !== s.x)?.i ?? null;
    if (s.stack && s.stack !== 'group' && s.y.length < 2 && (s.s === null || s.s === undefined)) s.s = p.cols.find(q => word(q) && q.i !== s.x && q.distinct <= 12)?.i ?? null;
    if (['column', 'bar', 'line', 'area', 'pie', 'treemap', 'funnel', 'waterfall', 'heatmap'].includes(s.type) && c(s.x)?.type === 'number' && this.spec.type === 'scatter') s.x = (p.cols.find(q => q.type === 'date') || p.cols.find(word))?.i ?? s.x;
    this.spec = cleanSpec(s, this.table.columns.length);
  }
  get titleIsAuto() { return !this.spec.title || this.ideas.some(i => i.spec.title === this.spec.title); }

  // ─── The table (call inside change()) ──────────────────────────────────────

  setCell(r, c, v) { const rows = [...this.table.rows]; rows[r] = { ...rows[r], c: rows[r].c.map((x, i) => (i === c ? v : x)) }; this.table = { ...this.table, rows }; }
  setColumn(c, patch) { this.table = { ...this.table, columns: this.table.columns.map((x, i) => (i === c ? Object.fromEntries(Object.entries({ ...x, ...patch }).filter(e => e[1] !== null)) : x)) }; }
  toggleRow(r) { const rows = [...this.table.rows], { off, ...rest } = rows[r]; rows[r] = off ? rest : { ...rest, off: 1 }; this.table = { ...this.table, rows }; }
  insertRow(at) { const rows = [...this.table.rows]; rows.splice(at, 0, { c: this.table.columns.map(() => '') }); this.table = { ...this.table, rows }; }
  removeRow(r) { this.table = { ...this.table, rows: this.table.rows.filter((_, i) => i !== r) }; }
  insertColumn(at) {
    this.table = { columns: this.table.columns.toSpliced(at, 0, { name: '' }), rows: this.table.rows.map(r => ({ ...r, c: r.c.toSpliced(at, 0, '') })) };
    this.remap(i => (i >= at ? i + 1 : i));
  }
  removeColumn(at) {
    this.table = { columns: this.table.columns.toSpliced(at, 1), rows: this.table.rows.map(r => ({ ...r, c: r.c.toSpliced(at, 1) })) };
    this.remap(i => (i === at ? null : i > at ? i - 1 : i));
  }
  remap(f) { const s = { ...this.spec }; for (const k of COLS) if (Number.isInteger(s[k])) s[k] = f(s[k]); if (s.line) s.line = s.line.map(f).filter(v => v !== null); s.y = s.y.map(f).filter(v => v !== null); this.spec = s; }
  /** Rows become columns: the first column turns into the headings. */
  transpose() {
    const { columns, rows } = this.table; if (rows.length > MAX_COLS) return false;
    this.table = { columns: [{ name: columns[0].name }, ...rows.map(r => ({ name: String(r.c[0]) }))], rows: columns.slice(1).map((c, i) => ({ c: [c.name, ...rows.map(r => r.c[i + 1])] })) };
    this.useBestIdea(); return true;
  }
  useBestIdea() { const i = this.ideas[0]; const title = this.titleIsAuto ? '' : this.spec.title; if (i) { this.applyIdea(i.spec); if (title) this.spec.title = title; } else this.spec = cleanSpec({ ...this.spec, x: null, y: [], s: null }, this.table.columns.length); }

  // ─── Undo ──────────────────────────────────────────────────────────────────

  snapshot() { return { table: this.table, spec: JSON.stringify(this.spec) }; }
  same(a, b) { return !!b && a.table === b.table && a.spec === b.spec; }
  restore(s) { this.table = s.table; this.spec = JSON.parse(s.spec); }
  change(label, fn, { merge = false } = {}) {
    const before = this.snapshot(), res = fn(this);
    if (this.auto && before.table !== this.table) this.useBestIdea(); else if (this.auto && before.spec !== JSON.stringify(this.spec)) this.auto = false;
    const last = this.undoStack.at(-1);
    if (!this.same(before, this.snapshot())) {
      if (merge && last?.label === label && !this.redoStack.length && Date.now() - last.time < 1200) last.time = Date.now();
      else { this.undoStack.push({ label, snap: before, time: Date.now() }); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; }
      this.touch({ label, data: before.table !== this.table });
    }
    return res;
  }
  touch(detail = {}) { this.dirty = !this.same(this.snapshot(), this.savedSnap); this.dispatchEvent(new CustomEvent('change', { detail })); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  step(from, to) { const s = from.pop(); if (!s) return null; const now = this.snapshot(); to.push({ label: s.label, snap: now, time: 0 }); this.restore(s.snap); this.touch({ data: now.table !== this.table }); return s.label; }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  markSaved() { this.savedSnap = this.snapshot(); this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  toJSON() { return { app: 'chartstudio', version: 1, name: this.name.replace(/\.chart$/i, ''), spec: this.spec, table: this.table }; }
}
