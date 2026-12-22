// text.js
// Text measuring and line breaking. The canvas, the SVG, the PNG and the PDF all use the
// lines computed here, so every output breaks text at the same place.

export const FAMILY = 'Inter';
export const STACK = `Inter, "Helvetica Neue", Arial, sans-serif`;
export const LINE = 1.3;
/** Distance from the top of a line box to its baseline, in font sizes. */
export const BASE = 1.014;

const ctx = document.createElement('canvas').getContext('2d');
export const cssFont = (size, bold, italic) => `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${size}px ${STACK}`;

let cache = new Map();
export function measure(str, size, bold, italic) {
  const key = `${size}|${bold ? 1 : 0}${italic ? 1 : 0}|${str}`;
  let w = cache.get(key);
  if (w === undefined) {
    if (cache.size > 20000) cache = new Map();
    ctx.font = cssFont(size, bold, italic);
    w = ctx.measureText(str).width;
    cache.set(key, w);
  }
  return w;
}

export const loadFonts = async () => {
  await Promise.all(['400 16px Inter', '700 16px Inter', 'italic 400 16px Inter', 'italic 700 16px Inter'].map(f => document.fonts.load(f)));
  cache = new Map();
};

/** Break one paragraph into lines no wider than max. Long words are split. */
function wrap(par, max, size, bold, italic) {
  const w = s => measure(s, size, bold, italic);
  if (w(par) <= max) return [par];
  const out = [];
  let line = '';
  for (const word of par.split(/(?<=[\s\-/])/)) {
    if (w((line + word).trimEnd()) <= max) { line += word; continue; }
    if (line.trim()) { out.push(line.trimEnd()); line = ''; }
    if (w(word.trimEnd()) <= max) { line = word; continue; }
    for (const ch of word) {
      if (line && w(line + ch) > max) { out.push(line); line = ''; }
      line += ch;
    }
  }
  if (line.trim() || !out.length) out.push(line.trimEnd());
  return out;
}

/**
 * Lays text out in a column of the given width.
 * With `card`, the first paragraph is a bold title and the rest is smaller.
 * Returns { lines: [{ s, size, bold, italic, w, y, soft }], w, h }, y being the baseline.
 */
export function layoutText(text, { size, bold, italic, card }, max = Infinity) {
  const lines = [];
  let y = 0, width = 0;
  String(text || '').split('\n').forEach((par, i) => {
    const sub = card && i > 0;
    const fs = sub ? Math.round(size * 0.86 * 10) / 10 : size;
    const b = card ? i === 0 : bold;
    if (sub && i === 1) y += size * 0.12;
    for (const s of wrap(par, Math.max(max, size), fs, b, italic)) {
      const w = measure(s, fs, b, italic);
      lines.push({ s, size: fs, bold: b, italic, w, y: y + fs * BASE, soft: sub });
      width = Math.max(width, w);
      y += fs * LINE;
    }
  });
  return { lines, w: width, h: y };
}
