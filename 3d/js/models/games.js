// games.js: games and toys.
import { model, num, count, angle, pick, yes, words, font } from './fields.js';
const X = (id, name, fields, build) => model(id, 'games', name, fields, build);

/** Turned outlines of the chess pieces, for a base 30 mm wide. */
const FOOT = [[0, 0], [15, 0], [15, 4], [13, 6], [13.5, 8], [10, 10]];
const PIECES = {
  pawn: () => [...FOOT, [6.5, 15], [5.5, 24], [9, 26], [9, 27.5], [5, 29]],
  rook: () => [...FOOT, [8, 16], [7.5, 32], [11, 36], [11, 46], [0, 46]],
  bishop: () => [...FOOT, [7, 17], [5.5, 38], [10, 41], [10, 42.5], [6, 44.5], [8.5, 50], [7.5, 56], [3, 62.5], [0, 63]],
  queen: () => [...FOOT, [7.5, 18], [6, 46], [10.5, 50], [10.5, 52], [7, 54], [11, 68], [9, 68.5], [0, 65]],
  king: () => [...FOOT, [8, 18], [6.5, 52], [11, 56], [11, 58], [7.5, 60], [10.5, 72], [7, 76], [0, 77]],
  knight: () => [...FOOT, [9, 12], [0, 12]],
};
function piece(k, kind) {
  const body = k.lathe(kind === 'pawn' ? [...PIECES.pawn(), [0, 29]] : PIECES[kind](), 64);
  if (kind === 'pawn') return k.join(body, k.ball(7.2).translate([0, 0, 33.5]));
  if (kind === 'rook') return k.cut(body, k.cyl(7.5, 10).translate([0, 0, 41]), [0, 60, 120].map(a => k.box(30, 3.6, 10).rotate([0, 0, a]).translate([0, 0, 42])));
  if (kind === 'bishop') return k.join(k.cut(body, k.box(20, 2, 14).rotate([0, 35, 0]).translate([8, 0, 50])), k.ball(2.6).translate([0, 0, 64]));
  if (kind === 'queen') return k.join(k.cut(body, k.around(k.cyl(2.6, 12).rotate([0, 20, 0]).translate([0, 0, 63.5]), 8, 11.6)), k.ball(4).translate([0, 0, 67.5]));
  if (kind === 'king') return k.join(body, k.box(3.4, 3.4, 13).translate([0, 0, 75]), k.box(10, 3.4, 3.4).translate([0, 0, 81]));
  const head = k.poly([[-9, 11], [8.5, 11], [7.5, 17], [3.5, 24], [3, 29], [7, 30.5], [12.5, 29], [15, 32], [14, 36.5], [7, 43], [4.5, 47], [3, 52], [0, 47.5], [-5, 45], [-9.5, 38], [-11, 28], [-10.5, 18]]).offset(-0.8, 'Round', 2, 32).offset(1.2, 'Round', 2, 32);
  const h = k.M.hull([k.ext(k.rect(40, 50), 0.01).translate([0, 30, -6.5]), k.ext(k.rect(40, 50), 0.01).translate([0, 30, 6.5])]), lay = k.join(k.ext(head, 9).translate([0, 0, -4.5]), k.ext(head.offset(-1.4, 'Round', 2, 32), 13).translate([0, 0, -6.5])).intersect(h);
  return k.join(body, k.cut(lay.rotate([90, 0, 0]), k.cyl(1.1, 30).rotate([90, 0, 0]).translate([6.5, 15, 38.5])));
}

