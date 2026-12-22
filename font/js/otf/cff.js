// otf/cff.js
// PostScript outlines: read CFF and CFF2 (default instance), interpret Type 2 charstrings,
// and write CFF. Unedited glyphs keep their original charstrings, hints and subroutines.

import { u16, i16, u32, Writer } from './sfnt.js';
import { node, collinear, segments } from '../outline.js';
import { CFF_STRINGS } from './names.js';

function readIndex(b, at, wide = false) {
  const n = wide ? u32(b, at) : u16(b, at), h = wide ? 4 : 2;
  if (!n) return { items: [], end: at + h };
  const sz = b[at + h], base = at + h + 1 + (n + 1) * sz - 1;
  const off = i => { let v = 0; for (let k = 0; k < sz; k++) v = v * 256 + b[at + h + 1 + i * sz + k]; return v; };
  const items = [];
  for (let i = 0; i < n; i++) items.push(b.subarray(base + off(i), base + off(i + 1)));
  return { items, end: base + off(n) };
}

function readDict(b, blendRegions) {
  const d = new Map(), st = [];
  let i = 0;
  while (i < b.length) {
    const v = b[i++];
    if (v <= 24) {
      let op = v;
      if (v === 12) op = 1200 + b[i++];
      if (op === 23 && blendRegions) {            // blend: keep the default values only
        const n = st.pop(), k = blendRegions(d.get(22)?.[0] || 0);
        st.length -= n * k;
        continue;
      }
      d.set(op, st.splice(0));
    } else if (v === 28) { st.push(i16(b, i)); i += 2; }
    else if (v === 29) { st.push(u32(b, i) | 0); i += 4; }
    else if (v === 30) {
      let s = '';
      for (;;) {
        const x = b[i++]; let end = false;
        for (const q of [x >> 4, x & 15]) { if (q === 15) { end = true; break; } s += '0123456789.EE -'[q]; if (q === 12) s += '-'; }
        if (end || i >= b.length) break;
      }
      st.push(parseFloat(s) || 0);
    }
    else if (v >= 32 && v <= 246) st.push(v - 139);
    else if (v <= 250) st.push((v - 247) * 256 + b[i++] + 108);
    else if (v <= 254) st.push(-(v - 251) * 256 - b[i++] - 108);
  }
  return d;
}

const bias = n => (n < 1240 ? 107 : n < 33900 ? 1131 : 32768);

/** Parse a CFF or CFF2 table. */
export function parseCff(b, numGlyphs) {
  const cff2 = b[0] === 2;
  if (cff2) return parseCff2(b, numGlyphs);
  let r = readIndex(b, b[2]);
  const names = r.items;
  r = readIndex(b, r.end); const top = readDict(r.items[0]);
  r = readIndex(b, r.end); const strings = r.items;
  const gsubrs = readIndex(b, r.end).items;
  const charstrings = readIndex(b, top.get(17)[0]).items;
  const n = charstrings.length;
  const priv = d => {
    const p = d.get(18);
    if (!p) return { priv: new Map(), subrs: [] };
    const pd = readDict(b.subarray(p[1], p[1] + p[0]));
    return { priv: pd, subrs: pd.has(19) ? readIndex(b, p[1] + pd.get(19)[0]).items : [] };
  };
  const isCID = top.has(1230);
  let fds, fdsel = null;
  if (isCID) {
    fds = readIndex(b, top.get(1236)[0]).items.map(x => { const dict = readDict(x); return { dict, ...priv(dict) }; });
    fdsel = readFdSelect(b, top.get(1237)[0], n);
  } else fds = [{ dict: new Map(), ...priv(top) }];
  return { names, top, strings, gsubrs, charstrings, charset: readCharset(b, top.get(15)?.[0] || 0, n), fds, fdsel, isCID };
}

function readFdSelect(b, at, n) {
  const out = new Uint8Array(n);
  if (b[at] === 0) { out.set(b.subarray(at + 1, at + 1 + n)); return out; }
  const wide = b[at] === 4, k = wide ? u32(b, at + 1) : u16(b, at + 1);
  let p = at + (wide ? 5 : 3);
  for (let i = 0; i < k; i++) {
    const a = wide ? u32(b, p) : u16(b, p), fd = wide ? u16(b, p + 4) : b[p + 2];
    p += wide ? 6 : 3;
    out.fill(fd, a, wide ? u32(b, p) : u16(b, p));
  }
  return out;
}

