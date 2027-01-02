// paint.js
// Colours and gradients. The colours in a gradient may be see-through (#rrggbbaa). A paint is null, '#rrggbb' or { t: 'linear' | 'radial', a: degrees, s: [[position, colour], …] }.

export const hexOk = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
/** Colour in a gradient: may end with two digits for how solid it is. */
export const stopOk = c => typeof c === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c);
export const solid = c => (c.length > 7 ? parseInt(c.slice(7), 16) / 255 : 1);
export const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export const hex = a => `#${a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, f) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * f)); };
export const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const first = p => (!p ? null : typeof p === 'string' ? p : p.s[0][1].slice(0, 7));
export const linear = (a, ...colors) => ({ t: 'linear', a, s: colors.map((c, i) => [i / (colors.length - 1 || 1), c]) });
export const radial = (...colors) => ({ t: 'radial', a: 0, s: colors.map((c, i) => [i / (colors.length - 1 || 1), c]) });
export const cssPaint = p => (!p ? 'transparent' : typeof p === 'string' ? p : `${p.t}-gradient(${p.t === 'linear' ? `${p.a + 90}deg` : 'circle'}, ${p.s.map(([o, c]) => `${c} ${Math.round(o * 100)}%`).join(', ')})`);

/** Where a gradient starts and ends inside the box [x, y, w, h]. */
export function gradientLine(p, [x, y, w, h]) {
  const cx = x + w / 2, cy = y + h / 2;
  if (p.t === 'radial') return { cx, cy, r: Math.hypot(w, h) / 2 };
  const a = (p.a || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), L = (Math.abs(w * c) + Math.abs(h * s)) / 2;
  return { x1: cx - c * L, y1: cy - s * L, x2: cx + c * L, y2: cy + s * L };
}
/** The same paint with every colour sent through fn. */
export const mapPaint = (p, fn) => (!p ? p : typeof p === 'string' ? fn(p) : { ...p, s: p.s.map(([o, c]) => [o, fn(c.slice(0, 7)) + c.slice(7)]) });

/** Visits every colour of an object (fill, stroke, drawing colours …) and replaces it with fn(colour). */
export function mapColors(o, fn) {
  for (const k of ['fill', 'stroke', 'bg']) if (o[k]) o[k] = mapPaint(o[k], fn);
  if (o.cols) o.cols = o.cols.map(c => mapPaint(c, fn));
  if (o.shadow) o.shadow.c = fn(o.shadow.c);
  if (o.adj?.duo) o.adj.duo = o.adj.duo.map(fn);
}
