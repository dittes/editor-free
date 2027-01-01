// figures.js: small figures, all printable without supports or nearly so.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const X = (id, name, h, fields, build) => model(id, 'figures', name, [num('h', 'Height', h, 20, 220), ...fields], (k, p) => {
  const bodies = build(k, p), b = bodies.map(x => x.m.boundingBox()), z = Math.max(...b.map(q => q.max[2])) - Math.min(...b.map(q => q.min[2])), s = p.h / z;
  return bodies.map(x => ({ ...x, m: x.m.scale(s), g: 'a' }));
});

export default [
  X('snowman', 'Snowman', 70, [yes('hat', 'Hat')], (k, p) => {
    const cut = (b, z) => b.trimByPlane([0, 0, 1], z), body = k.join(cut(k.ball(20).translate([0, 0, 17]), 0), k.ball(14.5).translate([0, 0, 43]), k.ball(10.5).translate([0, 0, 62]));
    const dark = k.join([[38, 14.3], [44.5, 14.4], [51, 11.9]].map(([z, y]) => k.ball(1.7, 20).translate([0, -y, z])), [-1, 1].map(s => k.ball(1.5, 20).translate([s * 3.6, -9.5, 65])), p.hat ? k.join(k.cyl(11, 1.8).translate([0, 0, 69.6]), k.cyl(7.5, 12, 7).translate([0, 0, 70])) : null);
    return [{ m: k.cut(body, dark), color: 'white' }, { m: dark, name: 'Details', color: 'black' }, { m: k.cut(k.cyl(1.9, 11, 0.3, 24).rotate([90, 0, 0]).translate([0, -8.5, 61.5]), body), name: 'Nose', color: 'orange' }];
  }),
  X('rocket', 'Rocket', 110, [count('n', 'Fins', 4, 3, 6)], (k, p) => {
    const pts = []; for (let i = 0; i <= 30; i++) { const f = i / 30; pts.push([17 * Math.sqrt(Math.max(0, 1 - ((f - 0.3) / 0.7) ** 2 * (f > 0.3 ? 1 : 1.6))), 14 + 86 * f]); }
    const body = k.lathe([[0, 14], ...pts.slice(0, -1), [0, 100]]), fin = k.ext(k.poly([[12, 46], [24, 30], [30, 0], [25, 0], [19, 14], [10, 16]]), 3.4).rotate([90, 0, 0]).translate([0, 1.7, 0]);
    const nose = body.trimByPlane([0, 0, 1], 78), hull = body.trimByPlane([0, 0, -1], -78), win = k.cut(k.ring(5.4, 1.5, 48).rotate([90, 0, 0]).translate([0, -14.8, 58]), body), fins = k.cut(k.around(fin.rotate([0, 0, 45]), p.n), body);
    const jet = k.cut(k.cyl(11, 10, 8).translate([0, 0, 5]), body);
    return [{ m: hull, color: 'white' }, { m: k.join(nose), name: 'Tip', color: 'red' }, { m: fins, name: 'Fins', color: 'red' }, { m: win, name: 'Window', color: 'sky' }, { m: jet, name: 'Engine', color: 'slate' }];
  }),
  X('castle', 'Castle', 75, [count('n', 'Towers', 4, 3, 6)], (k, p) => {
    const tower = (r, h) => k.cut(k.join(k.cyl(r, h), k.cyl(r, 4, r + 2.4).translate([0, 0, h - 1]), k.cyl(r + 2.4, 6).translate([0, 0, h + 3])), k.cyl(r, 9).translate([0, 0, h + 4]), [0, 60, 120].map(a => k.box(40, 3, 9).rotate([0, 0, a]).translate([0, 0, h + 6])));
    const R = 34, n = p.n, at = Array.from({ length: n }, (_, i) => { const a = k.TAU * (i + 0.5) / n - Math.PI / 2; return [R * Math.cos(a), R * Math.sin(a)]; }), wall = at.map((a, i) => { const b = at[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), w = k.cut(k.box(l, 5, 24), Array.from({ length: Math.floor(l / 7) }, (_, j) => k.box(3.2, 9, 9).translate([(j - (Math.floor(l / 7) - 1) / 2) * 7, 0, 20]))); return w.rotate([0, 0, Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI]).translate([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]); });
    const gate = k.ext(k.join2(k.rect(10, 12).translate([0, 6]), k.circle(5).translate([0, 12])), 20).rotate([90, 0, 0]).translate([0, -R * Math.cos(Math.PI / n) + 10, 0]);
    const keep = tower(10, 46), roof = k.cyl(9.6, 20, 0.3).translate([0, 0, 50]);
    return [{ m: k.join(k.cut(k.join(wall), gate), at.map(q => tower(7.5, 30).translate([...q, 0])), keep, k.ext(k.M.hull ? k.poly(at) : null, 2).subtract(gate)), color: 'grey' }, { m: k.cut(roof, keep), name: 'Roof', color: 'red' }];
  }),
  X('house', 'Little house', 60, [], k => {
    const win = k.join2(k.rect(8, 8)), at = (x, z) => k.ext(k.cut2(win, k.rect(8, 1), k.rect(1, 8)), 1.2).rotate([90, 0, 0]).translate([x, -17, z + 4]);
    const body = k.cut(k.ext(k.poly([[-22, 0], [22, 0], [22, 26], [0, 46], [-22, 26]]), 34).rotate([90, 0, 0]).translate([0, 17, 0]), at(-12, 12), at(12, 12), at(0, 27), k.box(9, 2.4, 17).translate([0, -17, 0]));
    const roof = k.ext(k.stroke([[-26.5, 23.5], [0, 47.5], [26.5, 23.5]], 3.4), 40).rotate([90, 0, 0]).translate([0, 20, 0]), ch = k.cut(k.box(7, 7, 22).translate([12, 5, 32]), k.box(4, 4, 9).translate([12, 5, 48]));
    return [{ m: k.cut(body, roof), color: 'cream' }, { m: k.join(roof, k.cut(ch, body)), name: 'Roof', color: 'red' }];
  }),
  X('fir', 'Fir tree', 90, [count('n', 'Tiers', 4, 2, 7), yes('star', 'Star')], (k, p) => {
    const n = p.n, t = Array.from({ length: n }, (_, i) => { const r = 26 - i * 18 / n, h = 24; return k.M.cylinder(h, r, r * 0.25, { segments: 10 }).rotate([0, 0, i * 18]).translate([0, 0, 10 + i * 58 / n]); }), tree = k.join(t), top = 10 + (n - 1) * 58 / n + 24, trunk = k.cut(k.cyl(5, 13), tree);
    const out = [{ m: tree, color: 'green' }, { m: trunk, name: 'Trunk', color: 'brown' }];
    if (p.star) out.push({ m: k.cut(k.ext(k.star(5, 8, 3.6), 3).rotate([90, 0, 0]).translate([0, 1.5, top + 3.5]), tree), name: 'Star', color: 'yellow' });
    return out;
  }),
  X('robot', 'Robot', 75, [], k => {
    const body = k.join(k.soft(30, 22, 28, 4, 2).translate([0, 0, 16]), k.soft(25, 20, 20, 4, 2).translate([0, 0, 47]), k.cyl(6, 5).translate([0, 0, 43]), [-1, 1].map(s => k.join(k.soft(11, 20, 7, 3, 1).translate([s * 8.5, -1.5, 0]), k.cyl(4, 12).translate([s * 8.5, 0, 6])))), arms = k.join([-1, 1].map(s => k.join(k.cyl(5, 5).rotate([0, 90, 0]).translate([s > 0 ? 14.5 : -19.5, 0, 38]), k.soft(6.5, 8, 24, 3, 1).translate([s * 19.5, 0, 16]))));
    const ant = k.join(k.cyl(1.6, 7).translate([0, 0, 66]), k.ball(3.2).translate([0, 0, 74])), eyes = k.join([-1, 1].map(s => k.cyl(3.6, 2.4).rotate([90, 0, 0]).translate([s * 5.6, -9, 59])), k.box(12, 2, 2.4).translate([0, -10, 50.5]), [0, 1, 2].map(i => k.cyl(1.7, 2.4).rotate([90, 0, 0]).translate([-7 + i * 7, -10, 36])));
    return [{ m: k.cut(body, eyes), color: 'sky' }, { m: k.cut(arms, body), name: 'Arms', color: 'slate' }, { m: k.cut(eyes, k.both(body, k.box(99, 15, 99))), name: 'Face', color: 'yellow' }, { m: k.cut(ant, body), name: 'Antenna', color: 'red' }];
  }),
  X('boat', 'Little boat', 55, [], k => {
    const deck = k.poly([[-34, -12], [10, -14], [26, -8], [40, 0], [26, 8], [10, 14], [-34, 12]]).offset(2, 'Round', 2, 48), keel = k.poly([[-28, -8], [8, -9], [24, 0], [8, 9], [-28, 8]]);
    const hull = k.M.hull([k.ext(keel, 0.1), k.ext(deck, 0.1).translate([2, 0, 17.9])]), inside = k.M.hull([k.ext(keel.offset(-2), 0.1).translate([0, 0, 5]), k.ext(deck.offset(-2.6), 0.1).translate([2, 0, 18.1])]);
    const cabin = k.cut(k.soft(22, 16, 20, 2, 0.6).translate([-10, 0, 5]), k.cyl(3.4, 40).rotate([90, 0, 0]).translate([-5, 20, 18]), k.cyl(3.4, 40).rotate([90, 0, 0]).translate([-15, 20, 18])), roof = k.soft(27, 20, 2.6, 2, 0.8).translate([-10, 0, 25]), pipe = k.cut(k.cyl(4, 14).translate([-13, 0, 27.5]), k.cyl(2.4, 9).translate([-13, 0, 35]));
    return [{ m: k.cut(hull, inside), color: 'red' }, { m: k.cut(cabin, k.cut(hull, inside)), name: 'Cabin', color: 'white' }, { m: roof, name: 'Roof', color: 'blue' }, { m: pipe, name: 'Funnel', color: 'yellow' }];
  }),
  X('cat', 'Sitting cat', 65, [], k => {
    const e = (x, y, z, a, b, c) => k.ball(10, 48).scale([a / 10, b / 10, c / 10]).translate([x, y, z]);
    const tail = k.wire(Array.from({ length: 15 }, (_, i) => { const a = -0.4 + i / 14 * 2.5; return [18 * Math.cos(a) * 0.95, 9 + 12 * Math.sin(a) * -0.9 + 2, 3.5]; }).map(([x, y, z]) => [x, y - 2, z]), 3.4);
    const ear = s => k.M.cylinder(12, 6.5, 0.6, { segments: 4 }).scale([1, 0.6, 1]).rotate([6, s * 14, 0]).translate([s * 8, -5, 51]);
    const body = k.join(e(0, 4, 15, 16, 17, 17), e(0, -2, 28, 12, 11, 16), e(0, -5, 46, 14, 12, 11.5), ear(1), ear(-1), e(-7, -13, 3.5, 5, 8, 4.5), e(7, -13, 3.5, 5, 8, 4.5), e(-13, 2, 7, 6, 12, 9), e(13, 2, 7, 6, 12, 9), e(-4.6, -11.5, 18, 4, 4.5, 17), e(4.6, -11.5, 18, 4, 4.5, 17), tail).trimByPlane([0, 0, 1], 0);
    const face = k.join([-1, 1].map(s => k.ball(1.9, 24).translate([s * 5.2, -15.8, 48])), k.ball(1.5, 24).scale([1.3, 1, 0.9]).translate([0, -17, 44]));
    return [{ m: k.cut(body, face), color: 'slate' }, { m: face, name: 'Face', color: 'yellow' }];
  }),
  X('mushroom', 'Mushroom', 55, [count('n', 'Dots', 14, 0, 40)], (k, p) => {
    const cap = k.lathe([[0, 30], [9, 30], [30, 27], [31, 30], [27, 42], [17, 52], [6, 56.5], [0, 57]]), stem = k.lathe([[0, 0], [14, 0], [14.5, 4], [10, 12], [8.5, 24], [10, 31], [0, 31]]);
    const dots = [], B = k.lathe([[0, 30], [31.4, 30], [27.6, 42.3], [17.4, 52.5], [6.1, 57.1], [0, 57.6]]);
    for (let i = 0; i < p.n; i++) { const f = (i + 0.5) / p.n, r = 29 * Math.sqrt(f), a = i * 2.39996; dots.push(k.cyl(2 + (i * 7 % 5) * 0.55, 40).translate([r * Math.cos(a), r * Math.sin(a), 32])); }
    const d = dots.length ? k.both(B, k.join(dots)).subtract(cap) : null;
    return [{ m: k.cut(stem, cap), name: 'Stem', color: 'cream' }, { m: cap, color: 'red' }, ...(d ? [{ m: d, name: 'Dots', color: 'white' }] : [])];
  }),
  X('car', 'Toy car', 32, [], k => {
    const side = k.poly([[-32, 6], [32, 6], [34, 10], [33, 17], [17, 20], [9, 31], [-17, 31], [-27, 20], [-34, 18], [-34, 9]]).offset(-1.5, 'Round', 2, 48).offset(2.5, 'Round', 2, 48), wheels = [-19, 20], arch = wheels.map(x => k.cyl(8.6, 50).rotate([90, 0, 0]).translate([x, 25, 7.5]));
    const glass = k.join(k.ext(k.poly([[-22, 20.5], [-15, 28.5], [-5, 28.5], [-5, 20.5]]), 40).rotate([90, 0, 0]).translate([0, 20, 0]), k.ext(k.poly([[-2, 20.5], [-2, 28.5], [7, 28.5], [13, 20.5]]), 40).rotate([90, 0, 0]).translate([0, 20, 0]));
    const body = k.cut(k.ext(side, 30).rotate([90, 0, 0]).translate([0, 15, 0]), k.cut(k.join(arch), k.box(200, 18, 99))), inner = k.box(200, 27, 99);
    return [{ m: k.cut(body, k.cut(glass, inner)), color: 'red' }, { m: k.both(k.cut(glass, inner), k.box(200, 29, 99)), name: 'Windows', color: 'sky' }, { m: k.cut(k.join(wheels.flatMap(x => [-1, 1].map(s => k.cut(k.cyl(7.5, 6.5).rotate([90, 0, 0]), k.cut(k.cyl(5, 1.4), k.cyl(2, 3)).rotate([90, 0, 0]).translate([0, s > 0 ? 0 : -5.2, 0])).translate([x, s > 0 ? 16 : -9.5, 7.5])))), body), name: 'Wheels', color: 'black' }];
  }),
  X('ghost', 'Ghost', 60, [yes('light', 'Hollow, for an LED light')], (k, p) => {
    const sheet = o => k.join(k.ext(k.polar(t => 17 - o + 2.6 * Math.cos(k.TAU * 8 * t)), 30, { scale: 0.84 }), k.ball(15.6 - o, 96).translate([0, 0, 31])), body = sheet(0), eyes = k.join([-1, 1].map(s => k.ball(3.3, 32).scale([0.9, 1.4, 1.35]).translate([s * 5.6, -14, 36])), k.ball(3, 32).scale([0.9, 1.6, 1.3]).translate([0, -15.5, 27]));
    return [{ m: k.cut(k.cut(body, p.light ? sheet(2).translate([0, 0, -2]) : null), eyes), color: 'white' }];
  }),
];
