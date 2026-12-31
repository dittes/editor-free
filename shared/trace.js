// trace.js (shared): turns bitmaps into outlines (marching squares and Schneider curve fitting).
// Used by Font Studio (letters) and Logo Studio (pictures into shapes). A contour is { n: [node…] }, a node is
// { x, y, ix, iy, ox, oy, s }: a point, its incoming and outgoing cubic handle (null = none), s = smooth.

export const node = (x, y, ix = null, iy = null, ox = null, oy = null, s = false) => ({ x, y, ix, iy, ox, oy, s });

/** Point at t on a cubic [p0, c1, c2, p3]. */
export const cubicAt = (s, t) => {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * s[0][0] + b * s[1][0] + c * s[2][0] + d * s[3][0], a * s[0][1] + b * s[1][1] + c * s[2][1] + d * s[3][1]];
};

/** True when the handles of a node lie on one line through it. */
export function collinear(p, tol = 0.035) {
  if (p.ix === null || p.ox === null) return false;
  const a = Math.atan2(p.y - p.iy, p.x - p.ix), b = Math.atan2(p.oy - p.y, p.ox - p.x);
  let d = Math.abs(a - b); if (d > Math.PI) d = 2 * Math.PI - d;
  return d < tol;
}

/** Drop zero-length handles and duplicate nodes, and mark smooth nodes. */
export function tidy(contours) {
  for (const c of contours) {
    c.n = c.n.filter((p, i) => { const q = c.n[(i + 1) % c.n.length]; return !(c.n.length > 2 && i < c.n.length - 1 && p.ox === null && q.ix === null && p.ix === null && Math.hypot(p.x - q.x, p.y - q.y) < 1e-3); });
    for (const p of c.n) {
      if (p.ix !== null && Math.hypot(p.ix - p.x, p.iy - p.y) < 0.01) p.ix = p.iy = null;
      if (p.ox !== null && Math.hypot(p.ox - p.x, p.oy - p.y) < 0.01) p.ox = p.oy = null;
      p.s = collinear(p);
    }
  }
  return contours.filter(c => c.n.length > 1);
}

// ─── Curve fitting (Schneider) and bitmap tracing ───────────────────────────

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const unit = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

function fitCubic(pts, t1, t2, err, out, depth = 0) {
  const n = pts.length, a = pts[0], b = pts[n - 1];
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (n === 2) { const k = dist / 3; out.push([a, [a[0] + t1[0] * k, a[1] + t1[1] * k], [b[0] + t2[0] * k, b[1] + t2[1] * k], b]); return; }
  let u = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  u = u.map(v => v / u[n - 1]);
  let split = n >> 1;
  for (let it = 0; it < 5; it++) {
    const bez = generate(pts, u, t1, t2, dist);
    let max = 0;
    for (let i = 1; i < n - 1; i++) { const p = cubicAt(bez, u[i]), d = (p[0] - pts[i][0]) ** 2 + (p[1] - pts[i][1]) ** 2; if (d > max) { max = d; split = i; } }
    if (max < err * err) { out.push(bez); return; }
    if (max > err * err * 16) break;
    u = u.map((t, i) => newton(bez, pts[i], t));
  }
  split = Math.max(1, Math.min(n - 2, split));
  const w = Math.min(3, split, n - 1 - split);
  const tc = unit(sub(pts[split - w], pts[split + w]));
  if (depth > 40) { out.push([a, a, b, b]); return; }
  fitCubic(pts.slice(0, split + 1), t1, tc, err, out, depth + 1);
  fitCubic(pts.slice(split), [-tc[0], -tc[1]], t2, err, out, depth + 1);
}
function generate(pts, u, t1, t2, dist) {
  const a = pts[0], b = pts.at(-1);
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i], s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
    const A1 = [t1[0] * b1, t1[1] * b1], A2 = [t2[0] * b2, t2[1] * b2];
    c00 += dot(A1, A1); c01 += dot(A1, A2); c11 += dot(A2, A2);
    const tmp = [pts[i][0] - (a[0] * (b0 + b1) + b[0] * (b2 + b3)), pts[i][1] - (a[1] * (b0 + b1) + b[1] * (b2 + b3))];
    x0 += dot(A1, tmp); x1 += dot(A2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let l = det ? (x0 * c11 - x1 * c01) / det : 0, r = det ? (c00 * x1 - c01 * x0) / det : 0;
  if (l < dist * 1e-3 || r < dist * 1e-3 || l > dist * 3 || r > dist * 3) l = r = dist / 3;
  return [a, [a[0] + t1[0] * l, a[1] + t1[1] * l], [b[0] + t2[0] * r, b[1] + t2[1] * r], b];
}
function newton(q, p, t) {
  const d = sub(cubicAt(q, t), p), s = 1 - t;
  const d1 = [0, 1].map(k => 3 * (s * s * (q[1][k] - q[0][k]) + 2 * s * t * (q[2][k] - q[1][k]) + t * t * (q[3][k] - q[2][k])));
  const d2 = [0, 1].map(k => 6 * (s * (q[2][k] - 2 * q[1][k] + q[0][k]) + t * (q[3][k] - 2 * q[2][k] + q[1][k])));
  const den = dot(d1, d1) + dot(d, d2);
  return den ? Math.max(0, Math.min(1, t - dot(d, d1) / den)) : t;
}

