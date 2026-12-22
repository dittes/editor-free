// ops.js
// Operations on whole fonts: starting a new one, building accented letters, spacing,
// slanting and scaling, the font check, importing drawings, and the PDF specimen.

import { MARKS, CHARSETS } from './charsets.js';
import { nameForUnicode } from './otf/names.js';
import { notdefContours, psName } from './otf/build.js';
import { bounds, flatten, transform, area, isHole, traceMask, fromCommands, toPathData, fixDirections, roundContours } from './outline.js';
import { parsePath, transformPath } from './svgpath.js';
import { pdfLib } from './lib.js';

// ─── New font ───────────────────────────────────────────────────────────────

const ZERO = new Set(MARKS);
const defaultWidth = (u, upm) => (ZERO.has(u) ? 0 : u === 0x20 || u === 0xa0 ? upm * 0.26 : upm * 0.6);

export const defaultInfo = (family, style = 'Regular') => ({ family, style, version: '1.000', copyright: '', trademark: '', manufacturer: '', designer: '', description: '', vendorURL: '', designerURL: '', license: '', licenseURL: '', sample: '' });
export const defaultMetrics = (upm = 1000, over = {}) => ({
  upm, ascender: Math.round(upm * 0.95), descender: Math.round(-upm * 0.25), lineGap: 0, xHeight: Math.round(upm * 0.5), capHeight: Math.round(upm * 0.7),
  underlinePos: Math.round(-upm * 0.1), underlineThick: Math.round(upm * 0.05), italicAngle: 0, mono: false, weight: 400, widthClass: 5, bold: false, italic: false, embedding: 0, ...over,
});

/** A new, empty font. sets: ids from CHARSETS, extra: more characters. */
export function newFontModel({ family, style = 'Regular', sets = ['basic'], extra = '', upm = 1000, metrics = {} }) {
  const m = defaultMetrics(upm, metrics);
  const codes = new Set(CHARSETS.filter(c => sets.includes(c[0])).flatMap(c => c[2]));
  for (const ch of extra) codes.add(ch.codePointAt(0));
  codes.add(0x20);
  const list = [...codes].sort((a, b) => a - b);
  let id = 0;
  const glyphs = [{ id: id++, name: '.notdef', unicodes: [], width: upm / 2, contours: notdefContours(m), comps: [], src: null }];
  for (const u of list) glyphs.push({ id: id++, name: nameForUnicode(u), unicodes: [u], width: Math.round(defaultWidth(u, upm)), contours: [], comps: [], src: null });
  return { info: defaultInfo(family, style), metrics: m, glyphs, source: null, format: 'ttf' };
}

/** Add glyphs for code points the font lacks. Returns the new glyphs. */
export function addCharacters(doc, codes) {
  return codes.filter(u => !doc.byUnicode(u)).map(u => doc.addGlyph({ name: nameForUnicode(u), unicodes: [u], width: defaultWidth(u, doc.metrics.upm) }));
}

// ─── Accented letters and other compounds ───────────────────────────────────

const SPACING = { 0x300: 0x60, 0x301: 0xb4, 0x302: 0x2c6, 0x303: 0x2dc, 0x304: 0xaf, 0x306: 0x2d8, 0x307: 0x2d9, 0x308: 0xa8, 0x30a: 0x2da, 0x30b: 0x2dd, 0x30c: 0x2c7, 0x327: 0xb8, 0x328: 0x2db, 0x326: 0x2c };
const FALLBACK = { 0x302: 0x5e, 0x303: 0x7e, 0x30a: 0xb0 };
const APOS_CARON = new Set([...'ďťľĽ'].map(c => c.codePointAt(0)));
// Simple compounds: [character, parts [char, dx, dy]] with positions worked out below
const REPEATS = { 0x201c: [0x2018, 2], 0x201d: [0x2019, 2], 0x201e: [0x201a, 2], 0x2026: [0x2e, 3], 0xab: [0x2039, 2], 0xbb: [0x203a, 2] };
const COPIES = { 0x201a: 0x2c, 0xa0: 0x20, 0x2010: 0x2d, 0xad: 0x2d, 0x2c6: 0x5e, 0x2bc: 0x2019 };

const ident = (dx = 0, dy = 0) => [1, 0, 0, 1, Math.round(dx), Math.round(dy)];

