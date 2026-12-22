// ops.js
// Edits to layers and frames. Everything goes through doc.change(), so every edit can be undone.

import { t } from './i18n.js';
import { AnimDoc, uid, textLayer, shapeLayer, layerBase } from './doc.js';
import { frameAt, frameStart, totalOf, makeCanvas, poseAt } from './render.js';
import { framesLayer } from './formats.js';
import { ensureFont } from './text.js';
import { SHAPES } from './shapes.js';

// ─── Layers ───────────────────────────────────────────────────────────────────

export const layerName = l => l.name || (l.type === 'text' ? l.text.replace(/\s+/g, ' ').trim().slice(0, 40) || t('Text') : l.type === 'shape' ? t(SHAPES[l.shape]?.name || 'Symbol') : l.type === 'image' ? t('Picture') : t('Frames'));

export function add(doc, l, label = 'Add layer') { doc.change(label, s => { s.layers.push(l); doc.sel = [l.id]; doc.key = null; }); return l; }
export function addText(doc, patch = {}) { const l = textLayer(doc.s, { text: t('Your text'), fill: lightText(doc) ? '#ffffff' : '#1f2937', ...patch }); void ensureFont(l.font); return add(doc, l, 'Add text'); }
export const addShape = (doc, shape, patch = {}) => add(doc, shapeLayer(doc.s, shape, patch), 'Add shape');
export function addPicture(doc, canvas, name, blob = null, at = null) {
  const { s } = doc, k = Math.min(1, s.w * 0.8 / canvas.width, s.h * 0.8 / canvas.height);
  return add(doc, layerBase(s, { type: 'image', name, asset: doc.addAsset(canvas, blob), w: canvas.width * k, h: canvas.height * k, radius: 0, ...(at ? { pos: [at.x, at.y] } : {}) }), 'Add picture');
}
export function addFrames(doc, a, name) {
  const { s } = doc, k = Math.min(1, s.w / a.width, s.h / a.height), l = framesLayer(s, c => doc.addAsset(c), a.frames, a.width * k, a.height * k, { name });
  const long = l.end > s.dur && s.layers.length === 0;
  doc.change('Add animation', q => { if (long) q.dur = l.end; else l.end = q.dur; q.layers.push(l); doc.sel = [l.id]; });
  return l;
}
/** An empty layer for drawing frame by frame. */
export function addDrawing(doc, delay = 120, count = 1) {
  const { s } = doc, l = framesLayer(s, () => null, Array.from({ length: count }, () => ({ canvas: null, delay })), s.w, s.h, { name: t('Drawing') });
  const only = !s.layers.length;
  doc.change('New drawing', q => { if (only) q.dur = l.end; else l.end = q.dur; q.layers.push(l); doc.sel = [l.id]; });
  if (only) doc.seek(0);
  return l;
}
function lightText(doc) { const c = doc.s.bg; if (!c) return false; const n = parseInt(c.slice(1), 16); return ((n >> 16) * 3 + ((n >> 8) & 255) * 6 + (n & 255)) / 10 < 120; }

