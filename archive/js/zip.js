// zip.js
// The ZIP container: reads the directory of an archive without unpacking anything, and
// builds the headers of a new one. File data stays where it is, as slices of the source file.

import { CODEPAGES } from './codepages.js';
import { ArchiveError } from './codec.js';

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, END64 = 0x06064b50, LOC64 = 0x07064b50, DESC = 0x08074b50;
const U32 = 0xffffffff, U16 = 0xffff;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), encoder = new TextEncoder();

export const METHODS = { 0: 'Stored', 8: 'Deflate', 1: 'Shrink', 6: 'Implode', 9: 'Deflate64', 12: 'BZIP2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd' };

export async function bytes(blob, start, end) {
  try { return new Uint8Array(await blob.slice(start, end).arrayBuffer()); } catch { throw new ArchiveError('read'); }
}
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const big = (v, o) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 0x100000000;

// ─── Names ────────────────────────────────────────────────────────────────────

/** Decodes a file name. `encoding` is 'auto' or a label from ENCODINGS. */
export function decodeName(raw, encoding = 'auto') {
  if (encoding === 'auto') { try { return utf8.decode(raw); } catch { encoding = 'cp437'; } }
  const page = CODEPAGES[encoding];
  if (page) { let s = ''; for (const b of raw) s += b < 128 ? String.fromCharCode(b) : page[b - 128]; return s; }
  return new TextDecoder(encoding).decode(raw);
}
export const isAscii = raw => raw.every(b => b < 128);

// ─── Dates ────────────────────────────────────────────────────────────────────

// 1980-01-01 00:00 is what tools write when they do not know the date.
const fromDos = (d, t) => (d && !(d === 0x21 && !t) ? new Date(1980 + (d >> 9), (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2).getTime() : 0);
function toDos(ms) {
  const x = new Date(ms || Date.UTC(1980, 0, 2)), y = Math.max(1980, Math.min(2107, x.getFullYear()));
  return { date: (y - 1980) << 9 | (x.getMonth() + 1) << 5 | x.getDate(), time: x.getHours() << 11 | x.getMinutes() << 5 | x.getSeconds() >> 1 };
}

// ─── Reading ──────────────────────────────────────────────────────────────────

/**
 * Reads the directory. Returns { entries, comment, recovered }, each entry with raw name
 * bytes and the position of its data. Falls back to searching for files when the directory
 * at the end is missing, as in a download that stopped early.
 */
export async function readZip(file, onProgress) {
  const tailStart = Math.max(0, file.size - 22 - U16 - 20), tail = await bytes(file, tailStart, file.size), tv = view(tail);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) !== END) continue;
    const end = i + 22 + tv.getUint16(i + 20, true);
    if (end === tail.length) { at = i; break; }
    if (at < 0 && end < tail.length) at = i; // data was appended after the archive
  }
  if (at < 0) return recover(file, onProgress);
  let count = tv.getUint16(at + 10, true), size = tv.getUint32(at + 12, true), start = tv.getUint32(at + 16, true), endPos = tailStart + at;
  const comment = tail.subarray(at + 22, at + 22 + tv.getUint16(at + 20, true)), disk = tv.getUint16(at + 4, true);
  if ((count === U16 || size === U32 || start === U32) && at >= 20 && tv.getUint32(at - 20, true) === LOC64) {
    let p = big(tv, at - 12), e = await bytes(file, p, p + 56);
    if (e.length < 56 || view(e).getUint32(0, true) !== END64) { p = endPos - 20 - 56; e = await bytes(file, p, p + 56); }
    if (e.length < 56 || view(e).getUint32(0, true) !== END64) return recover(file, onProgress);
    const ev = view(e);
    count = big(ev, 32); size = big(ev, 40); start = big(ev, 48); endPos = p;
  } else if (disk && disk !== U16) throw new ArchiveError('split');
  // A self-extracting archive has a program in front, which shifts every position.
  const shift = endPos - size - start;
  if (size > file.size || start + shift < 0) return recover(file, onProgress);
  const dir = await bytes(file, start + shift, start + shift + size), entries = [];
  try {
    const v = view(dir);
    let o = 0;
    while (o + 46 <= dir.length && v.getUint32(o, true) === CENTRAL) {
      const n = v.getUint16(o + 28, true), x = v.getUint16(o + 30, true), c = v.getUint16(o + 32, true);
      const e = {
        host: v.getUint8(o + 5), needed: v.getUint16(o + 6, true), flags: v.getUint16(o + 8, true), method: v.getUint16(o + 10, true),
        dosTime: v.getUint16(o + 12, true), dosDate: v.getUint16(o + 14, true), crc: v.getUint32(o + 16, true),
        csize: v.getUint32(o + 20, true), size: v.getUint32(o + 24, true), attr: v.getUint32(o + 38, true), header: v.getUint32(o + 42, true),
        name: dir.slice(o + 46, o + 46 + n), comment: dir.slice(o + 46 + n + x, o + 46 + n + x + c),
      };
      readExtra(e, dir.subarray(o + 46 + n, o + 46 + n + x));
      e.header += shift;
      entries.push(finish(e));
      o += 46 + n + x + c;
    }
  } catch { return recover(file, onProgress); }
  if (entries.length < count % 0x10000 || (!entries.length && count)) return recover(file, onProgress);
  return { entries, comment, recovered: false };
}

