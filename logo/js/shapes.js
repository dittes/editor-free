// shapes.js
// Working on outlines: joining and cutting shapes (Paper.js), turning strokes
// into shapes, splitting a path into its parts, and the point model behind
// "Edit points". A contour is { closed, n: [node…] } in artboard px, a node is
// { x, y, ix, iy, ox, oy }: a point with its incoming and outgoing handle (null = none).

import { box, pathFromAbsolute } from './objects.js';
import { parsePath } from './path.js';
import { toPathObject } from './ops.js';
import { absolutePath } from './objects.js';
import { pathToD } from './path.js';
import { traceMask, collinear } from '../../shared/trace.js';
import { paper } from './lib.js';
import { uid } from './doc.js';

const leavesOf = o => (o.type === 'group' ? o.children.flatMap(leavesOf) : [o]);

/** Path data in artboard px with rotation and mirroring applied. */
export function absoluteD(o, W, H) {
  const p = toPathObject(o, W, H);
  return p ? pathToD(absolutePath(p, W, H), 3) : '';
}

// ─── Points ───────────────────────────────────────────────────────────────────

/** Contours of drawing commands. */
export function toContours(cmds) {
  const out = [];
  let c = null, x = 0, y = 0;
  const start = () => { c = { closed: false, n: [{ x, y, ix: null, iy: null, ox: null, oy: null }] }; out.push(c); };
  for (const k of cmds) {
    if (k.type === 'M') { ({ x, y } = k); start(); continue; }
    if (k.type === 'Z') {
      if (!c) continue;
      c.closed = true;
      const a = c.n[0], b = c.n.at(-1);
      if (c.n.length > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 0.02) { a.ix = b.ix; a.iy = b.iy; c.n.pop(); }
      x = a.x; y = a.y; c = null;
      continue;
    }
    if (!c) start();
    const last = c.n.at(-1), p = { x: k.x, y: k.y, ix: null, iy: null, ox: null, oy: null };
    if (k.type !== 'L') {
      const [x1, y1, x2, y2] = k.type === 'C' ? [k.x1, k.y1, k.x2, k.y2]
        : [x + 2 / 3 * (k.x1 - x), y + 2 / 3 * (k.y1 - y), k.x + 2 / 3 * (k.x1 - k.x), k.y + 2 / 3 * (k.y1 - k.y)];
      if (Math.hypot(x1 - x, y1 - y) > 0.01) { last.ox = x1; last.oy = y1; }
      if (Math.hypot(x2 - k.x, y2 - k.y) > 0.01) { p.ix = x2; p.iy = y2; }
    }
    c.n.push(p);
    x = k.x; y = k.y;
  }
  return out.filter(q => q.n.length > 1);
}

/** Segments of a contour: [from, to, index of from]. */
export const segs = c => c.n.map((a, i) => [a, c.n[(i + 1) % c.n.length], i]).slice(0, c.closed ? undefined : -1);
export const cubicOf = (a, b) => [[a.x, a.y], [a.ox ?? a.x, a.oy ?? a.y], [b.ix ?? b.x, b.iy ?? b.y], [b.x, b.y]];

export function toCommands(contours) {
  const out = [];
  for (const c of contours) {
    out.push({ type: 'M', x: c.n[0].x, y: c.n[0].y });
    for (const [a, b] of segs(c)) {
      if (a.ox === null && b.ix === null) { if (b !== c.n[0]) out.push({ type: 'L', x: b.x, y: b.y }); continue; }
      const q = cubicOf(a, b);
      out.push({ type: 'C', x1: q[1][0], y1: q[1][1], x2: q[2][0], y2: q[2][1], x: b.x, y: b.y });
    }
    if (c.closed) out.push({ type: 'Z' });
  }
  return out;
}

export const contoursOf = (o, W, H) => toContours(parsePath(absoluteD(o, W, H)));

/** Write contours back into a path object. */
export function setContours(o, contours, W, H) {
  Object.assign(o, pathFromAbsolute(toCommands(contours), W, H));
  delete o.rot; delete o.flipX; delete o.flipY;
}

/** Put a point on the segment after node i, at t, without changing the shape. */
export function splitSegment(c, i, t = 0.5) {
  const a = c.n[i], b = c.n[(i + 1) % c.n.length];
  const mid = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const p = { ix: null, iy: null, ox: null, oy: null };
  if (a.ox === null && b.ix === null) [p.x, p.y] = mid([a.x, a.y], [b.x, b.y]);
  else {
    const q = cubicOf(a, b);
    const ab = mid(q[0], q[1]), bc = mid(q[1], q[2]), cd = mid(q[2], q[3]), l = mid(ab, bc), r = mid(bc, cd);
    [p.x, p.y] = mid(l, r);
    [a.ox, a.oy] = ab; [p.ix, p.iy] = l; [p.ox, p.oy] = r; [b.ix, b.iy] = cd;
  }
  c.n.splice(i + 1, 0, p);
  return i + 1;
}

