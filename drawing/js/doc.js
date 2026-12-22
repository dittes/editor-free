// doc.js
// The document model: a stack of raster layers, the selection, drawing guides and undo.
// Undo steps hold copies of the changed pixels (only the touched rectangle) and, for changes to
// the layer stack, a snapshot of its structure that shares the untouched canvases.

import { makeCanvas, cropCanvas, blit, clipped, union, clampRect, readPixels } from './canvas.js';
import { traceMask } from './pixels.js';

let counter = 0;
export const uid = (p = 'd') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

/** canvas mode, label, PSD name, OpenRaster name */
export const BLENDS = [
  ['source-over', 'Normal', 'normal', 'svg:src-over'],
  ['multiply', 'Multiply', 'multiply', 'svg:multiply'], ['darken', 'Darken', 'darken', 'svg:darken'], ['color-burn', 'Colour burn', 'color burn', 'svg:color-burn'],
  ['screen', 'Screen', 'screen', 'svg:screen'], ['lighten', 'Lighten', 'lighten', 'svg:lighten'], ['color-dodge', 'Colour dodge', 'color dodge', 'svg:color-dodge'], ['lighter', 'Add (glow)', 'linear dodge', 'svg:plus'],
  ['overlay', 'Overlay', 'overlay', 'svg:overlay'], ['soft-light', 'Soft light', 'soft light', 'svg:soft-light'], ['hard-light', 'Hard light', 'hard light', 'svg:hard-light'],
  ['difference', 'Difference', 'difference', 'svg:difference'], ['exclusion', 'Exclusion', 'exclusion', 'svg:exclusion'],
  ['hue', 'Hue', 'hue', 'svg:hue'], ['saturation', 'Saturation', 'saturation', 'svg:saturation'], ['color', 'Colour', 'color', 'svg:color'], ['luminosity', 'Luminosity', 'luminosity', 'svg:luminosity'],
];

const PROPS = ['name', 'visible', 'opacity', 'blend', 'locked', 'alphaLock', 'clip'];

export class Layer {
  constructor(name, w, h, props = {}) {
    this.id = uid('l');
    this.name = name;
    this.visible = true; this.opacity = 1; this.blend = 'source-over';
    this.locked = false; this.alphaLock = false; this.clip = false;
    this.canvas = makeCanvas(w, h);
    this.version = 0;
    for (const k of PROPS) if (props[k] !== undefined) this[k] = props[k];
  }
  get ctx() { return this.canvas.getContext('2d'); }
  props() { return Object.fromEntries(PROPS.map(k => [k, this[k]])); }
}

export const defaultGuides = (w, h) => ({
  symmetry: 'none', cx: w / 2, cy: h / 2, segments: 6, mirror: true,
  grid: 'none', size: Math.max(8, Math.round(Math.max(w, h) / 20)), assist: false,
  vp: [{ x: w / 2, y: h * 0.4 }, { x: w * 1.4, y: h * 0.4 }],
});

const mobile = matchMedia('(pointer: coarse)').matches;
const UNDO_BYTES = (mobile ? 160 : 600) * 1e6, UNDO_STEPS = 150;
export const MAX_SIDE = 8192, MAX_PIXELS = mobile ? 17e6 : 45e6;
/** How many layers fit into a sensible amount of memory at this size. */
export const maxLayers = (w, h) => Math.max(3, Math.min(200, Math.floor((mobile ? 500e6 : 2400e6) / (w * h * 4)) - 4));

export class DrawDoc extends EventTarget {
  constructor(name, w, h, { dpi = 72, bg = '#ffffff' } = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.w = w; this.h = h; this.dpi = dpi; this.bg = bg;
    this.layers = [];
    this.activeId = null;
    this.selection = null;             // { mask, bounds, path }
    this.guides = defaultGuides(w, h);
    this.live = null;                  // { layer, draw(ctx, rect) }: a stroke or transform in progress
    this.undoStack = []; this.redoStack = [];
    this.savedStep = undefined;        // the top undo step at the last save
    this.touched = false;              // changed in a way undo doesn't cover (guides)
    this.fileHandle = null; this.recentId = null;
    this.view = null;                  // the viewer keeps its zoom and position here
    this.pool = {};
    this.pending = { x: 0, y: 0, w, h };
    this.lapse = [];                   // time-lapse frames (JPEG blobs)
  }

