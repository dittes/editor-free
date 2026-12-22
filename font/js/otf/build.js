// otf/build.js
// Turns a FontDoc into font bytes. Tables of an opened font are kept and patched, so hints,
// OpenType features and languages survive; only what changed is written anew.

import { u16, i16, u32, tagAt, Writer, writeSfnt, readContainer, FontError } from './sfnt.js';
import { encodeSimple, encodeComposite, componentsOf, countRaw } from './glyf.js';
import { encodeCharstring, writeCff, newCff, sidFor } from './cff.js';
import { readModel, decodeOutline, rawGlyph, layoutFeatures, INFO_IDS } from './parse.js';
import { MAC_GLYPHS } from './names.js';
import { subset } from './hb.js';
import { bounds, reverse, removeOverlaps } from '../outline.js';

export const outlineKind = src => (src?.kind === 'glyf' ? 'glyf' : src ? 'cff' : 'glyf');
const EPOCH = Date.UTC(1904, 0, 1);

/**
 * Build a TTF (kind 'glyf') or OTF (kind 'cff').
 * overlaps: merge overlapping contours of drawn glyphs; project: embed the editable data.
 */
export async function buildSfnt(doc, { kind = outlineKind(doc.source), overlaps = false, project = false } = {}) {
  let src = doc.source;
  const ch = doc.changes();
  const convert = src && outlineKind(src) !== kind;
  const reshaped = ch.outlines || ch.widths || ch.added || ch.deleted.length || convert;
  if (src && !convert && !ch.any) return writeSfnt(src.tables);
  if (src?.variable && (reshaped || ch.kern || ch.cmap)) src = await staticModel(src);

  const tables = new Map(src?.tables || []);
  for (const t of ['DSIG', 'EFsd']) tables.delete(t);
  if (reshaped) for (const t of ['hdmx', 'LTSH', 'VDMX', 'TSI0', 'TSI1', 'TSI2', 'TSI3', 'TSI5', 'TTFA']) tables.delete(t);
  if (ch.added) tables.delete('sbix');

  // Glyph order: opened fonts keep theirs (deleted glyphs leave a gap that HarfBuzz closes at the end).
  const order = [], NONE = [];
  if (src) {
    for (let i = 0; i < src.numGlyphs; i++) order.push(doc.byId(i) || { id: i, name: src.glyphs[i].name, unicodes: NONE, width: 0, contours: [], comps: [], src: null, gone: true });
    for (const g of doc.glyphs) if (g.id >= src.numGlyphs) order.push(g);
  } else {
    const nd = doc.glyphs.find(g => g.name === '.notdef');
    order.push(nd || { id: -1, name: '.notdef', unicodes: NONE, width: Math.round(doc.metrics.upm / 2), contours: notdefContours(doc.metrics), comps: [], src: null });
    for (const g of doc.glyphs) if (g !== nd) order.push(g);
  }
  if (order.length > 65535) throw new FontError('too many glyphs');
  const gidOf = new Map(order.map((g, i) => [g.id, i]));

  const flip = kind === 'glyf' ? !doc.outerCW : doc.outerCW;
  const shape = async g => {
    let cs = doc.flat(g).filter(c => c.n.length > 2 || (c.n.length === 2 && c.n.some(p => p.ox !== null)));
    if (overlaps && g.src === null && cs.length > 1) cs = await removeOverlaps(cs, doc.outerCW);
    return flip ? cs.map(reverse) : cs;
  };

  const n = order.length, boxes = new Array(n).fill(null), lsb = new Int16Array(n);
  const head = src ? tables.get('head').slice() : newHead(doc.metrics.upm);

  if (reshaped || !src) {
    if (kind === 'glyf') {
      const keepRaw = src?.kind === 'glyf';
      const stale = new Map();               // composites whose parts were edited must be rewritten
      const isStale = gid => {
        if (stale.has(gid)) return stale.get(gid);
        const g = order[gid];
        let s = !(keepRaw && g.src === gid);
        stale.set(gid, s);
        if (!s) s = componentsOf(rawGlyph(src, gid)).some(k => k < n && isStale(k));
        stale.set(gid, s);
        return s;
      };
      const parts = [], loca = new Uint32Array(n + 1), simple = new Array(n), composite = [];
      let at = 0;
      for (let gid = 0; gid < n; gid++) {
        const g = order[gid];
        let bytes;
        if (!isStale(gid)) {
          bytes = rawGlyph(src, gid);
          simple[gid] = countRaw(bytes);
          if (bytes.length >= 10) boxes[gid] = [i16(bytes, 2), i16(bytes, 4), i16(bytes, 6), i16(bytes, 8)];
          lsb[gid] = src.lsb[gid];
          const cs = componentsOf(bytes);
          if (cs.length) composite.push([gid, cs]);
        } else {
          const o = doc.outline(g), comps = o.comps.filter(c => gidOf.has(c.id) && !order[gidOf.get(c.id)].gone);
          const scaled = comps.some(c => c.m.slice(0, 4).some(v => Math.abs(v) >= 2));
          let r;
          if (comps.length && !o.contours.length && !scaled) {
            const list = comps.map(c => ({ gid: gidOf.get(c.id), m: c.m }));
            r = encodeComposite(list, doc.flat(g));
            composite.push([gid, list.map(c => c.gid)]);
            simple[gid] = [0, 0];
          } else { r = encodeSimple(await shape(g), doc.metrics.upm / 2000); simple[gid] = [r.points, r.contours]; }
          bytes = r.bytes;
          if (r.box) { boxes[gid] = r.box; lsb[gid] = r.box[0]; }
        }
        parts.push(bytes);
        at += (bytes.length + 3) & ~3;
        loca[gid + 1] = at;
      }
      const glyf = new Uint8Array(Math.max(1, at));
      parts.forEach((p, i) => glyf.set(p, loca[i]));
      const long = at > 0x1fffe, lw = new Writer((n + 1) * 4);
      for (const v of loca) long ? lw.u32(v) : lw.u16(v / 2);
      tables.set('glyf', glyf); tables.set('loca', lw.done());
      for (const t of ['CFF ', 'CFF2', 'VORG']) tables.delete(t);
      head[50] = 0; head[51] = long ? 1 : 0;
      tables.set('maxp', maxpFor(src?.kind === 'glyf' ? src.tables.get('maxp') : null, n, simple, composite));
      if (!src || src.kind !== 'glyf') {
        tables.set('gasp', new Writer(8).u16(1, 1, 0xffff, 0x000f).done());
        tables.set('prep', new Uint8Array([0xb8, 0x01, 0xff, 0x85, 0xb0, 0x04, 0x8d]));     // dropout control for unhinted fonts
      }
    } else {
      const bboxes = [];
      let cff;
      if (src?.kind === 'cff') {
        cff = { ...src.cff, charstrings: src.cff.charstrings.slice(), charset: src.cff.charset.slice(), fdsel: src.cff.fdsel?.slice(), sidMap: null };
        if (cff.isCID && n > src.numGlyphs) { const f = new Uint8Array(n); f.set(cff.fdsel); cff.fdsel = f; }
      } else {
        const { info, metrics } = doc;
        cff = newCff({ psName: psName(info), fullName: fullName(info), family: info.family, weight: WEIGHTS[Math.round(metrics.weight / 100) * 100] || 'Regular', version: info.version, upm: metrics.upm, bbox: [0, 0, 0, 0], italicAngle: metrics.italicAngle });
        const freq = new Map();
        for (const g of order) freq.set(g.width, (freq.get(g.width) || 0) + 1);
        const def = [...freq].sort((a, b) => b[1] - a[1])[0][0];
        cff.fds[0].priv.set(20, [def]); cff.fds[0].priv.set(21, [def]);
      }
      let cid = cff.isCID ? Math.max(...cff.charset) : 0;
      for (let gid = 0; gid < n; gid++) {
        const g = order[gid];
        if (src?.kind === 'cff' && g.src === gid && g.width === src.advances[gid]) {
          lsb[gid] = src.lsb[gid];
          if (!cff.isCID && g.name !== src.glyphs[gid].name) cff.charset[gid] = sidFor(cff, g.name);
          continue;
        }
        const cs = await shape(g), b = bounds(cs);
        if (b) { boxes[gid] = [Math.floor(b.x0), Math.floor(b.y0), Math.ceil(b.x1), Math.ceil(b.y1)]; lsb[gid] = boxes[gid][0]; bboxes.push(boxes[gid]); }
        const p = cff.fds[cff.fdsel ? cff.fdsel[gid] : 0].priv, def = p.get(20)?.[0] || 0, nom = p.get(21)?.[0] || 0;
        cff.charstrings[gid] = encodeCharstring(cs, g.width === def ? null : g.width - nom);
        if (gid >= cff.charset.length || !cff.isCID) cff.charset[gid] = cff.isCID ? ++cid : gid ? sidFor(cff, g.name) : 0;
      }
      const old = src?.kind === 'cff' && cff.top.get(5);
      if (old) bboxes.push(old);
      cff.top = new Map(cff.top);
      if (bboxes.length) cff.top.set(5, bboxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]).map(Math.round));
      if (ch.info && src?.kind === 'cff') { cff.names = [new TextEncoder().encode(psName(doc.info))]; cff.top.set(2, [sidFor(cff, fullName(doc.info))]); cff.top.set(3, [sidFor(cff, doc.info.family)]); }
      tables.set('CFF ', writeCff(cff));
      tables.set('maxp', new Writer(6).u32(0x00005000).u16(n).done());
      for (const t of ['glyf', 'loca', 'cvt ', 'fpgm', 'prep', 'gasp', 'CFF2']) tables.delete(t);
    }
    writeWidths(tables, src, order, lsb, boxes, doc.metrics);
    const real = boxes.filter(Boolean);
    if (real.length) {
      let bb = real.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
      if (kind === 'cff' && src?.kind === 'cff') bb = bb.map((v, i) => (i < 2 ? Math.min(v, i16(head, 36 + i * 2)) : Math.max(v, i16(head, 36 + i * 2))));
      bb.forEach((v, i) => { head[36 + i * 2] = (v >> 8) & 255; head[37 + i * 2] = v & 255; });
    }
    for (const t of ['vmtx']) if (src && tables.has(t) && ch.added) { const o = tables.get(t), v = new Uint8Array(o.length + 2 * (n - src.numGlyphs)); v.set(o); tables.set(t, v); }
  } else if (src.kind === 'cff' && (ch.info || ch.names)) {
    const cff = { ...src.cff, top: new Map(src.cff.top), charset: src.cff.charset.slice(), sidMap: null };
    if (ch.info) { cff.names = [new TextEncoder().encode(psName(doc.info))]; cff.top.set(2, [sidFor(cff, fullName(doc.info))]); cff.top.set(3, [sidFor(cff, doc.info.family)]); }
    if (!cff.isCID) order.forEach((g, i) => { if (i && g.name !== src.glyphs[i].name) cff.charset[i] = sidFor(cff, g.name); });
    tables.set('CFF ', writeCff(cff));
  }

  if (!src || ch.cmap || ch.added || ch.deleted.length) tables.set('cmap', buildCmap(order, src));
  if (!src || ch.info) tables.set('name', buildNames(doc, src));
  if (!src || ch.metrics || ch.info || ch.added || ch.cmap) { patchHead(head, doc); tables.set('OS/2', buildOs2(tables.get('OS/2'), doc, order, src, ch)); patchHhea(tables, doc, src, ch); }
  // seconds since 1904, as a 64-bit number
  const secs = Math.floor((Date.now() - EPOCH) / 1000);
  new DataView(head.buffer, head.byteOffset).setUint32(28, Math.floor(secs / 2 ** 32)); new DataView(head.buffer, head.byteOffset).setUint32(32, secs >>> 0);
  tables.set('head', head);
  if (!src || ch.metrics || ch.names || ch.added || convert) tables.set('post', buildPost(tables.get('post'), doc, order, kind));

  if (ch.kern || (!src && doc.kern.size)) {
    const base = src?.kerning, pairs = [];
    if (base?.kind === 'gpos') { for (const [k, v] of doc.kern) { const [l, r] = k.split(',').map(Number); if (gidOf.has(l) && gidOf.has(r)) pairs.push([gidOf.get(l), gidOf.get(r), v - (l < src.numGlyphs && r < src.numGlyphs ? base.get(l, r) : 0)]); } }
    else {
      const all = new Map();
      if (base?.map) for (const [k, v] of base.map) all.set(k, v);
      for (const [k, v] of doc.kern) { const [l, r] = k.split(',').map(Number); if (gidOf.has(l) && gidOf.has(r)) all.set(gidOf.get(l) * 65536 + gidOf.get(r), v); }
      for (const [k, v] of all) pairs.push([Math.floor(k / 65536), k % 65536, v]);
      tables.delete('kern');
    }
    const used = pairs.filter(p => p[2]);
    if (used.length) tables.set('GPOS', injectKern(tables.get('GPOS'), used));
  }
  if (!tables.has('GSUB')) { const g = buildLigatures(order); if (g) tables.set('GSUB', g); }
  if (project) tables.set('EFsd', await projectTable(doc, tables));

  let out = writeSfnt(tables);
  if (ch.deleted.length) {
    const gone = new Set(ch.deleted), keep = [], unis = [];
    order.forEach((g, i) => { if (!gone.has(i)) { keep.push(i); unis.push(...g.unicodes); } });
    // Fonts too big for the subsetter keep the deleted glyphs as empty, unencoded slots.
    try { out = await subset(out, { gids: keep, unicodes: unis, noLayoutClosure: true }); } catch (err) { console.info('kept empty slots', err.message); }
  }
  return out;
}

