// text.js
// Bundled fonts and text layout for the canvas.

import { fontUrl } from './lib.js';
import { emit } from './store.js';

// SIL Open Font License; all cover Czech and Polish.
export const FONTS = [
  ['Poppins', [['Poppins-Regular.woff2', 400], ['Poppins-Bold.woff2', 700]]], ['Archivo Black', [['ArchivoBlack-Regular.woff2', 400]]], ['Bebas Neue', [['BebasNeue-Regular.woff2', 400]]],
  ['Righteous', [['Righteous-Regular.woff2', 400]]], ['Bungee', [['Bungee-Regular.woff2', 400]]], ['Lobster', [['Lobster-Regular.woff2', 400]]], ['Pacifico', [['Pacifico-Regular.woff2', 400]]],
  ['Abril Fatface', [['AbrilFatface-Regular.woff2', 400]]], ['DM Serif Display', [['DMSerifDisplay-Regular.woff2', 400]]], ['Space Mono', [['SpaceMono-Bold.woff2', 400]]],
];
export const SYSTEM_FONTS = [['system-ui, sans-serif', 'System font'], ['Georgia, serif', 'Georgia'], ['Impact, "Arial Narrow Bold", sans-serif', 'Impact'], ['"Comic Sans MS", "Comic Neue", cursive', 'Comic Sans']];

const ready = new Map();
/** Loads a bundled font once. Text drawn before that is laid out again afterwards. */
export function ensureFont(family) {
  const def = FONTS.find(f => f[0] === family);
  if (!def) return Promise.resolve();
  if (!ready.has(family)) {
    ready.set(family, Promise.all(def[1].map(async ([file, weight]) => {
      const face = new FontFace(family, `url("${fontUrl(file)}")`, def[1].length > 1 ? { weight: String(weight) } : {});
      await face.load();
      document.fonts.add(face);
    })).then(() => { layouts.clear(); emit('fonts'); }, err => { ready.delete(family); console.info('font', err.message); }));
  }
  return ready.get(family);
}
export const ensureFonts = doc => Promise.all(doc.s.layers.filter(l => l.type === 'text').map(l => ensureFont(l.font)));

const split = (() => { const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null; return s => (seg ? [...seg.segment(s)].map(x => x.segment) : [...s]); })();
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
export const cssFont = l => `${l.italic ? 'italic ' : ''}${l.bold ? 700 : 400} ${l.size}px ${FONTS.some(f => f[0] === l.font) ? `"${l.font}", sans-serif` : l.font}, ${EMOJI}`;

const measure = document.createElement('canvas').getContext('2d');
const layouts = new Map();
/** Lines and letters relative to the middle of the text block. */
export function layoutText(l) {
  const key = [l.text, l.font, l.size, l.bold, l.italic, l.align, l.lh, l.spacing, !!l.box, l.box?.pad].join('\u0001');
  let out = layouts.get(key);
  if (out) return out;
  measure.font = cssFont(l);
  const step = l.size * (l.lh || 1.2), gap = (l.spacing || 0) * l.size / 100;
  const m = measure.measureText('Hg'), asc = m.fontBoundingBoxAscent || l.size * 0.9, desc = m.fontBoundingBoxDescent || l.size * 0.25;
  const lines = l.text.split('\n').map(text => {
    const chars = split(text), xs = [];
    let run = '';
    chars.forEach((c, i) => { xs.push(measure.measureText(run).width + gap * i); run += c; });
    return { text, chars, xs, w: Math.max(0, measure.measureText(text).width + gap * Math.max(0, chars.length - 1)) };
  });
  const w = Math.max(l.size * 0.2, ...lines.map(q => q.w)), h = step * lines.length, pad = l.box ? l.box.pad ?? l.size * 0.35 : 0;
  let n = 0;
  lines.forEach((q, i) => {
    q.x = l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 - q.w : -q.w / 2;
    q.y = -h / 2 + step * i + step / 2 + (asc - desc) / 2;
    q.widths = q.xs.map((x, k) => (q.xs[k + 1] ?? q.w + gap) - x - gap);
    q.first = n;
    n += q.chars.length;
  });
  out = { w: w + pad * 2, h: h + pad * 1.2, lines, count: n, gap };
  if (layouts.size > 300) layouts.clear();
  layouts.set(key, out);
  return out;
}
