// doc.js
// The document model. A PhotoDoc is one photo: the untouched original bytes plus
// a description of every edit (crop, rotation, flips, output size, adjustments,
// overlays). Nothing is baked in until export, so every step can be undone and
// the original is never re-compressed while you work.
//
// Coordinates: overlays and the crop live in the "oriented" image, i.e. the
// original after rotation and flips, as fractions (0–1) of its width and height.
// Sizes (font size, stroke width) are fractions of the oriented image's shorter side.
//
// Cutout mask, brush strokes and retouched patches belong to the original pixels, so
// they are stored in the un-rotated photo and follow it through rotate, flip and crop.
//
// A design made from a template is a PhotoDoc too: its "photo" is an empty canvas
// (doc.template is set) and the pictures are image overlays on top of it.

import { decodeImage, sniffMime } from './ops.js';

let counter = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const ADJUST_DEFAULTS = Object.freeze({
  exposure: 0, contrast: 0, saturation: 0, temperature: 0, sharpness: 0, vignette: 0,
  highlights: 0, shadows: 0, vibrance: 0, tint: 0, clarity: 0, grain: 0,
  filterPreset: 'none', filterStrength: 100, levels: null,
  curve: null,                  // tone curves {rgb, r, g, b}: points [x, y] from 0 to 1
});

export const ADJUST_GROUPS = [
  ['Light', ['exposure', 'contrast', 'highlights', 'shadows']],
  ['Colour', ['saturation', 'vibrance', 'temperature', 'tint']],
  ['Detail', ['sharpness', 'clarity', 'vignette', 'grain']],
];
export const ADJUST_KEYS = ADJUST_GROUPS.flatMap(g => g[1]);

const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

export class PhotoDoc extends EventTarget {
  constructor(name) {
    super();
    this.id = uid('d');
    this.name = name;
    this.sourceBytes = null;      // Uint8Array, never modified
    this.mime = '';
    this.naturalWidth = 0;        // upright size of the original (EXIF orientation applied)
    this.naturalHeight = 0;
    this.exif = null;             // parsed metadata (exifr), filled in after opening
    this.bitmap = null;           // decoded full-resolution image
    this.preview = null;          // smaller copy for fast screen rendering
    this.assets = new Map();      // images used by overlays (image watermark)
    this.fileHandle = null;
    this.recentId = null;
    this.template = null;         // {id, kind} for designs made from a template
    this.initial = null;          // the state "Revert to original" goes back to (templates)
    this.guide = null;            // on-screen guide (passport photo), never exported
    this.dpi = 0;                 // print resolution written into the file, 0 = none
    this.dirty = false;
    this.past = [];
    this.future = [];
    this.reset();
  }

  /** The editable state (everything that undo/redo restores). */
  reset() {
    this.crop = { ...FULL };
    this.rotation = 0;
    this.flipH = false;
    this.flipV = false;
    this.straighten = 0;          // degrees clockwise, -45 … 45; the photo is enlarged so that no empty corners show
    this.scale = { x: 1, y: 1 };  // output size relative to the cropped original
    this.adjustments = { ...ADJUST_DEFAULTS };
    this.objects = [];
    this.meta = 'noGps';          // metadata on save: 'noGps' | 'all' | 'none'
    this.cutout = null;           // {asset, strokes: [{mode: 'keep'|'erase', size, points}], shadow}
    this.patches = [];            // retouched areas: [{asset, x, y, w, h}] in original pixels
    this.backdrop = null;         // what shows behind transparent areas, see drawBackdrop in ops.js
    this.collage = null;          // {gap, radius} for collage templates
  }

  static async open(bytes, name) {
    const doc = new PhotoDoc(name);
    doc.sourceName = name;          // stays when the photo is renamed: the ending says how RAW files are read
    doc.sourceBytes = bytes;
    doc.mime = sniffMime(bytes) || '';
    const img = await decodeImage(bytes, doc.mime, name);
    doc.bitmap = img.bitmap;
    doc.preview = img.preview;
    doc.naturalWidth = img.width;
    doc.naturalHeight = img.height;
    return doc;
  }

  /** A new document from an already-decoded canvas or bitmap (e.g. pasted from the clipboard). */
  static async fromBlob(blob, name) {
    return PhotoDoc.open(new Uint8Array(await blob.arrayBuffer()), name);
  }

