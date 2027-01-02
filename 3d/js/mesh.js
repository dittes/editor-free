// mesh.js
// Triangle meshes: joining points, checking, repairing, measuring and finding the best side to print on.
// A mesh is { pos: Float32Array (x, y, z …), idx: Uint32Array (three points per triangle) }. No DOM.

import { bounds, sizeOf, sub, cross, dot, unit, len } from './math.js';

const diagonal = pos => { const b = bounds(pos); return b ? len(sizeOf(b)) : 0; };

/** Joins points closer than tol (0 = exactly equal). Triangles that collapse disappear. */
export function weld({ pos, idx }, tol = 0) {
  const n = pos.length / 3, map = new Uint32Array(n);
  let size = 16;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), out = [], k = tol ? 1 / tol : 0;
  const f = new Float32Array(3), u = new Int32Array(f.buffer);
  const hash = (a, b, c) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0;
  const cells = tol ? [] : null;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let found = -1;
    if (!tol) {
      f[0] = x + 0; f[1] = y + 0; f[2] = z + 0;       // + 0 turns -0 into 0
      let h = hash(u[0] ^ (u[0] >>> 13), u[1] ^ (u[1] >>> 11), u[2] ^ (u[2] >>> 12)) & (size - 1);
      while (table[h] !== -1) {
        const j = table[h] * 3;
        if (out[j] === f[0] && out[j + 1] === f[1] && out[j + 2] === f[2]) { found = table[h]; break; }
        h = (h + 1) & (size - 1);
      }
      if (found < 0) { table[h] = count; out.push(f[0], f[1], f[2]); found = count++; }
    } else {
      const a = Math.floor(x * k), b = Math.floor(y * k), c = Math.floor(z * k);
      let best = tol * tol;
      for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
        for (let j = table[hash(a + da, b + db, c + dc) & (size - 1)]; j !== -1; j = cells[j]) {
          const q = (out[j * 3] - x) ** 2 + (out[j * 3 + 1] - y) ** 2 + (out[j * 3 + 2] - z) ** 2;
          if (q <= best) { best = q; found = j; }
        }
      }
      if (found < 0) { const h = hash(a, b, c) & (size - 1); cells[count] = table[h]; table[h] = count; out.push(x, y, z); found = count++; }
    }
    map[i] = found;
  }
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = map[idx[i]], b = map[idx[i + 1]], c = map[idx[i + 2]];
    if (a !== b && b !== c && c !== a) tris.push(a, b, c);
  }
  return compact({ pos: new Float32Array(out), idx: new Uint32Array(tris) });
}

/** Drops points that no triangle uses. */
export function compact({ pos, idx }) {
  const n = pos.length / 3, map = new Int32Array(n).fill(-1);
  let c = 0;
  for (const v of idx) if (map[v] < 0) map[v] = c++;
  if (c === n) return { pos, idx };
  const out = new Float32Array(c * 3), o = new Uint32Array(idx.length);
  for (let i = 0; i < n; i++) if (map[i] >= 0) out.set(pos.subarray(i * 3, i * 3 + 3), map[i] * 3);
  for (let i = 0; i < idx.length; i++) o[i] = map[idx[i]];
  return { pos: out, idx: o };
}

/** Half edges grouped by edge: calls fn(list) with the corners (triangle * 3 + k) that start each edge. */
function eachEdge(idx, n, fn) {
  const start = new Uint32Array(n + 1), m = idx.length;
  const next = i => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < m; i++) start[Math.min(idx[i], idx[next(i)]) + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const at = start.slice(), items = new Uint32Array(m);
  for (let i = 0; i < m; i++) items[at[Math.min(idx[i], idx[next(i)])]++] = i;
  const list = [];
  for (let v = 0; v < n; v++) {
    const e = start[v + 1];
    for (let i = start[v]; i < e; i++) {
      if (items[i] === 0xffffffff) continue;
      const c = items[i], far = Math.max(idx[c], idx[next(c)]);
      list.length = 0;
      list.push(c);
      for (let j = i + 1; j < e; j++) {
        const d = items[j];
        if (d !== 0xffffffff && Math.max(idx[d], idx[next(d)]) === far) { list.push(d); items[j] = 0xffffffff; }
      }
      fn(list, v, far);
    }
  }
}

