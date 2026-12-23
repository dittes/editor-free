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
  filterPreset: 'none', levels: null,
});

export const ADJUST_KEYS = ['exposure', 'contrast', 'saturation', 'temperature', 'sharpness', 'vignette'];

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
    doc.sourceBytes = bytes;
    doc.mime = sniffMime(bytes) || '';
    const img = await decodeImage(bytes, doc.mime);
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
    return ADJUST_KEYS.some(k => a[k]) || a.filterPreset !== 'none' || !!a.levels;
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

  /** Oriented fractions → original pixels (undoes rotation and flips). */
  toNatural(u, v) {
    const { W, H } = this.oriented;
    let x = u * W - W / 2, y = v * H - H / 2;
    if (this.flipH) x = -x;
    if (this.flipV) y = -y;
    const a = -this.rotation * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
    return [x * c - y * s + this.naturalWidth / 2, x * s + y * c + this.naturalHeight / 2];
  }

  // ─── Undo / redo ────────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({
      crop: this.crop, rotation: this.rotation, flipH: this.flipH, flipV: this.flipV, scale: this.scale,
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