function readExtra(e, x) {
  const v = view(x);
  for (let o = 0; o + 4 <= x.length;) {
    const id = v.getUint16(o, true), n = v.getUint16(o + 2, true), p = o + 4, end = p + n;
    if (end > x.length) break;
    if (id === 1) {
      let q = p;
      for (const k of ['size', 'csize', 'header']) if (e[k] === U32 && q + 8 <= end) { e[k] = big(v, q); q += 8; }
    } else if (id === 0x5455 && n >= 5 && x[p] & 1) e.mtime = v.getInt32(p + 1, true) * 1000;
    else if (id === 0x000a && n >= 32 && !e.mtime && v.getUint16(p + 4, true) === 1) e.mtime = big(v, p + 8) / 10000 - 11644473600000;
    else if (id === 0x7075 && n > 5 && x[p] === 1) e.unicodeName = x.slice(p + 5, end);
    else if (id === 0x9901 && n >= 7) e.aes = { ver: v.getUint16(p, true), strength: x[p + 4], method: v.getUint16(p + 5, true) };
    o = end;
  }
}

function finish(e) {
  e.mtime ??= fromDos(e.dosDate, e.dosTime);
  e.enc = null;
  if (e.flags & 1) {
    if (e.aes && e.aes.strength >= 1 && e.aes.strength <= 3) {
      e.method = e.aes.method;
      e.enc = { type: 'aes', strength: e.aes.strength, ver: e.aes.ver };
      if (e.aes.ver === 2) e.crc = null;
    } else if (e.flags & 0x40) { e.enc = { type: 'other' }; e.crc = null; } else e.enc = { type: 'zc', check: e.flags & 8 ? e.dosTime >> 8 : e.crc >>> 24, desc: !!(e.flags & 8), time: e.dosTime, date: e.dosDate };
  }
  return e;
}

const windows = new WeakMap();
/** Position of an entry's data: the local header can be longer than the directory says. */
export async function dataStart(file, header) {
  // Neighbouring headers are usually asked for next, so read ahead: much faster with thousands of small files.
  let w = windows.get(file);
  if (!w || header < w.at || header + 30 > w.at + w.size) { w = { at: header, size: Math.min(1 << 18, file.size - header), data: bytes(file, header, header + (1 << 18)) }; windows.set(file, w); }
  const h = (await w.data).subarray(header - w.at, header - w.at + 30), v = view(h);
  if (h.length < 30 || v.getUint32(0, true) !== LOCAL) throw new ArchiveError('data');
  return header + 30 + v.getUint16(26, true) + v.getUint16(28, true);
}

