// png.js
// Animated PNG (APNG): writer in full colour or with a palette, and a splitter for reading.

import { Histogram, Matcher, mapPixels } from './palette.js';
import { Bytes } from './gif.js';

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(...parts) { let c = 0xFFFFFFFF; for (const b of parts) for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const be32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const be16 = v => [(v >> 8) & 255, v & 255];

function chunk(out, type, data) {
  const t = Uint8Array.from(type, c => c.charCodeAt(0));
  out.put(be32(data.length)); out.put(t); out.put(data); out.put(be32(crc32(t, data)));
}

export async function deflate(bytes) {
  const cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
  void w.write(bytes); void w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/** Per row, the PNG filter that leaves the smallest numbers. */
function filterRows(px, stride, rows, bpp) {
  const out = new Uint8Array((stride + 1) * rows), tries = [0, 1, 2, 4].map(() => new Uint8Array(stride)), zero = new Uint8Array(stride);
  for (let y = 0; y < rows; y++) {
    const cur = px.subarray(y * stride, (y + 1) * stride), up = y ? px.subarray((y - 1) * stride, y * stride) : zero;
    const sums = [0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = up[i], c = i >= bpp ? up[i - bpp] : 0, v = cur[i];
      const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c), pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const f = [v, v - a, v - b, v - pr];
      for (let k = 0; k < 4; k++) { const e = f[k] & 255; tries[k][i] = e; sums[k] += e < 128 ? e : 256 - e; }
    }
    let k = 0;
    for (let j = 1; j < 4; j++) if (sums[j] < sums[k]) k = j;
    out[y * (stride + 1)] = [0, 1, 2, 4][k];
    out.set(tries[k], y * (stride + 1) + 1);
  }
  return out;
}

export class ApngWriter {
  /** palette: [[r,g,b,a]…] for a smaller file with fewer colours; without it every colour is kept. */
  constructor({ width, height, loop = 0, palette = null, dither = 'none', strength = 0.8 }) {
    Object.assign(this, { width, height, loop, dither, strength });
    this.palette = palette?.slice(0, 256) || null;
    this.matcher = this.palette && new Matcher(this.palette, true);
    this.list = []; this.prev = null;
  }

  async add(data, delay) {
    const { width: W, height: H, prev } = this;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, solid = true;
    const n = W * H;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      if (!data[o + 3]) data[o] = data[o + 1] = data[o + 2] = 0;
      if (prev && data[o] === prev[o] && data[o + 1] === prev[o + 1] && data[o + 2] === prev[o + 2] && data[o + 3] === prev[o + 3]) continue;
      if (data[o + 3] !== 255) solid = false;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (prev && x1 < 0) { this.list.at(-1).delay += delay; return; }
    const r = prev ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: 0, y: 0, w: W, h: H };
    const over = !!prev && solid && !this.palette;       // unchanged pixels can be left out
    let raw;
    if (this.palette) raw = filterNone(mapPixels(data, W, r, this.matcher, { dither: this.dither, strength: this.strength }), r.w, r.h);
    else {
      const px = new Uint8Array(r.w * r.h * 4);
      for (let y = 0; y < r.h; y++) {
        const from = ((r.y + y) * W + r.x) * 4;
        px.set(data.subarray(from, from + r.w * 4), y * r.w * 4);
        if (over) for (let x = 0; x < r.w; x++) { const a = from + x * 4; if (data[a] === prev[a] && data[a + 1] === prev[a + 1] && data[a + 2] === prev[a + 2] && data[a + 3] === prev[a + 3]) px.fill(0, (y * r.w + x) * 4, (y * r.w + x) * 4 + 4); }
      }
      raw = filterRows(px, r.w * 4, r.h, 4);
    }
    this.list.push({ rect: r, delay, blend: over ? 1 : 0, bytes: await deflate(raw) });
    this.prev = data;
  }

  finish() {
    const out = new Bytes(1 << 18), pal = this.palette;
    out.put(SIG);
    chunk(out, 'IHDR', Uint8Array.from([...be32(this.width), ...be32(this.height), 8, pal ? 3 : 6, 0, 0, 0]));
    chunk(out, 'acTL', Uint8Array.from([...be32(this.list.length), ...be32(this.loop)]));
    if (pal) { chunk(out, 'PLTE', Uint8Array.from(pal.flatMap(c => c.slice(0, 3)))); chunk(out, 'tRNS', Uint8Array.from(pal.map(c => c[3] ?? 255))); }
    let seq = 0, clock = 0, written = 0;
    this.list.forEach((f, i) => {
      clock += f.delay;
      // The delay is a fraction of two 16-bit numbers: long holds use a coarser unit than 1/1000 s
      const want = Math.max(1, clock - written), den = [1000, 100, 10, 1].find(d => want * d / 1000 <= 65535) || 1;
      const num = Math.max(1, Math.min(65535, Math.round(want * den / 1000)));
      written += num * 1000 / den;
      chunk(out, 'fcTL', Uint8Array.from([...be32(seq++), ...be32(f.rect.w), ...be32(f.rect.h), ...be32(f.rect.x), ...be32(f.rect.y), ...be16(num), ...be16(den), 0, f.blend]));
      if (!i) chunk(out, 'IDAT', f.bytes);
      else { const d = new Uint8Array(f.bytes.length + 4); d.set(be32(seq++)); d.set(f.bytes, 4); chunk(out, 'fdAT', d); }
    });
    chunk(out, 'IEND', new Uint8Array(0));
    return out.done();
  }
}