const faceNormal = (pos, a, b, c) => {
  const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

/** Volume (negative = inside out) and surface. */
export function measure({ pos, idx }) {
  let v = 0, a = 0;
  // From a point of the mesh, so that models far from the origin stay exact
  const ox = pos[0] || 0, oy = pos[1] || 0, oz = pos[2] || 0;
  for (let i = 0; i < idx.length; i += 3) {
    const p = idx[i] * 3, q = idx[i + 1] * 3, r = idx[i + 2] * 3;
    const ax = pos[p] - ox, ay = pos[p + 1] - oy, az = pos[p + 2] - oz, bx = pos[q] - ox, by = pos[q + 1] - oy, bz = pos[q + 2] - oz, cx = pos[r] - ox, cy = pos[r + 1] - oy, cz = pos[r + 2] - oz;
    v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const n = faceNormal(pos, idx[i], idx[i + 1], idx[i + 2]);
    a += Math.hypot(n[0], n[1], n[2]);
  }
  return { volume: v / 6, area: a / 2 };
}

/** What is wrong with a mesh: open edges, edges with more than two faces, turned faces, doubled faces, loose pieces. */
export function analyze(mesh) {
  const { pos, idx } = mesh, n = pos.length / 3, parent = new Int32Array(idx.length / 3).map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  let open = 0, crowded = 0, turned = 0;
  eachEdge(idx, n, (list, v) => {
    if (list.length === 1) open++;
    else if (list.length === 2) { if ((idx[list[0]] === v) === (idx[list[1]] === v)) turned++; } else crowded++;
    for (let i = 1; i < list.length; i++) parent[find((list[i] / 3) | 0)] = find((list[0] / 3) | 0);
  });
  let pieces = 0;
  for (let i = 0; i < parent.length; i++) if (parent[i] === i) pieces++;
  const { volume, area } = measure(mesh);
  return { tris: idx.length / 3, verts: n, open, crowded, turned, pieces, volume, area, inverted: !open && !turned && volume < 0, ok: !open && !crowded && !turned && volume > 0 };
}

// ─── Repair ───────────────────────────────────────────────────────────────────

/** Removes triangles without area and triangles that occur twice. */
function clean({ pos, idx }, count) {
  const keep = [], seen = new Map(), tri = idx.length / 3;
  const drop = new Uint8Array(tri);
  for (let i = 0; i < tri; i++) {
    const a = idx[i * 3], b = idx[i * 3 + 1], c = idx[i * 3 + 2];
    if (a === b || b === c || a === c) { drop[i] = 1; count.flat++; continue; }
    const s = [a, b, c].sort((x, y) => x - y), key = `${s[0]},${s[1]},${s[2]}`, old = seen.get(key);
    const even = (a === s[0] && b === s[1]) || (b === s[0] && c === s[1]) || (c === s[0] && a === s[1]);
    if (old === undefined) { seen.set(key, even ? i + 1 : -(i + 1)); continue; }
    count.double++;
    drop[i] = 1;
    // Two that face each other close off nothing: both go.
    if ((old > 0) !== even) { drop[Math.abs(old) - 1] = 1; seen.delete(key); }
  }
  for (let i = 0; i < tri; i++) if (!drop[i]) keep.push(idx[i * 3], idx[i * 3 + 1], idx[i * 3 + 2]);
  return { pos, idx: new Uint32Array(keep) };
}

/**
 * Pairs up the faces along every edge, turns neighbours the same way round and splits points where the surface only
 * touches itself. The result has every edge used by one face (an open edge) or two.
 */
function orient({ pos, idx }, count) {
  const tri = idx.length / 3, mate = new Int32Array(idx.length).fill(-1), n = pos.length / 3;
  const next = i => (i % 3 === 2 ? i - 2 : i + 1);
  eachEdge(idx, n, (list, v, w) => {
    if (list.length === 1) return;
    if (list.length === 2) { mate[list[0]] = list[1]; mate[list[1]] = list[0]; return; }
    // More than two faces: go around the edge and pair each face with the neighbour that encloses material with it.
    count.crowded++;
    const axis = unit([pos[w * 3] - pos[v * 3], pos[w * 3 + 1] - pos[v * 3 + 1], pos[w * 3 + 2] - pos[v * 3 + 2]]);
    const side = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = unit(cross(axis, side)), e2 = cross(axis, e1);
    const ring = list.map(c => {
      const o = idx[c % 3 === 0 ? c + 2 : c - 1], d = [pos[o * 3] - pos[v * 3], pos[o * 3 + 1] - pos[v * 3 + 1], pos[o * 3 + 2] - pos[v * 3 + 2]];
      return { c, a: Math.atan2(dot(d, e2), dot(d, e1)), fwd: idx[c] === v };
    }).sort((p, q) => p.a - q.a);
    // With outward normals the material lies on one fixed side, so a forward face pairs with the next backward one.
    const left = new Set(ring);
    for (let round = 0; round < ring.length && left.size > 1; round++) {
      const r = [...left];
      let hit = false;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        if (!a.fwd && b.fwd && a !== b && left.has(a) && left.has(b)) { mate[a.c] = b.c; mate[b.c] = a.c; left.delete(a); left.delete(b); hit = true; }
      }
      if (!hit) break;
    }
    const rest = [...left];
    for (let i = 0; i + 1 < rest.length; i += 2) { mate[rest[i].c] = rest[i + 1].c; mate[rest[i + 1].c] = rest[i].c; }
  });
  // Spread the direction of the first face over each piece; keep the direction most of its faces had.
  const piece = new Int32Array(tri).fill(-1), flip = new Uint8Array(tri), pieces = [];
  for (let s = 0; s < tri; s++) {
    if (piece[s] >= 0) continue;
    const id = pieces.length, list = [s];
    piece[s] = id;
    let turned = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      turned += flip[f];
      for (let k = f * 3; k < f * 3 + 3; k++) {
        const m = mate[k];
        if (m < 0) continue;
        const g = (m / 3) | 0, same = idx[k] === idx[m], want = same ? 1 - flip[f] : flip[f];   // same start = facing opposite ways
        if (piece[g] < 0) { piece[g] = id; flip[g] = want; list.push(g); } else if (flip[g] !== want) { mate[k] = mate[m] = -1; count.twisted++; }
      }
    }
    if (turned * 2 > list.length) for (const f of list) flip[f] ^= 1;
    count.turned += Math.min(turned, list.length - turned);
    pieces.push(list);
  }
  // Corners joined across paired edges become one point each.
  const parent = new Int32Array(idx.length).map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let k = 0; k < idx.length; k++) {
    const m = mate[k];
    if (m <= k) continue;
    const k2 = next(k), m2 = next(m);
    if (idx[k] === idx[m]) { parent[find(k)] = find(m); parent[find(k2)] = find(m2); } else { parent[find(k)] = find(m2); parent[find(k2)] = find(m); }
  }
  const id = new Map(), p = [], out = new Uint32Array(idx.length);
  for (let f = 0; f < tri; f++) for (let k = 0; k < 3; k++) {
    const c = f * 3 + (flip[f] && k ? 3 - k : k), r = find(c);
    let v = id.get(r);
    if (v === undefined) { v = p.length / 3; id.set(r, v); p.push(pos[idx[c] * 3], pos[idx[c] * 3 + 1], pos[idx[c] * 3 + 2]); }
    out[f * 3 + k] = v;
  }
  return { mesh: { pos: new Float32Array(p), idx: out }, pieces };
}

