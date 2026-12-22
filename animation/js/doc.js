// doc.js
// An open animation: settings and layers (plain data, so undo is a copy), plus the pictures they use.

import { moves } from './anim.js';
import { frameStart, totalOf, makeCanvas } from './render.js';

export const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 9);
const UNDO = 80;

export const layerBase = (s, patch) => ({
  id: uid('l'), name: '', visible: true, locked: false, start: 0, end: s.dur, w: 100, h: 100, pos: [s.w / 2, s.h / 2], scale: [1, 1], rot: 0, opacity: 1, blur: 0,
  keys: {}, anim: { in: null, out: null, loop: null }, blend: 'source-over', shadow: null, ...patch,
});
export const textLayer = (s, patch) => layerBase(s, { type: 'text', text: 'Text', font: 'Poppins', size: Math.round(Math.min(s.w, s.h) / 7), bold: true, italic: false, align: 'center', lh: 1.15, spacing: 0, fill: '#1f2937', fill2: null, stroke: '#ffffff', strokeW: 0, box: null, ...patch });
export const shapeLayer = (s, shape, patch) => { const m = Math.min(s.w, s.h), line = ['line', 'wave', 'scribble'].includes(shape); return layerBase(s, { type: 'shape', shape, w: m * (line ? 0.6 : 0.4), h: m * (shape === 'line' ? 0.02 : line ? 0.1 : 0.4), fill: '#ca8a04', fill2: null, angle: 90, stroke: '#1f2937', strokeW: line || shape === 'circle' ? Math.max(3, Math.round(m / 60)) : 0, radius: 0, draw: 1, ...patch }); };

export class AnimDoc extends EventTarget {
  constructor({ name = 'Animation', w = 800, h = 600, fps = 20, dur = 3000, loop = 0, bg = '#ffffff', layers = [], assets = new Map() } = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.s = { w, h, fps, dur, loop, bg, layers };
    this.assets = assets;               // id -> { canvas, blob }
    this.sel = [];                      // ids of the selected layers
    this.pick = null;                   // the frames chosen in the frame strip: { layer, ids: Set }
    this.key = null;                    // the selected keyframe: { layer, prop, t }
    this.t = 0;
    this.undoStack = []; this.redoStack = [];
    this.savedStep = undefined;
    this.fileHandle = null;
    this.edit = null;
  }