const each = (doc, label, fn, opts) => { const ids = [...doc.sel]; if (ids.length) doc.change(label, s => { for (const l of s.layers) if (ids.includes(l.id)) fn(l, s); }, opts); };
export { each };
export function remove(doc) { const ids = new Set(doc.selected.filter(l => !l.locked).map(l => l.id)); if (ids.size) doc.change('Delete layer', s => { s.layers = s.layers.filter(l => !ids.has(l.id)); }); }
export function duplicate(doc) {
  if (!doc.sel.length) return;
  doc.change('Duplicate', s => { const made = []; for (const l of doc.selected) { const c = structuredClone(l); c.id = uid('l'); c.pos = c.pos.map(v => v + 16); if (c.keys.pos) c.keys.pos.forEach(k => { k.v = k.v.map(v => v + 16); }); s.layers.splice(s.layers.findIndex(x => x.id === l.id) + 1, 0, c); made.push(c.id); } doc.sel = made; });
}
export function reorder(doc, by) {
  if (!doc.sel.length) return;
  doc.change('Change order', s => {
    const on = l => doc.sel.includes(l.id), a = s.layers;
    if (Math.abs(by) > 1) { const up = by > 0; s.layers = up ? [...a.filter(l => !on(l)), ...a.filter(on)] : [...a.filter(on), ...a.filter(l => !on(l))]; return; }
    if (by > 0) { for (let i = a.length - 2; i >= 0; i--) if (on(a[i]) && !on(a[i + 1])) [a[i], a[i + 1]] = [a[i + 1], a[i]]; } else for (let i = 1; i < a.length; i++) if (on(a[i]) && !on(a[i - 1])) [a[i], a[i - 1]] = [a[i - 1], a[i]];
  });
}
export function align(doc, how) {
  const list = doc.selected.filter(l => !l.locked), time = doc.t;
  if (!list.length) return;
  const box = l => { const p = poseAt(doc.s, l, time), r = p.rot * Math.PI / 180, w = Math.abs(p.w * p.scale[0]), h = Math.abs(p.h * p.scale[1]), W = (Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r))) / 2, H = (Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r))) / 2; return { x: p.pos[0], y: p.pos[1], W, H }; };
  const all = list.map(box), one = list.length < 2;
  const area = one ? [0, 0, doc.s.w, doc.s.h] : [Math.min(...all.map(b => b.x - b.W)), Math.min(...all.map(b => b.y - b.H)), Math.max(...all.map(b => b.x + b.W)), Math.max(...all.map(b => b.y + b.H))];
  doc.change('Align', s => list.forEach((o, i) => {
    const l = s.layers.find(x => x.id === o.id), b = all[i], [x0, y0, x1, y1] = area;
    const x = { left: x0 + b.W, center: (x0 + x1) / 2, right: x1 - b.W }[how] ?? b.x, y = { top: y0 + b.H, middle: (y0 + y1) / 2, bottom: y1 - b.H }[how] ?? b.y;
    shift(l, x - b.x, y - b.y);
  }));
}
/** Moves a layer together with all its position keyframes. */
export function shift(l, dx, dy) { if (l.keys.pos?.length) l.keys.pos.forEach(k => { k.v = [k.v[0] + dx, k.v[1] + dy]; }); else l.pos = [l.pos[0] + dx, l.pos[1] + dy]; }

/** Cut a layer in two at the playhead. */
export function split(doc) {
  const at = doc.t, list = doc.selected.filter(l => !l.locked && at > l.start + 1 && at < l.end - 1);
  if (!list.length) return false;
  doc.change('Split', s => { for (const o of list) {
    const l = s.layers.find(x => x.id === o.id), c = structuredClone(l), d = at - l.start;
    const total = l.type === 'frames' ? totalOf(l) : 0, single = l.once || l.end - l.start <= total + 2;
    c.id = uid('l'); c.start = at; l.end = at; c.anim.in = null; l.anim.out = null;
    for (const k of Object.values(c.keys)) for (const q of k) q.t -= d;
    if (total && single) { const [a, b] = cutFrames(l.frames, d); l.frames = a; c.frames = b.map(f => ({ ...f, id: uid('f') })); }
    else if (total && d % total > 0.5 && d % total < total - 0.5) {
      // Repeating frames: the second part keeps the whole cycle and starts it where the cut was
      const [a, b] = cutFrames(l.frames, d % total);
      c.frames = [...b, ...a].map(f => ({ ...f, id: uid('f') }));
    }
    s.layers.splice(s.layers.indexOf(l) + 1, 0, c); doc.sel = [c.id];
  } });
  return true;
}
function cutFrames(frames, at) { const a = [], b = []; let n = 0; for (const f of frames) { const e = n + f.delay; if (e <= at + 0.5) a.push(f); else if (n >= at - 0.5) b.push(f); else { a.push({ ...f, delay: at - n }); b.push({ ...f, delay: e - at }); } n = e; } return [a.length ? a : [{ ...frames[0], delay: 20 }], b.length ? b : [{ ...frames.at(-1), delay: 20 }]]; }

// ─── Project ──────────────────────────────────────────────────────────────────

