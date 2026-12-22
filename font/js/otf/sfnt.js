// otf/sfnt.js
// Font containers: read TTF, OTF, WOFF, WOFF2 and collections (TTC) into a table map,
// and write a table map back as TTF/OTF, WOFF or WOFF2.

import { fflate, woff2 } from '../lib.js';

export const u16 = (b, o) => (b[o] << 8) | b[o + 1];
export const i16 = (b, o) => ((b[o] << 8) | b[o + 1]) << 16 >> 16;
export const u24 = (b, o) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
export const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
export const tagAt = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/** Growable big-endian byte writer. */
export class Writer {
  constructor(size = 1024) { this.b = new Uint8Array(size); this.n = 0; }
  need(k) {
    if (this.n + k <= this.b.length) return;
    const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    nb.set(this.b.subarray(0, this.n)); this.b = nb;
  }
  u8(...v) { this.need(v.length); for (const x of v) this.b[this.n++] = x; return this; }
  u16(...v) { this.need(v.length * 2); for (const x of v) { this.b[this.n++] = x >> 8; this.b[this.n++] = x; } return this; }
  i16(...v) { return this.u16(...v); }
  u32(...v) { this.need(v.length * 4); for (const x of v) { this.b[this.n++] = x >>> 24; this.b[this.n++] = x >>> 16; this.b[this.n++] = x >>> 8; this.b[this.n++] = x; } return this; }
  tag(s) { return this.u8(...[...s.padEnd(4)].map(c => c.charCodeAt(0))); }
  bytes(a) { this.need(a.length); this.b.set(a, this.n); this.n += a.length; return this; }
  pad(k = 4) { while (this.n % k) this.u8(0); return this; }
  set16(at, v) { this.b[at] = v >> 8; this.b[at + 1] = v; }
  set32(at, v) { this.b[at] = v >>> 24; this.b[at + 1] = v >>> 16; this.b[at + 2] = v >>> 8; this.b[at + 3] = v; }
  done() { return this.b.slice(0, this.n); }
}

export class FontError extends Error {}

/** ttf | otf | woff | woff2 | ttc | null */
export function detectFormat(b) {
  if (b.length < 12) return null;
  const v = u32(b, 0), tag = tagAt(b, 0);
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'ttcf') return 'ttc';
  if (tag === 'OTTO') return 'otf';
  if (v === 0x00010000 || tag === 'true') return 'ttf';
  return null;
}

function readDirectory(b, at = 0) {
  const n = u16(b, at + 4), tables = new Map();
  if (at + 12 + n * 16 > b.length) throw new FontError('truncated');
  for (let i = 0; i < n; i++) {
    const r = at + 12 + i * 16, off = u32(b, r + 8), len = u32(b, r + 12);
    if (off + len > b.length) throw new FontError('truncated');
    tables.set(tagAt(b, r), b.subarray(off, off + len));
  }
  return tables;
}

async function readWoff(b) {
  const { unzlibSync } = await fflate();
  const n = u16(b, 12), tables = new Map();
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20, off = u32(b, r + 4), comp = u32(b, r + 8), orig = u32(b, r + 12);
    if (off + comp > b.length) throw new FontError('truncated');
    const raw = b.subarray(off, off + comp);
    const data = comp < orig ? unzlibSync(raw, { out: new Uint8Array(orig) }) : raw;
    tables.set(tagAt(b, r), data);
  }
  return tables;
}

/**
 * Read any supported font file. Returns { format, tables, fonts } where fonts is the number
 * of fonts in a collection (1 otherwise) and `index` picks one of them.
 */
export async function readContainer(bytes, index = 0) {
  const format = detectFormat(bytes);
  if (!format) throw new FontError('not a font');
  if (format === 'woff') return { format, tables: await readWoff(bytes), fonts: 1 };
  if (format === 'woff2') {
    const sfnt = await woff2('decompress', bytes);
    // WOFF2 can hold a collection as well
    if (detectFormat(sfnt) === 'ttc') return { ...(await readContainer(sfnt, index)), format };
    return { format, tables: readDirectory(sfnt), fonts: 1 };
  }
  if (format === 'ttc') {
    const n = u32(bytes, 8);
    const tables = readDirectory(bytes, u32(bytes, 12 + 4 * Math.min(index, n - 1)));
    return { format: tables.has('glyf') ? 'ttf' : 'otf', tables, fonts: n };
  }
  return { format, tables: readDirectory(bytes), fonts: 1 };
}

