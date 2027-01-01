// home.js: things for the home and the desk.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const H = (id, name, fields, build) => model(id, 'home', name, fields, build);
const W = num('w', 'Width', 80, 20, 250), D = num('d', 'Depth', 60, 15, 250), HT = num('h', 'Height', 30, 5, 250), WALL = num('t', 'Wall', 2, 0.8, 8, 0.2);
const set = (f, value, min = f.min, max = f.max) => ({ ...f, value, min, max });
const LID = num('gap', 'Play of the lid', 0.3, 0.05, 1, 0.05);

export default [
  H('wall-hook', 'Wall hook', [set(W, 25, 12, 80), set(HT, 65, 40, 150), num('l', 'Hook depth', 32, 15, 80), num('s', 'Screw', 4, 2, 8, 0.5)], (k, p) => {
    // Lies on its side, so the layers run along the hook and it can't snap off.
    const t = 6, r = (p.l - t) / 2, path = [[t / 2, p.h - t / 2], [t / 2, r + t / 2]];
    for (let i = 1; i <= 24; i++) { const a = Math.PI + Math.PI * i / 24; path.push([t / 2 + r + r * Math.cos(a), r + t / 2 + r * Math.sin(a)]); }
    path.push([t / 2 + 2 * r, r + t / 2 + Math.min(14, p.h * 0.22)]);
    let m = k.ext(k.join2(k.stroke(path, t), k.rect(t, p.h - r - t / 2).translate([t / 2, (p.h + r + t / 2) / 2])), p.w);
    const hole = k.screw(p.s, t).rotate([0, 90, 0]);
    for (const y of [p.h - 9, Math.max(r + t + 8, p.h - 34)]) m = k.cut(m, hole.translate([0, y, p.w / 2]));
    return [{ m }];
  }),
  H('coat-rack', 'Key rack', [set(W, 150, 60, 250), count('n', 'Hooks', 5, 2, 10), set(HT, 35, 25, 80), num('s', 'Screw', 4, 2, 8, 0.5), words('text', 'Text', 'KEYS'), font()], (k, p) => {
    const t = 5;
    let m = k.bevel(k.rrect(p.w, p.h, 6), t, 1, false);
    const hook = k.join(k.cyl(3.5, 16), k.cyl(3.5, 3, 5.5).translate([0, 0, 16]), k.cyl(5.5, 2).translate([0, 0, 19]));
    m = k.join(m, Array.from({ length: p.n }, (_, i) => hook.translate([(i - (p.n - 1) / 2) * (p.w - 34) / Math.max(1, p.n - 1), -p.h / 2 + 9, t - 0.01])));
    m = k.cut(m, [-1, 1].map(s => k.screw(p.s, t).translate([s * (p.w / 2 - 9), p.h / 2 - 9, 0])));
    const out = [{ m, g: 'a' }];
    if (p.text.trim()) out.push({ m: k.ext(k.text(p.text, p.h * 0.3, p.font, { max: p.w - 44 }), 1.2).translate([0, p.h / 2 - 11, t]), name: 'Text', color: 'white', g: 'a' });
    return out;
  }),
  H('organizer', 'Organizer with compartments', [set(W, 120), set(D, 80), set(HT, 35), count('nx', 'Compartments across', 3, 1, 10), count('ny', 'Compartments deep', 2, 1, 10), WALL, num('r', 'Corner radius', 5, 0, 30)], (k, p) => {
    const cw = (p.w - p.t * (p.nx + 1)) / p.nx, cd = (p.d - p.t * (p.ny + 1)) / p.ny, r = Math.max(0.5, p.r - p.t);
    if (cw < 2 || cd < 2) return [{ m: k.box(p.w, p.d, p.h, p.r) }];
    return [{ m: k.cut(k.box(p.w, p.d, p.h, p.r), k.grid(k.box(cw, cd, p.h, r).translate([0, 0, p.t]), p.nx, p.ny, cw + p.t, cd + p.t)) }];
  }),
  H('lid-box', 'Box with lid', [set(W, 70), set(D, 50), set(HT, 35, 10), WALL, num('r', 'Corner radius', 6, 1, 40), LID, words('text', 'Text on the lid', ''), font()], (k, p) => {
    const t = p.t, o = k.rrect(p.w, p.d, p.r), i = o.offset(-t, 'Round', 2, 64);
    const box = k.cut(k.ext(o, p.h), k.ext(i, p.h).translate([0, 0, t]));
    const plug = i.offset(-p.gap, 'Round', 2, 64), rim = k.cut2(plug, plug.offset(-Math.max(1.2, t * 0.8), 'Round', 2, 64));
    let lid = k.join(k.bevel(o, t + 0.6, 0.6), k.ext(rim, 5).translate([0, 0, t + 0.55]));
    if (p.text.trim()) lid = k.cut(lid, k.ext(k.text(p.text, Math.min(p.d * 0.25, 16), p.font, { max: p.w - 2 * p.r - 4 }).mirror([1, 0]), 0.6).translate([0, 0, -0.001]));
    return k.row([{ m: box, name: 'Box' }, { m: lid, name: 'Lid', color: 'slate' }]);
  }),
  H('screw-jar', 'Jar with screw lid', [num('d', 'Diameter', 50, 25, 150), set(HT, 50, 20, 200), WALL, LID, yes('grip', 'Ribs for grip')], (k, p) => {
    const R = p.d / 2, pitch = 4, nh = 10, neck = R - 1.8 - 2, thr = R - 1.6, lidH = nh + 2;
    const inner = Math.max(4, thr - pitch / 2 - p.t);
    const jar = k.cut(k.join(k.lathe([[0, 0], [R - 1, 0], [R, 1], [R, p.h - nh - 1], [R - 1, p.h - nh], [0, p.h - nh]]), k.thread(thr * 2, pitch, nh).translate([0, 0, p.h - nh])),
      k.lathe([[0, p.t], [Math.min(inner + 1.5, R - p.t), p.t], [Math.min(inner + 1.5, R - p.t), p.h - nh - 5], [inner, p.h - nh - 2], [inner, p.h + 1], [0, p.h + 1]]));
    void neck;
    const n = Math.round(p.d * 0.8), outer = p.grip ? k.ext(k.polar(t => R + 1.6 + 0.5 * Math.cos(k.TAU * n * t), n * 8), lidH) : k.cyl(R + 1.8, lidH);
    const body = k.both(outer, k.lathe([[0, 0], [R + 1, 0], [R + 2.4, 1.4], [R + 2.4, lidH], [0, lidH]]));
    const lid = k.cut(body, k.thread(thr * 2, pitch, nh + 1, p.gap).translate([0, 0, 2]), k.cyl(thr - pitch / 2 + p.gap, 2, thr + p.gap + 0.3).translate([0, 0, lidH - 1.5]));
    return k.row([{ m: jar, name: 'Jar' }, { m: lid, name: 'Lid', color: 'slate' }]);
  }),
  H('pen-holder', 'Pen holder', [num('d', 'Diameter', 75, 40, 150), set(HT, 95, 40, 200), pick('kind', 'Pattern', 'hex', [['hex', 'Honeycomb'], ['slots', 'Slots'], ['twist', 'Twisted'], ['plain', 'Plain']]), set(WALL, 2.4, 1.2, 6)], (k, p) => {
    const R = p.d / 2;
    if (p.kind === 'twist') { const s = q => k.polar(t => R - q - 2.2 + 2.2 * Math.cos(k.TAU * 9 * t)); return [{ m: k.cut(k.ext(s(0), p.h, { twist: 90 }), k.ext(s(p.t), p.h, { twist: 90 }).translate([0, 0, 3])) }]; }
    let m = k.cut(k.cyl(R, p.h), k.cyl(R - p.t, p.h).translate([0, 0, 3]));
    if (p.kind === 'slots') { const n = Math.round(p.d / 7), s = k.ext(k.stroke([[0, 14], [0, p.h - 14]], 5), 20).rotate([90, 0, 90]).translate([R - 10, 0, 0]); m = k.cut(m, k.around(s, n)); }
    if (p.kind === 'hex') {
      const n = Math.max(8, Math.round(k.TAU * R / 13)), w = k.TAU * R / n, c = k.M.cylinder(14, (w - 2.6) / 1.732, undefined, { segments: 6 }).rotate([0, 90, 0]).translate([R - 7, 0, 0]), rows = Math.max(1, Math.floor((p.h - 20) / (w * 0.866)) + 1), y0 = (p.h - (rows - 1) * w * 0.866) / 2 + 0.5;
      const ring = k.around(c, n);
      m = k.cut(m, Array.from({ length: rows }, (_, i) => ring.rotate([0, 0, i % 2 ? 180 / n : 0]).translate([0, 0, y0 + i * w * 0.866])));
    }
    return [{ m }];
  }),
  H('phone-stand', 'Phone stand', [set(W, 70, 40, 250), angle('a', 'Tilt', 65, 45, 80), set(HT, 90, 50, 200), num('s', 'Slot for the phone', 13, 8, 30, 0.5), yes('hole', 'Hole for the cable')], (k, p) => {
    const t = 5, a = k.rad(p.a), c = Math.cos(a), s = Math.sin(a), lip = 12, L = p.h / s;
    // Side view: foot, back and the lip in front. It prints lying on this side.
    const back = [[lip + p.s + t, t / 2 + 8], [lip + p.s + t + L * c, 8 + L * s]], rear = lip + p.s + L * c * 0.9 + 14;
    const side = k.join2(k.stroke([[t / 2, t / 2], [rear, t / 2]], t), k.stroke([[t / 2, t / 2], [t / 2, t / 2 + lip]], t), k.stroke([[t / 2, t / 2 + 6], [lip + p.s + t, t / 2 + 8]], t), k.stroke(back, t), k.stroke([[rear, t / 2], [lip + p.s + t + L * c * 0.62, 8 + L * s * 0.62]], t));
    let m = k.ext(side, p.w);
    if (p.hole) m = k.cut(m, k.box(14, 60, 14, 5).rotate([90, 0, 0]).translate([t + p.s * 0.6 + 2, 30, p.w / 2]));
    return [{ m }];
  }),
  H('headphone-hook', 'Headphone hook for the desk', [num('t', 'Thickness of the table top', 25, 8, 60, 0.5), set(W, 25, 15, 60), num('l', 'Hook depth', 45, 25, 90)], (k, p) => {
    const q = 6, L = 50, g = p.t + 0.4, y = -g / 2 - q / 2;
    const s = k.join2(k.stroke([[L, g / 2 + q / 2], [0, g / 2 + q / 2], [0, y], [L, y]], q), k.stroke([[6, y], [6, y - 22], [12, y - 28], [p.l, y - 28], [p.l + 4, y - 16]], q));
    return [{ m: k.ext(s, p.w) }];
  }),
  H('cable-clip', 'Cable holder for the desk', [count('n', 'Cables', 5, 1, 12), num('c', 'Cable thickness', 4.5, 2, 15, 0.5), num('s', 'Distance', 14, 8, 40)], (k, p) => {
    const r = p.c / 2 + 0.3, h = 8 + p.c, w = p.n * p.s + 4;
    const slot = k.join2(k.circle(r).translate([0, h - r - 2.5]), k.rect(p.c * 0.72, 8).translate([0, h - r + 1.5]), k.poly([[-p.c, h + 0.01], [p.c, h + 0.01], [p.c * 0.36, h - 2], [-p.c * 0.36, h - 2]]));
    return [{ m: k.cut(k.soft(w, 20, h, 3, 1), Array.from({ length: p.n }, (_, i) => k.ext(slot, 30).rotate([90, 0, 0]).translate([(i - (p.n - 1) / 2) * p.s, 15, 0]))) }];
  }),
  H('cable-tag', 'Cable labels', [words('text', 'One label per line', 'TV\nROUTER\nLAMP', 8), num('c', 'Cable thickness', 5, 2, 15, 0.5), font('archivo')], (k, p) => {
    const given = p.text.split('\n').filter(s => s.trim()).slice(0, 12), rows = given.length ? given : ['1'], r = p.c / 2;
    return rows.flatMap((s, i) => {
      const txt = k.text(s, 6, p.font), w = Math.max(18, k.width(txt)[0] + 8), y = -i * 18;
      const clip = k.cut2(k.circle(r + 2), k.circle(r + 0.1), k.poly([[0, 0], [-9, r * 0.95 + 0.6], [-9, -r * 0.95 - 0.6]].map(([a, b]) => [a, b * 1.1])));
      return [{ m: k.join(k.ext(k.rrect(w, 12, 3).translate([w / 2 + r + 1, 0]), 2), k.ext(clip, 9)).translate([0, y, 0]), g: `g${i}` }, { m: k.ext(txt, 0.8).translate([w / 2 + r + 1, y, 2]), name: 'Text', color: 'white', g: `g${i}` }];
    });
  }),
  H('plant-pot', 'Plant pot with saucer', [num('d', 'Diameter', 90, 40, 220), set(HT, 80, 30, 220), set(WALL, 2.4, 1.2, 6), count('n', 'Facets', 12, 0, 40), yes('saucer', 'Saucer')], (k, p) => {
    const R = p.d / 2, r = R * 0.72, n = p.n < 3 ? undefined : p.n;
    const pot = k.cut(k.M.cylinder(p.h, r, R, { segments: n || k.seg(R) }), k.M.cylinder(p.h, r - p.t, R - p.t, { segments: n || k.seg(R) }).translate([0, 0, 3]), k.around(k.cyl(3, 10).translate([0, 0, -2]), 5, r * 0.5), k.cyl(3, 10).translate([0, 0, -2]));
    if (!p.saucer) return [{ m: pot }];
    const s = r + 7, dish = k.cut(k.M.cylinder(14, s, s + 4, { segments: n || k.seg(s) }), k.M.cylinder(14, s - p.t, s + 4 - p.t, { segments: n || k.seg(s) }).translate([0, 0, 2.4]));
    return k.row([{ m: pot, name: 'Pot' }, { m: dish, name: 'Saucer', color: 'brown' }]);
  }),
  H('toothbrush-holder', 'Toothbrush holder', [count('n', 'Brushes', 3, 1, 6), num('d', 'Hole', 16, 8, 35), set(HT, 90, 50, 130)], (k, p) => {
    const w = p.n * (p.d + 10) + 8, d = p.d + 18, pitch = p.d + 10;
    const m = k.cut(k.soft(w, d, p.h, 10, 1.5), k.box(w - 5, d - 5, p.h - 9, 8).translate([0, 0, 4]).intersect(k.hull(k.box(w, d, 1).translate([0, 0, 4]), k.box(w, d, 1).translate([0, 0, p.h - 5 - d / 2]), k.box(w, 1, 1).translate([0, 0, p.h - 6]))), Array.from({ length: p.n }, (_, i) => k.cyl(p.d / 2, p.h).translate([(i - (p.n - 1) / 2) * pitch, 0, p.h - 30])), Array.from({ length: p.n }, (_, i) => k.cyl(2.5, 10).translate([(i - (p.n - 1) / 2) * pitch, 0, -2])));
    return [{ m, color: 'sky' }];
  }),
  H('soap-dish', 'Soap dish', [set(W, 110, 60), set(D, 75, 40), set(HT, 22, 12, 60)], (k, p) => {
    const shape = k.rrect(p.w, p.d, Math.min(p.w, p.d) * 0.3), n = Math.floor((p.w - 30) / 9);
    const m = k.cut(k.bevel(shape, p.h, 1.5), k.hull(k.ext(shape.offset(-3, 'Round', 2, 64), 1).translate([0, 0, p.h]), k.ext(shape.offset(-10, 'Round', 2, 64), 1).translate([0, 0, 6])), Array.from({ length: n }, (_, i) => k.ext(k.stroke([[0, -p.d / 2 + 18], [0, p.d / 2 - 18]], 4), 30).translate([(i - (n - 1) / 2) * 9, 0, -5])));
    return [{ m, color: 'sky' }];
  }),
  H('shelf-bracket', 'Shelf bracket', [num('l', 'Length', 120, 40, 250), set(HT, 90, 40, 250), set(W, 20, 10, 60), set(WALL, 6, 3, 15), num('s', 'Screw', 4, 2, 8, 0.5)], (k, p) => {
    const t = p.t, a = k.join2(k.stroke([[t / 2, t / 2], [p.l, t / 2]], t), k.stroke([[t / 2, t / 2], [t / 2, p.h]], t), (() => { const q = []; for (let i = 0; i <= 24; i++) { const x = i / 24; q.push([t / 2 + (p.l - 12) * (1 - Math.cos(x * Math.PI / 2)), t / 2 + (p.h - 12) * (1 - Math.sin(x * Math.PI / 2))]); } return k.stroke(q, t); })());
    const h = k.screw(p.s, t);
    return [{ m: k.cut(k.ext(a, p.w), h.rotate([0, 90, 0]).translate([0, p.h - 8, p.w / 2]), h.rotate([0, 90, 0]).translate([0, t + 12, p.w / 2]), h.rotate([-90, 0, 0]).translate([p.l - 9, 0, p.w / 2]), h.rotate([-90, 0, 0]).translate([t + 14, 0, p.w / 2])) }];
  }),
  H('battery-box', 'Battery holder', [pick('kind', 'Battery', '14.5', [['14.5', 'AA'], ['10.5', 'AAA'], ['26.2', 'C'], ['18.6', '18650'], ['20.2', 'CR2032']]), count('nx', 'Across', 6, 1, 15), count('ny', 'Deep', 2, 1, 10), set(HT, 22, 8, 60)], (k, p) => {
    const d = +p.kind, coin = p.kind === '20.2', s = d + 2.4, hole = coin ? k.box(d + 0.8, 3.8, p.h).translate([0, 0, 2]) : k.cyl(d / 2 + 0.35, p.h).translate([0, 0, 2]), sy = coin ? 8 : s;
    return [{ m: k.cut(k.soft(p.nx * s + 3, p.ny * sy + 3, p.h, 4, 1), k.grid(hole, p.nx, p.ny, s, sy)), color: 'green' }];
  }),
  H('card-rack', 'Holder for SD cards and USB sticks', [count('sd', 'SD cards', 4, 0, 12), count('micro', 'microSD cards', 4, 0, 12), count('usb', 'USB sticks', 3, 0, 10)], (k, p) => {
    const kinds = [[p.sd, 24.8, 2.7, 16, 7], [p.micro, 11.8, 1.3, 8, 6], [p.usb, 12.8, 5.2, 12, 11]].filter(a => a[0]);
    if (!kinds.length) kinds.push([1, 24.8, 2.7, 16, 7]);
    const W_ = kinds.reduce((s, a) => s + a[1] + 7, 5), D_ = Math.max(...kinds.map(a => a[0] * a[4])) + 8;
    let x = -W_ / 2 + 6;
    const holes = kinds.map(([n, w, t, deep, s]) => { const c = x + w / 2; x += w + 7; return Array.from({ length: n }, (_, i) => k.box(w, t, 20).translate([c, (i - (n - 1) / 2) * s, 20 - deep])); });
    return [{ m: k.cut(k.soft(W_, D_, 20, 4, 1), holes), color: 'green' }];
  }),
  H('stack-bin', 'Stackable bin', [set(W, 90, 40), set(D, 120, 50), set(HT, 60, 25), WALL], (k, p) => {
    const t = p.t, w = p.w, d = p.d, h = p.h, side = [[-d / 2, 0], [d / 2, 0], [d / 2, h], [-d / 2 + d * 0.35, h], [-d / 2, h * 0.45]];
    const sh = k.ext(k.poly(side), w).rotate([90, 0, 90]).translate([-w / 2, 0, 0]), ins = k.ext(k.poly([[-d / 2 + t, t], [d / 2 - t, t], [d / 2 - t, h + 1], [-d / 2 + d * 0.35, h + 1], [-d / 2 + t, h * 0.45 + 1]]), w - 2 * t).rotate([90, 0, 90]).translate([-w / 2 + t, 0, 0]);
    // Feet that sit inside the walls of the bin below
    const foot = k.soft(w - 2 * t - 0.8, d * 0.5, 3, 2, 0.8).translate([0, d * 0.2 - t, -3]);
    return [{ m: k.cut(k.join(k.cut(sh, ins), foot), k.box(w - 4 * t - 0.8, d * 0.5 - 2 * t, 3).translate([0, d * 0.2 - t, -3.01])).translate([0, 0, 3]), color: 'blue' }];
  }),
  H('door-stop', 'Door stop', [num('l', 'Length', 110, 60, 200), set(W, 40, 20, 100), set(HT, 28, 10, 60)], (k, p) => {
    const m = k.ext(k.poly([[0, 0], [p.l, 0], [p.l, p.h], [p.l - 8, p.h], [0, 2.5]]), p.w).rotate([90, 0, 90]).rotate([0, 0, -90]).translate([-p.l / 2, p.w / 2, 0]), n = Math.floor((p.l - 30) / 10);
    return [{ m: k.cut(m, Array.from({ length: n }, (_, i) => k.M.cylinder(p.w + 2, 1.2, undefined, { segments: 4 }, true).rotate([90, 0, 0]).translate([-p.l / 2 + 22 + i * 10, 0, 0]))), color: 'red' }];
  }),
  H('furniture-foot', 'Furniture riser', [num('d', 'Leg width', 45, 15, 120), set(HT, 30, 8, 120), num('e', 'Recess for the leg', 12, 3, 60), pick('kind', 'Leg', 'round', [['round', 'Round'], ['square', 'Square']])], (k, p) => {
    const R = p.d / 2 + 5, c = k.cyl(p.d / 2 + 0.5, p.e + 1).translate([0, 0, p.h]);
    return [{ m: p.kind === 'round' ? k.cut(k.cyl(R + 5, p.h + p.e, R), c) : k.cut(k.ext(k.rrect(2 * R + 10, 2 * R + 10, 6), p.h + p.e, { scale: [2 * R / (2 * R + 10), 2 * R / (2 * R + 10)] }), k.box(p.d + 1, p.d + 1, p.e + 1, 1).translate([0, 0, p.h])), color: 'black' }];
  }),
  H('coaster', 'Coaster', [num('d', 'Diameter', 92, 60, 140), pick('kind', 'Pattern', 'flower', [['flower', 'Flower'], ['rings', 'Rings'], ['hex', 'Honeycomb'], ['sun', 'Rays']]), num('h', 'Thickness', 4, 2.4, 8, 0.2)], (k, p) => {
    const R = p.d / 2, disc = k.circle(R - 4), deep = Math.min(1.6, p.h / 2);
    let pat;
    if (p.kind === 'rings') pat = k.join2(Array.from({ length: Math.floor((R - 6) / 7) }, (_, i) => k.cut2(k.circle(R - 6 - i * 7), k.circle(R - 9 - i * 7))));
    else if (p.kind === 'hex') { const a = []; for (let x = -9; x <= 9; x++) for (let y = -9; y <= 9; y++) a.push(k.ngon(6, 5.6, 30).translate([(x + (y % 2 ? 0.5 : 0)) * 12, y * 10.4])); pat = k.join2(a).intersect(disc); } else if (p.kind === 'sun') pat = k.join2(Array.from({ length: 24 }, (_, i) => k.poly([[R * 0.24, -0.9], [R - 5, -2.6], [R - 5, 2.6], [R * 0.24, 0.9]]).rotate(i * 15)));
    else pat = k.join2(Array.from({ length: 12 }, (_, i) => { const c = R * 0.5; return k.cut2(k.circle(c).translate([c - 3, 0]), k.circle(c - 2.2).translate([c - 3, 0])).rotate(i * 30); })).intersect(disc);
    return [{ m: k.cut(k.bevel(k.circle(R), p.h, 0.8), k.ext(pat, deep + 1).translate([0, 0, p.h - deep])), color: 'teal' }];
  }),
  H('book-end', 'Book end', [set(W, 90, 50, 180), set(HT, 120, 60, 220), set(D, 90, 50, 180), set(WALL, 5, 3, 10), words('letter', 'Letter', 'A'), font('alfa')], (k, p) => {
    const t = p.t, plate = k.rrect(p.w, p.h, 10), txt = p.letter.trim() ? k.text(p.letter, p.h * 0.55, p.font, { max: p.w - 24 }) : null;
    const up = k.ext(txt ? k.cut2(plate, k.cut2(txt, k.rect(3, p.h))) : plate, t), base = k.box(p.w, p.d, 2.4, 6).translate([0, p.d / 2 - t / 2, 0]), rib = k.ext(k.poly([[0, 0], [22, 0], [0, 22]]), 4).rotate([90, 0, 90]);
    const m = k.join(k.cut(up, k.box(300, 20, 30).translate([0, -p.h / 2 - 10 + 1, -5])).rotate([90, 0, 0]).translate([0, t / 2, p.h / 2 - 1]), base, rib.translate([-p.w / 2 + 6, t / 2 - 0.5, 2]), rib.translate([p.w / 2 - 10, t / 2 - 0.5, 2]));
    return [{ m, color: 'violet' }];
  }),
  H('card-stand', 'Business card holder', [set(W, 95, 60, 130), set(D, 32, 20, 80), set(HT, 30, 15, 60), words('text', 'Text', 'HELLO'), font()], (k, p) => {
    const m = k.cut(k.soft(p.w, p.d + 8, p.h, 5, 1), k.box(p.w - 6, p.d, p.h + 20, 1).rotate([-12, 0, 0]).translate([0, 0, 4]), k.cyl(11, 90).rotate([90, 0, 0]).translate([0, 45, p.h + 2]));
    const out = [{ m: k.both(m, k.box(500, 500, p.h)), g: 'a' }];
    if (p.text.trim()) out.push({ m: k.ext(k.text(p.text, 9, p.font, { max: p.w - 16 }), 1).rotate([90, 0, 0]).translate([0, -p.d / 2 - 4, p.h * 0.36]), name: 'Text', color: 'white', g: 'a' });
    return out;
  }),
  H('drawer-knob', 'Drawer knob', [num('d', 'Diameter', 34, 18, 70), set(HT, 26, 14, 60), pick('kind', 'Shape', 'round', [['round', 'Round'], ['facet', 'Faceted'], ['flower', 'Flower']]), num('s', 'Screw', 4, 2, 8, 0.5)], (k, p) => {
    const R = p.d / 2, n = p.kind === 'facet' ? 8 : undefined, h = p.h;
    let m = k.lathe([[0, 0], [R * 0.55, 0], [R * 0.55, 1], [R * 0.4, h * 0.32], [R * 0.45, h * 0.42], [R * 0.9, h * 0.6], [R, h * 0.72], [R * 0.96, h * 0.85], [R * 0.75, h * 0.97], [R * 0.5, h], [0, h]], n);
    if (p.kind === 'flower') m = k.cut(m, k.around(k.cyl(R * 0.24, h).translate([0, 0, h * 0.45]), 8, R * 1.08));
    // Printed head down it needs no support; the nut slides into the six-sided pocket.
    return [{ m: k.cut(m, k.cyl(p.s / 2 + 0.2, h * 0.7).translate([0, 0, -0.01])).rotate([180, 0, 0]).translate([0, 0, h]), color: 'brown' }];
  }),
  H('funnel', 'Funnel', [num('d', 'Diameter', 90, 30, 200), num('e', 'Spout', 12, 4, 40), set(HT, 85, 30, 200), set(WALL, 1.6, 0.8, 4)], (k, p) => {
    const R = p.d / 2, r = p.e / 2, t = p.t, a = p.h * 0.08, b = p.h * 0.55;
    // Stands on its wide side.
    return [{ m: k.lathe([[R - t, 0], [R, 0], [R, a], [r + t, b], [r * 0.85 + t, p.h], [r * 0.85, p.h], [r, b], [R - t, a]]), color: 'yellow' }];
  }),
  H('scoop', 'Scoop', [num('v', 'Content', 15, 2, 250, 1, 'ml'), num('l', 'Handle length', 60, 20, 120), words('text', 'Text', '15 ML'), font('archivo')], (k, p) => {
    const r = Math.cbrt(p.v * 1000 / Math.PI), h = r, t = 1.6, hw = Math.max(9, r * 0.6);
    const handle = k.ext(k.join2(k.stroke([[r, 0], [r + p.l, 0]], hw)), 3), m = k.cut(k.join(k.cyl(r + t, h + t), handle), k.cyl(r, h + 5).translate([0, 0, t]));
    const txt = p.text.trim() ? k.ext(k.text(p.text, hw * 0.5, p.font, { max: p.l - 8 }), 0.8).translate([r + t + p.l / 2, 0, 3]) : null;
    return [{ m: k.cut(m, k.cyl(1.8, 10).translate([r + p.l, 0, -2])), g: 'a', color: 'yellow' }, ...(txt ? [{ m: txt, name: 'Text', color: 'black', g: 'a' }] : [])];
  }),
  H('egg-cup', 'Egg cup', [num('d', 'Inner diameter', 42, 30, 60), set(HT, 45, 25, 90)], (k, p) => {
    const r = p.d / 2, R = r + 3, h = p.h, cup = r * 0.85;
    const m = k.lathe([[0, 0], [R * 0.95, 0], [R * 0.95, 2.5], [R * 0.45, h - cup - 6], [R * 0.45, h - cup - 4], [R * 0.9, h - cup * 0.5], [R, h], [0, h]]);
    return [{ m: k.cut(m, k.ball(r).scale([1, 1, 1.05]).translate([0, 0, h + r * 0.15])), color: 'yellow' }];
  }),
  H('napkin-ring', 'Napkin ring', [num('d', 'Inner diameter', 38, 25, 60), set(HT, 28, 12, 60), words('text', 'Name', 'ANNA'), font('bebas')], (k, p) => {
    const R = p.d / 2 + 3, txt = p.text.trim() ? k.text(p.text, p.h * 0.5, p.font, { max: R * 4.6 }) : null;
    const ring = k.cut(k.cyl(R, p.h), k.cyl(p.d / 2, p.h + 2).translate([0, 0, -1])), out = [{ m: ring, g: 'a' }];
    if (txt) {   // letters bent around the ring
      const flat = k.ext(txt, 1.4).refineToLength(1.5).warp(v => { const a = v[0] / R - Math.PI / 2, r = R - 0.3 + v[2], y = v[1]; v[0] = r * Math.cos(a); v[1] = r * Math.sin(a); v[2] = y + p.h / 2; });
      out.push({ m: k.cut(flat, k.cyl(R, p.h + 2).translate([0, 0, -1])), name: 'Text', color: 'white', g: 'a' });
    }
    return out;
  }),
  H('tool-rack', 'Tool rack for the wall', [set(W, 160, 60), count('n', 'Holes', 7, 1, 20), num('a', 'Smallest hole', 6, 2, 30), num('b', 'Largest hole', 18, 2, 40), set(D, 34, 20, 90), num('s', 'Screw', 4, 2, 8, 0.5)], (k, p) => {
    const t = 5, H_ = 32, gap = (p.w - 10) / p.n;
    const holes = Array.from({ length: p.n }, (_, i) => { const r = Math.min(gap / 2 - 1, (p.a + (p.b - p.a) * (p.n > 1 ? i / (p.n - 1) : 0)) / 2); return k.cyl(r, 20).translate([(i - (p.n - 1) / 2) * gap, -p.d / 2 - 1, -5]); });
    const m = k.join(k.cut(k.box(p.w, p.d, t, 3).translate([0, -p.d / 2, 0]), holes), k.cut(k.box(p.w, t, H_), k.screw(p.s, t).rotate([90, 0, 0]).translate([p.w / 2 - 10, t / 2, H_ - 9]), k.screw(p.s, t).rotate([90, 0, 0]).translate([-p.w / 2 + 10, t / 2, H_ - 9])), [-1, 1].map(s => k.ext(k.poly([[0, 0], [-p.d * 0.7, 0], [0, H_ * 0.6]]), 4).rotate([90, 0, 90]).translate([s > 0 ? p.w / 2 - 4 : -p.w / 2, -t / 2 + 0.5, t - 0.5])));
    return [{ m, color: 'slate' }];
  }),
];