/** Change the length. stretch: everything plays faster or slower; otherwise layers that reached the end still do. */
export function setDuration(doc, dur, stretch = false) {
  dur = Math.max(20, Math.min(36e5, dur));
  const old = doc.s.dur;
  if (Math.abs(dur - old) < 0.5) return;
  doc.change(stretch ? 'Change speed' : 'Change length', s => {
    s.dur = dur;
    const k = dur / old;
    for (const l of s.layers) {
      if (stretch) {
        l.start *= k; l.end *= k;
        for (const list of Object.values(l.keys)) for (const q of list) q.t *= k;
        for (const a of ['in', 'out']) if (l.anim[a]) l.anim[a].dur *= k;
        if (l.anim.loop) l.anim.loop.period *= k;
        if (l.frames) for (const f of l.frames) f.delay = Math.max(10, f.delay * k);
      } else if (l.end >= old - 2) l.end = dur; else if (l.end > dur) l.end = dur;
      if (l.start >= l.end - 10) l.start = Math.max(0, l.end - Math.min(l.end, 100));
    }
  }, { merge: 'dur' });
}
export function setSize(doc, w, h, mode = 'scale') {
  const { w: W, h: H } = doc.s, kx = w / W, ky = h / H, k = mode === 'fill' ? Math.max(kx, ky) : Math.min(kx, ky);
  doc.change('Change size', s => {
    s.w = w; s.h = h;
    if (mode === 'canvas') { for (const l of s.layers) shift(l, (w - W) / 2, (h - H) / 2); return; }
    for (const l of s.layers) scaleLayer(l, k, (w - W * k) / 2, (h - H * k) / 2);
  });
}
function scaleLayer(l, k, dx, dy) {
  const at = p => [p[0] * k + dx, p[1] * k + dy];
  l.pos = at(l.pos); l.keys.pos?.forEach(q => { q.v = at(q.v); });
  l.blur *= k; l.keys.blur?.forEach(q => { q.v *= k; });
  if (l.type === 'text') { l.size *= k; if (l.box) { if (l.box.pad != null) l.box.pad *= k; if (l.box.radius != null) l.box.radius *= k; } } else { l.w *= k; l.h *= k; if (l.radius) l.radius *= k; }
  if (l.strokeW) l.strokeW *= k;
  if (l.shadow) { l.shadow.x *= k; l.shadow.y *= k; l.shadow.blur *= k; }
}
export function crop(doc, r) { doc.change('Crop', s => { s.w = Math.round(r.w); s.h = Math.round(r.h); for (const l of s.layers) shift(l, -Math.round(r.x), -Math.round(r.y)); }); }
export function flipAll(doc, axis) { doc.change(axis === 'x' ? 'Flip horizontally' : 'Flip vertically', s => { const i = axis === 'x' ? 0 : 1, size = axis === 'x' ? s.w : s.h; for (const l of s.layers) { const f = p => { const q = [...p]; q[i] = size - q[i]; return q; }, g = v => { const q = [...v]; q[i] = -q[i]; return q; }; l.pos = f(l.pos); l.keys.pos?.forEach(k => { k.v = f(k.v); }); l.scale = g(l.scale); l.keys.scale?.forEach(k => { k.v = g(k.v); }); l.rot = -l.rot; l.keys.rot?.forEach(k => { k.v = -k.v; }); } }); }
export function rotateAll(doc, dir) { doc.change(dir > 0 ? 'Rotate right' : 'Rotate left', s => { const { w, h } = s, at = p => (dir > 0 ? [h - p[1], p[0]] : [p[1], w - p[0]]); s.w = h; s.h = w; for (const l of s.layers) { l.pos = at(l.pos); l.keys.pos?.forEach(k => { k.v = at(k.v); }); l.rot += 90 * dir; l.keys.rot?.forEach(k => { k.v += 90 * dir; }); } }); }

// ─── Frames ───────────────────────────────────────────────────────────────────

const current = (doc, l) => l.frames[frameAt(l, Math.max(0, Math.min(l.end - l.start - 0.1, doc.t - l.start)))];
/** The chosen frames, or the one at the playhead. */
export function picked(doc) {
  const l = doc.strip;
  if (!l) return [];
  const p = doc.pick?.layer === l.id ? l.frames.filter(f => doc.pick.ids.has(f.id)) : [];
  return p.length ? p : [current(doc, l)].filter(Boolean);
}
export function choose(doc, ids, anchor = null) { const l = doc.strip; doc.pick = l ? { layer: l.id, ids: new Set(ids), anchor: anchor ?? [...ids].at(-1) } : null; doc.dispatchEvent(new CustomEvent('change', { detail: { select: true, frames: true } })); }
export function toFrame(doc, i) { const l = doc.strip; if (l) doc.seek(Math.min(l.start + frameStart(l, Math.max(0, Math.min(l.frames.length - 1, i))) + 0.01, doc.s.dur - 0.01)); }

function edit(doc, label, fn, after) {
  const l = doc.strip;
  if (!l || l.locked) return;
  let at = null;
  doc.change(label, s => { const q = s.layers.find(x => x.id === l.id), before = totalOf(q); at = fn(q, s); if (!q.frames.length) q.frames = [{ id: uid('f'), asset: null, delay: 100 }]; AnimDoc.refit(s, q, before); });
  if (at != null) { toFrame(doc, at); const q = doc.strip; choose(doc, [q.frames[Math.max(0, Math.min(q.frames.length - 1, at))].id]); }
  after?.();
}
const chosenSet = doc => new Set(picked(doc).map(f => f.id));