  get layers() { return this.s.layers; }
  layer(id) { return this.s.layers.find(l => l.id === id) || null; }
  get selected() { return this.sel.map(id => this.layer(id)).filter(Boolean); }
  get active() { return this.sel.length === 1 ? this.layer(this.sel[0]) : null; }
  /** The frames layer that the frame strip shows. */
  get strip() { const l = this.active; if (l?.type === 'frames') return l; const all = this.s.layers.filter(x => x.type === 'frames'); return all.length === 1 && !l ? all[0] : null; }
  get dirty() { return this.undoStack.at(-1) !== this.savedStep; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  // ─── Pictures ───
  asset(id) { return this.assets.get(id)?.canvas || null; }
  addAsset(canvas, blob = null) { const id = uid('a'); this.assets.set(id, { canvas, blob }); return id; }
  /** Forget pictures that neither the animation nor undo needs. */
  sweep() {
    const used = new Set(), look = s => { for (const l of s.layers) { if (l.asset) used.add(l.asset); if (l.frames) for (const f of l.frames) if (f.asset) used.add(f.asset); } };
    look(this.s); for (const u of [...this.undoStack, ...this.redoStack]) look(u.s);
    for (const id of this.assets.keys()) if (!used.has(id)) this.assets.delete(id);
  }

  // ─── Editing ───
  begin() { this.edit ||= structuredClone(this.s); }
  /** Finish a change that was made step by step (dragging). */
  commit(label) {
    const before = this.edit;
    this.edit = null;
    if (!before || JSON.stringify(before) === JSON.stringify(this.s)) return false;
    this.undoStack.push({ label, s: before, sel: [...this.sel] });
    if (this.undoStack.length > UNDO) { if (this.undoStack[0] === this.savedStep) this.savedStep = null; this.undoStack.shift(); }
    this.redoStack = [];
    this.sweep();
    this.changed();
    return true;
  }
  cancel() { if (this.edit) { this.s = this.edit; this.edit = null; this.changed({ live: true }); } }
  /** One undoable change. Changes with the same `merge` name right after each other become one step. */
  change(label, fn, { merge = null } = {}) {
    if (this.edit) { fn(this.s); this.changed({ live: true }); return; }
    const top = this.undoStack.at(-1), now = Date.now();
    if (merge && top?.merge === merge && now - top.at < 900 && !this.redoStack.length && top !== this.savedStep) { fn(this.s); top.at = now; this.changed(); return; }
    this.begin();
    fn(this.s);
    if (this.commit(label) && merge) Object.assign(this.undoStack.at(-1), { merge, at: now });
  }
  changed(detail = {}) {
    this.sel = this.sel.filter(id => this.layer(id));
    if (this.key && !this.layer(this.key.layer)?.keys[this.key.prop]?.some(k => Math.abs(k.t - this.key.t) < 1)) this.key = null;
    if (this.t > this.s.dur) this.t = this.s.dur;
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }
  step(from, to) {
    if (this.edit) this.cancel();
    const u = from.pop();
    if (!u) return null;
    const back = { label: u.label, s: this.s, sel: [...this.sel], twin: u };
    if (u.twin && u.twin === this.savedStep) this.savedStep = back;    // redone up to the saved state
    to.push(back);
    this.s = u.s; this.sel = u.sel;
    this.changed();
    return u.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  select(ids) { const list = [...new Set([].concat(ids || []))].filter(id => this.layer(id)); if (list.join() === this.sel.join()) return; this.sel = list; this.key = null; this.dispatchEvent(new CustomEvent('change', { detail: { select: true } })); }
  seek(t) { this.t = Math.max(0, Math.min(this.s.dur, t)); this.dispatchEvent(new CustomEvent('time')); }

  // ─── Time ───
  /** Pictures to export: [{ t, delay }]. Without smooth movement the frames keep their own timing. */
  times(fps = null, from = 0, to = this.s.dur) {
    const list = this.s.layers.filter(l => l.visible && l.start < to && l.end > from);
    if (fps == null && !list.some(moves)) {
      const cuts = new Set([from]);
      for (const l of list) {
        if (l.start > from) cuts.add(l.start);
        if (l.end < to) cuts.add(l.end);
        if (l.type !== 'frames' || l.frames.length < 2) continue;
        const total = totalOf(l);
        for (let base = l.start; base < Math.min(l.end, to) && cuts.size < 5000; base += total) {
          for (let i = 0; i < l.frames.length; i++) { const t = base + frameStart(l, i); if (t > from && t < Math.min(l.end, to) - 0.5) cuts.add(Math.round(t * 1000) / 1000); }
          if (l.once || !total) break;
        }
      }
      const ts = [...cuts].sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 0.5);
      return ts.map((t, i) => ({ t: t + 0.01, delay: (ts[i + 1] ?? to) - t }));
    }
    const step = 1000 / (fps || this.s.fps), n = Math.max(1, Math.round((to - from) / step));
    return Array.from({ length: n }, (_, i) => ({ t: from + i * (to - from) / n, delay: (to - from) / n }));
  }
  get smooth() { return this.s.layers.some(l => l.visible && moves(l)); }

  /** After frames were added, removed or retimed: keep the layer, and a project that is only this layer, as long as its frames. */
  static refit(s, l, before) {
    const now = totalOf(l);
    if (Math.abs(before - (l.end - l.start)) > 2 || !now) return;
    const whole = l.end >= s.dur - 2, oldDur = s.dur;
    l.end = l.start + now;
    if (whole) {
      const others = s.layers.filter(x => x !== l && x.end < oldDur - 2).map(x => x.end);
      s.dur = Math.max(l.end, ...others, 20);
      for (const x of s.layers) if (x !== l && (Math.abs(x.end - oldDur) < 2 || x.end > s.dur)) { x.end = s.dur; if (x.start >= x.end) x.start = 0; }
    }
  }
  close() { this.closed = true; this.assets.clear(); this.undoStack = []; this.redoStack = []; this.savedStep = undefined; }
}

export const blank = (w, h) => makeCanvas(w, h);
