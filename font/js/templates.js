// templates.js
// Starter fonts. Each template turns the centre lines from skeleton.js into real outlines:
// a pen of a certain shape runs along them, so weight, width, slant and roundness stay
// adjustable until the font is created. Afterwards everything is an ordinary, editable font.

import { SKELETON, MARK_SKELETON, ROUND_FORMS, PIXELS } from './skeleton.js';
import { MARKS, CHARSETS } from './charsets.js';
import { nameForUnicode } from './otf/names.js';
import { notdefContours, WEIGHTS } from './otf/build.js';
import { node, transform, bounds, area, reverse, fixDirections, isHole, roundContours, rectContour, ellipseContour, boolean, removeOverlaps } from './outline.js';
import { defaultInfo, defaultMetrics, buildCompounds, autoSpace, recipe } from './ops.js';
import { FontDoc } from './doc.js';

/** weight is the stroke in units; ranges: [min, max]. */
export const TEMPLATES = [
  { id: 'round', name: 'Round', desc: 'Friendly strokes with round ends', weight: 80, range: [30, 130], curve: 0.56, cap: 'round', forms: ROUND_FORMS, side: 62 },
  { id: 'geometric', name: 'Geometric', desc: 'Clear sans serif for headlines and text', weight: 84, range: [30, 130], curve: 0.56, cap: 'flat', side: 74 },
  { id: 'slab', name: 'Typewriter', desc: 'Sturdy slab serifs', weight: 62, range: [30, 100], curve: 0.57, cap: 'flat', serif: 74, side: 62 },
  { id: 'elegant', name: 'Elegant', desc: 'Strong contrast with hairline serifs', weight: 96, range: [50, 130], curve: 0.56, cap: 'flat', thin: 16, angle: 0, serif: 58, side: 54 },
  { id: 'calligraphy', name: 'Calligraphy', desc: 'Written with a broad nib', weight: 104, range: [50, 130], curve: 0.56, cap: 'butt', thin: 22, angle: 35, slant: 8, forms: ROUND_FORMS, side: 52 },
  { id: 'outline', name: 'Outline', desc: 'Neon sign: two thin lines', weight: 116, range: [80, 130], curve: 0.6, cap: 'round', inline: 20, forms: ROUND_FORMS, side: 62 },
  { id: 'stencil', name: 'Stencil', desc: 'Bold letters with bridges, ready for cutting', weight: 122, range: [80, 130], curve: 0.62, cap: 'flat', stencil: 44, side: 66 },
  { id: 'pixel', name: 'Pixel', desc: 'Square pixels like an old game', pixel: 'square' },
  { id: 'dots', name: 'Dot matrix', desc: 'Round dots like a display board', pixel: 'dot', weight: 82, range: [50, 100] },
];
export const defaultsOf = tpl => ({ weight: tpl.weight, width: 100, slant: tpl.slant || 0, curve: Math.round((tpl.curve || 0.56) * 100) });

// ─── Centre lines ───────────────────────────────────────────────────────────

/** Skeleton text → { strokes: [{ pts: [x, y], segs: [[c1, c2, end, line]], closed }], dots } */
function read(d, k) {
  const strokes = [], dots = [];
  let cur = null, x = 0, y = 0;
  const seg = (a, b, e, line = false) => { cur.segs.push([a, b, e, line]); [x, y] = e; };
  const start = () => { if (!cur) strokes.push(cur = { from: [x, y], segs: [], closed: false }); };
  for (const [, op, args] of d.matchAll(/([MLHVCZen@])([^MLHVCZen@]*)/g)) {
    const v = (args.match(/-?\d*\.?\d+/g) || []).map(Number);
    if (op === 'M') { cur = null; [x, y] = v; for (let i = 2; i < v.length; i += 2) { start(); seg(null, null, [v[i], v[i + 1]], true); } } else if (op === '@') dots.push(v);
    else if (op === 'Z') { cur.closed = true; cur = null; } else {
      start();
      if (op === 'L') for (let i = 0; i < v.length; i += 2) seg(null, null, [v[i], v[i + 1]], true);
      if (op === 'H') seg(null, null, [v[0], y], true);
      if (op === 'V') seg(null, null, [x, v[0]], true);
      if (op === 'C') for (let i = 0; i < v.length; i += 6) seg([v[i], v[i + 1]], [v[i + 2], v[i + 3]], [v[i + 4], v[i + 5]]);
      if (op === 'e') seg([x + (v[0] - x) * k, y], [v[0], v[1] - (v[1] - y) * k], v.slice(0, 2));
      if (op === 'n') seg([x, y + (v[1] - y) * k], [v[0] - (v[0] - x) * k, v[1]], v.slice(0, 2));
    }
  }
  return { strokes: strokes.filter(s => s.segs.length), dots };
}