  /** A design on an empty canvas of the given size (see templates.js). */
  static async blank(w, h, name) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d');
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const doc = await PhotoDoc.fromBlob(blob, name);
    doc.exif = {};
    return doc;
  }

  /** Back to the untouched photo, or to the template as it was opened. */
  revert() { this.reset(); if (this.initial) this.restore(this.initial); }

  destroy() {
    this.bitmap?.close?.();
    this.preview?.close?.();
    for (const a of this.assets.values()) a.bitmap?.close?.();
  }

  // ─── Geometry ───────────────────────────────────────────────────────────────

  /** Size of the original after rotation (flips don't change it). */
  get oriented() {
    const swap = this.rotation % 180 !== 0;
    return { W: swap ? this.naturalHeight : this.naturalWidth, H: swap ? this.naturalWidth : this.naturalHeight };
  }

  /** Crop rectangle in oriented pixels. */
  cropPx() {
    const { W, H } = this.oriented;
    return { x: this.crop.x * W, y: this.crop.y * H, w: this.crop.w * W, h: this.crop.h * H };
  }

  /** Pixel size of the exported image. */
  get outputSize() {
    const c = this.cropPx();
    return { w: Math.max(1, Math.round(c.w * this.scale.x)), h: Math.max(1, Math.round(c.h * this.scale.y)) };
  }

  get unit() { const { W, H } = this.oriented; return Math.min(W, H); }

  get isCropped() { const c = this.crop; return c.x > 1e-6 || c.y > 1e-6 || c.w < 1 - 1e-6 || c.h < 1 - 1e-6; }

  get hasAdjustments() {
    const a = this.adjustments;
    return ADJUST_KEYS.some(k => a[k]) || a.filterPreset !== 'none' || !!a.levels || !!a.curve;
  }

  findObject(id) {
    const i = this.objects.findIndex(o => o.id === id);
    return i < 0 ? null : { obj: this.objects[i], index: i, page: { id: 'img' } };
  }

  addAsset(bytes, mime, bitmap) {
    const id = uid('a');
    this.assets.set(id, { bytes, mime, bitmap, w: bitmap.width, h: bitmap.height });
    return id;
  }

  /** Whether the finished picture has transparent areas because of an edit. */
  get isTransparent() { return !this.backdrop && !!(this.cutout || this.template); }

  /** How much a straightened photo is enlarged to keep filling its frame. */
  get straightenZoom() {
    const { W, H } = this.oriented, a = Math.abs(this.straighten || 0) * Math.PI / 180;
    return Math.cos(a) + Math.sin(a) * Math.max(W / H, H / W);
  }

  /**
   * Turn the photo by a small angle. Everything drawn on it follows, so a blur box still covers its face.
   * from: snapshot of the state before the slider was moved.
   */
  setStraighten(angle, from = this.snapshot()) {
    this.straighten = from.straighten || 0;
    this.objects = structuredClone(from.objects);
    if (this.template) return;
    const { W, H } = this.oriented, z0 = this.straightenZoom, a0 = this.straighten;
    this.straighten = Math.max(-45, Math.min(45, angle));
    const k = this.straightenZoom / z0, a = (this.straighten - a0) * Math.PI / 180, c = Math.cos(a) * k, s = Math.sin(a) * k;
    if (!a) return;
    const map = (u, v) => { const x = (u - 0.5) * W, y = (v - 0.5) * H; return [(x * c - y * s) / W + 0.5, (x * s + y * c) / H + 0.5]; };
    const around = r => {                                   // the upright box around the turned one
      const p = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].map(q => map(...q));
      const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    };
    const centred = r => { const [x, y] = map(r.x + r.w / 2, r.y + r.h / 2); return { x: x - r.w * k / 2, y: y - r.h * k / 2, w: r.w * k, h: r.h * k }; };
    for (const o of this.objects) {
      if (o.type === 'image') { const [x, y] = map(o.x + o.w / 2, o.y + o.h / 2); o.x = x - o.w / 2; o.y = y - o.h / 2; }
      else transformObject(o, map, o.type.startsWith('redact') ? around : centred, { W, H, W2: W, H2: H });
    }
  }

  /** Oriented fractions → original pixels (undoes straightening, rotation and flips). */
  toNatural(u, v) {
    const { W, H } = this.oriented;
    let x = u * W - W / 2, y = v * H - H / 2;
    if (this.straighten) {
      const q = -this.straighten * Math.PI / 180, z = this.straightenZoom;
      [x, y] = [(x * Math.cos(q) - y * Math.sin(q)) / z, (x * Math.sin(q) + y * Math.cos(q)) / z];
    }
    if (this.flipH) x = -x;
    if (this.flipV) y = -y;
    const a = -this.rotation * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
    return [x * c - y * s + this.naturalWidth / 2, x * s + y * c + this.naturalHeight / 2];
  }

  // ─── Undo / redo ────────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({
      crop: this.crop, rotation: this.rotation, flipH: this.flipH, flipV: this.flipV, straighten: this.straighten, scale: this.scale,
      adjustments: this.adjustments, objects: this.objects, meta: this.meta,
      cutout: this.cutout, patches: this.patches, backdrop: this.backdrop, collage: this.collage,
    });
  }

  restore(s) {
    const c = structuredClone(s);
    Object.assign(this, c);
  }

  /** Run fn as one undoable step called label. */
  change(label, fn, { reason } = {}) {
    const before = this.snapshot();
    fn();
    this.commitFrom(label, before, { reason });
  }

  /** Record an undo step for changes already made (live sliders, drags). */
  commitFrom(label, before, { reason } = {}) {
    if (JSON.stringify(before) === JSON.stringify(this.snapshot())) { this.emitChange(reason); return false; }
    this.past.push({ label, state: before });
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.dirty = true;
    this.emitChange(reason);
    return true;
  }

  /** Re-render without recording a step (used while a slider or drag is in progress). */
  live() { this.dispatchEvent(new CustomEvent('change', { detail: { reason: 'live' } })); }

  emitChange(reason) { this.dispatchEvent(new CustomEvent('change', { detail: { reason } })); }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  undo() {
    const step = this.past.pop();
    if (!step) return null;
    this.future.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    this.dirty = true;
    this.emitChange('undo');
    return step.label;
  }

  redo() {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    this.dirty = true;
    this.emitChange('redo');
    return step.label;
  }

  /** Jump in history: n < 0 undoes n steps, n > 0 redoes. */
  jump(n) {
    for (let i = 0; i < Math.abs(n); i++) { if (!(n < 0 ? this.undo() : this.redo())) break; }
  }

  markSaved() {
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  // ─── Orientation helpers (used by rotate / flip) ────────────────────────────

  /**
   * Rotate the whole photo by 90° steps (dir = 1 clockwise, -1 counter-clockwise).
   * The crop and every overlay follow the picture.
   */
  rotateBy(dir) {
    const { W, H } = this.oriented;
    // Compose with the existing flips: R∘F∘Rθ = F∘R(θ∓90) when exactly one flip is set
    const oneFlip = this.flipH !== this.flipV;
    this.rotation = (((this.rotation + (oneFlip ? -dir : dir) * 90) % 360) + 360) % 360;
    // Map a point of the old oriented image to the new one
    const map = dir > 0 ? (x, y) => [1 - y, x] : (x, y) => [y, 1 - x];
    const mapRect = r => mapRectRotate(r, dir);
    this.crop = mapRect(this.crop);
    this.scale = { x: this.scale.y, y: this.scale.x };
    for (const o of this.objects) {
      transformObject(o, map, mapRect, { W, H, W2: H, H2: W });
      if (o.type === 'image') {
        o.rot = ((((o.rot || 0) + (!!o.flipH !== !!o.flipV ? -dir : dir) * 90) % 360) + 360) % 360;
        [o.px, o.py] = dir > 0 ? [-(o.py || 0), o.px || 0] : [o.py || 0, -(o.px || 0)];
        if (o.cell) o.cell = mapCell(o.cell, mapRect);
      }
    }
  }

  flip(horizontal) {
    const { W, H } = this.oriented;
    if (horizontal) this.flipH = !this.flipH; else this.flipV = !this.flipV;
    this.straighten = -this.straighten || 0;
    const map = horizontal ? (x, y) => [1 - x, y] : (x, y) => [x, 1 - y];
    const mapRect = r => horizontal ? { ...r, x: 1 - r.x - r.w } : { ...r, y: 1 - r.y - r.h };
    this.crop = mapRect(this.crop);
    for (const o of this.objects) {
      transformObject(o, map, mapRect, { W, H, W2: W, H2: H });
      if (o.type === 'image') {
        if (horizontal) { o.flipH = !o.flipH; o.px = -(o.px || 0); } else { o.flipV = !o.flipV; o.py = -(o.py || 0); }
        o.angle = -(o.angle || 0);
        if (o.cell) o.cell = mapCell(o.cell, mapRect);
      }
    }
  }
}