/** How a character would be composed: { base, marks } code points, or null. */
export function recipe(u) {
  const d = [...String.fromCodePoint(u).normalize('NFD')].map(c => c.codePointAt(0));
  return d.length > 1 && d.slice(1).every(m => ZERO.has(m)) ? { base: d[0], marks: d.slice(1) } : null;
}

/** Component list for an accented letter, or null when a part has not been drawn yet. */
export function composeAccent(doc, u) {
  const r = recipe(u);
  if (!r) return null;
  let base = null;
  const top = r.marks.some(m => m < 0x326 || m > 0x328);
  if (top && (r.base === 0x69 || r.base === 0x6a)) base = drawn(doc, r.base === 0x69 ? 0x131 : 0x237);
  base ||= drawn(doc, r.base);
  if (!base) return null;
  const bb = doc.box(base), m = doc.metrics, comps = [{ id: base.id, m: ident() }];
  const slant = Math.tan(-m.italicAngle * Math.PI / 180);
  let width = base.width, stack = 0;
  for (const mk of r.marks) {
    if (mk === 0x30c && APOS_CARON.has(u)) {                       // ď ť ľ take an apostrophe-like caron
      const q = drawn(doc, 0x2019) || drawn(doc, 0x27);
      if (!q) return null;
      const qb = doc.box(q), gap = m.upm * 0.03;
      comps.push({ id: q.id, m: ident(bb.x1 + gap - qb.x0, 0) });
      width = Math.max(width, bb.x1 + gap + (qb.x1 - qb.x0) + m.upm * 0.02);
      continue;
    }
    const g = drawn(doc, mk) || drawn(doc, SPACING[mk]) || drawn(doc, FALLBACK[mk]);
    if (!g) return null;
    const b = doc.box(g), cx = (b.x0 + b.x1) / 2, bx = (bb.x0 + bb.x1) / 2;
    if (mk === 0x328) comps.push({ id: g.id, m: ident(bb.x1 - m.upm * 0.02 - b.x1, 0) });
    else if (mk === 0x327 || mk === 0x326) comps.push({ id: g.id, m: ident(bx - cx, b.y1 > m.xHeight * 0.3 ? -b.y1 - m.upm * 0.04 : 0) });
    else {
      // Marks are drawn above the x-height; raise them for taller letters, and stack a second one.
      const low = Math.max(b.y0, m.xHeight), gap = Math.max(m.upm * 0.05, Math.min(low - m.xHeight, m.upm * 0.12));
      const dy = bb.y1 + gap - b.y0 + stack;
      comps.push({ id: g.id, m: ident(bx - cx + slant * dy, dy) });
      stack += b.y1 - b.y0 + m.upm * 0.03;
    }
  }
  return { comps, width: Math.round(width) };
}
const drawn = (doc, u) => { const g = u ? doc.byUnicode(u) : null; return g && !doc.isEmpty(g) ? g : null; };

/** i and j without their dots, taken from the drawn letters. */
function dotless(doc, u, from) {
  const g = doc.byUnicode(u), src = drawn(doc, from);
  if (!g || !src || !doc.isEmpty(g)) return false;
  const cs = doc.flat(src), keep = cs.filter(c => bounds([c]).y0 < doc.metrics.xHeight * 0.9);
  if (!keep.length || keep.length === cs.length) return false;
  doc.setGlyph(g.id, { contours: roundContours(keep), comps: [], width: src.width, src: null });
  return true;
}

/**
 * Fill empty accented letters (and simple repeats such as … and “) from drawn parts.
 * Returns the ids that were built and those that lack a part.
 */
