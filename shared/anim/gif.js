// gif.js
// GIF reader and writer. The writer stores only what changes between frames, merges frames that
// look the same and supports transparency. Runs in a worker or on the page.

import { Histogram, Matcher, mapPixels } from './palette.js';

export class Bytes {
  constructor(size = 1 << 16) { this.b = new Uint8Array(size); this.n = 0; }
  need(k) { if (this.n + k <= this.b.length) return; const next = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); next.set(this.b); this.b = next; }
  u8(v) { this.need(1); this.b[this.n++] = v; }
  u16(v) { this.u8(v & 255); this.u8((v >> 8) & 255); }
  put(list) { this.need(list.length); this.b.set(list, this.n); this.n += list.length; }
  str(s) { for (const ch of s) this.u8(ch.charCodeAt(0)); }
  done() { return this.b.slice(0, this.n); }
}

/** LZW data of an image as GIF sub-blocks. */
function lzw(out, px, bits) {
  const min = Math.max(2, bits), clear = 1 << min, eoi = clear + 1;
  out.u8(min);
  const HS = 5003, hk = new Int32Array(HS).fill(-1), hv = new Int16Array(HS);
  const block = new Uint8Array(256);
  let bn = 0, acc = 0, nb = 0, size = min + 1, next = eoi + 1;
  const flush = () => { if (!bn) return; out.need(bn + 1); out.u8(bn); out.put(block.subarray(0, bn)); bn = 0; };
  const emit = code => {
    acc |= code << nb; nb += size;
    while (nb >= 8) { block[bn++] = acc & 255; acc >>>= 8; nb -= 8; if (bn === 255) flush(); }
  };
  emit(clear);
  let cur = px[0];
  for (let i = 1; i < px.length; i++) {
    const c = px[i], key = (c << 12) | cur;
    let h = ((c << 4) ^ cur) % HS;
    const step = h === 0 ? 1 : HS - h;
    let hit = -1;
    while (hk[h] !== -1) { if (hk[h] === key) { hit = hv[h]; break; } h -= step; if (h < 0) h += HS; }
    if (hit >= 0) { cur = hit; continue; }
    emit(cur);
    cur = c;
    if (next < 4096) {
      hk[h] = key; hv[h] = next;
      if (next === (1 << size) && size < 12) size++;
      next++;
    } else { emit(clear); hk.fill(-1); size = min + 1; next = eoi + 1; }
  }
  emit(cur);
  // The decoder adds one more entry before it reads the end code
  if (next === (1 << size) && size < 12) size++;
  emit(eoi);
  if (nb > 0) { block[bn++] = acc & 255; }
  flush();
  out.u8(0);
}

const bitsFor = n => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

export class GifWriter {
  /**
   * loop: 0 = forever, 1 = play once, n = n times. colors: 2–256. transparent: keep transparency.
   * matte: colour mixed into half-transparent edges. tolerance: 0–40, how different a pixel must be to be stored again.
   * palette: colours shared by all frames ([[r,g,b]…]); without it every frame gets its own.
   */
  constructor({ width, height, loop = 0, colors = 256, dither = 'smooth', strength = 0.9, transparent = false, matte = [255, 255, 255], tolerance = 0, palette = null }) {
    Object.assign(this, { width, height, loop, colors: Math.max(2, Math.min(256, colors)), dither, strength, transparent, matte, tolerance });
    this.out = new Bytes(1 << 18);
    this.global = palette;
    this.prev = null;         // source pixels that are on screen now
    this.pending = null;      // frame waiting for its final delay and disposal
    this.clock = 0; this.written = 0;     // real time and time already written, in 1/100 s
    this.frames = 0;
    this.header();
  }

  table(pal, bits) { for (let i = 0; i < 1 << bits; i++) { const c = pal[i] || [0, 0, 0]; this.out.u8(c[0]); this.out.u8(c[1]); this.out.u8(c[2]); } }

  header() {
    const o = this.out;
    o.str('GIF89a'); o.u16(this.width); o.u16(this.height);
    if (this.global) {
      this.global = this.global.slice(0, Math.min(this.colors, 255));    // one index stays free for "unchanged"
      this.globalBits = bitsFor(this.global.length + 1);
      this.globalMatcher = new Matcher(this.global);
      o.u8(0xF0 | (this.globalBits - 1)); o.u8(0); o.u8(0);
      this.table(this.global, this.globalBits);
    } else { o.u8(0x70); o.u8(0); o.u8(0); }
    if (this.loop !== 1) { o.u8(0x21); o.u8(0xFF); o.u8(11); o.str('NETSCAPE2.0'); o.u8(3); o.u8(1); o.u16(this.loop ? this.loop - 1 : 0); o.u8(0); }
  }

