// pictures.js
// Pictures of the user: reading them, and changing their colours.

import { makeId } from './id.js';
import { emit } from './store.js';

const SCREEN = 1600, FULL = 6000;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const isPicture = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|avif|svg|bmp|heic|heif)$/i.test(f.name || '');

function element(blob) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(blob), img = new Image(); img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('picture')); }; img.src = url; });
}
function draw(src, w, h, max) { const k = Math.min(1, max / Math.max(w, h)), c = canvas(w * k, h * k), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c; }

/** { id, name, mime, bytes, w, h, full, screen } */
export async function readPicture(bytes, { name = 'picture', mime = '', id = makeId('a') } = {}) {
  const svg = /svg/.test(mime) || /\.svg$/i.test(name);
  if (!mime) mime = svg ? 'image/svg+xml' : { ffd8: 'image/jpeg', 8950: 'image/png', 5249: 'image/webp', 4749: 'image/gif' }[[...bytes.slice(0, 2)].map(b => b.toString(16).padStart(2, '0')).join('')] || 'image/png';
  let blob = new Blob([bytes], { type: mime });
  let w, h, src;
  if (svg) {
    // Drawn once at a generous size. Without width and height some browsers report none.
    const root = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml').documentElement, vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    w = parseFloat(root.getAttribute('width')); h = parseFloat(root.getAttribute('height'));
    if (!(w > 0 && h > 0) || /%/.test(root.getAttribute('width') || '')) { w = vb[2] || 300; h = vb[3] || 300; }
    root.setAttribute('width', w); root.setAttribute('height', h);
    const k = 2400 / Math.max(w, h);
    root.setAttribute('width', w * k); root.setAttribute('height', h * k); if (!vb[3]) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
    w = Math.round(w * k); h = Math.round(h * k);
    blob = new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
    src = await element(blob);
  } else { src = await element(blob); w = src.naturalWidth; h = src.naturalHeight; }
  if (!w || !h) throw new Error('empty picture');
  const full = draw(src, w, h, FULL);
  return { id, name, mime, bytes, w, h, full, screen: Math.max(w, h) > SCREEN * 1.3 ? draw(full, full.width, full.height, SCREEN) : full, done: new Map() };
}

export const NEUTRAL = { b: 0, c: 0, s: 0, t: 0, blur: 0 };
const plain = a => !a || (!a.b && !a.c && !a.s && !a.t && !a.blur && !a.duo);
/** The pixels to draw: untouched, or a copy with the adjustments { b, c, s, t: -100…100, blur: 0…100, duo: [dark, light] }. */
export function picture(a, adj, q = 'screen') {
  const src = q === 'full' ? a.full : a.screen;
  if (plain(adj)) return src;
  const key = `${q === 'full' && a.full !== a.screen ? 'f' : 's'}${JSON.stringify(adj)}`;
  if (!a.done.has(key)) { if (a.done.size > 6) a.done.clear(); a.done.set(key, adjust(src, adj)); }
  return a.done.get(key);
}
function adjust(src, A) {
  const c = canvas(src.width, src.height), x = c.getContext('2d', { willReadFrequently: true });
  if (A.blur) {   // scaled down and up again a few times: the same in every browser
    const k = 1 / (1 + A.blur / 100 * Math.max(c.width, c.height) / 45), s = draw(src, src.width, src.height, Math.max(c.width, c.height) * Math.max(k, 0.2));
    let t = s; while (t.width > c.width * k * 1.5) t = draw(t, t.width, t.height, Math.max(t.width, t.height) / 2);
    x.imageSmoothingQuality = 'high'; x.drawImage(draw(t, t.width, t.height, 1e9), 0, 0, c.width, c.height);
  } else x.drawImage(src, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height), p = im.data, b = (A.b || 0) * 1.1, k = A.c ? (259 * (A.c * 1.1 + 255)) / (255 * (259 - A.c * 1.1)) : 1, s = 1 + (A.s || 0) / 100, t = (A.t || 0) * 0.35;
  const L = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) L[i] = (i + b - 128) * k + 128;
  const duo = A.duo?.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  for (let i = 0; i < p.length; i += 4) {
    let r = L[p[i]], g = L[p[i + 1]], u = L[p[i + 2]];
    const y = 0.299 * r + 0.587 * g + 0.114 * u;
    if (duo) { const f = y / 255; r = duo[0][0] + (duo[1][0] - duo[0][0]) * f; g = duo[0][1] + (duo[1][1] - duo[0][1]) * f; u = duo[0][2] + (duo[1][2] - duo[0][2]) * f; }
    else { if (s !== 1) { r = y + (r - y) * s; g = y + (g - y) * s; u = y + (u - y) * s; } r += t; u -= t; }
    p[i] = r; p[i + 1] = g; p[i + 2] = u;
  }
  x.putImageData(im, 0, 0);
  return c;
}
export const changed = () => emit('fonts');
