// otf/parse.js
// Reads the tables the editor works with: names, metrics, character map, widths,
// kerning, OpenType features and variation axes. Outlines are decoded on demand.

import { u16, i16, u32, tagAt, readContainer, FontError } from './sfnt.js';
import { readLoca, decodeGlyph } from './glyf.js';
import { parseCff, runCharstring, cffGlyphNames } from './cff.js';
import { MAC_GLYPHS, nameForUnicode } from './names.js';
import { transform, bounds } from '../outline.js';

// ─── name ───────────────────────────────────────────────────────────────────

export function readNames(b) {
  const n = u16(b, 2), base = u16(b, 4), out = [];
  for (let i = 0; i < n; i++) {
    const r = 6 + i * 12;
    if (r + 12 > b.length) break;
    const [platform, encoding, language, id, len, off] = [0, 2, 4, 6, 8, 10].map(k => u16(b, r + k));
    out.push({ platform, encoding, language, id, raw: b.subarray(base + off, base + off + len) });
  }
  return out;
}
const MAC_ROMAN = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const nameText = r => {
  if (r.platform === 1) return [...r.raw].map(c => (c < 128 ? String.fromCharCode(c) : MAC_ROMAN[c - 128])).join('');
  let s = '';
  for (let i = 0; i + 1 < r.raw.length; i += 2) s += String.fromCharCode(u16(r.raw, i));
  return s;
};
/** The best text for a name id: English (Windows), any Windows, Unicode, then Macintosh. */
export function pickName(recs, id) {
  const rank = r => (r.platform === 3 && r.language === 0x409 ? 0 : r.platform === 3 && (r.language & 0x3ff) === 9 ? 1 : r.platform === 0 ? 2 : r.platform === 1 && r.language === 0 ? 3 : r.platform === 3 ? 4 : 5);
  const best = recs.filter(r => r.id === id && r.raw.length).sort((a, b) => rank(a) - rank(b))[0];
  return best ? nameText(best).replace(/\0/g, '').trim() : '';
}

export const INFO_IDS = { copyright: 0, version: 5, trademark: 7, manufacturer: 8, designer: 9, description: 10, vendorURL: 11, designerURL: 12, license: 13, licenseURL: 14, sample: 19 };

// ─── cmap ───────────────────────────────────────────────────────────────────

/** Map of code point → gid from the best subtable. */
export function readCmap(b) {
  const map = new Map();
  if (!b) return { map, symbol: false };
  const n = u16(b, 2), subs = [];
  for (let i = 0; i < n; i++) {
    const p = u16(b, 4 + i * 8), e = u16(b, 6 + i * 8), off = u32(b, 8 + i * 8), fmt = u16(b, off);
    const score = p === 3 && e === 10 ? 6 : p === 0 && (e === 4 || e === 6) ? 5 : p === 3 && e === 1 ? 4 : p === 0 && e !== 5 ? 3 : p === 3 && e === 0 ? 2 : p === 1 ? 1 : 0;
    if (score && [0, 4, 6, 10, 12, 13].includes(fmt)) subs.push({ p, e, off, fmt, score });
  }
  subs.sort((x, y) => y.score - x.score);
  const s = subs[0];
  if (!s) return { map, symbol: false };
  const o = s.off, add = (c, g) => { if (g) map.set(c, g); };
  if (s.fmt === 0) for (let c = 0; c < 256; c++) add(s.p === 1 && c > 127 ? MAC_ROMAN.charCodeAt(c - 128) : c, b[o + 6 + c]);
  if (s.fmt === 6) { const f = u16(b, o + 6), k = u16(b, o + 8); for (let i = 0; i < k; i++) add(f + i, u16(b, o + 10 + i * 2)); }
  if (s.fmt === 10) { const f = u32(b, o + 12), k = u32(b, o + 16); for (let i = 0; i < k; i++) add(f + i, u16(b, o + 20 + i * 2)); }
  if (s.fmt === 12 || s.fmt === 13) {
    const k = u32(b, o + 12);
    for (let i = 0; i < k; i++) {
      const r = o + 16 + i * 12, a = u32(b, r), z = Math.min(u32(b, r + 4), 0x10ffff), g = u32(b, r + 8);
      for (let c = a; c <= z; c++) add(c, s.fmt === 13 ? g : g + c - a);
    }
  }
  if (s.fmt === 4) {
    const k = u16(b, o + 6) / 2, E = o + 14, S = E + k * 2 + 2, D = S + k * 2, R = D + k * 2;
    for (let i = 0; i < k; i++) {
      const a = u16(b, S + i * 2), z = u16(b, E + i * 2), d = u16(b, D + i * 2), ro = u16(b, R + i * 2);
      for (let c = a; c <= z && c < 0xffff; c++) {
        if (!ro) { add(c, (c + d) & 0xffff); continue; }
        const at = R + i * 2 + ro + (c - a) * 2, g = at + 1 < b.length ? u16(b, at) : 0;
        add(c, g ? (g + d) & 0xffff : 0);
      }
    }
  }
  return { map, symbol: s.p === 3 && s.e === 0 };
}

