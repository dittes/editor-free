// crypto.js
// Checksums and ciphers for ZIP, written to work in steps on large files:
// CRC-32, AES in the little-endian counter mode WinZip uses (Web Crypto only counts
// big-endian), HMAC-SHA1, PBKDF2 and the old ZipCrypto cipher.

// ─── CRC-32 ───────────────────────────────────────────────────────────────────

const CRC = (() => {
  const t = Array.from({ length: 8 }, () => new Int32Array(256));
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
    t[0][i] = c;
  }
  for (let i = 0; i < 256; i++) for (let k = 1; k < 8; k++) t[k][i] = (t[k - 1][i] >>> 8) ^ t[0][t[k - 1][i] & 255];
  return t;
})();

/** Continues a CRC-32; start with 0. The result is an unsigned number. */
export function crc32(buf, crc = 0) {
  const [T0, T1, T2, T3, T4, T5, T6, T7] = CRC;
  let c = ~crc, i = 0;
  for (const end = buf.length - 7; i < end; i += 8) {
    c ^= buf[i] | buf[i + 1] << 8 | buf[i + 2] << 16 | buf[i + 3] << 24;
    c = T7[c & 255] ^ T6[c >>> 8 & 255] ^ T5[c >>> 16 & 255] ^ T4[c >>> 24] ^ T3[buf[i + 4]] ^ T2[buf[i + 5]] ^ T1[buf[i + 6]] ^ T0[buf[i + 7]];
  }
  for (; i < buf.length; i++) c = (c >>> 8) ^ T0[(c ^ buf[i]) & 255];
  return ~c >>> 0;
}

// ─── SHA-1, HMAC and PBKDF2 ───────────────────────────────────────────────────

const W = new Int32Array(80);
/** One SHA-1 block. `w` holds the 16 message words in its first entries and is overwritten. */
function sha1Block(h, w) {
  for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = x << 1 | x >>> 31; }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
  for (let i = 0; i < 80; i++) {
    const f = i < 20 ? (b & c | ~b & d) + 0x5A827999 : i < 40 ? (b ^ c ^ d) + 0x6ED9EBA1 : i < 60 ? (b & c | b & d | c & d) + 0x8F1BBCDC : (b ^ c ^ d) + 0xCA62C1D6;
    const x = (a << 5 | a >>> 27) + f + e + w[i] | 0;
    e = d; d = c; c = b << 30 | b >>> 2; b = a; a = x;
  }
  h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
}
const IV = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];

class Sha1 {
  constructor(state = IV, length = 0) { this.h = Int32Array.from(state); this.buf = new Uint8Array(64); this.n = 0; this.length = length; }
  block(b, o) {
    for (let i = 0; i < 16; i++, o += 4) W[i] = b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3];
    sha1Block(this.h, W);
  }
  update(d) {
    this.length += d.length;
    let o = 0;
    if (this.n) {
      o = Math.min(64 - this.n, d.length);
      this.buf.set(d.subarray(0, o), this.n);
      this.n += o;
      if (this.n < 64) return this;
      this.block(this.buf, 0); this.n = 0;
    }
    for (; o + 64 <= d.length; o += 64) this.block(d, o);
    if (o < d.length) { this.buf.set(d.subarray(o)); this.n = d.length - o; }
    return this;
  }
  digest() {
    const len = this.length, pad = new Uint8Array((this.n < 56 ? 64 : 128) - this.n);
    pad[0] = 0x80;
    const v = new DataView(pad.buffer);
    v.setUint32(pad.length - 8, Math.floor(len / 0x20000000)); v.setUint32(pad.length - 4, len * 8 >>> 0);
    this.update(pad);
    const out = new Uint8Array(20), o = new DataView(out.buffer);
    for (let i = 0; i < 5; i++) o.setInt32(i * 4, this.h[i]);
    return out;
  }
}

export class Hmac {
  constructor(key) {
    if (key.length > 64) key = new Sha1().update(key).digest();
    const pad = x => { const p = new Uint8Array(64).fill(x); key.forEach((b, i) => { p[i] ^= b; }); return new Sha1().update(p); };
    this.inner = pad(0x36); this.outer = pad(0x5c);
    this.i0 = this.inner.h.slice(); this.o0 = this.outer.h.slice();
  }
  update(d) { this.inner.update(d); return this; }
  digest() { return this.outer.update(this.inner.digest()).digest(); }
}

export function pbkdf2(password, salt, rounds, length) {
  const mac = new Hmac(password), out = new Uint8Array(length), view = new DataView(out.buffer), w = new Int32Array(80), h = new Int32Array(5), acc = new Int32Array(5);
  // Every step after the first hashes exactly 20 bytes on top of a prepared 64-byte key block.
  const step = from => {
    for (let i = 0; i < 5; i++) w[i] = h[i];
    w[5] = 0x80000000 | 0; w.fill(0, 6, 15); w[15] = 84 * 8;
    h.set(from); sha1Block(h, w);
  };
  for (let n = 1, pos = 0; pos < length; n++, pos += 20) {
    const u = new Hmac(password).update(salt).update(Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n)).digest(), uv = new DataView(u.buffer);
    for (let i = 0; i < 5; i++) acc[i] = h[i] = uv.getInt32(i * 4);
    for (let r = 1; r < rounds; r++) { step(mac.i0); step(mac.o0); for (let i = 0; i < 5; i++) acc[i] ^= h[i]; }
    for (let i = 0; i < 20 && pos + i < length; i++) view.setUint8(pos + i, acc[i >> 2] >>> (24 - (i & 3) * 8));
  }
  return out;
}

// ─── AES (encryption only, which is all counter mode needs) ───────────────────