/** The open borders as loops of points, each running against the faces beside it. */
function borders({ pos, idx }) {
  const to = new Map();
  eachEdge(idx, pos.length / 3, list => {
    if (list.length !== 1) return;
    const c = list[0], a = idx[c], b = idx[c % 3 === 2 ? c - 2 : c + 1];
    if (!to.has(b)) to.set(b, []);
    to.get(b).push(a);
  });
  const loops = [];
  for (const s of [...to.keys()]) {
    while (to.get(s)?.length) {
      const path = [s], at = new Map([[s, 0]]);
      let v = s;
      for (;;) {
        const w = to.get(v)?.pop();
        if (w === undefined) break;
        if (at.has(w)) {          // closed: cut this loop off and go on with the rest
          const loop = path.splice(at.get(w));
          for (const x of loop) at.delete(x);
          if (loop.length > 2) loops.push(loop);
          path.push(w); at.set(w, path.length - 1);
          v = w;
          if (!to.get(v)?.length) break;
          continue;
        }
        path.push(w); at.set(w, path.length - 1); v = w;
      }
    }
  }
  return loops;
}

const loopNormal = (P, loop) => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = P(loop[i]), b = P(loop[(i + 1) % loop.length]);
    x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
};

/** Smallest-area triangles over a hole that is not flat (dynamic programming, up to about 120 points). */
function smallestPatch(P, loop) {
  const n = loop.length, cost = Array.from({ length: n }, () => new Float64Array(n)), cut = Array.from({ length: n }, () => new Int32Array(n)), pts = loop.map(P);
  const area = (i, j, k) => len(cross(sub(pts[j], pts[i]), sub(pts[k], pts[i])));
  for (let d = 2; d < n; d++) for (let i = 0; i + d < n; i++) {
    const j = i + d;
    let best = Infinity;
    for (let k = i + 1; k < j; k++) { const c = cost[i][k] + cost[k][j] + area(i, k, j); if (c < best) { best = c; cut[i][j] = k; } }
    cost[i][j] = best;
  }
  const out = [], stack = [[0, n - 1]];
  while (stack.length) { const [i, j] = stack.pop(); if (j - i < 2) continue; const k = cut[i][j]; out.push(loop[i], loop[k], loop[j]); stack.push([i, k], [k, j]); }
  return out;
}