/** A variable font frozen at its default (or given) position, glyph ids unchanged. */
export async function staticModel(src, axes) {
  const bytes = await subset(writeSfnt(src.tables), { ...(axes ? { axes } : { pinDefaults: true }), retainGids: true, noLayoutClosure: true });
  const { tables } = await readContainer(bytes);
  for (const t of ['STAT', 'avar', 'MVAR', 'fvar', 'gvar', 'cvar', 'HVAR', 'VVAR']) tables.delete(t);
  const model = readModel(tables, tables.has('glyf') ? 'glyf' : tables.has('CFF ') ? 'cff' : 'cff2').source;
  const head = tables.get('head').slice();
  if (i16(head, 36) > i16(head, 40)) {                   // the subsetter leaves the box of CFF2 fonts empty
    let b = [0, 0, 0, 0];
    for (let g = 0; g < model.numGlyphs; g++) { const q = bounds(decodeOutline(model, g).contours); if (q) b = [Math.min(b[0], q.x0), Math.min(b[1], q.y0), Math.max(b[2], q.x1), Math.max(b[3], q.y1)]; }
    [Math.floor(b[0]), Math.floor(b[1]), Math.ceil(b[2]), Math.ceil(b[3])].forEach((v, i) => { head[36 + i * 2] = (v >> 8) & 255; head[37 + i * 2] = v & 255; });
    tables.set('head', head);
  }
  return model;
}

