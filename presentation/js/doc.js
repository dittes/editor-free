// doc.js
// DeckDoc: the presentation model. Every change goes through doc.change(label, fn),
// which records an undo step and tells the interface what happened.
//
// deck = { aspect: '16:9'|'4:3', theme: {id, name, colors, headingFont, bodyFont}, footer: null|{num, text, skipTitle}, slides: [slide] }
// slide = { id, layout, background: null|{type:'color', color}|{type:'gradient', from, to, angle}|{type:'image', src},
//           transition: 'none'|'fade'|'slide'|'zoom', hidden, notes, objects: [obj] }
// Objects may carry anim (see anim.js) and group: an id shared by the objects of a group.
// A video object holds the id of its file in media.js, never the file itself.
// obj positions (x, y, w, h) are fractions (0–1) of the slide; font sizes are points on a
// slide 7.5 in (540 pt) high, so they scale with the slide and map 1:1 to PowerPoint.

import { themeById, cloneTheme } from './themes.js';

let seq = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const ASPECTS = { '16:9': { w: 1280, h: 720, inW: 12192000 / 914400, inH: 7.5 }, '4:3': { w: 960, h: 720, inW: 10, inH: 7.5 } };
export const PT = 0.75; // design pixel → point (720 px = 540 pt)

const clone = v => JSON.parse(JSON.stringify(v));

// ─── Text helpers ─────────────────────────────────────────────────────────────

/** Paragraphs from plain text: one paragraph per line. Lines starting with "- " or "• " become bullets. */
export function paras(text, { bullets = false, align = 'left', b = false, color = null } = {}) {
  return String(text ?? '').split('\n').map(line => {
    let bullet = bullets ? 'bullet' : null, level = 0;
    const m = /^(\s*)([-•*]|\d+\.)\s+(.*)$/.exec(line);
    if (m && (bullets || m[2] !== '*')) { bullet = /\d/.test(m[2]) ? 'number' : 'bullet'; level = Math.min(4, Math.floor(m[1].length / 2)); line = m[3]; }
    return { runs: [{ t: line, ...(b ? { b: true } : {}), ...(color ? { color } : {}) }], align, bullet, level };
  });
}

export const plainText = ps => (ps || []).map(p => p.runs.map(r => r.t).join('')).join('\n');

// ─── Object factories ─────────────────────────────────────────────────────────

export function newText(o = {}) {
  return { id: uid(), type: 'text', x: 0.1, y: 0.1, w: 0.5, h: 0.15, rot: 0, paras: paras(''), font: 'body', size: 24, color: 'text', valign: 'top', lineHeight: 1.2, fill: null, stroke: null, strokeW: 0, radius: 0, shadow: false, ...o };
}
export function newShape(shape = 'rect', o = {}) {
  const line = shape === 'line' || shape === 'arrow';
  return { id: uid(), type: 'shape', shape, x: 0.35, y: 0.35, w: 0.3, h: line ? 0 : 0.3, rot: 0, fill: line ? null : 'accent', stroke: line ? 'accent' : null, strokeW: line ? 3 : 0, radius: shape === 'roundRect' ? 0.15 : 0, shadow: false, flipH: false, flipV: false, paras: null, font: 'body', size: 20, color: null, valign: 'middle', lineHeight: 1.2, ...o };
}
export function newImage(src, o = {}) {
  return { id: uid(), type: 'image', src, x: 0.3, y: 0.25, w: 0.4, h: 0.5, rot: 0, fit: 'cover', radius: 0, stroke: null, strokeW: 0, shadow: false, ...o };
}
/** media: id in media.js; vw × vh: size of the video; start/end: trim in seconds (end null = to the end). */
export function newVideo(o = {}) {
  return { id: uid(), type: 'video', media: null, name: '', poster: null, vw: 16, vh: 9, dur: 0, playable: true, x: 0.2, y: 0.2, w: 0.6, h: 0.6, rot: 0, play: 'click', start: 0, end: null, loop: false, muted: false, fit: 'cover', crop: null, radius: 0, stroke: null, strokeW: 0, shadow: false, ...o };
}
export function newTable(rows = 3, cols = 3, o = {}) {
  const data = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r === 0 ? `Column ${c + 1}` : '')));
  return { id: uid(), type: 'table', x: 0.1, y: 0.3, w: 0.8, h: 0.08 * rows, rot: 0, rows: data, header: true, banded: true, size: 16, font: 'body', headerFill: 'accent', ...o };
}
export function newChart(o = {}) {
  return {
    id: uid(), type: 'chart', chart: 'column', x: 0.15, y: 0.25, w: 0.7, h: 0.62, rot: 0, title: '', legend: true, labels: true, stacked: false, palette: 'theme',
    data: { categories: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ name: 'Revenue', values: [120, 150, 180, 240] }, { name: 'Costs', values: [90, 100, 115, 130] }], fmt: '' },
    ...o,
  };
}