/** Fit smooth curves through a closed ring of points, keeping real corners. */
export function fitRing(ring, err, cornerAngle = 55) {
  const n = ring.length;
  if (n < 4) return null;
  // A corner is where the direction over a few samples changes sharply.
  const span = Math.max(2, Math.min(6, n >> 3));
  const turn = ring.map((p, i) => {
    const a = unit(sub(p, ring[(i - span + n) % n])), b = unit(sub(ring[(i + span) % n], p));
    return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI;
  });
  const corners = [];
  for (let i = 0; i < n; i++) {
    if (turn[i] < cornerAngle) continue;
    let top = true;
    for (let k = 1; k <= span; k++) if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] >= turn[i]) { top = false; break; }
    if (top) corners.push(i);
  }
  const smoothRing = !corners.length;
  if (smoothRing) {  // start at an extreme, where a node belongs anyway
    let k = 0; ring.forEach((p, i) => { if (p[0] < ring[k][0]) k = i; });
    corners.push(k);
    if (n > 24) { let j = k; ring.forEach((p, i) => { if (p[0] > ring[j][0]) j = i; }); if (j !== k) corners.push(j); corners.sort((a, b) => a - b); }
  }
  const beziers = [];
  corners.forEach((c0, k) => {
    const c1 = corners[(k + 1) % corners.length], pts = [];
    for (let i = c0; ; i = (i + 1) % n) { pts.push(ring[i]); if (i === c1 && pts.length > 1) break; if (pts.length > n + 1) break; }
    const w = Math.min(3, pts.length - 1);
    const tan = i => unit(sub(ring[(i + 3) % n], ring[(i - 3 + n) % n]));
    const t1 = smoothRing ? tan(c0) : unit(sub(pts[w], pts[0]));
    const t2 = smoothRing ? tan(c1).map(v => -v) : unit(sub(pts[pts.length - 1 - w], pts.at(-1)));
    // Straight runs become lines
    const a = pts[0], b = pts.at(-1), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!smoothRing && L > 0 && pts.every(p => Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L < err * 1.2)) { beziers.push([a, a, b, b]); return; }
    fitCubic(pts, t1, t2, err, beziers);
  });
  const nodes = beziers.map(b => node(b[0][0], b[0][1]));
  beziers.forEach((b, i) => {
    const p = nodes[i], q = nodes[(i + 1) % nodes.length];
    if (b[1] === b[0] && b[2] === b[3]) return;
    [p.ox, p.oy] = b[1]; [q.ix, q.iy] = b[2];
  });
  return { n: nodes };
}

/**
 * Trace a coverage map (0–255 per pixel, row 0 on top) at `level` into contours in pixel
 * coordinates with y up (0 = bottom edge). Outer rings run clockwise, holes counter-clockwise.
 */
export function traceMask(data, w, h, { level = 128, error = 1, minArea = 12, corner = 55 } = {}) {
  // Marching squares on pixel centres, with linear interpolation along the edges.
  const v = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : data[y * w + x]);
  const W = w + 1, segs = new Map();
  // Edge ids: horizontal edge (x,y)-(x+1,y) = 2*(y*W2+x), vertical (x,y)-(x,y+1) = +1
  const W2 = W + 2, id = (x, y, vert) => 2 * ((y + 1) * W2 + x + 1) + vert;
  const pt = new Map();
  const put = (x, y, vert) => {
    const k = id(x, y, vert);
    if (!pt.has(k)) {
      const a = v(x, y), b = vert ? v(x, y + 1) : v(x + 1, y), t = (level - a) / (b - a || 1);
      pt.set(k, vert ? [x + 0.5, h - (y + t + 0.5)] : [x + t + 0.5, h - (y + 0.5)]);
    }
    return k;
  };
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = v(x, y) >= level, tr = v(x + 1, y) >= level, br = v(x + 1, y + 1) >= level, bl = v(x, y + 1) >= level;
      const c = tl << 3 | tr << 2 | br << 1 | bl;
      if (!c || c === 15) continue;
      const T = () => put(x, y, 0), B = () => put(x, y + 1, 0), L = () => put(x, y, 1), R = () => put(x + 1, y, 1);
      const add = (a, b) => segs.set(b, a);   // walk with the ink on the right: clockwise outside
      switch (c) {
        case 1: add(B(), L()); break;
        case 2: add(R(), B()); break;
        case 3: add(R(), L()); break;
        case 4: add(T(), R()); break;
        case 5: add(T(), L()); add(B(), R()); break;
        case 6: add(T(), B()); break;
        case 7: add(T(), L()); break;
        case 8: add(L(), T()); break;
        case 9: add(B(), T()); break;
        case 10: add(L(), B()); add(R(), T()); break;
        case 11: add(R(), T()); break;
        case 12: add(L(), R()); break;
        case 13: add(B(), R()); break;
        case 14: add(L(), B()); break;
      }
    }
  }
  const out = [];
  while (segs.size) {
    const start = segs.keys().next().value, ring = [];
    let k = start;
    while (segs.has(k)) { ring.push(pt.get(k)); const nx = segs.get(k); segs.delete(k); k = nx; }
    let a = 0;
    for (let i = 0; i < ring.length; i++) { const q = ring[(i + 1) % ring.length]; a += ring[i][0] * q[1] - q[0] * ring[i][1]; }
    if (Math.abs(a / 2) < minArea) continue;
    // Drop points that sit almost on top of each other; they only disturb the tangents.
    const clean = ring.filter((p, i) => { const q = ring[(i + ring.length - 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.25; });
    const c = fitRing(clean, error, corner);
    if (c) out.push(c);
  }
  return tidy(out);
}
