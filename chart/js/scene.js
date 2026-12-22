// scene.js
// A picture as a flat list of shapes, and the ways to show it: SVG text and canvas. (PDF is in export.js.)
// Items: rect (corner radii tl tr br bl), path, circle, text (its words in .txt). An item can carry
//   tip   { t: heading, r: [[label, value, colour?]…] }   shown on hover
//   s     name of its series, so the legend can highlight it
//   hit   true for invisible helpers that only react to the pointer

let ctx = null;
const widths = new Map();
/** Width of a text in Inter, measured once. */
export function textWidth(s, size, bold = false) {
  const k = (bold ? 'b' : 'r') + s;
  let w = widths.get(k);
  if (w === undefined) {
    ctx ||= document.createElement('canvas').getContext('2d');
    ctx.font = `${bold ? 700 : 400} 100px ${FONT}`;
    w = ctx.measureText(s).width / 100;
    if (widths.size > 20000) widths.clear();
    widths.set(k, w);
  }
  return w * size;
}
export const FONT = '"Chart Inter", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
export const resetWidths = () => widths.clear();

export function fit(s, size, max, bold = false) {
  s = String(s);
  if (textWidth(s, size, bold) <= max) return s;
  const ch = [...s];
  let lo = 0, hi = ch.length;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (textWidth(`${ch.slice(0, m).join('').trimEnd()}…`, size, bold) <= max) lo = m; else hi = m - 1; }
  return lo ? `${ch.slice(0, lo).join('').trimEnd()}…` : '';
}
export function wrap(s, size, max, lines = 2, bold = false) {
  const out = []; let cur = '';
  const words = String(s).split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (!cur || textWidth(next, size, bold) <= max) { cur = next; continue; }
    if (out.length === lines - 1) { cur = [cur, ...words.slice(i)].join(' '); break; }
    out.push(cur); cur = words[i];
  }
  if (cur) out.push(cur);
  return out.map(l => fit(l, size, max, bold));
}

const f = n => (Math.round(n * 100) / 100).toString();
export class Scene {
  constructor(w, h) { this.w = w; this.h = h; this.items = []; this.notes = []; }
  add(o) { this.items.push(o); return o; }
  rect(x, y, w, h, fill, o = {}) { if (!(w > 0 && h > 0)) return null; return this.add({ k: 'rect', x, y, w, h, fill, ...o }); }
  path(d, o) { return this.add({ k: 'path', d, ...o }); }
  line(x1, y1, x2, y2, stroke, sw = 1, o = {}) { return this.add({ k: 'path', d: `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`, stroke, sw, ...o }); }
  circle(x, y, r, fill, o = {}) { return this.add({ k: 'circle', x, y, r, fill, ...o }); }
  text(s, x, y, size, fill, o = {}) { s = String(s ?? ''); if (!s) return null; return this.add({ k: 'text', txt: s, x, y, size, fill, a: 'start', ...o }); }
}
export const poly = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('');
/** A soft curve through all points that never overshoots (monotone in x). */
export function curve(pts) {
  const n = pts.length;
  if (n < 3) return poly(pts);
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${f(pts[i][0] + h)} ${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)} ${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])} ${f(pts[i + 1][1])}`; }
  return d;
}
/** Rectangle with its own radius per corner, as a path. */
export function rectPath(x, y, w, h, r) {
  const m = Math.min(w, h) / 2, [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map(v => Math.min(v, Array.isArray(r) ? Math.min(w, h) : m));
  const arc = (q, ex, ey) => (q ? `A${f(q)} ${f(q)} 0 0 1 ${f(ex)} ${f(ey)}` : '');
  return `M${f(x + a)} ${f(y)}H${f(x + w - b)}${arc(b, x + w, y + b)}V${f(y + h - c)}${arc(c, x + w - c, y + h)}H${f(x + d)}${arc(d, x, y + h - d)}V${f(y + a)}${arc(a, x + a, y)}Z`;
}
export function ringPath(cx, cy, r0, r1, a0, a1) {
  if (a1 - a0 > Math.PI * 2 - 1e-6) { const m = (a0 + a1) / 2; return ringPath(cx, cy, r0, r1, a0, m) + ringPath(cx, cy, r0, r1, m, a1 - 1e-9); }
  const p = (r, a) => `${f(cx + r * Math.sin(a))} ${f(cy - r * Math.cos(a))}`, big = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r1, a0)}A${f(r1)} ${f(r1)} 0 ${big} 1 ${p(r1, a1)}L${r0 ? `${p(r0, a1)}A${f(r0)} ${f(r0)} 0 ${big} 0 ${p(r0, a0)}` : `${f(cx)} ${f(cy)}`}Z`;
}

