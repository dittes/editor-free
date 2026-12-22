// shapes.js
// Recognises a hand-drawn line, circle, ellipse, triangle or rectangle (hold the pen still at the
// end of a stroke) and builds the point lists for the shape tool.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts.at(-1), L = dist(a, b) || 1e-6;
  let best = 0, k = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], d = L < 1e-3 ? dist(p, a) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L;
    if (d > best) { best = d; k = i; }
  }
  return best > eps ? [...simplify(pts.slice(0, k + 1), eps).slice(0, -1), ...simplify(pts.slice(k), eps)] : [a, b];
}

/** Even spacing along the path. */
function resample(pts, n) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  const gap = total / (n - 1), out = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = dist(a, b);
    let at = gap - acc;
    while (at <= d && d > 0) { out.push({ x: a.x + (b.x - a.x) * at / d, y: a.y + (b.y - a.y) * at / d }); at += gap; }
    acc = d - (at - gap);
  }
  while (out.length < n) out.push(pts.at(-1));
  return [out.slice(0, n), total];
}

export function ellipsePoints(cx, cy, rx, ry, rot = 0) {
  const n = Math.max(24, Math.min(400, Math.ceil(Math.max(rx, ry) * 1.2))), c = Math.cos(rot), s = Math.sin(rot);
  return Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 2 * Math.PI, x = Math.cos(a) * rx, y = Math.sin(a) * ry; return { x: cx + x * c - y * s, y: cy + x * s + y * c }; });
}