export const isSmooth = p => collinear(p);

export function makeCorner(p) { p.ix = p.iy = p.ox = p.oy = null; }

export function makeSmooth(c, i) {
  const N = c.n.length, p = c.n[i];
  const prev = c.closed || i ? c.n[(i + N - 1) % N] : null, next = c.closed || i < N - 1 ? c.n[(i + 1) % N] : null;
  const a = prev || p, b = next || p;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const reach = (q, x) => (x === null ? Math.hypot(q.x - p.x, q.y - p.y) / 3 : Math.hypot((x === p.ix ? p.ix : p.ox) - p.x, (x === p.ix ? p.iy : p.oy) - p.y));
  if (prev) { const l = reach(prev, p.ix); p.ix = p.x - ux * l; p.iy = p.y - uy * l; }
  if (next) { const l = reach(next, p.ox); p.ox = p.x + ux * l; p.oy = p.y + uy * l; }
}

/** Nearest place on the contours to (x, y): { c, i, t, d }. */
export function nearestSegment(contours, x, y) {
  let best = { d: Infinity };
  contours.forEach((c, ci) => segs(c).forEach(([a, b, i]) => {
    const q = cubicOf(a, b), line = a.ox === null && b.ix === null;
    const at = t => {
      if (line) return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
      const s = 1 - t;
      return [0, 1].map(k => s * s * s * q[0][k] + 3 * s * s * t * q[1][k] + 3 * s * t * t * q[2][k] + t * t * t * q[3][k]);
    };
    let local = { d: Infinity, t: 0 };
    const test = t => { const p = at(t), d = Math.hypot(p[0] - x, p[1] - y); if (d < local.d) local = { d, t }; };
    for (let k = 0; k <= 20; k++) test(k / 20);
    for (let step = 1 / 40; step > 1e-4; step /= 2) { const { t } = local; test(Math.max(0, t - step)); test(Math.min(1, t + step)); }
    if (local.d < best.d) best = { c: ci, i, t: local.t, d: local.d };
  }));
  return best;
}

// ─── Strokes ──────────────────────────────────────────────────────────────────

/** The area a stroke covers, as contours. Drawn large and traced, so ends, corners and dashes are exactly as shown. */
function strokeContours(o, W, H) {
  const sw = o.sw * W, b = box({ ...toPathObject(o, W, H), rot: 0 }, W, H);
  const pad = sw * 3 + 2, w = b.w + pad * 2, h = b.h + pad * 2;
  const k = 2600 / Math.max(w, h), cw = Math.ceil(w * k), ch = Math.ceil(h * k);
  const cv = new OffscreenCanvas(cw, ch), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(k, 0, 0, k, (pad - b.x) * k, (pad - b.y) * k);
  ctx.lineWidth = sw; ctx.lineCap = o.dash === 'dot' ? 'round' : o.cap || 'butt'; ctx.lineJoin = o.join || 'miter'; ctx.miterLimit = 4;
  if (o.dash === 'dash') ctx.setLineDash([sw * 3, sw * 2]);
  if (o.dash === 'dot') ctx.setLineDash([0.001, sw * 2]);
  ctx.stroke(new Path2D(absoluteD(o, W, H)));
  const px = ctx.getImageData(0, 0, cw, ch).data, mask = new Uint8Array(cw * ch);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3];
  const X = x => (x === null ? null : x / k - pad + b.x), Y = y => (y === null ? null : (ch - y) / k - pad + b.y);
  return traceMask(mask, cw, ch, { error: 0.6, minArea: 6 })
    .map(c => ({ closed: true, n: c.n.map(p => ({ x: X(p.x), y: Y(p.y), ix: X(p.ix), iy: Y(p.iy), ox: X(p.ox), oy: Y(p.oy) })) }));
}

const hasStroke = o => !!o.stroke && o.sw > 0;
const solidOf = p => (typeof p === 'string' ? p : p?.colors?.[0] || '#1f2328');