const SBOX = new Uint8Array(256), T = Array.from({ length: 4 }, () => new Int32Array(256));
(() => {
  let p = 1, q = 1;
  do {
    p ^= p << 1 ^ (p & 0x80 ? 0x11B : 0); p &= 255;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 0x80) q ^= 0x09;
    SBOX[p] = q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4) ^ 0x63;
  } while (p !== 1);
  SBOX[0] = 0x63;
  for (let i = 0; i < 256; i++) {
    const s = SBOX[i], s2 = (s << 1 ^ (s & 0x80 ? 0x11B : 0)) & 255;
    const x = s2 << 24 | s << 16 | s << 8 | s ^ s2;
    for (let k = 0; k < 4; k++) T[k][i] = x >>> 8 * k | x << 32 - 8 * k;
    T[0][i] = x;
  }
})();

function expandKey(key) {
  const nk = key.length / 4, rounds = nk + 6, w = new Int32Array(4 * (rounds + 1)), v = new DataView(key.buffer, key.byteOffset, key.length);
  const sub = x => SBOX[x >>> 24] << 24 | SBOX[x >>> 16 & 255] << 16 | SBOX[x >>> 8 & 255] << 8 | SBOX[x & 255];
  let rcon = 1;
  for (let i = 0; i < w.length; i++) {
    if (i < nk) { w[i] = v.getInt32(i * 4); continue; }
    let x = w[i - 1];
    if (i % nk === 0) { x = sub(x << 8 | x >>> 24) ^ rcon << 24; rcon = rcon << 1 ^ (rcon & 0x80 ? 0x11B : 0); }
    else if (nk > 6 && i % nk === 4) x = sub(x);
    w[i] = w[i - nk] ^ x;
  }
  return w;
}

/** AES-CTR as WinZip uses it: a little-endian counter that starts at 1. Works in place. */
export class AesCtr {
  constructor(key) { this.w = expandKey(key); this.n = 0; this.pad = new Uint8Array(16); this.used = 16; }
  next() {
    const { w, pad } = this, [A, B, C, D] = T, last = w.length - 4, n = ++this.n, hi = Math.floor(n / 0x100000000);
    const swap = x => (x << 24 | (x & 0xff00) << 8 | x >>> 8 & 0xff00 | x >>> 24);
    let a = swap(n | 0) ^ w[0], b = swap(hi) ^ w[1], c = w[2], d = w[3];
    for (let i = 4; i < last; i += 4) {
      const e = A[a >>> 24] ^ B[b >>> 16 & 255] ^ C[c >>> 8 & 255] ^ D[d & 255] ^ w[i];
      const f = A[b >>> 24] ^ B[c >>> 16 & 255] ^ C[d >>> 8 & 255] ^ D[a & 255] ^ w[i + 1];
      const g = A[c >>> 24] ^ B[d >>> 16 & 255] ^ C[a >>> 8 & 255] ^ D[b & 255] ^ w[i + 2];
      d = A[d >>> 24] ^ B[a >>> 16 & 255] ^ C[b >>> 8 & 255] ^ D[c & 255] ^ w[i + 3];
      a = e; b = f; c = g;
    }
    const put = (o, p, q, r, s, k) => {
      pad[o] = SBOX[p >>> 24] ^ k >>> 24; pad[o + 1] = SBOX[q >>> 16 & 255] ^ k >>> 16; pad[o + 2] = SBOX[r >>> 8 & 255] ^ k >>> 8; pad[o + 3] = SBOX[s & 255] ^ k;
    };
    put(0, a, b, c, d, w[last]); put(4, b, c, d, a, w[last + 1]); put(8, c, d, a, b, w[last + 2]); put(12, d, a, b, c, w[last + 3]);
    this.used = 0;
  }
  apply(buf) {
    const { pad } = this;
    let i = 0;
    while (i < buf.length) {
      if (this.used === 16) this.next();
      if (this.used === 0 && i + 16 <= buf.length) { for (let k = 0; k < 16; k++) buf[i + k] ^= pad[k]; i += 16; this.used = 16; } else buf[i++] ^= pad[this.used++];
    }
    return buf;
  }
}

export const SALT = { 1: 8, 2: 12, 3: 16 };
/** Keys for WinZip AES. strength: 1 = 128, 2 = 192, 3 = 256 bits. */
export function aesKeys(password, salt, strength) {
  const n = 8 + strength * 8, k = pbkdf2(password, salt, 1000, 2 * n + 2);
  return { cipher: new AesCtr(k.slice(0, n)), mac: new Hmac(k.slice(n, 2 * n)), check: k.slice(2 * n) };
}

// ─── ZipCrypto ────────────────────────────────────────────────────────────────

export class ZipCrypto {
  constructor(password) { this.a = 0x12345678; this.b = 0x23456789; this.c = 0x34567890; for (const x of password) this.step(x); }
  step(x) {
    const T0 = CRC[0];
    this.a = this.a >>> 8 ^ T0[(this.a ^ x) & 255];
    this.b = Math.imul(this.b + (this.a & 255), 134775813) + 1 | 0;
    this.c = this.c >>> 8 ^ T0[(this.c ^ this.b >>> 24) & 255];
  }
  key() { const t = (this.c | 2) & 0xffff; return Math.imul(t, t ^ 1) >>> 8 & 255; }
  decrypt(buf) { for (let i = 0; i < buf.length; i++) this.step(buf[i] ^= this.key()); return buf; }
  encrypt(buf) { for (let i = 0; i < buf.length; i++) { const p = buf[i]; buf[i] = p ^ this.key(); this.step(p); } return buf; }
}
