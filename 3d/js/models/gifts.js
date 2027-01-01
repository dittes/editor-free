// gifts.js: names, presents, jewellery and parties.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const G = (id, name, fields, build, extra) => model(id, 'gifts', name, fields, build, extra);
const T = (v, lines) => words('text', 'Text', v, lines), TH = (v = 3, max = 20) => num('h', 'Thickness', v, 0.8, max, 0.2), RISE = num('e', 'Letters stand out by', 1, 0.2, 10, 0.2);
const two = (base, text, c1 = 'orange', c2 = 'white') => [{ m: base, g: 'a', color: c1 }, ...(text ? [{ m: text, name: 'Text', color: c2, g: 'a' }] : [])];
const SHAPES = [['round', 'Rounded'], ['oval', 'Round'], ['heart', 'Heart'], ['cloud', 'Around the letters']];

export default [
  G('name-tag', 'Name tag for keys', [T('Emma'), font('righteous'), num('s', 'Letter height', 12, 5, 40), TH(), RISE, pick('kind', 'Shape', 'cloud', [SHAPES[0], SHAPES[3]]), num('o', 'Hole', 4, 2, 10, 0.5)], (k, p) => {
    const txt = k.text(p.text, p.s, p.font), [w, h] = k.width(txt), b = txt.bounds(), R = p.o / 2 + 2.6;
    const body = p.kind === 'cloud' ? txt.offset(3, 'Round', 2, 48) : k.rrect(w + 9, h + 8, 5).translate([0, (b.min[1] + b.max[1]) / 2]), x = -w / 2 - (p.kind === 'cloud' ? 1 : 2.5) - R * 0.6, lug = k.circle(R).translate([x, 0]);
    let s = k.join2(body, lug, k.stroke([[x, 0], [-w / 2 + 3, 0]], Math.min(R * 1.4, p.s * 0.6)));
    if (p.kind === 'cloud') s = k.join2(k.stroke([[-w / 2, 0], [w / 2, 0]], p.s * 0.5), s);
    s = k.poly(...s.toPolygons().filter(r => r.reduce((a, q, i) => { const n = r[(i + 1) % r.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) > 0));     // no gaps inside
    return two(k.ext(k.cut2(s, k.circle(p.o / 2).translate([x, 0])), p.h), k.ext(txt, p.e).translate([0, 0, p.h]));
  }),
  G('name-plate', 'Name plate for the desk', [T('Alex Miller'), font(), num('w', 'Width', 150, 60, 280), num('h', 'Height', 38, 20, 90), RISE], (k, p) => {
    const d = p.h * 0.7, a = 20, base = k.ext(k.poly([[0, 0], [d, 0], [d * 0.72, p.h], [d * 0.52, p.h]]), p.w).rotate([90, 0, 90]).translate([-p.w / 2, -d / 2, 0]);
    const tilt = Math.atan2(d * 0.52, p.h) * 180 / Math.PI; void a;
    return two(base, k.ext(k.text(p.text, p.h * 0.42, p.font, { max: p.w - 16 }), p.e + 0.2).translate([0, 0, -0.2]).rotate([90 - tilt, 0, 0]).translate([0, -d / 2 + d * 0.26, p.h / 2]).subtract(base), 'slate', 'yellow');
  }),
  G('letters', 'Standing letters', [T('LOVE'), font('alfa'), num('s', 'Letter height', 50, 15, 200), num('d', 'Depth', 18, 5, 80), yes('base', 'Base underneath')], (k, p) => {
    const txt = k.text(p.text, p.s, p.font), b = txt.bounds(), body = k.ext(txt, p.d).rotate([90, 0, 0]).translate([0, p.d / 2, -b.min[1]]);
    return [{ m: body.translate([0, 0, p.base ? 2.9 : 0]), color: 'red', g: 'a' }, ...(p.base ? [{ m: k.soft(b.max[0] - b.min[0] + 10, p.d + 10, 3, 3, 0.8), name: 'Base', color: 'slate', g: 'a' }] : [])];
  }),
  G('door-sign', 'Door sign', [T('Please\nknock'), font('pacifico'), num('w', 'Width', 130, 60, 250), num('h', 'Height', 75, 30, 200), TH(3, 10), RISE, yes('frame', 'Frame'), yes('holes', 'Screw holes')].map(f => (f.key === 'h' && f.label === 'Thickness' ? { ...f, key: 't' } : f.key === 'text' ? { ...f, lines: 4 } : f)), (k, p) => {
    const o = k.rrect(p.w, p.h, 8);
    let base = k.ext(o, p.t);
    if (p.holes) base = k.cut(base, [-1, 1].map(s => k.screw(3.5, p.t).translate([s * (p.w / 2 - 9), 0, 0])));
    const up = [k.ext(k.text(p.text, p.h * 0.24, p.font, { max: p.w - (p.holes ? 40 : 18) }), p.e).translate([0, 0, p.t])];
    if (p.frame) up.push(k.ext(k.cut2(o.offset(-2, 'Round', 2, 48), o.offset(-4, 'Round', 2, 48)), p.e).translate([0, 0, p.t]));
    return two(base, k.join(up), 'teal', 'white');
  }),
  G('cookie-cutter', 'Cookie cutter', [pick('kind', 'Shape', 'star', [['star', 'Star'], ['heart', 'Heart'], ['tree', 'Fir tree'], ['bell', 'Bell'], ['moon', 'Moon'], ['flower', 'Flower'], ['house', 'House'], ['cat', 'Cat'], ['text', 'Own letter']]), num('w', 'Size', 65, 25, 140), num('h', 'Height', 15, 8, 30), num('t', 'Cutting edge', 0.8, 0.4, 2, 0.1), words('text', 'Letter', 'A'), font('archivo')], (k, p) => {
    const s = outline(k, p.kind, p.w, p), r = (g) => s.offset(g, 'Round', 2, 48);
    return [{ m: k.join(k.ext(k.cut2(r(p.t), s), p.h), k.ext(k.cut2(r(3.5), s), 2), k.ext(k.cut2(r(p.t + 0.8), s), p.h * 0.5)), color: 'red' }];
  }),
  G('stamp', 'Stamp', [T('THANK\nYOU', 3), font('archivo'), num('w', 'Width', 50, 15, 120), num('h', 'Height', 30, 10, 120), yes('frame', 'Frame')], (k, p) => {
    const o = k.rrect(p.w, p.h, 3), txt = k.text(p.text, p.h * (p.text.includes('\n') ? 0.27 : 0.45), p.font, { max: p.w - 9 });
    const face = k.join2(txt, p.frame ? k.cut2(o.offset(-0.6), o.offset(-1.8)) : null).mirror([1, 0]);
    // Printed face down: the letters point to the plate.
    const grip = k.hull(k.ext(o, 3), k.cyl(Math.min(p.w, p.h) * 0.3, 1).translate([0, 0, 12])), knob = k.lathe([[0, 0], [7, 0], [6, 8], [9, 16], [8, 22], [5, 25], [0, 25]]).translate([0, 0, 12]);
    return [{ m: k.join(grip, knob).translate([0, 0, 2]), g: 'a', color: 'brown' }, { m: k.ext(face, 2.01), name: 'Text', color: 'black', g: 'a' }];
  }),
  G('cake-topper', 'Cake topper', [T('30'), font('pacifico'), num('s', 'Letter height', 45, 15, 120), TH(3, 8), num('l', 'Stick length', 60, 20, 120)], (k, p) => {
    const txt = k.text(p.text, p.s, p.font), b = txt.bounds(), w = b.max[0] - b.min[0], y = b.min[1] + 2;
    const s = k.join2(txt, k.stroke([[b.min[0] + 2, y], [b.max[0] - 2, y]], 4), [-0.3, 0.3].map(f => k.poly([[f * w - 1.8, y], [f * w - 1.8, y - p.l + 6], [f * w, y - p.l], [f * w + 1.8, y - p.l + 6], [f * w + 1.8, y]])));
    return [{ m: k.ext(s, p.h), color: 'gold' }];
  }),
  G('gift-tag', 'Gift tag', [T('For you'), font('lobster'), pick('kind', 'Shape', 'heart', [['round', 'Label'], ['heart', 'Heart'], ['star', 'Star'], ['oval', 'Round']]), num('w', 'Width', 55, 25, 120), TH(2, 8), { ...RISE, value: 0.6 }], (k, p) => {
    const h = p.w * 0.55;
    const s = p.kind === 'heart' ? k.heart(p.w) : p.kind === 'star' ? k.star(5, p.w * 0.58, p.w * 0.36).offset(2, 'Round', 2, 48) : p.kind === 'oval' ? k.circle(p.w / 2) : k.poly([[-p.w / 2 + h * 0.3, -h / 2], [p.w / 2, -h / 2], [p.w / 2, h / 2], [-p.w / 2 + h * 0.3, h / 2], [-p.w / 2, h * 0.18], [-p.w / 2, -h * 0.18]]);
    const at = p.kind === 'round' ? [-p.w / 2 + 5.5, 0] : p.kind === 'heart' ? [0, p.w * 0.22] : [0, s.bounds().max[1] - (p.kind === 'star' ? 9 : 5)];
    const txt = k.text(p.text, p.w * 0.17, p.font, { max: p.w * (p.kind === 'star' ? 0.5 : 0.7) }).translate([p.kind === 'round' ? 4 : 0, p.kind === 'heart' ? -1 : 0]);
    return two(k.ext(k.cut2(s, k.circle(1.8).translate(at)), p.h), k.ext(txt, p.e).translate([0, 0, p.h]), 'red', 'white');
  }),
  G('luggage-tag', 'Luggage tag', [T('Alex Miller\n+49 170 0000000', 4), font(), num('w', 'Width', 85, 50, 120), num('h', 'Height', 48, 30, 80), { ...RISE, value: 0.8 }], (k, p) => {
    const o = k.rrect(p.w, p.h, 7), base = k.ext(k.cut2(o, k.stroke([[-p.w / 2 + 7, -7], [-p.w / 2 + 7, 7]], 5)), 2.4), f = k.cut2(o.offset(-1.5), o.offset(-3));
    return two(base, k.ext(k.join2(k.text(p.text, p.h * 0.15, p.font, { max: p.w - 26 }).translate([5, 0]), f), p.e).translate([0, 0, 2.4]), 'blue', 'white');
  }),
  G('pet-tag', 'Pet tag', [T('BELLA'), font('archivo'), pick('kind', 'Shape', 'bone', [['bone', 'Bone'], ['oval', 'Round'], ['fish', 'Fish']]), num('w', 'Width', 45, 25, 80), TH(2.4, 6), { ...RISE, value: 0.8 }], (k, p) => {
    const w = p.w, r = w * 0.15;
    const s = p.kind === 'bone' ? k.join2(k.rect(w - 2 * r, r * 2), [[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([x, y]) => k.circle(r).translate([x * (w / 2 - r), y * r * 0.85]))) : p.kind === 'fish' ? k.join2(k.circle(w * 0.36).scale([1, 0.68]).translate([-w * 0.12, 0]), k.poly([[w * 0.14, 0], [w * 0.5, w * 0.22], [w * 0.42, 0], [w * 0.5, -w * 0.22]])) : k.circle(w / 2);
    const top = p.kind === 'oval' ? w / 2 - 4 : p.kind === 'fish' ? w * 0.245 + 1 : r + 1, x = p.kind === 'fish' ? -w * 0.12 : 0;
    const full = p.kind === 'oval' ? s : k.join2(s, k.circle(4).translate([x, top]));
    return two(k.ext(k.cut2(full, k.circle(1.8).translate([x, top])), p.h), k.ext(k.text(p.text, p.kind === 'oval' ? w * 0.2 : r * 1.1, p.font, { max: w * (p.kind === 'fish' ? 0.5 : 0.66) }).translate([x, p.kind === 'oval' ? 0 : -0.5]), p.e).translate([0, 0, p.h]), 'sky', 'black');
  }),
  G('medal', 'Medal', [words('big', 'Large text', '1'), words('small', 'Small text', 'WINNER'), font('alfa'), num('d', 'Diameter', 60, 30, 120), TH(3, 8), yes('loop', 'Loop for a ribbon')], (k, p) => {
    const R = p.d / 2;
    let base = k.circle(R);
    if (p.loop) base = k.cut2(k.join2(base, k.rrect(26, 12, 4).translate([0, R + 2])), k.rrect(19, 3.4, 1.5).translate([0, R + 3.6]));
    const top = [k.cut2(k.circle(R - 1.5), k.circle(R - 3.5)), k.text(p.big, R * 0.7, p.font, { max: R * 1.2 }).translate([0, R * 0.14]), k.text(p.small, R * 0.2, p.font, { max: R * 1.25 }).translate([0, -R * 0.5])];
    return two(k.ext(base, p.h), k.ext(k.join2(top), 1).translate([0, 0, p.h]), 'gold', 'white');
  }),
  G('trophy', 'Trophy', [T('BEST\nDAD', 3), font('archivo'), num('h', 'Height', 120, 60, 240)], (k, p) => {
    const s = p.h / 120, cup = k.lathe([[0, 0], [16, 0], [16, 3], [6, 9], [4.5, 20], [8, 25], [22, 36], [28, 52], [30, 80], [28, 80], [26, 53], [20, 39], [0, 30]]), ear = k.ring(13, 2.6, 48).translate([0, 0, -2.6]).rotate([90, 0, 0]);
    const ears = k.cut(k.join(ear.translate([29, 0, 60]), ear.translate([-29, 0, 60])), k.lathe([[0, 30], [20, 39], [26, 53], [28, 80], [0, 80]]));
    const body = k.join(cup, ears), base = k.ext(k.rrect(46, 46, 4), 40, { scale: [0.82, 0.82] });
    const txt = p.text.trim() ? k.ext(k.text(p.text, 9, p.font, { max: 34 }), 1.6).rotate([90 - 5.9, 0, 0]).translate([0, -20.4, 20]).subtract(base) : null;
    return [{ m: base.scale(s), name: 'Base', color: 'black', g: 'a' }, { m: body.translate([0, 0, 39.9]).scale(s), color: 'gold', g: 'a' }, ...(txt ? [{ m: txt.scale(s), name: 'Text', color: 'gold', g: 'a' }] : [])];
  }),
  G('heart-box', 'Heart box', [num('w', 'Width', 80, 40, 180), num('h', 'Height', 28, 12, 80), num('t', 'Wall', 2, 1.2, 5, 0.2), num('gap', 'Play of the lid', 0.3, 0.05, 1, 0.05), words('text', 'Text on the lid', 'I ♥ U'.replace(' ♥ ', ' + ')), font('lobster')], (k, p) => {
    const o = k.heart(p.w), off = d => o.offset(d, 'Round', 2, 64);
    const box = k.cut(k.ext(o, p.h), k.ext(off(-p.t), p.h).translate([0, 0, p.t])), rim = k.cut2(off(-p.t - p.gap), off(-p.t - p.gap - 1.6));
    const lid = k.join(k.ext(o, p.t), k.ext(rim, 5).translate([0, 0, p.t - 0.01])).rotate([180, 0, 0]).translate([0, 0, p.t + 5]);
    const lidUp = lid.rotate([180, 0, 0]).translate([0, 0, p.t + 5]), txt = p.text.trim() ? k.text(p.text, p.w * 0.16, p.font, { max: p.w * 0.65 }).translate([0, p.w * 0.04]).mirror([1, 0]) : null;
    return k.row([{ m: box, name: 'Box', color: 'red' }, { m: txt ? k.cut(lidUp, k.ext(txt, 0.8).translate([0, 0, -0.001])) : lidUp, name: 'Lid', color: 'pink' }]);
  }),
  G('ornament', 'Tree ornament', [pick('kind', 'Shape', 'star', [['star', 'Star'], ['bell', 'Bell'], ['tree', 'Fir tree'], ['heart', 'Heart'], ['moon', 'Moon']]), T('2027'), font('lobster'), num('w', 'Size', 70, 30, 140), TH(3, 8)], (k, p) => {
    const s = outline(k, p.kind, p.w, p), b = s.bounds(), y = b.max[1] + (p.kind === 'heart' ? -p.w * 0.14 : 1.5), x = p.kind === 'moon' ? (() => { let m = [0, -1e9]; for (const r of s.toPolygons()) for (const q of r) if (q[1] > m[1]) m = q; return m[0]; })() : 0;
    const body = k.cut2(k.join2(s, k.circle(4.2).translate([x, y])), k.circle(2).translate([x, y]));
    const line = k.cut2(s.offset(-1.6), s.offset(-3)), txt = p.text.trim() ? k.text(p.text, p.w * 0.14, p.font, { max: p.w * 0.45 }).translate([p.kind === 'moon' ? -p.w * 0.17 : 0, p.kind === 'tree' ? -p.w * 0.12 : 0]).intersect(s.offset(-3.4)) : null;
    return two(k.ext(body, p.h), k.ext(k.cut2(k.join2(line, txt), k.circle(2).translate([x, y])), 0.8).translate([0, 0, p.h]), 'red', 'gold');
  }),
  G('snowflake', 'Snowflake', [num('w', 'Size', 80, 30, 180), count('seed', 'Variant', 7, 1, 99), TH(3, 8), yes('loop', 'Loop to hang it up')], (k, p) => {
    const R = p.w / 2, rnd = k.random(p.seed), line = Math.max(1.6, R * 0.055), arm = [k.stroke([[0, 0], [R - line / 2, 0]], line)], n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) { const x = R * (0.25 + 0.62 * (i + rnd() * 0.5) / n), l = R * (0.12 + rnd() * 0.26) * (1 - x / R * 0.35), a = Math.PI / 3; arm.push(k.stroke([[x, 0], [x + l * Math.cos(a), l * Math.sin(a)]], line), k.stroke([[x, 0], [x + l * Math.cos(a), -l * Math.sin(a)]], line)); if (rnd() > 0.6) arm.push(k.ngon(6, line * 1.3).translate([x, 0])); }
    const one = k.join2(arm), c = R * (0.1 + rnd() * 0.12), all = [k.ngon(6, c, 30), ...Array.from({ length: 6 }, (_, i) => one.rotate(i * 60 + 30))];
    let s = k.join2(all);
    if (p.loop) s = k.cut2(k.join2(s, k.circle(3.6).translate([0, R + 1.5])), k.circle(1.8).translate([0, R + 1.5]));
    return [{ m: k.ext(s, p.h), color: 'sky' }];
  }),
  G('bookmark', 'Bookmark', [T('Read on'), font('pacifico'), num('l', 'Length', 120, 60, 200), num('w', 'Width', 28, 15, 60), num('h', 'Thickness', 1.2, 0.6, 3, 0.2)], (k, p) => {
    const o = k.rrect(p.l, p.w, 5), txt = k.text(p.text, p.w * 0.36, p.font, { max: p.l - 34 });
    return two(k.ext(k.cut2(o, k.circle(2.5).translate([-p.l / 2 + 7, 0])), p.h), k.ext(k.join2(txt.translate([5, 0]), k.cut2(o.offset(-1.4), o.offset(-2.6))), 0.6).translate([0, 0, p.h]), 'violet', 'white');
  }),
  G('ring', 'Finger ring', [num('d', 'Inner diameter', 18, 12, 26, 0.1), num('w', 'Width', 6, 2, 16, 0.5), num('t', 'Thickness', 2, 1, 5, 0.1), pick('kind', 'Shape', 'facet', [['round', 'Smooth'], ['facet', 'Faceted'], ['wave', 'Wave'], ['twist', 'Twisted']])], (k, p) => {
    const r = p.d / 2 + 0.1, t = p.t, w = p.w, hole = k.hull(k.cyl(r, w, r, 128), k.cyl(r + 0.6, 0.01, undefined, 128), k.cyl(r + 0.6, 0.01, undefined, 128).translate([0, 0, w])), bore = k.join(k.cyl(r, w + 2, r, 128).translate([0, 0, -1]), k.cyl(r + 0.5, 0.5, r, 128), k.cyl(r, 0.5, r + 0.5, 128).translate([0, 0, w - 0.5])); void hole;
    let m;
    if (p.kind === 'facet') { const n = 16, a = R => k.ngon(n, R), mid = k.ext(a(r + t), 0.01).rotate([0, 0, 180 / n]).translate([0, 0, w / 2]); m = k.hull(k.ext(a(r + t * 0.7), 0.01), mid, k.ext(a(r + t * 0.7), 0.01).translate([0, 0, w - 0.01])); } else if (p.kind === 'twist') m = k.ext(k.polar(q => r + t * (0.75 + 0.25 * Math.cos(k.TAU * 12 * q)), 240), w, { twist: 40 }); else if (p.kind === 'wave') { const s = k.cyl(r + t, w, r + t, 144).refineToLength(0.8); m = s.warp(v => { v[2] += Math.sin(Math.atan2(v[1], v[0]) * 4) * w * 0.14 * (Math.hypot(v[0], v[1]) > r * 0.8 ? 1 : 0) + w * 0.14; }); m = k.cut(m, k.cyl(r, w * 2 + 2, r, 128).translate([0, 0, -1])); return [{ m: k.drop(m), color: 'gold' }]; } else m = k.lathe([[0, 0], [r + t * 0.55, 0], [r + t * 0.9, w * 0.18], [r + t, w * 0.5], [r + t * 0.9, w * 0.82], [r + t * 0.55, w], [0, w]], 128);
    return [{ m: k.cut(m, bore), color: 'gold' }];
  }),
  G('bangle', 'Bracelet', [num('d', 'Inner diameter', 65, 40, 90), num('w', 'Width', 14, 5, 40), num('t', 'Thickness', 3, 1.6, 8, 0.2), count('n', 'Waves', 14, 3, 40), angle('a', 'Twist', 30, 0, 120)], (k, p) => {
    const r = p.d / 2;
    return [{ m: k.cut(k.ext(k.polar(q => r + p.t * (0.7 + 0.3 * Math.cos(k.TAU * p.n * q)), Math.max(180, p.n * 16)), p.w, { twist: p.a }), k.cyl(r, p.w + 2).translate([0, 0, -1])), color: 'violet' }];
  }),
  G('photo-frame', 'Picture frame', [num('w', 'Picture width', 100, 30, 200), num('h', 'Picture height', 75, 30, 200), num('b', 'Frame width', 12, 5, 40), yes('foot', 'Stand')], (k, p) => {
    const o = k.rrect(p.w + 2 * p.b - 6, p.h + 2 * p.b - 6, 4), front = k.cut(k.bevel(o, 8, 2), k.box(p.w - 6, p.h - 6, 20).translate([0, 0, -5]), k.box(p.w + 0.8, p.h + 0.8, 10).translate([0, 0, 3])).rotate([0, 0, 0]);
    const out = [{ m: front, name: 'Frame', color: 'brown' }];
    if (p.foot) out.push({ m: k.ext(k.poly([[0, 0], [p.h * 0.55, 0], [p.h * 0.55, 6], [14, 6], [14, 20], [5.4, 20], [5.4, 6], [-5, 6], [-5, 14], [-10, 14], [-10, 0]].map(([a, b]) => [a, b])), 30), name: 'Stand', color: 'brown' });
    return k.row(out);
  }),
  G('qr-tag', 'QR code tag', [words('text', 'Link or text', 'https://editor-free.com', 3), num('w', 'Width', 50, 25, 150), TH(2, 6), { ...RISE, value: 0.8 }, yes('loop', 'Hole for a key ring')], (k, p) => {
    const q = k.qr(p.text || ' '), n = q.size, s = p.w / (n + 6), cells = [];
    // Dark squares joined row by row
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.get(x, y)) { let e = x; while (e < n && q.get(e, y)) e++; cells.push(k.C.square([(e - x) * s + 0.02, s + 0.02]).translate([(x - n / 2) * s - 0.01, (n / 2 - y - 1) * s - 0.01])); x = e; }
    let b = k.rrect(p.w, p.w, 3);
    if (p.loop) b = k.cut2(k.join2(b, k.rrect(13, 16, 6).translate([0, p.w / 2 + 2])), k.circle(2.5).translate([0, p.w / 2 + 4.5]));
    return [{ m: k.ext(b, p.h), g: 'a', color: 'white' }, { m: k.ext(k.join2(cells), p.e).translate([0, 0, p.h]), name: 'Code', color: 'black', g: 'a' }];
  }),
  G('picture', 'Picture as a relief or for the light', [{ key: 'image', label: 'Picture', type: 'image', value: null }, pick('kind', 'Shape', 'light', [['light', 'Thin where bright, for a lamp'], ['relief', 'High where bright'], ['dark', 'High where dark']]), pick('bend', 'Form', 'flat', [['flat', 'Flat'], ['curved', 'Curved'], ['round', 'All around a lamp']]), num('w', 'Width', 100, 30, 250), num('a', 'Thinnest spot', 0.8, 0.4, 5, 0.1), num('b', 'Thickest spot', 3, 1, 15, 0.1), num('f', 'Frame', 3, 0, 15)], (k, p) => {
    const im = p.image?.data ? p.image : sampleImage(), nx = im.w + 2 * edge(im, p), ny = im.h + 2 * edge(im, p), e = edge(im, p), h = p.w * (ny - 1) / (nx - 1), lo = Math.min(p.a, p.b), hi = Math.max(p.a, p.b);
    const z = (x, y) => { const u = x - e, v = im.h - 1 - (y - e); if (u < 0 || v < 0 || u >= im.w || v >= im.h) return hi; const g = im.data[v * im.w + u] / 255; return lo + (hi - lo) * (p.kind === 'relief' ? g : 1 - g); };
    let m = k.relief(nx, ny, p.w, h, z);
    if (p.bend !== 'flat') {
      const A = p.bend === 'round' ? k.TAU * 0.96 : Math.PI * 0.75, R = p.w / A;
      m = m.warp(v => { const a = v[0] / R - Math.PI / 2, r = R + v[2], y = v[1]; v[0] = r * Math.cos(a); v[1] = r * Math.sin(a); v[2] = y + h / 2; });
    } else if (p.kind === 'light') m = k.join(m, k.box(p.w, 1, 0.01)).rotate([90, 0, 0]).translate([0, 0, h / 2]);
    return [{ m: k.drop(m), color: 'white' }];
  }, { heavy: true }),
];
const edge = (im, p) => Math.round(p.f / p.w * im.w);
/** Something to look at until the user picks a picture: hills under a sun. */
function sampleImage() {
  const w = 160, h = 110, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sun = Math.hypot(x - 112, y - 30), a = 62 + 14 * Math.sin(x / 19) + 5 * Math.sin(x / 7), b = 80 + 9 * Math.sin(x / 26 + 2), c = 95 + 5 * Math.sin(x / 15 + 4);
    data[y * w + x] = y > c ? 30 : y > b ? 75 : y > a ? 130 - (y - a) : sun < 15 ? 255 : Math.max(150, 225 - sun * 0.9);
  }
  return { w, h, data };
}