export function notdefContours(m) {
  const w = Math.round(m.upm / 2), x = Math.round(m.upm * 0.06), t = Math.round(m.upm * 0.05), h = m.capHeight;
  const r = (a, b, c, d) => ({ n: [[a, b], [a, d], [c, d], [c, b]].map(([X, Y]) => ({ x: X, y: Y, ix: null, iy: null, ox: null, oy: null, s: false })) });
  return [r(x, 0, w - x, h), reverse(r(x + t, t, w - x - t, h - t))];
}

// ─── Small tables ───────────────────────────────────────────────────────────

export const WEIGHTS = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
export const fullName = i => `${i.family} ${i.style}`.trim();
export const psName = i => {
  const c = s => s.normalize('NFKD').replace(/ß/g, 'ss').replace(/[^\x21-\x7e]/g, '').replace(/[[\](){}<>/%\s]/g, '');
  return `${c(i.family) || 'Untitled'}-${c(i.style) || 'Regular'}`.slice(0, 63);
};

function newHead(upm) {
  const w = new Writer(54);
  const secs = Math.floor((Date.now() - EPOCH) / 1000);
  w.u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5).u16(0x0003, upm).u32(Math.floor(secs / 2 ** 32), secs >>> 0, 0, 0).i16(0, 0, 0, 0).u16(0, 8, 2, 0, 0);
  return w.done();
}
function patchHead(h, doc) {
  const v = Math.round((parseFloat(doc.info.version) || 1) * 65536), m = doc.metrics;
  h.set([v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], 4);
  const mac = (u16(h, 44) & ~3) | (m.bold ? 1 : 0) | (m.italic ? 2 : 0);
  h[44] = mac >> 8; h[45] = mac & 255;
}

