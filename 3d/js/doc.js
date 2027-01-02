// doc.js
// The document: parts on the build plate. Parts and meshes never change in place; an edit puts new ones into the list, so that
// an undo step is only the old list. A part: { id, name, color, hidden, locked, group, mesh, m, p, gen, slot }.
//  mesh { pos, idx, info }   points around their own middle, standing on z = 0
//  m, p                      3×3 matrix (rows) and place on the plate; x = m · v + p, the plate's middle is 0, 0, 0
//  group                     parts with the same group are picked and moved together
//  gen, slot                 made by the ready-made model doc.gens[gen] as its body number slot; lost when the shape is changed

import { I3, bounds, joinBoxes, sizeOf, centerOf, mul, apply, add, sub, det } from './math.js';
import { plateOf, DEFAULT_PRINTER } from './printers.js';
import { prefs } from './store.js';

let n = 0;
export const uid = (p = 'p') => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const PARTS = ['#f97316', '#3b82f6', '#22c55e', '#facc15', '#ef4444', '#8b5cf6', '#14b8a6', '#f472b6', '#a1a1aa', '#f1f5f9', '#475569', '#27272a'];
const KEYS = ['parts', 'gens', 'plate'];

export class ModelDoc extends EventTarget {
  constructor(name) {
    super();
    this.id = uid('d'); this.name = name;
    this.parts = []; this.gens = {}; this.plate = plateOf(prefs('printer') || { id: DEFAULT_PRINTER });
    this.selection = new Set();
    this.undoStack = []; this.redoStack = [];
    this.dirty = false; this.fileHandle = null; this.recentId = null;
    this.savedSnap = this.snapshot();
  }

  snapshot() { return Object.fromEntries(KEYS.map(k => [k, this[k]])); }
  same(a, b) { return !!a && !!b && KEYS.every(k => a[k] === b[k]); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** One undoable step. merge: steps with the same key shortly after each other become one (sliders, typing). */
  change(label, fn, { merge = null } = {}) {
    const before = this.snapshot(), sel = [...this.selection];
    fn(this);
    if (this.same(before, this.snapshot())) { this.fixSelection(); return; }
    const top = this.undoStack.at(-1);
    if (!(merge && top?.merge === merge && Date.now() - top.at < 2500 && !this.redoStack.length)) this.undoStack.push({ label, snap: before, sel, merge, at: Date.now() });
    else top.at = Date.now();
    if (this.undoStack.length > 120) this.undoStack.shift();
    this.redoStack = [];
    this.changed();
  }
  changed() {
    this.dirty = !this.same(this.savedSnap, this.snapshot());
    this.fixSelection();
    this.dispatchEvent(new CustomEvent('change'));
  }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), sel: [...this.selection] });
    Object.assign(this, s.snap);
    this.selection = new Set(s.sel);
    this.changed();
    this.dispatchEvent(new CustomEvent('select'));
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  markSaved() { this.savedSnap = this.snapshot(); this.dirty = false; this.rescued = false; this.dispatchEvent(new CustomEvent('saved')); }

  // ─── Selection ───
  fixSelection() { const ids = new Set(this.parts.map(p => p.id)); for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id); }
  select(ids) {
    const next = new Set(ids);
    if (next.size === this.selection.size && [...next].every(i => this.selection.has(i))) return;
    this.selection = next;
    this.dispatchEvent(new CustomEvent('select'));
  }
  get selected() { return this.parts.filter(p => this.selection.has(p.id)); }
  get visible() { return this.parts.filter(p => !p.hidden); }
  /** What a command works on: the selection, or the model when there is only one. */
  targets() { const s = this.selected.filter(p => !p.hidden); if (s.length) return s; const g = this.units(); return g.length === 1 ? g[0] : []; }
  /** Everything that belongs to the picked part. */
  family(id) { const p = this.parts.find(x => x.id === id); return !p ? [] : p.group ? this.parts.filter(x => x.group === p.group).map(x => x.id) : [id]; }
  /** Visible parts, groups as one. */
  units(list = this.visible) { const m = new Map(); for (const p of list) { const k = p.group || p.id; if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return [...m.values()]; }

  // ─── Edits (inside change()) ───
  update(ids, fn) { const s = new Set(ids); this.parts = this.parts.map(p => (s.has(p.id) ? { ...p, ...fn(p) } : p)); }
  add(parts) { this.parts = [...this.parts, ...parts]; }
  remove(ids) { const s = new Set(ids); this.parts = this.parts.filter(p => !s.has(p.id)); this.tidyGens(); }
  tidyGens() { const used = new Set(this.parts.map(p => p.gen)); if (Object.keys(this.gens).some(g => !used.has(g))) this.gens = Object.fromEntries(Object.entries(this.gens).filter(([g]) => used.has(g))); }
  /** Turns, mirrors or scales parts around a point. */
  apply(ids, m, about) { this.update(ids, p => ({ m: mul(m, p.m), p: add(about, apply(m, sub(p.p, about))) })); }
  move(ids, d) { this.update(ids, p => ({ p: add(p.p, d) })); }
  /** Puts every group of these parts onto the plate. */
  drop(ids) {
    const s = new Set(ids);
    for (const g of this.units(this.parts.filter(p => s.has(p.id)))) { const z = boxOf(g)?.min[2]; if (Math.abs(z) > 1e-6) this.move(g.map(p => p.id), [0, 0, -z]); }
  }
}

const boxes = new WeakMap();
/** Bounding box of one part on the plate. */
export function partBox(p) { let b = boxes.get(p); if (!b) boxes.set(p, b = bounds(p.mesh.pos, p.m, p.p)); return b; }
export const boxOf = parts => joinBoxes(parts.map(partBox));
export const sizeOfParts = parts => { const b = boxOf(parts); return b ? sizeOf(b) : [0, 0, 0]; };
export const middle = parts => centerOf(boxOf(parts));
export const volumeOf = p => Math.abs(p.mesh.info.volume * det(p.m));
/** Surface after scaling, near enough for an estimate. */
export const areaOf = p => p.mesh.info.area * Math.abs(det(p.m)) ** (2 / 3);
export const makePart = o => ({ id: uid(), name: '', color: PARTS[0], hidden: false, locked: false, group: null, m: I3, p: [0, 0, 0], gen: null, slot: 0, ...o });

/** Rows of rectangles on the plate, the deepest first. Returns places for the middles, or null when they don't fit. */
export function pack(sizes, w, d, gap = 5) {
  const order = sizes.map((s, i) => [s, i]).sort((a, b) => b[0][1] - a[0][1]), out = [];
  const limit = w;
  let x = 0, y = 0, deep = 0, wide = 0;
  for (const [[sx, sy], i] of order) {
    if (x && x + sx > limit) { y += deep + gap; x = 0; deep = 0; }
    out[i] = [x + sx / 2, y + sy / 2]; x += sx + gap; wide = Math.max(wide, x - gap); deep = Math.max(deep, sy);
  }
  const total = y + deep;
  return { at: out.map(([a, b]) => [a - wide / 2, total / 2 - b]), fits: wide <= w + 1e-6 && total <= d + 1e-6 };
}