function checksum(b) {
  let sum = 0;
  const n = b.length & ~3;
  for (let i = 0; i < n; i += 4) sum = (sum + ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3])) >>> 0;
  if (n < b.length) sum = (sum + (((b[n] || 0) << 24) | ((b[n + 1] || 0) << 16) | ((b[n + 2] || 0) << 8))) >>> 0;
  return sum;
}

export const flavorOf = tables => (tables.has('CFF ') || tables.has('CFF2') ? 0x4f54544f : 0x00010000);

// The order recommended by the OpenType spec, so readers find what they need first.
const ORDER_TTF = ['head', 'hhea', 'maxp', 'OS/2', 'hmtx', 'LTSH', 'VDMX', 'hdmx', 'cmap', 'fpgm', 'prep', 'cvt ', 'loca', 'glyf', 'kern', 'name', 'post', 'gasp', 'PCLT'];
const ORDER_CFF = ['head', 'hhea', 'maxp', 'OS/2', 'name', 'cmap', 'post', 'CFF ', 'CFF2'];

/** Serialise tables as a TTF/OTF file with correct checksums. */
export function writeSfnt(tables) {
  const flavor = flavorOf(tables);
  const map = new Map(tables);
  const head = map.get('head').slice();
  head.set([0, 0, 0, 0], 8);
  map.set('head', head);
  const tags = [...map.keys()].sort((a, b) => (a < b ? -1 : 1));
  const order = flavor === 0x00010000 ? ORDER_TTF : ORDER_CFF;
  const rank = t => { const i = order.indexOf(t); return i < 0 ? 99 : i; };
  const layout = [...tags].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  const n = tags.length;
  let at = 12 + n * 16;
  const offs = {};
  for (const t of layout) { offs[t] = at; at += (map.get(t).length + 3) & ~3; }
  const out = new Uint8Array(at);
  const w = new Writer(12 + n * 16);
  const pow = 2 ** Math.floor(Math.log2(n));
  w.u32(flavor).u16(n, pow * 16, Math.log2(pow), n * 16 - pow * 16);
  for (const t of tags) w.tag(t).u32(checksum(map.get(t)), offs[t], map.get(t).length);
  out.set(w.done(), 0);
  for (const t of layout) out.set(map.get(t), offs[t]);
  const adj = (0xb1b0afba - checksum(out)) >>> 0;
  out.set([adj >>> 24, (adj >>> 16) & 255, (adj >>> 8) & 255, adj & 255], offs.head + 8);
  return out;
}

export async function toWoff(sfnt) {
  const { zlibSync } = await fflate();
  const n = u16(sfnt, 4), recs = [];
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16, off = u32(sfnt, r + 8), len = u32(sfnt, r + 12);
    const raw = sfnt.subarray(off, off + len), z = zlibSync(raw, { level: 9 });
    recs.push({ tag: tagAt(sfnt, r), sum: u32(sfnt, r + 4), raw, data: z.length < raw.length ? z : raw });
  }
  const size = 44 + n * 20 + recs.reduce((s, r) => s + ((r.data.length + 3) & ~3), 0);
  const total = 12 + n * 16 + recs.reduce((s, r) => s + ((r.raw.length + 3) & ~3), 0);
  const w = new Writer(size);
  w.tag('wOFF').u32(u32(sfnt, 0), size).u16(n, 0).u32(total).u16(1, 0).u32(0, 0, 0, 0, 0);
  let at = 44 + n * 20;
  for (const r of recs) { w.tag(r.tag).u32(at, r.data.length, r.raw.length, r.sum); at += (r.data.length + 3) & ~3; }
  for (const r of recs) w.bytes(r.data).pad(4);
  return w.done();
}

export const toWoff2 = sfnt => woff2('compress', sfnt);

/** Wrap finished sfnt bytes in the wanted container. */
export async function wrap(sfnt, format) {
  if (format === 'woff') return toWoff(sfnt);
  if (format === 'woff2') return toWoff2(sfnt);
  return sfnt;
}