/** Closes the open borders. triangulate(polygons) → [[a, b, c] …] comes from the geometry library. */
function fill(mesh, triangulate, count) {
  const loops = borders(mesh);
  if (!loops.length) return mesh;
  const pos = Array.from(mesh.pos), add = [], D = diagonal(mesh.pos) || 1;
  const P = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  const flat = [], rest = [];
  for (const loop of loops) {
    const n = loopNormal(P, loop), l = len(n), c = loop.map(P).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]).map(v => v / loop.length);
    const u = l ? n.map(v => v / l) : [0, 0, 1], d = dot(u, c);
    if (l > 1e-12 * D * D && loop.every(i => Math.abs(dot(P(i), u) - d) < D * 2e-3)) flat.push({ loop, u, d, area: l }); else rest.push(loop);
  }
  // Borders in one plane belong together: the ring at the end of a pipe has two.
  flat.sort((a, b) => b.area - a.area);
  while (flat.length) {
    const a = flat.shift(), same = [a];
    for (let i = flat.length - 1; i >= 0; i--) if (Math.abs(dot(a.u, flat[i].u)) > 0.9999 && Math.abs(Math.sign(dot(a.u, flat[i].u)) * flat[i].d - a.d) < D * 2e-3) same.push(...flat.splice(i, 1));
    const e1 = unit(Math.abs(a.u[0]) < 0.9 ? cross(a.u, [1, 0, 0]) : cross(a.u, [0, 1, 0])), e2 = cross(a.u, e1);
    const inside = (q, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > q[1]) !== (poly[j][1] > q[1]) && q[0] < (poly[j][0] - poly[i][0]) * (q[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
    for (const s of same) s.poly = s.loop.map(i => { const p = P(i); return [dot(p, e1), dot(p, e2)]; });
    // Counter-clockwise borders are outlines, clockwise ones are holes in the outline around them.
    const outer = same.filter(s => dot(s.u, a.u) > 0), inner = same.filter(s => dot(s.u, a.u) < 0);
    const groups = outer.map(o => [o]);
    for (const h of inner) { const g = groups.filter(x => inside(h.poly[0], x[0].poly)).sort((x, y) => x[0].area - y[0].area)[0]; if (g) g.push(h); else rest.push(h.loop); }
    for (const g of groups) {
      const ids = g.flatMap(s => s.loop);
      let tris = null;
      try { tris = triangulate(g.map(s => s.poly)); } catch { tris = null; }
      if (tris?.length === ids.length + 2 * (g.length - 1) - 2) { for (const t of tris) add.push(ids[t[0]], ids[t[1]], ids[t[2]]); count.holes += g.length; } else rest.push(...g.map(s => s.loop));
    }
  }
  for (const loop of rest) {
    count.holes++;
    if (loop.length <= 120) { add.push(...smallestPatch(P, loop)); continue; }
    const c = pos.length / 3, m = loop.map(P).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]).map(v => v / loop.length);
    pos.push(...m);
    for (let i = 0; i < loop.length; i++) add.push(loop[i], loop[(i + 1) % loop.length], c);
  }
  const idx = new Uint32Array(mesh.idx.length + add.length);
  idx.set(mesh.idx); idx.set(add, mesh.idx.length);
  return { pos: new Float32Array(pos), idx };
}

