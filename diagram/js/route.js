// route.js
// Paths for connectors. Right-angled connectors are routed around the shapes between their ends
// with an A* search on the grid spanned by the shapes' edges. The user can fix the bends by hand.

import { ports, outlineHit, SHAPES, LIFE } from './shapes.js';
import { resolve } from './tree.js';

const DIR = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const OPP = { n: 's', s: 'n', e: 'w', w: 'e' };
const STUB = 20, CLEAR = 9;
const r = v => Math.round(v * 100) / 100;

/** Height at which a message meets a lifeline, from the top of the lifeline. */
export const lifeAt = (n, at) => Math.max(LIFE + 4, Math.min(n.h, at ?? n.h / 2));

const endpoint = (end, ctx) => {
  const n = end.id && ctx.byId.get(end.id);
  if (!n) return { x: end.x || 0, y: end.y || 0, free: true };
  const st = resolve(n, ctx);
  if (st.def.life) return { n, life: true, free: true, x: n.x + n.w / 2, y: n.y + lifeAt(n, end.at) }; // a message meets the line at a height of its own
  return { n, shape: st.shape, x: n.x, y: n.y, w: n.w, h: n.h, p: end.p && end.p !== 'auto' ? end.p : null, diamond: ['decision', 'diamond'].includes(st.shape) };
};
export const portAt = (e, side) => { const q = ports(e.shape, e.w, e.h)[side]; return [e.x + q[0], e.y + q[1]]; };
const centre = e => (e.free ? [e.x, e.y] : [e.x + e.w / 2, e.y + e.h / 2]);

/** Picks the sides a connector leaves from and arrives at. */
function chooseSides(A, B, use) {
  const sides = e => (e.free ? [null] : e.p ? [e.p] : ['s', 'e', 'n', 'w']);
  let best = null;
  for (const a of sides(A)) for (const b of sides(B)) {
    const p = a ? portAt(A, a) : [A.x, A.y], q = b ? portAt(B, b) : [B.x, B.y];
    const dx = q[0] - p[0], dy = q[1] - p[1];
    let cost = Math.abs(dx) + Math.abs(dy);
    const ahead = (d, x, y) => d[0] * x + d[1] * y;
    if (a) { const v = ahead(DIR[a], dx, dy); if (v < 10) cost += 160 - v; }
    if (b) { const v = ahead(DIR[b], -dx, -dy); if (v < 10) cost += 160 - v; }
    if (a && b) {
      if (a === OPP[b]) { const off = a === 'n' || a === 's' ? Math.abs(dx) : Math.abs(dy); cost += off < 2 ? 0 : A.diamond ? 66 : 30; } else cost += a === b ? 90 : (A.diamond ? 26 : 60) + Math.max(0, 40 - Math.min(Math.abs(dx), Math.abs(dy))) * 1.5;
    }
    if (a && !A.p) { const u = use.get(A.n.id + a); if (u) cost += u.in ? 70 : A.diamond ? 60 : 0; }
    if (b && !B.p) { const u = use.get(B.n.id + b); if (u) cost += u.out ? 70 : 0; }
    if (!best || cost < best.cost) best = { cost, a, b };
  }
  return best;
}

const cache = new Map();

