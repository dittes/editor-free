// worker.js
// Background work on whole files: search, checksums, comparison and
// statistics. Files arrive as Blobs and are read in chunks, so even very
// large files never sit in memory at once.

import { findInChunk, crc32, MD5, SHA1, SHA256, entropy } from './ops.js';

const CHUNK = 8 * 1024 * 1024;
let cancelled = new Set();

self.onmessage = async e => {
  const msg = e.data;
  if (msg.op === 'cancel') { cancelled.add(msg.id); return; }
  try {
    const result = await OPS[msg.op](msg, f => self.postMessage({ id: msg.id, progress: f }), () => cancelled.has(msg.id));
    self.postMessage({ id: msg.id, result });
  } catch (err) {
    self.postMessage({ id: msg.id, error: err.message || String(err), cancelled: err.cancelled });
  } finally { cancelled.delete(msg.id); }
};

function checkCancel(isCancelled) {
  if (isCancelled()) { const e = new Error('Cancelled'); e.cancelled = true; throw e; }
}

async function readRange(blob, a, b) {
  return new Uint8Array(await blob.slice(a, b).arrayBuffer());
}

const OPS = {
  /** All matches of a pattern: { offsets, truncated } */
  async search({ blob, pattern, max = 100000, nonOverlap = false }, progress, isCancelled) {
    const n = pattern.bytes.length;
    const out = [];
    for (let pos = 0; pos < blob.size; pos += CHUNK) {
      checkCancel(isCancelled);
      await tick();
      const data = await readRange(blob, pos, Math.min(blob.size, pos + CHUNK + n - 1));
      const local = [];
      // Matches that start inside this chunk; the overlap only completes them
      findInChunk(data, pattern, 0, Math.min(CHUNK - 1, data.length - n), local, max - out.length, nonOverlap);
      for (const i of local) {
        const at = pos + i;
        if (nonOverlap && out.length && at < out[out.length - 1] + n) continue;
        out.push(at);
      }
      progress(Math.min(1, (pos + CHUNK) / blob.size));
      if (out.length >= max) return { offsets: out, truncated: true };
    }
    return { offsets: out, truncated: false };
  },

  /** Checksums of a blob: { crc32, md5, sha1, sha256 } (hex strings). */
  async hash({ blob, algos = ['crc32', 'md5', 'sha1', 'sha256'] }, progress, isCancelled) {
    const res = {};
    // Web Crypto does SHA in one call; use it when the data fits comfortably in memory
    const useSubtle = blob.size <= 256 * 1024 * 1024 && self.crypto?.subtle;
    const js = {};
    if (algos.includes('md5')) js.md5 = new MD5();
    if (!useSubtle && algos.includes('sha1')) js.sha1 = new SHA1();
    if (!useSubtle && algos.includes('sha256')) js.sha256 = new SHA256();
    let crc = 0;
    const whole = useSubtle ? new Uint8Array(blob.size) : null;
    for (let pos = 0; pos < blob.size || pos === 0; pos += CHUNK) {
      checkCancel(isCancelled);
      const data = await readRange(blob, pos, Math.min(blob.size, pos + CHUNK));
      if (algos.includes('crc32')) crc = crc32(data, crc);
      for (const h of Object.values(js)) h.update(data);
      if (whole) whole.set(data, pos);
      progress(blob.size ? Math.min(1, (pos + CHUNK) / blob.size) * (useSubtle ? 0.85 : 1) : 1);
      if (!blob.size) break;
    }
    if (algos.includes('crc32')) res.crc32 = crc.toString(16).padStart(8, '0');
    for (const [k, h] of Object.entries(js)) res[k] = h.digest();
    if (useSubtle) {
      for (const [k, name] of [['sha1', 'SHA-1'], ['sha256', 'SHA-256']]) {
        if (!algos.includes(k)) continue;
        const d = new Uint8Array(await crypto.subtle.digest(name, whole));
        res[k] = [...d].map(b => b.toString(16).padStart(2, '0')).join('');
      }
    }
    return res;
  },

  /** Byte-by-byte comparison: { ranges: [[start,end]], count, truncated, sizeA, sizeB } */
  async diff({ a, b, max = 100000 }, progress, isCancelled) {
    const ranges = [];
    let count = 0, open = -1;
    const common = Math.min(a.size, b.size);
    for (let pos = 0; pos < common; pos += CHUNK) {
      checkCancel(isCancelled);
      const end = Math.min(common, pos + CHUNK);
      const [x, y] = await Promise.all([readRange(a, pos, end), readRange(b, pos, end)]);
      for (let i = 0; i < x.length; i++) {
        if (x[i] !== y[i]) {
          count++;
          if (open < 0) open = pos + i;
        } else if (open >= 0) {
          if (ranges.length < max) ranges.push([open, pos + i]);
          open = -1;
        }
      }
      progress(end / Math.max(1, common));
    }
    if (open >= 0 && ranges.length < max) ranges.push([open, common]);
    if (a.size !== b.size) {
      const last = ranges[ranges.length - 1];
      if (last && last[1] === common) last[1] = Math.max(a.size, b.size);
      else if (ranges.length < max) ranges.push([common, Math.max(a.size, b.size)]);
      count += Math.abs(a.size - b.size);
    }
    return { ranges, count, truncated: ranges.length >= max, sizeA: a.size, sizeB: b.size };
  },

  /** Byte histogram and entropy per block. */
  async stats({ blob, blocks = 256 }, progress, isCancelled) {
    const hist = new Array(256).fill(0);
    const blockSize = Math.max(1, Math.ceil(blob.size / blocks));
    const ent = [];
    let bh = new Array(256).fill(0), bn = 0;
    for (let pos = 0; pos < blob.size; pos += CHUNK) {
      checkCancel(isCancelled);
      const data = await readRange(blob, pos, Math.min(blob.size, pos + CHUNK));
      for (let i = 0; i < data.length; i++) {
        const v = data[i];
        hist[v]++; bh[v]++; bn++;
        if (bn === blockSize) { ent.push(entropy(bh, bn)); bh = new Array(256).fill(0); bn = 0; }
      }
      progress(Math.min(1, (pos + CHUNK) / blob.size));
    }
    if (bn) ent.push(entropy(bh, bn));
    return { hist, entropy: entropy(hist, blob.size), blocks: ent, blockSize };
  },

  /** Readable text in the file: ASCII with UTF-8 letters, and UTF-16 (little endian). */
  async strings({ blob, min = 5, max = 300000 }, progress, isCancelled) {
    const found = [], TAIL = 4096, u8 = new TextDecoder(), u16 = new TextDecoder('utf-16le');
    const plain = c => (c >= 0x20 && c < 0x7f) || c === 9;
    for (let pos = 0; pos < blob.size && found.length < max;) {
      checkCancel(isCancelled);
      const stop = Math.min(blob.size, pos + CHUNK), d = await readRange(blob, pos, Math.min(blob.size, stop + TAIL));
      const size = i => {                       // bytes of the character at i, 0 when it is not text
        const c = d[i];
        if (plain(c)) return 1;
        const c1 = d[i + 1], c2 = d[i + 2], more = x => x >= 0x80 && x < 0xc0;
        if (c >= 0xc3 && c <= 0xdf && more(c1)) return 2;
        if (c === 0xc2 && c1 >= 0xa1 && c1 < 0xc0) return 2;
        if (c >= 0xe1 && c <= 0xed && more(c1) && more(c2)) return 3;
        return 0;
      };
      let i = 0;
      const end = stop - pos;
      while (i < end && found.length < max) {
        let j = i, n = 0;
        while (plain(d[j]) && d[j + 1] === 0) { j += 2; n++; }
        if (n >= min) { found.push({ at: pos + i, n: j - i, wide: true, text: u16.decode(d.subarray(i, Math.min(j, i + 400))) }); i = j; continue; }
        let k, ascii = 0;
        j = i; n = 0;
        while ((k = size(j)) && !(d[j + 1] === 0 && plain(d[j + 2]) && d[j + 3] === 0 && plain(d[j + 4]) && d[j + 5] === 0)) { j += k; n++; if (k === 1) ascii++; }
        // random bytes often look like accented letters: real text is mostly plain
        if (n >= min && ascii * 2 >= n) found.push({ at: pos + i, n: j - i, wide: false, text: u8.decode(d.subarray(i, Math.min(j, i + 200))) });
        i = Math.max(j, i + 1);
      }
      pos = Math.max(stop, pos + i);
      progress(Math.min(1, pos / blob.size));
    }
    return { found, full: found.length >= max };
  },
};

const tick = () => new Promise(r => setTimeout(r, 0));