/** Splits a mesh into its connected pieces. */
export function split({ pos, idx }) {
  const parent = new Int32Array(pos.length / 3).map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < idx.length; i += 3) { const r = find(idx[i]); parent[find(idx[i + 1])] = r; parent[find(idx[i + 2])] = find(r); }
  const groups = new Map();
  for (let i = 0; i < idx.length; i += 3) { const r = find(idx[i]); let g = groups.get(r); if (!g) groups.set(r, g = []); g.push(idx[i], idx[i + 1], idx[i + 2]); }
  return [...groups.values()].map(g => compact({ pos, idx: new Uint32Array(g) })).sort((a, b) => b.idx.length - a.idx.length);
}

/** Is point q inside the mesh? Counts crossings of a slanted ray. */
export function contains({ pos, idx }, q) {
  const d = [0.5773, 0.5171, 0.6321];
  let c = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, e = idx[i + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[e] - pos[a], pos[e + 1] - pos[a + 1], pos[e + 2] - pos[a + 2]];
    const h = cross(d, e2), k = dot(e1, h);
    if (Math.abs(k) < 1e-14) continue;
    const s = [q[0] - pos[a], q[1] - pos[a + 1], q[2] - pos[a + 2]], u = dot(s, h) / k;
    if (u < 0 || u > 1) continue;
    const r = cross(s, e1), v = dot(d, r) / k;
    if (v < 0 || u + v > 1) continue;
    if (dot(e2, r) / k > 0) c++;
  }
  return c % 2 === 1;
}

const join = list => {
  const pos = new Float32Array(list.reduce((n, m) => n + m.pos.length, 0)), idx = new Uint32Array(list.reduce((n, m) => n + m.idx.length, 0));
  let p = 0, k = 0;
  for (const m of list) { pos.set(m.pos, p * 3); for (let i = 0; i < m.idx.length; i++) idx[k++] = m.idx[i] + p; p += m.pos.length / 3; }
  return { pos, idx };
};
export { join as joinMeshes };

/**
 * Repairs a mesh. Returns { mesh, count, before, after }: count says what was done.
 * specks: also remove loose crumbs. triangulate comes from the geometry library.
 */