function maxpFor(old, n, simple, composite) {
  const w = old ? old.slice() : new Writer(32).u32(0x00010000).u16(0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0).done();
  const set = (o, v) => { w[o] = v >> 8; w[o + 1] = v & 255; }, max = (o, v) => { if (v > u16(w, o)) set(o, v); };
  set(4, n);
  let p = 0, c = 0;
  for (const s of simple) if (s) { if (s[0] > p) p = s[0]; if (s[1] > c) c = s[1]; }
  max(6, p); max(8, c);
  const comps = new Map(composite), memo = new Map();
  const deep = (g, d = 0) => {
    if (memo.has(g)) return memo.get(g);
    let r = [...(simple[g] || [0, 0]), 0];
    if (comps.has(g) && d < 10) { r = [0, 0, 0]; for (const k of comps.get(g)) { const q = deep(k, d + 1); r[0] += q[0]; r[1] += q[1]; r[2] = Math.max(r[2], q[2]); } r[2]++; }
    memo.set(g, r); return r;
  };
  for (const [g, list] of composite) { const r = deep(g); max(10, r[0]); max(12, r[1]); max(28, list.length); max(30, r[2]); }
  return w;
}

function writeWidths(tables, src, order, lsb, boxes, metrics) {
  const n = order.length, w = new Writer(n * 4);
  let k = n;                                             // equal advances at the end are stored once
  while (k > 1 && order[k - 1].width === order[k - 2].width) k--;
  order.forEach((g, i) => { if (i < k) w.u16(Math.max(0, Math.round(g.width))); w.i16(lsb[i]); });
  tables.set('hmtx', w.done());
  const h = src ? tables.get('hhea').slice() : new Writer(36).u32(0x00010000).i16(metrics.ascender, metrics.descender, metrics.lineGap).u16(0).i16(0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0).u16(0).done();
  const set = (o, v) => { h[o] = (v >> 8) & 255; h[o + 1] = v & 255; };
  let minL = Infinity, minR = Infinity, ext = -Infinity, aw = 0;
  order.forEach((g, i) => { aw = Math.max(aw, g.width); const b = boxes[i]; if (b) { minL = Math.min(minL, lsb[i]); minR = Math.min(minR, g.width - lsb[i] - (b[2] - b[0])); ext = Math.max(ext, lsb[i] + b[2] - b[0]); } });
  set(10, Math.round(aw)); if (minL < Infinity) { set(12, minL); set(14, Math.round(minR)); set(16, ext); }
  set(34, k);
  tables.set('hhea', h);
}

function patchHhea(tables, doc, src, ch) {
  if (src && !ch.metrics) return;
  const h = tables.get('hhea').slice(), m = doc.metrics, set = (o, v) => { h[o] = (v >> 8) & 255; h[o + 1] = v & 255; };
  set(4, m.ascender); set(6, m.descender); set(8, m.lineGap);
  if (m.italicAngle) { set(18, 1000); set(20, Math.round(Math.tan(-m.italicAngle * Math.PI / 180) * 1000)); } else { set(18, 1); set(20, 0); }
  tables.set('hhea', h);
}

