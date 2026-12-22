// tar.js
// TAR archives: ustar with the pax and GNU extensions for long names and large files.

import { bytes } from './zip.js';
import { ArchiveError } from './codec.js';

const BLOCK = 512, dec = new TextDecoder(), enc = new TextEncoder();
const text = (b, o, n) => { let e = o; while (e < o + n && b[e]) e++; return dec.decode(b.subarray(o, e)); };
function number(b, o, n) {
  if (b[o] & 0x80) { let v = b[o] & 0x7f; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return v; }
  return parseInt(text(b, o, n).trim() || '0', 8) || 0;
}
const checksum = b => { let s = 0; for (let i = 0; i < BLOCK; i++) s += i >= 148 && i < 156 ? 32 : b[i]; return s; };

export async function isTar(file) {
  const b = await bytes(file, 0, BLOCK);
  return b.length === BLOCK && b[0] !== 0 && number(b, 148, 8) === checksum(b);
}

/** Returns [{ path, dir, mtime, mode, blob, link }]. File data stays in the source file. */
export async function readTar(file, onProgress) {
  const out = [], WINDOW = 1 << 20;
  let pos = 0, next = {}, buf = new Uint8Array(0), base = 0, seen = 0;
  const read = async (o, n) => {
    if (o < base || o + n > base + buf.length) { base = o; buf = await bytes(file, o, o + Math.max(n, WINDOW)); onProgress?.(o / file.size); }
    return buf.subarray(o - base, o - base + n);
  };
  while (pos + BLOCK <= file.size) {
    const h = (await read(pos, BLOCK)).slice();
    if (h.every(x => !x)) break;
    if (number(h, 148, 8) !== checksum(h)) { if (!seen) throw new ArchiveError('format'); throw new ArchiveError('data'); }
    seen++;
    const type = String.fromCharCode(h[156] || 48), start = pos + BLOCK, size = next.size ?? number(h, 124, 12);
    pos = start + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'x' || type === 'g') {
      const p = (await read(start, size)).slice(), v = type === 'x' ? next : {};
      for (let o = 0; o < p.length;) {
        const sp = p.indexOf(32, o), len = parseInt(dec.decode(p.subarray(o, sp)), 10);
        if (sp < 0 || !(len > 0)) break;
        const rec = dec.decode(p.subarray(sp + 1, o + len - 1)), eq = rec.indexOf('='), k = rec.slice(0, eq), val = rec.slice(eq + 1);
        if (k === 'path') v.path = val; else if (k === 'linkpath') v.link = val; else if (k === 'size') v.size = +val; else if (k === 'mtime') v.mtime = +val * 1000;
        o += len;
      }
      continue;
    }
    if (type === 'L' || type === 'K') { next[type === 'L' ? 'path' : 'link'] = text((await read(start, size)).slice(), 0, size); continue; }
    if (start + size > file.size) throw new ArchiveError('data');
    const prefix = text(h, 257, 5) === 'ustar' && h[262] === 0 ? text(h, 345, 155) : '';
    const path = next.path ?? (prefix ? `${prefix}/` : '') + text(h, 0, 100), link = next.link ?? text(h, 157, 100);
    const e = { path, dir: type === '5' || (type === '0' && path.endsWith('/')), mtime: next.mtime ?? number(h, 136, 12) * 1000, mode: number(h, 100, 8) & 0o7777, link: null };
    next = {};
    if (type === '2') { e.link = link; e.blob = new Blob([link]); } else if (type === '1') { e.blob = out.find(x => x.path === link)?.blob; if (!e.blob) continue; } else if (e.dir) e.blob = null; else if (type === '0' || type === '7') e.blob = file.slice(start, start + size); else continue; // devices and other special files
    out.push(e);
  }
  if (!seen) throw new ArchiveError('format');
  return out;
}

/** files: [{ path, dir, mtime, mode, blob, link }] */
export function buildTar(files) {
  const parts = [], starts = [];
  let pos = 0;
  const put = x => { parts.push(x); pos += x.size ?? x.length; };
  const pad = n => { if (n % BLOCK) put(new Uint8Array(BLOCK - n % BLOCK)); };
  const header = (path, size, type, mode, mtime, link = '') => {
    const b = new Uint8Array(BLOCK), s = (o, v) => b.set(enc.encode(v), o), oct = (o, n, v) => s(o, v.toString(8).padStart(n - 1, '0'));
    s(0, path); oct(100, 8, mode); oct(108, 8, 0); oct(116, 8, 0);
    oct(124, 12, size < 8 ** 11 ? size : 0); oct(136, 12, Math.max(0, Math.floor(mtime / 1000)));
    s(156, type); s(157, link); s(257, 'ustar'); s(263, '00');
    s(148, `${checksum(b).toString(8).padStart(6, '0')}\0 `);
    return b;
  };
  const plain = s => /^[\x20-\x7e]*$/.test(s) && s.length <= 100;
  for (const f of files) {
    const path = f.dir ? `${f.path}/` : f.path, link = f.link || '', size = f.dir || f.link ? 0 : f.blob.size, pax = [];
    if (!plain(path)) pax.push(['path', path]);
    if (!plain(link)) pax.push(['linkpath', link]);
    if (size >= 8 ** 11) pax.push(['size', String(size)]);
    if (pax.length) {
      const recs = enc.encode(pax.map(([k, v]) => { const body = ` ${k}=${v}\n`, n = enc.encode(body).length; let len = n + String(n).length; if (String(len).length !== String(n).length) len = n + String(len).length; return `${len}${body}`; }).join(''));
      put(header('PaxHeader', recs.length, 'x', 0o644, f.mtime)); put(recs); pad(recs.length);
    }
    const short = s => (plain(s) ? s : s.replace(/[^\x20-\x7e]/g, '_').slice(-100));
    put(header(short(path), size, f.link ? '2' : f.dir ? '5' : '0', f.mode || (f.dir ? 0o755 : 0o644), f.mtime, short(link)));
    starts.push(pos);
    if (size) { put(f.blob); pad(size); }
  }
  put(new Uint8Array(BLOCK * 2));
  return { blob: new Blob(parts, { type: 'application/x-tar' }), starts };
}
