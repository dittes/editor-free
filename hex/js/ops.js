// ops.js
// Pure byte operations: no DOM, no state. Used by the UI and by worker.js.

// ─── Hex text ─────────────────────────────────────────────────────────────────

export const HEX = '0123456789ABCDEF';
export const hex2 = (b, upper = true) => (upper ? HEX[b >> 4] + HEX[b & 15] : (HEX[b >> 4] + HEX[b & 15]).toLowerCase());

/**
 * Parse a hex pattern such as "4F 6B ?? 0x1F a?" into bytes and a mask.
 * "??" matches any byte, "?" in one nibble matches any value of that nibble.
 * Returns null if the text is not valid hex.
 */
export function parseHexPattern(text) {
  const clean = String(text).replace(/0x/gi, '').replace(/[\s,;:\-]+/g, '');
  if (!clean || clean.length % 2 || /[^0-9a-f?]/i.test(clean)) return null;
  const n = clean.length / 2;
  const bytes = new Uint8Array(n), mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const hi = clean[2 * i], lo = clean[2 * i + 1];
    let v = 0, m = 0;
    if (hi !== '?') { v |= parseInt(hi, 16) << 4; m |= 0xF0; }
    if (lo !== '?') { v |= parseInt(lo, 16); m |= 0x0F; }
    bytes[i] = v; mask[i] = m;
  }
  return { bytes, mask, wild: mask.some(m => m !== 0xFF) };
}

/** Parse plain hex (no wildcards). Returns null if invalid. */
export function parseHex(text) {
  const p = parseHexPattern(text);
  return p && !p.wild ? p.bytes : null;
}

export function toHexString(bytes, sep = ' ', upper = true) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += (i && sep ? sep : '') + hex2(bytes[i], upper);
  return s;
}

/** Parse "0x1F", "1Fh", "$1F", "#31" (decimal), "31" (in the given base), "+10" / "-0x10" relative. */
export function parseOffset(text, { base = 'hex', current = 0, size = Infinity } = {}) {
  let s = String(text).trim().replace(/[\s_]/g, '');
  if (!s) return null;
  let rel = 0;
  if (s[0] === '+' || s[0] === '-') { rel = s[0] === '+' ? 1 : -1; s = s.slice(1); }
  let b = base === 'dec' ? 10 : 16;
  if (/^0x/i.test(s)) { b = 16; s = s.slice(2); }
  else if (/h$/i.test(s) && /^[0-9a-f]+h$/i.test(s)) { b = 16; s = s.slice(0, -1); }
  else if (s[0] === '$') { b = 16; s = s.slice(1); }
  else if (s[0] === '#') { b = 10; s = s.slice(1); }
  if (!s || (b === 16 ? /[^0-9a-f]/i : /[^0-9]/).test(s)) return null;
  const v = parseInt(s, b);
  if (!Number.isFinite(v)) return null;
  const off = rel ? current + rel * v : v;
  if (off < 0 || off > size) return null;
  return off;
}

// ─── Text encodings ───────────────────────────────────────────────────────────

export const ENCODINGS = [
  ['ascii', 'ASCII'], ['iso-8859-1', 'ISO-8859-1 (Latin-1)'], ['utf-8', 'UTF-8'], ['utf-16le', 'UTF-16 LE'], ['utf-16be', 'UTF-16 BE'],
];

const LATIN1 = Array.from({ length: 256 }, (_, b) => {
  if (b < 0x20 || b === 0x7F || (b >= 0x80 && b < 0xA0)) return '.';
  if (b === 0xAD) return '-';
  return String.fromCharCode(b);
});
const ASCII = LATIN1.map((c, b) => (b < 0x80 ? c : '.'));

const printable = cp => cp >= 0x20 && cp !== 0x7F && !(cp >= 0x80 && cp < 0xA0) && !(cp >= 0xD800 && cp < 0xE000) && cp !== 0xFFFD && cp !== 0xFEFF && !(cp >= 0x2028 && cp <= 0x202F) && cp !== 0xAD;

/**
 * Text column cells for a row. bytes holds the row plus up to 3 bytes of
 * context before (`lead`) and after, so multi-byte characters that cross row
 * boundaries still decode. Returns one {ch, span} per byte of the row:
 * span > 1 for the first byte of a character, 0 for its continuation bytes.
 */