/** A collage cell [x, y, w, h] turns with the design, so spacing and corners still work afterwards. */
function mapCell([x, y, w, h], mapRect) {
  const r = mapRect({ x, y, w, h });
  return [r.x, r.y, r.w, r.h];
}

/** Move an overlay along with the picture when it is rotated or flipped. */
function transformObject(o, map, mapRect, { W, W2 }) {
  if (o.type === 'watermark') return;
  if (o.type === 'arrow') {
    [o.x1, o.y1] = map(o.x1, o.y1);
    [o.x2, o.y2] = map(o.x2, o.y2);
  } else if (o.type === 'pen') {
    o.points = o.points.map(([x, y]) => map(x, y));
  } else if (o.type === 'text') {
    // Text stays upright: move its centre, keep its width in pixels
    const wPx = o.w * W;
    const cx = o.x + o.w / 2, cy = o.y + (o.h || 0) / 2;
    const [nx, ny] = map(cx, cy);
    o.w = wPx / W2;
    o.x = nx - o.w / 2;
    o.y = ny - (o.h || 0) / 2;
  } else if ('w' in o) {
    Object.assign(o, mapRect(o));
  }
}

/** Where a rectangle (fractions) ends up after rotating the picture by 90° (dir 1 = clockwise). */
export function mapRectRotate(r, dir) {
  const map = dir > 0 ? (x, y) => [1 - y, x] : (x, y) => [y, 1 - x];
  const [ax, ay] = map(r.x, r.y), [bx, by] = map(r.x + r.w, r.y + r.h);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

export function snapshotEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