function readCharset(b, at, n) {
  const out = [0];
  if (at <= 2) { for (let i = 1; i < n; i++) out.push(i); return out; }   // predefined (ISOAdobe order)
  const fmt = b[at++];
  while (out.length < n) {
    let sid = u16(b, at); at += 2;
    if (!fmt) { out.push(sid); continue; }
    let left = fmt === 1 ? b[at++] : (at += 2, u16(b, at - 2));
    out.push(sid);
    while (left-- > 0 && out.length < n) out.push(++sid);
  }
  return out;
}

function parseCff2(b, n) {
  const top = readDict(b.subarray(b[2], b[2] + u16(b, 3)));
  const gsubrs = readIndex(b, b[2] + u16(b, 3), true).items;
  const charstrings = readIndex(b, top.get(17)[0], true).items;
  let regions = () => 0;
  if (top.has(24)) {
    const vs = top.get(24)[0] + 2;
    regions = i => { const d = vs + u32(b, vs + 8 + 4 * i); return u16(b, d + 4); };
  }
  const fds = readIndex(b, top.get(1236)[0], true).items.map(x => {
    const dict = readDict(x, regions), p = dict.get(18);
    if (!p) return { dict, priv: new Map(), subrs: [] };
    const pd = readDict(b.subarray(p[1], p[1] + p[0]), regions);
    return { dict, priv: pd, subrs: pd.has(19) ? readIndex(b, p[1] + pd.get(19)[0], true).items : [] };
  });
  return { cff2: true, top, gsubrs, charstrings, fds, fdsel: top.has(1237) ? readFdSelect(b, top.get(1237)[0], n) : null, regions, strings: [], charset: [] };
}

const latin1 = b => String.fromCharCode(...b);
export const cffString = (c, sid) => (sid < 391 ? CFF_STRINGS[sid] : c.strings[sid - 391] ? latin1(c.strings[sid - 391]) : null);
export const cffGlyphNames = c => (c.isCID || c.cff2 ? null : c.charset.map(s => cffString(c, s)));

