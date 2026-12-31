// doc.js
// The document model. A meme is 1000 units wide whatever its size in pixels:
//
//   top bar (white space for a caption) + picture area + bottom bar
//
// The picture area holds panels (rectangles in 0-1 of the area) with a picture or a colour each.
// Objects lie on top, in units: text, sticker, image, censor (pixelate, blur, bar) and pen.
// Pictures live in doc.assets (outside the undo snapshots, which only name them).

import { t } from './i18n.js';

export const U = 1000;
let counter = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const EFFECTS = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, grain: 0, sharpen: 0, pixelate: 0, jpeg: 0, gray: 0 };

/** Caption looks. size is a share of the box, found automatically; max limits it, in units. */
export const TEXT_STYLES = {
  classic: { name: 'Classic', font: 'Anton', color: '#ffffff', stroke: '#000000', strokeW: 0.13, upper: true, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.12 },
  modern: { name: 'Modern', font: 'Inter', color: '#111111', stroke: '#ffffff', strokeW: 0, upper: false, align: 'left', valign: 'middle', bg: null, shadow: false, line: 1.18 },
  label: { name: 'Label', font: 'Inter', color: '#ffffff', stroke: '#000000', strokeW: 0.16, upper: false, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.15 },
  social: { name: 'Highlight', font: 'Inter', color: '#ffffff', stroke: '#000000', strokeW: 0, upper: false, align: 'center', valign: 'middle', bg: '#111111', shadow: false, line: 1.3 },
  subtitle: { name: 'Subtitle', font: 'Inter', color: '#ffe14d', stroke: '#000000', strokeW: 0.1, upper: false, align: 'center', valign: 'bottom', bg: null, shadow: true, line: 1.2 },
  comic: { name: 'Comic', font: 'Bangers', color: '#ffe14d', stroke: '#1f1a24', strokeW: 0.12, upper: true, align: 'center', valign: 'middle', bg: null, shadow: true, line: 1.08 },
  bubble: { name: 'Speech', font: 'ComicNeue', color: '#1f1a24', stroke: '#ffffff', strokeW: 0, upper: false, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.12 },
  marker: { name: 'Marker', font: 'PermanentMarker', color: '#1f1a24', stroke: '#ffffff', strokeW: 0, upper: false, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.1 },
  pixel: { name: 'Pixel', font: 'PressStart2P', color: '#ffffff', stroke: '#000000', strokeW: 0.16, upper: true, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.4 },
  poster: { name: 'Poster', font: 'LibreCaslon', color: '#ffffff', stroke: '#000000', strokeW: 0, upper: true, align: 'center', valign: 'middle', bg: null, shadow: false, line: 1.15 },
};

export function makeText(style = 'classic', props = {}) {
  const { name, ...look } = TEXT_STYLES[style];
  return { id: uid(), type: 'text', style, text: '', ph: t('Your text'), x: 60, y: 60, w: 880, h: 180, rot: 0, max: 110, opacity: 1, curve: 0, ...look, ...props };
}
export const makePanel = (x, y, w, h, props = {}) => ({ id: uid('p'), x, y, w, h, asset: null, color: '#e9e9ee', fit: 'cover', zoom: 1, ox: 0, oy: 0, rot: 0, flip: false, ...props });

const KEYS = ['top', 'bottom', 'barColor', 'ph', 'gap', 'radius', 'lineColor', 'bg', 'panels', 'objects', 'effects', 'motion', 'out'];