/** Outlines shared by cookie cutters and ornaments; w = size. */
function outline(k, kind, w, p = {}) {
  const fit = s => { const b = s.bounds(), q = w / Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]); return s.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).scale([q, q]); };
  if (kind === 'heart') return k.heart(w);
  if (kind === 'tree') return fit(k.join2(k.poly([[-14, 20], [14, 20], [0, 42]]), k.poly([[-19, 4], [19, 4], [0, 28]]), k.poly([[-24, -14], [24, -14], [0, 14]]), k.rect(9, 12).translate([0, -19])).offset(1.5, 'Round', 2, 48));
  if (kind === 'bell') { const r = []; for (let i = 0; i <= 30; i++) { const t = i / 30; r.push([9 + 12 * t ** 3 + 5 * Math.sin(Math.min(1, t * 2.4) * Math.PI / 2), 38 - 38 * t]); } return fit(k.join2(k.poly([[-24, -2], [24, -2], ...r.slice().reverse(), ...r.map(([x, y]) => [-x, y])]), k.circle(13.5).translate([0, 36]), k.circle(6).translate([0, -5]), k.rrect(54, 7, 3).translate([0, -1]))); }
  if (kind === 'moon') return fit(k.cut2(k.circle(30), k.circle(25).translate([15, 6])).offset(-0.8).offset(0.8, 'Round', 2, 48));
  if (kind === 'flower') return fit(k.join2(k.circle(14), Array.from({ length: 6 }, (_, i) => k.circle(10).translate([18, 0]).rotate(i * 60 + 30))));
  if (kind === 'house') return fit(k.join2(k.rect(36, 28), k.poly([[-25, 12], [25, 12], [0, 34]]), k.rect(6, 14).translate([12, 26])));
  if (kind === 'cat') return fit(k.join2(k.circle(20).scale([1.12, 1]), k.poly([[-21, 6], [-4, 17], [-19, 31]]), k.poly([[21, 6], [19, 31], [4, 17]])).offset(1, 'Round', 2, 48));
  if (kind === 'text') { const s = fit(k.text(p.text || 'A', 40, p.font)); return k.poly(s.toPolygons().sort((a, b) => b.length - a.length)[0]); }
  return fit(k.star(5, 30, 14).offset(-1, 'Miter').offset(3, 'Round', 2, 48));
}