export function decodeCells(bytes, lead, count, encoding, absStart) {
  const out = new Array(count);
  if (encoding === 'ascii' || encoding === 'iso-8859-1') {
    const table = encoding === 'ascii' ? ASCII : LATIN1;
    for (let i = 0; i < count; i++) out[i] = { ch: table[bytes[lead + i]], span: 1 };
    return out;
  }
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const le = encoding === 'utf-16le';
    for (let i = 0; i < count; i++) {
      const abs = absStart + i;
      if (abs % 2) { out[i] = out[i] || { ch: '', span: 0 }; continue; }
      const j = lead + i;
      if (j + 1 >= bytes.length) { out[i] = { ch: '.', span: 1 }; continue; }
      const u = le ? bytes[j] | (bytes[j + 1] << 8) : (bytes[j] << 8) | bytes[j + 1];
      let ch = '.';
      if (u >= 0xD800 && u < 0xDC00 && j + 3 < bytes.length) {
        const u2 = le ? bytes[j + 2] | (bytes[j + 3] << 8) : (bytes[j + 2] << 8) | bytes[j + 3];
        if (u2 >= 0xDC00 && u2 < 0xE000) ch = String.fromCodePoint(0x10000 + ((u - 0xD800) << 10) + (u2 - 0xDC00));
      } else if (printable(u)) ch = String.fromCharCode(u);
      out[i] = { ch, span: 2 };
      if (i + 1 < count) out[i + 1] = { ch: '', span: 0 };
    }
    if (absStart % 2 && count) out[0] = { ch: '', span: 0 };
    return out;
  }
  // UTF-8: walk characters from the start of the context so a character that
  // began in the previous row is recognised; cells it covers here are continuations.
  for (let i = 0; i < count; i++) out[i] = { ch: '.', span: 1 };
  for (let j = 0; j < lead + count;) {
    const b = bytes[j];
    let len = utf8Len(b), ch = '.';
    if (len === 1) ch = b >= 0x20 && b !== 0x7F ? String.fromCharCode(b) : '.';
    else if (len > 1 && j + len <= bytes.length) {
      let ok = true;
      for (let k = 1; k < len; k++) if ((bytes[j + k] & 0xC0) !== 0x80) ok = false;
      let cp = b & (0xFF >> (len + 1));
      for (let k = 1; ok && k < len; k++) cp = (cp << 6) | (bytes[j + k] & 0x3F);
      if (ok && cp >= [0, 0, 0x80, 0x800, 0x10000][len] && cp <= 0x10FFFF) ch = printable(cp) ? String.fromCodePoint(cp) : '.';
      else len = 1;
    } else len = 1;
    for (let k = 0; k < len; k++) {
      const cell = j + k - lead;
      if (cell >= 0 && cell < count) out[cell] = k === 0 ? { ch, span: len } : { ch: '', span: 0 };
    }
    j += len;
  }
  return out;
}

function utf8Len(b) {
  if (b < 0x80) return 1;
  if (b >= 0xC2 && b < 0xE0) return 2;
  if (b >= 0xE0 && b < 0xF0) return 3;
  if (b >= 0xF0 && b < 0xF5) return 4;
  return 0;
}

/** Encode text in one of ENCODINGS. Characters that ASCII/Latin-1 cannot hold become "?". */
export function encodeText(text, encoding = 'utf-8') {
  if (encoding === 'utf-8') return new TextEncoder().encode(text);
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      const u = text.charCodeAt(i);
      if (encoding === 'utf-16le') { out[2 * i] = u & 255; out[2 * i + 1] = u >> 8; } else { out[2 * i] = u >> 8; out[2 * i + 1] = u & 255; }
    }
    return out;
  }
  const max = encoding === 'ascii' ? 0x7F : 0xFF;
  const out = [];
  for (const ch of text) { const c = ch.codePointAt(0); out.push(c <= max ? c : 0x3F); }
  return new Uint8Array(out);
}

export function decodeText(bytes, encoding = 'utf-8') {
  if (encoding === 'ascii') return [...bytes].map(b => (b < 0x80 ? String.fromCharCode(b) : '�')).join('');
  if (encoding === 'iso-8859-1') return [...bytes].map(b => String.fromCharCode(b)).join('');
  return new TextDecoder(encoding).decode(bytes);
}

// ─── Checksums ────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