/** Returns { kind, points } or null when nothing fits well. */
export function recognise(raw) {
  if (raw.length < 4) return null;
  const [pts, total] = resample(raw, 96);
  if (total < 20) return null;
  const a = pts[0], b = pts.at(-1), chord = dist(a, b);
  const off = Math.max(...pts.map(p => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / (chord || 1)));
  if (chord > total * 0.85 && off < chord * 0.09) return { kind: 'line', points: [a, b] };
  if (chord > total * 0.22) {
    const s = simplify(pts, total * 0.03);
    return s.length <= 6 ? { kind: 'polyline', points: s } : null;
  }

  // Closed shape: compare an ellipse with a polygon
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let xx = 0, yy = 0, xy = 0;
  for (const p of pts) { xx += (p.x - cx) ** 2; yy += (p.y - cy) ** 2; xy += (p.x - cx) * (p.y - cy); }
  let rot = 0.5 * Math.atan2(2 * xy, xx - yy);
  const c = Math.cos(rot), s = Math.sin(rot);
  let mu = 0, mv = 0, u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  const uv = pts.map(p => [(p.x - cx) * c + (p.y - cy) * s, -(p.x - cx) * s + (p.y - cy) * c]);
  for (const [u, v] of uv) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  mu = (u0 + u1) / 2; mv = (v0 + v1) / 2;
  let rx = (u1 - u0) / 2, ry = (v1 - v0) / 2;
  if (rx < 2 || ry < 2) return null;
  const ellErr = uv.reduce((q, [u, v]) => q + Math.abs(Math.hypot((u - mu) / rx, (v - mv) / ry) - 1), 0) / uv.length;
  const ex = cx + mu * c - mv * s, ey = cy + mu * s + mv * c;

  // Corners: simplify from the point farthest from the centre, which is a corner if there are any
  let far = 0;
  pts.forEach((p, i) => { if (Math.hypot(p.x - ex, p.y - ey) > Math.hypot(pts[far].x - ex, pts[far].y - ey)) far = i; });
  const loop = [...pts.slice(far), ...pts.slice(0, far + 1)];
  const half = loop.length >> 1;
  let corners = [...simplify(loop.slice(0, half + 1), total * 0.035).slice(0, -1), ...simplify(loop.slice(half), total * 0.035).slice(0, -1)];
  // Drop near-straight corners
  corners = corners.filter((p, i, all) => { const q = all[(i + all.length - 1) % all.length], r = all[(i + 1) % all.length]; const t = Math.abs(Math.atan2((p.x - q.x) * (r.y - p.y) - (p.y - q.y) * (r.x - p.x), (p.x - q.x) * (r.x - p.x) + (p.y - q.y) * (r.y - p.y))); return t > 0.45; });
  const segDist = (p, q, r) => { const l = dist(q, r) || 1, u = Math.max(0, Math.min(1, ((p.x - q.x) * (r.x - q.x) + (p.y - q.y) * (r.y - q.y)) / l / l)); return Math.hypot(p.x - q.x - (r.x - q.x) * u, p.y - q.y - (r.y - q.y) * u); };
  const polyErr = corners.length >= 3 ? pts.reduce((q, p) => q + Math.min(...corners.map((k, i) => segDist(p, k, corners[(i + 1) % corners.length]))), 0) / pts.length / ((rx + ry) / 2) : 9;

  if (corners.length >= 3 && corners.length <= 4 && polyErr < ellErr * 0.9 && polyErr < 0.12) {
    if (corners.length === 4) {
      // Nearly square corners: make it a true rectangle, level if it almost is
      const e = i => ({ x: corners[(i + 1) % 4].x - corners[i].x, y: corners[(i + 1) % 4].y - corners[i].y });
      const right = [0, 1, 2, 3].every(i => { const p = e(i), q = e((i + 1) % 4); return Math.abs(p.x * q.x + p.y * q.y) / (Math.hypot(p.x, p.y) * Math.hypot(q.x, q.y) || 1) < 0.35; });
      if (right) {
        let ang = Math.atan2(e(0).y - e(2).y, e(0).x - e(2).x);
        const snap = Math.round(ang / (Math.PI / 2)) * Math.PI / 2;
        if (Math.abs(ang - snap) < 0.16) ang = snap;
        const w = (dist(corners[0], corners[1]) + dist(corners[2], corners[3])) / 2, h = (dist(corners[1], corners[2]) + dist(corners[3], corners[0])) / 2;
        const mx = corners.reduce((q, p) => q + p.x, 0) / 4, my = corners.reduce((q, p) => q + p.y, 0) / 4, C = Math.cos(ang), S = Math.sin(ang);
        corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: mx + i * w / 2 * C - j * h / 2 * S, y: my + i * w / 2 * S + j * h / 2 * C }));
      }
    }
    return { kind: corners.length === 3 ? 'triangle' : 'rect', points: [...corners, corners[0]] };
  }
  if (ellErr < 0.14) {
    if (Math.min(rx, ry) / Math.max(rx, ry) > 0.85) { rx = ry = (rx + ry) / 2; rot = 0; }
    return { kind: 'ellipse', points: ellipsePoints(ex, ey, rx, ry, rot) };
  }
  return null;
}

/** Outline of a dragged shape. shift: straight angles, squares and circles. alt: from the centre. */
export function shapePoints(kind, a, b, { shift = false, alt = false } = {}) {
  let { x: x1, y: y1 } = b;
  const dx = x1 - a.x, dy = y1 - a.y;
  if (kind === 'line') {
    if (shift) { const l = Math.hypot(dx, dy), g = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12; x1 = a.x + Math.cos(g) * l; y1 = a.y + Math.sin(g) * l; }
    return [{ x: a.x, y: a.y }, { x: x1, y: y1 }];
  }
  if (shift) { const s = Math.max(Math.abs(dx), Math.abs(dy)); x1 = a.x + Math.sign(dx || 1) * s; y1 = a.y + Math.sign(dy || 1) * s; }
  const x0 = alt ? 2 * a.x - x1 : a.x, y0 = alt ? 2 * a.y - y1 : a.y;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
  if (kind === 'ellipse') return ellipsePoints(cx, cy, rx, ry);
  if (kind === 'triangle') return [{ x: cx, y: cy - ry }, { x: cx + rx, y: cy + ry }, { x: cx - rx, y: cy + ry }, { x: cx, y: cy - ry }];
  return [{ x: cx - rx, y: cy - ry }, { x: cx + rx, y: cy - ry }, { x: cx + rx, y: cy + ry }, { x: cx - rx, y: cy + ry }, { x: cx - rx, y: cy - ry }];
}