// Blocks a new font can reasonably cover: [first, last, OS/2 unicode range bit]
const RANGES = [[0x20, 0x7e, 0], [0xa0, 0xff, 1], [0x100, 0x17f, 2], [0x180, 0x24f, 3], [0x250, 0x2af, 4], [0x2b0, 0x2ff, 5], [0x300, 0x36f, 6], [0x370, 0x3ff, 7], [0x400, 0x52f, 9], [0x530, 0x58f, 10], [0x590, 0x5ff, 11], [0x600, 0x6ff, 13],
  [0x1e00, 0x1eff, 29], [0x1f00, 0x1fff, 30], [0x2000, 0x206f, 31], [0x2070, 0x209f, 32], [0x20a0, 0x20cf, 33], [0x2100, 0x214f, 35], [0x2150, 0x218f, 36], [0x2190, 0x21ff, 37], [0x2200, 0x22ff, 38], [0x2300, 0x23ff, 39], [0x2500, 0x257f, 43], [0x25a0, 0x25ff, 45], [0x2600, 0x26ff, 46], [0x2700, 0x27bf, 47], [0x3040, 0x309f, 49], [0x30a0, 0x30ff, 50], [0xe000, 0xf8ff, 60], [0xfb00, 0xfb4f, 62], [0x10000, 0x10ffff, 57]];

function buildOs2(old, doc, order, src, ch) {
  const m = doc.metrics;
  const b = old && old.length >= 78 ? old.slice() : newOs2(m.upm);
  const set = (o, v) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
  if (!src || ch.metrics || ch.info) {
    set(4, m.weight); set(6, m.widthClass); set(8, (u16(b, 8) & ~0xf) | m.embedding);
    let sel = u16(b, 62) & ~0x61;
    if (m.italic) sel |= 1;
    if (m.bold) sel |= 0x20;
    if (!m.italic && !m.bold) sel |= 0x40;
    if (!src && b.length >= 96) sel |= 0x80;       // use the typographic line metrics
    set(62, sel);
  }
  if (!src || ch.metrics) {
    set(68, m.ascender); set(70, m.descender); set(72, m.lineGap);
    let top = m.ascender, bottom = -m.descender;
    if (!src) for (const g of order) { const bb = !g.gone && g.id >= 0 && bounds(doc.flat(g)); if (bb) { top = Math.max(top, Math.ceil(bb.y1)); bottom = Math.max(bottom, Math.ceil(-bb.y0)); } }
    set(74, Math.max(0, top)); set(76, Math.max(0, bottom));
    if (b.length >= 90) { set(86, m.xHeight); set(88, m.capHeight); }
  }
  if (!src || ch.added || ch.cmap) {
    const widths = order.filter(g => g.width > 0).map(g => g.width);
    if (widths.length) set(2, Math.round(widths.reduce((a, v) => a + v, 0) / widths.length));
    let lo = 0xffff, hi = 0;
    const bits = [0, 1, 2, 3].map(i => (src ? u32(b, 42 + i * 4) : 0)), have = new Set();
    for (const g of order) for (const u of g.unicodes) {
      lo = Math.min(lo, u); hi = Math.max(hi, Math.min(u, 0xffff)); have.add(u);
      const r = RANGES.find(x => u >= x[0] && u <= x[1]);
      if (r) bits[r[2] >> 5] |= 1 << (r[2] & 31);
    }
    bits.forEach((v, i) => { b.set([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], 42 + i * 4); });
    if (lo <= hi) { set(64, lo); set(66, hi); }
    if (!src && b.length >= 86) {
      let cp = 0;
      const all = s => [...s].every(c => have.has(c.codePointAt(0)));
      if (all('AZaz')) cp |= 1;
      if (all('čřžłąę')) cp |= 2;
      if (all('БЯжы')) cp |= 4;
      if (all('ΔΩαω')) cp |= 8;
      if (all('ğışİ')) cp |= 16;
      if (all('āēķņ')) cp |= 128;
      b.set([0, 0, 0, cp || 1], 78);
    }
  }
  return b;
}
/** Lay out a fresh version 4 OS/2 table at the right offsets. */
function newOs2(upm) {
  const b = new Uint8Array(96), set = (o, v) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; }, e = v => Math.round(upm * v);
  set(0, 4); set(4, 400); set(6, 5);
  [e(.65), e(.6), 0, e(.075), e(.65), e(.6), 0, e(.35), e(.05), e(.26)].forEach((v, i) => set(10 + i * 2, v));
  b.set([0x4e, 0x4f, 0x4e, 0x45], 58);
  set(62, 0x40); set(92, 32); set(94, 2);
  return b;
}

function buildPost(old, doc, order, kind) {
  const m = doc.metrics, w = new Writer(1024);
  const ang = Math.round(m.italicAngle * 65536);
  w.u32(kind === 'cff' ? 0x00030000 : 0x00020000, ang >>> 0).i16(m.underlinePos, m.underlineThick).u32(m.mono ? 1 : 0);
  if (old) w.bytes(old.subarray(16, 32)); else w.u32(0, 0, 0, 0);
  if (kind === 'cff') return w.done();
  const mac = new Map(MAC_GLYPHS.map((s, i) => [s, i])), extra = [];
  w.u16(order.length);
  for (const g of order) { const nm = g.name.replace(/[^\x21-\x7e]/g, '').slice(0, 63) || 'glyph'; if (mac.has(nm)) w.u16(mac.get(nm)); else { w.u16(258 + extra.length); extra.push(nm); } }
  for (const s of extra) w.u8(s.length, ...[...s].map(c => c.charCodeAt(0)));
  return w.done();
}