/** Searches the whole file for entries, for archives whose directory is missing or broken. */
async function recover(file, onProgress) {
  const STEP = 4 << 20, entries = [];
  /** First position from `from` on where one of the signatures starts. */
  const find = async (from, sigs) => {
    for (let p = from; p < file.size; p += STEP) {
      const b = await bytes(file, p, p + STEP + 3), v = view(b);
      onProgress?.(p / file.size);
      for (let i = b.indexOf(0x50); i >= 0 && i + 4 <= b.length; i = b.indexOf(0x50, i + 1)) if (i < STEP && b[i + 1] === 0x4b && sigs.includes(v.getUint32(i, true))) return { at: p + i, sig: v.getUint32(i, true) };
    }
    return null;
  };
  let hit = await find(0, [LOCAL]);
  while (hit && hit.sig === LOCAL) {
    const { at } = hit, h = await bytes(file, at, at + 30);
    if (h.length < 30) break;
    const v = view(h), n = v.getUint16(26, true), x = v.getUint16(28, true), rest = await bytes(file, at + 30, at + 30 + n + x), start = at + 30 + n + x;
    if (rest.length < n + x) break;
    const e = {
      host: 0, needed: v.getUint16(4, true), flags: v.getUint16(6, true), method: v.getUint16(8, true), dosTime: v.getUint16(10, true), dosDate: v.getUint16(12, true),
      crc: v.getUint32(14, true), csize: v.getUint32(18, true), size: v.getUint32(22, true), attr: 0, header: at, name: rest.slice(0, n), comment: new Uint8Array(0),
    };
    readExtra(e, rest.subarray(n));
    let next = start + e.csize;
    if (e.flags & 8 && !e.csize) {
      // Sizes follow the data; accept a marker only where the stored length fits.
      let from = start;
      e.cut = true;
      for (;;) {
        const d = await find(from, [DESC, LOCAL, CENTRAL]);
        if (!d) { next = file.size; break; }
        if (d.sig !== DESC) { next = d.at; break; }
        const b = view(await bytes(file, d.at, d.at + 24)), len = d.at - start;
        if (b.byteLength >= 16 && b.getUint32(8, true) === len) { e.crc = b.getUint32(4, true); e.csize = len; e.size = b.getUint32(12, true); next = d.at + 16; e.cut = false; break; }
        if (b.byteLength >= 24 && big(b, 8) === len) { e.crc = b.getUint32(4, true); e.csize = len; e.size = big(b, 16); next = d.at + 24; e.cut = false; break; }
        from = d.at + 4;
      }
    } else if (next > file.size) e.cut = true;
    if (!e.cut) entries.push(finish(e));
    hit = await find(e.cut && next <= start ? start : next, [LOCAL, CENTRAL]);
  }
  if (!entries.length) throw new ArchiveError('format');
  return { entries, comment: new Uint8Array(0), recovered: true };
}

// ─── Writing ──────────────────────────────────────────────────────────────────

const writer = n => {
  const b = new Uint8Array(n), v = view(b);
  let o = 0;
  return {
    b,
    u8(x) { b[o++] = x; return this; }, u16(x) { v.setUint16(o, x, true); o += 2; return this; }, u32(x) { v.setUint32(o, x, true); o += 4; return this; },
    u64(x) { v.setUint32(o, x % 0x100000000, true); v.setUint32(o + 4, Math.floor(x / 0x100000000), true); o += 8; return this; },
    raw(x) { b.set(x, o); o += x.length; return this; },
  };
};
const join = list => { const out = writer(list.reduce((s, x) => s + x.length, 0)); list.forEach(x => out.raw(x)); return out.b; };

/**
 * files: [{ path, dir, mtime, attr, host, comment, data: { blob, method, size, crc, enc, flags, needed } | null }]
 * Returns { blob, starts }: the archive, and where each file's data begins in it.
 */
