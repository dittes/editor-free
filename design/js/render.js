// render.js
// Turns objects into a small tree of drawing steps and draws it on a canvas. Exports to SVG and PDF (export.js) use the
// same tree, so a file looks exactly like the screen.
//
//   { k: 'p', d, fill, stroke, sw, dash, cap, join, rule, op, box }   outline; box = [x, y, w, h] that gradients span
//   { k: 'i', asset, adj, x, y, w, h }                                picture
//   { k: 's', text, x, y, a, size, wt, it, fill }                     letters no bundled font has, by the computer's fonts
//   { k: 'g', m, clip, rule, op, kids }                               group with a matrix and a cut

import * as fonts from './fonts.js';
import { first, gradientLine } from './paint.js';
import { shapePath, shapeRule } from './shapes.js';
import { outline } from './text.js';
import { artOf } from './art.js';
import { qrPath, isReady } from './qr.js';
import { calendarKids } from './calendar.js';
import { picture } from './pictures.js';

export const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const inverse = m => { const d = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** From an object's own box (0,0 – w,h) to the page. */
export function matrix(o) {
  const a = (o.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), fx = o.fx ? -1 : 1, fy = o.fy ? -1 : 1;
  const m = [c * fx, s * fx, -s * fy, c * fy, o.x + o.w / 2, o.y + o.h / 2];
  return mul(m, [1, 0, 0, 1, -o.w / 2, -o.h / 2]);
}
export const corners = o => { const m = matrix(o); return [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]].map(p => apply(m, ...p)); };
export function bounds(list) {
  const pts = list.flatMap(corners), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Where a picture lies inside its frame: covers it, then zoom and shift from the crop. */
export function cover(o, iw, ih) {
  const z = Math.max(1, o.zoom || 1), s = Math.max(o.w / iw, o.h / ih) * z, w = iw * s, h = ih * s;
  return { x: (o.w - w) / 2 + (o.ox || 0) * (w - o.w) / 2, y: (o.h - h) / 2 + (o.oy || 0) * (h - o.h) / 2, w, h };
}

const DASH = { dash: n => [n * 3, n * 2], dot: n => [0.01, n * 2] };
const strokeOf = o => (o.stroke && o.sw > 0 ? { stroke: o.stroke, sw: o.sw, dash: DASH[o.dash]?.(o.sw), cap: o.dash === 'dot' ? 'round' : 'butt', join: o.join || 'miter' } : {});

function lineKids(o) {
  const L = o.w, s = o.sw || 2, y = o.h / 2, head = Math.max(s * 4, 6), kids = [];
  const end = (x, dir, kind) => {
    if (kind === 'arrow') kids.push({ k: 'p', d: `M${x} ${y}L${x - dir * head} ${y - head * 0.55}L${x - dir * head} ${y + head * 0.55}Z`, fill: o.stroke });
    if (kind === 'dot') kids.push({ k: 'p', d: `M${x - s * 1.8} ${y}A${s * 1.8} ${s * 1.8} 0 0 1 ${x + s * 1.8} ${y}A${s * 1.8} ${s * 1.8} 0 0 1 ${x - s * 1.8} ${y}Z`, fill: o.stroke });
    if (kind === 'bar') kids.push({ k: 'p', d: `M${x - s / 2} ${y - s * 2.5}H${x + s / 2}V${y + s * 2.5}H${x - s / 2}Z`, fill: o.stroke });
  };
  const a = o.e1 === 'arrow' ? head * 0.9 : 0, b = o.e2 === 'arrow' ? head * 0.9 : 0;
  const d = o.wavy ? wavy(a, L - b, y, s) : `M${a} ${y}H${L - b}`;
  kids.push({ k: 'p', d, stroke: o.stroke, sw: s, dash: DASH[o.dash]?.(s), cap: o.dash === 'dot' || o.wavy ? 'round' : 'butt' });
  end(0, -1, o.e1); end(L, 1, o.e2);
  return kids;
}
function wavy(x0, x1, y, s) {
  const n = Math.max(2, Math.round((x1 - x0) / (s * 6))), step = (x1 - x0) / n, amp = s * 1.6;
  let d = `M${x0} ${y}`;
  for (let i = 0; i < n; i++) { const a = x0 + i * step, k = i % 2 ? 1 : -1; d += `C${a + step * 0.36} ${y + k * amp} ${a + step * 0.64} ${y + k * amp} ${a + step} ${y}`; }
  return d;
}

function textKids(o) {
  const out = outline(o);
  if (!out) return { kids: [], waiting: true };
  const kids = [], box = [0, 0, o.w, o.h], { lay } = out;
  if (o.bg && !o.curve) {
    const p = (o.pad ?? 0.25) * lay.size, r = (o.br ?? 0) * lay.size;
    for (const l of lay.lines) if (l.text.trim()) { const h = Math.min(lay.lh, lay.asc + lay.desc) * 0.98; kids.push({ k: 'g', m: [1, 0, 0, 1, l.x - p, l.y - lay.asc + (lay.asc + lay.desc - h) / 2 - p * 0.15], kids: [{ k: 'p', d: shapePath('rect', l.width + 2 * p, h + p * 0.3, { r }), fill: o.bg, box: [0, 0, l.width + 2 * p, h] }] }); }
  }
  if (o.stroke && o.sw > 0 && out.d) kids.push({ k: 'p', d: out.d, stroke: o.stroke, sw: o.sw * 2, join: 'round', box });     // behind the letters, so they keep their form
  if (out.d && (o.fill || !o.stroke)) kids.push({ k: 'p', d: out.d, fill: o.fill || '#000000', box });
  for (const s of out.sys) kids.push({ k: 's', ...s, size: lay.size, wt: o.wt, it: o.it, fill: first(o.fill) || '#000000' });
  if (o.line) for (const l of lay.lines) if (l.text) { const t = Math.max(0.6, lay.size * 0.055), y = l.y + (o.line === 'strike' ? -lay.cap * 0.42 : lay.size * 0.12); kids.push({ k: 'p', d: `M${l.x} ${y}H${l.x + l.width}V${y + t}H${l.x}Z`, fill: o.fill, box }); }
  return { kids };
}

function imageKids(o, doc) {
  const d = shapePath(o.shape || 'rect', o.w, o.h, o), rule = shapeRule(o.shape), kids = [];
  if (o.art) {
    const A = artOf(o.art, o.cols), c = cover(o, A.w, A.h), s = c.w / A.w;
    kids.push({ k: 'g', clip: d, rule, kids: [{ k: 'g', m: [s, 0, 0, s, c.x, c.y], kids: A.kids }] });
  } else {
    const a = doc?.assets.get(o.asset);
    if (!a) kids.push({ k: 'p', d, fill: '#d4d4d8', rule });
    else kids.push({ k: 'g', clip: d, rule, kids: [{ k: 'i', asset: a, adj: o.adj, ...cover(o, a.w, a.h) }] });
  }
  if (o.tint) kids.push({ k: 'p', d, rule, fill: o.tint.c, op: o.tint.o, box: [0, 0, o.w, o.h] });
  if (o.stroke && o.sw > 0) kids.push({ k: 'p', d, ...strokeOf(o), box: [0, 0, o.w, o.h] });
  return kids;
}

const cache = new WeakMap();
/** The drawing steps of an object. Kept until the object changes. */
export function build(o, doc) {
  const key = `${JSON.stringify(o)}|${o.font || o.type === 'calendar' ? fonts.version : o.type === 'qr' ? isReady() : ''}|${o.asset ? doc?.assets.has(o.asset) : ''}`, hit = cache.get(o);
  if (hit?.key === key) return hit.node;
  let kids, waiting = false;
  if (o.type === 'text') ({ kids, waiting } = textKids(o));
  else if (o.type === 'line') kids = lineKids(o);
  else if (o.type === 'image') kids = imageKids(o, doc);
  else if (o.type === 'art') { const A = artOf(o.art, o.cols); kids = [{ k: 'g', m: [o.w / A.w, 0, 0, o.h / A.h, 0, 0], kids: A.kids }]; }
  else if (o.type === 'qr') kids = qrPath(o);
  else if (o.type === 'calendar') ({ kids, waiting } = calendarKids(o));
  else kids = [{ k: 'p', d: shapePath(o.shape, o.w, o.h, o), rule: shapeRule(o.shape), fill: o.fill, box: [0, 0, o.w, o.h], ...strokeOf(o) }];
  const node = { k: 'g', m: matrix(o), op: o.op ?? 1, kids, shadow: o.shadow };
  if (!waiting) cache.set(o, { key, node });
  return node;
}

// ─── Canvas ───────────────────────────────────────────────────────────────────

const paths = new WeakMap();
const path = (n, d) => { let p = paths.get(n); if (!p) paths.set(n, p = new Path2D(d)); return p; };
export function canvasPaint(ctx, p, box) {
  if (!p || typeof p === 'string') return p || 'transparent';
  const g = gradientLine(p, box || [0, 0, 1, 1]), G = p.t === 'radial' ? ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, g.r) : ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
  for (const [o, c] of p.s) G.addColorStop(Math.max(0, Math.min(1, o)), c);
  return G;
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
export { canvas as makeCanvas };

function steps(ctx, n, q) {
  if (n.k === 'g') {
    ctx.save();
    if (n.m) ctx.transform(...n.m);
    if (n.clip) ctx.clip(path(n, n.clip), n.rule || 'nonzero');
    if (n.op !== undefined && n.op < 1) ctx.globalAlpha *= n.op;
    for (const k of n.kids) steps(ctx, k, q);
    ctx.restore();
    return;
  }
  const a = ctx.globalAlpha;
  if (n.op !== undefined) ctx.globalAlpha = a * n.op;
  if (n.k === 'p') {
    const p = path(n, n.d);
    if (n.fill) { ctx.fillStyle = canvasPaint(ctx, n.fill, n.box); ctx.fill(p, n.rule || 'nonzero'); }
    if (n.stroke && n.sw > 0) { ctx.strokeStyle = canvasPaint(ctx, n.stroke, n.box); ctx.lineWidth = n.sw; ctx.setLineDash(n.dash || []); ctx.lineCap = n.cap || 'butt'; ctx.lineJoin = n.join || 'miter'; ctx.stroke(p); }
  } else if (n.k === 'i') {
    const src = picture(n.asset, n.adj, q);
    if (src) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, n.x, n.y, n.w, n.h); }
  } else if (n.k === 's') {
    ctx.save();
    ctx.translate(n.x, n.y); if (n.a) ctx.rotate(n.a);
    ctx.font = fonts.systemFont(n.size, n.wt, n.it); ctx.fillStyle = n.fill; ctx.textBaseline = 'alphabetic';
    ctx.fillText(n.text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = a;
}

const count = n => (n.k === 'g' ? n.kids.reduce((s, k) => s + count(k), 0) : (n.fill ? 1 : 0) + (n.stroke ? 1 : 0) || 1);
/** Draws one object. q = quality for pictures ('screen' or 'full'). */
export function drawObject(ctx, o, doc, q = 'screen', { shadowOnly = false } = {}) {
  const n = build(o, doc), sh = n.shadow;
  if (!sh && (n.op >= 1 || count(n) < 2)) return steps(ctx, n, q);
  // See-through or with a shadow: the object is drawn on its own layer first
  const t = ctx.getTransform(), M = [t.a, t.b, t.c, t.d, t.e, t.f], k = Math.hypot(t.a, t.b), pad = (Math.max(o.sw || 0, o.type === 'text' ? o.size * 0.5 : 0) + 4) * k;
  const pts = corners(o).map(p => apply(M, ...p)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), reach = sh ? (sh.b * 2 + Math.hypot(sh.x, sh.y)) * k : 0, far = pad + reach;
  const x0 = Math.floor(Math.max(Math.min(...xs) - far, -reach)), y0 = Math.floor(Math.max(Math.min(...ys) - far, -reach)), x1 = Math.ceil(Math.min(Math.max(...xs) + far, ctx.canvas.width + reach)), y1 = Math.ceil(Math.min(Math.max(...ys) + far, ctx.canvas.height + reach));
  if (x1 <= x0 || y1 <= y0) return;
  const c = canvas(x1 - x0, y1 - y0), l = c.getContext('2d');
  l.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0);
  steps(l, { ...n, op: 1 }, q);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= n.op;
  if (sh) {
    const off = shadowOnly ? ctx.canvas.width + c.width + 100 : 0;
    ctx.shadowColor = `${sh.c}${Math.round((sh.o ?? 0.35) * 255).toString(16).padStart(2, '0')}`;
    ctx.shadowBlur = sh.b * k; ctx.shadowOffsetX = sh.x * k + off; ctx.shadowOffsetY = sh.y * k;
    ctx.drawImage(c, x0 - off, y0);
  } else ctx.drawImage(c, x0, y0);
  ctx.restore();
}