function buildNames(doc, src) {
  const { info } = doc, base = src ? doc.base.info : {};
  const ribbi = /^(regular|italic|bold|bold italic)$/i.test(info.style);
  const set = new Map();
  if (!src || info.family !== base.family || info.style !== base.style || info.version !== base.version) {
    set.set(1, ribbi ? info.family : fullName(info)); set.set(2, ribbi ? info.style : 'Regular');
    set.set(3, `${info.version};${psName(info)}`); set.set(4, fullName(info)); set.set(6, psName(info));
    set.set(16, ribbi ? '' : info.family); set.set(17, ribbi ? '' : info.style); set.set(5, `Version ${info.version}`);
    for (const id of [18, 20, 21, 22, 25]) set.set(id, '');
  }
  for (const [k, id] of Object.entries(INFO_IDS)) if (k !== 'version' && (!src || info[k] !== base[k])) set.set(id, info[k] || '');
  const recs = (src?.names || []).filter(r => !set.has(r.id)).map(r => ({ ...r }));
  for (const [id, text] of set) {
    if (!text) continue;
    const w = new Writer(text.length * 2);
    for (let i = 0; i < text.length; i++) w.u16(text.charCodeAt(i));
    recs.push({ platform: 3, encoding: src?.symbol ? 0 : 1, language: 0x409, id, raw: w.done() });
  }
  recs.sort((a, b) => a.platform - b.platform || a.encoding - b.encoding || a.language - b.language || a.id - b.id);
  const ok = recs.filter(r => r.language < 0x8000);      // language-tag records need a format 1 table
  const w = new Writer(1024), data = new Writer(4096), seen = new Map();
  w.u16(0, ok.length, 6 + ok.length * 12);
  for (const r of ok) {
    const key = r.raw.join();
    if (!seen.has(key)) { seen.set(key, data.n); data.bytes(r.raw); }
    w.u16(r.platform, r.encoding, r.language, r.id, r.raw.length, seen.get(key));
  }
  return w.bytes(data.done()).done();
}

function buildCmap(order, src) {
  const all = [];
  order.forEach((g, gid) => { for (const u of g.unicodes) all.push([u, gid]); });
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const uniq = all.filter((p, i) => !i || p[0] !== all[i - 1][0]);
  const bmp = uniq.filter(p => p[0] < 0xffff);
  // format 4: runs of consecutive codes; a run with scattered glyph ids uses the glyph id array
  const segs = [], ids = [];
  for (let i = 0; i < bmp.length;) {
    let j = i + 1;
    while (j < bmp.length && bmp[j][0] === bmp[j - 1][0] + 1) j++;
    let k = i;
    const parts = [];
    while (k < j) { let e = k + 1; while (e < j && bmp[e][1] - bmp[k][1] === e - k) e++; parts.push([k, e]); k = e; }
    if (parts.length * 8 > 8 + (j - i) * 2) segs.push({ a: bmp[i][0], z: bmp[j - 1][0], ids: bmp.slice(i, j).map(p => p[1]) });
    else for (const [s, e] of parts) segs.push({ a: bmp[s][0], z: bmp[e - 1][0], delta: (bmp[s][1] - bmp[s][0]) & 0xffff });
    i = j;
  }
  let room = 65535 - 24;
  const kept = segs.filter(s => { room -= 8 + (s.ids ? s.ids.length * 2 : 0); return room > 0; });
  kept.push({ a: 0xffff, z: 0xffff, delta: 1 });
  const n = kept.length, pow = 2 ** Math.floor(Math.log2(n)), f4 = new Writer(1024);
  f4.u16(4, 0, 0, n * 2, pow * 2, Math.log2(pow), (n - pow) * 2);
  for (const s of kept) f4.u16(s.z); f4.u16(0);
  for (const s of kept) f4.u16(s.a);
  for (const s of kept) f4.u16(s.delta || 0);
  kept.forEach((s, i) => { if (!s.ids) { f4.u16(0); return; } f4.u16((n - i) * 2 + ids.length * 2); ids.push(...s.ids); });
  for (const g of ids) f4.u16(g);
  f4.set16(2, f4.n);
  const subs = [];
  const F4 = f4.pad(4).done();
  if (src?.symbol) subs.push([3, 0, F4]); else subs.push([0, 3, F4], [3, 1, F4]);
  if (uniq.length && uniq.at(-1)[0] > 0xffff) {
    const groups = [];
    for (const [u, g] of uniq) { const l = groups.at(-1); if (l && u === l[1] + 1 && g === l[2] + u - l[0]) l[1] = u; else groups.push([u, u, g]); }
    const f12 = new Writer(16 + groups.length * 12).u16(12, 0).u32(16 + groups.length * 12, 0, groups.length);
    for (const g of groups) f12.u32(...g);
    const F12 = f12.done();
    subs.push([0, 4, F12], [3, 10, F12]);
  }
  const old = src?.tables.get('cmap');                   // variation sequences are carried over
  if (old) for (let i = 0; i < u16(old, 2); i++) { const r = 4 + i * 8, off = u32(old, r + 4); if (u16(old, off) === 14) subs.push([u16(old, r), u16(old, r + 2), old.subarray(off, off + u32(old, off + 2))]); }
  subs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const w = new Writer(4096).u16(0, subs.length), at = new Map();
  let off = 4 + subs.length * 8;
  for (const [p, e, d] of subs) { if (!at.has(d)) { at.set(d, off); off += (d.length + 3) & ~3; } w.u16(p, e).u32(at.get(d)); }
  for (const d of at.keys()) w.bytes(d).pad(4);
  return w.done();
}