function filterNone(px, w, h) { const out = new Uint8Array((w + 1) * h); for (let y = 0; y < h; y++) out.set(px.subarray(y * w, (y + 1) * w), y * (w + 1) + 1); return out; }

export const apngPalette = (samples, colors) => { const h = new Histogram(true); let clear = false; for (const s of samples) { h.add(s.data, s.step); if (!clear) for (let i = 3; i < s.data.length; i += 4) if (!s.data[i]) { clear = true; break; } } const p = h.palette(clear ? colors - 1 : colors); return clear ? [[0, 0, 0, 0], ...p] : p; };

/** Splits an APNG into frames that are normal PNG files. null when the PNG does not move. */
export function readApng(b) {
  const u32 = p => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0, u16 = p => (b[p] << 8) | b[p + 1];
  const shared = [], frames = [];
  let p = 8, width = 0, height = 0, ihdr = null, loop = 0, animated = false, cur = null;
  while (p + 12 <= b.length) {
    const len = u32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8)), d = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { ihdr = d; width = u32(p + 8); height = u32(p + 12); }
    else if (type === 'acTL') { animated = true; loop = u32(p + 12); }
    else if (type === 'fcTL') { const q = p + 8, den = u16(q + 22) || 100; cur = { w: u32(q + 4), h: u32(q + 8), x: u32(q + 12), y: u32(q + 16), delay: Math.round(u16(q + 20) / den * 1000) || 100, dispose: b[q + 24], blend: b[q + 25], data: [] }; frames.push(cur); }
    else if (type === 'IDAT') cur?.data.push(d);
    else if (type === 'fdAT') cur?.data.push(d.subarray(4));
    else if (type === 'IEND') break;
    else if (!frames.length && /^(PLTE|tRNS|gAMA|cHRM|sRGB|iCCP|sBIT|cICP)$/.test(type)) shared.push([type, d]);
    p += len + 12;
  }
  if (!animated || !frames.length) return null;
  for (const f of frames) {
    const out = new Bytes(4096), head = ihdr.slice();
    head.set(be32(f.w), 0); head.set(be32(f.h), 4);
    out.put(SIG); chunk(out, 'IHDR', head);
    for (const [type, d] of shared) chunk(out, type, d);
    for (const d of f.data) chunk(out, 'IDAT', d);
    chunk(out, 'IEND', new Uint8Array(0));
    f.blob = new Blob([out.done()], { type: 'image/png' });
    delete f.data;
  }
  return { width, height, loop, frames };
}
