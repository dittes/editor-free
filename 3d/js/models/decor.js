// decor.js: vases, lights and sculptures.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const X = (id, name, fields, build, extra) => model(id, 'decor', name, fields, build, extra);
const HT = (v = 130) => num('h', 'Height', v, 20, 250), DI = (v = 80) => num('d', 'Diameter', v, 20, 220), WALL = num('t', 'Wall', 2, 0.8, 6, 0.2), SEED = count('seed', 'Variant', 4, 1, 99);
/** Hollow body from a shape function: radius(height 0…1, angle 0…1). */
function vessel(k, h, t, r, { n = 144, rows = 48, floor = 3, closed = true } = {}) {
  const skin = (off, z0, z1) => {
    const pos = [], idx = [], N = n;
    for (let j = 0; j <= rows; j++) { const z = z0 + (z1 - z0) * j / rows, f = Math.min(1, Math.max(0, z / h)); for (let i = 0; i < N; i++) { const a = i / N, q = Math.max(0.4, r(f, a) - off); pos.push(q * Math.cos(k.TAU * a), q * Math.sin(k.TAU * a), z); } }
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, b, b + N, a, b + N, a + N); }
    const lo = pos.length / 3; pos.push(0, 0, z0); const hi = lo + 1; pos.push(0, 0, z1);
    for (let i = 0; i < N; i++) { const b = (i + 1) % N; idx.push(lo, b, i, hi, rows * N + i, rows * N + b); }
    return k.solid({ pos: new Float32Array(pos), idx: new Uint32Array(idx) });
  };
  return k.cut(skin(0, 0, h), skin(t, closed ? floor : -1, h + 1));
}
const belly = [['bottle', 'Bottle'], ['belly', 'Round belly'], ['cone', 'Open wide'], ['straight', 'Straight']];
const curve = (kind, f) => ({ bottle: 0.62 + 0.38 * Math.sin(Math.min(1, f * 1.5) * Math.PI * 0.85 + 0.25) - 0.36 * Math.max(0, f - 0.45) ** 0.8, belly: 0.62 + 0.38 * Math.sin(f * Math.PI * 0.95 + 0.1), cone: 0.55 + 0.45 * f ** 1.4, straight: 0.9 + 0.1 * Math.cos(f * Math.PI * 2) })[kind];

