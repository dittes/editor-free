// outline.js
// Geometry of glyph outlines. A contour is { n: [node…], open? }, a node is
// { x, y, ix, iy, ox, oy, s }: a point, its incoming and outgoing cubic handle (null = none)
// and s = true for a smooth node. Units are font units with y pointing up.
// Everything here is pure: contours in, contours out.

import { paper } from './lib.js';
import { node, cubicAt, tidy, collinear, traceMask } from '../../shared/trace.js';
export { node, cubicAt, tidy, collinear, fitRing, traceMask } from '../../shared/trace.js';

export const cloneContours = cs => cs.map(c => ({ ...c, n: c.n.map(p => ({ ...p })) }));
const lerp = (a, b, t) => a + (b - a) * t;

/** Segments of a contour as [p0, c1, c2, p3, isLine, startIndex]. Open contours are closed when `close` is set. */
export function segments(c, close = true) {
  const out = [], N = c.n.length;
  if (N < 2) return out;
  const last = c.open && !close ? N - 1 : N;
  for (let i = 0; i < last; i++) {
    const a = c.n[i], b = c.n[(i + 1) % N];
    const line = a.ox === null && b.ix === null;
    out.push([[a.x, a.y], a.ox === null ? [a.x, a.y] : [a.ox, a.oy], b.ix === null ? [b.x, b.y] : [b.ix, b.iy], [b.x, b.y], line, i]);
  }
  return out;
}

/** Draw contours onto a Path2D or canvas context (font units, y up). */
export function trace(target, contours, { closeOpen = true } = {}) {
  for (const c of contours) {
    if (!c.n.length) continue;
    target.moveTo(c.n[0].x, c.n[0].y);
    for (const [, c1, c2, p, line] of segments(c, closeOpen)) {
      if (line) target.lineTo(p[0], p[1]); else target.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p[0], p[1]);
    }
    if (closeOpen || !c.open) target.closePath();
  }
  return target;
}


function extremaT(p0, p1, p2, p3) {
  const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0, ts = [];
  if (Math.abs(a) < 1e-9) { if (Math.abs(b) > 1e-9) ts.push(-c / b); }
  else { const d = b * b - 4 * a * c; if (d >= 0) { const q = Math.sqrt(d); ts.push((-b + q) / (2 * a), (-b - q) / (2 * a)); } }
  return ts.filter(t => t > 1e-6 && t < 1 - 1e-6);
}

/** Exact bounds { x0, y0, x1, y1 } or null. */
export function bounds(contours) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const c of contours) {
    for (const p of c.n) add(p.x, p.y);
    for (const s of segments(c)) {
      if (s[4]) continue;
      for (const t of [...extremaT(s[0][0], s[1][0], s[2][0], s[3][0]), ...extremaT(s[0][1], s[1][1], s[2][1], s[3][1])]) add(...cubicAt(s, t));
    }
  }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

/** Apply a 2×3 matrix [a, b, c, d, e, f] (x' = ax + cy + e, y' = bx + dy + f). */
export function transform(contours, m) {
  const [a, b, c, d, e, f] = m;
  const X = (x, y) => a * x + c * y + e, Y = (x, y) => b * x + d * y + f;
  return contours.map(k => ({ ...k, n: k.n.map(p => ({
    x: X(p.x, p.y), y: Y(p.x, p.y),
    ix: p.ix === null ? null : X(p.ix, p.iy), iy: p.ix === null ? null : Y(p.ix, p.iy),
    ox: p.ox === null ? null : X(p.ox, p.oy), oy: p.ox === null ? null : Y(p.ox, p.oy), s: p.s })) }));
}
export const mul = (m, k) => [m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1], m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3], m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5]];
export const around = (m, cx, cy) => mul([1, 0, 0, 1, cx, cy], mul(m, [1, 0, 0, 1, -cx, -cy]));

/** Polyline through the contour, for area, hit tests and spacing. */
export function flatten(c, steps = 10) {
  const pts = [];
  for (const s of segments(c)) {
    if (s[4]) pts.push(s[0]);
    else for (let i = 0; i < steps; i++) pts.push(cubicAt(s, i / steps));
  }
  return pts;
}

/** Signed area; positive = counter-clockwise (y up). */
export function area(c) {
  const p = flatten(c);
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}

export function inside(c, x, y) {
  const p = flatten(c);
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit;
  }
  return hit;
}