function simplify(pts) {
  const out = [];
  for (const p of pts) {
    const a = out.at(-2), b = out.at(-1);
    if (b && Math.abs(b[0] - p[0]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01) continue;
    if (a && ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01))) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

const hits = (p, q, o, m) => Math.max(p[0], q[0]) > o.x - m && Math.min(p[0], q[0]) < o.x + o.w + m && Math.max(p[1], q[1]) > o.y - m && Math.min(p[1], q[1]) < o.y + o.h + m;

function searchRoute(S, sd, E, ed, obstacles) {
  let ls = STUB, le = STUB;
  if (sd && ed && sd === OPP[ed]) {
    const gap = (E[0] - S[0]) * DIR[sd][0] + (E[1] - S[1]) * DIR[sd][1];
    if (gap > 0 && gap < 2 * STUB) ls = le = gap / 2;
  }
  const s = sd ? [S[0] + DIR[sd][0] * ls, S[1] + DIR[sd][1] * ls] : S;
  const e = ed ? [E[0] + DIR[ed][0] * le, E[1] + DIR[ed][1] * le] : E;
  const obs = obstacles.map(o => ({ ...o, m: hits(s, s, o, CLEAR) || hits(e, e, o, CLEAR) ? 0.5 : CLEAR }));
  const xs = new Set([s[0], e[0], (s[0] + e[0]) / 2]), ys = new Set([s[1], e[1], (s[1] + e[1]) / 2]);
  for (const o of obs) { xs.add(o.x - STUB); xs.add(o.x + o.w + STUB); ys.add(o.y - STUB); ys.add(o.y + o.h + STUB); }
  const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
  const nx = X.length, key = (i, j, d) => (j * nx + i) * 4 + d;
  const D = ['n', 'e', 's', 'w'];
  const si = X.indexOf(s[0]), sj = Y.indexOf(s[1]), ei = X.indexOf(e[0]), ej = Y.indexOf(e[1]);
  const dist = new Map(), prev = new Map(), heap = [];
  const push = (f, k) => { heap.push([f, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const hEst = (i, j) => Math.abs(X[i] - e[0]) + Math.abs(Y[j] - e[1]);
  for (let d = 0; d < 4; d++) if (!sd || D[d] === sd) { const k = key(si, sj, d); dist.set(k, 0); push(hEst(si, sj), k); }
  const BEND = 36, endDir = ed ? D.indexOf(OPP[ed]) : -1;
  let goal = null, steps = 0;
  while (heap.length && steps++ < 20000) {
    const [f, k] = pop();
    const d = k % 4, c = k >> 2, i = c % nx, j = (c - i) / nx, g = dist.get(k);
    if (f > g + hEst(i, j) + 1e-6) continue;
    if (i === ei && j === ej) { if (endDir < 0 || d === endDir) { goal = k; break; } }
    for (let q = 0; q < 4; q++) {
      if (q === (d + 2) % 4) continue;
      if (q !== d) { const kk = key(i, j, q), ng = g + BEND; if (ng < (dist.get(kk) ?? Infinity)) { dist.set(kk, ng); prev.set(kk, k); push(ng + hEst(i, j), kk); } continue; }
      const ii = i + DIR[D[q]][0], jj = j + DIR[D[q]][1];
      if (ii < 0 || jj < 0 || ii >= nx || jj >= Y.length) continue;
      const p1 = [X[i], Y[j]], p2 = [X[ii], Y[jj]];
      if (obs.some(o => hits(p1, p2, o, o.m))) continue;
      const kk = key(ii, jj, q), ng = g + Math.abs(p1[0] - p2[0]) + Math.abs(p1[1] - p2[1]);
      if (ng < (dist.get(kk) ?? Infinity)) { dist.set(kk, ng); prev.set(kk, k); push(ng + hEst(ii, jj), kk); }
    }
  }
  if (goal === null) {
    const vertical = sd === 'n' || sd === 's';
    const m = vertical ? [[s[0], (s[1] + e[1]) / 2], [e[0], (s[1] + e[1]) / 2]] : [[(s[0] + e[0]) / 2, s[1]], [(s[0] + e[0]) / 2, e[1]]];
    return simplify([S, s, ...m, e, E]);
  }
  const mid = [];
  for (let k = goal; k !== undefined; k = prev.get(k)) { const c = k >> 2, i = c % nx; mid.push([X[i], Y[(c - i) / nx]]); }
  let pts = simplify([S, ...mid.reverse(), E]);
  // A single jog looks best half way between the two shapes
  if (pts.length === 4) {
    const v = Math.abs(pts[1][0] - pts[2][0]) < 0.01, k = v ? 0 : 1, c = (S[k] + E[k]) / 2;
    if ((pts[1][k] - S[k]) * (E[k] - pts[1][k]) > 0) {
      const alt = pts.map(p => [...p]); alt[1][k] = c; alt[2][k] = c;
      if (!obs.some(o => hits(alt[0], alt[1], o, 0) || hits(alt[1], alt[2], o, Math.min(o.m, 6)) || hits(alt[2], alt[3], o, 0))) pts = alt;
    }
  }
  return pts;
}

/** Bends set by hand, adapted to where the two ends are now. */
function manualRoute(S, sd, E, ed, bends) {
  const pts = bends.map(p => [...p]);
  const vert = d => d === 'n' || d === 's';
  const first = pts[0], last = pts.at(-1);
  if (sd ? vert(sd) : pts.length > 1 ? Math.abs(pts[0][1] - pts[1][1]) < 0.5 : Math.abs(first[0] - S[0]) < Math.abs(first[1] - S[1])) first[0] = S[0]; else first[1] = S[1];
  if (ed ? vert(ed) : pts.length > 1 ? Math.abs(pts.at(-2)[1] - last[1]) < 0.5 : Math.abs(last[0] - E[0]) < Math.abs(last[1] - E[1])) last[0] = E[0]; else last[1] = E[1];
  // One bend cannot serve two parallel ends once they move apart: add the missing corner
  if (pts.length === 1 && Math.abs(first[0] - E[0]) > 0.5 && Math.abs(first[1] - E[1]) > 0.5) pts.push(vert(ed) ? [E[0], first[1]] : [first[0], E[1]]);
  return simplify([S, ...pts, E]);
}

/** Rounded corners for a polyline. */
export function roundedPath(pts, rad = 8) {
  let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), q = Math.min(rad, l1 / 2, l2 / 2);
    if (q < 0.5) { d += `L${r(b[0])} ${r(b[1])}`; continue; }
    d += `L${r(b[0] - (b[0] - a[0]) / l1 * q)} ${r(b[1] - (b[1] - a[1]) / l1 * q)}Q${r(b[0])} ${r(b[1])} ${r(b[0] + (c[0] - b[0]) / l2 * q)} ${r(b[1] + (c[1] - b[1]) / l2 * q)}`;
  }
  return d + `L${r(pts.at(-1)[0])} ${r(pts.at(-1)[1])}`;
}

/** The point (and angle) at fraction t of a polyline. */
export function along(pts, t) {
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let s = len.reduce((a, b) => a + b, 0) * t;
  for (let i = 0; i < len.length; i++) {
    if (s <= len[i] || i === len.length - 1) { const k = len[i] ? Math.min(1, s / len[i]) : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; }
    s -= len[i];
  }
  return pts[0];
}

/** Fraction of the way along a polyline that is closest to (x, y). */
export function nearestT(pts, x, y) {
  let best = [Infinity, 0.5], run = 0;
  const total = pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0) || 1;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (l * l)));
    const d = Math.hypot(a[0] + dx * k - x, a[1] + dy * k - y);
    if (d < best[0]) best = [d, (run + l * k) / total];
    run += l;
  }
  return best[1];
}