export function repair(input, { triangulate, specks = true } = {}) {
  const count = { joined: 0, flat: 0, double: 0, crowded: 0, turned: 0, twisted: 0, holes: 0, specks: 0, inverted: 0 };
  let keep = [];
  for (let i = 0; i < input.idx.length; i += 3) {          // broken numbers
    let good = true;
    for (let k = 0; k < 3; k++) { const v = input.idx[i + k] * 3; if (!(Number.isFinite(input.pos[v]) && Number.isFinite(input.pos[v + 1]) && Number.isFinite(input.pos[v + 2]))) good = false; }
    if (good) keep.push(input.idx[i], input.idx[i + 1], input.idx[i + 2]); else count.flat++;
  }
  let mesh = compact({ pos: input.pos, idx: new Uint32Array(keep) });
  keep = null;
  mesh = weld(mesh);
  const before = analyze(mesh), D = diagonal(mesh.pos);
  if (!mesh.idx.length) return { mesh, count, before, after: before };
  if (before.open) {
    // Cracks: join points that are almost the same, but only as long as that closes edges.
    let best = before.open;
    for (const t of [2e-6, 1e-5, 5e-5, 2e-4]) {
      const w = weld(mesh, D * t), a = analyze(w);
      if (a.open < best && a.tris > before.tris * 0.9) { count.joined += mesh.pos.length / 3 - w.pos.length / 3; mesh = w; best = a.open; }
      if (!best) break;
    }
  }
  mesh = clean(mesh, count);
  mesh = orient(mesh, count).mesh;
  for (let i = 0; i < 3; i++) {
    const n = count.holes, next = fill(mesh, triangulate, count);
    if (count.holes === n) break;
    mesh = orient(clean(next, { flat: 0, double: 0 }), { crowded: 0, turned: 0, twisted: 0 }).mesh;
  }
  // Every piece faces outwards, except hollows inside another piece.
  let parts = split(mesh);
  if (parts.length > 1 && specks) {
    const big = Math.max(...parts.map(p => diagonal(p.pos)));
    const left = parts.filter(p => diagonal(p.pos) > big * 0.01 && Math.abs(measure(p).volume) > big ** 3 * 1e-10);
    count.specks = parts.length - left.length;
    parts = left;
  }
  const boxes = parts.map(p => bounds(p.pos));
  parts = parts.map((p, i) => {
    const v = measure(p).volume;
    if (v >= 0) return p;
    const q = [p.pos[0], p.pos[1], p.pos[2]];
    let depth = 0;
    if (parts.length <= 200) for (let j = 0; j < parts.length; j++) if (j !== i && boxes[j].min.every((a, k) => a <= boxes[i].min[k]) && boxes[j].max.every((a, k) => a >= boxes[i].max[k]) && contains(parts[j], q)) depth++;
    if (depth % 2) return p;
    count.inverted++;
    const idx = new Uint32Array(p.idx);
    for (let k = 0; k < idx.length; k += 3) { const s = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = s; }
    return { pos: p.pos, idx };
  });
  mesh = join(parts);
  return { mesh, count, before, after: analyze(mesh) };
}

// ─── For printing ─────────────────────────────────────────────────────────────

/** Surface that hangs over more steeply than deg (from the vertical) without touching the plate, in mm². */
export function overhang({ pos, idx }, deg = 45, plate = null) {
  const s = Math.sin(deg * Math.PI / 180), floor = plate ?? bounds(pos)?.min[2] ?? 0;
  let a = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const n = faceNormal(pos, idx[i], idx[i + 1], idx[i + 2]), l = Math.hypot(n[0], n[1], n[2]);
    if (!l || n[2] / l > -s - 1e-4) continue;
    if (Math.max(pos[idx[i] * 3 + 2], pos[idx[i + 1] * 3 + 2], pos[idx[i + 2] * 3 + 2]) < floor + 0.05) continue;
    a += l / 2;
  }
  return a;
}

/**
 * The best direction to put down: few overhangs, a wide base and not too tall. hull = the convex hull as a mesh.
 * Returns the outward direction of the face that should lie on the plate.
 */