export function reverse(c) {
  return { ...c, n: c.n.map(p => ({ x: p.x, y: p.y, ix: p.ox, iy: p.oy, ox: p.ix, oy: p.iy, s: p.s })).reverse() };
}

/**
 * Give every contour the direction its nesting asks for, so that counters are holes:
 * TrueType fonts run clockwise outside, PostScript fonts counter-clockwise.
 */
export function fixDirections(contours, outerCW = true) {
  return contours.map((c, i) => {
    if (c.n.length < 2) return c;
    return isHole(contours, i) === (area(c) > 0 === outerCW) ? c : reverse(c);
  });
}
/** True when contour i sits inside an odd number of others. */
export function isHole(contours, i) {
  const c = contours[i], a = Math.abs(area(c));
  let depth = 0;
  for (let j = 0; j < contours.length; j++) {
    if (j === i || contours[j].n.length < 2 || Math.abs(area(contours[j])) <= a) continue;
    // Inside means most sample points are inside, so shapes that merely touch or overlap don't count.
    const pts = flatten(c, 3);
    if (pts.filter(p => inside(contours[j], p[0], p[1])).length > pts.length * 0.9) depth++;
  }
  return depth % 2 === 1;
}

/** Closest point on a contour: { d, t, seg, x, y } */
export function nearest(c, x, y) {
  let best = { d: Infinity };
  for (const s of segments(c, !c.open)) {
    const test = t => { const p = cubicAt2(s, t); const d = Math.hypot(p[0] - x, p[1] - y); if (d < best.d) best = { d, t, seg: s[5], x: p[0], y: p[1] }; return d; };
    const n = s[4] ? 1 : 24;
    if (s[4]) {
      const dx = s[3][0] - s[0][0], dy = s[3][1] - s[0][1], L = dx * dx + dy * dy;
      test(L ? Math.max(0, Math.min(1, ((x - s[0][0]) * dx + (y - s[0][1]) * dy) / L)) : 0);
      continue;
    }
    let bt = 0, bd = Infinity;
    for (let i = 0; i <= n; i++) { const d = test(i / n); if (d < bd) { bd = d; bt = i / n; } }
    for (let h = 1 / n; h > 1e-4; h /= 2) for (const t of [bt - h, bt + h]) if (t >= 0 && t <= 1) { const d = test(t); if (d < bd) { bd = d; bt = t; } }
  }
  return best;
}
const cubicAt2 = (s, t) => (s[4] ? [lerp(s[0][0], s[3][0], t), lerp(s[0][1], s[3][1], t)] : cubicAt(s, t));

/** Insert a node on segment seg at t without changing the shape. Returns the new node's index. */
export function insertNode(c, seg, t) {
  const a = c.n[seg], b = c.n[(seg + 1) % c.n.length];
  let p;
  if (a.ox === null && b.ix === null) p = node(lerp(a.x, b.x, t), lerp(a.y, b.y, t));
  else {
    const P0 = [a.x, a.y], P1 = a.ox === null ? P0 : [a.ox, a.oy], P3 = [b.x, b.y], P2 = b.ix === null ? P3 : [b.ix, b.iy];
    const L = (u, v) => [lerp(u[0], v[0], t), lerp(u[1], v[1], t)];
    const q0 = L(P0, P1), q1 = L(P1, P2), q2 = L(P2, P3), r0 = L(q0, q1), r1 = L(q1, q2), m = L(r0, r1);
    [a.ox, a.oy] = q0; [b.ix, b.iy] = q2;
    p = node(m[0], m[1], r0[0], r0[1], r1[0], r1[1], true);
  }
  c.n.splice(seg + 1, 0, p);
  return seg + 1;
}


export const roundContours = cs => cs.map(c => ({ ...c, n: c.n.map(p => ({
  x: Math.round(p.x), y: Math.round(p.y), ix: p.ix === null ? null : Math.round(p.ix), iy: p.iy === null ? null : Math.round(p.iy),
  ox: p.ox === null ? null : Math.round(p.ox), oy: p.oy === null ? null : Math.round(p.oy), s: p.s })) }));

// ─── Shapes ─────────────────────────────────────────────────────────────────