export class MemeDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.assets = new Map();      // id -> { kind: 'art' | 'image' | 'anim' | 'video', … } see media.js
    this.top = 0; this.bottom = 0; this.barColor = '#ffffff';
    this.ph = 750; this.gap = 0; this.radius = 0; this.lineColor = '#ffffff'; this.bg = '#ffffff';
    this.panels = [makePanel(0, 0, 1, 1)];
    this.objects = [];
    this.effects = { ...EFFECTS };
    this.motion = { kind: 'none', amount: 50 };
    this.out = 1200;              // default export width in pixels
    this.load(data);
    this.selection = [];          // object ids; or one panel id in .panel
    this.panel = null;
    this.undoStack = []; this.redoStack = [];
    this.dirty = false; this.fileHandle = null; this.recentId = null;
    this.savedSnap = this.snapshot();
  }

  get height() { return this.top + this.ph + this.bottom; }
  get(id) { return this.objects.find(o => o.id === id) || null; }
  get selected() { return this.selection.map(id => this.get(id)).filter(Boolean); }
  get current() { return this.selected.length === 1 ? this.selected[0] : null; }
  get currentPanel() { return this.panels.find(p => p.id === this.panel) || null; }

  /** A panel's rectangle in units, with the gaps taken off. */
  panelRect(p) {
    const G = this.gap, W = U + G, H = this.ph + G;   // gaps between panels only
    return { x: p.x * W, y: this.top + p.y * H, w: p.w * W - G, h: p.h * H - G };
  }

  data() { return Object.fromEntries(KEYS.map(k => [k, this[k]])); }
  snapshot() { return JSON.stringify(this.data()); }
  load(data) {
    for (const k of KEYS) if (data[k] !== undefined) this[k] = structuredClone(data[k]);
    this.effects = { ...EFFECTS, ...this.effects };
  }

  /** Run fn as one undo step. With { merge: true }, quick repeats of the same label form one step. */
  change(label, fn, { merge = false } = {}) {
    const before = this.snapshot();
    const res = fn(this);
    const last = this.undoStack.at(-1);
    if (merge && last?.label === label && last.merge && !this.redoStack.length && Date.now() - last.time < 1200) {
      last.time = Date.now();
      this.touch({ label });
      return res;
    }
    this.commitFrom(label, before, merge);
    return res;
  }
  commitFrom(label, before, merge = false) {
    if (before !== this.snapshot()) {
      this.undoStack.push({ label, snap: before, time: Date.now(), merge });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.touch({ label });
  }
  touch(detail = {}) {
    this.dirty = this.snapshot() !== this.savedSnap;
    this.selection = this.selection.filter(id => this.get(id));
    if (!this.currentPanel) this.panel = null;
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }
  /** A change that is not finished (dragging): redraw only. */
  live() { this.dispatchEvent(new CustomEvent('live')); }

  select(ids, panel = null) {
    this.selection = [].concat(ids || []);
    this.panel = this.selection.length ? null : panel;
    this.dispatchEvent(new CustomEvent('select'));
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), time: 0 });
    this.load(JSON.parse(s.snap));
    this.touch({ undo: true });
    this.dispatchEvent(new CustomEvent('select'));
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }

  /** snap: the state that was written. Edits made while the file was being written stay unsaved. */
  markSaved(snap = this.snapshot()) { this.savedSnap = snap; this.dirty = this.snapshot() !== snap; this.dispatchEvent(new CustomEvent('saved')); }
  // Bitmaps are not closed here: another meme or the clipboard may share them after copy and paste
  destroy() { this.undoStack = []; this.redoStack = []; this.assets.clear(); }

  // ─── Edits used from several places (call inside change) ───────────────────

  /** Resize a caption bar and move everything below it along. */
  setBar(side, h) {
    h = Math.max(0, Math.round(h));
    if (side === 'top') {
      const d = h - this.top;
      for (const o of this.objects) if (o.y + o.h / 2 > this.top) o.y += d;
      this.top = h;
    } else this.bottom = h;
  }
  /** Change the height of the picture area; objects on it keep their relative place. */
  setPictureHeight(ph) {
    ph = Math.max(100, Math.min(8000, Math.round(ph)));
    const f = ph / this.ph, end = this.top + this.ph;
    for (const o of this.objects) {
      const cy = o.y + o.h / 2;
      if (cy > end) o.y += ph - this.ph;
      else if (cy > this.top) o.y = this.top + (cy - this.top) * f - o.h / 2;
    }
    this.ph = ph;
  }
}