export function bestSide(mesh, hull) {
  const faces = new Map(), { pos, idx } = hull;
  for (let i = 0; i < idx.length; i += 3) {
    const n = faceNormal(pos, idx[i], idx[i + 1], idx[i + 2]), l = len(n);
    if (!l) continue;
    const u = n.map(v => v / l), key = u.map(v => Math.round(v * 50)).join();
    const f = faces.get(key) || { n: u, a: 0 };
    f.a += l / 2; faces.set(key, f);
  }
  let list = [...faces.values()].sort((a, b) => b.a - a.a).slice(0, 30);
  for (const n of [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) if (!list.some(f => dot(f.n, n) > 0.9999)) list.push({ n, a: 0 });
  // A sample of the faces is enough to compare directions.
  const tri = mesh.idx.length / 3, step = Math.max(1, Math.floor(tri / 40000)), fs = [];
  for (let t = 0; t < tri; t += step) {
    const a = mesh.idx[t * 3], b = mesh.idx[t * 3 + 1], c = mesh.idx[t * 3 + 2], n = faceNormal(mesh.pos, a, b, c), l = len(n);
    if (l) fs.push([n[0] / l, n[1] / l, n[2] / l, l / 2 * step, (mesh.pos[a * 3] + mesh.pos[b * 3] + mesh.pos[c * 3]) / 3, (mesh.pos[a * 3 + 1] + mesh.pos[b * 3 + 1] + mesh.pos[c * 3 + 1]) / 3, (mesh.pos[a * 3 + 2] + mesh.pos[b * 3 + 2] + mesh.pos[c * 3 + 2]) / 3]);
  }
  const total = fs.reduce((s, f) => s + f[3], 0) || 1, D = diagonal(mesh.pos) || 1;
  let best = null;
  for (const { n } of list) {
    let low = -Infinity, high = Infinity, hang = 0, base = 0;
    for (let i = 0; i < pos.length; i += 3) { const d = pos[i] * n[0] + pos[i + 1] * n[1] + pos[i + 2] * n[2]; if (d > low) low = d; if (d < high) high = d; }
    for (const f of fs) {
      const c = f[0] * n[0] + f[1] * n[1] + f[2] * n[2], h = low - (f[4] * n[0] + f[5] * n[1] + f[6] * n[2]);
      if (c > 0.999 && h < D * 1e-3) base += f[3]; else if (c > 0.7072) hang += f[3];
    }
    const score = hang / total * 3 - Math.min(base / total, 0.3) * 2 + (low - high) / D * 0.25 + (base / total < 0.002 ? 0.6 : 0) - (n[2] < -0.9999 ? 0.02 : 0);
    if (!best || score < best.score) best = { n, score };
  }
  return best.n;
}

/** Triangles with their own corners and smooth shading up to a crease angle: { position, normal } for drawing. */
export function shaded({ pos, idx }, crease = 32) {
  const tri = idx.length / 3, n = pos.length / 3, fn = new Float32Array(idx.length), cos = Math.cos(crease * Math.PI / 180);
  const start = new Uint32Array(n + 1), len3 = new Float32Array(tri);
  for (let i = 0; i < tri; i++) {
    const v = faceNormal(pos, idx[i * 3], idx[i * 3 + 1], idx[i * 3 + 2]), l = Math.hypot(v[0], v[1], v[2]) || 1;
    fn[i * 3] = v[0] / l; fn[i * 3 + 1] = v[1] / l; fn[i * 3 + 2] = v[2] / l; len3[i] = l;
  }
  for (const v of idx) start[v + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const at = start.slice(), list = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) list[at[idx[i]]++] = (i / 3) | 0;
  const position = new Float32Array(idx.length * 3), normal = new Float32Array(idx.length * 3);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i], f = ((i / 3) | 0) * 3, a = fn[f], b = fn[f + 1], c = fn[f + 2];
    let x = 0, y = 0, z = 0;
    for (let k = start[v]; k < start[v + 1]; k++) {
      const g = list[k] * 3;
      if (fn[g] * a + fn[g + 1] * b + fn[g + 2] * c >= cos) { const w = len3[list[k]]; x += fn[g] * w; y += fn[g + 1] * w; z += fn[g + 2] * w; }
    }
    const l = Math.hypot(x, y, z) || 1;
    position[i * 3] = pos[v * 3]; position[i * 3 + 1] = pos[v * 3 + 1]; position[i * 3 + 2] = pos[v * 3 + 2];
    normal[i * 3] = x / l; normal[i * 3 + 1] = y / l; normal[i * 3 + 2] = z / l;
  }
  return { position, normal };
}