/** Draws a page with its top left corner at the origin of ctx. bleed: how far the background reaches over the edge. */
export function drawPage(ctx, doc, page, { q = 'screen', bg = true, bleed = 0, skip = null } = {}) {
  if (bg && page.bg) { ctx.fillStyle = canvasPaint(ctx, page.bg, [0, 0, doc.w, doc.h]); ctx.fillRect(-bleed, -bleed, doc.w + 2 * bleed, doc.h + 2 * bleed); }
  for (const o of page.objects) if (!o.hidden && o.id !== skip) drawObject(ctx, bleed ? intoBleed(o, doc, bleed) : o, doc, q);
}
/** Boxes and pictures that end at the edge of the page are carried on into the bleed, so no white line shows after cutting. */
export function intoBleed(o, doc, b) {
  if (o.rot || !(o.type === 'image' ? (o.shape || 'rect') === 'rect' : o.type === 'shape' && o.shape === 'rect') || o.r) return o;
  const e = 1, l = Math.abs(o.x) < e, t = Math.abs(o.y) < e, r = Math.abs(o.x + o.w - doc.w) < e, d = Math.abs(o.y + o.h - doc.h) < e;
  if (!l && !t && !r && !d) return o;
  return { ...o, x: o.x - (l ? b : 0), y: o.y - (t ? b : 0), w: o.w + (l ? b : 0) + (r ? b : 0), h: o.h + (t ? b : 0) + (d ? b : 0) };
}

