// doc.js
// The document model. A FontDoc holds glyphs, kerning, names and metrics. All of them are
// treated as immutable values that edits replace, so an undo step is just the old references
// and a font with 60,000 glyphs costs no more to undo than one with 26.

import { decodeOutline, rawGlyph } from './otf/parse.js';
import { componentsOf } from './otf/glyf.js';
import { cloneContours, transform, trace, bounds } from './outline.js';

let counter = 0;
export const uid = (p = 'f') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const NONE = Object.freeze([]);

export class FontDoc extends EventTarget {
  /** model: { info, metrics, glyphs, source?, kern?, format? } (see otf/parse.js) */
  constructor(name, model) {
    super();
    this.id = uid('d');
    this.name = name;
    this.info = model.info;
    this.metrics = model.metrics;
    this.glyphs = model.glyphs;
    this.kern = model.kern || new Map();      // "leftId,rightId" → units; overrides the opened font's kerning
    this.source = model.source || null;
    this.format = model.format || 'ttf';
    this.base = { info: this.info, metrics: this.metrics };
    this.nextId = Math.max(this.source?.numGlyphs || 0, ...(this.source ? [0] : this.glyphs.map(g => g.id + 1)));
    this.undoStack = []; this.redoStack = [];
    this.version = 0;
    this.fileHandle = null; this.recentId = null;
    this.saved = this.snapshot();
    this.flats = new WeakMap(); this.paths = new WeakMap();
    this.index = null;
  }

  get outerCW() { return !this.source || this.source.kind === 'glyf'; }

  // ─── Reading ───────────────────────────────────────────────────────────────

  reindex() {
    if (this.index?.of === this.glyphs) return this.index;
    const ids = new Map(), unis = new Map(), names = new Map();
    this.glyphs.forEach((g, i) => { ids.set(g.id, i); names.set(g.name, g.id); for (const u of g.unicodes) if (!unis.has(u)) unis.set(u, g.id); });
    return (this.index = { of: this.glyphs, ids, unis, names });
  }
  byId(id) { return this.glyphs[this.reindex().ids.get(id)] || null; }
  byUnicode(u) { return this.byId(this.reindex().unis.get(u)); }
  byName(n) { return this.byId(this.reindex().names.get(n)); }

  /** { contours, comps } of a glyph, decoded from the opened font on first use. */
  outline(g) {
    if (g.contours === null) Object.assign(g, decodeOutline(this.source, g.src));
    return g;
  }

  /** Contours with all components resolved. */
  flat(g, depth = 0) {
    this.outline(g);
    if (!g.comps.length) return g.contours;
    const deps = g.comps.map(c => this.byId(c.id));
    const hit = this.flats.get(g);
    const parts = deps.map(d => (d && depth < 8 && d !== g ? this.flat(d, depth + 1) : NONE));
    if (hit && hit.parts.every((p, i) => p === parts[i])) return hit.out;
    const out = [...g.contours, ...g.comps.flatMap((c, i) => transform(parts[i], c.m))];
    this.flats.set(g, { parts, out });
    return out;
  }
  path(g) {
    const flat = this.flat(g);
    let p = this.paths.get(flat);
    if (!p) this.paths.set(flat, p = { path: trace(new Path2D(), flat), box: bounds(flat) });
    return p;
  }
  box(g) { return this.path(g).box; }
  isEmpty(g) { return this.flat(g).length === 0; }

  /** Ids of glyphs that use `id` as a component (only among decoded glyphs or fonts made here). */
  users(id) { return this.glyphs.filter(g => g.comps?.some(c => c.id === id)); }

  kerning(l, r) {
    const v = this.kern.get(`${l},${r}`);
    if (v !== undefined) return v;
    const n = this.source?.numGlyphs || 0;
    return l < n && r < n ? this.source.kerning.get(l, r) : 0;
  }

  /** Characters of a string as glyphs with positions: [{ g, x, kern, ch }] and the total width. */
  layout(text) {
    const out = [];
    let x = 0, prev = null;
    for (const ch of text) {
      const g = this.byUnicode(ch.codePointAt(0));
      const kern = g && prev ? this.kerning(prev.id, g.id) : 0;
      x += kern;
      out.push({ g, x, kern, ch });
      x += g ? g.width : this.metrics.upm / 2;
      prev = g;
    }
    return { items: out, width: x };
  }

