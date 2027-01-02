// draw.js
// Small helpers for the drawings in art.js and scenes.js. Each returns a drawing step of render.js.

import { mix } from './paint.js';
import { smooth } from './shapes.js';

const r1 = n => Math.round(n * 10) / 10;
export const P = (d, fill, o) => ({ k: 'p', d, fill, ...o });
export const S = (d, stroke, sw, o) => ({ k: 'p', d, stroke, sw, cap: 'round', join: 'round', ...o });
export const E = (cx, cy, rx, ry, fill, o) => P(`M${r1(cx - rx)} ${r1(cy)}a${r1(rx)} ${r1(ry)} 0 1 1 ${r1(2 * rx)} 0a${r1(rx)} ${r1(ry)} 0 1 1 ${r1(-2 * rx)} 0Z`, fill, { box: [cx - rx, cy - ry, 2 * rx, 2 * ry], ...o });
export const C = (cx, cy, r, fill, o) => E(cx, cy, r, r, fill, o);
export const ringD = (cx, cy, r) => `M${r1(cx - r)} ${r1(cy)}a${r1(r)} ${r1(r)} 0 1 1 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 1 ${r1(-2 * r)} 0Z`;
export function R(x, y, w, h, fill, r = 0, o) {
  r = Math.min(r, w / 2, h / 2);
  const d = r ? `M${r1(x + r)} ${r1(y)}h${r1(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${r1(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${r1(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${r1(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z` : `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`;
  return P(d, fill, { box: [x, y, w, h], ...o });
}
export const pts = a => a.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join('');
export const poly = (a, fill, o) => P(`${pts(a)}Z`, fill, o);
export const soft = (a, fill, o) => P(smooth(a), fill, o);
export const curve = a => smooth(a, false);
export const G = (kids, o) => ({ k: 'g', kids: kids.flat(Infinity).filter(Boolean), ...o });
/** Moved to (x, y), turned by a degrees, scaled by s (and sy). */
export const at = (x, y, a, s, kids, sy = s) => { const t = a * Math.PI / 180, c = Math.cos(t), n = Math.sin(t); return G([kids], { m: [c * s, n * s, -n * sy, c * sy, x, y] }); };
export const clip = (d, kids, o) => G([kids], { clip: d, ...o });
export const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
export const around = (n, fn) => times(n, i => fn(i * 2 * Math.PI / n, i));
/** Repeatable random numbers, so a drawing looks the same every time. */
export function rnd(seed) { let s = seed * 2654435761 % 4294967296; return (a = 1, b = 0) => { s = (s * 1664525 + 1013904223) % 4294967296; return b + (a - b) * (s / 4294967296); }; }
export const dark = (c, f = 0.2) => mix(c, '#0b1020', f);
export const light = (c, f = 0.3) => mix(c, '#ffffff', f);
export { mix };