/** A page as a canvas, scale = pixels per unit. */
export function pageCanvas(doc, page, scale, opts = {}) {
  const b = opts.bleed || 0, c = canvas(Math.round((doc.w + 2 * b) * scale), Math.round((doc.h + 2 * b) * scale)), ctx = c.getContext('2d');
  if (opts.paper) { ctx.fillStyle = opts.paper; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.setTransform(c.width / (doc.w + 2 * b), 0, 0, c.height / (doc.h + 2 * b), b * scale, b * scale);
  drawPage(ctx, doc, page, opts);
  return c;
}

const probe = canvas(1, 1).getContext('2d');
/** Is a point of the page on the object? Shapes by their outline, everything else by its box. */
export function hits(o, x, y, slack, doc) {
  const [lx, ly] = apply(inverse(matrix(o)), x, y);
  if (o.type === 'line') return lx > -slack && lx < o.w + slack && Math.abs(ly - o.h / 2) < Math.max(slack, (o.sw || 2) / 2 + slack / 2);
  const s = Math.max(slack / 2, (10 - Math.min(o.w, o.h)) / 2);
  if (lx < -s || ly < -s || lx > o.w + s || ly > o.h + s) return false;
  if (o.type !== 'shape') return true;
  const n = build(o, doc).kids[0], p = path(n, n.d);
  if (o.fill && probe.isPointInPath(p, lx, ly, n.rule || 'nonzero')) return true;
  probe.lineWidth = (o.sw || 0) + slack * 2;
  return probe.isPointInStroke(p, lx, ly);
}