export function newSlide(o = {}) {
  return { id: uid('s'), layout: 'blank', background: null, transition: 'fade', hidden: false, notes: '', objects: [], ...o };
}

/** Bounding box (fractions) of several objects. */
export function bounds(objs) {
  if (!objs.length) return null;
  const x1 = Math.min(...objs.map(o => o.x)), y1 = Math.min(...objs.map(o => o.y));
  const x2 = Math.max(...objs.map(o => o.x + o.w)), y2 = Math.max(...objs.map(o => o.y + o.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// ─── The document ─────────────────────────────────────────────────────────────

export class DeckDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.aspect = data.aspect || '16:9';
    this.theme = data.theme ? clone(data.theme) : cloneTheme(themeById('coral'));
    this.footer = data.footer ? clone(data.footer) : null;
    this.slides = (data.slides?.length ? data.slides : [newSlide()]).map(s => ({ ...newSlide(), ...s, objects: (s.objects || []).map(o => ({ ...o, id: o.id || uid() })) }));
    this.slideId = this.slides[0].id;
    this.selection = [];
    this.undoStack = [];
    this.redoStack = [];
    this.version = 0;
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.format = data.format || null;
    this.isNew = false;
  }

  get size() { return ASPECTS[this.aspect] || ASPECTS['16:9']; }
  get slide() { return this.slideById(this.slideId) || this.slides[0]; }
  get slideIndex() { return this.slides.indexOf(this.slide); }
  slideById(id) { return this.slides.find(s => s.id === id); }
  objById(id, slide = null) {
    if (slide) return slide.objects.find(o => o.id === id);
    for (const s of this.slides) { const o = s.objects.find(x => x.id === id); if (o) return o; }
    return null;
  }
  slideOf(objId) { return this.slides.find(s => s.objects.some(o => o.id === objId)); }
  get selected() { const s = this.slide; return this.selection.map(id => s.objects.find(o => o.id === id)).filter(Boolean); }

  data() { return { aspect: this.aspect, theme: this.theme, footer: this.footer, slides: this.slides }; }
  snapshot() { return JSON.stringify({ aspect: this.aspect, theme: this.theme, footer: this.footer, slides: this.slides, slideId: this.slideId, selection: this.selection }); }
  restore(snap) {
    const d = JSON.parse(snap);
    this.aspect = d.aspect; this.theme = d.theme; this.footer = d.footer; this.slides = d.slides;
    this.slideId = this.slideById(d.slideId) ? d.slideId : this.slides[0].id;
    this.selection = d.selection.filter(id => this.slide.objects.some(o => o.id === id));
  }

  /** Every edit goes through here: one undo step, one change event. */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    let result;
    try { result = fn(); } catch (err) { this.restore(before); throw err; }
    if (this.snapshot() === before) return result;
    const last = this.undoStack.at(-1);
    // Typing and nudging merge into one step while they continue
    if (detail.merge && last && last.merge === detail.merge && Date.now() - last.time < 1200) last.time = Date.now();
    else this.undoStack.push({ label, snap: before, merge: detail.merge || null, time: Date.now() });
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    this.dirty = true;
    this.dispatchEvent(new CustomEvent('change', { detail: { label, ...detail } }));
    return result;
  }

  emitChange(detail = {}) { this.version++; this.dispatchEvent(new CustomEvent('change', { detail })); }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version++; this.dirty = true;
    this.dispatchEvent(new CustomEvent('change', { detail: { label: step.label, undo: true } }));
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot(), time: 0 });
    this.restore(step.snap);
    this.version++; this.dirty = true;
    this.dispatchEvent(new CustomEvent('change', { detail: { label: step.label, redo: true } }));
    return step.label;
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get undoLabel() { return this.undoStack.at(-1)?.label; }
  get redoLabel() { return this.redoStack.at(-1)?.label; }

  markSaved() { this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  destroy() { this.slides = []; }

  // ─── Selection (not an undo step) ──────────────────────────────────────────

  select(ids) {
    this.selection = [...new Set(ids)].filter(id => this.slide.objects.some(o => o.id === id));
    this.dispatchEvent(new CustomEvent('selection'));
  }
  goto(slideId) {
    if (!this.slideById(slideId) || slideId === this.slideId) return;
    this.slideId = slideId;
    this.selection = [];
    this.dispatchEvent(new CustomEvent('slide'));
  }

  // ─── Slides (call inside change) ───────────────────────────────────────────

  insertSlide(slide, at = this.slideIndex + 1) {
    this.slides.splice(Math.max(0, Math.min(at, this.slides.length)), 0, slide);
    this.slideId = slide.id;
    this.selection = [];
    return slide;
  }
  duplicateSlide(id) {
    const s = this.slideById(id);
    const copy = clone(s);
    copy.id = uid('s');
    copy.objects = cloneObjects(copy.objects);
    return this.insertSlide(copy, this.slides.indexOf(s) + 1);
  }
  deleteSlides(ids) {
    const keep = this.slides.filter(s => !ids.includes(s.id));
    if (!keep.length) keep.push(newSlide());
    const i = this.slideIndex;
    this.slides = keep;
    if (!this.slideById(this.slideId)) this.slideId = this.slides[Math.min(i, this.slides.length - 1)].id;
    this.selection = [];
  }
  moveSlide(id, to) {
    const i = this.slides.findIndex(s => s.id === id);
    if (i < 0) return;
    const [s] = this.slides.splice(i, 1);
    this.slides.splice(Math.max(0, Math.min(to, this.slides.length)), 0, s);
  }

  // ─── Objects (call inside change) ──────────────────────────────────────────

  addObject(obj, slide = this.slide) { slide.objects.push(obj); return obj; }
  removeObjects(ids, slide = this.slide) {
    slide.objects = slide.objects.filter(o => !ids.includes(o.id));
    this.selection = this.selection.filter(id => !ids.includes(id));
  }
  patch(ids, patch, slide = this.slide) {
    for (const o of slide.objects) if (ids.includes(o.id)) Object.assign(o, typeof patch === 'function' ? patch(o) : patch);
  }
  zOrder(ids, how, slide = this.slide) {
    const objs = slide.objects;
    const picked = objs.filter(o => ids.includes(o.id));
    const rest = objs.filter(o => !ids.includes(o.id));
    if (how === 'front') slide.objects = [...rest, ...picked];
    else if (how === 'back') slide.objects = [...picked, ...rest];
    else {
      const arr = [...objs];
      const order = how === 'forward' ? [...arr.keys()].reverse() : [...arr.keys()];
      for (const i of order) {
        if (!ids.includes(arr[i].id)) continue;
        const j = how === 'forward' ? i + 1 : i - 1;
        if (j < 0 || j >= arr.length || ids.includes(arr[j].id)) continue;
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      slide.objects = arr;
    }
  }
  /** These objects and everything grouped with them. */
  withGroups(ids, slide = this.slide) {
    const groups = new Set(slide.objects.filter(o => o.group && ids.includes(o.id)).map(o => o.group));
    return slide.objects.filter(o => ids.includes(o.id) || groups.has(o.group)).map(o => o.id);
  }
  group(ids, slide = this.slide) {
    const picked = slide.objects.filter(o => ids.includes(o.id));
    const group = uid('g');
    picked.forEach(o => { o.group = group; });
    // The group's objects lie directly above each other, where the topmost one was
    const top = slide.objects.indexOf(picked.at(-1));
    const rest = o => !ids.includes(o.id);
    slide.objects = [...slide.objects.slice(0, top + 1).filter(rest), ...picked, ...slide.objects.slice(top + 1).filter(rest)];
  }
  ungroup(ids, slide = this.slide) { for (const o of slide.objects) if (ids.includes(o.id)) delete o.group; }
  /** Units to line up: single objects, and groups as one. */
  units(ids, slide = this.slide) {
    const map = new Map();
    for (const o of slide.objects) if (ids.includes(o.id)) { const k = o.group || o.id; map.set(k, [...(map.get(k) || []), o]); }
    return [...map.values()].map(objs => ({ objs, ...bounds(objs), to(p, v) { const d = v - this[p]; for (const o of objs) o[p] += d; } }));
  }
  /** Align selected objects to each other, or to the slide when only one is selected. */
  align(ids, how, slide = this.slide) {
    const units = this.units(ids, slide);
    const box = units.length > 1 ? bounds(units) : { x: 0, y: 0, w: 1, h: 1 };
    for (const u of units) {
      if (how === 'left') u.to('x', box.x);
      if (how === 'center') u.to('x', box.x + (box.w - u.w) / 2);
      if (how === 'right') u.to('x', box.x + box.w - u.w);
      if (how === 'top') u.to('y', box.y);
      if (how === 'middle') u.to('y', box.y + (box.h - u.h) / 2);
      if (how === 'bottom') u.to('y', box.y + box.h - u.h);
    }
  }
  distribute(ids, axis, slide = this.slide) {
    const units = this.units(ids, slide);
    if (units.length < 3) return;
    const [p, s] = axis === 'h' ? ['x', 'w'] : ['y', 'h'];
    units.sort((a, b) => a[p] - b[p]);
    const first = units[0], last = units.at(-1);
    const gap = (last[p] + last[s] - first[p] - units.reduce((n, u) => n + u[s], 0)) / (units.length - 1);
    let pos = first[p];
    for (const u of units) { u.to(p, pos); pos += u[s] + gap; }
  }
}

/** Deep copy of objects with fresh ids (for paste and duplicate); groups stay groups of their own. */
export function cloneObjects(objs, offset = 0) {
  const groups = new Map();
  return objs.map(o => {
    const c = { ...clone(o), id: uid(), x: o.x + offset, y: o.y + offset };
    if (o.group) { if (!groups.has(o.group)) groups.set(o.group, uid('g')); c.group = groups.get(o.group); }
    return c;
  });
}