const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { esc };

/** SVG text. live adds what hovering needs; css can embed the font; label describes the picture to screen readers. */
export function toSVG(sc, { live = false, css = '', label = '', fluid = false } = {}) {
  const out = [];
  for (const it of sc.items) {
    if (it.hit && !live) continue;
    let a = '';
    if (it.fill !== undefined || it.k !== 'path') a += ` fill="${it.fill || 'none'}"`; else a += ' fill="none"';
    if (it.stroke) a += ` stroke="${it.stroke}" stroke-width="${it.sw ?? 1}"${it.cap ? ` stroke-linecap="${it.cap}"` : ''}${it.join ? ` stroke-linejoin="${it.join}"` : ''}${it.dash ? ` stroke-dasharray="${it.dash}"` : ''}`;
    if (it.op !== undefined && it.op !== 1) a += ` opacity="${it.op}"`;
    if (it.even) a += ' fill-rule="evenodd"';
    if (live) {
      if (it.tip) a += ` data-tip="${esc(JSON.stringify(it.tip))}"`;
      if (it.cross) a += ` data-cross="${it.cross.map(f).join(' ')}"`;
      if (it.s !== undefined) a += ` data-s="${esc(it.s)}"`;
      if (it.leg) a += ` data-leg="${esc(it.leg)}"`;
      if (it.edit) a += ` data-edit="${it.edit}"`;
      if (it.hit) a += ' pointer-events="all"';
    }
    if (it.k === 'rect') out.push(it.r ? `<path d="${rectPath(it.x, it.y, it.w, it.h, it.r)}"${a}/>` : `<rect x="${f(it.x)}" y="${f(it.y)}" width="${f(it.w)}" height="${f(it.h)}"${a}/>`);
    else if (it.k === 'circle') out.push(`<circle cx="${f(it.x)}" cy="${f(it.y)}" r="${f(it.r)}"${a}/>`);
    else if (it.k === 'path') out.push(`<path d="${it.d}"${a}/>`);
    else out.push(`<text x="${f(it.x)}" y="${f(it.y)}" font-size="${f(it.size)}"${it.b ? ' font-weight="700"' : ''}${it.a !== 'start' ? ` text-anchor="${it.a}"` : ''}${it.rot ? ` transform="rotate(${f(it.rot)} ${f(it.x)} ${f(it.y)})"` : ''}${a}>${esc(it.txt)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(sc.w)} ${f(sc.h)}"${fluid ? '' : ` width="${f(sc.w)}" height="${f(sc.h)}"`} font-family="${esc(FONT)}" role="img"${label ? ` aria-label="${esc(label)}"` : ''}>${css ? `<style>${css}</style>` : ''}${label ? `<title>${esc(label)}</title>` : ''}${out.join('')}</svg>`;
}

/** Draws onto a canvas context that is already scaled. */
export function toCanvas(sc, c) {
  for (const it of sc.items) {
    if (it.hit) continue;
    c.save();
    c.globalAlpha = it.op ?? 1;
    if (it.k === 'text') {
      c.font = `${it.b ? 700 : 400} ${it.size}px ${FONT}`;
      c.textAlign = { start: 'left', middle: 'center', end: 'right' }[it.a]; c.textBaseline = 'alphabetic'; c.fillStyle = it.fill;
      c.translate(it.x, it.y); if (it.rot) c.rotate(it.rot * Math.PI / 180);
      c.fillText(it.txt, 0, 0);
    } else {
      const p = new Path2D(it.k === 'rect' ? rectPath(it.x, it.y, it.w, it.h, it.r || 0) : it.k === 'path' ? it.d : undefined);
      if (it.k === 'circle') p.arc(it.x, it.y, it.r, 0, Math.PI * 2);
      if (it.fill && it.fill !== 'none') { c.fillStyle = it.fill; c.fill(p, it.even ? 'evenodd' : 'nonzero'); }
      if (it.stroke) { c.strokeStyle = it.stroke; c.lineWidth = it.sw ?? 1; c.lineCap = it.cap || 'butt'; c.lineJoin = it.join || 'miter'; if (it.dash) c.setLineDash(String(it.dash).split(/[ ,]+/).map(Number)); c.stroke(p); }
    }
    c.restore();
  }
}