/** Run a charstring and return its contours. */
export function runCharstring(c, gid) {
  const fd = c.fds[c.fdsel ? c.fdsel[gid] : 0] || c.fds[0];
  const out = [];
  let cur = null, x = 0, y = 0, st = [], hints = 0, open = true, steps = 0;
  let vs = fd.priv.get(22)?.[0] || 0;
  const move = (dx, dy) => { x += dx; y += dy; close(); cur = { n: [node(x, y)] }; };
  const close = () => { if (cur && cur.n.length > 1) out.push(cur); cur = null; };
  const line = (dx, dy) => { x += dx; y += dy; cur ||= { n: [node(0, 0)] }; cur.n.push(node(x, y)); };
  const curve = (a, b, cc, d, e, f) => {
    cur ||= { n: [node(0, 0)] };
    const p = cur.n.at(-1);
    p.ox = x + a; p.oy = y + b;
    const x2 = p.ox + cc, y2 = p.oy + d;
    x = x2 + e; y = y2 + f;
    cur.n.push(node(x, y, x2, y2));
  };
  const trans = [];
  const run = (b, depth) => {
    let i = 0;
    while (i < b.length && open) {
      if (++steps > 200000) return;
      const v = b[i++];
      if (v >= 32 || v === 28) {
        if (v === 28) { st.push(i16(b, i)); i += 2; }
        else if (v <= 246) st.push(v - 139);
        else if (v <= 250) st.push((v - 247) * 256 + b[i++] + 108);
        else if (v <= 254) st.push(-(v - 251) * 256 - b[i++] - 108);
        else { st.push((u32(b, i) | 0) / 65536); i += 4; }
        continue;
      }
      switch (v) {
        case 1: case 3: case 18: case 23: hints += st.length >> 1; st = []; break;
        case 19: case 20: hints += st.length >> 1; st = []; i += (hints + 7) >> 3; break;
        case 21: move(st.at(-2) || 0, st.at(-1) || 0); st = []; break;
        case 22: move(st.at(-1) || 0, 0); st = []; break;
        case 4: move(0, st.at(-1) || 0); st = []; break;
        case 5: for (let k = 0; k + 1 < st.length; k += 2) line(st[k], st[k + 1]); st = []; break;
        case 6: case 7: { let h = v === 6; for (const d of st) { h ? line(d, 0) : line(0, d); h = !h; } st = []; break; }
        case 8: for (let k = 0; k + 5 < st.length; k += 6) curve(...st.slice(k, k + 6)); st = []; break;
        case 24: { let k = 0; for (; k + 7 < st.length; k += 6) curve(...st.slice(k, k + 6)); line(st[k], st[k + 1]); st = []; break; }
        case 25: { let k = 0; for (; k + 7 < st.length; k += 2) line(st[k], st[k + 1]); curve(...st.slice(k, k + 6)); st = []; break; }
        case 26: { let k = 0, d = 0; if (st.length & 1) d = st[k++]; for (; k + 3 < st.length; k += 4) { curve(d, st[k], st[k + 1], st[k + 2], 0, st[k + 3]); d = 0; } st = []; break; }
        case 27: { let k = 0, d = 0; if (st.length & 1) d = st[k++]; for (; k + 3 < st.length; k += 4) { curve(st[k], d, st[k + 1], st[k + 2], st[k + 3], 0); d = 0; } st = []; break; }
        case 30: case 31: {
          let h = v === 31, k = 0;
          while (k + 3 < st.length) {
            const last = st.length - k === 5 ? st[k + 4] : 0;
            if (h) curve(st[k], 0, st[k + 1], st[k + 2], last, st[k + 3]); else curve(0, st[k], st[k + 1], st[k + 2], st[k + 3], last);
            h = !h; k += 4;
          }
          st = []; break;
        }
        case 10: case 29: { const L = v === 10 ? fd.subrs : c.gsubrs, s = L[st.pop() + bias(L.length)]; if (s && depth < 12) run(s, depth + 1); break; }
        case 11: return;
        case 14:
          if (st.length >= 4) {   // deprecated accented character: base + accent by standard encoding
            const [adx, ady, bch, ach] = st.slice(-4), std = ch => (ch >= 32 && ch < 127 ? ch - 31 : ch >= 193 && ch <= 208 ? ACCENT_SID[ch] || 0 : 0);
            close();
            for (const [ch, dx, dy] of [[bch, 0, 0], [ach, adx, ady]]) {
              const g = c.charset.indexOf(std(ch));
              if (g > 0) for (const k of runCharstring(c, g)) out.push({ n: k.n.map(p => ({ ...p, x: p.x + dx, y: p.y + dy, ix: p.ix === null ? null : p.ix + dx, iy: p.iy === null ? null : p.iy + dy, ox: p.ox === null ? null : p.ox + dx, oy: p.oy === null ? null : p.oy + dy })) });
            }
          }
          open = false; break;
        case 15: vs = st.pop() || 0; break;
        case 16: { const n = st.pop() || 0, k = c.regions ? c.regions(vs) : 0; st.length = Math.max(0, st.length - n * k); break; }
        case 12: {
          const w = b[i++];
          if (w === 35) { curve(...st.slice(0, 6)); curve(...st.slice(6, 12)); st = []; }
          else if (w === 34) { const s = st; curve(s[0], 0, s[1], s[2], s[3], 0); curve(s[4], 0, s[5], -s[2], s[6], 0); st = []; }
          else if (w === 36) { const s = st; curve(s[0], s[1], s[2], s[3], s[4], 0); curve(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); st = []; }
          else if (w === 37) {
            const s = st, dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9], h = Math.abs(dx) > Math.abs(dy);
            curve(...s.slice(0, 6)); curve(s[6], s[7], s[8], s[9], h ? s[10] : -dx, h ? -dy : s[10]); st = [];
          } else {
            const B = () => st.pop() || 0;
            if (w === 9) st.push(Math.abs(B())); else if (w === 10) { const q = B(); st.push(B() + q); } else if (w === 11) { const q = B(); st.push(B() - q); }
            else if (w === 12) { const q = B(); st.push(B() / (q || 1)); } else if (w === 14) st.push(-B()); else if (w === 18) B();
            else if (w === 24) { const q = B(); st.push(B() * q); } else if (w === 26) st.push(Math.sqrt(B())); else if (w === 27) { const q = B(); st.push(q, q); }
            else if (w === 28) { const q = B(), p = B(); st.push(q, p); } else if (w === 20) { const k = B(); trans[k] = B(); } else if (w === 21) st.push(trans[B()] || 0);
            else if (w === 29) { const k = Math.max(0, B()); st.push(st.at(-1 - k) || 0); } else if (w === 23) st.push(0.5);
            else st = [];
          }
          break;
        }
        default: st = [];
      }
    }
  };
  if (c.charstrings[gid]) run(c.charstrings[gid], 0);
  close();
  for (const k of out) {
    const a = k.n[0], z = k.n.at(-1);
    if (k.n.length > 2 && Math.abs(a.x - z.x) < 0.01 && Math.abs(a.y - z.y) < 0.01) { a.ix = z.ix; a.iy = z.iy; k.n.pop(); }
    for (const p of k.n) {
      if (p.ix !== null && Math.hypot(p.ix - p.x, p.iy - p.y) < 0.01) p.ix = p.iy = null;
      if (p.ox !== null && Math.hypot(p.ox - p.x, p.oy - p.y) < 0.01) p.ox = p.oy = null;
      p.s = collinear(p);
    }
  }
  return out;
}
const ACCENT_SID = { 193: 124, 194: 125, 195: 126, 196: 127, 197: 128, 198: 129, 199: 130, 200: 131, 202: 132, 203: 133, 205: 134, 206: 135, 207: 136, 208: 137 };

