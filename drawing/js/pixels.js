// pixels.js
// Pure pixel operations: flood fill, outlines of masks, adjustments, line-art clean-up, palettes.

import { curveTable } from '../../shared/curves.js';
import { makeCanvas, readPixels, rgbToHex, rgbToHsv, hsvToRgb } from './canvas.js';

const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Pixels that belong to the area around (sx, sy). Returns Uint8Array (1 = inside). */
export function floodMask(img, sx, sy, tolerance, contiguous = true) {
  const { data, width: w, height: h } = img, out = new Uint8Array(w * h);
  const s = (sy * w + sx) * 4, a0 = data[s + 3], r0 = data[s], g0 = data[s + 1], b0 = data[s + 2];
  const tol = tolerance * 2.55 + 0.5;
  // Compare what you see: transparent pixels are all alike, whatever colour hides in them
  const same = i => {
    const a = data[i + 3], da = Math.abs(a - a0);
    if (da > tol) return false;
    const k = Math.min(a, a0) / 255;
    return Math.max(Math.abs(data[i] - r0), Math.abs(data[i + 1] - g0), Math.abs(data[i + 2] - b0)) * k <= tol;
  };
  if (!contiguous) { for (let p = 0; p < w * h; p++) if (same(p * 4)) out[p] = 1; return out; }
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop(); let x = stack.pop();
    if (out[y * w + x]) continue;
    while (x > 0 && !out[y * w + x - 1] && same((y * w + x - 1) * 4)) x--;
    let up = false, down = false;
    for (; x < w && !out[y * w + x] && same((y * w + x) * 4); x++) {
      out[y * w + x] = 1;
      if (y > 0) { const q = (y - 1) * w + x, ok = !out[q] && same(q * 4); if (ok && !up) stack.push(x, y - 1); up = ok; }
      if (y < h - 1) { const q = (y + 1) * w + x, ok = !out[q] && same(q * 4); if (ok && !down) stack.push(x, y + 1); down = ok; }
    }
  }
  return out;
}

/** Grow a mask by n pixels, so fills reach under the soft edge of line art. */
export function growMask(m, w, h, n) {
  for (let k = 0; k < n; k++) {
    const src = m.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!src[i] && ((x && src[i - 1]) || (x < w - 1 && src[i + 1]) || (y && src[i - w]) || (y < h - 1 && src[i + w]))) m[i] = 1;
    }
  }
  return m;
}

export function maskToCanvas(m, w, h) {
  const c = makeCanvas(w, h), x = c.getContext('2d'), d = x.createImageData(w, h);
  for (let i = 0; i < m.length; i++) if (m[i]) d.data[i * 4 + 3] = 255;
  x.putImageData(d, 0, 0);
  return c;
}

/** Bounds and outline of a mask canvas: closed loops along the pixel edges. */
export function traceMask(mask) {
  const W = mask.width, H = mask.height;
  let src = mask, k = 1;
  while (W * H / (k * k) > 5e6) k *= 2;       // very large pictures: a coarser outline is enough
  if (k > 1) { src = makeCanvas(Math.ceil(W / k), Math.ceil(H / k)); src.getContext('2d').drawImage(mask, 0, 0, W / k, H / k); }
  const w = src.width, h = src.height, d = readPixels(src, { x: 0, y: 0, w, h }).data;
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 127;
  const N = w + 1, a = new Int32Array(N * (h + 1)).fill(-1), b = new Int32Array(N * (h + 1)).fill(-1), starts = [];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;     // bounds include the soft edge, the outline runs at half strength
  const edge = (from, to) => { if (a[from] < 0) a[from] = to; else b[from] = to; starts.push(from); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const alpha = d[(y * w + x) * 4 + 3];
    if (alpha < 3) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
    if (alpha <= 127) continue;
    const p = y * N + x;
    if (!on(x, y - 1)) edge(p, p + 1);
    if (!on(x + 1, y)) edge(p + 1, p + 1 + N);
    if (!on(x, y + 1)) edge(p + 1 + N, p + N);
    if (!on(x - 1, y)) edge(p + N, p);
  }
  if (!starts.length) return null;
  const path = new Path2D();
  for (const s of starts) {
    let cur = s, prevStep = 0, first = true;
    if (a[cur] < 0 && b[cur] < 0) continue;
    for (;;) {
      let next;
      if (a[cur] >= 0) { next = a[cur]; a[cur] = b[cur]; b[cur] = -1; } else break;
      const stepv = next - cur;
      if (first) { path.moveTo(cur % N * k, Math.floor(cur / N) * k); first = false; }
      else if (stepv !== prevStep) path.lineTo(cur % N * k, Math.floor(cur / N) * k);
      prevStep = stepv;
      cur = next;
      if (cur === s) break;
    }
    path.closePath();
  }
  return { path, bounds: { x: x0 * k, y: y0 * k, w: Math.min(W, (x1 + 1) * k) - x0 * k, h: Math.min(H, (y1 + 1) * k) - y0 * k } };
}

// ─── Adjustments (change ImageData in place) ──────────────────────────────────