/** CRC-32 (IEEE, as zlib.crc32). Pass the previous value to continue. */
export function crc32(bytes, prev = 0) {
  let c = (prev ^ 0xFFFFFFFF) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Incremental hashes. MD5, SHA-1 and SHA-256 in plain JS for streaming large files. */
export class MD5 {
  constructor() { this.h = new Uint32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476]); this.buf = new Uint8Array(64); this.bl = 0; this.len = 0; }
  update(d) { feed(this, d, block => md5Block(this.h, block)); return this; }
  digest() { return finish(this, true, block => md5Block(this.h, block), () => wordsLE(this.h)); }
}
export class SHA1 {
  constructor() { this.h = new Uint32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0]); this.w = new Uint32Array(80); this.buf = new Uint8Array(64); this.bl = 0; this.len = 0; }
  update(d) { feed(this, d, block => sha1Block(this.h, this.w, block)); return this; }
  digest() { return finish(this, false, block => sha1Block(this.h, this.w, block), () => wordsBE(this.h)); }
}
export class SHA256 {
  constructor() { this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]); this.w = new Uint32Array(64); this.buf = new Uint8Array(64); this.bl = 0; this.len = 0; }
  update(d) { feed(this, d, block => sha256Block(this.h, this.w, block)); return this; }
  digest() { return finish(this, false, block => sha256Block(this.h, this.w, block), () => wordsBE(this.h)); }
}

function feed(st, d, block) {
  let i = 0;
  st.len += d.length;
  if (st.bl) {
    const n = Math.min(64 - st.bl, d.length);
    st.buf.set(d.subarray(0, n), st.bl); st.bl += n; i = n;
    if (st.bl === 64) { block(st.buf); st.bl = 0; }
  }
  for (; i + 64 <= d.length; i += 64) block(d.subarray(i, i + 64));
  if (i < d.length) { st.buf.set(d.subarray(i), 0); st.bl = d.length - i; }
}

function finish(st, le, block, out) {
  const bits = st.len * 8;
  const pad = new Uint8Array(((st.bl < 56 ? 56 : 120) - st.bl) + 8);
  pad[0] = 0x80;
  const n = pad.length;
  const hi = Math.floor(bits / 2 ** 32), lo = bits >>> 0;
  for (let k = 0; k < 4; k++) {
    if (le) { pad[n - 8 + k] = (lo >>> (8 * k)) & 255; pad[n - 4 + k] = (hi >>> (8 * k)) & 255; }
    else { pad[n - 1 - k] = (lo >>> (8 * k)) & 255; pad[n - 5 - k] = (hi >>> (8 * k)) & 255; }
  }
  const len = st.len;
  feed(st, pad, block);
  st.len = len;
  return out();
}

const wordsLE = h => [...h].map(w => [0, 8, 16, 24].map(s => hex2((w >>> s) & 255, false)).join('')).join('');
const wordsBE = h => [...h].map(w => (w >>> 0).toString(16).padStart(8, '0')).join('');

const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const M = new Uint32Array(16);
function md5Block(h, b) {
  for (let i = 0; i < 16; i++) M[i] = b[4 * i] | (b[4 * i + 1] << 8) | (b[4 * i + 2] << 16) | (b[4 * i + 3] << 24);
  let [a, bb, c, d] = h;
  for (let i = 0; i < 64; i++) {
    let f, g;
    if (i < 16) { f = (bb & c) | (~bb & d); g = i; }
    else if (i < 32) { f = (d & bb) | (~d & c); g = (5 * i + 1) % 16; }
    else if (i < 48) { f = bb ^ c ^ d; g = (3 * i + 5) % 16; }
    else { f = c ^ (bb | ~d); g = (7 * i) % 16; }
    const tmp = d; d = c; c = bb;
    const x = (a + f + MD5_K[i] + M[g]) >>> 0;
    bb = (bb + ((x << MD5_S[i]) | (x >>> (32 - MD5_S[i])))) >>> 0;
    a = tmp;
  }
  h[0] += a; h[1] += bb; h[2] += c; h[3] += d;
}

const rotl = (x, n) => (x << n) | (x >>> (32 - n));
function sha1Block(h, w, b) {
  for (let i = 0; i < 16; i++) w[i] = (b[4 * i] << 24) | (b[4 * i + 1] << 16) | (b[4 * i + 2] << 8) | b[4 * i + 3];
  for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
  let [a, bb, c, d, e] = h;
  for (let i = 0; i < 80; i++) {
    const f = i < 20 ? (bb & c) | (~bb & d) : i < 40 ? bb ^ c ^ d : i < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d;
    const k = i < 20 ? 0x5A827999 : i < 40 ? 0x6ED9EBA1 : i < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
    const tmp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
    e = d; d = c; c = rotl(bb, 30) >>> 0; bb = a; a = tmp;
  }
  h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e;
}