  get active() { return this.layers.find(l => l.id === this.activeId) || null; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get dirty() { return this.touched || this.undoStack.at(-1) !== this.savedStep; }
  get full() { return { x: 0, y: 0, w: this.w, h: this.h }; }

  scratch(name) {
    let c = this.pool[name];
    if (!c || c.width !== this.w || c.height !== this.h) c = this.pool[name] = makeCanvas(this.w, this.h);
    return c;
  }

  // ─── Compositing ──────────────────────────────────────────────────────────

  invalidate(rect = this.full) {
    const r = clampRect(rect, this.w, this.h);
    if (!r) return;
    this.pending = union(this.pending, r);
    this.dispatchEvent(new CustomEvent('paint', { detail: r }));
  }

  /** The finished picture, up to date. */
  get composite() {
    const c = this.scratch('composite');
    const r = clampRect(this.pending, this.w, this.h);
    this.pending = null;
    if (r) {
      const ctx = c.getContext('2d');
      clipped(ctx, r, () => { ctx.clearRect(r.x, r.y, r.w, r.h); this.paint(ctx, r); });
    }
    return c;
  }

  source(layer, r) {
    if (this.live?.layer !== layer) return layer.canvas;
    const c = this.scratch('live'), ctx = c.getContext('2d');
    clipped(ctx, r, () => { ctx.clearRect(r.x, r.y, r.w, r.h); blit(ctx, layer.canvas, r); });
    clipped(ctx, r, () => this.live.draw(ctx, r));
    return c;
  }

  /** Paint background and visible layers inside r. ctx must already be clipped to r. */
  paint(ctx, r, { bg = this.bg, only = null } = {}) {
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(r.x, r.y, r.w, r.h); }
    const L = this.layers;
    for (let i = 0; i < L.length; i++) {
      const base = L[i], clips = [];
      while (i + 1 < L.length && L[i + 1].clip) clips.push(L[++i]);
      if (!base.visible || base.opacity === 0 || (only && !only.has(base))) continue;
      const shown = clips.filter(c => c.visible && c.opacity > 0 && (!only || only.has(c)));
      let src = this.source(base, r);
      if (shown.length) {
        const g = this.scratch('group'), gx = g.getContext('2d');
        clipped(gx, r, () => {
          gx.clearRect(r.x, r.y, r.w, r.h);
          blit(gx, src, r);
          for (const c of shown) {
            const cs = this.source(c, r);
            gx.globalAlpha = c.opacity;
            if (c.blend === 'source-over') { gx.globalCompositeOperation = 'source-atop'; blit(gx, cs, r); }
            else {
              const m = this.scratch('clip'), mx = m.getContext('2d');
              clipped(mx, r, () => { mx.clearRect(r.x, r.y, r.w, r.h); blit(mx, cs, r); mx.globalCompositeOperation = 'destination-in'; blit(mx, base === this.live?.layer ? this.source(base, r) : base.canvas, r); });
              gx.globalCompositeOperation = c.blend;
              blit(gx, m, r);
            }
          }
        });
        src = g;
      }
      ctx.globalAlpha = base.opacity;
      ctx.globalCompositeOperation = base.blend;
      blit(ctx, src, r);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /** A fresh canvas with the picture, optionally without its background. */
  render({ bg = this.bg, only = null } = {}) {
    const c = makeCanvas(this.w, this.h);
    this.paint(c.getContext('2d'), this.full, { bg, only });
    return c;
  }

  // ─── Undo ─────────────────────────────────────────────────────────────────

  snap() {
    return { w: this.w, h: this.h, dpi: this.dpi, bg: this.bg, activeId: this.activeId, selection: this.selection,
      layers: this.layers.map(l => ({ l, canvas: l.canvas, props: l.props() })) };
  }

  restore(s) {
    const resized = s.w !== this.w || s.h !== this.h;
    Object.assign(this, { w: s.w, h: s.h, dpi: s.dpi, bg: s.bg, activeId: s.activeId, selection: s.selection });
    this.layers = s.layers.map(({ l, canvas, props }) => { if (l.canvas !== canvas) l.version++; l.canvas = canvas; Object.assign(l, props); return l; });
    if (resized) this.pool = {};
    return resized;
  }

  push(step) {
    step.time = Date.now();
    this.undoStack.push(step);
    this.redoStack = [];
    let bytes = 0, keep = 0;
    for (let i = this.undoStack.length - 1; i >= 0; i--) { bytes += this.undoStack[i].bytes || 0; if ((bytes > UNDO_BYTES && keep >= 4) || keep >= UNDO_STEPS) break; keep++; }
    if (keep < this.undoStack.length) {
      const cut = this.undoStack.splice(0, this.undoStack.length - keep);
      if (this.savedStep === undefined || cut.includes(this.savedStep)) this.savedStep = null;   // the saved state can't be reached any more
    }
  }

  /** Change the stack, properties, size or selection as one undoable step. merge: join quick repeats (slider drags). */
  change(label, fn, { merge = false, ...detail } = {}) {
    const before = this.snap(), w = this.w, h = this.h;
    const res = fn(this);
    const after = this.snap();
    const last = this.undoStack.at(-1);
    if (merge && last?.label === label && last.after && !last.patches && !this.redoStack.length && last !== this.savedStep && Date.now() - last.time < 1500) { last.after = after; last.time = Date.now(); }
    else {
      const old = new Set(before.layers.map(x => x.canvas));
      const bytes = after.layers.filter(x => !old.has(x.canvas)).length * this.w * this.h * 4;
      this.push({ label, before, after, bytes });
    }
    const resized = w !== this.w || h !== this.h;
    if (resized) { this.pool = {}; this.pending = null; }
    this.invalidate();
    this.emitChange({ label, structure: true, resized, ...detail });
    return res;
  }

  /** Change pixels of one layer inside rect. fn(ctx) draws; also(doc) may change structure in the same step. */
  pixels(label, layer, rect, fn, { also = null } = {}) {
    const r = clampRect(rect, this.w, this.h);
    if (!r && !also) return false;
    const before = also ? this.snap() : null;
    const canvas = layer.canvas, patches = [];
    if (r) {
      const old = cropCanvas(canvas, r);
      const ctx = canvas.getContext('2d');
      clipped(ctx, r, () => fn(ctx, r));
      patches.push({ canvas, r, before: old, after: cropCanvas(canvas, r) });
    }
    also?.(this);
    this.finishPixels(label, layer, patches, before);
    return true;
  }

  /** Record pixels that were already changed on the layer (smudging), given the canvas from before. */
  recordPixels(label, layer, rect, beforeCanvas) {
    const r = clampRect(rect, this.w, this.h);
    if (!r) return;
    this.finishPixels(label, layer, [{ canvas: layer.canvas, r, before: cropCanvas(beforeCanvas, r), after: cropCanvas(layer.canvas, r) }], null);
  }

  finishPixels(label, layer, patches, before) {
    layer.version++;
    this.push({ label, patches, before, after: before ? this.snap() : null, bytes: patches.reduce((s, p) => s + p.r.w * p.r.h * 8, 0) });
    for (const p of patches) this.invalidate(p.r);
    this.emitChange({ label, structure: !!before, layer });
  }

  apply(step, dir) {
    for (const p of step.patches || []) {
      const ctx = p.canvas.getContext('2d');
      clipped(ctx, p.r, () => { ctx.clearRect(p.r.x, p.r.y, p.r.w, p.r.h); ctx.drawImage(p[dir], p.r.x, p.r.y); });
    }
    const s = step[dir];
    let resized = false;
    if (s) { resized = this.restore(s); if (resized) this.pending = null; this.invalidate(); }
    for (const p of step.patches || []) { for (const l of this.layers) if (l.canvas === p.canvas) l.version++; this.invalidate(p.r); }
    this.emitChange({ structure: true, resized, undo: true });
  }

  undo() { const s = this.undoStack.pop(); if (!s) return null; this.redoStack.push(s); this.apply(s, 'before'); return s.label; }
  redo() { const s = this.redoStack.pop(); if (!s) return null; this.undoStack.push(s); this.apply(s, 'after'); return s.label; }

  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }
  markSaved() { this.savedStep = this.undoStack.at(-1); this.touched = false; this.dispatchEvent(new CustomEvent('saved')); }
  markTouched() { this.touched = true; this.emitChange({ guides: true }); }
  destroy() { this.undoStack = []; this.redoStack = []; this.pool = {}; this.layers = []; this.lapse = []; }

  // ─── Layers ───────────────────────────────────────────────────────────────

  makeLayer(name, props) { return new Layer(name, this.w, this.h, props); }
  insertAbove(layer, ref = this.active) {
    const i = ref ? this.layers.indexOf(ref) : this.layers.length - 1;
    this.layers.splice(i + 1, 0, layer);
    this.activeId = layer.id;
  }

  // ─── Selection ────────────────────────────────────────────────────────────

  /** Build a selection from a mask canvas; null when it is empty. */
  selectionFrom(mask) {
    const t = traceMask(mask);
    return t && { mask, ...t };
  }

  contentBounds(layer = this.active, within = null) {
    if (!layer) return null;
    const r = within || this.full, d = readPixels(layer.canvas, r).data;
    let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
    for (let y = 0; y < r.h; y++) for (let x = 0, i = y * r.w * 4 + 3; x < r.w; x++, i += 4) if (d[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    return x1 < 0 ? null : { x: r.x + x0, y: r.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // ─── Symmetry ─────────────────────────────────────────────────────────────

  symmetryMatrices() {
    const g = this.guides, { cx, cy } = g, id = [1, 0, 0, 1, 0, 0];
    const about = (a, b, c, d) => [a, b, c, d, cx - a * cx - c * cy, cy - b * cx - d * cy];
    if (g.symmetry === 'vertical') return [id, about(-1, 0, 0, 1)];
    if (g.symmetry === 'horizontal') return [id, about(1, 0, 0, -1)];
    if (g.symmetry === 'quad') return [id, about(-1, 0, 0, 1), about(1, 0, 0, -1), about(-1, 0, 0, -1)];
    if (g.symmetry === 'radial') {
      const out = [];
      for (let i = 0; i < g.segments; i++) {
        const a = i * 2 * Math.PI / g.segments, c = Math.cos(a), s = Math.sin(a);
        out.push(about(c, s, -s, c));
        if (g.mirror) out.push(about(-c, -s, -s, c));   // rotation after a left-right flip
      }
      return out;
    }
    return [id];
  }
}