  // ─── Editing ───────────────────────────────────────────────────────────────

  snapshot() { return { info: this.info, metrics: this.metrics, glyphs: this.glyphs, kern: this.kern }; }
  restore(s) { this.info = s.info; this.metrics = s.metrics; this.glyphs = s.glyphs; this.kern = s.kern; }
  same(s) { return s.info === this.info && s.metrics === this.metrics && s.glyphs === this.glyphs && s.kern === this.kern; }
  get dirty() { return !this.same(this.saved); }

  /** Run fn as one undoable step. With merge, quick repeats of the same label form one step. */
  change(label, fn, { merge = false, ...detail } = {}) {
    const before = this.snapshot();
    const res = fn(this);
    this.commitFrom(label, before, { merge, ...detail });
    return res;
  }
  /** Record edits that already happened since `before` (used by drags). */
  commitFrom(label, before, { merge = false, ...detail } = {}) {
    if (this.same(before)) return this.emitChange(detail);
    const last = this.undoStack.at(-1);
    if (merge && last?.label === label && !this.redoStack.length && Date.now() - last.time < 1200) last.time = Date.now();
    else { this.undoStack.push({ label, snap: before, time: Date.now() }); if (this.undoStack.length > 300) this.undoStack.shift(); }
    this.redoStack = [];
    this.emitChange({ label, ...detail });
  }
  emitChange(detail = {}) { this.version++; this.dispatchEvent(new CustomEvent('change', { detail })); }

  setGlyph(id, props) {
    const i = this.reindex().ids.get(id);
    if (i === undefined) return;
    const { index } = this, next = this.glyphs.slice();
    next[i] = { ...next[i], ...props };
    this.glyphs = next;
    // ids keep their places; only character or name edits need a fresh index
    if (!('unicodes' in props) && !('name' in props)) this.index = { ...index, of: next };
  }
  /** fn receives { contours, comps } to modify in place (already copied). */
  editOutline(id, fn) {
    const g = this.byId(id);
    if (!g) return;
    this.outline(g);
    const o = { contours: cloneContours(g.contours), comps: g.comps.map(c => ({ id: c.id, m: c.m.slice() })) };
    const r = fn(o) || o;
    this.setGlyph(id, { contours: r.contours, comps: r.comps, src: null });
  }
  /** Shift a glyph sideways (its left side bearing) and keep or change the advance width. */
  shift(id, dx, dWidth = 0) {
    const g = this.byId(id);
    if (dx) this.editOutline(id, o => ({ contours: transform(o.contours, [1, 0, 0, 1, dx, 0]), comps: o.comps.map(c => ({ ...c, m: [...c.m.slice(0, 4), c.m[4] + dx, c.m[5]] })) }));
    if (dWidth) this.setGlyph(id, { width: Math.max(0, Math.round(g.width + dWidth)) });
  }
  setBearings(id, left, right) {
    const g = this.byId(id), b = g && this.box(g);
    if (!b) return;
    const dx = left === null ? 0 : Math.round(left - b.x0);
    const width = right === null ? g.width + dx : Math.round(b.x1 + dx + right);
    this.shift(id, dx, width - g.width);
  }