  /** Opaque pixels only: thresholds the alpha and mixes soft edges with the matte. */
  flatten(data) {
    const [mr, mg, mb] = this.matte, tr = this.transparent;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 255) continue;
      if (tr && a < 128) { data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0; continue; }
      const k = a / 255;
      data[i] = data[i] * k + mr * (1 - k) + 0.5; data[i + 1] = data[i + 1] * k + mg * (1 - k) + 0.5; data[i + 2] = data[i + 2] * k + mb * (1 - k) + 0.5; data[i + 3] = 255;
    }
    return data;
  }

  /** data: RGBA bytes (changed in place), delay in ms. */
  add(data, delay) {
    const { width: W, height: H } = this, n = W * H;
    this.flatten(data);
    const mask = new Uint8Array(n), prev = this.prev, tol = this.tolerance;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, clears = false;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      let change;
      if (!prev) change = data[o + 3] !== 0;
      else if (data[o + 3] !== prev[o + 3]) { change = true; if (!data[o + 3]) clears = true; }
      else if (!data[o + 3]) change = false;
      else {
        const d = Math.abs(data[o] - prev[o]) + Math.abs(data[o + 1] - prev[o + 1]) + Math.abs(data[o + 2] - prev[o + 2]);
        change = d > tol * 3;
        if (!change && d) { data[o] = prev[o]; data[o + 1] = prev[o + 1]; data[o + 2] = prev[o + 2]; }   // what stays on screen
      }
      if (change) { mask[i] = 1; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (prev && x1 < 0) { this.pending.delay += delay; return; }       // nothing changed: show the last frame longer
    if (clears) {
      // Pixels must become transparent again: the frame before cleans up after itself and this one starts fresh
      this.pending.dispose = 2;
      this.pending.rect = this.opaqueBox(prev);
      x0 = W; y0 = H; x1 = -1; y1 = -1;
      for (let i = 0, o = 3; i < n; i++, o += 4) { const on = data[o] ? 1 : 0; mask[i] = on; if (on) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    }
    this.flush();
    if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
    this.pending = { data, mask, delay, dispose: 1, rect: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
    this.prev = data;
  }

  opaqueBox(data) {
    const { width: W, height: H } = this;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0, o = 3; y < H; y++) for (let x = 0; x < W; x++, o += 4) if (data[o]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  flush() {
    const f = this.pending, o = this.out, W = this.width;
    if (!f) return;
    this.pending = null;
    let { rect } = f, { mask } = f;
    let pal = this.global, bits = this.globalBits, matcher = this.globalMatcher, local = false;
    let gaps = false;
    for (let y = rect.y; y < rect.y + rect.h && !gaps; y++) for (let x = rect.x; x < rect.x + rect.w; x++) if (!mask[y * W + x]) { gaps = true; break; }
    if (!pal) {
      const px = new Uint8Array(rect.w * rect.h * 4);
      for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) { const i = (rect.y + y) * W + rect.x + x; if (mask[i]) px.set(f.data.subarray(i * 4, i * 4 + 4), (y * rect.w + x) * 4); }
      pal = new Histogram().add(px, 1).palette(Math.min(this.colors, gaps ? 255 : 256));
      matcher = new Matcher(pal); local = true;
      bits = bitsFor(pal.length + (gaps ? 1 : 0));
    }
    const none = pal.length;
    const idx = mapPixels(f.data, W, rect, matcher, { dither: this.dither, strength: this.strength, mask: gaps ? mask : null, none });

    // Delays are 1/100 s: carry the rounding over so the total length stays right
    this.clock += f.delay / 10;
    let left = Math.max(2, Math.round(this.clock - this.written));
    this.written += left;
    // One frame can last 655 s at most: longer holds repeat the picture
    for (; left > 0; left -= 65535) {
      const cs = Math.min(65535, left), dispose = left > 65535 ? 1 : f.dispose;
      o.u8(0x21); o.u8(0xF9); o.u8(4); o.u8((dispose << 2) | (gaps ? 1 : 0)); o.u16(cs); o.u8(gaps ? none : 0); o.u8(0);
      o.u8(0x2C); o.u16(rect.x); o.u16(rect.y); o.u16(rect.w); o.u16(rect.h);
      if (local) { o.u8(0x80 | (bits - 1)); this.table(pal, bits); } else o.u8(0);
      lzw(o, idx, bits);
      this.frames++;
    }
  }

  finish() { this.flush(); this.out.u8(0x3B); return this.out.done(); }
}

// ─── Reading ──────────────────────────────────────────────────────────────────

function unlzw(data, min, count) {
  const out = new Uint8Array(count), clear = 1 << min, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = min + 1, next = eoi + 1, old = -1, first = 0, acc = 0, nb = 0, n = 0;
  for (let p = 0; p < data.length && n < count;) {
    while (nb < size && p < data.length) { acc |= data[p++] << nb; nb += 8; }
    while (nb >= size && n < count) {
      let code = acc & ((1 << size) - 1);
      acc >>>= size; nb -= size;
      if (code === clear) { size = min + 1; next = eoi + 1; old = -1; continue; }
      if (code === eoi) return out;
      if (old < 0) { if (code >= clear) return out; out[n++] = suffix[code]; old = first = code; continue; }
      const input = code;
      let sp = 0;
      if (code >= next) { if (code > next) return out; stack[sp++] = first; code = old; }
      while (code >= clear) { stack[sp++] = suffix[code]; code = prefix[code]; }
      first = suffix[code];
      out[n++] = first;
      while (sp && n < count) out[n++] = stack[--sp];
      if (next < 4096) { prefix[next] = old; suffix[next] = first; next++; if (next === (1 << size) && size < 12) size++; }
      old = input;
    }
  }
  return out;
}

/** Calls onFrame(rgba, delayMs, index) with the finished picture of every frame. The buffer is reused. */
export function readGif(b, onFrame) {
  const u16 = p => b[p] | (b[p + 1] << 8);
  if (String.fromCharCode(...b.subarray(0, 3)) !== 'GIF') throw new Error('not a GIF');
  const width = u16(6), height = u16(8), flags = b[10];
  if (!width || !height) throw new Error('empty GIF');
  let p = 13, global = null, loop = 1, index = 0;
  if (flags & 0x80) { const n = 3 << ((flags & 7) + 1); global = b.subarray(p, p + n); p += n; }
  const canvas = new Uint8ClampedArray(width * height * 4);
  let gce = { delay: 0, dispose: 0, trans: -1 }, saved = null, last = null;
  const blocks = () => { const parts = []; let n = 0; while (p < b.length && b[p]) { const s = b.subarray(p + 1, p + 1 + b[p]); parts.push(s); n += s.length; p += b[p] + 1; } p++; const out = new Uint8Array(n); let o = 0; for (const s of parts) { out.set(s, o); o += s.length; } return out; };
  while (p < b.length) {
    const kind = b[p++];
    if (kind === 0x3B) break;
    if (kind === 0x21) {
      const label = b[p++];
      if (label === 0xF9 && b[p] >= 4) { const f = b[p + 1]; gce = { delay: u16(p + 2), dispose: (f >> 2) & 7, trans: f & 1 ? b[p + 4] : -1 }; p += b[p] + 1; while (p < b.length && b[p]) p += b[p] + 1; p++; }
      else if (label === 0xFF) { const id = String.fromCharCode(...b.subarray(p + 1, p + 12)); p += b[p] + 1; const d = blocks(); if (/^(NETSCAPE|ANIMEXTS)/.test(id) && d[0] === 1) { const n = d[1] | (d[2] << 8); loop = n ? n + 1 : 0; } }
      else blocks();
      continue;
    }
    if (kind !== 0x2C) continue;          // stray bytes between blocks
    if (p + 9 >= b.length) break;
    const x = u16(p), y = u16(p + 2), w = u16(p + 4), h = u16(p + 6), f = b[p + 8];
    p += 9;
    let pal = global;
    if (f & 0x80) { const n = 3 << ((f & 7) + 1); pal = b.subarray(p, p + n); p += n; }
    const min = b[p++], data = blocks();
    if (min < 1 || min > 11 || !w || !h) continue;
    const px = unlzw(data, min, w * h);
    if (last) {
      if (last.dispose === 2) for (let r = last.y; r < Math.min(height, last.y + last.h); r++) canvas.fill(0, (r * width + last.x) * 4, (r * width + Math.min(width, last.x + last.w)) * 4);
      else if (last.dispose === 3 && saved) canvas.set(saved);
    }
    if (gce.dispose === 3) saved = canvas.slice();
    const rows = f & 0x40 ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([s, d]) => { const r = []; for (let i = s; i < h; i += d) r.push(i); return r; }) : null;
    for (let r = 0; r < h; r++) {
      const cy = y + (rows ? rows[r] : r);
      if (cy >= height) continue;
      for (let c = 0; c < w && x + c < width; c++) {
        const v = px[r * w + c];
        if (v === gce.trans) continue;
        const o = (cy * width + x + c) * 4, q = v * 3;
        canvas[o] = pal?.[q] ?? 0; canvas[o + 1] = pal?.[q + 1] ?? 0; canvas[o + 2] = pal?.[q + 2] ?? 0; canvas[o + 3] = 255;
      }
    }
    last = { x, y, w, h, dispose: gce.dispose };
    // Browsers show frames without a usable delay for 1/10 s
    onFrame(canvas, gce.delay < 2 ? 100 : gce.delay * 10, index++);
    gce = { delay: 0, dispose: 0, trans: -1 };
  }
  if (!index) throw new Error('no pictures in this GIF');
  return { width, height, loop, count: index };
}