/** Clockwise rectangle (y up), optionally with rounded corners. */
export function rectContour(x0, y0, x1, y1, r = 0) {
  [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]; [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)];
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  if (r <= 0) return { n: [node(x0, y0), node(x0, y1), node(x1, y1), node(x1, y0)] };
  const k = r * 0.44772;
  return { n: [
    node(x0, y0 + r, x0, y0 + k, null, null, false), node(x0, y1 - r, null, null, x0, y1 - k),
    node(x0 + r, y1, x0 + k, y1), node(x1 - r, y1, null, null, x1 - k, y1),
    node(x1, y1 - r, x1, y1 - k), node(x1, y0 + r, null, null, x1, y0 + k),
    node(x1 - r, y0, x1 - k, y0), node(x0 + r, y0, null, null, x0 + k, y0),
  ] };
}

export function ellipseContour(x0, y0, x1, y1) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, k = 0.55228;
  return { n: [
    node(cx - rx, cy, cx - rx, cy - ry * k, cx - rx, cy + ry * k, true), node(cx, cy + ry, cx - rx * k, cy + ry, cx + rx * k, cy + ry, true),
    node(cx + rx, cy, cx + rx, cy + ry * k, cx + rx, cy - ry * k, true), node(cx, cy - ry, cx + rx * k, cy - ry, cx - rx * k, cy - ry, true),
  ] };
}

// ─── SVG path data ──────────────────────────────────────────────────────────

const f = (v, p) => { const s = (+v.toFixed(p)).toString(); return s === '-0' ? '0' : s; };

/** Path data, y pointing down as in SVG. */
export function toPathData(contours, { scale = 1, dx = 0, dy = 0, p = 1 } = {}) {
  let d = '';
  const P = (x, y) => `${f(x * scale + dx, p)} ${f(-y * scale + dy, p)}`;
  for (const c of contours) {
    if (c.n.length < 2) continue;
    d += `M${P(c.n[0].x, c.n[0].y)}`;
    for (const [, a, b, e, line] of segments(c)) d += line ? `L${P(...e)}` : `C${P(...a)} ${P(...b)} ${P(...e)}`;
    d += 'Z';
  }
  return d;
}

/** Contours from path commands [{type,x,y,x1,y1,x2,y2}] (see path.js). */
export function fromCommands(cmds) {
  const out = [];
  let cur = null;
  const end = () => {
    if (!cur) return;
    const a = cur.n[0], z = cur.n.at(-1);
    if (cur.n.length > 1 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-3) { a.ix = z.ix; a.iy = z.iy; cur.n.pop(); }
    if (cur.n.length > 1) out.push(cur);
    cur = null;
  };
  let last = null;
  for (const c of cmds) {
    if (c.type === 'M') { end(); cur = { n: [node(c.x, c.y)] }; last = [c.x, c.y]; continue; }
    if (c.type === 'Z') { if (cur) last = [cur.n[0].x, cur.n[0].y]; end(); continue; }
    if (!cur) cur = { n: [node(...last)] };
    const a = cur.n.at(-1), b = node(c.x, c.y);
    if (c.type === 'C') { [a.ox, a.oy, b.ix, b.iy] = [c.x1, c.y1, c.x2, c.y2]; }
    if (c.type === 'Q') { a.ox = a.x + 2 / 3 * (c.x1 - a.x); a.oy = a.y + 2 / 3 * (c.y1 - a.y); b.ix = c.x + 2 / 3 * (c.x1 - c.x); b.iy = c.y + 2 / 3 * (c.y1 - c.y); }
    cur.n.push(b);
    last = [c.x, c.y];
  }
  end();
  return tidy(out);
}

// ─── Booleans (Paper.js) ────────────────────────────────────────────────────

const isLineSeg = (a, b) => a.ox === null && b.ix === null;
function toPaper(P, contours) {
  const paths = contours.filter(c => c.n.length > 1).map(c => new P.Path({
    closed: true, insert: false,
    segments: c.n.map((p, i) => { const prev = c.n[(i + c.n.length - 1) % c.n.length], next = c.n[(i + 1) % c.n.length];
      return new P.Segment([p.x, p.y], p.ix === null || isLineSeg(prev, p) ? null : [p.ix - p.x, p.iy - p.y], p.ox === null || isLineSeg(p, next) ? null : [p.ox - p.x, p.oy - p.y]); }),
  }));
  const cp = new P.CompoundPath({ children: paths, insert: false, fillRule: 'nonzero' });
  return cp;
}
function fromPaper(item) {
  const paths = item.children ? item.children : [item];
  return tidy(paths.filter(p => p.segments?.length > 1).map(p => ({ n: p.segments.map(s => node(s.point.x, s.point.y,
    s.handleIn.isZero() ? null : s.point.x + s.handleIn.x, s.handleIn.isZero() ? null : s.point.y + s.handleIn.y,
    s.handleOut.isZero() ? null : s.point.x + s.handleOut.x, s.handleOut.isZero() ? null : s.point.y + s.handleOut.y)) })));
}

