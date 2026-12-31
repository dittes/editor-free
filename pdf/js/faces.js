// faces.js
// The fonts a PDF page uses, ready for editing its text: which letters each one really holds,
// how wide they are and which code stands for them in the file. The same embedded font is used
// on the screen (as a FontFace) and when the edited text is written back.

import { pdfjs, fontBytes } from './lib.js';
import { fontNames } from './content.js';

const pages = new Map();      // source page -> Promise<{ byRes, byName }>
const loaded = new Map();     // pdf.js font name -> Promise<face or null>
export const FACES = new Map(); // key -> face, for drawing without waiting

export const faceKey = (src, index, res) => `${src.id}|${index}|${res}`;

/** Every font of a source page: by its name in the page's resources and by the name pdf.js gives it. */
export function pageFonts(src, index) {
  const key = `${src.id}:${index}`;
  if (!pages.has(key)) pages.set(key, read(src, index).catch(err => { console.warn('pageFonts', err); return { byRes: new Map(), byName: new Map() }; }));
  return pages.get(key);
}

async function read(src, index) {
  const { OPS } = await pdfjs();
  const page = await src.pdf.getPage(index + 1);
  const list = await page.getOperatorList();
  // Fonts set by the page itself, in order; drawings and annotations nested in it do not count
  const names = [];
  let depth = 0;
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    if (fn === OPS.paintFormXObjectBegin || fn === OPS.beginAnnotation) depth++;
    else if (fn === OPS.paintFormXObjectEnd || fn === OPS.endAnnotation) depth--;
    else if (fn === OPS.setFont && !depth) names.push(list.argsArray[i][0]);
  }
  const res = await fontNames(src, index);
  const byRes = new Map(), byName = new Map();
  if (res.length !== names.length) return { byRes, byName };
  for (let i = 0; i < res.length; i++) {
    if (byRes.has(res[i])) { if (byRes.get(res[i]).loaded !== names[i]) return { byRes: new Map(), byName: new Map() }; continue; }
    const f = page.commonObjs.has(names[i]) ? page.commonObjs.get(names[i]) : null;
    if (!f) continue;
    const info = describe(f);
    info.loaded = names[i]; info.res = res[i]; info.key = faceKey(src, index, res[i]);
    byRes.set(res[i], info);
    if (!byName.has(names[i])) byName.set(names[i], info);
  }
  return { byRes, byName };
}

function describe(f) {
  const name = (f.name || '').replace(/^[A-Z]{6}\+/, '');
  // Codes of composite fonts are read as two bytes; that holds for nearly all of them
  const cids = f.composite ? cidMap(f.cMap) : null;
  return {
    name, bytes: f.composite ? 2 : 1,
    sure: !f.vertical && !f.isType3Font && cids !== false && Math.abs((f.fontMatrix?.[0] ?? 0.001) - 0.001) < 1e-9,
    cids: cids || null, shown: f.toFontChar || [],
    widths: f.widths || [], dw: f.defaultWidth || 0,
    embedded: !f.missingFile && !!f.data, data: f.data, mime: f.mimetype,
    uni: f.toUnicode?._map || (Number.isInteger(f.toUnicode?.firstChar) ? { from: f.toUnicode.firstChar, to: f.toUnicode.lastChar } : []),
    bold: !!f.bold || !!f.black || /bold|black|heavy|semibold|demi|medi(?!um)|cmbx|sfbx/i.test(name),
    italic: !!f.italic || /ital|obli|cmti|cmsl|sfti|sfsl/i.test(name),
    kind: /courier|mono|consol|typewriter|cmtt/i.test(name) || f.isMonospace ? 'courier'
      : /arial|helvet|sans|calibri|verdana|segoe|roboto|open|carlito|inter|lato|tahoma/i.test(name) ? 'helvetica'
        : f.isSerifFont || /times|serif|roman|georgia|garamond|cambria|minion|nimbusrom|^cm[rbsti]|^sf(rm|bx|ti|sl)|lmroman|palat|book|caladea|charter/i.test(name) ? 'times' : 'helvetica',
  };
}

