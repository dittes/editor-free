// palette.js
// Colour reduction for GIF and small APNG files: a histogram, variance-based splitting and
// a few k-means rounds. Colours are r,g,b,a; GIF passes only opaque pixels.

const W = [2, 4, 3];            // the eye is most sensitive to green

export class Histogram {
  constructor(alpha = false) {
    this.alpha = alpha;
    this.map = new Int32Array(alpha ? 1 << 18 : 1 << 15).fill(-1);
    this.n = 0;
    this.cap = 4096;
    this.sum = new Float64Array(this.cap * 5);      // r g b a count
    this.top = new Uint32Array(this.cap);           // the most common exact colour in the bucket (majority vote)
    this.vote = new Int32Array(this.cap);
  }

  /** data: RGBA bytes. step: look at every n-th pixel. min: smallest alpha that counts. */
  add(data, step = 1, min = 1) {
    const { map, alpha } = this, end = data.length, inc = step * 4;
    for (let i = 0; i < end; i += inc) {
      const a = data[i + 3];
      if (a < min) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const key = alpha ? ((r >> 4) << 14) | ((g >> 3) << 9) | ((b >> 4) << 5) | (a >> 3) : ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let k = map[key];
      if (k < 0) {
        if (this.n === this.cap) this.grow();
        k = map[key] = this.n++;
      }
      const s = this.sum, o = k * 5;
      s[o] += r; s[o + 1] += g; s[o + 2] += b; s[o + 3] += a; s[o + 4]++;
      const c = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
      if (this.vote[k] === 0) { this.top[k] = c; this.vote[k] = 1; } else if (this.top[k] === c) this.vote[k]++; else this.vote[k]--;
    }
    return this;
  }

  grow() {
    const more = (old, Type, m) => { const next = new Type(this.cap * 2 * m); next.set(old); return next; };
    this.sum = more(this.sum, Float64Array, 5);
    this.top = more(this.top, Uint32Array, 1);
    this.vote = more(this.vote, Int32Array, 1);
    this.cap *= 2;
  }

  /** At most `max` colours as [[r, g, b, a], …], the most used first. */
  palette(max) {
    const n = this.n, s = this.sum;
    if (!n) return [[0, 0, 0, 255]];
    const p = new Float32Array(n * 4), w = new Float64Array(n);
    for (let i = 0; i < n; i++) { const c = s[i * 5 + 4]; w[i] = c; for (let k = 0; k < 4; k++) p[i * 4 + k] = s[i * 5 + k] / c; }
    const wt = [W[0], W[1], W[2], this.alpha ? 5 : 0];

    // Split the box with the largest squared error until there are enough
    const stats = list => {
      const m = [0, 0, 0, 0], q = [0, 0, 0, 0];
      let c = 0;
      for (const i of list) { c += w[i]; for (let k = 0; k < 4; k++) { const v = p[i * 4 + k]; m[k] += v * w[i]; q[k] += v * v * w[i]; } }
      let axis = 0, best = -1, err = 0;
      for (let k = 0; k < 4; k++) { const e = Math.max(0, q[k] - m[k] * m[k] / c) * wt[k]; err += e; if (e > best) { best = e; axis = k; } }
      return { list, axis, err, mean: m.map(v => v / c), count: c };
    };
    const boxes = [stats(Array.from({ length: n }, (_, i) => i))];
    while (boxes.length < max) {
      let at = -1, most = 1e-6;
      for (let i = 0; i < boxes.length; i++) if (boxes[i].list.length > 1 && boxes[i].err > most) { most = boxes[i].err; at = i; }
      if (at < 0) break;
      const b = boxes[at], k = b.axis, cut = b.mean[k], lo = [], hi = [];
      for (const i of b.list) (p[i * 4 + k] <= cut ? lo : hi).push(i);
      if (!lo.length || !hi.length) { b.err = 0; continue; }
      boxes[at] = stats(lo);
      boxes.push(stats(hi));
    }

    // k-means over the buckets
    const m = boxes.length, c = new Float64Array(m * 4), own = new Int32Array(n);
    boxes.forEach((b, i) => { for (let k = 0; k < 4; k++) c[i * 4 + k] = b.mean[k]; });
    const count = new Float64Array(m), acc = new Float64Array(m * 4);
    const rounds = n * m > 4e6 ? 2 : n * m > 1e6 ? 3 : 5;
    for (let round = 0; round < rounds; round++) {
      count.fill(0); acc.fill(0);
      for (let i = 0; i < n; i++) {
        const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2], a = p[i * 4 + 3];
        let best = Infinity, at = 0;
        for (let j = 0, o = 0; j < m; j++, o += 4) {
          const dg = g - c[o + 1], d1 = dg * dg * wt[1];
          if (d1 >= best) continue;
          const dr = r - c[o], db = b - c[o + 2], da = a - c[o + 3], d = d1 + dr * dr * wt[0] + db * db * wt[2] + da * da * wt[3];
          if (d < best) { best = d; at = j; }
        }
        own[i] = at; count[at] += w[i];
        acc[at * 4] += r * w[i]; acc[at * 4 + 1] += g * w[i]; acc[at * 4 + 2] += b * w[i]; acc[at * 4 + 3] += a * w[i];
      }
      for (let j = 0; j < m; j++) if (count[j]) for (let k = 0; k < 4; k++) c[j * 4 + k] = acc[j * 4 + k] / count[j];
    }