/** op: unite | subtract | intersect. Subtract removes b from a. */
export async function boolean(op, a, b, outerCW = true) {
  const P = await paper();
  const A = toPaper(P, a);
  const res = op === 'unite' && !b ? A.unite() : A[op](toPaper(P, b));
  return fixDirections(roundContours(fromPaper(res)).filter(c => Math.abs(area(c)) > 1), outerCW);
}
export const removeOverlaps = (contours, outerCW) => boolean('unite', contours, null, outerCW);

/**
 * Turn a pen stroke [{x, y, w}] (font units, w = width) into outline contours.
 * The stroke is painted at one pixel per unit·res and traced, so it never overlaps itself.
 */
export function strokeToContours(points, { nib = 'round', angle = 40, error = 1.4 } = {}) {
  const maxW = Math.max(...points.map(p => p.w));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const pad = maxW / 2 + 4;
  x0 = Math.floor(x0 - pad); y0 = Math.floor(y0 - pad); x1 = Math.ceil(x1 + pad); y1 = Math.ceil(y1 + pad);
  const res = Math.min(1, 1600 / Math.max(x1 - x0, y1 - y0));
  const w = Math.ceil((x1 - x0) * res), h = Math.ceil((y1 - y0) * res);
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(res, 0, 0, -res, -x0 * res, y1 * res);
  paintStroke(ctx, points, { nib, angle });
  const px = ctx.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3];
  const cs = traceMask(mask, w, h, { error: error * res, minArea: 20 * res * res, corner: 60 });
  return transform(cs, [1 / res, 0, 0, 1 / res, x0, y0]);
}

/** Paint a variable-width stroke; also used for the live preview while drawing. */
export function paintStroke(ctx, points, { nib = 'round', angle = 40 } = {}) {
  const dab = p => {
    ctx.beginPath();
    if (nib === 'flat') ctx.ellipse(p.x, p.y, p.w / 2, Math.max(2, p.w / 10), angle * Math.PI / 180, 0, 7);
    else ctx.arc(p.x, p.y, p.w / 2, 0, 7);
    ctx.fill();
  };
  dab(points[0]);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (nib === 'flat') {
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3));
      for (let k = 1; k <= steps; k++) { const t = k / steps; dab({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t) }); }
    } else {
      // the area between two discs of different size
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * a.w / 2, a.y + ny * a.w / 2); ctx.lineTo(b.x + nx * b.w / 2, b.y + ny * b.w / 2);
      ctx.lineTo(b.x - nx * b.w / 2, b.y - ny * b.w / 2); ctx.lineTo(a.x - nx * a.w / 2, a.y - ny * a.w / 2);
      ctx.fill();
      dab(b);
    }
  }
}

/** Smooth raw pointer samples: drop jitter, then a Catmull-Rom resample. */
export function smoothStroke(raw, amount = 0.5) {
  if (raw.length < 3) return raw;
  let pts = raw.filter((p, i) => i === 0 || i === raw.length - 1 || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) > 1);
  for (let pass = 0; pass < Math.round(amount * 6); pass++) {
    pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : { x: (pts[i - 1].x + 2 * p.x + pts[i + 1].x) / 4, y: (pts[i - 1].y + 2 * p.y + pts[i + 1].y) / 4, w: (pts[i - 1].w + 2 * p.w + pts[i + 1].w) / 4 }));
  }
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.min(12, Math.round(Math.hypot(c.x - b.x, c.y - b.y) / 8)));
    for (let k = 1; k <= n; k++) {
      const t = k / n, q = key => 0.5 * (2 * b[key] + (c[key] - a[key]) * t + (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * t * t + (3 * b[key] - a[key] - 3 * c[key] + d[key]) * t * t * t);
      out.push({ x: q('x'), y: q('y'), w: Math.max(2, lerp(b.w, c.w, t)) });
    }
  }
  return out;
}
