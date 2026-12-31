// flac.js
// A small FLAC encoder: lossless files about half the size of WAV. Pure function on planar
// Float32 channels; runs in process-worker.js. Fixed predictors, Rice coding with partitions,
// and the difference of left and right where that is smaller.

const BLOCK = 4096;

const CRC8 = new Uint8Array(256), CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let a = i, b = i << 8;
  for (let k = 0; k < 8; k++) { a = a & 128 ? (a << 1) ^ 0x07 : a << 1; b = b & 0x8000 ? (b << 1) ^ 0x8005 : b << 1; }
  CRC8[i] = a; CRC16[i] = b;
}

class Bits {
  constructor(size) { this.buf = new Uint8Array(size); this.n = 0; this.acc = 0; this.left = 8; }
  put(v, bits) {
    while (bits > 0) {
      const k = Math.min(bits, this.left);
      this.acc = (this.acc << k) | ((v >>> (bits - k)) & ((1 << k) - 1));
      bits -= k; this.left -= k;
      if (!this.left) { if (this.n === this.buf.length) this.grow(); this.buf[this.n++] = this.acc; this.acc = 0; this.left = 8; }
    }
  }
  zeros(n) { while (n > 24) { this.put(0, 24); n -= 24; } if (n) this.put(0, n); }
  align() { if (this.left < 8) this.put(0, this.left); }
  grow() { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
}

/** What remains after predicting each sample from the ones before it (order 0…4). */
function predict(x, n, order, out) {
  if (order === 0) for (let i = 0; i < n; i++) out[i] = x[i];
  else if (order === 1) for (let i = 1; i < n; i++) out[i] = x[i] - x[i - 1];
  else if (order === 2) for (let i = 2; i < n; i++) out[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  else if (order === 3) for (let i = 3; i < n; i++) out[i] = x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3];
  else for (let i = 4; i < n; i++) out[i] = x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
}

/** The best order for a channel and about how many bits it takes. */
function bestOrder(x, n) {
  const max = Math.min(4, n - 1), sum = [0, 0, 0, 0, 0];
  for (let i = 4; i < n; i++) {
    const a = x[i], b = x[i - 1], c = x[i - 2], d = x[i - 3], e = x[i - 4];
    sum[0] += Math.abs(a); sum[1] += Math.abs(a - b); sum[2] += Math.abs(a - 2 * b + c); sum[3] += Math.abs(a - 3 * b + 3 * c - d); sum[4] += Math.abs(a - 4 * b + 6 * c - 4 * d + e);
  }
  let order = 0;
  for (let o = 1; o <= max; o++) if (sum[o] < sum[order]) order = o;
  return { order, cost: n * Math.log2(1 + sum[order] / n * 2) };
}

const riceBits = (sum, n, k) => n * (k + 1) + sum / 2 ** k;
function bestRice(sum, n, max) {
  let k = n && sum > n ? Math.max(0, Math.floor(Math.log2(sum / n))) : 0;
  k = Math.min(max, k);
  while (k < max && riceBits(sum, n, k + 1) < riceBits(sum, n, k)) k++;
  while (k > 0 && riceBits(sum, n, k - 1) < riceBits(sum, n, k)) k--;
  return k;
}

function subframe(w, x, n, bps, order, res) {
  let same = true;
  for (let i = 1; i < n && same; i++) same = x[i] === x[0];
  if (same) { w.put(0, 8); w.put(x[0], bps); return; }
  w.put(0, 1); w.put(8 + order, 6); w.put(0, 1);
  for (let i = 0; i < order; i++) w.put(x[i], bps);
  predict(x, n, order, res);
  for (let i = order; i < n; i++) res[i] = res[i] < 0 ? -2 * res[i] - 1 : 2 * res[i];
  // Quiet and loud parts of a block get their own parameter
  const wide = bps > 17, max = wide ? 30 : 14, head = wide ? 5 : 4;
  let po = 0;
  while (po < 6 && !(n & ((2 << po) - 1)) && n >> (po + 1) > order) po++;
  let sums = [];
  for (let p = 0, size = n >> po; p < 1 << po; p++) { let s = 0; for (let i = p ? p * size : order, e = (p + 1) * size; i < e; i++) s += res[i]; sums.push(s); }
  let best = null;
  for (let o = po; o >= 0; o--) {
    const size = n >> o; let bits = 0;
    const ks = sums.map((s, p) => { const c = size - (p ? 0 : order), k = bestRice(s, c, max); bits += head + riceBits(s, c, k); return k; });
    if (!best || bits < best.bits) best = { bits, o, ks };
    sums = sums.filter((_, i) => i % 2 === 0).map((s, i) => s + (sums[2 * i + 1] || 0));
  }
  w.put(wide ? 1 : 0, 2); w.put(best.o, 4);
  const size = n >> best.o;
  best.ks.forEach((k, p) => {
    w.put(k, head);
    for (let i = p ? p * size : order, e = (p + 1) * size; i < e; i++) {
      const v = res[i], q = k ? Math.floor(v / 2 ** k) : v;
      w.zeros(q); w.put(1, 1); if (k) w.put(v & (2 ** k - 1), k);
    }
  });
}

function utf8(w, v) {
  if (v < 0x80) { w.put(v, 8); return; }
  let extra = 1; while (v >= 2 ** (6 * extra + 6 - extra)) extra++;
  w.put((0xff00 >> (extra + 1)) & 0xff | Math.floor(v / 2 ** (6 * extra)), 8);
  for (let i = extra - 1; i >= 0; i--) w.put(0x80 | (Math.floor(v / 2 ** (6 * i)) & 0x3f), 8);
}

/** Planar Float32 channels (1 or 2) → a FLAC file. tags: { TITLE: '…' }. */
export function encodeFlac(chs, sampleRate, { bits = 16, tags = {}, onProgress = () => {} } = {}) {
  const n = chs[0].length, nch = Math.min(2, chs.length), hi = 2 ** (bits - 1) - 1;
  const w = new Bits(Math.max(1 << 16, Math.ceil(n * nch * bits / 8 * 0.7)));
  const text = s => new TextEncoder().encode(s), raw = b => { for (const v of b) w.put(v, 8); }, le = v => raw([v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]);
  raw(text('fLaC'));
  const list = Object.entries(tags).filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => text(`${k}=${String(v).trim()}`)), vendor = text('Audio Studio');
  w.put(0, 8); w.put(34, 24);
  w.put(BLOCK, 16); w.put(BLOCK, 16); w.put(0, 24); w.put(0, 24);
  w.put(sampleRate, 20); w.put(nch - 1, 3); w.put(bits - 1, 5); w.put(Math.floor(n / 2 ** 32), 4); w.put(n >>> 0, 32);
  for (let i = 0; i < 16; i++) w.put(0, 8);                  // no checksum of the sound: allowed
  w.put(0x84, 8); w.put(8 + vendor.length + list.reduce((s, b) => s + 4 + b.length, 0), 24);
  le(vendor.length); raw(vendor); le(list.length); for (const b of list) { le(b.length); raw(b); }