export function hueSatLight(img, { hue = 0, saturation = 0, lightness = 0 }) {
  const d = img.data, s1 = 1 + saturation / 100, l = lightness / 100;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (hue) { const [h, s, v] = rgbToHsv(r, g, b); [r, g, b] = hsvToRgb((h + hue + 360) % 360, s, v); }
    const y = r * 0.299 + g * 0.587 + b * 0.114;
    r = y + (r - y) * s1; g = y + (g - y) * s1; b = y + (b - y) * s1;
    if (l > 0) { r += (255 - r) * l; g += (255 - g) * l; b += (255 - b) * l; } else if (l < 0) { r *= 1 + l; g *= 1 + l; b *= 1 + l; }
    d[i] = clamp(r); d[i + 1] = clamp(g); d[i + 2] = clamp(b);
  }
}

export function brightContrast(img, { brightness = 0, contrast = 0 }) {
  const k = contrast >= 0 ? 1 + contrast / 100 * 2 : 1 + contrast / 100, lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = (v - 128) * k + 128 + brightness * 1.28;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
}

/** Levels (black, white 0..255, mid = brightness of the middle −100..100), then curves {rgb, r, g, b}. */
export function levels(img, { black = 0, white = 255, mid = 0, curve = null }) {
  const span = Math.max(1, white - black), gamma = 2 ** (-mid / 50), all = curve?.rgb && curveTable(curve.rgb);
  const lut = ['r', 'g', 'b'].map(k => {
    const own = curve?.[k] && curveTable(curve[k]), out = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) { let x = Math.round(Math.max(0, Math.min(1, (v - black) / span)) ** gamma * 255); if (all) x = Math.round(all[x]); out[v] = own ? own[x] : x; }
    return out;
  });
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[0][d[i]]; d[i + 1] = lut[1][d[i + 1]]; d[i + 2] = lut[2][d[i + 2]]; }
}

/** How often each brightness occurs, in 64 steps: {rgb, r, g, b}. */
export function histogram(img) {
  const h = { rgb: new Uint32Array(64), r: new Uint32Array(64), g: new Uint32Array(64), b: new Uint32Array(64) }, d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 24) { h.r[d[i] >> 2]++; h.g[d[i + 1] >> 2]++; h.b[d[i + 2] >> 2]++; h.rgb[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 10]++; }
  return h;
}

/** Unsharp mask: strengthens the difference to a blurred copy. The shape of the layer (alpha) stays. */
export function sharpen(img, { amount = 80, radius = 2 }) {
  const soft = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), k = amount / 100, d = img.data, s = soft.data;
  blur(soft, radius);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (d[i + c] - s[i + c]) * k;
}

/** Distance of every pixel to the nearest set pixel of a mask (exact, two passes of parabolas). */
export function distanceTo(m, w, h) {
  const INF = 1e12, f = new Float64Array(w * h), n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n);
  for (let i = 0; i < f.length; i++) f[i] = m[i] ? 0 : INF;
  const line = (at, step, len) => {
    for (let i = 0; i < len; i++) g[i] = f[at + i * step];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s;
      do { const p = v[k]; s = (g[q] + q * q - g[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) ** 2 + g[v[k]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  return f.map(Math.sqrt);
}

/** A changed copy of a selection mask: grow, shrink, soft (feathered edge) or border (a ring along the edge). */
export function changeMask(mask, bounds, kind, r) {
  const pad = Math.ceil(kind === 'soft' ? r * 3 : r) + 2, out = makeCanvas(mask.width, mask.height);
  // One pixel beyond the canvas is included, so that shrinking also works from the canvas edge
  const x0 = Math.max(-1, bounds.x - pad), y0 = Math.max(-1, bounds.y - pad), x1 = Math.min(mask.width + 1, bounds.x + bounds.w + pad), y1 = Math.min(mask.height + 1, bounds.y + bounds.h + pad), w = x1 - x0, h = y1 - y0;
  const img = readPixels(mask, { x: x0, y: y0, w, h }), d = img.data;
  if (kind === 'soft') blur(img, r);
  else {
    const m = new Uint8Array(w * h), inv = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) { m[i] = d[i * 4 + 3] > 127 ? 1 : 0; inv[i] = 1 - m[i]; }
    const near = kind === 'shrink' ? null : distanceTo(m, w, h), deep = kind === 'grow' ? null : distanceTo(inv, w, h), R = kind === 'border' ? r / 2 : r;
    for (let i = 0; i < m.length; i++) {
      const grown = near ? Math.max(0, Math.min(1, R + 1 - near[i])) : 1, kept = deep ? Math.max(0, Math.min(1, deep[i] - R)) : 0;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0;
      d[i * 4 + 3] = 255 * (kind === 'grow' ? grown : kind === 'shrink' ? kept : grown * (1 - kept));
    }
  }
  out.getContext('2d').putImageData(img, x0, y0);
  return out;
}

export function invert(img) { const d = img.data; for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } }

export function recolor(img, rgb) { const d = img.data; for (let i = 0; i < d.length; i += 4) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; } }