// ─── Writing ────────────────────────────────────────────────────────────────

function csNum(w, v) {
  if (v >= -107 && v <= 107) w.u8(v + 139);
  else if (v >= 108 && v <= 1131) { v -= 108; w.u8(247 + (v >> 8), v & 255); }
  else if (v <= -108 && v >= -1131) { v = -v - 108; w.u8(251 + (v >> 8), v & 255); }
  else w.u8(28, (v >> 8) & 255, v & 255);
}

/** Contours → Type 2 charstring. widthOp: number to put first, or null when it equals the default. */
export function encodeCharstring(contours, widthOp = null) {
  const w = new Writer(256);
  if (widthOp !== null) csNum(w, widthOp);
  let x = 0, y = 0;
  const R = Math.round;
  let batch = [], op = 0;
  const flush = () => { if (!batch.length) return; for (const v of batch) csNum(w, v); w.u8(op); batch = []; };
  const emit = (o, ...v) => { if (op !== o || batch.length + v.length > 48) flush(); op = o; batch.push(...v); };
  for (const c of contours) {
    if (c.n.length < 2) continue;
    flush();
    const p0 = c.n[0], mx = R(p0.x) - x, my = R(p0.y) - y;
    if (!mx) { csNum(w, my); w.u8(4); } else if (!my) { csNum(w, mx); w.u8(22); } else { csNum(w, mx); csNum(w, my); w.u8(21); }
    x += mx; y += my;
    const segs = segments(c);
    segs.forEach(([, a, b, e, line], i) => {
      const ex = R(e[0]), ey = R(e[1]);
      if (line) {
        if (i === segs.length - 1) return;       // the closing line is implied
        const dx = ex - x, dy = ey - y;
        if (dx || dy) emit(5, dx, dy);
      } else {
        const ax = R(a[0]), ay = R(a[1]), bx = R(b[0]), by = R(b[1]);
        emit(8, ax - x, ay - y, bx - ax, by - ay, ex - bx, ey - by);
      }
      x = ex; y = ey;
    });
  }
  flush();
  w.u8(14);
  return w.done();
}

function writeIndex(items) {
  const w = new Writer(1024);
  w.u16(items.length);
  if (!items.length) return w.done();
  const total = items.reduce((s, x) => s + x.length, 0) + 1, sz = total < 256 ? 1 : total < 65536 ? 2 : total < 1 << 24 ? 3 : 4;
  w.u8(sz);
  let at = 1;
  const off = v => { for (let k = sz - 1; k >= 0; k--) w.u8(Math.floor(v / 2 ** (8 * k)) & 255); };
  off(at);
  for (const x of items) { at += x.length; off(at); }
  for (const x of items) w.bytes(x);
  return w.done();
}

function dictNum(w, v, fixed) {
  if (fixed) { w.u8(29).u32(v >>> 0); return; }
  if (Number.isInteger(v)) { if (Math.abs(v) < 32768) csNum(w, v); else w.u8(29).u32(v >>> 0); return; }
  const s = String(+v.toPrecision(9)).replace('e-', 'c').replace('e+', 'b').replace('e', 'b').replace(/^(-?)0\./, '$1.');
  const nib = [...s].map(ch => ({ '.': 10, b: 11, c: 12, '-': 14 }[ch] ?? +ch));
  nib.push(15); if (nib.length & 1) nib.push(15);
  w.u8(30);
  for (let i = 0; i < nib.length; i += 2) w.u8(nib[i] << 4 | nib[i + 1]);
}
const OFFSET_OPS = new Set([15, 16, 17, 18, 1236, 1237]);
function writeDict(d) {
  const w = new Writer(256);
  const keys = [...d.keys()];
  if (d.has(1230)) keys.sort((a, b) => (b === 1230) - (a === 1230));   // ROS comes first
  for (const op of keys) {
    for (const v of d.get(op)) dictNum(w, v, OFFSET_OPS.has(op) || op === 19);
    if (op >= 1200) w.u8(12, op - 1200); else w.u8(op);
  }
  return w.done();
}

/**
 * Serialise a CFF structure (as returned by parseCff, possibly with replaced charstrings,
 * charset and strings).
 */
