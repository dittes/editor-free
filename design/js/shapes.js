// shapes.js
// Outlines of every shape as path data inside a box of w × h. The same outlines also cut pictures.

import { parsePath, transformPath, pathToD } from './path.js';

const r2 = n => Math.round(n * 100) / 100;
const poly = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`).join('') + 'Z';
const scaled = (d, vw, vh, w, h) => pathToD(transformPath(parsePath(d), { a: w / vw, b: 0, c: 0, d: h / vh, e: 0, f: 0 }), 2);
const ell = (x, y, w, h) => `M${r2(x)} ${r2(y + h / 2)}A${r2(w / 2)} ${r2(h / 2)} 0 0 1 ${r2(x + w)} ${r2(y + h / 2)}A${r2(w / 2)} ${r2(h / 2)} 0 0 1 ${r2(x)} ${r2(y + h / 2)}Z`;
const ngon = (n, w, h, rot = -90) => poly(Array.from({ length: n }, (_, i) => { const a = (rot + i * 360 / n) * Math.PI / 180; return [w / 2 + w / 2 * Math.cos(a), h / 2 + h / 2 * Math.sin(a)]; }));
const star = (n, inner, w, h) => poly(Array.from({ length: n * 2 }, (_, i) => { const a = (-90 + i * 180 / n) * Math.PI / 180, k = i % 2 ? inner : 1; return [w / 2 + w / 2 * k * Math.cos(a), h / 2 + h / 2 * k * Math.sin(a)]; }));
/** A closed, smooth line through points (Catmull-Rom). */
export function smooth(pts, closed = true) {
  const n = pts.length, at = i => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${r2(p1[0] + (p2[0] - p0[0]) / 6)} ${r2(p1[1] + (p2[1] - p0[1]) / 6)} ${r2(p2[0] - (p3[0] - p1[0]) / 6)} ${r2(p2[1] - (p3[1] - p1[1]) / 6)} ${r2(p2[0])} ${r2(p2[1])}`;
  }
  return d + (closed ? 'Z' : '');
}
const blob = radii => (w, h) => { const m = Math.max(...radii); return smooth(radii.map((r, i) => { const a = i / radii.length * 2 * Math.PI - 1.2; return [w / 2 + w / 2 * r / m * Math.cos(a), h / 2 + h / 2 * r / m * Math.sin(a)]; })); };
const scallop = (n, w, h, depth = 0.09) => {
  const pts = []; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI - Math.PI / 2; pts.push([w / 2 + w / 2 * (1 - depth) * Math.cos(a), h / 2 + h / 2 * (1 - depth) * Math.sin(a)]); }
  const rx = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) / 2 * 1.02;
  return pts.map(([x, y], i) => (i ? '' : `M${r2(x)} ${r2(y)}`) + `A${r2(rx)} ${r2(rx)} 0 0 1 ${r2(pts[(i + 1) % n][0])} ${r2(pts[(i + 1) % n][1])}`).join('') + 'Z';
};

function roundRect(w, h, r) {
  r = Math.min(Math.max(0, r || 0), w / 2, h / 2);
  if (!r) return `M0 0H${r2(w)}V${r2(h)}H0Z`;
  return `M${r2(r)} 0H${r2(w - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(w)} ${r2(r)}V${r2(h - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(w - r)} ${r2(h)}H${r2(r)}A${r2(r)} ${r2(r)} 0 0 1 0 ${r2(h - r)}V${r2(r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(r)} 0Z`;
}