/** One object's stroke as a shape of its own; with a fill the two become a group. */
export function strokeToShape(o, W, H) {
  if (!hasStroke(o)) return null;
  const s = { id: uid(), type: 'path', fill: structuredClone(o.stroke) };
  setContours(s, strokeContours(o, W, H), W, H);
  const keep = {};
  for (const k of ['name', 'opacity', 'hidden', 'locked']) if (o[k] !== undefined) keep[k] = o[k];
  if (!o.fill || o.type === 'line') return { ...s, ...keep, id: o.id };
  const f = { ...structuredClone(o), id: uid(), stroke: null };
  for (const k of ['opacity', 'hidden', 'locked']) delete f[k];
  return { id: o.id, type: 'group', ...keep, children: o.type === 'text' || o.type === 'curvedText' ? [s, f] : [f, s] };
}

// ─── Joining and cutting ──────────────────────────────────────────────────────

function area(P, o, W, H) {
  let sum = null;
  const add = item => { sum = sum ? sum.unite(item, { insert: false }) : item.unite(null, { insert: false }); };
  for (const l of leavesOf(o)) {
    if (l.hidden) continue;
    if (l.type !== 'line' && (l.fill || !hasStroke(l))) {
      const item = new P.CompoundPath({ pathData: absoluteD(l, W, H), insert: false, fillRule: l.rule === 'evenodd' ? 'evenodd' : 'nonzero' });
      for (const c of item.children) c.closed = true;
      add(item);
    }
    if (hasStroke(l)) add(new P.CompoundPath({ pathData: pathToD(toCommands(strokeContours(l, W, H)), 3), insert: false, fillRule: 'nonzero' }));
  }
  return sum;
}

/**
 * Combine objects (bottom first) into one path. op: unite | subtract | intersect | exclude.
 * Subtract keeps the lowest object and cuts the others out of it. Null when nothing is left.
 */
export async function combine(op, objs, W, H) {
  const P = await paper();
  const items = objs.map(o => area(P, o, W, H)).filter(Boolean);
  if (items.length < 2) return null;
  let res = items[0];
  for (const it of items.slice(1)) res = res[op](it, { insert: false });
  const cs = toContours(parsePath(res.pathData)).filter(c => Math.abs(contourArea(c)) > 0.05);
  if (!cs.length) return null;
  const src = leavesOf(op === 'subtract' ? objs[0] : objs.at(-1)).find(l => !l.hidden);
  const o = { id: uid(), type: 'path', fill: structuredClone(src.type === 'line' || !src.fill ? src.stroke || '#1f2328' : src.fill), stroke: null, rule: 'evenodd' };
  if (src.opacity !== undefined) o.opacity = src.opacity;
  setContours(o, cs, W, H);
  return o;
}

/** Signed area, following the curves closely enough to compare sizes. */
export function contourArea(c) {
  let a = 0;
  for (const [p, q] of segs({ ...c, closed: true })) {
    const b = cubicOf(p, q);
    let [px, py] = b[0];
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, s = 1 - t;
      const [x, y] = [0, 1].map(j => s * s * s * b[0][j] + 3 * s * s * t * b[1][j] + 3 * s * t * t * b[2][j] + t * t * t * b[3][j]);
      a += px * y - x * py; px = x; py = y;
    }
  }
  return a / 2;
}

/** The separate pieces of a path, each with its holes. */
export async function splitParts(o, W, H) {
  const P = await paper();
  const item = new P.CompoundPath({ pathData: absoluteD(o, W, H), insert: false, fillRule: o.rule === 'evenodd' ? 'evenodd' : 'nonzero' });
  // Open lines without a fill are pieces of their own; open outlines with a fill count as areas, but stay open
  const all = [...item.children].map(c => ({ c, open: !c.closed })), lines = o.fill ? [] : all.filter(k => k.open);
  const kids = all.filter(k => !lines.includes(k)).map(({ c, open }) => { c.closed = true; return { c, open, size: Math.abs(c.area) }; }).sort((a, b) => b.size - a.size);
  const parts = [];
  for (const k of kids) {
    const pt = k.c.getPointAt(0);
    k.depth = 0; k.home = null;
    // the smallest larger outline around it decides if it is a hole
    for (const other of kids) if (other !== k && other.size > k.size && other.c.contains(k.c.interiorPoint || pt)) { k.depth++; k.home = other; }
    if (k.depth % 2 && k.home) (k.home.part || (k.home.part = [])).push(k.c);
    else { k.part = [k.c]; parts.push(k); }
  }
  for (const k of kids) if (k.open) k.c.closed = false;
  for (const k of lines) parts.push({ part: [k.c] });
  return parts.map(({ part }) => {
    const n = { ...structuredClone(o), id: uid(), rule: 'evenodd' };
    delete n.name;
    setContours(n, part.flatMap(c => toContours(parsePath(c.pathData))), W, H);
    return n;
  });
}