    // Flat areas keep their exact colour: snap to a colour that makes up most of its group
    const heavy = new Int32Array(m).fill(-1);
    for (let i = 0; i < n; i++) if (heavy[own[i]] < 0 || w[i] > w[heavy[own[i]]]) heavy[own[i]] = i;
    const out = [];
    for (let j = 0; j < m; j++) {
      if (!count[j]) continue;
      const h = heavy[j], x = this.top[h];
      const exact = this.vote[h] > 0 && (this.vote[h] >= w[h] * 0.5 || n <= max) && w[h] > count[j] * 0.5;
      out.push({ n: count[j], c: exact ? [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24] : [0, 1, 2, 3].map(k => Math.round(c[j * 4 + k])) });
    }
    return out.sort((a, b) => b.n - a.n).map(e => e.c);
  }
}

/** Finds the nearest palette entry, remembering colours it has already looked up. */
export class Matcher {
  constructor(palette, alpha = false) {
    this.pal = palette;
    this.n = palette.length;
    this.alpha = alpha;
    this.r = Float32Array.from(palette, c => c[0]); this.g = Float32Array.from(palette, c => c[1]);
    this.b = Float32Array.from(palette, c => c[2]); this.a = Float32Array.from(palette, c => c[3] ?? 255);
    this.keys = new Float64Array(1 << 16).fill(-1);
    this.vals = new Uint8Array(1 << 16);
  }

  find(r, g, b, a = 255) {
    const key = ((r << 16) | (g << 8) | b) + a * 16777216, h = (Math.imul((r << 16) | (g << 8) | b, 0x9E3779B1) ^ Math.imul(a, 0x85EBCA6B)) >>> 16;
    if (this.keys[h] === key) return this.vals[h];
    let best = Infinity, at = 0;
    for (let i = 0; i < this.n; i++) {
      const dg = g - this.g[i];
      let d = dg * dg * 4;
      if (d >= best) continue;
      const dr = r - this.r[i], db = b - this.b[i];
      d += dr * dr * 2 + db * db * 3;
      if (this.alpha) { const da = a - this.a[i]; d = d * (a / 255) + da * da * 6; }
      if (d < best) { best = d; at = i; }
    }
    this.keys[h] = key; this.vals[h] = at;
    return at;
  }
}

// Bayer 8×8, −0.5 … 0.5
const BAYER = (() => {
  let m = [[0]];
  while (m.length < 8) { const n = m.length, q = Array.from({ length: n * 2 }, () => new Array(n * 2)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = m[y][x] * 4; q[y][x] = v; q[y][x + n] = v + 2; q[y + n][x] = v + 3; q[y + n][x + n] = v + 1; } m = q; }
  return Float32Array.from(m.flat(), v => (v + 0.5) / 64 - 0.5);
})();

/**
 * Indexes for the pixels of a rectangle. skip(i) pixels keep the index `none`.
 * dither: 'none' | 'smooth' (error diffusion) | 'pattern' (ordered, compresses better).
 */
export function mapPixels(src, W_, rect, matcher, { dither = 'none', strength = 1, mask = null, none = 0 } = {}) {
  const { x: X, y: Y, w, h } = rect, out = new Uint8Array(w * h), pal = matcher.pal, al = matcher.alpha;
  const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
  if (dither === 'smooth') {
    let cur = new Float32Array((w + 2) * 3), next = new Float32Array((w + 2) * 3);
    for (let y = 0; y < h; y++) {
      const ltr = !(y & 1), dir = ltr ? 1 : -1;
      for (let n = 0, x = ltr ? 0 : w - 1; n < w; n++, x += dir) {
        const i = (Y + y) * W_ + X + x, o = i * 4, q = y * w + x;
        if (mask && !mask[i]) { out[q] = none; continue; }
        const e = (x + 1) * 3;
        const r = clamp(src[o] + cur[e] + 0.5), g = clamp(src[o + 1] + cur[e + 1] + 0.5), b = clamp(src[o + 2] + cur[e + 2] + 0.5);
        const k = matcher.find(r, g, b, al ? src[o + 3] : 255), c = pal[k];
        out[q] = k;
        for (let ch = 0; ch < 3; ch++) {
          const er = ((ch === 0 ? r : ch === 1 ? g : b) - c[ch]) * strength;
          if (Math.abs(er) < 0.5) continue;
          cur[e + dir * 3 + ch] += er * 7 / 16;
          next[e - dir * 3 + ch] += er * 3 / 16;
          next[e + ch] += er * 5 / 16;
          next[e + dir * 3 + ch] += er / 16;
        }
      }
      [cur, next] = [next, cur];
      next.fill(0);
    }
    return out;
  }
  const amp = dither === 'pattern' ? strength * 255 / Math.max(3, Math.cbrt(matcher.n) * 1.6) : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (Y + y) * W_ + X + x, o = i * 4, q = y * w + x;
      if (mask && !mask[i]) { out[q] = none; continue; }
      if (amp) {
        // Colours that are in the palette stay flat
        const flat = matcher.find(src[o], src[o + 1], src[o + 2], al ? src[o + 3] : 255), f = pal[flat];
        if (Math.abs(f[0] - src[o]) + Math.abs(f[1] - src[o + 1]) + Math.abs(f[2] - src[o + 2]) < 4) { out[q] = flat; continue; }
        const d = BAYER[((Y + y) & 7) * 8 + ((X + x) & 7)] * amp;
        out[q] = matcher.find(clamp(src[o] + d), clamp(src[o + 1] + d), clamp(src[o + 2] + d), al ? src[o + 3] : 255);
      } else out[q] = matcher.find(src[o], src[o + 1], src[o + 2], al ? src[o + 3] : 255);
    }
  }
  return out;
}
