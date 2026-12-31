// vectorize.js
// Turns a picture (PNG, JPG, a scanned sketch…) into coloured shapes: reduces it
// to a few colours, cleans the seams between them and traces each colour area.

import { traceMask } from '../../shared/trace.js';
import { pathFromAbsolute } from './objects.js';
import { toCommands } from './shapes.js';
import { uid } from './doc.js';

const SIDE = 1200;
const NONE = 255;

/** Pixels of a picture at a size that traces well. */
export async function readPicture(file) {
  const bmp = await createImageBitmap(file);
  // Small pictures are enlarged smoothly first, which hides their pixel steps.
  const k = Math.min(SIDE / Math.max(bmp.width, bmp.height), 4);
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  const out = { w, h, width: bmp.width, height: bmp.height, px: ctx.getImageData(0, 0, w, h).data };
  bmp.close();
  return out;
}

const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i));
/** OKLab, where distances match what the eye sees. */
function lab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** The n colours that describe the picture best: [{ lab, rgb }]. Only flat areas count, not the soft edges. */
function palette({ px, w, h }, n) {
  const bins = new Map();
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 90000)));
  for (let y = 1; y < h - 1; y += step) for (let x = 1; x < w - 1; x += step) {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 128) continue;
    const flat = [4, w * 4].every(o => Math.abs(px[i - o] - px[i + o]) + Math.abs(px[i + 1 - o] - px[i + 1 + o]) + Math.abs(px[i + 2 - o] - px[i + 2 + o]) < 24);
    const k = (px[i] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i + 2] >> 3;
    const b = bins.get(k) || { r: 0, g: 0, b: 0, n: 0, c: 0 };
    b.r += px[i]; b.g += px[i + 1]; b.b += px[i + 2]; b.c++; b.n += flat ? 1 : 0.04;
    bins.set(k, b);
  }
  const pts = [...bins.values()].map(b => { const rgb = [b.r / b.c, b.g / b.c, b.b / b.c].map(Math.round); return { rgb, lab: lab(...rgb), n: b.n }; });
  if (!pts.length) return [];
  // Start with the most common colour, then always the one that is worst served so far
  const cs = [pts.reduce((a, b) => (b.n > a.n ? b : a))];
  while (cs.length < n) {
    let best = null, score = 4e-4;
    for (const p of pts) { const s = Math.min(...cs.map(c => dist(c.lab, p.lab))) * Math.min(1, Math.sqrt(p.n / 60)); if (s > score) { score = s; best = p; } }
    if (!best) break;
    cs.push(best);
  }
  let out = cs.map(c => ({ lab: c.lab, rgb: c.rgb }));
  for (let it = 0; it < 12; it++) {
    const sum = out.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (const p of pts) {
      let b = 0, bd = Infinity;
      out.forEach((c, i) => { const d = dist(c.lab, p.lab); if (d < bd) { bd = d; b = i; } });
      const s = sum[b];
      for (let j = 0; j < 3; j++) { s[j] += p.lab[j] * p.n; s[j + 3] += p.rgb[j] * p.n; }
      s[6] += p.n;
    }
    out = out.map((c, i) => (sum[i][6] ? { lab: sum[i].slice(0, 3).map(v => v / sum[i][6]), rgb: sum[i].slice(3, 6).map(v => Math.round(v / sum[i][6])) } : c));
  }
  return out;
}

/** Nearest palette entry per pixel, with the blurred seam between two colours given to one of them. */
function label({ px, w, h }, cs) {
  const L = new Uint8Array(w * h), cache = new Map();
  for (let i = 0; i < L.length; i++) {
    const o = i * 4;
    if (px[o + 3] < 128) { L[i] = NONE; continue; }
    const k = (px[o] >> 2) << 12 | (px[o + 1] >> 2) << 6 | px[o + 2] >> 2;
    let b = cache.get(k);
    if (b === undefined) { const q = lab(px[o], px[o + 1], px[o + 2]); let bd = Infinity; cs.forEach((c, j) => { const d = dist(c.lab, q); if (d < bd) { bd = d; b = j; } }); cache.set(k, b); }
    L[i] = b;
  }
  if (cs.length < 3) return L;
  // A pixel is solid when it sits inside an area of its own colour; thin in-between bands are not.
  const R = 2, solid = new Uint8Array(L.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = L[i];
    solid[i] = v === L[i - 1] && v === L[i + 1] && v === L[i - w] && v === L[i + w] && v === L[i - w - 1] && v === L[i - w + 1] && v === L[i + w - 1] && v === L[i + w + 1] ? 1 : 0;
  }
  const out = L.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (solid[i] || L[i] === NONE) continue;
    const near = new Set();
    let own = false;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = Y * w + X;
      if (solid[j]) { if (L[j] === L[i]) own = true; near.add(L[j]); }
    }
    if (own || near.size < 2) continue;    // a real thin line has one colour around it
    const q = cs[L[i]].lab;
    let b = L[i], bd = Infinity;
    for (const c of near) { if (c === NONE) continue; const d = dist(cs[c].lab, q); if (d < bd) { bd = d; b = c; } }
    out[i] = b;
  }
  return out;
}