const K256 = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const rotr = (x, n) => (x >>> n) | (x << (32 - n));
function sha256Block(h, w, b) {
  for (let i = 0; i < 16; i++) w[i] = (b[4 * i] << 24) | (b[4 * i + 1] << 16) | (b[4 * i + 2] << 8) | b[4 * i + 3];
  for (let i = 16; i < 64; i++) {
    const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }
  let [a, bb, c, d, e, f, g, hh] = h;
  for (let i = 0; i < 64; i++) {
    const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
    hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
  }
  h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
}

// ─── Code snippets ────────────────────────────────────────────────────────────

export const SNIPPETS = [
  ['hex', 'Hex string'], ['c', 'C array'], ['python', 'Python bytes'], ['js', 'JavaScript Uint8Array'], ['base64', 'Base64'], ['dump', 'Hex dump'],
];

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text) {
  const bin = atob(String(text).replace(/[\s]/g, '').replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Format bytes as code. opts: { name, perLine, upper, offset }.
 */
export function snippet(bytes, kind, { name = 'data', perLine = 16, upper = true, offset = 0 } = {}) {
  const h = b => hex2(b, upper);
  const lines = [];
  switch (kind) {
    case 'hex': return toHexString(bytes, ' ', upper);
    case 'base64': return toBase64(bytes);
    case 'c': {
      for (let i = 0; i < bytes.length; i += perLine) lines.push('    ' + [...bytes.subarray(i, i + perLine)].map(b => `0x${h(b)}`).join(', '));
      return `const unsigned char ${name}[${bytes.length}] = {\n${lines.join(',\n')}\n};`;
    }
    case 'js': {
      for (let i = 0; i < bytes.length; i += perLine) lines.push('  ' + [...bytes.subarray(i, i + perLine)].map(b => `0x${h(b)}`).join(', '));
      return `const ${name} = new Uint8Array([\n${lines.join(',\n')}\n]);`;
    }
    case 'python': {
      for (let i = 0; i < bytes.length; i += perLine) lines.push(`    b"${[...bytes.subarray(i, i + perLine)].map(b => `\\x${hex2(b, false)}`).join('')}"`);
      return `${name} = (\n${lines.join('\n') || '    b""'}\n)`;
    }
    case 'dump': return hexDump(bytes, { perLine, upper, offset });
    default: throw new Error(`Unknown format ${kind}`);
  }
}

/** Classic hex dump (as xxd -g1 or hexdump -C). */
export function hexDump(bytes, { perLine = 16, upper = false, offset = 0 } = {}) {
  const out = [];
  for (let i = 0; i < bytes.length; i += perLine) {
    const row = bytes.subarray(i, i + perLine);
    const hx = [...row].map(b => hex2(b, upper)).join(' ').padEnd(perLine * 3 - 1, ' ');
    const tx = [...row].map(b => (b >= 0x20 && b < 0x7F ? String.fromCharCode(b) : '.')).join('');
    out.push(`${(offset + i).toString(16).padStart(8, '0')}: ${hx}  ${tx}`);
  }
  return out.join('\n');
}

// ─── Bitwise & fill ───────────────────────────────────────────────────────────

export const BIT_OPS = [['xor', 'XOR'], ['and', 'AND'], ['or', 'OR'], ['not', 'NOT'], ['shl', 'Shift left'], ['shr', 'Shift right'], ['rol', 'Rotate left'], ['ror', 'Rotate right'], ['add', 'Add'], ['sub', 'Subtract'], ['reverse', 'Reverse order'], ['swap16', 'Swap byte order (16-bit)'], ['swap32', 'Swap byte order (32-bit)']];

/**
 * Apply a byte-wise operation. operand: Uint8Array repeated over the range
 * (xor/and/or/add/sub) or a bit count (shifts and rotations).
 */
export function bitwise(bytes, op, operand) {
  const out = new Uint8Array(bytes);
  const n = out.length;
  const pat = operand instanceof Uint8Array ? operand : null;
  const k = typeof operand === 'number' ? operand & 7 : 0;
  for (let i = 0; i < n; i++) {
    const b = out[i], p = pat ? pat[i % pat.length] : 0;
    switch (op) {
      case 'xor': out[i] = b ^ p; break;
      case 'and': out[i] = b & p; break;
      case 'or': out[i] = b | p; break;
      case 'not': out[i] = ~b & 255; break;
      case 'add': out[i] = (b + p) & 255; break;
      case 'sub': out[i] = (b - p) & 255; break;
      case 'shl': out[i] = (b << k) & 255; break;
      case 'shr': out[i] = b >>> k; break;
      case 'rol': out[i] = ((b << k) | (b >>> (8 - k))) & 255; break;
      case 'ror': out[i] = ((b >>> k) | (b << (8 - k))) & 255; break;
      default: break;
    }
  }
  if (op === 'reverse') out.reverse();
  if (op === 'swap16' || op === 'swap32') {
    const w = op === 'swap16' ? 2 : 4;
    for (let i = 0; i + w <= n; i += w) out.subarray(i, i + w).reverse();
  }
  return out;
}

/** len bytes filled with a repeating pattern, or random bytes when pattern is 'random'. */
export function fillBytes(len, pattern) {
  const out = new Uint8Array(len);
  if (pattern === 'random') {
    for (let i = 0; i < len; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(len, i + 65536)));
    return out;
  }
  const p = pattern?.length ? pattern : new Uint8Array([0]);
  if (p.length === 1) return out.fill(p[0]);
  for (let i = 0; i < len; i++) out[i] = p[i % p.length];
  return out;
}

// ─── Intel HEX ────────────────────────────────────────────────────────────────

const recHex = bytes => toHexString(bytes, '', true);

/**
 * Encode bytes as Intel HEX. Uses extended linear address records (type 04)
 * above 64 KB, and ends with an EOF record.
 */
export function toIntelHex(bytes, { base = 0, perLine = 16 } = {}) {
  const lines = [];
  let upper = -1;
  const rec = (type, addr, data) => {
    const r = new Uint8Array(4 + data.length);
    r[0] = data.length; r[1] = (addr >> 8) & 255; r[2] = addr & 255; r[3] = type; r.set(data, 4);
    let sum = 0; for (const b of r) sum += b;
    lines.push(`:${recHex(r)}${hex2((-sum) & 255)}`);
  };
  for (let i = 0; i < bytes.length;) {
    const addr = base + i;
    const hi = Math.floor(addr / 65536);
    if (hi !== upper) { rec(4, 0, new Uint8Array([(hi >> 8) & 255, hi & 255])); upper = hi; }
    const lo = addr & 0xFFFF;
    const n = Math.min(perLine, bytes.length - i, 65536 - lo);
    rec(0, lo, bytes.subarray(i, i + n));
    i += n;
  }
  rec(1, 0, new Uint8Array(0));
  return lines.join('\n') + '\n';
}

/** Parse Intel HEX into a flat image. Gaps are filled with `fill`. Returns { bytes, base }. */
export function fromIntelHex(text, { fill = 0xFF } = {}) {
  const chunks = [];
  let upper = 0, seg = 0, eof = false, line = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    line++;
    const s = raw.trim();
    if (!s) continue;
    if (s[0] !== ':') throw new RecordError('Line {n}: a record must start with ":".', line);
    const r = parseHex(s.slice(1));
    if (!r || r.length < 5 || r.length !== r[0] + 5) throw new RecordError('Line {n}: the record is malformed.', line);
    let sum = 0; for (const b of r) sum += b;
    if (sum & 255) throw new RecordError('Line {n}: checksum mismatch.', line);
    const type = r[3], addr = (r[1] << 8) | r[2], data = r.subarray(4, 4 + r[0]);
    if (type === 0) chunks.push({ addr: upper + seg + addr, data });
    else if (type === 1) { eof = true; break; }
    else if (type === 2) { seg = ((data[0] << 8) | data[1]) * 16; upper = 0; }
    else if (type === 4) { upper = ((data[0] << 8) | data[1]) * 65536; seg = 0; }
  }
  if (!chunks.length) throw new RecordError('No data records found.', 0);
  return { ...flatten(chunks, fill), eof };
}

