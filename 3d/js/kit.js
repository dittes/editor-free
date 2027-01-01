// kit.js
// The building blocks of all ready-made models: boxes, turned shapes, letters, threads, patterns. Runs in the worker on
// top of the Manifold library. Solids stand on z = 0 and are centred in x and y unless a comment says otherwise.

import { fontFile } from './fonts.js';

export const COLORS = { orange: '#f97316', slate: '#475569', white: '#f1f5f9', yellow: '#facc15', blue: '#3b82f6', sky: '#38bdf8', green: '#22c55e', red: '#ef4444', pink: '#f472b6', violet: '#8b5cf6', teal: '#14b8a6', brown: '#a16207', black: '#27272a', grey: '#a1a1aa', gold: '#eab308', cream: '#fde68a' };

export function makeKit(lib, { loadFont, qr }) {
  const { Manifold: M, CrossSection: C } = lib, fonts = new Map();
  // The library lives outside JavaScript's memory: everything made during one job is noted here and freed at its end.
  const live = new Set();
  const track = o => { if (Array.isArray(o)) o.forEach(track); else if (o instanceof M || o instanceof C) live.add(o); return o; };
  const wrap = (holder, names) => { for (const n of names) { const f = holder[n]; holder[n] = function (...a) { return track(f.apply(this, a)); }; } };
  wrap(M, ['tetrahedron', 'cube', 'cylinder', 'sphere', 'extrude', 'revolve', 'levelSet', 'union', 'difference', 'intersection', 'hull']);
  wrap(M.prototype, ['transform', 'translate', 'rotate', 'scale', 'mirror', 'warp', 'refine', 'refineToLength', 'add', 'subtract', 'intersect', 'split', 'splitByPlane', 'trimByPlane', 'slice', 'project', 'hull', 'decompose', 'simplify', 'removeDegenerates', 'asOriginal', 'minkowskiSum', 'minkowskiDifference']);
  wrap(C, ['square', 'circle', 'union', 'difference', 'intersection', 'hull', 'evenOdd', 'nonZero']);
  wrap(C.prototype, ['extrude', 'revolve', 'transform', 'translate', 'rotate', 'scale', 'mirror', 'warp', 'offset', 'simplify', 'add', 'subtract', 'intersect', 'hull', 'decompose']);

  const TAU = Math.PI * 2, rad = d => d * Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /** Enough straight pieces for a round of this radius. */
  const seg = r => clamp(Math.ceil(TAU * Math.abs(r) / 0.9 / 4) * 4, 32, 160);
  const list = a => a.flat(Infinity).filter(Boolean);
  const k = {
    M, C, TAU, rad, clamp, seg, COLORS,
    free() { for (const o of live) { try { o.delete(); } catch { /* already gone */ } } live.clear(); },
    solid: mesh => track(new M(new lib.Mesh({ numProp: 3, vertProperties: mesh.pos, triVerts: mesh.idx }))),
    triangulate: p => lib.triangulate(p),

    // ─── Flat shapes ───
    rect: (w, h) => C.square([w, h], true),
    rrect(w, h, r) { r = Math.min(r, w / 2 - 0.01, h / 2 - 0.01); return r < 0.05 ? k.rect(w, h) : C.hull([[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => C.circle(r, { segments: clamp(seg(r), 24, 96) }).translate([x * (w / 2 - r), y * (h / 2 - r)]))); },
    circle: (r, n) => C.circle(r, { segments: n || seg(r) }),
    poly: (...rings) => track(C.evenOdd(rings)),
    ngon: (n, r, turn = 0) => k.poly(Array.from({ length: n }, (_, i) => { const a = TAU * i / n + rad(turn); return [r * Math.cos(a), r * Math.sin(a)]; })),
    fillAll: rings => track(C.nonZero(rings)),
    star: (n, R, r) => k.poly(Array.from({ length: n * 2 }, (_, i) => { const a = TAU * i / n / 2 + Math.PI / 2, q = i % 2 ? r : R; return [q * Math.cos(a), q * Math.sin(a)]; })),
    heart(w) {
      const p = [];
      for (let i = 0; i < 96; i++) { const a = TAU * i / 96; p.push([16 * Math.sin(a) ** 3, 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.4]); }
      return k.poly(p.reverse()).scale([w / 32, w / 32]);
    },
    /** A closed outline given by radius(angle 0…1). */
    polar: (fn, n = 180) => k.poly(Array.from({ length: n }, (_, i) => { const r = fn(i / n); return [r * Math.cos(TAU * i / n), r * Math.sin(TAU * i / n)]; })),
    /** A line of width w through points. */
    stroke: (pts, w, closed = false) => C.union((closed ? [...pts, pts[0]] : pts).slice(1).map((b, i) => C.hull([pts[i], b].map(q => C.circle(w / 2, { segments: clamp(seg(w / 2), 16, 48) }).translate(q))))),
    join2: (...a) => C.union(list(a)),
    cut2: (a, ...b) => { const l = list(b); return l.length ? a.subtract(C.union(l)) : a; },

    // ─── Letters ───
    async useFont(id) { if (!fonts.has(id)) fonts.set(id, await loadFont(fontFile(id))); },
    /** Letters as a flat shape, centred. size = height of a capital letter. Lines are split at \n. */
    text(str, size, font = 'poppins', { max = Infinity, gap = 1.35, align = 'center' } = {}) {
      const f = fonts.get(font) || [...fonts.values()][0], cap = f.charToGlyph('H').getMetrics().yMax || f.unitsPerEm * 0.7, em = size * f.unitsPerEm / cap, rows = [];
      String(str).split('\n').forEach((line, n) => {
        const path = f.getPath(line, 0, 0, em), rings = [];
        let ring = [], x = 0, y = 0;
        const steps = 8, to = (a, b) => { ring.push([a, -b]); x = a; y = b; };
        for (const c of path.commands) {
          if (c.type === 'M') { ring = []; rings.push(ring); to(c.x, c.y); } else if (c.type === 'L') to(c.x, c.y); else if (c.type === 'Q') { const a = x, b = y; for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; to(u * u * a + 2 * u * t * c.x1 + t * t * c.x, u * u * b + 2 * u * t * c.y1 + t * t * c.y); } } else if (c.type === 'C') { const a = x, b = y; for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; to(u ** 3 * a + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * b + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y); } }
        }
        const good = rings.filter(r => r.length > 2);
        if (!good.length) return;
        let s = track(C.nonZero(good)).simplify(0.01);
        const b = s.bounds();
        s = s.translate([align === 'left' ? -b.min[0] : -(b.min[0] + b.max[0]) / 2, -n * size * gap]);
        rows.push(s);
      });
      if (!rows.length) return k.rect(size * 0.6, size * 0.1);
      let all = rows.length > 1 ? C.union(rows) : rows[0], b = all.bounds();
      const w = b.max[0] - b.min[0], mid = rows.length > 1 ? -(b.min[1] + b.max[1]) / 2 : -size / 2;
      all = all.translate([align === 'left' ? 0 : -(b.min[0] + b.max[0]) / 2, mid]);
      if (w > max) all = all.scale([max / w, max / w]);
      return all;
    },
    width: s => { const b = s.bounds(); return [b.max[0] - b.min[0], b.max[1] - b.min[1]]; },
    qr: text => qr(text),

    // ─── Solids ───
    ext: (shape, h, { twist = 0, scale = 1, div } = {}) => shape.extrude(h, div ?? (twist ? Math.ceil(Math.abs(twist) / 4) : 0), twist, scale),
    box: (w, d, h, r = 0) => k.ext(k.rrect(w, d, r), h),
    /** A box whose edges are broken all around by c. */
    soft(w, d, h, r = 3, c = 1) { c = Math.min(c, h / 2 - 0.01, r); return k.bevel(k.rrect(w, d, r), h, c); },
    /** A convex outline made into a plate with broken edges at the top and, if wanted, at the bottom. */
    bevel(shape, h, c, bottom = true) {
      c = Math.min(c, h * 0.45);
      if (c < 0.05) return k.ext(shape, h);
      const inner = shape.offset(-c, 'Miter', 4);
      return M.hull([k.ext(bottom ? inner : shape, 0.01), k.ext(shape, h - c * (bottom ? 2 : 1)).translate([0, 0, bottom ? c : 0]), k.ext(inner, 0.01).translate([0, 0, h - 0.01])]);
    },
    cyl: (r, h, r2 = r, n) => M.cylinder(h, r, r2, { segments: n || seg(Math.max(r, r2)) }),
    /** A pin for two halves, with tapered ends. */
    bevelPin: (r, h) => { const c = Math.min(r * 0.3, h * 0.2); return k.join(k.cyl(r - c, c, r, 24), k.cyl(r, h - 2 * c, r, 24).translate([0, 0, c]), k.cyl(r, c, r - c, 24).translate([0, 0, h - c])); },
    ball: (r, n) => M.sphere(r, { segments: n || seg(r) }),
    /** Turned around the z axis from an outline [[radius, height] …]. */
    lathe: (pts, n) => k.poly(pts).revolve({ segments: n || seg(Math.max(...pts.map(p => p[0]))) }),
    ring: (R, r, n) => C.circle(r, { segments: clamp(seg(r), 16, 48) }).translate([R, 0]).revolve({ segments: n || seg(R) }).translate([0, 0, r]),
    join: (...a) => { const l = list(a); return l.length === 1 ? l[0] : M.union(l); },
    cut: (a, ...b) => { const l = list(b); return l.length ? a.subtract(l.length === 1 ? l[0] : M.union(l)) : a; },
    both: (a, b) => a.intersect(b),
    hull: (...a) => M.hull(list(a)),
    up: (m, z) => m.translate([0, 0, z]), at: (m, x, y, z = 0) => m.translate([x, y, z]),
    /** A hole through a plate of thickness t for a countersunk screw; the head sits at the top. */
    screw: (d, t, head = d * 2) => k.join(k.cyl(d / 2 + 0.2, t + 2).translate([0, 0, -1]), k.cyl(d / 2 + 0.2, (head - d) / 2, head / 2 + 0.2).translate([0, 0, t - (head - d) / 2]), k.cyl(head / 2 + 0.2, 20).translate([0, 0, t - 0.001])),
    /** A rod with a printable screw thread. grow > 0 makes the cutter for a nut. Ends are tapered. */
    thread(d, pitch, h, grow = 0) {
      const deep = pitch * 0.5, R = d / 2 + grow, n = clamp(seg(R), 40, 72);
      const shape = k.polar(t => R - deep * clamp(Math.abs(t * 2 - 1) * 1.5 - 0.25, 0, 1), n);
      const rod = shape.extrude(h, Math.ceil(h / pitch * 20), 360 * h / pitch).simplify(0.01);
      if (grow) return rod;
      return k.both(rod, k.join(k.cyl(R - deep, deep, R), k.cyl(R, Math.max(0.1, h - 2 * deep)).translate([0, 0, deep]), k.cyl(R, deep, R - deep).translate([0, 0, h - deep])));
    },
    /** A tube of radius r along points (rounded joints). */
    wire: (pts, r, closed = false, n = 20) => M.union((closed ? [...pts, pts[0]] : pts).slice(1).map((b, i) => M.hull([M.sphere(r, { segments: n }).translate(pts[i]), M.sphere(r, { segments: n }).translate(b)]))),
    /** Copies around the z axis. */
    around: (m, n, r = 0) => M.union(Array.from({ length: n }, (_, i) => (r ? m.translate([r, 0, 0]) : m).rotate([0, 0, 360 * i / n]))),
    grid(m, nx, ny, sx, sy = sx) { const a = []; for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) a.push(m.translate([(x - (nx - 1) / 2) * sx, (y - (ny - 1) / 2) * sy, 0])); return M.union(a); },
    size: m => { const b = m.boundingBox(); return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]; },
    drop: m => m.translate([0, 0, -m.boundingBox().min[2]]),
    /** Puts bodies side by side with a gap, each on the plate. */
    row(bodies, gap = 8) {
      let x = 0;
      const out = bodies.map(b => { const q = b.m.boundingBox(), m = b.m.translate([x - q.min[0], -(q.min[1] + q.max[1]) / 2, -q.min[2]]); x += q.max[0] - q.min[0] + gap; return { ...b, m }; });
      return out.map(b => ({ ...b, m: b.m.translate([-(x - gap) / 2, 0, 0]) }));
    },
    /** Even random numbers from a seed, so that the same settings always give the same model. */
    random(seed) { let s = (seed * 2654435761 + 12345) >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; },
    /** A solid skin from a grid of heights: z(x index, y index), on a flat bottom at 0. Counts in points, size in mm. */
    relief(nx, ny, w, d, z) {
      const pos = new Float32Array(nx * ny * 6), idx = [], at = (x, y) => y * nx + x, B = nx * ny;
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = at(x, y), X = (x / (nx - 1) - 0.5) * w, Y = (y / (ny - 1) - 0.5) * d; pos.set([X, Y, Math.max(0.05, z(x, y))], i * 3); pos.set([X, Y, 0], (i + B) * 3); }
      for (let y = 0; y + 1 < ny; y++) for (let x = 0; x + 1 < nx; x++) { const a = at(x, y), b = a + 1, c = a + nx, e = c + 1; idx.push(a, b, e, a, e, c, a + B, e + B, b + B, a + B, c + B, e + B); }
      const wall = (a, b) => idx.push(a, a + B, b + B, a, b + B, b);
      for (let x = 0; x + 1 < nx; x++) { wall(at(x, 0), at(x + 1, 0)); wall(at(x + 1, ny - 1), at(x, ny - 1)); }
      for (let y = 0; y + 1 < ny; y++) { wall(at(0, y + 1), at(0, y)); wall(at(nx - 1, y), at(nx - 1, y + 1)); }
      return k.solid({ pos, idx: new Uint32Array(idx) });
    },
  };
  return k;
}