export default [
  X('twist-vase', 'Twisted vase', [DI(), HT(), count('n', 'Edges', 6, 3, 16), angle('a', 'Twist', 120, 0, 360, 5), pick('kind', 'Form', 'belly', belly), WALL], (k, p) => [{ m: vessel(k, p.h, p.t, (f, a) => { const q = (a - p.a / 360 * f) * p.n, c = Math.cos(Math.PI / p.n) / Math.cos(((q % 1 + 1) % 1 - 0.5) * k.TAU / p.n); return p.d / 2 * curve(p.kind, f) * (c * 0.8 + 0.2); }, { n: Math.max(144, p.n * 16), rows: 80 }), color: 'teal' }]),
  X('rib-vase', 'Ribbed vase', [DI(), HT(), count('n', 'Ribs', 18, 4, 48), num('b', 'Rib depth', 4, 0, 15, 0.5), pick('kind', 'Form', 'bottle', belly), WALL], (k, p) => [{ m: vessel(k, p.h, p.t, (f, a) => p.d / 2 * curve(p.kind, f) - p.b / 2 * (1 - Math.abs(Math.sin(Math.PI * p.n * a))), { n: Math.min(480, Math.max(144, p.n * 10)), rows: 60 }), color: 'pink' }]),
  X('facet-vase', 'Low-poly vase', [DI(), HT(), count('n', 'Facets around', 8, 4, 20), count('m', 'Facets high', 5, 2, 12), pick('kind', 'Form', 'belly', belly), WALL], (k, p) => {
    const ring = (r, z, o) => Array.from({ length: p.n }, (_, i) => { const a = k.TAU * (i + o) / p.n; return [r * Math.cos(a), r * Math.sin(a), z]; });
    const skin = (off, z0, z1) => { const pos = [], idx = [], n = p.n; for (let j = 0; j <= p.m; j++) for (const q of ring(Math.max(0.5, p.d / 2 * curve(p.kind, j / p.m) - off), z0 + (z1 - z0) * j / p.m, (j % 2) / 2)) pos.push(...q); for (let j = 0; j < p.m; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n, c = a + n, d = b + n; if (j % 2) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c); } const lo = pos.length / 3; pos.push(0, 0, z0, 0, 0, z1); for (let i = 0; i < n; i++) { const b = (i + 1) % n; idx.push(lo, b, i, lo + 1, p.m * n + i, p.m * n + b); } return k.solid({ pos: new Float32Array(pos), idx: new Uint32Array(idx) }); };
    return [{ m: k.cut(skin(0, 0, p.h), skin(p.t, 0, p.h).trimByPlane([0, 0, 1], 3), k.ext(k.poly(ring(Math.max(0.5, p.d / 2 * curve(p.kind, 1) - p.t), 0, (p.m % 2) / 2).map(q => q.slice(0, 2))), 2).translate([0, 0, p.h - 0.01])), color: 'violet' }];
  }),
  X('bowl', 'Wavy bowl', [num('d', 'Diameter', 140, 40, 250), num('h', 'Height', 50, 15, 150), count('n', 'Waves', 9, 0, 24), num('b', 'Wave depth', 8, 0, 25), WALL], (k, p) => [{ m: vessel(k, p.h, p.t, (f, a) => p.d / 2 * (0.5 + 0.5 * Math.sin(f * Math.PI / 2)) - p.b * f * 0.5 * (1 + Math.cos(k.TAU * p.n * a)), { n: 216, rows: 40 }), color: 'yellow' }]),
  X('lamp-shade', 'Lamp shade', [num('d', 'Diameter', 120, 50, 250), HT(120), count('n', 'Strips', 24, 8, 48), angle('a', 'Twist', 90, 20, 180, 5), num('b', 'Strip width', 3, 1.6, 8, 0.2), num('e', 'Hole for the socket', 42, 10, 80)], (k, p) => {
    // Two sets of strips wound in opposite directions, between a rim and a ring for the socket
    const R = p.d / 2, r = x => R * (0.66 + 0.34 * Math.sin(Math.PI * (0.12 + 0.76 * x))), rows = 30, strips = [];
    for (const dir of [1, -1]) {
      const pos = [], idx = [], w = p.b / 2, t = 1.8;
      for (let j = 0; j <= rows; j++) { const f = j / rows, a = k.rad(p.a * f * dir), q = r(f), da = w / q * 1.25; for (const [ra, s] of [[q, -1], [q, 1], [q - t, 1], [q - t, -1]]) pos.push(ra * Math.cos(a + s * da), ra * Math.sin(a + s * da), f * p.h); }
      for (let j = 0; j < rows; j++) for (let i = 0; i < 4; i++) { const a = j * 4 + i, b = j * 4 + (i + 1) % 4; idx.push(a, b, b + 4, a, b + 4, a + 4); }
      idx.push(0, 2, 1, 0, 3, 2); const e = rows * 4; idx.push(e, e + 1, e + 2, e, e + 2, e + 3);
      const one = k.solid({ pos: new Float32Array(pos), idx: new Uint32Array(idx) });
      strips.push(k.around(one, p.n / 2 | 0));
    }
    const hoop = (x, h) => k.cut(k.cyl(r(x) + 0.6, h), k.cyl(r(x) - 2.6, h + 2).translate([0, 0, -1])), e = Math.min(p.e / 2, r(0) - 8);
    const top = k.cut(k.join(k.cyl(e + 5, 3), [0, 60, 120].map(a => k.box(r(0) * 2 - 1, 6, 3).rotate([0, 0, a]))), k.cyl(e, 9).translate([0, 0, -1]));
    return [{ m: k.join(strips, hoop(0, 3), hoop(1, 3).translate([0, 0, p.h - 3]), top), color: 'white' }];
  }),
  X('tealight', 'Tea light holder', [num('d', 'Diameter', 75, 55, 140), num('h', 'Height', 70, 35, 150), pick('kind', 'Pattern', 'star', [['star', 'Stars'], ['heart', 'Hearts'], ['dots', 'Dots'], ['window', 'Windows']]), num('s', 'Pattern size', 11, 5, 30), WALL], (k, p) => {
    const R = p.d / 2, s = p.s, one = p.kind === 'star' ? k.star(5, s / 2 * 1.15, s / 4) : p.kind === 'heart' ? k.heart(s) : p.kind === 'dots' ? k.circle(s * 0.4) : k.join2(k.rect(s * 0.7, s * 0.8), k.circle(s * 0.35).translate([0, s * 0.4]));
    const n = Math.max(3, Math.floor(k.TAU * R / (s * 1.5))), rows = Math.max(1, Math.floor((p.h - 14) / (s * 1.35))), c = k.ext(one, 14).rotate([90, 0, 90]).translate([R - 7, 0, 0]), ring = k.around(c, n);
    return [{ m: k.cut(k.cyl(R, p.h), k.cyl(R - p.t, p.h).translate([0, 0, 3]), Array.from({ length: rows }, (_, i) => ring.rotate([0, 0, (i % 2) * 180 / n]).translate([0, 0, 10 + (p.h - 16 - (rows - 1) * s * 1.35) / 2 + i * s * 1.35]))), color: 'orange' }, { m: k.cut(k.cyl(22.5, 5), k.cyl(20, 9).translate([0, 0, 1.6])).translate([R + 30, 0, 0]), name: 'Insert for the light', color: 'orange' }];
  }),
  X('candle', 'Candle holder', [num('d', 'Candle', 22, 8, 90, 0.5), num('h', 'Height', 60, 15, 180), num('w', 'Base', 80, 40, 160)], (k, p) => {
    const r = p.d / 2, R = Math.max(p.w / 2, r + 8), h = Math.max(p.h, 15), b = h * 0.16;
    return [{ m: k.cut(k.lathe([[0, 0], [R, 0], [R, 4], [R * 0.9, b * 0.9 + 3], [r + 3, b + 7], [r + 2, h * 0.6], [r + 4, h * 0.72], [r + 8, h - 6], [r + 8, h], [0, h]].sort((a, c) => a[1] - c[1])), k.cyl(r + 0.3, 40, r + 0.5).translate([0, 0, h - Math.min(20, h * 0.5)])), color: 'black' }];
  }),
  X('mountains', 'Mountains', [num('w', 'Width', 120, 40, 250), num('d', 'Depth', 120, 40, 250), num('h', 'Height', 45, 5, 120), SEED, pick('kind', 'Look', 'facet', [['facet', 'Low-poly'], ['fine', 'Fine']])], (k, p) => {
    const rnd = k.random(p.seed), g = Array.from({ length: 4 }, (_, o) => { const n = 4 * 2 ** o + 2; return { n, v: Array.from({ length: n * n }, rnd) }; }), sm = t => t * t * (3 - 2 * t);
    const at = (o, x, y) => { const { n, v } = g[o], X_ = x * (n - 2), Y = y * (n - 2), i = Math.floor(X_), j = Math.floor(Y), u = sm(X_ - i), w = sm(Y - j), q = (a, b) => v[Math.min(n - 1, b) * n + Math.min(n - 1, a)]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - w) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * w; };
    const N = p.kind === 'facet' ? 18 : 110, ny = Math.max(6, Math.round(N * p.d / p.w));
    return [{ m: k.relief(N, ny, p.w, p.d, (x, y) => { const a = x / (N - 1), b = y / (ny - 1); let v = 0; for (let o = 0; o < 4; o++) v += at(o, a, b) * 0.5 ** o; const e = Math.min(a, 1 - a, b, 1 - b); return 3 + p.h * Math.max(0, (v / 1.875 - 0.32) * 1.9) ** 1.5 * Math.min(1, 0.35 + e * 3); }), color: 'green' }];
  }, { heavy: true }),
  X('gyroid', 'Gyroid cube', [num('s', 'Size', 50, 20, 120), count('n', 'Waves', 2, 1, 4), num('t', 'Wall', 25, 8, 60, 1, '%'), pick('kind', 'Form', 'cube', [['cube', 'Cube'], ['ball', 'Ball'], ['cyl', 'Cylinder']])], (k, p) => {
    const s = p.s, f = k.TAU * p.n / s, t = p.t / 100 * 1.4, h = s / 2, m = k.M.levelSet(q => { const x = q[0] * f, y = q[1] * f, z = q[2] * f; return t - Math.abs(Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x)); }, { min: [-h - 1, -h - 1, -h - 1], max: [h + 1, h + 1, h + 1] }, s / Math.min(56, p.n * 20));
    const form = p.kind === 'ball' ? k.ball(h).trimByPlane([0, 0, 1], -h * 0.9) : p.kind === 'cyl' ? k.cyl(h, s).translate([0, 0, -h]) : k.M.cube([s, s, s], true);
    return [{ m: k.drop(k.both(m, form).decompose().sort((a, b) => b.volume() - a.volume())[0]), color: 'violet' }];
  }, { heavy: true }),
  X('knot', 'Knot', [num('d', 'Size', 70, 20, 200), num('t', 'Thickness', 9, 3, 30), count('a', 'Winds around', 2, 2, 7), count('b', 'Winds through', 3, 2, 9)], (k, p) => {
    const gcd = (x, y) => (y ? gcd(y, x % y) : x), b = gcd(p.a, p.b) > 1 ? p.b + 1 : p.b, R = (p.d - p.t) / 2 / 1.45, N = 160 * p.a, M = 18, pos = [], idx = [];
    const P = u => { const q = R * (1 + 0.45 * Math.cos(b * u)); return [q * Math.cos(p.a * u), q * Math.sin(p.a * u), R * 0.45 * Math.sin(b * u)]; };
    for (let i = 0; i < N; i++) { const u = k.TAU * i / N, c = P(u), e = P(u + 1e-3), t = [e[0] - c[0], e[1] - c[1], e[2] - c[2]], tl = Math.hypot(...t), T = t.map(v => v / tl); const up = [0, 0, 1], x = [T[1] * up[2] - T[2] * up[1], T[2] * up[0] - T[0] * up[2], T[0] * up[1] - T[1] * up[0]], xl = Math.hypot(...x) || 1, A = x.map(v => v / xl), B = [A[1] * T[2] - A[2] * T[1], A[2] * T[0] - A[0] * T[2], A[0] * T[1] - A[1] * T[0]]; for (let j = 0; j < M; j++) { const w = k.TAU * j / M, s = Math.sin(w) * p.t / 2, o = Math.cos(w) * p.t / 2; pos.push(c[0] + A[0] * o + B[0] * s, c[1] + A[1] * o + B[1] * s, c[2] + A[2] * o + B[2] * s); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M + j, c = i * M + (j + 1) % M, e = ((i + 1) % N) * M + j, f = ((i + 1) % N) * M + (j + 1) % M; idx.push(a, e, f, a, f, c); }
    let m = k.solid({ pos: new Float32Array(pos), idx: new Uint32Array(idx) });
    if (m.volume() < 0) m = k.solid({ pos: new Float32Array(pos), idx: new Uint32Array(idx).map((_, i, a) => a[i - i % 3 + (2 - i % 3)]) });
    const z = -R * 0.45 - p.t / 2;
    return [{ m: k.drop(m.trimByPlane([0, 0, 1], z + p.t * 0.12)), color: 'red' }];
  }),
  X('mobius', 'Möbius strip', [num('d', 'Diameter', 80, 30, 200), num('w', 'Width', 20, 5, 60), num('t', 'Thickness', 4, 1.6, 12, 0.2), count('n', 'Half turns', 1, 1, 5)], (k, p) => {
    // A square section turned by half turns: one surface, one edge. Both ends overlap a little and are joined.
    const R = (p.d - p.w * 0.5) / 2, N = 160, half = k.rrect(p.t, p.w, p.t * 0.45);
    const bend = (from, to) => k.ext(half, to - from, { div: N / 2 }).warp(v => { const a = v[2] + from, q = a * p.n / 2, x = v[0] * Math.cos(q) - v[1] * Math.sin(q), y = v[0] * Math.sin(q) + v[1] * Math.cos(q); v[0] = (R + x) * Math.cos(a); v[1] = (R + x) * Math.sin(a); v[2] = -y; });
    return [{ m: k.drop(k.join(bend(0, k.TAU * 0.52), bend(k.TAU * 0.5, k.TAU * 1.02))), color: 'sky' }];
  }),
  X('sponge', 'Menger sponge', [num('s', 'Size', 54, 20, 150), count('n', 'Depth', 2, 1, 3)], (k, p) => {
    const hole = n => { const q = 3 ** n, a = []; for (let x = 0; x < q; x++) for (let y = 0; y < q; y++) if (x % 3 === 1 && y % 3 === 1) a.push(k.rect(p.s / q, p.s / q).translate([(x - (q - 1) / 2) * p.s / q, (y - (q - 1) / 2) * p.s / q])); return a; };
    const cut = k.ext(k.join2(Array.from({ length: p.n }, (_, i) => hole(i + 1))), p.s * 1.2).translate([0, 0, -p.s * 0.6]);
    return [{ m: k.M.cube([p.s, p.s, p.s], true).subtract(cut).subtract(cut.rotate([90, 0, 0])).subtract(cut.rotate([0, 90, 0])).translate([0, 0, p.s / 2]), color: 'orange' }];
  }),
  X('crystal', 'Crystals', [num('h', 'Height', 70, 20, 200), count('n', 'Crystals', 9, 3, 24), SEED], (k, p) => {
    const rnd = k.random(p.seed), all = [];
    for (let i = 0; i < p.n; i++) { const q = i ? 0.35 + rnd() * 0.5 : 1, r = p.h * (0.08 + rnd() * 0.05) * (0.6 + q * 0.5), h = p.h * q, t = i ? 14 + rnd() * 26 : 2, c = k.join(k.M.cylinder(h * 0.78 + p.h * 0.2, r * 0.9, r, { segments: 6 }), k.M.cylinder(h * 0.22, r, r * 0.08, { segments: 6 }).translate([0, 0, h * 0.78 + p.h * 0.2])).translate([0, 0, -p.h * 0.2]); all.push(c.rotate([0, 0, rnd() * 60]).rotate([0, t, 0]).translate([i ? p.h * 0.1 : 0, 0, 0]).rotate([0, 0, i * 137.5])); }
    return [{ m: k.join(all, k.M.cylinder(p.h * 0.08, p.h * 0.3, p.h * 0.22, { segments: 9 })).trimByPlane([0, 0, 1], 0), color: 'violet' }];
  }),
];