export function buildCompounds(doc, { overwrite = false, ids = null } = {}) {
  const made = [], missing = [];
  if (dotless(doc, 0x131, 0x69)) made.push(doc.byUnicode(0x131).id);
  if (dotless(doc, 0x237, 0x6a)) made.push(doc.byUnicode(0x237).id);
  const list = doc.glyphs.filter(g => g.unicodes.length && (!ids || ids.has(g.id)));
  const wanted = g => overwrite ? doc.isEmpty(g) || (g.comps?.length && !g.contours.length) : doc.isEmpty(g);
  for (const g of list) {
    const u = g.unicodes[0];
    if (COPIES[u]) {
      const s = doc.byUnicode(COPIES[u]);
      if (u === 0xa0 && s && s.width !== g.width) { doc.setGlyph(g.id, { width: s.width }); continue; }
      if (s && !doc.isEmpty(s) && wanted(g)) { doc.setGlyph(g.id, { comps: [{ id: s.id, m: ident() }], contours: [], width: s.width, src: null }); made.push(g.id); }
      continue;
    }
    if (REPEATS[u]) {
      const s = drawn(doc, REPEATS[u][0]);
      if (!s || !wanted(g)) continue;
      const b = doc.box(s), stepX = REPEATS[u][0] === 0x2e ? s.width : b.x1 - b.x0 + doc.metrics.upm * 0.05, k = REPEATS[u][1];
      doc.setGlyph(g.id, { comps: Array.from({ length: k }, (_, i) => ({ id: s.id, m: ident(i * stepX, 0) })), contours: [], width: Math.round(s.width + (k - 1) * stepX), src: null });
      made.push(g.id);
      continue;
    }
    if (!recipe(u) || !wanted(g)) continue;
    const r = composeAccent(doc, u);
    if (!r) { missing.push(g.id); continue; }
    doc.setGlyph(g.id, { comps: r.comps, contours: [], width: r.width, src: null });
    made.push(g.id);
  }
  return { made, missing };
}

// ─── Spacing ────────────────────────────────────────────────────────────────

/**
 * Optical side bearings: open shapes (L, T, c) get less room than straight stems, so that
 * the white between letters looks even. `target` is the space next to a straight stem.
 */
export function opticalBearings(doc, g, target) {
  const cs = doc.flat(g), b = doc.box(g);
  if (!b) return null;
  const { xHeight, capHeight, upm } = doc.metrics;
  const lo = Math.max(b.y0, -upm * 0.02), hi = Math.min(b.y1, b.y1 > xHeight * 1.15 ? capHeight : xHeight);
  if (hi - lo < upm * 0.08) return [target, target];
  const rows = 24, L = new Array(rows).fill(Infinity), R = new Array(rows).fill(-Infinity);
  for (const c of cs) {
    const p = flatten(c, 16);
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
      for (let r = 0; r < rows; r++) {
        const y = lo + (hi - lo) * (r + 0.5) / rows;
        if ((y0 <= y) === (y1 <= y)) continue;
        const x = x0 + (x1 - x0) * (y - y0) / (y1 - y0);
        if (x < L[r]) L[r] = x; if (x > R[r]) R[r] = x;
      }
    }
  }
  const cap = target * 2.2, mean = a => a.reduce((s, v) => s + Math.min(cap, v), 0) / rows;
  const left = mean(L.map(v => (v === Infinity ? cap : v - b.x0))), right = mean(R.map(v => (v === -Infinity ? cap : b.x1 - v)));
  const min = target * 0.12;
  return [Math.round(Math.max(min, target - left * 0.75)), Math.round(Math.max(min, target - right * 0.75))];
}

const spaced = g => !g.unicodes.some(u => ZERO.has(u)) && g.name !== '.notdef';
export function autoSpace(doc, ids, target, optical = true) {
  let n = 0;
  for (const id of ids) {
    const g = doc.byId(id);
    if (!g || !spaced(g) || doc.isEmpty(g)) continue;
    if (g.comps?.length) continue;                     // follows its parts, updated below
    const [l, r] = optical ? opticalBearings(doc, g, target) : [target, target];
    if (doc.metrics.mono) {
      // The width stays as it is; the spare room is shared around the letter.
      const b = doc.box(g);
      doc.shift(id, Math.round((g.width - (b.x1 - b.x0) + l - r) / 2 - b.x0));
    } else doc.setBearings(id, l, r);
    n++;
  }
  refreshCompounds(doc);
  return n;
}
/** Re-place accents after their base letters moved or changed. */
export function refreshCompounds(doc) {
  const ids = new Set(doc.glyphs.filter(g => g.comps?.length && !g.contours.length && g.src === null && (recipe(g.unicodes[0] ?? -1) || REPEATS[g.unicodes[0]] || COPIES[g.unicodes[0]])).map(g => g.id));
  if (ids.size) buildCompounds(doc, { overwrite: true, ids });
}

