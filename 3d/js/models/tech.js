// tech.js: parts for building and mending.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const X = (id, name, fields, build) => model(id, 'tech', name, fields, build);
const PITCH = d => (d < 5 ? 0.8 : d < 7 ? 1 : d < 9 ? 1.25 : d < 11 ? 1.5 : d < 13 ? 1.75 : d < 18 ? 2 : 2.5);
const D = num('d', 'Thread diameter', 10, 5, 50), P = num('p', 'Thread pitch (0 = standard)', 0, 0, 6, 0.25), PLAY = num('gap', 'Play', 0.25, 0.05, 0.8, 0.05);
const pitch = p => (p.p >= 0.5 ? p.p : PITCH(p.d));
const SCREW = num('s', 'Screw', 4, 2, 10, 0.5), T = (v = 4) => num('t', 'Thickness', v, 1, 15, 0.5);

export default [
  X('bolt', 'Bolt', [D, P, num('l', 'Thread length', 30, 6, 100), pick('kind', 'Head', 'hex', [['hex', 'Hexagon'], ['knob', 'Hand knob'], ['socket', 'Round with hexagon socket']])], (k, p) => {
    const d = p.d, h = d * 0.65, rod = k.thread(d, pitch(p), p.l).translate([0, 0, h - 0.01]), R = d * 0.866 * 1.06;
    const head = p.kind === 'hex' ? k.both(k.M.cylinder(h, R, undefined, { segments: 6 }), k.cyl(R * 0.9, h, R * 1.5)) : p.kind === 'knob' ? k.cut(k.bevel(k.circle(d * 1.5), h, 0.8), k.around(k.cyl(d * 0.32, h + 2).translate([0, 0, -1]), 8, d * 1.66)) : k.cut(k.bevel(k.circle(d * 0.78), d, 0.6), k.M.cylinder(d * 0.55, d * 0.48, undefined, { segments: 6 }).translate([0, 0, -0.01]));
    return [{ m: k.join(head, p.kind === 'socket' ? rod.translate([0, 0, d - h]) : rod), color: 'grey' }];
  }),
  X('nut', 'Nut', [D, P, PLAY, pick('kind', 'Shape', 'hex', [['hex', 'Hexagon'], ['wing', 'Wing nut'], ['round', 'Knurled']])], (k, p) => {
    const d = p.d, h = Math.max(4, d * 0.8), R = d * 0.866 * 1.06, q = pitch(p), a = d / 2 + p.gap;
    const body = p.kind === 'hex' ? k.both(k.M.cylinder(h, R, undefined, { segments: 6 }), k.both(k.cyl(R * 0.9, h, R * 1.6), k.cyl(R * 1.6, h, R * 0.9))) : p.kind === 'round' ? k.ext(k.polar(t => d * (0.95 + 0.04 * Math.cos(k.TAU * 24 * t)), 240), h) : k.join(k.cyl(d * 0.85, h), [0, 180].map(w => k.ext(k.stroke([[d * 0.6, h * 0.5], [d * 1.5, h * 1.5]], h * 0.9), d * 0.4).rotate([90, 0, 0]).translate([0, d * 0.2, 0]).rotate([0, 0, w]))).trimByPlane([0, 0, 1], 0);
    return [{ m: k.cut(body, k.thread(d, q, h + 2 * q, p.gap).translate([0, 0, -q]), k.cyl(a, q * 0.5, a - q * 0.5).translate([0, 0, -0.01]), k.cyl(a - q * 0.5, q * 0.5, a).translate([0, 0, h - q * 0.5 + 0.01])), color: 'grey' }];
  }),
  X('washer', 'Washer', [num('a', 'Inner diameter', 8.4, 1, 100, 0.1), num('b', 'Outer diameter', 20, 3, 150, 0.5), num('h', 'Thickness', 2, 0.4, 20, 0.2), count('n', 'Copies', 4, 1, 20)], (k, p) => {
    const b = Math.max(p.b, p.a + 1.6), m = k.cut(k.cyl(b / 2, p.h), k.cyl(p.a / 2, p.h + 2).translate([0, 0, -1])), c = Math.ceil(Math.sqrt(p.n));
    return Array.from({ length: p.n }, (_, i) => ({ m: m.translate([(i % c) * (b + 4), -Math.floor(i / c) * (b + 4), 0]), color: 'grey' }));
  }),
  X('spacer', 'Spacer', [num('a', 'Inner diameter', 4.4, 1, 60, 0.1), num('b', 'Outer diameter', 10, 3, 100, 0.5), num('h', 'Height', 12, 1, 150, 0.5), yes('foot', 'With foot', false)], (k, p) => { const b = Math.max(p.b, p.a + 1.6); return [{ m: k.cut(k.join(k.cyl(b / 2, p.h), p.foot ? k.cyl(b * 0.9, Math.min(3, p.h / 2)) : null), k.cyl(p.a / 2, p.h + 2).translate([0, 0, -1])), color: 'grey' }]; }),
  X('gear', 'Gear', [count('n', 'Teeth', 20, 8, 80), num('m', 'Module (tooth size)', 2, 0.5, 6, 0.25), num('h', 'Thickness', 8, 2, 50), num('a', 'Hole', 8, 0, 60, 0.1), pick('kind', 'Shape of the teeth', 'spur', [['spur', 'Straight'], ['helix', 'Slanted'], ['herring', 'Herringbone']]), yes('holes', 'Save material', true)], (k, p) => {
    const m = p.m, n = p.n, pr = m * n / 2, br = pr * Math.cos(k.rad(20)), ra = pr + m, rf = Math.max(pr - 1.25 * m, m), inv = a => Math.tan(a) - a, half = Math.PI / (2 * n) + inv(k.rad(20)) - 0.06 / pr, pts = [];
    const start = Math.max(br, rf), N = 7;
    for (let i = 0; i < n; i++) {
      const c = k.TAU * i / n, f = [];
      for (let j = 0; j <= N; j++) { const r = start + (ra - start) * j / N, a = half - inv(Math.acos(Math.min(1, br / r))); f.push([r, a]); }
      const at = ([r, a]) => [r * Math.cos(c + a), r * Math.sin(c + a)];
      pts.push(at([rf, -Math.min(f[0][1] * 1.12, Math.PI / n * 0.98)]), ...f.map(([r, a]) => at([r, -a])), ...f.reverse().map(at), at([rf, Math.min(f.at(-1)[1] * 1.12, Math.PI / n * 0.98)]));
    }
    const s = k.poly(pts), tw = p.kind === 'spur' ? 0 : p.h * Math.tan(k.rad(20)) / pr * 180 / Math.PI;
    let g = p.kind === 'herring' ? (() => { const a = k.ext(s, p.h / 2, { twist: tw / 2, div: 6 }); return k.join(a.translate([0, 0, 0]), a.mirror([0, 0, 1]).translate([0, 0, p.h])); })() : k.ext(s, p.h, { twist: tw, div: tw ? 8 : 0 });
    const a = Math.min(p.a, 2 * rf - 3), hub = a / 2 + Math.max(3, m * 1.5), rim = rf - Math.max(2.5, m * 1.2);
    if (a > 0.5) g = k.cut(g, k.cyl(a / 2, p.h + 2).translate([0, 0, -1]));
    if (p.holes && rim - hub > 6) g = k.cut(g, k.around(k.cyl(Math.min((rim - hub) / 2 - 1, (rim + hub) / 2 * Math.sin(Math.PI / 6) - 1.5), p.h + 2).translate([0, 0, -1]), 6, (rim + hub) / 2));
    return [{ m: g, color: 'orange' }];
  }),
  X('hose-adapter', 'Hose adapter', [num('a', 'Outer diameter below', 32, 8, 120, 0.5), num('b', 'Outer diameter above', 20, 6, 120, 0.5), num('h', 'Length of each end', 25, 8, 80), num('t', 'Wall', 2.4, 1.2, 6, 0.2), yes('ribs', 'Ribs that hold the hose')], (k, p) => {
    const A = p.a / 2, B = p.b / 2, h = p.h, m = Math.max(8, Math.abs(A - B) * 1.3), t = p.t, o = [[A, 0], [A, h], [B, h + m], [B, 2 * h + m]];
    let s = k.lathe([[A - t, 0], ...o, [B - t, 2 * h + m], [B - t, h + m], [A - t, h]]);
    if (p.ribs) { const rib = (r, z) => k.lathe([[r - 0.5, z], [r + 0.9, z + 2.2], [r, z + 3.4], [r - 0.5, z + 3.4]]), up = (r, z) => k.lathe([[r - 0.5, z], [r, z], [r + 0.9, z + 1.2], [r - 0.5, z + 3.4]]); s = k.join(s, [0.2, 0.5].flatMap(f => [rib(A, h * f), up(B, h + m + h * (1 - f) - 3)])); }
    return [{ m: s, color: 'blue' }];
  }),
  X('case', 'Case for electronics', [num('w', 'Board width', 85, 20, 200), num('d', 'Board depth', 56, 15, 200), num('h', 'Inner height', 25, 8, 100), num('t', 'Wall', 2.2, 1.2, 5, 0.2), yes('vents', 'Air slots'), num('c', 'Cable opening', 12, 0, 40), num('gap', 'Play of the lid', 0.3, 0.05, 1, 0.05)], (k, p) => {
    const t = p.t, w = p.w + 2 + 2 * t, d = p.d + 2 + 2 * t, h = p.h + t, o = k.rrect(w, d, 4), i = k.rrect(w - 2 * t, d - 2 * t, 2);
    const post = k.cut(k.cyl(3.4, t + 5), k.cyl(1.25, 9).translate([0, 0, t])), x = p.w / 2 - 3.5, y = p.d / 2 - 3.5;
    let box = k.join(k.cut(k.ext(o, h), k.ext(i, h).translate([0, 0, t])), [[x, y], [-x, y], [x, -y], [-x, -y]].map(q => post.translate([...q, 0])));
    if (p.c) box = k.cut(box, k.box(p.c, 20, Math.max(2, Math.min(p.c * 0.6, p.h - 8)), 1).translate([0, -d / 2, t + 5.5]));
    const slots = Array.from({ length: Math.floor((p.w - 24) / 7) }, (_, j) => k.ext(k.stroke([[0, -p.d * 0.25], [0, p.d * 0.25]], 2.6), 20).translate([(j - (Math.floor((p.w - 24) / 7) - 1) / 2) * 7, 0, -5]));
    const e = -p.gap, rim = k.cut2(i.offset(e), i.offset(e - 1.6));
    const lid = k.join(k.bevel(o, t, 0.6), k.ext(rim, 4).translate([0, 0, t - 0.01]));
    return k.row([{ m: box, name: 'Case', color: 'slate' }, { m: p.vents && slots.length ? k.cut(lid, slots) : lid, name: 'Lid', color: 'orange' }]);
  }),
  X('knob', 'Control knob', [num('d', 'Diameter', 30, 12, 70), num('h', 'Height', 16, 8, 50), num('a', 'Shaft', 6, 2, 12, 0.1), yes('flat', 'Shaft with a flat side'), count('n', 'Grooves', 20, 0, 48)], (k, p) => {
    const R = p.d / 2, a = p.a / 2 + 0.1, hole = p.flat ? k.circle(a).intersect(k.rect(20, 20).translate([0, -10 + a * 0.5])) : k.circle(a);
    let m = k.lathe([[0, 0], [R - 0.8, 0], [R, 0.8], [R * 0.94, p.h - 1.5], [R * 0.94 - 1.5, p.h], [0, p.h]]);
    if (p.n) m = k.cut(m, k.around(k.cyl(Math.min(1, R * 0.06), p.h - 2).translate([0, 0, -1]), p.n, R + 0.2));
    return [{ m: k.cut(m, k.ext(hole, p.h * 0.7).translate([0, 0, -0.01]), k.box(1.6, R * 0.6, 2).translate([0, R * 0.62, p.h - 0.8])), color: 'black' }];
  }),
  X('corner-bracket', 'Corner bracket', [num('l', 'Leg length', 50, 20, 150), num('w', 'Width', 25, 10, 100), T(5), SCREW, count('n', 'Holes per leg', 2, 1, 4), yes('rib', 'Brace')], (k, p) => {
    const t = p.t, l = p.l, a = k.join2(k.stroke([[t / 2, t / 2], [l, t / 2]], t), k.stroke([[t / 2, t / 2], [t / 2, l]], t)), hole = k.screw(p.s, t), free = l - t - 6, at = i => t + 4 + free * (i + 0.55) / p.n;
    let m = k.cut(k.ext(a, p.w), Array.from({ length: p.n }, (_, i) => [hole.rotate([0, 90, 0]).translate([0, at(i), p.w / 2]), hole.rotate([-90, 0, 0]).translate([at(i), 0, p.w / 2])]));
    if (p.rib) m = k.join(m, k.ext(k.poly([[t - 1, t - 1], [l * 0.75, t - 1], [t - 1, l * 0.75]]), Math.min(3, p.w / 5)));
    return [{ m, color: 'grey' }];
  }),
  X('plate', 'Plate with holes', [num('w', 'Width', 80, 15, 250), num('d', 'Depth', 40, 15, 250), T(4), SCREW, count('nx', 'Holes across', 4, 1, 16), count('ny', 'Holes deep', 2, 1, 16), yes('sink', 'Countersunk')], (k, p) => {
    const h = p.sink ? k.screw(p.s, p.t) : k.cyl(p.s / 2 + 0.2, p.t + 2).translate([0, 0, -1]), e = p.s + 3;
    return [{ m: k.cut(k.box(p.w, p.d, p.t, 4), k.grid(h, p.nx, p.ny, p.nx > 1 ? (p.w - 2 * e) / (p.nx - 1) : 0, p.ny > 1 ? (p.d - 2 * e) / (p.ny - 1) : 0)), color: 'grey' }];
  }),
  X('pipe-clamp', 'Pipe clamp', [num('d', 'Pipe', 25, 6, 80, 0.5), num('w', 'Width', 16, 8, 50), T(4), SCREW], (k, p) => {
    const r = p.d / 2, R = r + p.t, f = R + p.s * 2 + 6, s = k.cut2(k.join2(k.circle(R).translate([0, r]), k.rect(2 * R, r).translate([0, r / 2])), k.circle(r + 0.1).translate([0, r]), k.rect(p.d + 0.2, r + 0.01).translate([0, r / 2]), k.rect(500, 100).translate([0, -50]));
    const foot = k.rect(f - R + 2, p.t), m = k.ext(k.join2(s, foot.translate([(f + R) / 2 - 1, p.t / 2]), foot.translate([-(f + R) / 2 + 1, p.t / 2])), p.w), h = k.screw(p.s, p.t).rotate([-90, 0, 0]), x = (R + f) / 2 + 0.5;
    return [{ m: k.cut(m, h.translate([x, 0, p.w / 2]), h.translate([-x, 0, p.w / 2])), color: 'grey' }];
  }),
  X('pulley', 'Pulley', [num('d', 'Diameter', 50, 12, 200), num('a', 'Hole', 8, 1, 40, 0.1), num('h', 'Width', 12, 4, 50), num('g', 'Groove', 5, 1, 20, 0.5)], (k, p) => {
    const R = p.d / 2, h = p.h, g = Math.min(p.g, R * 0.5), a = Math.min(p.a, (R - g) * 2 - 3), e = Math.max(1, (h - g * 2) / 2);
    return [{ m: k.cut(k.lathe([[0, 0], [R, 0], [R, e], [R - g, h / 2], [R, h - e], [R, h], [0, h]]), k.cyl(a / 2, h + 2).translate([0, 0, -1]), R - g - a / 2 > 8 ? k.around(k.cyl((R - g - a / 2) * 0.3, h + 2).translate([0, 0, -1]), 5, (R - g + a / 2) / 2) : null), color: 'orange' }];
  }),
  X('grommet', 'Cable grommet', [num('d', 'Hole in the table', 60, 20, 100), num('h', 'Depth', 20, 5, 60), num('c', 'Opening', 24, 6, 60)], (k, p) => {
    const R = p.d / 2, c = Math.min(p.c, p.d * 0.7), ring = k.cut(k.lathe([[0, 0], [R + 5, 0], [R + 6, 1], [R + 6, 2.4], [R - 0.3, 2.4], [R - 0.5, p.h + 2.4], [0, p.h + 2.4]]), k.cyl(R - 2.5, p.h + 9).translate([0, 0, 2.4]), k.cyl(R - 5, 9).translate([0, 0, -1]));
    const cap = k.cut(k.join(k.cyl(R - 2.8, 2.4)), k.ext(k.join2(k.circle(c / 2).translate([0, R * 0.45]), k.rect(c, R).translate([0, R * 0.95])), 9).translate([0, 0, -1]));
    return k.row([{ m: ring, name: 'Ring', color: 'black' }, { m: cap, name: 'Cover', color: 'black' }]);
  }),
  X('hinge', 'Hinge with pin', [num('l', 'Length', 50, 20, 150), num('w', 'Leaf width', 25, 12, 80), T(3), count('n', 'Knuckles', 5, 3, 11), PLAY, SCREW], (k, p) => {
    const t = p.t, R = t + 2, n = p.n % 2 ? p.n : p.n + 1, s = p.l / n, pin = R - 2.2;
    const leaf = side => {
      const mine = i => i % 2 === side, plate = k.join(k.box(p.w, p.l, t, 2).translate([p.w / 2 + R + p.gap, 0, 0]), k.box(6, p.l, t).translate([R + p.gap + 3, 0, 0])), kn = k.hull(k.cyl(R, s - p.gap * 1.6).rotate([-90, 0, 0]).translate([0, 0, R]), k.box(1, s - p.gap * 1.6, t).translate([R * 0.6, (s - p.gap * 1.6) / 2, 0])), link = k.box(R + p.gap + 1, s - p.gap * 1.6, t).translate([(R + p.gap + 1) / 2, (s - p.gap * 1.6) / 2, 0]);
      const m = k.join(plate, Array.from({ length: n }, (_, i) => (mine(i) ? k.join(kn, link).translate([0, -p.l / 2 + i * s + p.gap * 0.8, 0]) : null)));
      return k.cut(m, k.cyl(pin + p.gap, p.l + 2).rotate([-90, 0, 0]).translate([0, -p.l / 2 - 1, R]), [-1, 1].map(q => k.screw(p.s, t).translate([R + p.gap + p.w * 0.58, q * p.l * 0.28, 0])));
    };
    return k.row([{ m: leaf(0), name: 'Leaf 1', color: 'slate' }, { m: leaf(1).mirror([1, 0, 0]), name: 'Leaf 2', color: 'orange' }, { m: k.join(k.cyl(pin, p.l + 2), k.cyl(R, 2)), name: 'Pin', color: 'grey' }]);
  }),
];