// ─── OpenType layout ────────────────────────────────────────────────────────

function coverageBytes(gids) {
  const ranges = [];
  gids.forEach((g, i) => { const l = ranges.at(-1); if (l && g === l[1] + 1) l[1] = g; else ranges.push([g, g, i]); });
  if (ranges.length * 6 < gids.length * 2) { const w = new Writer(64).u16(2, ranges.length); for (const r of ranges) w.u16(...r); return w.done(); }
  return new Writer(64).u16(1, gids.length).u16(...gids).done();
}

/** PairPos format 1 subtables for [left, right, xAdvance] */
function pairSubtables(pairs) {
  const by = new Map();
  for (const [l, r, v] of pairs) { if (!by.has(l)) by.set(l, []); by.get(l).push([r, v]); }
  const lefts = [...by.keys()].sort((a, b) => a - b), out = [];
  for (let i = 0; i < lefts.length;) {
    const part = [];
    let size = 10;
    while (i < lefts.length && (!part.length || size + 8 + by.get(lefts[i]).length * 4 < 60000)) { size += 8 + by.get(lefts[i]).length * 4; part.push(lefts[i++]); }
    const cov = coverageBytes(part), w = new Writer(size + 100);
    let at = 10 + part.length * 2;
    w.u16(1, at, 4, 0, part.length);
    at += cov.length;
    for (const l of part) { w.u16(at); at += 2 + by.get(l).length * 4; }
    w.bytes(cov);
    for (const l of part) { const s = by.get(l).sort((a, b) => a[0] - b[0]); w.u16(s.length); for (const [r, v] of s) w.u16(r).i16(v); }
    out.push(w.done());
  }
  return out;
}

const newScripts = () => ['DFLT', 'cyrl', 'grek', 'latn'].map(tag => ({ tag, def: { req: 0xffff, feats: [] }, langs: [] }));
function readScripts(b) {
  const sl = u16(b, 4), n = u16(b, sl), out = [];
  const sys = at => ({ req: u16(b, at + 2), feats: Array.from({ length: u16(b, at + 4) }, (_, i) => u16(b, at + 6 + i * 2)) });
  for (let i = 0; i < n; i++) {
    const at = sl + u16(b, sl + 2 + i * 6 + 4), d = u16(b, at), k = u16(b, at + 2);
    out.push({ tag: tagAt(b, sl + 2 + i * 6), def: d ? sys(at + d) : null, langs: Array.from({ length: k }, (_, j) => ({ tag: tagAt(b, at + 4 + j * 6), ...sys(at + u16(b, at + 8 + j * 6)) })) });
  }
  return out;
}
function writeScripts(scripts) {
  const w = new Writer(512).u16(scripts.length), recs = w.n;
  for (const s of scripts) w.tag(s.tag).u16(0);
  const sys = s => w.u16(0, s.req, s.feats.length).u16(...s.feats);
  scripts.forEach((s, i) => {
    const at = w.n;
    w.set16(recs + i * 6 + 4, at);
    w.u16(0, s.langs.length);
    for (const l of s.langs) w.tag(l.tag).u16(0);
    if (s.def) { w.set16(at, w.n - at); sys(s.def); }
    s.langs.forEach((l, j) => { w.set16(at + 4 + j * 6 + 4, w.n - at); sys(l); });
  });
  return w.done();
}