export function transformGlyphs(doc, ids, { sx = 1, sy = 1, slant = 0, scaleWidth = true }) {
  const set = new Set(ids), k = Math.tan(slant * Math.PI / 180), M = [sx, 0, k * sy, sy, 0, 0];
  for (const id of ids) {
    const g = doc.byId(id);
    if (!g) continue;
    doc.outline(g);
    if (g.contours.length || g.comps.length) doc.editOutline(id, o => ({
      contours: roundContours(transform(o.contours, M)),
      // parts that are transformed themselves only need their offset adjusted
      comps: o.comps.map(c => (set.has(c.id) ? { ...c, m: [...c.m.slice(0, 4), sx * c.m[4] + k * sy * c.m[5], sy * c.m[5]] } : { ...c, m: [sx * c.m[0] + k * sy * c.m[1], sy * c.m[1], sx * c.m[2] + k * sy * c.m[3], sy * c.m[3], sx * c.m[4] + k * sy * c.m[5], sy * c.m[5]] })),
    }));
    if (scaleWidth && sx !== 1) doc.setGlyph(id, { width: Math.round(g.width * sx) });
  }
}

/** Text → glyph shapes for the specimen; missing characters are skipped. */
export function textPath(doc, text, size, x, y) {
  const s = size / doc.metrics.upm;
  return doc.layout(text).items.filter(i => i.g).map(i => toPathData(doc.flat(i.g), { scale: s, dx: x + i.x * s, dy: y, p: 2 })).join('');
}

// ─── Importing drawings ─────────────────────────────────────────────────────