/** Code -> glyph number of a composite font; null when both are the same, false when codes are not two bytes. */
function cidMap(cmap) {
  if (!cmap || /^Identity/.test(cmap.name || '')) return null;
  const spaces = cmap.codespaceRanges || [];
  if (cmap.builtInCMap || spaces.some((r, i) => i !== 1 && r.length)) return false;
  const m = cmap._map || [], keys = Object.keys(m);
  return !keys.length || keys.every(k => +k === m[k] || m[k] == null) ? null : m;
}

/** Width of a code in thousandths of the font size. */
export const codeWidth = (info, code) => info.widths[info.cids ? info.cids[code] : code] ?? info.dw;

/** The font file with a character table of its own: pdf.js reaches glyphs by private codes, typing needs real letters. */
function withLetters(data, letters) {
  const src = new DataView(data.buffer, data.byteOffset, data.byteLength), n = src.getUint16(4), tables = [];
  let glyphOf = null;
  for (let i = 0; i < n; i++) {
    const at = 12 + i * 16, off = src.getUint32(at + 8), len = src.getUint32(at + 12);
    const t = { tag: src.getUint32(at), sum: src.getUint32(at + 4), bytes: data.subarray(off, off + len) };
    if (t.tag === 0x636d6170) glyphOf = readCmap(new DataView(data.buffer, data.byteOffset + off, len));
    tables.push(t);
  }
  if (!glyphOf) return null;
  const pairs = [...letters].map(([ch, code]) => [ch.codePointAt(0), glyphOf(code)]).filter(p => p[1]).sort((a, b) => a[0] - b[0]);
  if (!pairs.length) return null;
  const cmap = new DataView(new ArrayBuffer(12 + 16 + pairs.length * 12));
  cmap.setUint16(2, 1); cmap.setUint16(4, 3); cmap.setUint16(6, 10); cmap.setUint32(8, 12);
  cmap.setUint16(12, 12); cmap.setUint32(16, 16 + pairs.length * 12); cmap.setUint32(24, pairs.length);
  pairs.forEach(([u, g], i) => { cmap.setUint32(28 + i * 12, u); cmap.setUint32(32 + i * 12, u); cmap.setUint32(36 + i * 12, g); });
  for (const t of tables) if (t.tag === 0x636d6170) t.bytes = new Uint8Array(cmap.buffer);
  const size = tables.reduce((a, t) => a + ((t.bytes.length + 3) & ~3), 12 + n * 16);
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  out.set(data.subarray(0, 12));
  let pos = 12 + n * 16;
  tables.forEach((t, i) => {
    const at = 12 + i * 16;
    view.setUint32(at, t.tag); view.setUint32(at + 4, t.sum); view.setUint32(at + 8, pos); view.setUint32(at + 12, t.bytes.length);
    out.set(t.bytes, pos);
    pos += (t.bytes.length + 3) & ~3;
  });
  return out;
}

function readCmap(v) {
  const maps = [];
  for (let i = 0; i < v.getUint16(2); i++) {
    const at = v.getUint32(8 + i * 8), format = v.getUint16(at);
    if (format === 4) {
      const sc = v.getUint16(at + 6) / 2;
      maps.push(c => {
        for (let k = 0; k < sc; k++) {
          if (c > v.getUint16(at + 14 + k * 2)) continue;
          const start = v.getUint16(at + 16 + sc * 2 + k * 2);
          if (c < start) return 0;
          const delta = v.getUint16(at + 16 + sc * 4 + k * 2), ro = at + 16 + sc * 6 + k * 2, off = v.getUint16(ro);
          if (!off) return (c + delta) & 0xffff;
          const g = v.getUint16(ro + off + (c - start) * 2);
          return g ? (g + delta) & 0xffff : 0;
        }
        return 0;
      });
    } else if (format === 12) {
      maps.push(c => {
        for (let k = 0; k < v.getUint32(at + 12); k++) {
          const g = at + 16 + k * 12;
          if (c >= v.getUint32(g) && c <= v.getUint32(g + 4)) return v.getUint32(g + 8) + c - v.getUint32(g);
        }
        return 0;
      });
    }
  }
  return c => { for (const m of maps) { const g = m(c); if (g) return g; } return 0; };
}

const SAMPLE = 32;
let probe = null;