/** Add a pair-kerning lookup on top of whatever a GPOS table already does. */
export function injectKern(old, pairs) {
  const subs = pairSubtables(pairs);
  const feats = old ? layoutFeatures(old).map(f => ({ ...f, lookups: f.lookups.slice() })) : [];
  const scripts = old && u16(old, 4) ? readScripts(old) : newScripts();
  const oll = old ? u16(old, 8) : 0, nl = old && oll ? u16(old, oll) : 0;
  const kern = feats.filter(f => f.tag === 'kern');
  if (kern.length) for (const f of kern) f.lookups.push(nl);
  else {
    let at = feats.findIndex(f => f.tag > 'kern');
    if (at < 0) at = feats.length;
    feats.splice(at, 0, { tag: 'kern', lookups: [nl], params: 0 });
    const shift = i => (i !== 0xffff && i >= at ? i + 1 : i);
    for (const s of scripts) for (const l of [s.def, ...s.langs]) if (l) { l.req = shift(l.req); l.feats = [...l.feats.map(shift), at].sort((a, b) => a - b); }
  }
  const S = writeScripts(scripts);
  const F = new Writer(512).u16(feats.length);
  for (const f of feats) F.tag(f.tag).u16(0);
  const fAt = 10 + S.length;
  feats.forEach((f, i) => { f.pos = F.n; F.set16(2 + i * 6 + 4, F.n); F.u16(0, f.lookups.length).u16(...f.lookups); });
  const llAt = fAt + F.n, prologue = 2 + (nl + 1) * 2, lookup = 6 + subs.length * 2 + subs.length * 8;
  const oldAt = llAt + prologue + lookup;
  if (old) for (const f of feats) if (f.params) { const rel = oldAt + f.at + f.params - (fAt + f.pos); if (rel < 65536) F.set16(f.pos, rel); }
  const w = new Writer(oldAt + (old?.length || 0) + 1024);
  w.u32(0x00010000).u16(10, fAt, llAt).bytes(S).bytes(F.done()).u16(nl + 1);
  for (let i = 0; i < nl; i++) { const o = oldAt + oll + u16(old, oll + 2 + i * 2) - llAt; if (o > 65535) throw new FontError('GPOS overflow'); w.u16(o); }
  w.u16(prologue);
  w.u16(9, 0, subs.length);                              // extension lookup: reaches past 64 KB
  subs.forEach((_, i) => w.u16(6 + subs.length * 2 + i * 8));
  let blob = oldAt + (old?.length || 0);
  subs.forEach((s, i) => { const at = llAt + prologue + 6 + subs.length * 2 + i * 8; w.u16(1, 2).u32(blob - at); blob += s.length; });
  if (old) w.bytes(old);
  for (const s of subs) w.bytes(s);
  return w.done();
}

const LIG = { fi: ['f', 'i'], fl: ['f', 'l'], uniFB00: ['f', 'f'], uniFB01: ['f', 'i'], uniFB02: ['f', 'l'], uniFB03: ['f', 'f', 'i'], uniFB04: ['f', 'f', 'l'] };
/** Standard ligatures for glyphs named f_i, f_f_i … and for the Unicode ones (fi, uniFB00 …). */
export function buildLigatures(order) {
  const byName = new Map(order.map((g, i) => [g.name, i])), ligs = new Map();
  order.forEach((g, i) => {
    const parts = LIG[g.name] || (/^[^._]+(_[^._]+)+$/.test(g.name) ? g.name.split('_') : null);
    if (!parts || g.gone || (g.id >= 0 && g.empty)) return;
    const ids = parts.map(p => byName.get(p));
    if (ids.some(v => v === undefined)) return;
    if (!ligs.has(ids[0])) ligs.set(ids[0], []);
    ligs.get(ids[0]).push([i, ids.slice(1)]);
  });
  if (!ligs.size) return null;
  const firsts = [...ligs.keys()].sort((a, b) => a - b), cov = coverageBytes(firsts), sub = new Writer(256);
  let at = 6 + firsts.length * 2;
  sub.u16(1, at, firsts.length);
  at += cov.length;
  const sets = firsts.map(f => {
    const list = ligs.get(f).sort((a, b) => b[1].length - a[1].length), w = new Writer(64).u16(list.length);
    let o = 2 + list.length * 2;
    for (const [, rest] of list) { w.u16(o); o += 4 + rest.length * 2; }
    for (const [g, rest] of list) w.u16(g, rest.length + 1, ...rest);
    return w.done();
  });
  for (const s of sets) { sub.u16(at); at += s.length; }
  sub.bytes(cov); for (const s of sets) sub.bytes(s);
  const scripts = newScripts(); for (const s of scripts) s.def.feats = [0];
  const S = writeScripts(scripts), F = new Writer(16).u16(1).tag('liga').u16(8).u16(0, 1, 0).done();
  return new Writer(512).u32(0x00010000).u16(10, 10 + S.length, 10 + S.length + F.length).bytes(S).bytes(F).u16(1, 4).u16(4, 0, 1, 8).bytes(sub.done()).done();
}

// ─── Editable data for fonts made here ──────────────────────────────────────

const fingerprint = tables => {
  let h = 2166136261;
  for (const t of ['glyf', 'CFF ', 'hmtx', 'cmap']) { const b = tables.get(t); if (b) for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619); }
  return h >>> 0;
};
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Private table with the exact curves, components and kerning, so saving loses nothing. */
async function projectTable(doc, tables) {
  const json = JSON.stringify({ v: 1, print: fingerprint(tables), ...doc.toJSON() });
  return pipe(new TextEncoder().encode(json), new CompressionStream('deflate'));
}
/** The embedded project, or null when there is none or another program changed the font since. */
export async function readProject(tables) {
  if (!tables.has('EFsd')) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(await pipe(tables.get('EFsd'), new DecompressionStream('deflate'))));
    return data.v === 1 && data.print === fingerprint(tables) ? data : null;
  } catch { return null; }
}
