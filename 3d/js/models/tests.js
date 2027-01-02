// tests.js: prints that show how well a printer is set up, and models to practise with.
import { model, num, count, angle, pick, yes } from './fields.js';
const X = (id, name, fields, build) => model(id, 'tests', name, fields, build);

export default [
  X('cube', 'Calibration cube', [num('s', 'Size', 20, 10, 60)], (k, p) => {
    const s = p.s, c = k.box(s, s, s), l = (t, m) => m(k.ext(k.text(t, s * 0.45, 'archivo'), 1.2));
    return [{ m: k.cut(c, l('X', m => m.rotate([90, 0, 90]).translate([s / 2 - 0.7, 0, s / 2])), l('Y', m => m.rotate([90, 0, 0]).translate([0, -s / 2 + 0.7, s / 2])), l('Z', m => m.translate([0, 0, s - 0.7]))), color: 'orange' }];
  }),
  X('first-layer', 'First layer test', [num('w', 'Plate width', 200, 60, 350), num('d', 'Plate depth', 200, 60, 350), num('s', 'Square', 25, 10, 60), num('h', 'Thickness', 0.2, 0.1, 1, 0.05)], (k, p) => {
    const q = k.rect(p.s, p.s), x = p.w / 2 - p.s / 2, y = p.d / 2 - p.s / 2, at = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([a, b]) => q.translate([a * x, b * y]));
    return [{ m: k.ext(k.join2(at, k.cut2(k.rect(p.w, p.d), k.rect(p.w - 2, p.d - 2)), k.stroke([[-x, -y], [x, y]], 1), k.stroke([[x, -y], [-x, y]], 1)), p.h), color: 'sky' }];
  }),
  X('overhang', 'Overhang test', [num('w', 'Width', 15, 8, 40)], (k, p) => {
    const A = [20, 30, 40, 50, 60, 70], L = 14, step = [];
    let x = 0, z = 0; const pts = [[-8, 0], [0, 0]];
    for (const a of A) { x += L * Math.sin(k.rad(a)); z += L * Math.cos(k.rad(a)); pts.push([x, z]); step.push([x, z, a]); }
    pts.push([x, z + 3], [-8, z + 3]);
    const m = k.ext(k.poly(pts), p.w).rotate([90, 0, 0]).translate([0, p.w / 2, 0]);
    let c = 0; const marks = A.map((a, i) => { const q = L * Math.cos(k.rad(a)), mid = c + q / 2; c += q; return k.ext(k.text(String(a), Math.min(5, q * 0.8), 'archivo'), 1.2).rotate([90, 0, 0]).translate([-2.2 + i * 0.2, -p.w / 2 + 0.6, mid]); });
    return [{ m: k.cut(k.join(m, k.box(30, p.w + 10, 2).translate([2, 0, 0])), marks), color: 'yellow' }];
  }),
  X('fit', 'Play test for parts that fit together', [num('d', 'Pin', 10, 4, 25)], (k, p) => {
    const g = [0.1, 0.15, 0.2, 0.3, 0.4, 0.5], s = p.d + 9, w = g.length * s + 4, d = p.d + 18;
    const plate = k.cut(k.box(w, d, 6, 3), g.map((v, i) => k.cyl(p.d / 2 + v / 2, 9).translate([(i - 2.5) * s, 3.5, -1])), g.map((v, i) => k.ext(k.text(v.toFixed(2).replace(/0$/, ''), 3.6, 'archivo'), 2).translate([(i - 2.5) * s, -d / 2 + 4.5, 5.2])));
    return [{ m: plate, name: 'Plate', color: 'green' }, { m: k.join(k.cyl(p.d / 2, 16), k.cyl(p.d / 2 + 2.5, 3)).translate([0, d / 2 + p.d, 0]), name: 'Pin', color: 'orange' }];
  }),
  X('towers', 'Stringing test', [num('a', 'Distance', 50, 10, 120), num('h', 'Height', 50, 10, 150), num('d', 'Tower', 8, 3, 20)], (k, p) => [{ m: k.join(k.box(p.a + p.d + 10, p.d + 10, 1.2, 4), [-1, 1].map(s => k.cyl(p.d / 2, p.h, p.d / 2 * 0.6).translate([s * p.a / 2, 0, 1]))), color: 'pink' }]),
  X('bridge', 'Bridge test', [num('w', 'Width', 8, 4, 30), count('n', 'Bridges', 5, 1, 8)], (k, p) => {
    const L = Array.from({ length: p.n }, (_, i) => 15 + i * 10), all = L.map((l, i) => { const y = i * (p.w + 4); return k.cut(k.box(l + 12, p.w, 10 + i * 2), k.box(l, p.w + 2, 8.5 + i * 2).translate([0, 0, -0.01])).translate([0, y, 1]); }), d = p.n * (p.w + 4);
    return [{ m: k.join(all, k.box(L.at(-1) + 16, d, 1.2).translate([0, d / 2 - p.w / 2 - 2, 0])), color: 'blue' }];
  }),
  X('heat-tower', 'Temperature tower', [num('a', 'Temperature at the bottom', 230, 170, 300, 5, '°C'), num('b', 'Change per floor', -5, -20, 20, 5, '°C'), count('n', 'Floors', 7, 3, 12)], (k, p) => {
    const f = 10, m = Array.from({ length: p.n }, (_, i) => { const z = 2 + i * f, b = k.cut(k.box(34, 9, f), k.box(18, 11, f - 2.5).translate([4, 0, 0]), k.box(50, 20, 0.5).subtract(k.box(33, 8, 0.5)).translate([0, 0, f - 0.5])), lab = k.ext(k.text(String(p.a + p.b * i), 3.8, 'archivo'), 1).rotate([90, 0, 0]).translate([-11, -4, f / 2 - 0.4]); return k.cut(k.join(b, k.cut(k.cyl(5, f - 2.5, 0.2).translate([8, 0, 0]), k.cyl(0.01, 1)).scale([0.55, 0.55, 0.8])), lab).translate([0, 0, z]); });
    return [{ m: k.join(m, k.box(42, 17, 2.01, 3)), color: 'red' }];
  }),
  X('broken', 'Damaged model to practise repairing', [pick('kind', 'Model', 'cat', [['cat', 'Sitting cat'], ['mushroom', 'Mushroom'], ['knot', 'Knot']])], null),
];