export function addFrame(doc, { copy = false } = {}) {
  const l = doc.strip;
  if (!l) return;
  const list = picked(doc), last = l.frames.findIndex(f => f.id === list.at(-1).id);
  edit(doc, copy ? 'Duplicate frame' : 'New frame', q => { const made = (copy ? list : [list.at(-1)]).map(f => ({ id: uid('f'), asset: copy ? f.asset : null, delay: f.delay })); q.frames.splice(last + 1, 0, ...made); return last + made.length; });
}
export function insertPictures(doc, canvases) {
  const l = doc.strip, last = l.frames.findIndex(f => f.id === picked(doc).at(-1).id);
  edit(doc, 'Add picture', q => {
    const W = Math.round(q.w), H = Math.round(q.h), made = canvases.map(c => { const k = Math.min(W / c.width, H / c.height), o = makeCanvas(W, H), x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, (W - c.width * k) / 2, (H - c.height * k) / 2, c.width * k, c.height * k); return { id: uid('f'), asset: doc.addAsset(o), delay: q.frames[last]?.delay || 200 }; });
    const empty = q.frames.length === 1 && !q.frames[0].asset;
    q.frames.splice(empty ? 0 : last + 1, empty ? 1 : 0, ...made);
    return empty ? 0 : last + made.length;
  });
}
export function deleteFrames(doc) { const l = doc.strip, ids = l && chosenSet(doc); if (!l) return; if (l.frames.length <= ids.size) { edit(doc, 'Delete frames', q => { q.frames = []; return 0; }); return; } const first = l.frames.findIndex(f => ids.has(f.id)); edit(doc, 'Delete frames', q => { q.frames = q.frames.filter(f => !ids.has(f.id)); return Math.min(first, q.frames.length - 1); }); }
export function keepFrames(doc) { const ids = chosenSet(doc); edit(doc, 'Keep only these frames', q => { q.frames = q.frames.filter(f => ids.has(f.id)); return 0; }); }
export function moveFrames(doc, to) { const ids = chosenSet(doc); edit(doc, 'Move frames', q => { const mv = q.frames.filter(f => ids.has(f.id)), before = q.frames.slice(0, to).filter(f => !ids.has(f.id)).length, rest = q.frames.filter(f => !ids.has(f.id)); rest.splice(before, 0, ...mv); q.frames = rest; return null; }); choose(doc, ids); toFrame(doc, doc.strip.frames.findIndex(f => ids.has(f.id))); }
/** Works on the chosen frames when there are several, otherwise on all. */
const scope = (doc, q) => { const ids = chosenSet(doc); return ids.size > 1 ? q.frames.filter(f => ids.has(f.id)) : q.frames; };
export function reverseFrames(doc) { edit(doc, 'Reverse', q => { const list = scope(doc, q), back = [...list].reverse(), set = new Set(list); let i = 0; q.frames = q.frames.map(f => (set.has(f) ? back[i++] : f)); return null; }); }
export function boomerang(doc) { edit(doc, 'Boomerang', q => { const list = q.frames; q.frames = [...list, ...list.slice(1, -1).reverse().map(f => ({ ...f, id: uid('f') }))]; return null; }); }
export function thin(doc, n) { edit(doc, 'Remove frames', q => { const out = []; q.frames.forEach((f, i) => { if (i % n === 0) out.push({ ...f }); else out.at(-1).delay += f.delay; }); q.frames = out; return 0; }); }
export function setDelay(doc, ms, all = false) { const ids = all ? null : chosenSet(doc); edit(doc, 'Frame duration', q => { for (const f of q.frames) if (!ids || ids.has(f.id)) f.delay = Math.max(10, Math.min(6e5, ms)); return null; }); }
export function speed(doc, k) { edit(doc, 'Change speed', q => { for (const f of scope(doc, q)) f.delay = Math.max(10, f.delay / k); return null; }); }
/** Joins neighbours that look the same. Returns how many went. */
export function mergeSame(doc) {
  const l = doc.strip, look = f => { const c = f.asset && doc.asset(f.asset); if (!c) return ''; const s = makeCanvas(64, 64), x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 64, 64); return x.getImageData(0, 0, 64, 64).data; };
  const px = l.frames.map(look), same = (a, b) => { if (!a || !b) return a === b; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 6) return false; return true; };
  const keep = []; let gone = 0, ref = null;
  l.frames.forEach((f, i) => { if (ref != null && same(px[ref], px[i])) { keep.at(-1).delay += f.delay; gone++; } else { keep.push({ ...f }); ref = i; } });
  if (gone) edit(doc, 'Remove duplicates', q => { q.frames = keep; return 0; });
  return gone;
}