// ─── post ───────────────────────────────────────────────────────────────────

function readPostNames(b, n) {
  if (!b || b.length < 32) return null;
  const v = u32(b, 0);
  if (v === 0x00010000) return MAC_GLYPHS.slice(0, n);
  if (v !== 0x00020000 || b.length < 34) return null;
  const k = u16(b, 32), idx = [], str = [];
  for (let i = 0; i < k; i++) idx.push(u16(b, 34 + i * 2));
  for (let at = 34 + k * 2; at < b.length;) { const l = b[at++]; str.push(String.fromCharCode(...b.subarray(at, at + l))); at += l; }
  return idx.map(i => (i < 258 ? MAC_GLYPHS[i] : str[i - 258] || null));
}

// ─── Kerning ────────────────────────────────────────────────────────────────

function coverage(b, at) {
  const fmt = u16(b, at), n = u16(b, at + 2), m = new Map();
  if (fmt === 1) for (let i = 0; i < n; i++) m.set(u16(b, at + 4 + i * 2), i);
  else for (let i = 0; i < n; i++) { const r = at + 4 + i * 6, a = u16(b, r), z = u16(b, r + 2), s = u16(b, r + 4); for (let g = a; g <= z; g++) m.set(g, s + g - a); }
  return m;
}
function classDef(b, at) {
  const m = new Map();
  if (u16(b, at) === 1) { const s = u16(b, at + 2), n = u16(b, at + 4); for (let i = 0; i < n; i++) m.set(s + i, u16(b, at + 6 + i * 2)); }
  else { const n = u16(b, at + 2); for (let i = 0; i < n; i++) { const r = at + 4 + i * 6; for (let g = u16(b, r); g <= u16(b, r + 2); g++) m.set(g, u16(b, r + 4)); } }
  return m;
}
const popcount = v => { let n = 0; while (v) { n += v & 1; v >>= 1; } return n; };
/** x-advance inside a value record, or 0 */
const advance = (b, at, fmt) => (fmt & 4 ? i16(b, at + 2 * popcount(fmt & 3)) : 0);

/** Layout features of GSUB/GPOS: [{ tag, lookups }] */
export function layoutFeatures(b) {
  if (!b || b.length < 10) return [];
  const fl = u16(b, 6), n = u16(b, fl), out = [];
  for (let i = 0; i < n; i++) {
    const at = fl + u16(b, fl + 2 + i * 6 + 4), k = u16(b, at + 2), lookups = [];
    for (let j = 0; j < k; j++) lookups.push(u16(b, at + 4 + j * 2));
    out.push({ tag: tagAt(b, fl + 2 + i * 6), lookups, params: u16(b, at), at });
  }
  return out;
}

