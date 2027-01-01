// shapes.js: the basic shapes to build with.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const S = (id, name, fields, build, extra) => model(id, 'shapes', name, fields, (k, p) => [{ m: build(k, p) }], extra);

export default [
  S('box', 'Box', [num('w', 'Width', 40, 1, 300), num('d', 'Depth', 40, 1, 300), num('h', 'Height', 20, 1, 300), num('r', 'Corner radius', 0, 0, 60, 0.5), num('c', 'Edge bevel', 0, 0, 10, 0.5)], (k, p) => (p.c ? k.soft(p.w, p.d, p.h, Math.max(p.r, p.c + 0.1), p.c) : k.box(p.w, p.d, p.h, p.r))),
  S('cylinder', 'Cylinder', [num('d', 'Diameter', 30, 1, 300), num('h', 'Height', 30, 1, 300)], (k, p) => k.cyl(p.d / 2, p.h)),
  S('tube', 'Tube', [num('d', 'Outer diameter', 30, 2, 300), num('t', 'Wall', 3, 0.4, 60, 0.2), num('h', 'Height', 30, 1, 300)], (k, p) => k.cut(k.cyl(p.d / 2, p.h), k.cyl(Math.max(0.2, p.d / 2 - p.t), p.h + 2).translate([0, 0, -1]))),
  S('ball', 'Ball', [num('d', 'Diameter', 30, 1, 300), yes('flat', 'Flat spot to stand on', false)], (k, p) => { const b = k.ball(p.d / 2).translate([0, 0, p.d / 2]); return p.flat ? k.drop(b.trimByPlane([0, 0, 1], p.d * 0.06)) : b; }),
  S('dome', 'Half ball', [num('d', 'Diameter', 40, 1, 300)], (k, p) => k.ball(p.d / 2).trimByPlane([0, 0, 1], 0)),
  S('cone', 'Cone', [num('d1', 'Diameter at the bottom', 30, 1, 300), num('d2', 'Diameter at the top', 0, 0, 300), num('h', 'Height', 30, 1, 300)], (k, p) => k.cyl(p.d1 / 2, p.h, p.d2 / 2)),
  S('pyramid', 'Pyramid', [count('n', 'Sides', 4, 3, 12), num('d', 'Width', 40, 1, 300), num('h', 'Height', 30, 1, 300)], (k, p) => k.M.cylinder(p.h, p.d / 2 / Math.cos(Math.PI / p.n), 0, { segments: p.n }).rotate([0, 0, 180 / p.n])),
  S('prism', 'Prism', [count('n', 'Sides', 6, 3, 12), num('d', 'Width', 30, 1, 300), num('h', 'Height', 20, 1, 300)], (k, p) => k.M.cylinder(p.h, p.d / 2 / Math.cos(Math.PI / p.n), p.d / 2 / Math.cos(Math.PI / p.n), { segments: p.n }).rotate([0, 0, 180 / p.n])),
  S('wedge', 'Wedge', [num('w', 'Width', 30, 1, 300), num('d', 'Depth', 40, 1, 300), num('h', 'Height', 20, 1, 300)], (k, p) => k.ext(k.poly([[0, 0], [p.d, 0], [0, p.h]]), p.w).rotate([90, 0, 90]).translate([-p.w / 2, -p.d / 2, 0])),
  S('torus', 'Ring', [num('d', 'Outer diameter', 40, 4, 300), num('t', 'Thickness', 8, 1, 80)], (k, p) => { const t = Math.min(p.t, p.d / 2 - 0.5); return k.ring(p.d / 2 - t / 2, t / 2); }),
  S('star', 'Star', [count('n', 'Points', 5, 3, 24), num('d', 'Width', 40, 4, 300), num('i', 'Depth of the points', 50, 10, 90, 1, '%'), num('h', 'Height', 8, 0.4, 200, 0.2)], (k, p) => k.ext(k.star(p.n, p.d / 2, p.d / 2 * (1 - p.i / 100)), p.h)),
  S('heart', 'Heart', [num('w', 'Width', 40, 4, 300), num('h', 'Height', 8, 0.4, 200, 0.2)], (k, p) => k.ext(k.heart(p.w), p.h)),
  S('text', 'Letters', [words('text', 'Text', 'Hello', 3), font(), num('s', 'Letter height', 20, 3, 200), num('h', 'Thickness', 4, 0.4, 100, 0.2)], (k, p) => k.ext(k.text(p.text, p.s, p.font), p.h)),
  S('egg', 'Egg', [num('h', 'Height', 56, 5, 200), num('w', 'Width', 42, 5, 200)], (k, p) => k.lathe(Array.from({ length: 49 }, (_, i) => { const a = Math.PI * i / 48, z = -Math.cos(a), r = Math.sin(a) * (1 - 0.14 * z) * p.w / 2 / 1.01; return [Math.max(0, r), (z + 1) / 2 * p.h]; }))),
  S('capsule', 'Capsule', [num('d', 'Diameter', 20, 2, 200), num('h', 'Length', 50, 4, 300)], (k, p) => { const r = p.d / 2, l = Math.max(0.1, p.h - p.d); return k.hull(k.ball(r).translate([0, 0, r]), k.ball(r).translate([0, 0, r + l])); }),
  S('solid', 'Platonic solid', [pick('kind', 'Shape', '12', [['4', '4 faces'], ['8', '8 faces'], ['12', '12 faces'], ['20', '20 faces']]), num('d', 'Size', 40, 4, 300)], (k, p) => {
    const g = (1 + Math.sqrt(5)) / 2, pts = [], s = [1, -1];
    let down;
    if (p.kind === '4') { pts.push([1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]); down = [1, 1, -1]; } else if (p.kind === '8') { for (const a of s) pts.push([a, 0, 0], [0, a, 0], [0, 0, a]); down = [1, 1, 1]; } else if (p.kind === '20') { for (const a of s) for (const b of s) pts.push([0, a, b * g], [a, b * g, 0], [b * g, 0, a]); down = [1, 1, 1]; } else { for (const a of s) for (const b of s) { for (const c of s) pts.push([a, b, c]); pts.push([0, a / g, b * g], [a / g, b * g, 0], [b * g, 0, a / g]); } down = [0, g, 1]; }
    const l = Math.hypot(...down), m = k.M.hull(pts), r = Math.hypot(...pts[0]);
    // Turn the chosen face down onto the plate.
    const el = Math.acos(down[2] / l) * 180 / Math.PI, az = Math.atan2(down[1], down[0]) * 180 / Math.PI;
    return k.drop(m.rotate([0, 0, -az]).rotate([0, 180 - el, 0]).scale(p.d / 2 / r));
  }),
  S('arrow', 'Arrow', [num('l', 'Length', 50, 5, 300), num('w', 'Width', 30, 3, 200), num('h', 'Height', 5, 0.4, 100, 0.2)], (k, p) => { const a = p.l / 2, b = p.w / 2, n = a - Math.min(p.l * 0.5, p.w * 0.75), s = p.w / 5; return k.ext(k.poly([[-a, -s], [n, -s], [n, -b], [a, 0], [n, b], [n, s], [-a, s]]), p.h); }),
  S('plus', 'Cross', [num('w', 'Width', 40, 3, 300), num('b', 'Bar width', 12, 1, 100), num('h', 'Height', 8, 0.4, 200, 0.2)], (k, p) => k.ext(k.join2(k.rect(p.w, p.b), k.rect(p.b, p.w)), p.h)),
  S('arc', 'Arc', [num('d', 'Outer diameter', 50, 4, 300), num('t', 'Width', 10, 1, 100), angle('a', 'Angle', 180, 10, 350), num('h', 'Height', 8, 0.4, 200, 0.2)], (k, p) => k.C.square([Math.min(p.t, p.d / 2 - 0.2), p.h]).translate([p.d / 2 - Math.min(p.t, p.d / 2 - 0.2), 0]).revolve({ segments: k.seg(p.d / 2) }, p.a)),
  S('spring', 'Spiral', [num('d', 'Diameter', 30, 6, 200), num('t', 'Thickness', 4, 1, 20, 0.5), count('n', 'Turns', 4, 1, 12), num('h', 'Height', 40, 5, 200)], (k, p) => {
    const R = Math.max(1, (p.d - p.t) / 2), steps = p.n * 28, h = Math.max(p.h - p.t, 1), pts = Array.from({ length: steps + 1 }, (_, i) => { const a = k.TAU * p.n * i / steps; return [R * Math.cos(a), R * Math.sin(a), p.t / 2 + h * i / steps]; });
    return k.wire(pts, p.t / 2, false, 14);
  }),
];
