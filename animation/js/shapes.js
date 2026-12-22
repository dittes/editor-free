// shapes.js
// Vector shapes as path data around (0, 0), sized w × h.

const r = n => Math.round(n * 100) / 100;
const poly = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${r(p[0])} ${r(p[1])}`).join('') + 'Z';
const ring = (n, w, h, inner = 1, rot = -90) => Array.from({ length: inner === 1 ? n : n * 2 }, (_, i) => { const a = (rot + i * 360 / (inner === 1 ? n : n * 2)) * Math.PI / 180, q = i % 2 && inner !== 1 ? inner : 1; return [Math.cos(a) * w / 2 * q, Math.sin(a) * h / 2 * q]; });
const box = (w, h, d, vw = 100, vh = 100) => d.replace(/([MLCQZ])([^MLCQZ]*)/g, (_, c, n) => c + n.trim().split(/[\s,]+/).filter(Boolean).map((v, i) => r((i % 2 ? +v / vh - 0.5 : +v / vw - 0.5) * (i % 2 ? h : w))).join(' '));

export const SHAPES = {
  rect: { name: 'Rectangle', d: (w, h, rad = 0) => { const q = Math.min(rad, w / 2, h / 2), x = w / 2, y = h / 2; return q ? `M${r(-x + q)} ${r(-y)}H${r(x - q)}A${r(q)} ${r(q)} 0 0 1 ${r(x)} ${r(-y + q)}V${r(y - q)}A${r(q)} ${r(q)} 0 0 1 ${r(x - q)} ${r(y)}H${r(-x + q)}A${r(q)} ${r(q)} 0 0 1 ${r(-x)} ${r(y - q)}V${r(-y + q)}A${r(q)} ${r(q)} 0 0 1 ${r(-x + q)} ${r(-y)}Z` : poly([[-x, -y], [x, -y], [x, y], [-x, y]]); } },
  ellipse: { name: 'Ellipse', d: (w, h) => `M0 ${r(-h / 2)}A${r(w / 2)} ${r(h / 2)} 0 0 1 0 ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 0 1 0 ${r(-h / 2)}Z` },
  triangle: { name: 'Triangle', d: (w, h) => poly([[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) },
  diamond: { name: 'Diamond', d: (w, h) => poly(ring(4, w, h)) },
  hexagon: { name: 'Hexagon', d: (w, h) => poly(ring(6, w, h)) },
  star: { name: 'Star', d: (w, h) => poly(ring(5, w, h, 0.45)) },
  sparkle: { name: 'Sparkle', d: (w, h) => box(w, h, 'M50 0C54 32 68 46 100 50C68 54 54 68 50 100C46 68 32 54 0 50C32 46 46 32 50 0Z') },
  burst: { name: 'Burst', d: (w, h) => poly(ring(16, w, h, 0.82)) },
  heart: { name: 'Heart', d: (w, h) => box(w, h, 'M50 96C50 96 0 64 0 29C0 11 13 2 26 2C37 2 46 9 50 17C54 9 63 2 74 2C87 2 100 11 100 29C100 64 50 96 50 96Z') },
  cloud: { name: 'Cloud', d: (w, h) => box(w, h, 'M26 92C11 92 0 80 0 65C0 51 10 40 23 39C24 19 38 6 55 6C70 6 82 17 85 32C94 35 100 47 100 61C100 79 90 92 77 92Z') },
  bubble: { name: 'Speech bubble', d: (w, h) => box(w, h, 'M14 0L86 0C94 0 100 6 100 16L100 62C100 72 94 78 86 78L42 78L20 100L22 78L14 78C6 78 0 72 0 62L0 16C0 6 6 0 14 0Z') },
  arrowRight: { name: 'Arrow', d: (w, h) => box(w, h, 'M0 32L58 32L58 4L100 50L58 96L58 68L0 68Z') },
  check: { name: 'Tick', d: (w, h) => box(w, h, 'M0 56L16 40L38 62L84 12L100 28L38 92Z') },
  line: { name: 'Line', open: true, d: w => `M${r(-w / 2)} 0H${r(w / 2)}` },
  wave: { name: 'Wave', open: true, d: (w, h) => box(w, h, 'M0 50C8 0 17 0 25 50C33 100 42 100 50 50C58 0 67 0 75 50C83 100 92 100 100 50') },
  scribble: { name: 'Underline', open: true, d: (w, h) => box(w, h, 'M0 40C30 10 70 0 100 14C70 20 34 40 14 74C40 54 66 46 90 62') },
  circle: { name: 'Hand-drawn circle', open: true, d: (w, h) => box(w, h, 'M62 6C30 -4 2 18 1 50C0 82 28 98 56 97C84 96 101 74 99 46C97 18 70 0 40 9') },
};

/** Path data of a shape layer, centred on its own middle. */
export function shapePath(l) {
  if (l.shape === 'symbol') return { d: l.d, sx: l.w / 256, sy: l.h / 256, box: 256 };
  return { d: (SHAPES[l.shape] || SHAPES.rect).d(l.w, l.h, l.radius || 0), sx: 1, sy: 1, box: 0 };
}

const lengths = new Map();
let probe = null;
export function pathLength(d) {
  if (lengths.has(d)) return lengths.get(d);
  probe ||= document.createElementNS('http://www.w3.org/2000/svg', 'path');
  probe.setAttribute('d', d);
  const n = probe.getTotalLength();
  if (lengths.size > 400) lengths.clear();
  lengths.set(d, n);
  return n;
}