export function buildZip(files, comment = '') {
  const parts = [], central = [], starts = [];
  let pos = 0;
  const put = x => { parts.push(x); pos += x.size ?? x.length; };
  for (const f of files) {
    const name = encoder.encode(f.dir ? `${f.path}/` : f.path), note = encoder.encode(f.comment || '').subarray(0, U16), d = f.data || { blob: null, method: 0, size: 0, crc: 0, enc: null };
    const csize = d.blob ? d.blob.size : 0, { enc } = d, header = pos, bigFile = d.size >= U32 || csize >= U32, desc = !!enc?.desc;
    const flags = (enc ? 1 : 0) | (desc ? 8 : 0) | (enc?.type === 'other' ? 0x40 : 0) | ((d.flags || 0) & 6) | (isAscii(name) && isAscii(note) ? 0 : 0x800);
    const { date, time } = desc ? enc : toDos(f.mtime), method = enc?.type === 'aes' ? 99 : d.method, crc = (enc?.type === 'aes' && enc.ver !== 1 ? 0 : d.crc) ?? 0;
    const needed = Math.max(d.needed || 0, enc?.type === 'aes' ? 51 : bigFile ? 45 : 20);
    // EPUB and OpenDocument files start with a "mimetype" entry that must not have extra fields.
    const plain = f.path === 'mimetype' || !f.mtime, extra = [];
    const secs = Math.round(f.mtime / 1000);
    if (!plain && Math.abs(secs) < 0x7fffffff) extra.push(writer(9).u16(0x5455).u16(5).u8(1).u32(secs >>> 0).b);
    if (enc?.type === 'aes') extra.push(writer(11).u16(0x9901).u16(7).u16(enc.ver || 2).u8(0x41).u8(0x45).u8(enc.strength).u16(d.method).b);
    const own = join(bigFile ? [writer(20).u16(1).u16(16).u64(desc ? 0 : d.size).u64(desc ? 0 : csize).b, ...extra] : extra);
    put(writer(30 + name.length + own.length).u32(LOCAL).u16(needed).u16(flags).u16(method).u16(time).u16(date).u32(desc ? 0 : crc)
      .u32(bigFile ? U32 : desc ? 0 : csize).u32(bigFile ? U32 : desc ? 0 : d.size).u16(name.length).u16(own.length).raw(name).raw(own).b);
    starts.push(pos);
    if (d.blob) put(d.blob);
    if (desc) put(bigFile ? writer(24).u32(DESC).u32(crc).u64(csize).u64(d.size).b : writer(16).u32(DESC).u32(crc).u32(csize).u32(d.size).b);
    const far = header >= U32, z = bigFile || far;
    const cx = join(z ? [(() => { const w = writer(4 + (bigFile ? 16 : 0) + (far ? 8 : 0)).u16(1).u16((bigFile ? 16 : 0) + (far ? 8 : 0)); if (bigFile) w.u64(d.size).u64(csize); if (far) w.u64(header); return w.b; })(), ...extra] : extra);
    central.push(writer(46 + name.length + cx.length + note.length).u32(CENTRAL).u8(z ? 45 : 30).u8(f.host ?? 3).u16(z ? Math.max(45, needed) : needed).u16(flags).u16(method).u16(time).u16(date).u32(crc)
      .u32(bigFile ? U32 : csize).u32(bigFile ? U32 : d.size).u16(name.length).u16(cx.length).u16(note.length).u16(0).u16(0).u32(f.attr >>> 0).u32(far ? U32 : header).raw(name).raw(cx).raw(note).b);
  }
  const start = pos, n = files.length;
  for (let i = 0; i < central.length; i += 1000) put(join(central.slice(i, i + 1000)));
  const size = pos - start;
  if (n >= U16 || size >= U32 || start >= U32) {
    const at = pos;
    put(writer(56).u32(END64).u64(44).u16(45).u16(45).u32(0).u32(0).u64(n).u64(n).u64(size).u64(start).b);
    put(writer(20).u32(LOC64).u32(0).u64(at).u32(1).b);
  }
  let note = encoder.encode(comment);
  if (note.length > U16) note = note.subarray(0, U16);
  put(writer(22 + note.length).u32(END).u16(0).u16(0).u16(Math.min(n, U16)).u16(Math.min(n, U16)).u32(Math.min(size, U32)).u32(Math.min(start, U32)).u16(note.length).raw(note).b);
  return { blob: new Blob(parts, { type: 'application/zip' }), starts };
}