// ─── Motorola S-Record ────────────────────────────────────────────────────────

/** Encode bytes as S-Records (S1/S2/S3 picked by the highest address). */
export function toSRecord(bytes, { base = 0, perLine = 16, header = 'HEXSTUDIO' } = {}) {
  const top = base + Math.max(0, bytes.length - 1);
  const [dataType, endType, aw] = top > 0xFFFFFF ? [3, 7, 4] : top > 0xFFFF ? [2, 8, 3] : [1, 9, 2];
  const lines = [];
  const rec = (type, addr, data, w) => {
    const r = new Uint8Array(1 + w + data.length);
    r[0] = w + data.length + 1;
    for (let k = 0; k < w; k++) r[1 + k] = Math.floor(addr / 256 ** (w - 1 - k)) & 255;
    r.set(data, 1 + w);
    let sum = 0; for (const b of r) sum += b;
    lines.push(`S${type}${recHex(r)}${hex2(~sum & 255)}`);
  };
  rec(0, 0, new TextEncoder().encode(header), 2);
  let count = 0;
  for (let i = 0; i < bytes.length; i += perLine) { rec(dataType, base + i, bytes.subarray(i, i + perLine), aw); count++; }
  if (count <= 0xFFFF) rec(5, count, new Uint8Array(0), 2);
  rec(endType, base, new Uint8Array(0), aw);
  return lines.join('\n') + '\n';
}