/** Reads pair kerning. get(l, r) → value; pairs() lists explicit pairs for the panel. */
export function readKerning(tables, limit = 4000) {
  const gpos = tables.get('GPOS');
  const kernLookups = gpos ? [...new Set(layoutFeatures(gpos).filter(f => f.tag === 'kern').flatMap(f => f.lookups))].sort((a, b) => a - b) : [];
  if (kernLookups.length) {
    const ll = u16(gpos, 8), lookups = [];
    for (const li of kernLookups) {
      const lk = ll + u16(gpos, ll + 2 + li * 2), type = u16(gpos, lk), n = u16(gpos, lk + 4), subs = [];
      for (let i = 0; i < n; i++) {
        let at = lk + u16(gpos, lk + 6 + i * 2), ty = type;
        if (ty === 9) { ty = u16(gpos, at + 2); at += u32(gpos, at + 4); }
        if (ty !== 2) continue;
        const fmt = u16(gpos, at), v1 = u16(gpos, at + 4), v2 = u16(gpos, at + 6), s1 = popcount(v1) * 2, s2 = popcount(v2) * 2;
        const cov = coverage(gpos, at + u16(gpos, at + 2));
        if (fmt === 1) subs.push({ fmt, at, cov, v1, size: 2 + s1 + s2 });
        else subs.push({ fmt, at, cov, v1, size: s1 + s2, c1: classDef(gpos, at + u16(gpos, at + 8)), c2: classDef(gpos, at + u16(gpos, at + 10)), n1: u16(gpos, at + 12), n2: u16(gpos, at + 14) });
      }
      lookups.push(subs);
    }
    const inSub = (s, l, r) => {
      const i = s.cov.get(l);
      if (i === undefined) return null;
      if (s.fmt === 2) return advance(gpos, s.at + 16 + ((s.c1.get(l) || 0) * s.n2 + (s.c2.get(r) || 0)) * s.size, s.v1);
      const ps = s.at + u16(gpos, s.at + 10 + i * 2);
      let lo = 0, hi = u16(gpos, ps) - 1;
      while (lo <= hi) { const m = (lo + hi) >> 1, g = u16(gpos, ps + 2 + m * s.size); if (g === r) return advance(gpos, ps + 4 + m * s.size, s.v1); if (g < r) lo = m + 1; else hi = m - 1; }
      return null;
    };
    const get = (l, r) => {
      let sum = 0;
      for (const subs of lookups) for (const s of subs) { const v = inSub(s, l, r); if (v !== null) { sum += v; break; } }
      return sum;
    };
    const pairs = () => {
      const out = [];
      for (const subs of lookups) for (const s of subs) {
        if (s.fmt === 1) for (const [l, i] of s.cov) { const ps = s.at + u16(gpos, s.at + 10 + i * 2), k = u16(gpos, ps); for (let j = 0; j < k && out.length < limit; j++) out.push([l, u16(gpos, ps + 2 + j * s.size)]); }
        if (out.length >= limit) return out;
      }
      return out;
    };
    return { kind: 'gpos', get, pairs, hasClasses: lookups.some(l => l.some(s => s.fmt === 2)) };
  }
  const k = tables.get('kern');
  const map = new Map();
  if (k && u16(k, 0) === 0) {
    let at = 4;
    for (let i = 0, n = u16(k, 2); i < n; i++) {
      const len = u16(k, at + 2), cov = u16(k, at + 4);
      if (cov >> 8 === 0 && cov & 1) { const p = u16(k, at + 6); for (let j = 0; j < p && at + 20 + j * 6 <= k.length; j++) { const r = at + 14 + j * 6; map.set(u16(k, r) * 65536 + u16(k, r + 2), i16(k, r + 4)); } }
      at += len || k.length;
      if (at >= k.length) break;
    }
  }
  return { kind: map.size ? 'kern' : null, get: (l, r) => map.get(l * 65536 + r) || 0, pairs: () => [...map.keys()].slice(0, limit).map(v => [Math.floor(v / 65536), v % 65536]), map, hasClasses: false };
}

// ─── fvar ───────────────────────────────────────────────────────────────────

function readAxes(tables, names) {
  const b = tables.get('fvar');
  if (!b) return null;
  const at = u16(b, 4), n = u16(b, 8), sz = u16(b, 10), k = u16(b, 12), isz = u16(b, 14);
  const fx = o => (u32(b, o) | 0) / 65536, axes = [], instances = [];
  for (let i = 0; i < n; i++) {
    const r = at + i * sz, tag = tagAt(b, r);
    axes.push({ tag, min: fx(r + 4), def: fx(r + 8), max: fx(r + 12), hidden: !!(u16(b, r + 16) & 1), name: pickName(names, u16(b, r + 18)) || tag });
  }
  for (let i = 0; i < k; i++) {
    const r = at + n * sz + i * isz;
    instances.push({ name: pickName(names, u16(b, r)), values: Object.fromEntries(axes.map((a, j) => [a.tag, fx(r + 4 + j * 4)])) });
  }
  return { axes, instances };
}

// ─── Whole font ─────────────────────────────────────────────────────────────

/**
 * Parse font bytes into the editor's model. The result keeps the original tables so that
 * everything the editor does not touch (hints, features, languages) survives saving.
 */
export async function parseFont(bytes, index = 0) {
  const { format, tables, fonts } = await readContainer(bytes, index);
  for (const t of ['head', 'hhea', 'maxp', 'hmtx']) if (!tables.has(t)) throw new FontError(`missing ${t}`);
  const kind = tables.has('glyf') && tables.has('loca') ? 'glyf' : tables.has('CFF ') ? 'cff' : tables.has('CFF2') ? 'cff2' : null;
  if (!kind) throw new FontError('no outlines');
  return { format, fonts, index, ...readModel(tables, kind) };
}