export function writeCff(c) {
  const n = c.charstrings.length;
  const header = new Uint8Array([1, 0, 4, 4]);
  const names = writeIndex(c.names), strings = writeIndex(c.strings), gsubrs = writeIndex(c.gsubrs);
  const cs = new Writer(n * 2 + 1).u8(2);                      // charset, as ranges
  for (let i = 1; i < n;) {
    let r = 1;
    while (i + r < n && c.charset[i + r] === c.charset[i] + r && r < 65536) r++;
    cs.u16(c.charset[i], r - 1); i += r;
  }
  const charset = cs.done(), charstrings = writeIndex(c.charstrings);
  let fdselect = new Uint8Array(0);
  if (c.isCID) {
    const w = new Writer(64).u8(3).u16(0); let k = 0;
    for (let i = 0; i < n; i++) if (!i || c.fdsel[i] !== c.fdsel[i - 1]) { w.u16(i).u8(c.fdsel[i]); k++; }
    w.u16(n); w.set16(1, k); fdselect = w.done();
  }
  const privs = c.fds.map(fd => {
    const p = new Map(fd.priv); p.delete(19);
    if (!fd.subrs.length) return { bytes: writeDict(p), size: null };
    p.set(19, [0]);
    const size = writeDict(p).length;
    p.set(19, [size]);
    const w = new Writer(size + 64); w.bytes(writeDict(p)).bytes(writeIndex(fd.subrs));
    return { bytes: w.done(), size };
  });
  const top = new Map(c.top);
  top.delete(16);                                              // standard encoding; OpenType uses cmap
  top.set(15, [0]); top.set(17, [0]);
  if (c.isCID) { top.set(1236, [0]); top.set(1237, [0]); top.delete(18); } else top.set(18, [0, 0]);
  const fdDicts = () => c.fds.map((fd, i) => { const d = new Map(fd.dict); d.set(18, [privs[i].size ?? privs[i].bytes.length, privs[i].at || 0]); return writeDict(d); });
  const topLen = writeIndex([writeDict(top)]).length;
  let at = header.length + names.length + topLen + strings.length + gsubrs.length;
  top.set(15, [at]); at += charset.length;
  if (c.isCID) { top.set(1237, [at]); at += fdselect.length; }
  top.set(17, [at]); at += charstrings.length;
  const fdArrayLen = c.isCID ? writeIndex(fdDicts()).length : 0;
  if (c.isCID) { top.set(1236, [at]); at += fdArrayLen; }
  for (const p of privs) { p.at = at; at += p.bytes.length; }
  if (!c.isCID) top.set(18, [privs[0].size ?? privs[0].bytes.length, privs[0].at]);
  const w = new Writer(at + 16);
  w.bytes(header).bytes(names).bytes(writeIndex([writeDict(top)])).bytes(strings).bytes(gsubrs).bytes(charset).bytes(fdselect).bytes(charstrings);
  if (c.isCID) w.bytes(writeIndex(fdDicts()));
  for (const p of privs) w.bytes(p.bytes);
  return w.done();
}

const ascii = s => new Uint8Array([...String(s)].map(ch => (ch.charCodeAt(0) < 127 && ch.charCodeAt(0) > 31 ? ch.charCodeAt(0) : 63)));

/** String id for text, adding it to c.strings when it is not a standard string. */
export function sidFor(c, text) {
  c.sidMap ||= new Map([...CFF_STRINGS.map((s, i) => [s, i]), ...c.strings.map((s, i) => [latin1(s), i + 391])]);
  if (!c.sidMap.has(text)) { c.sidMap.set(text, 391 + c.strings.length); c.strings = [...c.strings, ascii(text)]; }
  return c.sidMap.get(text);
}

/** An empty CFF font to fill with charstrings. */
export function newCff({ psName, fullName, family, weight, version, upm, bbox, italicAngle }) {
  const c = { names: [ascii(psName)], top: new Map(), strings: [], gsubrs: [], charstrings: [], charset: [], fds: [{ dict: new Map(), priv: new Map([[20, [0]], [21, [0]]]), subrs: [] }], fdsel: null, isCID: false };
  c.top.set(0, [sidFor(c, version)]); c.top.set(2, [sidFor(c, fullName)]); c.top.set(3, [sidFor(c, family)]); c.top.set(4, [sidFor(c, weight)]);
  if (italicAngle) c.top.set(1202, [italicAngle]);
  if (upm !== 1000) c.top.set(1207, [1 / upm, 0, 0, 1 / upm, 0, 0]);
  c.top.set(5, bbox);
  return c;
}
