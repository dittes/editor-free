// doc.js
// The design: pages with objects, in units of 1/96 inch for print and 1 pixel for screen formats.

import { makeId } from './id.js';
import { fitBox } from './text.js';
import { on } from './store.js';
import { mapColors, mapPaint } from './paint.js';

export { makeId };
export const MM = 96 / 25.4;
const KEYS = ['w', 'h', 'unit', 'pages', 'palette', 'pair'];
const clone = v => structuredClone(v);

export const text = (o = {}) => ({ id: makeId(), type: 'text', x: 0, y: 0, w: 300, h: 40, rot: 0, op: 1, text: '', font: 'Inter', wt: 400, it: false, size: 24, lh: 1.25, ls: 0, align: 'left', fill: '#1c1c21', ...o });
export const shape = (id, o = {}) => ({ id: makeId(), type: 'shape', shape: id, x: 0, y: 0, w: 200, h: 200, rot: 0, op: 1, fill: '#cccccc', stroke: null, sw: 0, ...o });
export const line = (o = {}) => ({ id: makeId(), type: 'line', x: 0, y: 0, w: 200, h: 10, rot: 0, op: 1, stroke: '#1c1c21', sw: 2, ...o });
export const image = (o = {}) => ({ id: makeId(), type: 'image', x: 0, y: 0, w: 200, h: 200, rot: 0, op: 1, shape: 'rect', zoom: 1, ox: 0, oy: 0, ...o });
export const blankPage = (bg = '#ffffff') => ({ id: makeId('p'), bg, objects: [] });

export class DesignDoc extends EventTarget {
  constructor(name, data) {
    super();
    this.id = makeId('d'); this.name = name; this.assets = new Map();
    this.w = 1080; this.h = 1080; this.unit = 'px'; this.pages = [blankPage()]; this.palette = []; this.pair = null;
    this.undoStack = []; this.redoStack = []; this.selection = []; this.pageId = null;
    if (data) this.load(data);
    this.pageId = this.pages[0].id;
    this.savedSnap = this.snapshot(); this.dirty = false;
    on('fonts', () => this.fit());
  }

  get page() { return this.pages.find(p => p.id === this.pageId) || this.pages[0]; }
  get index() { return this.pages.indexOf(this.page); }
  get objects() { return this.page.objects; }
  get(id) { return this.objects.find(o => o.id === id) || null; }
  get selected() { return this.objects.filter(o => this.selection.includes(o.id)); }      // in drawing order
  get current() { const s = this.selected; return s.length === 1 ? s[0] : null; }
  get print() { return this.unit !== 'px'; }
  /** Pixels per unit for a normal picture: as designed for screens, 300 dpi for print. */
  get exportScale() { return this.print ? 300 / 96 : 1; }

  data() { return Object.fromEntries(KEYS.map(k => [k, this[k]])); }
  snapshot() { return JSON.stringify(this.data()); }
  load(data) { for (const k of KEYS) if (data[k] !== undefined) this[k] = clone(data[k]); }