const hex = rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');

function blur(m, w, h) {
  const pass = (src, step, len, lines, lineStep) => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) for (let k = 0, i = l * lineStep; k < len; k++, i += step) {
      const a = k ? src[i - step] : src[i], b = k < len - 1 ? src[i + step] : src[i];
      out[i] = (a + 2 * src[i] + b) >> 2;
    }
    return out;
  };
  return pass(pass(m, 1, w, h, w), w, h, w, 1);
}

/**
 * Trace a picture. colors 2–16, detail 0–1, removeBackground leaves out the colour around the edge.
 * Returns { width, height, shapes: [{ fill, contours }] } in the picture's own pixels, lowest first.
 */
export function tracePicture(pic, { colors = 6, detail = 0.6, removeBackground = true } = {}) {
  const { w, h } = pic;
  let cs = palette(pic, colors);
  if (!cs.length) return { width: pic.width, height: pic.height, shapes: [] };
  let L = label(pic, cs);
  // Colours that only occur in the soft or noisy seams of a photo or JPG are no colours of the logo
  const inner = new Array(cs.length).fill(0), all = new Array(cs.length).fill(0);
  for (let i = w; i < L.length - w; i++) { const v = L[i]; if (v === NONE) continue; all[v]++; if (L[i - 3] === v && L[i + 3] === v && L[i - 3 * w] === v && L[i + 3 * w] === v) inner[v]++; }
  const keep = cs.filter((_, i) => inner[i] > all[i] * 0.2);
  if (keep.length && keep.length < cs.length) { cs = keep; L = label(pic, cs); }
  const count = new Array(cs.length).fill(0), rim = new Array(cs.length).fill(0);
  for (const v of L) if (v !== NONE) count[v]++;
  let clear = 0;
  const edge = i => { if (L[i] === NONE) clear++; else rim[L[i]]++; };
  for (let x = 0; x < w; x++) { edge(x); edge((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { edge(y * w); edge(y * w + w - 1); }
  const bg = rim.indexOf(Math.max(...rim));
  const drop = removeBackground && clear < rim[bg] ? bg : -1;
  // Every area also runs underneath the smaller ones above it, so no gaps show between neighbours.
  const order = cs.map((_, i) => i).filter(i => count[i]).sort((a, b) => (b === bg) - (a === bg) || count[b] - count[a]);
  const rank = new Array(cs.length); order.forEach((c, i) => { rank[c] = i; });
  const k = pic.width / w, minArea = Math.max(10, w * h * (1 - detail) * 0.0003);
  const shapes = [];
  order.forEach((c, level) => {
    if (c === drop) return;
    let m = new Uint8Array(L.length);
    for (let i = 0; i < m.length; i++) m[i] = L[i] !== NONE && rank[L[i]] >= level ? 255 : 0;
    m = blur(blur(m, w, h), w, h);
    const X = x => (x === null ? null : x * k), Y = y => (y === null ? null : (h - y) * k);
    const contours = traceMask(m, w, h, { error: 2.4 - detail * 1.9, minArea })
      .map(q => ({ closed: true, n: q.n.map(p => ({ x: X(p.x), y: Y(p.y), ix: X(p.ix), iy: Y(p.iy), ox: X(p.ox), oy: Y(p.oy) })) }));
    if (contours.length) shapes.push({ fill: hex(cs[c].rgb), contours });
  });
  return { width: pic.width, height: pic.height, shapes };
}

/** Scene objects for a traced picture, scaled into the box (artboard px). */
export function shapesToObjects(res, b, W, H) {
  const k = Math.min(b.w / res.width, b.h / res.height), ox = b.x + (b.w - res.width * k) / 2, oy = b.y + (b.h - res.height * k) / 2;
  const f = (v, o) => (v === null ? null : v * k + o);
  return res.shapes.map(s => ({
    id: uid(), type: 'path', fill: s.fill, stroke: null,
    ...pathFromAbsolute(toCommands(s.contours.map(c => ({ ...c, n: c.n.map(p => ({ x: f(p.x, ox), y: f(p.y, oy), ix: f(p.ix, ox), iy: f(p.iy, oy), ox: f(p.ox, ox), oy: f(p.oy, oy) })) }))), W, H),
  }));
}