/** Contours from an SVG file, in SVG units with y flipped up. */
export function contoursFromSVG(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.querySelector('svg');
  if (!root) throw new Error('SVG');
  // The live DOM resolves transforms, so mount an inert copy off-screen.
  root.querySelectorAll('script, foreignObject, image, use').forEach(n => n.remove());
  for (const n of root.querySelectorAll('style')) n.textContent = n.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\([^)]*\)/gi, 'none');
  for (const n of root.querySelectorAll('*')) for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:1000px;height:1000px;overflow:hidden';
  const svg = document.importNode(root, true);
  svg.removeAttribute('viewBox'); svg.setAttribute('width', 1000); svg.setAttribute('height', 1000);
  host.attachShadow({ mode: 'open' }).append(svg);        // its styles must not leak into the app
  document.body.append(host);
  try {
    const out = [];
    for (const n of svg.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line')) {
      if (n.closest('defs, clipPath, mask, symbol, pattern') || getComputedStyle(n).display === 'none') continue;
      const d = shapeToPath(n);
      if (!d) continue;
      const m = svg.getScreenCTM().inverse().multiply(n.getScreenCTM());
      const cs = fromCommands(transformPath(parsePath(d), m));
      const fill = getComputedStyle(n).fill;
      if (fill === 'none') continue;
      const eo = getComputedStyle(n).fillRule === 'evenodd';
      const up = transform(cs, [1, 0, 0, -1, 0, 0]);
      out.push(...(eo ? fixDirections(up) : up));
    }
    return out;
  } finally { host.remove(); }
}
function shapeToPath(n) {
  const v = k => parseFloat(n.getAttribute(k)) || 0;
  switch (n.tagName) {
    case 'path': return n.getAttribute('d');
    case 'rect': { const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(v); let rx = v('rx') || v('ry'), ry = v('ry') || rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      return rx ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}h${w}v${h}h${-w}z`; }
    case 'circle': case 'ellipse': { const cx = v('cx'), cy = v('cy'), rx = v('r') || v('rx'), ry = v('r') || v('ry'); return rx && ry ? `M${cx - rx} ${cy}a${rx} ${ry} 0 1 1 ${2 * rx} 0a${rx} ${ry} 0 1 1 ${-2 * rx} 0z` : null; }
    case 'polygon': case 'polyline': return n.getAttribute('points')?.trim() ? `M${n.getAttribute('points').trim()}Z` : null;
    default: return null;
  }
}

/** Trace the dark parts of a picture. threshold 0–1, invert for light on dark. */
export async function contoursFromImage(file, { threshold = 0.5, invert = false, detail = 0.5 } = {}) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, ink = new Uint8Array(w * h);
  let clear = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 128) clear++;
  const useAlpha = clear > w * h * 0.05;                // transparent pictures: trace what is opaque
  for (let i = 0; i < ink.length; i++) {
    const o = i * 4, lum = (px[o] * 0.299 + px[o + 1] * 0.587 + px[o + 2] * 0.114);
    ink[i] = useAlpha ? px[o + 3] : invert ? lum : 255 - lum;
  }
  // A light blur removes paper grain and scanner noise.
  const soft = blur(ink, w, h);
  const level = Math.round(255 * (useAlpha ? 0.5 : 1 - threshold));
  return traceMask(soft, w, h, { level: Math.max(1, Math.min(254, level)), error: 2.2 - detail * 1.8, minArea: Math.max(12, w * h * 0.00004) });
}
function blur(src, w, h) {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = (i ? 1 : 2) * (j ? 1 : 2); s += src[Y * w + X] * k; n += k; }
    out[y * w + x] = s / n;
  }
  return out;
}

/** Scale and place imported contours so they stand on the baseline at the wanted height. */
export function fitContours(contours, height, left, outerCW = true) {
  const b = bounds(contours);
  if (!b) return [];
  const k = height / Math.max(1e-6, b.y1 - b.y0);
  const out = roundContours(transform(contours, [k, 0, 0, k, left - b.x0 * k, -b.y0 * k])).filter(c => Math.abs(area(c)) > 4);
  return fixDirections(out, outerCW);
}

// ─── Font check ─────────────────────────────────────────────────────────────

/** Problems worth knowing before exporting: [{ level, text, params?, glyphs }] */
export function checkFont(doc) {
  const out = [], add = (level, text, glyphs = [], params = {}) => { if (glyphs.length || !params.need) out.push({ level, text, glyphs: glyphs.map(g => g.id), params: { n: glyphs.length, ...params } }); };
  const { metrics: m, info } = doc;
  const list = doc.glyphs, isBlank = g => g.unicodes.some(u => /[\p{Z}\p{Cc}\p{Cf}]/u.test(String.fromCodePoint(u)));
  const ownWork = g => g.src === null;
  if (!doc.byUnicode(0x20)) add('error', 'There is no space character. Text would show a box between words.');
  else if (!doc.byUnicode(0x20).width) add('warn', 'The space character has no width.');
  if (!info.family.trim()) add('error', 'The font has no family name.');
  if (psName(info).length >= 63) add('warn', 'The font name is very long. Some programs cut names after 31 characters.');
  const empty = list.filter(g => g.unicodes.length && !isBlank(g) && doc.isEmpty(g));
  add('warn', '{n} characters are still empty. They would show as blank space.', empty, { need: 1 });
  const decoded = list.filter(g => ownWork(g) && g.contours);
  add('warn', '{n} glyphs contain open paths. They are closed with a straight line on export.', decoded.filter(g => g.contours.some(c => c.open)), { need: 1 });
  add('info', '{n} glyphs contain stray points that are ignored on export.', decoded.filter(g => g.contours.some(c => c.n.length < 2)), { need: 1 });
  add('warn', '{n} glyphs have counters that are filled in because of the path direction.', decoded.filter(g => g.contours.length > 1 && g.contours.length < 40 && g.contours.some((c, i) => c.n.length > 2 && Math.abs(area(c)) > 50 && isHole(g.contours, i) && area(c) > 0 !== doc.outerCW)), { need: 1 });
  const zero = list.filter(g => g.unicodes.length && !g.width && !g.unicodes.some(u => /\p{M}|\p{Cf}|\p{Cc}/u.test(String.fromCodePoint(u))));
  add('warn', '{n} characters have no advance width, so the next letter lands on top of them.', zero, { need: 1 });
  if (list.length < 5000) add('info', '{n} glyphs rise above the ascender or fall below the descender and may be cut off.', list.filter(g => { const b = doc.box(g); return b && (b.y1 > m.ascender + 1 || b.y0 < m.descender - 1); }), { need: 1 });
  const seen = new Map(), dup = new Set();
  for (const g of list) for (const u of g.unicodes) { if (seen.has(u)) { dup.add(g); dup.add(seen.get(u)); } else seen.set(u, g); }
  add('error', '{n} glyphs share the same code point. Only the first one is used.', [...dup], { need: 1 });
  if (m.mono) { const w = new Set(list.filter(g => g.width && g.unicodes.length).map(g => g.width)); if (w.size > 1) add('warn', 'The font is marked as monospaced, but its characters have different widths.'); }
  if (m.descender > 0) add('error', 'The descender should be zero or negative.');
  if (doc.source?.variable && doc.changes().outlines) add('info', 'This is a variable font. With changed outlines it is saved as a static font at the default position.');
  return out;
}

// ─── Specimen (PDF) ─────────────────────────────────────────────────────────

/** A4 specimen: title, alphabet, sizes and the character table, drawn as vector outlines. */
export async function specimenPDF(doc, { pangram, title }) {
  const P = await pdfLib(), pdf = await P.PDFDocument.create();
  pdf.setTitle(title || doc.info.family);
  const label = await pdf.embedFont(P.StandardFonts.Helvetica), W = 595.28, H = 841.89, M = 46, ink = P.rgb(0.1, 0.1, 0.12), grey = P.rgb(0.5, 0.5, 0.55);
  const latin = s => [...s].map(c => { try { label.widthOfTextAtSize(c, 8); return c; } catch { return '?'; } }).join('');
  const page = () => { const p = pdf.addPage([W, H]); p.drawText(latin(`${doc.info.family} ${doc.info.style}`), { x: M, y: H - 28, size: 8, font: label, color: grey }); return p; };
  const draw = (p, text, size, x, y) => { const d = textPath(doc, text, size, 0, 0); if (d) p.drawSvgPath(d, { x, y, color: ink }); };
  const width = (text, size) => doc.layout(text).width * size / doc.metrics.upm;
  const usable = s => [...s].filter(c => c === ' ' || drawn(doc, c.codePointAt(0))).join('').trim();
  const p1 = page();
  let y = H - 110;
  const name = usable(doc.info.family) || usable('Aa') || '';
  if (name) { const size = Math.min(72, 64 * (W - 2 * M) / Math.max(1, width(name, 64))); draw(p1, name, size, M, y); }
  y -= 50;
  for (const row of ['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', 'abcdefghijklm', 'nopqrstuvwxyz', '0123456789', '.,;:!?&@()[]{}«»“”€$%']) {
    const s = usable(row);
    if (!s) continue;
    const size = Math.min(34, 34 * (W - 2 * M) / Math.max(1, width(s, 34)));
    draw(p1, s, size, M, y); y -= 44;
  }
  y -= 6;
  const line = usable(pangram);
  if (line) for (const size of [48, 36, 28, 22, 18, 14, 12, 10, 8]) {
    if (y < 60) break;
    let s = line;
    while (s && width(s, size) > W - 2 * M - 26) s = s.slice(0, -1);
    p1.drawText(String(size), { x: M, y, size: 7, font: label, color: grey });
    draw(p1, s, size, M + 26, y); y -= size * 1.28 + 4;
  }
  const list = doc.glyphs.filter(g => !doc.isEmpty(g)).slice(0, 2400), cols = 12, cell = (W - 2 * M) / cols, rows = Math.floor((H - 2 * M - 10) / (cell + 10));
  for (let i = 0; i < list.length; i += cols * rows) {
    const p = page();
    list.slice(i, i + cols * rows).forEach((g, k) => {
      const cx = M + (k % cols) * cell, cy = H - M - Math.floor(k / cols) * (cell + 10), { ascender: a, descender: d } = doc.metrics, s = Math.min(26 / doc.metrics.upm, (cell - 10) / (a - d));
      p.drawRectangle({ x: cx + 1, y: cy - cell, width: cell - 2, height: cell - 2, borderWidth: 0.4, borderColor: P.rgb(0.86, 0.86, 0.89) });
      p.drawSvgPath(toPathData(doc.flat(g), { scale: s, p: 2 }), { x: cx + (cell - g.width * s) / 2, y: cy - cell / 2 - (a + d) / 2 * s, color: ink });
      p.drawText(g.unicodes.length ? g.unicodes[0].toString(16).toUpperCase().padStart(4, '0') : latin(g.name).slice(0, 9), { x: cx + 2, y: cy - cell - 7, size: 5, font: label, color: grey });
    });
  }
  return pdf.save();
}