  /** Run fn as one undo step. With { merge: true }, quick repeats of the same label form one step. */
  change(label, fn, { merge = false } = {}) {
    const before = this.snapshot(), res = fn(this), last = this.undoStack.at(-1);
    this.fit();
    if (merge && last?.label === label && last.merge && !this.redoStack.length && Date.now() - last.time < 1200) { last.time = Date.now(); this.touch({ label }); return res; }
    this.commitFrom(label, before, merge);
    return res;
  }
  commitFrom(label, before, merge = false) {
    if (before !== this.snapshot()) {
      this.undoStack.push({ label, snap: before, page: this.pageId, time: Date.now(), merge });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.touch({ label });
  }
  touch(detail = {}) {
    this.dirty = this.snapshot() !== this.savedSnap;
    if (!this.pages.some(p => p.id === this.pageId)) this.pageId = this.pages[0].id;
    this.selection = this.selection.filter(id => this.get(id));
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }
  /** A change that is not finished (dragging): redraw only. */
  live() { this.dispatchEvent(new CustomEvent('live')); }
  /** Text boxes follow their words. Also runs when a font arrives; that is no change of the user. */
  fit() {
    const clean = !this.dirty && this.snapshot() === this.savedSnap;
    for (const p of this.pages) for (const o of p.objects) if (o.type === 'text') fitBox(o);
    if (clean) this.savedSnap = this.snapshot();
  }

  /** Objects of a group are always selected together, unless deep is set. */
  select(ids, { deep = false } = {}) {
    let list = [].concat(ids || []);
    if (!deep) { const g = new Set(list.map(id => this.get(id)?.grp).filter(Boolean)); if (g.size) list = this.objects.filter(o => list.includes(o.id) || g.has(o.grp)).map(o => o.id); }
    this.selection = [...new Set(list)];
    this.dispatchEvent(new CustomEvent('select'));
  }
  goto(pageId) {
    if (pageId === this.pageId || !this.pages.some(p => p.id === pageId)) return;
    this.pageId = pageId; this.selection = [];
    this.dispatchEvent(new CustomEvent('page')); this.dispatchEvent(new CustomEvent('select'));
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), page: this.pageId, time: 0 });
    this.load(JSON.parse(s.snap));
    if (this.pages.some(p => p.id === s.page)) this.pageId = s.page;
    this.touch({ undo: true });
    this.dispatchEvent(new CustomEvent('page')); this.dispatchEvent(new CustomEvent('select'));
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }

  /** snap: the state that was written. Edits made while the file was being written stay unsaved. */
  markSaved(snap = this.snapshot()) { this.savedSnap = snap; this.dirty = this.snapshot() !== snap; this.dispatchEvent(new CustomEvent('saved')); }
  destroy() { this.undoStack = []; this.redoStack = []; this.assets.clear(); }

  // ─── Edits used from several places (call inside change) ───────────────────

  /** Replaces colours everywhere: map = { '#old': '#new' } in lower case. */
  recolor(map) {
    const fn = c => map[c?.toLowerCase?.()] ?? c;
    for (const p of this.pages) { p.bg = mapPaint(p.bg, fn); for (const o of p.objects) mapColors(o, fn); }
    this.palette = this.palette.map(fn);
  }
  /** Every colour in use, most used first. */
  colors() {
    const n = new Map(), see = c => { if (c) { c = c.toLowerCase(); n.set(c, (n.get(c) || 0) + 1); } return c; };
    for (const p of this.pages) { mapPaint(p.bg, see); for (const o of p.objects) mapColors(clone(o), see); }
    return [...n].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  }

  /** Changes the size of all pages. Backgrounds keep filling the page, everything else keeps its proportions and its place. */
  resize(w, h, unit = this.unit) {
    const W = this.w, H = this.h, sx = w / W, sy = h / H, s = sx < sy ? sx * (W > H ? 1 : Math.min(1.35, (sy / sx) ** 0.25)) : sy;      // no larger than the height allows, or lines would meet
    // In a wider format everything keeps its place around the middle; only what touches an edge stays there
    const wider = w > W * s * 1.05, middle = (b, k) => (b.x <= W * 0.01 ? b.x * k : b.x + b.w >= W * 0.99 ? w - (W - b.x - b.w) * k - b.w * k : (w - W * s) / 2 + b.x * s + b.w * (s - k) / 2);
    for (const p of this.pages) {
      for (const list of blocks(p.objects, W, H)) {
        const o = list[0], full = list.length === 1 && !o.rot && o.w >= W * 0.97 && o.h >= H * 0.97, wide = list.length === 1 && !o.rot && o.w >= W * 0.97 && o.type !== 'text', tall = list.length === 1 && !o.rot && o.h >= H * 0.97 && o.type !== 'text';
        if ((full || wide || tall) && ['shape', 'image', 'line', 'art'].includes(o.type)) {
          const keepsForm = o.type === 'art', x = o.x, y = o.y;
          o.x = x * sx; o.w *= sx; o.y = y * sy; o.h *= o.type === 'line' ? 1 : keepsForm && !full && !tall ? sx : sy;
          if (keepsForm && wide && !full && y + o.h / sx > H * 0.9) o.y = h - (H - y) * sx;
          if (o.sw) o.sw *= s; if (o.r) o.r *= s;
          continue;
        }
        const b = around(list), k = Math.min(s, w * 0.98 / b.w, h * 0.98 / b.h);
        // Measured from the nearer edge, so that margins stay margins
        const place = (a, len, from, to, f) => { const c = a + len / 2, t = c / from; return t < 0.34 ? Math.max(0, a) * f + Math.min(0, a) * k : t > 0.66 ? to - (from - a - len) * f - len * k : t * to - len * k / 2; };
        const fx = Math.min(sx, s * 1.15), fy = Math.min(sy, s * 1.15), nx = wider ? middle(b, k) : place(b.x, b.w, W, w, fx), ny = H / h > 1.2 || h / H > 1.2 ? (b.y + b.h / 2) * sy - b.h * k / 2 : place(b.y, b.h, H, h, fy);
        for (const q of list) scale(q, k, b.x, b.y, nx, ny);
      }
    }
    this.w = w; this.h = h; this.unit = unit;
  }
}

const around = list => { const x = Math.min(...list.map(o => o.x)), y = Math.min(...list.map(o => o.y)); return { x, y, w: Math.max(...list.map(o => o.x + o.w)) - x, h: Math.max(...list.map(o => o.y + o.h)) - y }; };
/** Groups stay together, and so do objects that lie on each other (a button and its words). */
function blocks(objects, W, H) {
  const out = [], big = o => o.w * o.h > W * H * 0.3 || o.w >= W * 0.97 || o.h >= H * 0.97;
  for (const o of objects) {
    const inside = a => a.some(q => !big(q) && o.x + o.w / 2 > q.x && o.x + o.w / 2 < q.x + q.w && o.y + o.h / 2 > q.y && o.y + o.h / 2 < q.y + q.h);
    const home = out.find(a => (o.grp && a[0].grp === o.grp) || (!big(o) && !o.grp && inside(a)));
    if (home) home.push(o); else out.push([o]);
  }
  return out;
}
/** Scales an object by k around (x0, y0), which lands on (x1, y1). */
export function scale(o, k, x0 = 0, y0 = 0, x1 = x0, y1 = y0) {
  o.x = x1 + (o.x - x0) * k; o.y = y1 + (o.y - y0) * k; o.w *= k; o.h *= k;
  for (const p of ['size', 'sw', 'r']) if (o[p]) o[p] *= k;
  if (o.shadow) o.shadow = { ...o.shadow, x: o.shadow.x * k, y: o.shadow.y * k, b: o.shadow.b * k };
}