export function readModel(tables, kind) {
  const head = tables.get('head'), hhea = tables.get('hhea'), hmtx = tables.get('hmtx'), os2 = tables.get('OS/2'), post = tables.get('post');
  const n = u16(tables.get('maxp'), 4), upm = u16(head, 18);
  const names = tables.has('name') ? readNames(tables.get('name')) : [];
  const src = { tables, kind, upm, numGlyphs: n, names };
  if (kind === 'glyf') src.loca = readLoca(tables.get('loca'), i16(head, 50) === 1, n);
  else src.cff = parseCff(tables.get(kind === 'cff' ? 'CFF ' : 'CFF2'), n);
  src.advances = new Uint16Array(n); src.lsb = new Int16Array(n);
  const nh = u16(hhea, 34);
  for (let i = 0; i < n; i++) {
    src.advances[i] = u16(hmtx, 4 * Math.min(i, nh - 1));
    src.lsb[i] = i < nh ? i16(hmtx, 4 * i + 2) : (4 * nh + 2 * (i - nh) + 1 < hmtx.length ? i16(hmtx, 4 * nh + 2 * (i - nh)) : 0);
  }
  const cmap = readCmap(tables.get('cmap'));
  src.symbol = cmap.symbol;
  const unis = new Map();
  for (const [c, g] of cmap.map) { if (g < n) { if (unis.has(g)) unis.get(g).push(c); else unis.set(g, [c]); } }
  const gnames = (kind === 'cff' && cffGlyphNames(src.cff)) || readPostNames(post, n) || [];
  const NONE = [];
  const glyphs = [], used = new Set();
  for (let i = 0; i < n; i++) {
    const unicodes = unis.get(i) || NONE;
    let name = gnames[i] || (i === 0 ? '.notdef' : unicodes.length ? nameForUnicode(unicodes[0]) : `glyph${String(i).padStart(5, '0')}`);
    if (used.has(name)) name = `${name}.${i}`;
    used.add(name);
    glyphs.push({ id: i, name, unicodes, width: src.advances[i], contours: null, comps: null, src: i });
  }
  src.glyphs = glyphs.slice();
  src.kerning = readKerning(tables);
  src.variable = readAxes(tables, names);
  src.features = [...new Set([...layoutFeatures(tables.get('GSUB')), ...layoutFeatures(tables.get('GPOS'))].map(f => f.tag))].sort();
  src.color = ['COLR', 'SVG ', 'sbix', 'CBDT'].some(t => tables.has(t));

  const family = pickName(names, 16) || pickName(names, 1) || 'Untitled', style = pickName(names, 17) || pickName(names, 2) || 'Regular';
  const info = { family, style };
  for (const [k, id] of Object.entries(INFO_IDS)) info[k] = pickName(names, id);
  info.version = (info.version.match(/\d+(\.\d+)?/) || ['1.000'])[0];
  const typo = os2 && os2.length >= 78;
  const mac = u16(head, 44);
  const v2 = os2 && u16(os2, 0) >= 2 && os2.length >= 90;
  const metrics = {
    upm, ascender: i16(hhea, 4), descender: i16(hhea, 6), lineGap: i16(hhea, 8),
    xHeight: v2 ? i16(os2, 86) : 0, capHeight: v2 ? i16(os2, 88) : 0,
    underlinePos: post ? i16(post, 8) : Math.round(-upm / 10), underlineThick: post ? i16(post, 10) : Math.round(upm / 20),
    italicAngle: post ? (u32(post, 4) | 0) / 65536 : 0, mono: post ? u32(post, 12) !== 0 : false,
    weight: typo ? u16(os2, 4) : (mac & 1 ? 700 : 400), widthClass: typo ? u16(os2, 6) || 5 : 5,
    bold: typo ? !!(u16(os2, 62) & 32) : !!(mac & 1), italic: typo ? !!(u16(os2, 62) & 1) : !!(mac & 2),
    embedding: typo ? u16(os2, 8) & 0xf : 0,
  };
  // Old fonts leave x-height and cap height out of OS/2: measure them.
  for (const [k, ch, fb] of [['xHeight', 'x', 0.5], ['capHeight', 'H', 0.7]]) {
    if (metrics[k]) continue;
    const g = cmap.map.get(ch.charCodeAt(0));
    metrics[k] = Math.round((g && bounds(decodeOutline(src, g).contours)?.y1) || upm * fb);
  }
  return { info, metrics, glyphs, source: src };
}

/** Raw bytes of a TrueType glyph. */
export const rawGlyph = (src, gid) => { const g = src.tables.get('glyf'); return g.subarray(src.loca[gid], Math.max(src.loca[gid], Math.min(g.length, src.loca[gid + 1]))); };

/** Outline of a source glyph: { contours, comps:[{id, m}] } */
export function decodeOutline(src, gid) {
  try {
    if (src.kind !== 'glyf') return { contours: runCharstring(src.cff, gid), comps: [] };
    const raw = rawGlyph(src, gid), d = decodeGlyph(raw);
    if (d.contours.length) {
      const dx = src.lsb[gid] - i16(raw, 2);         // rasterisers place xMin at the side bearing
      if (dx && !src.variable) d.contours = transform(d.contours, [1, 0, 0, 1, dx, 0]);
    }
    return { contours: d.contours, comps: d.comps.filter(c => c.gid < src.numGlyphs).map(c => ({ id: c.gid, m: c.m })) };
  } catch (err) { console.warn('glyph', gid, err); return { contours: [], comps: [] }; }
}