  addGlyph({ name, unicodes = NONE, width, contours = [], comps = [] }) {
    const taken = this.reindex().names;
    let nm = name, k = 1;
    while (taken.has(nm)) nm = `${name}.${String(k++).padStart(3, '0')}`;
    const g = { id: this.nextId++, name: nm, unicodes, width: Math.round(width ?? this.metrics.upm * 0.6), contours, comps, src: null };
    this.glyphs = [...this.glyphs, g];
    return g;
  }
  deleteGlyphs(ids) {
    const gone = new Set(ids);
    for (const g of this.glyphs) if (gone.has(g.id) && g.name === '.notdef') gone.delete(g.id);
    // whoever used a deleted glyph as a part keeps the shape
    // (glyphs of an opened font that were never shown are not decoded yet, so look into the file)
    const parts = g => (g.comps ? g.comps.map(c => c.id) : this.source?.kind === 'glyf' && g.src !== null ? componentsOf(rawGlyph(this.source, g.src)) : NONE);
    for (const g of this.glyphs) if (!gone.has(g.id) && parts(g).some(id => gone.has(id))) this.decompose(g.id);
    this.glyphs = this.glyphs.filter(g => !gone.has(g.id));
    if ([...this.kern.keys()].some(k => k.split(',').some(v => gone.has(+v)))) this.kern = new Map([...this.kern].filter(([k]) => !k.split(',').some(v => gone.has(+v))));
    return gone.size;
  }
  decompose(id) { const g = this.byId(id); this.outline(g); if (g.comps.length) { const flat = cloneContours(this.flat(g)); this.setGlyph(id, { contours: flat, comps: [], src: null }); } }
  setKern(l, r, v) {
    const next = new Map(this.kern), base = l < (this.source?.numGlyphs || 0) && r < (this.source?.numGlyphs || 0) ? this.source.kerning.get(l, r) : 0;
    v = Math.round(v);
    if (v === base) next.delete(`${l},${r}`); else next.set(`${l},${r}`, v);
    this.kern = next;
  }

  /** What differs from the opened file (everything, for a font made here). */
  changes() {
    if (this.changeCache?.of === this.glyphs && this.changeCache.info === this.info && this.changeCache.metrics === this.metrics && this.changeCache.kernOf === this.kern) return this.changeCache.out;
    const s = this.source, out = { outlines: !s, widths: !s, cmap: !s, names: !s, added: false, deleted: [], info: !s || this.info !== this.base.info, metrics: !s || this.metrics !== this.base.metrics, kern: this.kern.size > 0 };
    if (s) {
      const have = new Uint8Array(s.numGlyphs);
      for (const g of this.glyphs) {
        if (g.id >= s.numGlyphs) { out.added = true; continue; }
        have[g.id] = 1;
        const o = s.glyphs[g.id];
        if (g === o) continue;
        if (g.src === null) out.outlines = true;
        if (g.width !== s.advances[g.id]) out.widths = true;
        if (g.unicodes !== o.unicodes) out.cmap = true;
        if (g.name !== o.name) out.names = true;
      }
      for (let i = 0; i < have.length; i++) if (!have[i]) out.deleted.push(i);
    }
    out.any = out.outlines || out.widths || out.cmap || out.names || out.added || out.deleted.length > 0 || out.info || out.metrics || out.kern;
    this.changeCache = { of: this.glyphs, info: this.info, metrics: this.metrics, kernOf: this.kern, out };
    return out;
  }

  // ─── Undo ──────────────────────────────────────────────────────────────────

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), time: 0 });
    this.restore(s.snap);
    this.emitChange({ undo: true });
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  markSaved() { this.saved = this.snapshot(); this.dispatchEvent(new CustomEvent('saved')); }
  destroy() { this.undoStack = []; this.redoStack = []; }

  // ─── Editable data inside saved fonts ──────────────────────────────────────

  toJSON() {
    const r = v => (v === null ? null : Math.round(v * 100) / 100);
    return {
      info: this.info, metrics: this.metrics, kern: [...this.kern],
      glyphs: this.glyphs.map(g => [g.id, g.name, g.unicodes, g.width,
        this.outline(g).contours.map(c => [c.open ? 1 : 0, ...c.n.map(p => [r(p.x), r(p.y), r(p.ix), r(p.iy), r(p.ox), r(p.oy), p.s ? 1 : 0])]),
        g.comps.map(c => [c.id, ...c.m])]),
    };
  }
  static modelFromJSON(d) {
    return { info: d.info, metrics: d.metrics, kern: new Map(d.kern), source: null, format: 'ttf',
      glyphs: d.glyphs.map(([id, name, unicodes, width, cs, comps]) => ({ id, name, unicodes, width, src: null,
        contours: cs.map(([open, ...n]) => ({ ...(open ? { open: true } : {}), n: n.map(([x, y, ix, iy, ox, oy, s]) => ({ x, y, ix, iy, ox, oy, s: !!s })) })),
        comps: comps.map(([cid, ...m]) => ({ id: cid, m })) })) };
  }
}
