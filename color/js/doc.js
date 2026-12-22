// doc.js
// The document model. A PaletteDoc is a list of colours plus how they belong together:
// with a harmony rule the colours follow the base colour (slot 0), with rule "custom" each
// one stands alone. Every edit goes through doc.change(label, fn), which records an undo step.
// The picture is kept outside the snapshots, so undo stays small.

import { hexToHsl, hslToHex, harmony, RULES, describe, clamp, angleToHue, hueToAngle, distance, oklchToHex, hexToOklch } from './color.js';
import { t } from './i18n.js';

let counter = 0;
export const uid = (p = 'c') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const MAX_COLORS = 32, MAX_RULE = 10;

const HEX = /^#[0-9a-f]{6}$/i;
/** A colour: exact hex plus HSL, because grey and black forget their hue in hex. */
export function makeColor(hex, extra = {}) {
  const h = hex.toUpperCase();
  return { id: uid(), hex: h, ...hexToHsl(h), name: '', locked: false, ...extra };
}

const KEYS = ['rule', 'wheel', 'spread', 'colors', 'gradient', 'imageId'];

export class PaletteDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.rule = RULES[data.rule] ? data.rule : 'custom';
    this.wheel = data.wheel === 'ryb' ? 'ryb' : 'rgb';
    this.spread = clamp(+data.spread || 30, 10, 60);
    this.colors = (data.colors || []).slice(0, MAX_COLORS)
      .map(c => (typeof c === 'string' ? { hex: c } : c)).filter(c => HEX.test(c?.hex))
      .map(c => {
        const extra = { name: String(c.name || '').slice(0, 80), locked: !!c.locked };
        if (Number.isInteger(c.slot)) extra.slot = c.slot;
        if (Number.isFinite(c.x) && Number.isFinite(c.y)) { extra.x = clamp(c.x); extra.y = clamp(c.y); }
        return makeColor(c.hex, extra);
      });
    if (this.rule !== 'custom' && new Set(this.colors.map(c => c.slot)).size !== this.colors.length) this.colors.forEach((c, i) => { c.slot = i; });
    if (this.rule !== 'custom' && !this.colors.some(c => c.slot === 0)) this.rule = 'custom';
    const g = data.gradient || {};
    this.gradient = { type: ['linear', 'radial', 'conic'].includes(g.type) ? g.type : 'linear', angle: clamp(Number.isFinite(g.angle) ? g.angle : 90, 0, 360), smooth: g.smooth !== false };
    this.images = new Map();         // id -> { id, name, dataUrl, w, h, pixels }
    this.imageId = null;
    this.selected = this.colors[0]?.id || null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.savedSnap = this.snapshot();
  }

  get base() { return this.colors.find(c => c.slot === 0) || this.colors[0]; }
  get current() { return this.colors.find(c => c.id === this.selected) || this.colors[0] || null; }
  get image() { return this.images.get(this.imageId) || null; }
  get hexes() { return this.colors.map(c => c.hex); }
  /** The name shown for a colour: the user's own, its role in the harmony, or a plain description. */
  label(c) {
    if (c.name) return c.name;
    if (this.rule !== 'custom' && c.slot != null) return c.slot ? `${t(RULES[this.rule].label)} ${c.slot}` : t('Base');
    return describeText(c.hex);
  }

  select(id) {
    if (this.selected === id) return;
    this.selected = id;
    this.dispatchEvent(new CustomEvent('select'));
  }

  // ─── Edits (call them inside change()) ─────────────────────────────────────

  /** Recompute the colours that follow the base. */
  derive(count = this.colors.length) {
    if (this.rule === 'custom') return;
    const base = this.base;
    const list = harmony(base, this.rule, { count: clamp(count, 2, MAX_RULE), wheel: this.wheel, spread: this.spread });
    this.colors = this.colors.filter(c => c.slot < list.length);
    list.forEach((hsl, slot) => {
      if (!slot) return;
      const hex = hslToHex(hsl), old = this.colors.find(c => c.slot === slot);
      if (old) Object.assign(old, hsl, { hex }); else this.colors.push({ ...makeColor(hex), ...hsl, slot });
    });
    if (!this.colors.some(c => c.id === this.selected)) this.selected = base.id;
  }

  setRule(rule, count) {
    if (rule === 'custom') { this.detach(); return; }
    const base = this.rule === 'custom' ? this.current : this.base;
    delete base.x; delete base.y;
    const was = this.rule === 'custom' ? 0 : this.colors.length - RULES[this.rule].n;
    this.rule = rule;
    this.colors = [{ ...base, slot: 0 }];
    this.selected = base.id;
    this.derive(count || clamp(RULES[rule].n + Math.max(0, was), 2, MAX_RULE));
  }

  detach() { this.rule = 'custom'; for (const c of this.colors) delete c.slot; }

  /** Set a colour from { h, s, l } or { hex }. The base takes its harmony along; other colours leave it. */
  setColor(id, value) {
    const c = this.colors.find(x => x.id === id);
    if (!c) return;
    if (value.hex) {
      const hsl = hexToHsl(value.hex);
      if (!hsl.s) hsl.h = c.h;
      Object.assign(c, hsl, { hex: value.hex.toUpperCase() });
    } else {
      Object.assign(c, value);
      c.hex = hslToHex(c);
    }
    delete c.x; delete c.y;
    if (this.rule === 'custom') return;
    if (c.slot === 0) this.derive(); else this.detach();
  }

  /** Move a colour on the wheel. In a harmony the whole figure turns with it. */
  moveOnWheel(id, angle, s) {
    const c = this.colors.find(x => x.id === id);
    if (!c) return;
    if (this.rule === 'custom') { this.setColor(id, { h: angleToHue(angle, this.wheel), s }); return; }
    const base = this.base, turn = angle - hueToAngle(c.h, this.wheel);
    base.h = angleToHue(hueToAngle(base.h, this.wheel) + turn, this.wheel);
    base.s = clamp(c === base || c.s < 0.02 ? s : s * base.s / c.s);
    base.hex = hslToHex(base);
    this.derive();
  }

  add(hex, extra = {}) {
    if (this.colors.length >= MAX_COLORS) return null;
    if (this.rule !== 'custom') this.detach();
    const c = makeColor(hex, extra);
    const at = this.colors.findIndex(x => x.id === this.selected);
    this.colors.splice(at < 0 || extra.x != null ? this.colors.length : at + 1, 0, c);
    this.selected = c.id;
    return c;
  }

  remove(id) {
    if (this.colors.length <= 1) return;
    const i = this.colors.findIndex(c => c.id === id);
    if (i < 0) return;
    this.detach();
    this.colors.splice(i, 1);
    if (this.selected === id) this.selected = this.colors[Math.min(i, this.colors.length - 1)].id;
  }

  move(id, to) {
    const i = this.colors.findIndex(c => c.id === id);
    if (i < 0) return;
    const [c] = this.colors.splice(i, 1);
    this.colors.splice(clamp(to, 0, this.colors.length), 0, c);
  }

  /** Replace all colours; entries are hex strings or { hex, name, x, y }. */
  replace(list, { rule = 'custom' } = {}) {
    this.rule = rule;
    this.colors = list.slice(0, MAX_COLORS).map((c, i) => {
      const { hex, ...extra } = typeof c === 'string' ? { hex: c } : c;
      return makeColor(hex, rule === 'custom' ? extra : { ...extra, slot: i });
    });
    this.selected = this.colors[0]?.id || null;
  }

  /** New random palette around the locked colours. */
  shuffle() {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const rules = Object.keys(RULES);
    const locked = this.colors.filter(c => c.locked);
    if (!locked.length) {
      const rule = this.rule === 'custom' ? null : this.rule;
      const hsl = { h: rnd(0, 360), s: rnd(0.45, 0.92), l: rnd(0.4, 0.66) };
      if (rule) {
        const b = this.base;
        Object.assign(b, hsl, { hex: hslToHex(hsl) });
        this.derive();
        return;
      }
    }
    const from = locked[0] ? hexToOklch(locked[0].hex) : { L: rnd(0.45, 0.7), C: rnd(0.08, 0.2), H: rnd(0, 360) };
    const offs = RULES[rules[Math.floor(rnd(0, rules.length))]].offsets(30);
    this.detach();
    const n = this.colors.length, turn = Math.floor(rnd(0, offs.length));
    const Ls = Array.from({ length: n }, (_, i) => 0.28 + 0.66 * (i + rnd(0.1, 0.9)) / n);
    if (Math.random() < 0.5) Ls.reverse();
    this.colors.forEach((c, i) => {
      if (c.locked) return;
      let hex;
      for (let k = 0; k < 12; k++) {
        const L = Ls[i];
        hex = oklchToHex({ L, C: Math.max(from.C, 0.05) * rnd(0.45, 1.15) * (L > 0.88 ? 0.35 : 1), H: from.H + offs[(i + turn) % offs.length] + rnd(-10, 10) });
        if (this.colors.every(o => o === c || distance(o.hex, hex) > 0.06)) break;
      }
      Object.assign(c, hexToHsl(hex), { hex, name: '' });
      delete c.x; delete c.y;
    });
  }

  setImage(img) { const id = uid('i'); this.images.set(id, { ...img, id }); this.imageId = id; }
  removeImage() { this.imageId = null; for (const c of this.colors) { delete c.x; delete c.y; } }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() { return JSON.stringify(Object.fromEntries(KEYS.map(k => [k, this[k]]))); }
  restore(snap) {
    Object.assign(this, JSON.parse(snap));
    if (!this.colors.some(c => c.id === this.selected)) this.selected = this.colors[0]?.id || null;
  }

  /** Run fn as one undoable step. With { merge: true }, quick repeats of the same label form one step. */
  change(label, fn, { merge = false } = {}) {
    const before = this.snapshot();
    const res = fn(this);
    const last = this.undoStack.at(-1);
    if (before !== this.snapshot()) {
      if (merge && last?.label === label && !this.redoStack.length && Date.now() - last.time < 1200) last.time = Date.now();
      else {
        this.undoStack.push({ label, snap: before, time: Date.now() });
        if (this.undoStack.length > 200) this.undoStack.shift();
        this.redoStack = [];
      }
    }
    this.touch({ label });
    return res;
  }

  touch(detail = {}) {
    this.dirty = this.snapshot() !== this.savedSnap;
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), time: 0 });
    this.restore(s.snap);
    this.touch();
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }

  markSaved() {
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  toJSON() {
    const img = this.image;
    return {
      app: 'colorstudio', version: 1, name: this.name.replace(/\.palette$/i, ''),
      rule: this.rule, wheel: this.wheel, spread: this.spread, gradient: this.gradient,
      colors: this.colors.map(({ hex, name, locked, slot, x, y }) => ({ hex, name: name || undefined, locked: locked || undefined, slot, x, y })),
      image: img ? { name: img.name, dataUrl: img.dataUrl } : undefined,
    };
  }
}

/** "Blue, dark" in the user's language. */
export function describeText(hex) {
  const [name, shade] = describe(hex);
  return shade ? `${t(name)}, ${t(shade)}` : t(name);
}
