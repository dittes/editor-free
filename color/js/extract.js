// extract.js
// Colours from pictures: decoding, sampling a spot and finding the main colours
// (weighted k-means in OKLab, then a choice by mood). Everything runs on this device.

import { rgbToHex, rgbToOklab, hexToRgb, clamp } from './color.js';

const MAX_SIDE = 1600;

/** Reads an image file and returns { name, dataUrl, w, h, pixels }. Large pictures are scaled to 1600 px. */
export async function loadImage(blob, name = '') {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return fromElement(img, name);
  } finally { URL.revokeObjectURL(url); }
}

function fromElement(img, name) {
  const iw = img.naturalWidth || 1200, ih = img.naturalHeight || 800, k = Math.min(1, MAX_SIDE / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  let clear = false;
  for (let i = 3; i < pixels.data.length && !clear; i += 4 * 7) clear = pixels.data[i] < 250;
  return { name, w, h, pixels, dataUrl: c.toDataURL(clear ? 'image/png' : 'image/jpeg', 0.92) };
}

/** Average colour around a spot given as 0–1 coordinates. size: 1, 5 or 11 pixels square. */
export function sampleAt(img, x, y, size = 5) {
  const { w, h, pixels: { data } } = img, r = (size - 1) / 2;
  const cx = clamp(Math.floor(x * w), 0, w - 1), cy = clamp(Math.floor(y * h), 0, h - 1);
  let R = 0, G = 0, B = 0, A = 0;
  for (let j = Math.max(0, cy - r); j <= Math.min(h - 1, cy + r); j++) {
    for (let i = Math.max(0, cx - r); i <= Math.min(w - 1, cx + r); i++) {
      const o = (j * w + i) * 4, a = data[o + 3];
      R += data[o] * a; G += data[o + 1] * a; B += data[o + 2] * a; A += a;
    }
  }
  return A ? rgbToHex([R / A / 255, G / A / 255, B / A / 255]) : '#FFFFFF';
}

// A thinned-out copy of the picture as OKLab points, kept per image.
const cache = new WeakMap();
function points(img) {
  if (cache.has(img)) return cache.get(img);
  const { w, h, pixels: { data } } = img, step = Math.max(1, Math.sqrt(w * h / 26000));
  const pts = [];
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      const px = Math.floor(x), py = Math.floor(y), o = (py * w + px) * 4;
      if (data[o + 3] < 128) continue;
      const lab = rgbToOklab([data[o] / 255, data[o + 1] / 255, data[o + 2] / 255]);
      pts.push({ lab, x: (px + 0.5) / w, y: (py + 0.5) / h, c: 0 });
    }
  }
  cache.set(img, pts);
  return pts;
}
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function clusters(pts, k) {
  // Farthest-point seeds: the same picture always gives the same palette.
  const mean = [0, 1, 2].map(i => pts.reduce((s, p) => s + p.lab[i], 0) / pts.length);
  const near = pts.map(p => d2(p.lab, mean));
  const cs = [];
  while (cs.length < k) {
    let far = 0;
    for (let i = 1; i < pts.length; i++) if (near[i] > near[far]) far = i;
    if (cs.length && near[far] < 1e-5) break;
    const c = [...pts[far].lab];
    cs.push(c);
    for (let i = 0; i < pts.length; i++) near[i] = cs.length === 1 ? d2(pts[i].lab, c) : Math.min(near[i], d2(pts[i].lab, c));
  }
  let sums = [];
  for (let it = 0; it < 14; it++) {
    sums = cs.map(() => [0, 0, 0, 0]);
    let moved = 0;
    for (const p of pts) {
      let b = 0, bd = Infinity;
      for (let j = 0; j < cs.length; j++) { const d = d2(p.lab, cs[j]); if (d < bd) { bd = d; b = j; } }
      p.c = b;
      const s = sums[b];
      s[0] += p.lab[0]; s[1] += p.lab[1]; s[2] += p.lab[2]; s[3]++;
    }
    cs.forEach((c, j) => { if (sums[j][3]) for (let i = 0; i < 3; i++) { const v = sums[j][i] / sums[j][3]; moved += Math.abs(v - c[i]); c[i] = v; } });
    if (moved < 1e-3) break;
  }
  return cs.map((lab, j) => ({ lab, share: sums[j][3] / pts.length, j })).filter(c => c.share > 0.0004);
}

