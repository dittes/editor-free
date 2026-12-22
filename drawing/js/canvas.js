// canvas.js
// Small helpers for canvases and integer rectangles.

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

export function cropCanvas(src, r) {
  const c = makeCanvas(r.w, r.h);
  c.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return c;
}

/** Copy one region of a canvas to the same place on another. */
export function blit(ctx, src, r) {
  if (r.w > 0 && r.h > 0) ctx.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
}

/** Run fn with drawing limited to r (needed for modes such as destination-in that touch the whole canvas). */
export function clipped(ctx, r, fn) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  fn(ctx);
  ctx.restore();
}

export const union = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** Round outwards and keep inside w × h. Returns null when nothing is left. */
export function clampRect(r, w, h) {
  if (!r) return null;
  const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
  const x2 = Math.min(w, Math.ceil(r.x + r.w)), y2 = Math.min(h, Math.ceil(r.y + r.h));
  return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
}

export const intersect = (a, b) => {
  if (!a || !b) return null;
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
};

let reader = null;
/** Read pixels through one CPU-side canvas, so the layer canvases can stay on the GPU. */
export function readPixels(src, r) {
  if (!reader || reader.width < r.w || reader.height < r.h || reader.width * reader.height > 4 * r.w * r.h + 1e6) {
    reader = makeCanvas(Math.max(r.w, 256), Math.max(r.h, 256));
    reader.cx = reader.getContext('2d', { willReadFrequently: true });
  }
  const cx = reader.cx;
  cx.clearRect(0, 0, r.w, r.h);
  cx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return cx.getImageData(0, 0, r.w, r.h);
}

export function imageToCanvas(img, maxSide = 0) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const s = maxSide ? Math.min(1, maxSide / Math.max(w, h)) : 1;
  return scaleCanvas(img, w * s, h * s, w, h);
}

/** Good-quality resampling: large reductions are done in halves. */
export function scaleCanvas(src, w, h, sw = src.width, sh = src.height, smooth = true) {
  let cur = src, cw = sw, ch = sh;
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  while (smooth && cw / 2 >= w && ch / 2 >= h) {
    const nw = Math.max(w, Math.ceil(cw / 2)), nh = Math.max(h, Math.ceil(ch / 2));
    const c = makeCanvas(nw, nh), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    cur = c; cw = nw; ch = nh;
  }
  const out = makeCanvas(w, h), x = out.getContext('2d');
  x.imageSmoothingEnabled = smooth;
  x.imageSmoothingQuality = 'high';
  x.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
  return out;
}

export const toBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), type, q));

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
export const rgbToHex = (r, g, b) => `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, max ? d / max : 0, max];
}
export function hsvToRgb(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