/** Letters the embedded font can really draw: the browser must use it for them, and there must be ink. */
function drawable(family, chars) {
  probe ||= Object.assign(document.createElement('canvas'), { width: SAMPLE * 2, height: SAMPLE * 2 }).getContext('2d', { willReadFrequently: true });
  const out = new Set();
  const width = (ch, rest) => { probe.font = `${SAMPLE}px "${family}", ${rest}`; return probe.measureText(ch).width; };
  for (const ch of chars) {
    const a = width(ch, 'monospace');
    if (Math.abs(a - width(ch, 'serif')) > 0.01 || Math.abs(a - width(ch, 'sans-serif')) > 0.01) continue;
    probe.clearRect(0, 0, SAMPLE * 2, SAMPLE * 2);
    probe.fillText(ch, SAMPLE / 2, SAMPLE * 1.4);
    const d = probe.getImageData(0, 0, SAMPLE * 2, SAMPLE * 2).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 30) { out.add(ch); break; }
  }
  return out;
}

/** The font for typing with it. Null when the file does not contain it or its letters are unknown. */
export async function loadFace(info) {
  if (!info?.embedded || !info.sure) return null;
  if (!loaded.has(info.loaded)) {
    loaded.set(info.loaded, (async () => {
      const codes = new Map();
      const add = (u, code) => {
        const ch = typeof u === 'number' ? String.fromCodePoint(u) : u;
        if (ch && [...ch].length === 1 && ch >= ' ' && !codes.has(ch) && codeWidth(info, code) > 0) codes.set(ch, code);
      };
      if (Array.isArray(info.uni)) info.uni.forEach((u, code) => add(u, code));
      else for (let c = info.uni.from; c <= Math.min(info.uni.to, info.uni.from + 0xffff); c++) add(c, c);
      if (!codes.size || codes.size > 5000) return null;
      const css = `pf-${info.loaded}`;
      const file = withLetters(info.data, [...codes].map(([ch, code]) => [ch, info.shown[code] ?? ch.codePointAt(0)]));
      if (!file) return null;
      const face = new FontFace(css, file, {});
      await face.load();
      document.fonts.add(face);
      const ok = drawable(css, [...codes.keys()].filter(c => c.trim()));
      const chars = new Map([...codes].filter(([ch]) => ok.has(ch) || ch === ' '));
      if (!ok.size) { document.fonts.delete(face); return null; }
      probe.font = `100px "${css}"`;
      const m = probe.measureText('x');
      // Where the browser puts the baseline in a line box of 1.2em
      const base = (1.2 - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100) / 2 + m.fontBoundingBoxAscent / 100;
      return { css: `"${css}"`, base, chars, bytes: info.bytes, width: ch => codeWidth(info, chars.get(ch)), name: info.name };
    })().catch(err => { console.warn('loadFace', err); return null; }));
  }
  const face = await loaded.get(info.loaded);
  if (face) FACES.set(info.key, { ...face, res: info.res });
  return face;
}

/** Load the fonts that edited text on these pages uses (after getting work back). */
export async function ensureFaces(doc) {
  for (const page of doc.pages) for (const o of page.objects) for (const s of o.styles || []) {
    if (!s.face || FACES.has(s.face)) continue;
    const [id, index, ...res] = s.face.split('|');
    const src = doc.sources.get(id);
    if (src) await loadFace((await pageFonts(src, +index)).byRes.get(res.join('|')));
  }
}

let fallback = null;
/** Letters of a text object that neither its own font nor the fonts this app brings along can write. */
export async function missingLetters(o) {
  const out = new Set();
  let at = 0;
  for (const [n, i] of o.runs || [[o.text.length, 0]]) {
    const face = o.styles?.[i]?.face && FACES.get(o.styles[i].face);
    for (const ch of o.text.slice(at, at + n)) if (ch > '\u024f' && !face?.chars.has(ch)) out.add(ch);
    at += n;
  }
  if (!out.size) return [];
  fallback ||= fontBytes(false).then(data => {
    const v = new DataView(data.buffer);
    for (let i = 0; i < v.getUint16(4); i++) if (v.getUint32(12 + i * 16) === 0x636d6170) return readCmap(new DataView(data.buffer, v.getUint32(20 + i * 16), v.getUint32(24 + i * 16)));
    return () => 1;
  }).catch(() => () => 1);
  const has = await fallback;
  return [...out].filter(ch => !has(ch.codePointAt(0)) && !/\s/.test(ch));
}