export function fromSRecord(text, { fill = 0xFF } = {}) {
  const chunks = [];
  let line = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    line++;
    const s = raw.trim();
    if (!s) continue;
    if (s[0] !== 'S' && s[0] !== 's') throw new RecordError('Line {n}: a record must start with "S".', line);
    const type = +s[1];
    const r = parseHex(s.slice(2));
    if (!r || r.length < 3 || r.length !== r[0] + 1) throw new RecordError('Line {n}: the record is malformed.', line);
    let sum = 0; for (let k = 0; k < r.length - 1; k++) sum += r[k];
    if ((~sum & 255) !== r[r.length - 1]) throw new RecordError('Line {n}: checksum mismatch.', line);
    const aw = { 1: 2, 2: 3, 3: 4 }[type];
    if (!aw) continue;
    let addr = 0; for (let k = 0; k < aw; k++) addr = addr * 256 + r[1 + k];
    chunks.push({ addr, data: r.subarray(1 + aw, r.length - 1) });
  }
  if (!chunks.length) throw new RecordError('No data records found.', 0);
  return flatten(chunks, fill);
}

export class RecordError extends Error {
  constructor(message, line) { super(message); this.line = line; }
}

function flatten(chunks, fill) {
  let lo = Infinity, hi = 0;
  for (const c of chunks) { lo = Math.min(lo, c.addr); hi = Math.max(hi, c.addr + c.data.length); }
  if (hi - lo > 256 * 1024 * 1024) throw new RecordError('The address range is too large (over 256 MB).', 0);
  const out = new Uint8Array(hi - lo).fill(fill);
  for (const c of chunks) out.set(c.data, c.addr - lo);
  return { bytes: out, base: lo };
}

// ─── Search ───────────────────────────────────────────────────────────────────

/**
 * Build a search pattern. kind: 'hex' (with ?? wildcards) or a text encoding.
 * Case-insensitive text search masks bit 0x20 of ASCII letters.
 */
export function buildPattern(query, kind, { matchCase = true } = {}) {
  if (kind === 'hex') return parseHexPattern(query);
  if (!query) return null;
  const bytes = encodeText(query, kind === 'text' ? 'utf-8' : kind);
  const mask = new Uint8Array(bytes.length).fill(0xFF);
  if (!matchCase) {
    const step = kind === 'utf-16le' || kind === 'utf-16be' ? 2 : 1;
    const off = kind === 'utf-16be' ? 1 : 0;
    for (let i = off; i < bytes.length; i += step) {
      const b = bytes[i];
      const isLetter = (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A);
      const hiZero = step === 1 || bytes[kind === 'utf-16be' ? i - 1 : i + 1] === 0;
      if (isLetter && hiZero) { mask[i] = 0xDF; bytes[i] = b & 0xDF; }
    }
  }
  return { bytes, mask, wild: mask.some(m => m !== 0xFF) };
}

/** Find matches of a pattern in a chunk. Returns offsets relative to the chunk. */
export function findInChunk(data, pat, from, to, out, max, nonOverlap = false) {
  const { bytes: p, mask } = pat;
  const n = p.length;
  if (!n) return;
  const first = p[0], m0 = mask[0];
  const end = Math.min(to, data.length - n);
  for (let i = from; i <= end; i++) {
    if ((data[i] & m0) !== first) continue;
    let k = 1;
    for (; k < n; k++) if ((data[i + k] & mask[k]) !== p[k]) break;
    if (k === n) {
      out.push(i);
      if (out.length >= max) return;
      if (nonOverlap) i += n - 1;
    }
  }
}

// ─── Statistics ───────────────────────────────────────────────────────────────

export function entropy(hist, total) {
  if (!total) return 0;
  let e = 0;
  for (const c of hist) if (c) { const p = c / total; e -= p * Math.log2(p); }
  return e;
}