export default [
  X('chess', 'Chess piece', [pick('kind', 'Piece', 'knight', [['pawn', 'Pawn'], ['rook', 'Rook'], ['knight', 'Knight'], ['bishop', 'Bishop'], ['queen', 'Queen'], ['king', 'King']]), num('d', 'Base', 30, 12, 80), count('n', 'Copies', 1, 1, 8)], (k, p) => { const m = piece(k, p.kind).scale(p.d / 30); return k.row(Array.from({ length: p.n }, () => ({ m, color: 'cream' })), 6); }),
  X('chess-set', 'Chess set, one side', [num('d', 'Base', 26, 12, 50)], (k, p) => {
    const made = Object.fromEntries(Object.keys(PIECES).map(n => [n, piece(k, n).scale(p.d / 30)])), s = p.d + 5, names = { pawn: 'Pawn', rook: 'Rook', knight: 'Knight', bishop: 'Bishop', queen: 'Queen', king: 'King' };
    return [...['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'].map((n, i) => ({ m: made[n].translate([(i - 3.5) * s, s / 2, 0]), name: names[n], color: 'cream' })), ...Array.from({ length: 8 }, (_, i) => ({ m: made.pawn.translate([(i - 3.5) * s, -s / 2, 0]), name: 'Pawn', color: 'cream' }))];
  }),
  X('dice', 'Dice', [num('s', 'Size', 20, 8, 80), count('n', 'Dice', 2, 1, 8), num('r', 'Roundness', 50, 0, 100, 5, '%')], (k, p) => {
    const s = p.s, r = s * 0.1, o = s * 0.25, deep = 0.35, dot = k.ball(r, 32), P = { 1: [[0, 0]], 2: [[-o, -o], [o, o]], 3: [[-o, -o], [0, 0], [o, o]], 4: [[-o, -o], [o, o], [-o, o], [o, -o]], 5: [[-o, -o], [o, o], [-o, o], [o, -o], [0, 0]], 6: [[-o, -o], [o, o], [-o, o], [o, -o], [-o, 0], [o, 0]] };
    const cube = k.both(k.M.cube([s, s, s], true), k.ball(s * (0.866 - 0.16 * p.r / 100), 96)), h = s / 2 + r * deep, dots = [];
    for (const [n, rot] of [[1, [0, 0, 0]], [6, [180, 0, 0]], [2, [90, 0, 0]], [5, [-90, 0, 0]], [3, [0, 90, 0]], [4, [0, -90, 0]]]) for (const [x, y] of P[n]) dots.push(dot.translate([x, y, h]).rotate(rot));
    const m = k.cut(cube, dots).translate([0, 0, s / 2]);
    return k.row(Array.from({ length: p.n }, (_, i) => ({ m, color: ['red', 'blue', 'green', 'yellow'][i % 4] })), 6);
  }),
  X('top', 'Spinning top', [num('d', 'Diameter', 42, 20, 90), num('h', 'Height', 40, 20, 90), count('n', 'Notches', 12, 0, 30)], (k, p) => {
    const R = p.d / 2, h = p.h, m = k.lathe([[0, 0], [1.2, 0.6], [R * 0.55, h * 0.24], [R, h * 0.34], [R, h * 0.44], [R * 0.6, h * 0.5], [3.2, h * 0.56], [2.8, h * 0.94], [2, h], [0, h]]);
    // Upside down it would fall over: it prints in two halves that are pushed together.
    const body = p.n ? k.cut(m, k.around(k.cyl(R * 0.1, h).translate([0, 0, 0]), p.n, R * 1.04)) : m, cut = h * 0.44, pin = Math.min(4, R * 0.25);
    const low = k.cut(body.trimByPlane([0, 0, -1], -cut), k.cyl(pin + 0.15, 5.3).translate([0, 0, cut - 5.2])).rotate([180, 0, 0]), up = k.join(body.trimByPlane([0, 0, 1], cut));
    return k.row([{ m: low, name: 'Lower part', color: 'red' }, { m: up, name: 'Upper part', color: 'yellow' }, { m: k.cyl(pin, Math.min(5, cut * 0.6)), name: 'Pin', color: 'yellow' }]).map((b, i) => (i === 1 ? { ...b, m: k.join(b.m) } : b));
  }),
  X('tic-tac-toe', 'Tic-tac-toe', [num('s', 'Field', 30, 15, 60), num('h', 'Board thickness', 4, 2, 10, 0.5)], (k, p) => {
    const s = p.s, w = s * 3 + 8, line = k.join2([-1, 1].flatMap(i => [k.rect(w - 8, 2).translate([0, i * s / 2]), k.rect(2, w - 8).translate([i * s / 2, 0])]));
    const board = k.cut(k.soft(w, w, p.h, 5, 1), k.ext(line, 3).translate([0, 0, p.h - 1.2])), q = s * 0.34;
    const O = k.ext(k.cut2(k.circle(q), k.circle(q * 0.55)), 5), c = k.join2(k.rect(q * 2.3, q * 0.55).rotate(45), k.rect(q * 2.3, q * 0.55).rotate(-45)), XX = k.ext(c, 5);
    const at = i => [w / 2 + 10 + q + (i % 2) * s * 0.85, -w / 2 + q + Math.floor(i / 2) * s * 0.85, 0];
    return [{ m: board, name: 'Board', color: 'slate' }, ...Array.from({ length: 5 }, (_, i) => ({ m: O.translate(at(i)), name: 'O', color: 'sky' })), ...Array.from({ length: 5 }, (_, i) => ({ m: XX.translate([-at(i)[0], at(i)[1], 0]), name: 'X', color: 'orange' }))];
  }),
  X('jigsaw', 'Jigsaw puzzle', [num('w', 'Width', 120, 60, 250), num('d', 'Depth', 90, 40, 250), count('nx', 'Pieces across', 4, 2, 8), count('ny', 'Pieces deep', 3, 2, 8), num('h', 'Thickness', 4, 2, 10, 0.5), num('gap', 'Play', 0.25, 0.1, 0.8, 0.05), words('text', 'Text', 'PUZZLE'), font('archivo')], (k, p) => {
    const sx = p.w / p.nx, sy = p.d / p.ny, r = Math.min(sx, sy) * 0.15, rnd = k.random(5), cols = ['orange', 'sky', 'yellow', 'green', 'pink', 'violet'];
    const knob = (x, y, dx, dy) => k.join2(k.circle(r, 40).translate([x + dx * r * 1.35, y + dy * r * 1.35]), k.rect(dx ? r * 1.6 : r * 1.1, dx ? r * 1.1 : r * 1.6).translate([x + dx * r * 0.4, y + dy * r * 0.4]));
    const right = {}, up = {};
    for (let i = 0; i < p.nx; i++) for (let j = 0; j < p.ny; j++) { right[`${i},${j}`] = rnd() > 0.5 ? 1 : -1; up[`${i},${j}`] = rnd() > 0.5 ? 1 : -1; }
    const txt = p.text.trim() ? k.ext(k.text(p.text, p.d * 0.3, p.font, { max: p.w * 0.9 }), 2).translate([0, 0, p.h - 0.8]) : null, out = [];
    for (let i = 0; i < p.nx; i++) for (let j = 0; j < p.ny; j++) {
      const cx = (i - (p.nx - 1) / 2) * sx, cy = (j - (p.ny - 1) / 2) * sy, add = [], cut = [];
      const side = (dir, x, y, dx, dy) => (dir > 0 ? add : cut).push(dir > 0 ? knob(x, y, dx, dy) : knob(x, y, -dx, -dy));
      if (i < p.nx - 1) side(right[`${i},${j}`], cx + sx / 2, cy, 1, 0);
      if (i > 0) side(-right[`${i - 1},${j}`], cx - sx / 2, cy, -1, 0);
      if (j < p.ny - 1) side(up[`${i},${j}`], cx, cy + sy / 2, 0, 1);
      if (j > 0) side(-up[`${i},${j - 1}`], cx, cy - sy / 2, 0, -1);
      let s = k.join2(k.rect(sx, sy).translate([cx, cy]), add);
      if (cut.length) s = k.cut2(s, cut);
      let m = k.ext(s.offset(-p.gap / 2, 'Miter', 3), p.h);
      if (txt) m = k.cut(m, txt);
      // Apart from each other, so that they don't print as one piece
      out.push({ m: m.translate([(i - (p.nx - 1) / 2) * (r * 2.6 + 3), (j - (p.ny - 1) / 2) * (r * 2.6 + 3), 0]), name: 'Piece', color: cols[(i + j * 2) % cols.length] });
    }
    return out;
  }),
  X('tangram', 'Tangram', [num('w', 'Size', 100, 40, 220), num('h', 'Thickness', 5, 2, 20, 0.5), num('gap', 'Play', 0.4, 0.1, 1, 0.1)], (k, p) => {
    const q = p.w / 4, P = [[[0, 0], [4, 0], [2, 2]], [[0, 0], [2, 2], [0, 4]], [[4, 0], [4, 2], [3, 1]], [[2, 2], [3, 1], [4, 2], [3, 3]], [[0, 4], [1, 3], [3, 3], [2, 4]], [[1, 3], [2, 2], [3, 3]], [[2, 4], [4, 2], [4, 4]]], C = ['red', 'blue', 'yellow', 'orange', 'green', 'violet', 'sky'];
    return P.map((s, i) => { const c = s.reduce((a, b) => [a[0] + b[0] / s.length, a[1] + b[1] / s.length], [0, 0]), e = 3.2; return { m: k.ext(k.poly(s.map(([x, y]) => [(x - 2) * q, (y - 2) * q])).offset(-p.gap / 2, 'Miter', 4), p.h).translate([(c[0] - 2) * e, (c[1] - 2) * e, 0]), name: 'Piece', color: C[i] }; });
  }),
  X('token', 'Game chip', [words('text', 'Text', '10'), font('blackops'), num('d', 'Diameter', 40, 15, 80), num('h', 'Thickness', 3.4, 2, 8, 0.2), count('n', 'Copies', 2, 1, 12)], (k, p) => {
    const R = p.d / 2, edge = k.join2(Array.from({ length: 8 }, (_, i) => k.rect(R * 0.2, R * 0.34).translate([R * 0.93, 0]).rotate(i * 45))), base = k.cut(k.bevel(k.circle(R), p.h, 0.5), k.ext(edge, 2).translate([0, 0, p.h - 0.6]), k.ext(k.cut2(k.circle(R * 0.74), k.circle(R * 0.68)), 2).translate([0, 0, p.h - 0.6]));
    const out = [], txt = p.text.trim() ? k.ext(k.text(p.text, R * 0.55, p.font, { max: R * 1.15 }), 0.6).translate([0, 0, p.h]) : null, cols = Math.ceil(Math.sqrt(p.n));
    for (let i = 0; i < p.n; i++) { const at = [(i % cols) * (p.d + 5), -Math.floor(i / cols) * (p.d + 5), 0]; out.push({ m: base.translate(at), g: `g${i}`, color: 'red' }); if (txt) out.push({ m: txt.translate(at), name: 'Text', color: 'white', g: `g${i}` }); }
    return out;
  }),
  X('maze', 'Ball maze', [num('w', 'Width', 100, 50, 220), num('d', 'Depth', 100, 50, 220), num('b', 'Ball', 6, 3, 15, 0.5), count('seed', 'Variant', 3, 1, 99)], (k, p) => {
    const t = 1.6, c = p.b + 2, nx = Math.max(3, Math.floor((p.w - t) / (c + t))), ny = Math.max(3, Math.floor((p.d - t) / (c + t))), s = c + t, h = p.b * 0.75, rnd = k.random(p.seed), seen = new Set(['0,0']), open = new Set(), st = [[0, 0]];
    while (st.length) { const [x, y] = st.at(-1), f = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => x + a >= 0 && y + b >= 0 && x + a < nx && y + b < ny && !seen.has(`${x + a},${y + b}`)); if (!f.length) { st.pop(); continue; } const [a, b] = f[Math.floor(rnd() * f.length)]; open.add(a ? `v${Math.max(x, x + a)},${y}` : `h${x},${Math.max(y, y + b)}`); seen.add(`${x + a},${y + b}`); st.push([x + a, y + b]); }
    const W = nx * s + t, D = ny * s + t, walls = [], ox = -W / 2 + t / 2, oy = -D / 2 + t / 2;
    for (let x = 0; x <= nx; x++) for (let y = 0; y < ny; y++) if (!open.has(`v${x},${y}`)) walls.push(k.rect(t, s + t).translate([ox + x * s, oy + y * s + s / 2]));
    for (let y = 0; y <= ny; y++) for (let x = 0; x < nx; x++) if (!open.has(`h${x},${y}`)) walls.push(k.rect(s + t, t).translate([ox + x * s + s / 2, oy + y * s]));
    const goal = [ox + (nx - 0.5) * s, oy + (ny - 0.5) * s];
    return [{ m: k.cut(k.join(k.box(W, D, 2), k.ext(k.join2(walls), h).translate([0, 0, 2])), k.cyl(p.b * 0.35, 9).translate([...goal, -1])), name: 'Maze', color: 'violet' }, { m: k.join(k.both(k.ball(p.b / 2), k.box(50, 50, 50).translate([0, 0, -p.b * 0.46]))).translate([W / 2 + 12, 0, p.b * 0.46]), name: 'Ball', color: 'yellow' }];
  }),
  X('card-holder', 'Holder for playing cards', [num('l', 'Length', 200, 80, 250), count('n', 'Rows', 2, 1, 4), angle('a', 'Tilt', 15, 5, 30)], (k, p) => {
    const row = 18, d = p.n * row + 10, m = k.ext(k.poly([[0, 0], [d, 0], [d, 12 + (p.n - 1) * 8], [d - 4, 12 + (p.n - 1) * 8], [0, 12]]), p.l).rotate([90, 0, 90]).translate([-p.l / 2, -d / 2, 0]);
    return [{ m: k.cut(m, Array.from({ length: p.n }, (_, i) => k.box(p.l + 2, 2, 60).translate([0, 0, 0]).rotate([-p.a, 0, 0]).translate([0, -d / 2 + 9 + i * row, 3 + i * 5]))), color: 'green' }];
  }),
  X('stacking-rings', 'Stacking rings', [count('n', 'Rings', 5, 3, 8), num('d', 'Largest ring', 70, 40, 120), num('t', 'Thickness', 14, 8, 24)], (k, p) => {
    const pole = 9, step = (p.d - 42) / Math.max(1, p.n - 1) * 0.9, cols = ['red', 'orange', 'yellow', 'green', 'sky', 'blue', 'violet', 'pink'], H = p.n * p.t + 14;
    const base = k.join(k.bevel(k.circle(p.d / 2 + 4), 6, 2), k.cyl(pole, H - pole, pole * 0.8).translate([0, 0, 5]), k.ball(pole * 0.8).translate([0, 0, H - pole + 5]));
    return k.row([{ m: base, name: 'Base', color: 'white' }, ...Array.from({ length: p.n }, (_, i) => { const R = Math.max((p.d - i * step) / 2, pole + 8), r = p.t / 2; return { m: k.cut(k.lathe([[0, 0], [R - r * 0.6, 0], [R - r * 0.18, r * 0.35], [R, r], [R - r * 0.18, r * 1.65], [R - r * 0.6, 2 * r], [0, 2 * r]]), k.cyl(pole + 1, p.t + 2).translate([0, 0, -1])), name: 'Ring', color: cols[i] }; })], 6);
  }),
];