const bezier = (a, b, c, d) => Array.from({ length: 25 }, (_, i) => { const t = i / 24, u = 1 - t; return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]); });

/**
 * Routes every connector. Returns Map id → { pts, curve, a, b }: pts is the polyline (for curves a
 * sampled one, with the control points in `curve`), a and b the sides used.
 */
export function routeAll(data, ctx) {
  const out = new Map(), use = new Map();
  const mark = (e, side, k) => { if (!e.free && side) { const id = e.n.id + side; use.set(id, { ...(use.get(id) || {}), [k]: true }); } };
  const solid = data.nodes.filter(n => !ctx.hidden(n.id) && !SHAPES[n.shape]?.container && !SHAPES[n.shape]?.life && n.shape !== 'text');
  for (const e of data.edges) {
    const A = endpoint(e.a, ctx), B = endpoint(e.b, ctx);
    if ((A.n && ctx.hidden(A.n.id)) || (B.n && ctx.hidden(B.n.id))) continue;
    if (A.life && A.n === B.n) { // a message to itself
      const x = A.x + 40, y = Math.max(B.y, A.y + 14);
      out.set(e.id, { pts: [[A.x, A.y], [x, A.y], [x, y], [A.x, y]], self: true });
      continue;
    }
    if (A.n && A.n === B.n) { // loop back to the same shape
      const p = portAt(A, 'e'), q = portAt(A, 'n'), x = A.x + A.w + 24, y = A.y - 24;
      const pts = [p, [x, p[1]], [x, y], [q[0], y], q];
      out.set(e.id, { pts, a: 'e', b: 'n' });
      continue;
    }
    if (e.route === 'straight') {
      const ca = centre(A), cb = centre(B);
      const p = A.free ? ca : A.p ? portAt(A, A.p) : outlineHit(A.shape, A.x, A.y, A.w, A.h, ...(B.p ? portAt(B, B.p) : cb));
      const q = B.free ? cb : B.p ? portAt(B, B.p) : outlineHit(B.shape, B.x, B.y, B.w, B.h, ...(A.p ? portAt(A, A.p) : ca));
      out.set(e.id, { pts: [p, q] });
      continue;
    }
    const side = chooseSides(A, B, use);
    mark(A, side.a, 'out'); mark(B, side.b, 'in');
    const S = side.a ? portAt(A, side.a) : [A.x, A.y], E = side.b ? portAt(B, side.b) : [B.x, B.y];
    if (e.route === 'curve') {
      const l = Math.max(30, Math.min(160, Math.hypot(E[0] - S[0], E[1] - S[1]) * 0.45));
      const h = Math.abs(E[0] - S[0]) > Math.abs(E[1] - S[1]);
      const da = side.a ? DIR[side.a] : h ? [Math.sign(E[0] - S[0]), 0] : [0, Math.sign(E[1] - S[1])];
      const db = side.b ? DIR[side.b] : [-da[0], -da[1]];
      const c1 = [S[0] + da[0] * l, S[1] + da[1] * l], c2 = [E[0] + db[0] * l, E[1] + db[1] * l];
      out.set(e.id, { pts: bezier(S, c1, c2, E), curve: [S, c1, c2, E], ...side });
      continue;
    }
    if (e.pts?.length) { out.set(e.id, { pts: manualRoute(S, side.a, E, side.b, e.pts), manual: true, ...side }); continue; }
    const box = [Math.min(S[0], E[0]) - 60, Math.min(S[1], E[1]) - 60, Math.max(S[0], E[0]) + 60, Math.max(S[1], E[1]) + 60];
    const inside = (n, p) => p[0] > n.x + 1 && p[0] < n.x + n.w - 1 && p[1] > n.y + 1 && p[1] < n.y + n.h - 1;
    const obs = solid.filter(n => n.x < box[2] && n.x + n.w > box[0] && n.y < box[3] && n.y + n.h > box[1])
      .filter(n => n === A.n || n === B.n || (!inside(n, S) && !inside(n, E))).slice(0, 24);
    const key = [S, E].flat().map(r).join() + side.a + side.b + obs.map(n => [n.x, n.y, n.w, n.h].map(r).join()).join('|');
    let pts = cache.get(key);
    if (!pts) {
      if (cache.size > 4000) cache.clear();
      pts = searchRoute(S, side.a, E, side.b, obs.map(({ x, y, w, h }) => ({ x, y, w, h })));
      cache.set(key, pts);
    }
    out.set(e.id, { pts, ...side });
  }
  return out;
}