  const x = chs.slice(0, nch).map(() => new Int32Array(BLOCK)), mid = new Int32Array(BLOCK), side = new Int32Array(BLOCK), res = new Float64Array(BLOCK);
  for (let at = 0, frame = 0; at < n; at += BLOCK, frame++) {
    const len = Math.min(BLOCK, n - at), start = w.n;
    for (let c = 0; c < nch; c++) for (let i = 0; i < len; i++) { const s = chs[c][at + i]; x[c][i] = s >= 1 ? hi : s <= -1 ? -hi - 1 : Math.round(s * (s < 0 ? hi + 1 : hi)); }
    let use = x.map(c => ({ x: c, bps: bits, ...bestOrder(c, len) })), mode = nch - 1;
    if (nch === 2) {
      for (let i = 0; i < len; i++) { mid[i] = (x[0][i] + x[1][i]) >> 1; side[i] = x[0][i] - x[1][i]; }
      const m = { x: mid, bps: bits, ...bestOrder(mid, len) }, s = { x: side, bps: bits + 1, ...bestOrder(side, len) }, [l, r] = use;
      const ways = [[mode, l, r], [8, l, s], [9, s, r], [10, m, s]].sort((a, b) => a[1].cost + a[2].cost - b[1].cost - b[2].cost)[0];
      mode = ways[0]; use = ways.slice(1);
    }
    w.put(0xfff8, 16); w.put(len === BLOCK ? 12 : 7, 4); w.put(0, 4); w.put(mode, 4); w.put(bits === 24 ? 6 : 4, 3); w.put(0, 1);
    utf8(w, frame);
    if (len !== BLOCK) w.put(len - 1, 16);
    let c8 = 0; for (let i = start; i < w.n; i++) c8 = CRC8[c8 ^ w.buf[i]];
    w.put(c8, 8);
    for (const u of use) subframe(w, u.x, len, u.bps, u.order, res);
    w.align();
    let c16 = 0; for (let i = start; i < w.n; i++) c16 = ((c16 << 8) & 0xffff) ^ CRC16[(c16 >> 8) ^ w.buf[i]];
    w.put(c16, 16);
    if (frame % 64 === 0) onProgress(at / n);
  }
  onProgress(1);
  return w.buf.slice(0, w.n);
}