export const MOODS = [['balanced', 'Balanced'], ['dominant', 'Largest areas'], ['vibrant', 'Vivid'], ['muted', 'Muted'], ['light', 'Light'], ['dark', 'Dark']];
const WEIGH = {
  balanced: (w, L, C) => w ** 0.45 * (0.35 + 4 * C),
  dominant: w => w,
  vibrant: (w, L, C) => w ** 0.2 * C ** 1.6,
  muted: (w, L, C) => w ** 0.4 * Math.exp(-(((C - 0.045) / 0.035) ** 2)),
  light: (w, L) => w ** 0.35 * Math.exp(-(((L - 0.88) / 0.13) ** 2)),
  dark: (w, L) => w ** 0.35 * Math.exp(-(((L - 0.3) / 0.13) ** 2)),
};

/** The main colours of a picture: [{ hex, x, y }], each taken from a real spot in it. */
export function extract(img, count = 5, mood = 'balanced', size = 5) {
  const pts = points(img);
  if (!pts.length) return [];
  const all = clusters(pts, 24).map(c => ({ ...c, score: WEIGH[mood](c.share, c.lab[0], Math.hypot(c.lab[1], c.lab[2])) + 1e-9 }));
  const chosen = [];
  while (chosen.length < count && chosen.length < all.length) {
    let best = null, bs = -1;
    for (const c of all) {
      if (chosen.includes(c)) continue;
      const gap = chosen.length ? Math.sqrt(Math.min(...chosen.map(o => d2(o.lab, c.lab)))) : 1;
      const s = c.score * Math.min(1, gap / 0.16) ** 2;
      if (s > bs) { bs = s; best = c; }
    }
    chosen.push(best);
  }
  // The spot whose averaged surroundings come closest to the cluster's colour.
  const out = chosen.map(c => {
    const near = pts.filter(p => p.c === c.j).map(p => ({ p, d: d2(p.lab, c.lab) })).sort((a, b) => a.d - b.d).slice(0, 160);
    let best = null, bd = Infinity;
    for (const { p } of near) {
      // Even areas away from the border make better spots than edges and corners.
      const hex = sampleAt(img, p.x, p.y, size), lab = rgbToOklab(hexToRgb(hex)), rim = Math.min(p.x, p.y, 1 - p.x, 1 - p.y);
      const d = d2(lab, c.lab) + d2(lab, rgbToOklab(hexToRgb(sampleAt(img, p.x, p.y, 21)))) + (rim < 0.04 ? 0.002 : 0);
      if (d < bd) { bd = d; best = { hex, x: p.x, y: p.y }; }
    }
    return best;
  });
  const seen = new Set();
  return out.filter(c => !seen.has(c.hex) && seen.add(c.hex))
    .sort((a, b) => rgbToOklab(hexToRgb(b.hex))[0] - rgbToOklab(hexToRgb(a.hex))[0]);
}

/** How much of the picture is closest to each colour (sums to 1). */
export function coverage(img, hexes) {
  const labs = hexes.map(h => rgbToOklab(hexToRgb(h))), n = labs.map(() => 0), pts = points(img);
  for (const p of pts) {
    let b = 0, bd = Infinity;
    labs.forEach((l, j) => { const d = d2(p.lab, l); if (d < bd) { bd = d; b = j; } });
    n[b]++;
  }
  return n.map(v => v / Math.max(1, pts.length));
}