// id: [name, (w, h, object) => path data]
export const SHAPES = {
  rect: ['Rectangle', (w, h, o) => roundRect(w, h, o.r)],
  ellipse: ['Circle', (w, h) => ell(0, 0, w, h)],
  arch: ['Arch', (w, h) => { const r = Math.min(w / 2, h); return `M0 ${r2(h)}V${r2(r)}A${r2(w / 2)} ${r2(r)} 0 0 1 ${r2(w)} ${r2(r)}V${r2(h)}Z`; }],
  half: ['Half circle', (w, h) => `M0 ${r2(h)}A${r2(w / 2)} ${r2(h)} 0 0 1 ${r2(w)} ${r2(h)}Z`],
  quarter: ['Quarter circle', (w, h) => `M0 0A${r2(w)} ${r2(h)} 0 0 1 ${r2(w)} ${r2(h)}H0Z`],
  leaf: ['Leaf', (w, h) => `M0 0H${r2(w / 2)}A${r2(w / 2)} ${r2(h / 2)} 0 0 1 ${r2(w)} ${r2(h / 2)}V${r2(h)}H${r2(w / 2)}A${r2(w / 2)} ${r2(h / 2)} 0 0 1 0 ${r2(h / 2)}Z`],
  triangle: ['Triangle', (w, h) => poly([[w / 2, 0], [w, h], [0, h]])],
  rtriangle: ['Corner', (w, h) => poly([[0, 0], [w, h], [0, h]])],
  diamond: ['Diamond', (w, h) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]])],
  pentagon: ['Pentagon', (w, h) => ngon(5, w, h)],
  hexagon: ['Hexagon', (w, h) => ngon(6, w, h, 0)],
  octagon: ['Octagon', (w, h) => ngon(8, w, h, 22.5)],
  parallelogram: ['Slanted box', (w, h) => { const s = Math.min(w * 0.25, h * 0.6); return poly([[s, 0], [w, 0], [w - s, h], [0, h]]); }],
  trapezoid: ['Trapezoid', (w, h) => poly([[w * 0.18, 0], [w * 0.82, 0], [w, h], [0, h]])],
  ring: ['Ring', (w, h, o) => { const t = Math.min(w, h) * (o.k ?? 0.14); return ell(0, 0, w, h) + ell(t, t, w - 2 * t, h - 2 * t); }, 'evenodd'],
  plus: ['Plus', (w, h) => { const a = w * 0.34, b = h * 0.34; return poly([[a, 0], [w - a, 0], [w - a, b], [w, b], [w, h - b], [w - a, h - b], [w - a, h], [a, h], [a, h - b], [0, h - b], [0, b], [a, b]]); }],
  star: ['Star', (w, h, o) => star(Math.round(o.n || 5), o.k ?? 0.42, w, h)],
  sparkle: ['Sparkle', (w, h) => `M${r2(w / 2)} 0Q${r2(w * 0.56)} ${r2(h * 0.44)} ${r2(w)} ${r2(h / 2)}Q${r2(w * 0.56)} ${r2(h * 0.56)} ${r2(w / 2)} ${r2(h)}Q${r2(w * 0.44)} ${r2(h * 0.56)} 0 ${r2(h / 2)}Q${r2(w * 0.44)} ${r2(h * 0.44)} ${r2(w / 2)} 0Z`],
  burst: ['Price star', (w, h, o) => star(Math.round(o.n || 20), o.k ?? 0.84, w, h)],
  badge: ['Seal', (w, h, o) => scallop(Math.round(o.n || 18), w, h)],
  flower: ['Flower', (w, h) => scallop(8, w, h, 0.17)],
  heart: ['Heart', (w, h) => scaled('M50 92C20 68 0 50 0 27C0 11 12 0 26 0C36 0 45 5 50 15C55 5 64 0 74 0C88 0 100 11 100 27C100 50 80 68 50 92Z', 100, 92, w, h)],
  drop: ['Drop', (w, h) => scaled('M50 0C62 26 92 52 92 82A42 42 0 0 1 8 82C8 52 38 26 50 0Z', 100, 124, w, h)],
  cloud: ['Cloud', (w, h) => scaled('M26 60A19 19 0 0 1 24 22.500A25 25 0 0 1 70 15A22 22 0 0 1 82 60Z', 104, 62, w, h)],
  speech: ['Speech bubble', (w, h, o) => { const H = h * 0.8, r = Math.min(o.r ?? Math.min(w, H) * 0.22, w / 2, H / 2), x = w * 0.2; return `M${r2(r)} 0H${r2(w - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(w)} ${r2(r)}V${r2(H - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(w - r)} ${r2(H)}H${r2(Math.max(x + h * 0.22, r))}L${r2(x)} ${r2(h)}V${r2(H)}H${r2(Math.min(r, x))}A${r2(Math.min(r, x))} ${r2(r)} 0 0 1 0 ${r2(H - r)}V${r2(r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(r)} 0Z`; }],
  arrow: ['Arrow', (w, h) => { const a = Math.min(h * 0.9, w * 0.6), t = h * 0.27; return poly([[0, t], [w - a, t], [w - a, 0], [w, h / 2], [w - a, h], [w - a, h - t], [0, h - t]]); }],
  chevron: ['Chevron', (w, h) => { const a = Math.min(h * 0.5, w * 0.5); return poly([[0, 0], [w - a, 0], [w, h / 2], [w - a, h], [0, h], [a, h / 2]]); }],
  tag: ['Price tag', (w, h) => { const a = Math.min(h * 0.5, w * 0.35), r = Math.min(w, h) * 0.07; return `${poly([[a, 0], [w, 0], [w, h], [a, h], [0, h / 2]])}${ell(a * 0.75, h / 2 - r, 2 * r, 2 * r)}`; }, 'evenodd'],
  ribbon: ['Ribbon', (w, h) => { const a = Math.min(h * 0.45, w * 0.14); return poly([[0, 0], [w, 0], [w - a, h / 2], [w, h], [0, h], [a, h / 2]]); }],
  flag: ['Pennant', (w, h) => { const a = Math.min(w * 0.5, h * 0.2); return poly([[0, 0], [w, 0], [w, h], [w / 2, h - a], [0, h]]); }],
  ticket: ['Ticket', (w, h) => { const r = Math.min(w, h) * 0.14; return `M0 0H${r2(w)}V${r2(h / 2 - r)}A${r2(r)} ${r2(r)} 0 0 0 ${r2(w)} ${r2(h / 2 + r)}V${r2(h)}H0V${r2(h / 2 + r)}A${r2(r)} ${r2(r)} 0 0 0 0 ${r2(h / 2 - r)}Z`; }],
  label: ['Label', (w, h) => { const r = Math.min(w, h) * 0.16; return `M${r2(r)} 0H${r2(w - r)}A${r2(r)} ${r2(r)} 0 0 0 ${r2(w)} ${r2(r)}V${r2(h - r)}A${r2(r)} ${r2(r)} 0 0 0 ${r2(w - r)} ${r2(h)}H${r2(r)}A${r2(r)} ${r2(r)} 0 0 0 0 ${r2(h - r)}V${r2(r)}A${r2(r)} ${r2(r)} 0 0 0 ${r2(r)} 0Z`; }],
  blob1: ['Blob', blob([1, 0.86, 1.02, 0.8, 0.98, 0.78])],
  blob2: ['Soft blob', blob([0.8, 1.05, 0.9, 1.1, 0.75])],
  blob3: ['Long blob', blob([1, 0.7, 0.95, 1.1, 0.72, 1, 0.85])],
  brush: ['Brush stroke', (w, h) => scaled('M3 22C20 12 44 10 70 9C110 6 160 4 197 3C203 5 196 10 205 12C199 17 206 20 200 24C204 29 195 31 198 36C190 40 196 44 186 47C150 50 120 47 84 51C60 53 36 52 12 54C4 53 12 47 4 45C9 41 -1 38 3 34C0 30 8 27 3 22Z', 206, 56, w, h)],
  wave: ['Wave', (w, h) => `M0 ${r2(h * 0.35)}C${r2(w * 0.18)} ${r2(-h * 0.1)} ${r2(w * 0.32)} ${r2(-h * 0.1)} ${r2(w * 0.5)} ${r2(h * 0.3)}S${r2(w * 0.84)} ${r2(h * 0.72)} ${r2(w)} ${r2(h * 0.25)}V${r2(h)}H0Z`],
};

/** Path data of a shape object or of a picture's cut. Custom outlines (icons, signatures) carry their own data in o.d and o.vb. */
export function shapePath(id, w, h, o = {}) {
  if (o.d && id === 'path') return scaled(o.d, o.vb[0], o.vb[1], w, h);
  return (SHAPES[id] || SHAPES.rect)[1](Math.max(w, 0.01), Math.max(h, 0.01), o);
}
export const shapeRule = id => SHAPES[id]?.[2] || 'nonzero';