/** Gaussian-like blur: three box passes on premultiplied colour. */
export function blur(img, radius) {
  if (radius < 0.5) return;
  const { width: w, height: h, data: d } = img, f = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; f[i] = d[i] * a; f[i + 1] = d[i + 1] * a; f[i + 2] = d[i + 2] * a; f[i + 3] = d[i + 3]; }
  const r = Math.max(1, Math.round(radius * 0.75)), n = 2 * r + 1, line = new Float32Array(Math.max(w, h) * 4);
  const pass = (count, len, at, stride) => {
    for (let k = 0; k < count; k++) {
      const o = k * at;
      for (let c = 0; c < 4; c++) {
        let sum = f[o + c] * (r + 1);
        for (let i = 1; i <= r; i++) sum += f[o + Math.min(i, len - 1) * stride + c];
        for (let i = 0; i < len; i++) {
          line[i] = sum / n;
          sum += f[o + Math.min(i + r + 1, len - 1) * stride + c] - f[o + Math.max(i - r, 0) * stride + c];
        }
        for (let i = 0; i < len; i++) f[o + i * stride + c] = line[i];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(h, w, w * 4, 4); pass(w, h, 4, w * 4); }
  for (let i = 0; i < d.length; i += 4) { const a = f[i + 3] / 255; d[i + 3] = f[i + 3] + 0.5; if (a > 0.001) { d[i] = f[i] / a; d[i + 1] = f[i + 1] / a; d[i + 2] = f[i + 2] / a; } }
}

/** Turn a scanned or photographed sketch into clean lines on transparent ground.
 *  The paper brightness is estimated locally, so shadows on the page disappear. */
export function lineArt(img, { threshold = 35, softness = 40, color = null }) {
  const { width: w, height: h, data: d } = img;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) { const a = d[i * 4 + 3] / 255; lum[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) * a + 255 * (1 - a); }
  // Paper = brightest value of coarse blocks, smoothly interpolated
  const B = Math.max(8, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / B) + 1, gh = Math.ceil(h / B) + 1;
  let g = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = Math.floor(y / B) * gw + Math.floor(x / B), v = lum[y * w + x]; if (v > g[k]) g[k] = v; }
  for (let n = 0; n < 2; n++) {
    const s = g.slice();
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m = Math.max(m, s[Math.min(gh - 1, Math.max(0, y + dy)) * gw + Math.min(gw - 1, Math.max(0, x + dx))]); g[y * gw + x] = n ? m : (m + s[y * gw + x]) / 2; }
  }
  const lo = threshold / 100 * 0.6, hi = lo + Math.max(0.02, softness / 100 * 0.7);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, fx = Math.max(0, x / B - 0.5), fy = Math.max(0, y / B - 0.5), ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const p = iy * gw + ix, right = ix + 1 < gw ? 1 : 0, down = iy + 1 < gh ? gw : 0;
    const paper = Math.max(60, (g[p] * (1 - tx) + g[p + right] * tx) * (1 - ty) + (g[p + down] * (1 - tx) + g[p + down + right] * tx) * ty);
    let a = (1 - lum[i] / paper - lo) / (hi - lo);
    a = a < 0 ? 0 : a > 1 ? 1 : a;
    d[i * 4 + 3] = a * a * (3 - 2 * a) * 255;
    if (color) { d[i * 4] = color[0]; d[i * 4 + 1] = color[1]; d[i * 4 + 2] = color[2]; }
  }
}

/** The main colours of a picture (median cut), light to dark. */
export function extractPalette(canvas, count = 12) {
  const s = Math.min(1, 160 / Math.max(canvas.width, canvas.height));
  const c = makeCanvas(canvas.width * s, canvas.height * s);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  const d = readPixels(c, { x: 0, y: 0, w: c.width, h: c.height }).data, px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
  if (!px.length) return [];
  const boxes = [px];
  const spread = b => { let best = 0, ch = 0; for (let k = 0; k < 3; k++) { let lo = 255, hi = 0; for (const p of b) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } if (hi - lo > best) { best = hi - lo; ch = k; } } return [best, ch]; };
  while (boxes.length < count) {
    let bi = -1, bs = 6, bc = 0;
    boxes.forEach((b, i) => { const [v, ch] = spread(b), score = v * Math.log2(b.length + 1) ** 0.5; if (b.length > 1 && v > 6 && score > bs) { bs = score; bi = i; bc = ch; } });
    if (bi < 0) break;
    const b = boxes[bi].sort((p, q) => p[bc] - q[bc]);
    let m = b.length >> 1;
    while (m > 1 && b[m - 1][bc] === b[m][bc]) m--;            // cut between different values
    if (m <= 1) { m = b.length >> 1; while (m < b.length - 1 && b[m][bc] === b[m - 1][bc]) m++; }
    boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
  }
  const lum = p => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;
  const list = boxes.filter(b => b.length).map(b => [0, 1, 2].map(k => b.reduce((sum, p) => sum + p[k], 0) / b.length)).sort((a, b) => lum(b) - lum(a)).map(p => rgbToHex(...p));
  return [...new Set(list)];
}