const KNOTS = [-200, 0, 500, 700];
/** Move the centre lines inwards so that the ink, not the line, reaches the guide lines. */
function fitY(hy) {
  const to = [-200 + hy, hy, 500 - hy, 700 - hy];
  return y => { if (y <= -200) return y + hy; if (y >= 700) return y - hy; const i = y < 0 ? 0 : y < 500 ? 1 : 2; return to[i] + (y - KNOTS[i]) * (to[i + 1] - to[i]) / (KNOTS[i + 1] - KNOTS[i]); };
}

// ─── Outlining a stroke ─────────────────────────────────────────────────────

const unit = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l < 1e-6 ? null : [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
const startDir = (p, s) => (s[3] ? unit(p, s[2]) : unit(p, s[0]) || unit(p, s[1]) || unit(p, s[2]));
const endDir = (p, s) => (s[3] ? unit(p, s[2]) : unit(s[1], s[2]) || unit(s[0], s[2]) || unit(p, s[2]));
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

/** One side of a curve at distance r (positive: left), keeping the shape of the handles. */
function offset(p, s, r) {
  const d0 = startDir(p, s), d1 = endDir(p, s), q = [p[0] - d0[1] * r, p[1] + d0[0] * r], e = [s[2][0] - d1[1] * r, s[2][1] + d1[0] * r];
  if (s[3]) return { from: q, seg: [null, null, e, true] };
  const l0 = Math.hypot(s[0][0] - p[0], s[0][1] - p[1]), l1 = Math.hypot(s[2][0] - s[1][0], s[2][1] - s[1][1]), den = cross(d0, d1);
  let k0, k1;
  if (Math.abs(den) > 0.25) {                            // keep the handle's share of the way to the tangents' crossing
    const at = (a, b) => [cross([b[0] - a[0], b[1] - a[1]], d1) / den, cross([b[0] - a[0], b[1] - a[1]], d0) / den];
    const [u0, u1] = at(p, s[2]), [v0, v1] = at(q, e);
    k0 = v0 / u0; k1 = v1 / u1;
    if (!(k0 > 0) || !(k1 > 0) || k0 > 6 || k1 > 6) k0 = undefined;
  }
  if (k0 === undefined) k0 = k1 = Math.hypot(e[0] - q[0], e[1] - q[1]) / Math.max(1e-6, Math.hypot(s[2][0] - p[0], s[2][1] - p[1]));
  return { from: q, seg: [[q[0] + d0[0] * l0 * k0, q[1] + d0[1] * l0 * k0], [e[0] - d1[0] * l1 * k1, e[1] - d1[1] * l1 * k1], e, false] };
}
/** Chain of points and segments → contour nodes. */
function contour(from, segs) {
  const n = [node(...from)];
  for (const [a, b, e] of segs) { if (a) { n.at(-1).ox = a[0]; n.at(-1).oy = a[1]; } n.push(node(e[0], e[1], b?.[0] ?? null, b?.[1] ?? null)); }
  const z = n.at(-1), s = n[0];
  if (n.length > 2 && Math.hypot(z.x - s.x, z.y - s.y) < 1e-3) { s.ix = z.ix; s.iy = z.iy; n.pop(); }
  return { n };
}
function backwards(from, segs) {
  const pts = [from, ...segs.map(s => s[2])], out = [];
  for (let i = segs.length - 1; i >= 0; i--) out.push([segs[i][1], segs[i][0], pts[i], segs[i][3]]);
  return { from: pts.at(-1), segs: out };
}
const ccw = c => (area(c) < 0 ? reverse(c) : c);

/** All pieces (to be merged) that a round pen of radius r leaves along a stroke. */
function expand(st, r, round) {
  const out = [], pts = [st.from, ...st.segs.map(s => s[2])], n = st.segs.length;
  const corner = i => { const a = endDir(pts[i], st.segs[i]), b = startDir(pts[i + 1], st.segs[(i + 1) % n]); return a[0] * b[0] + a[1] * b[1] < 0.995 ? [a, b] : null; };
  const runs = []; let run = [0];
  for (let i = 0; i < n - 1; i++) { if (corner(i)) { runs.push(run); run = []; } run.push(i + 1); }
  runs.push(run);
  if (st.closed && runs.length === 1 && !corner(n - 1)) {
    const L = st.segs.map((s, i) => offset(pts[i], s, r)), R = st.segs.map((s, i) => offset(pts[i], s, -r));
    const a = contour(L[0].from, L.map(o => o.seg)), b = contour(R[0].from, R.map(o => o.seg)), big = Math.abs(area(a)) > Math.abs(area(b)) ? a : b, small = big === a ? b : a;
    return { ring: [ccw(big), reverse(ccw(small))], pieces: [] };
  }
  for (const ids of runs) {
    const L = ids.map(i => offset(pts[i], st.segs[i], r)), R = ids.map(i => offset(pts[i], st.segs[i], -r));
    const back = backwards(R[0].from, R.map(o => o.seg));
    out.push(ccw(contour(L[0].from, [...L.map(o => o.seg), [null, null, back.from, true], ...back.segs])));
  }
  for (let i = 0; i < (st.closed ? n : n - 1); i++) {
    const c = corner(i); if (!c) continue;
    const p = pts[i + 1], [a, b] = c, side = cross(a, b) > 0 ? -1 : 1, q = [p[0] - a[1] * r * side, p[1] + a[0] * r * side], e = [p[0] - b[1] * r * side, p[1] + b[0] * r * side];
    if (round) { out.push(ccw(ellipseContour(p[0] - r, p[1] - r, p[0] + r, p[1] + r))); continue; }
    const cos = a[0] * b[0] + a[1] * b[1], len = r * Math.sqrt((1 - cos) / Math.max(1e-6, 1 + cos));
    const tip = len < r * 9 ? [[q[0] + a[0] * len, q[1] + a[1] * len]] : [];
    out.push(ccw({ n: [p, q, ...tip, e].map(v => node(...v)) }));
  }
  if (round && !st.closed) for (const p of [pts[0], pts.at(-1)]) out.push(ccw(ellipseContour(p[0] - r, p[1] - r, p[0] + r, p[1] + r)));
  return { pieces: out };
}

const pointMap = (st, f) => ({ ...st, from: f(st.from), segs: st.segs.map(s => [s[0] && f(s[0]), s[1] && f(s[1]), f(s[2]), s[3]]) });
const zone = y => KNOTS.some(k => Math.abs(k - y) < 0.5);
const upright = d => d && Math.abs(d[1]) > 0.35;

/** Outline one character. Returns contours running counter-clockwise outside. */
export async function drawCharacter(tpl, skeleton, o, ch = 'a') {
  const letter = /[\p{L}\p{N}]/u.test(ch), small = /\p{Ll}/u.test(ch), frame = o.frame || o.weight;      // frame: the stroke that has to fit the guide lines
  const thick = o.weight, thin = Math.min(thick, tpl.thin ? tpl.thin * (0.5 + thick / tpl.weight / 2) * (letter ? 1 : 2.2) : thick), a = (tpl.angle || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), r = thin / 2, q = thin / thick;
  const hx = Math.hypot(thick / 2 * ca, r * sa), hy = Math.hypot(thick / 2 * sa, r * ca), k = o.curve / 100, my = fitY(hy + (frame - thick) / 2), sx = o.width / 100 * (1 + (frame - 80) / 900);
  // The pen is an ellipse. In a space squeezed along the pen it becomes a circle.
  const toPen = [q * ca, -sa, q * sa, ca, 0, 0], det = q, fromPen = [ca / det, sa / det, -q * sa / det, q * ca / det, 0, 0];
  const into = ([x, y]) => [toPen[0] * x + toPen[2] * y, toPen[1] * x + toPen[3] * y];
  const { strokes, dots } = read(skeleton, k), round = tpl.cap === 'round';
  const parts = [], rings = [], serifs = [];
  for (const raw of strokes) {
    let st = pointMap(raw, ([x, y]) => [x * sx, my(y)]);
    const ys = [raw.from, ...raw.segs.map(s => s[2])].map(p => p[1]);
    let clip = null;
    if (tpl.cap === 'flat') {
      const ends = raw.closed ? [] : [0, 1];
      for (const e of ends) {
        const y0 = e ? ys.at(-1) : ys[0], last = st.segs.length - 1;
        const d = e ? endDir(last ? st.segs[last - 1][2] : st.from, st.segs[last]) : startDir(st.from, st.segs[0]).map(v => -v);
        if (!zone(y0) || !upright(d) || (e ? !st.segs[last][3] : !st.segs[0][3])) continue;
        const plain = Math.abs(d[0]) < 0.02, len = plain ? hy : (hy + 1.3 * hx * Math.abs(d[0])) / Math.abs(d[1]), p = e ? st.segs[last][2] : st.from, w = [p[0] + d[0] * len, p[1] + d[1] * len];
        if (e) st.segs[last] = [null, null, w, true]; else st.from = w;
        if (tpl.serif && letter) {
          const half = hx + tpl.serif * (0.6 + 0.4 * o.width / 100), bar = tpl.thin ? thin : thick * 0.86, top = d[1] > 0, x = p[0] + d[0] / d[1] * (top ? hy : -hy);
          // Small letters carry their top serif on the left; a, d and u end in a foot on the right.
          const l = x - (plain && !top && small && 'adu'.includes(ch) ? hx : half), r1 = x + (plain && top && small ? hx : half);
          serifs.push(top ? rectContour(l, y0 - bar, r1, y0) : rectContour(l, y0, r1, y0 + bar));
        }
      }
      const diagonal = raw.segs.some((s, i) => { const p = i ? raw.segs[i - 1][2] : raw.from; return s[3] && s[2][0] !== p[0] && s[2][1] !== p[1]; });
      if (diagonal) clip = [zone(Math.min(...ys)) ? Math.min(...ys) : -900, zone(Math.max(...ys)) ? Math.max(...ys) : 1500];
    }
    const { ring, pieces } = expand(pointMap(st, into), r, round);
    if (ring) { rings.push(transform(ring, fromPen)); continue; }
    let cs = transform(pieces, fromPen);
    if (clip) { const b = bounds(cs); if (b.y0 < clip[0] - 0.5 || b.y1 > clip[1] + 0.5) cs = await boolean('intersect', await removeOverlaps(cs, false), [ccw(rectContour(b.x0 - 9, clip[0], b.x1 + 9, clip[1]))], false); }
    parts.push(...cs);
  }
  let shape = [...parts, ...rings.flat(), ...serifs.map(ccw)];
  if (shape.length > 1) shape = await removeOverlaps(shape, false);
  const dot = (x, y, f = 1) => { const w = Math.max(frame, 40) * 0.62 * f - (frame - thick) / 2, h = tpl.thin ? w * (tpl.angle ? 0.8 : 1) : w, cy = y === 0 ? h + (frame - thick) / 2 : y; return round || tpl.thin || f > 1 ? ellipseContour(x * sx - w, cy - h, x * sx + w, cy + h) : rectContour(x * sx - w, cy - h, x * sx + w, cy + h); };
  shape = [...shape, ...dots.map(d => ccw(dot(...d)))];
  if (tpl.inline) {
    const inner = await drawCharacter({ ...tpl, inline: 0 }, skeleton, { ...o, weight: thick - tpl.inline * 2, frame }, ch);
    shape = await boolean('subtract', shape, inner, false);
  }
  if (tpl.stencil && letter) {
    const holes = shape.filter((c, i) => isHole(shape, i)), all = bounds(shape);
    if (holes.length) { const big = holes.sort((x, y) => Math.abs(area(y)) - Math.abs(area(x)))[0], b = bounds([big]), cx = (b.x0 + b.x1) / 2, w = tpl.stencil / 2; shape = await boolean('subtract', shape, [ccw(rectContour(cx - w, all.y0 - 9, cx + w, all.y1 + 9))], false); }
  }
  return shape;
}

// ─── Pixels ─────────────────────────────────────────────────────────────────

const PX = 100;
export async function drawPixels(tpl, rows, o) {
  const cs = [];
  rows.forEach((row, y) => { [...row].forEach((c, x) => { if (c !== '#') return; const X = x * PX * o.width / 100, Y = (6 - y) * PX, W = PX * o.width / 100; if (tpl.pixel === 'dot') { const r = o.weight / 2; cs.push(ccw(ellipseContour(X + W / 2 - r, Y + PX / 2 - r, X + W / 2 + r, Y + PX / 2 + r))); } else cs.push(ccw(rectContour(X, Y, X + W, Y + PX))); }); });
  return tpl.pixel === 'dot' || cs.length < 2 ? cs : removeOverlaps(cs, false);
}

// ─── Whole font ─────────────────────────────────────────────────────────────

const shear = (cs, deg) => (deg ? transform(cs, [1, 0, Math.tan(deg * Math.PI / 180), 1, 0, 0]) : cs);
const finish = (cs, o) => fixDirections(roundContours(shear(cs, o.slant)).filter(c => Math.abs(area(c)) > 3), true);

/** One character for the live samples in the dialog, or null when the template lacks it. */
export async function sampleGlyph(tpl, ch, o) {
  if (ch === ' ') return { contours: [], width: 260 };
  const sk = (tpl.forms?.[ch]) || SKELETON[ch], px = PIXELS[ch];
  if (tpl.pixel ? !px : !sk) return null;
  const cs = finish(tpl.pixel ? await drawPixels(tpl, px, o) : await drawCharacter(tpl, sk, o, ch), o), b = bounds(cs);
  return { contours: cs, width: tpl.pixel ? (px[0].length + 1) * PX * o.width / 100 : (b ? b.x1 : 0) + (tpl.side || 60), left: tpl.pixel ? 0 : (tpl.side || 60) - (b ? b.x0 : 0) };
}

const weightClass = (tpl, w) => (tpl.pixel ? 400 : w < 38 ? 100 : w < 52 ? 300 : w < 92 ? 400 : w < 106 ? 600 : w < 120 ? 700 : 900);
/** Build a complete font from a template. Returns a FontDoc. */
export async function templateFont(tpl, family, o, onStep = () => {}) {
  const px = !!tpl.pixel, wc = px || tpl.thin ? 400 : weightClass(tpl, o.weight), italic = o.slant >= 5;
  const style = [wc === 400 && italic ? '' : WEIGHTS[wc], italic ? 'Italic' : ''].filter(Boolean).join(' ');
  const metrics = defaultMetrics(1000, { ascender: 960, descender: -260, xHeight: 500, capHeight: 700, weight: wc, bold: wc >= 700, italic, italicAngle: -o.slant });
  const chars = px ? PIXELS : SKELETON, drawn = new Map();
  const list = [...Object.keys(chars).filter(c => !(c.codePointAt(0) >= 0x300 && c.codePointAt(0) < 0x370)).map(c => [c.codePointAt(0), chars[c]]),
    ...(px ? Object.keys(chars).filter(c => c.codePointAt(0) >= 0x300 && c.codePointAt(0) < 0x370).map(c => [c.codePointAt(0), chars[c]]) : Object.entries(MARK_SKELETON).map(([u, d]) => [+u, d]))];
  let i = 0;
  for (const [u, src] of list) {
    const form = !px && tpl.forms?.[String.fromCodePoint(u)];
    drawn.set(u, finish(px ? await drawPixels(tpl, src, o) : await drawCharacter(tpl, form || src, o, String.fromCodePoint(u)), o));
    if (++i % 6 === 0) { onStep(i / list.length * 0.9); await new Promise(r => setTimeout(r)); }
  }
  // Spacing accents reuse the combining ones.
  for (const [u, m] of [[0x60, 0x300], [0xb4, 0x301], [0xa8, 0x308], [0x2c6, 0x302], [0x2dc, 0x303], [0xaf, 0x304], [0x2d8, 0x306], [0x2d9, 0x307], [0x2da, 0x30a], [0x2dd, 0x30b], [0x2c7, 0x30c], [0xb8, 0x327], [0x2db, 0x328]]) if (drawn.has(m) && !drawn.has(u)) drawn.set(u, drawn.get(m));
  const marks = new Set(MARKS), extra = CHARSETS.filter(c => ['typo', 'west', 'central'].includes(c[0])).flatMap(c => c[2]);
  const composed = [...new Set([0x20, 0xa0, 0xad, 0x201a, 0x201c, 0x201d, 0x201e, 0x2026, 0xab, 0xbb, ...extra.filter(u => { const r = recipe(u); return r && [r.base, ...r.marks].every(x => drawn.has(x) || (x === 0x131 && drawn.has(0x69))); })])];
  const codes = [...new Set([...drawn.keys(), ...composed])].sort((x, y) => x - y);
  let id = 0;
  const glyphs = [{ id: id++, name: '.notdef', unicodes: [], width: 500, contours: notdefContours(metrics), comps: [], src: null }];
  const cell = PX * o.width / 100;
  for (const u of codes) {
    const cs = drawn.get(u) || [], b = bounds(cs), rows = px && chars[String.fromCodePoint(u)];
    glyphs.push({ id: id++, name: nameForUnicode(u), unicodes: [u], width: Math.round(marks.has(u) ? 0 : u === 0x20 || u === 0xa0 ? (px ? cell * 4 : 240 + o.weight * 0.3) : rows ? (rows[0].length + 1) * cell : b ? b.x1 : 600), contours: cs, comps: [], src: null });
  }
  const doc = new FontDoc(`${family} ${style}.ttf`, { info: { ...defaultInfo(family, style) }, metrics, glyphs, source: null, format: 'ttf' });
  if (px) for (const u of [0x60, 0xb4, 0xa8, 0xaf, 0x2c6, 0x2dc, 0x2da, 0x2d8, 0x2dd, 0x2c7, 0x2d9, 0xb8, 0x2db]) { const g = doc.byUnicode(u), b = g && doc.box(g); if (b) doc.setGlyph(g.id, { width: Math.round(b.x1 + cell) }); }
  else {
    autoSpace(doc, doc.glyphs.map(g => g.id), tpl.side * (0.75 + 0.25 * o.width / 100), true);
    const nums = [...'0123456789'].map(c => doc.byUnicode(c.charCodeAt(0))), w = Math.max(...nums.map(g => g.width));
    for (const g of nums) doc.shift(g.id, Math.round((w - g.width) / 2), w - g.width);
  }
  buildCompounds(doc);
  if (px) for (const g of doc.glyphs) if (g.comps.length) doc.setGlyph(g.id, { comps: g.comps.map(c => ({ ...c, m: [1, 0, 0, 1, Math.round(c.m[4] / cell) * cell, Math.round(c.m[5] / PX) * PX] })), ...(recipe(g.unicodes[0]) ? {} : { width: Math.round(g.width / cell) * cell }) });
  let top = 960, low = -260;
  for (const g of doc.glyphs) { const b = doc.box(g); if (b) { top = Math.max(top, Math.ceil(b.y1)); low = Math.min(low, Math.floor(b.y0)); } }
  doc.metrics = { ...metrics, ascender: top, descender: low };
  doc.undoStack = []; doc.saved = {};
  onStep(1);
  return doc;
}
