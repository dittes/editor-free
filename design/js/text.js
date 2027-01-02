// text.js
// Breaking text into lines and turning it into outlines.

import * as fonts from './fonts.js';
import { mapPath, pathToD } from './path.js';

const MISSING = (font, ch) => !/\s/.test(ch) && font.charToGlyphIndex(ch) === 0;
const shown = o => (o.upper ? o.text.toLocaleUpperCase() : o.text);
const MARK = { dot: () => '•', dash: () => '–', check: () => '✓', num: i => `${i + 1}.` };

/** Glyphs of one line and its width. Parts the font lacks become { sys: text } drawn by the computer's fonts. */
function runs(o, font, line, size) {
  const parts = [], ls = o.ls || 0;
  let x = 0, buf = '', sys = false;
  const flush = () => {
    if (!buf) return;
    if (sys) { const w = fonts.systemWidth(buf, size, o.wt, o.it); parts.push({ sys: buf, x, w }); x += w; }
    else {
      const k = size / font.unitsPerEm, glyphs = font.stringToGlyphs(buf);
      glyphs.forEach((g, i) => {
        const adv = (g.advanceWidth || 0) * k;
        parts.push({ g, x, w: adv });
        x += adv + ls * size;
        if (glyphs[i + 1]) x += (font.getKerningValue(g, glyphs[i + 1]) || 0) * k;
      });
    }
    buf = '';
  };
  for (const ch of line) {
    const m = MISSING(font, ch) || (sys && /[\s\u200d\ufe0f]/.test(ch));
    if (m !== sys) { flush(); sys = m; }
    buf += ch;
  }
  flush();
  return { parts, width: Math.max(0, x - (ls && !sys ? ls * size : 0)) };
}
const memo = new Map();
function widthOf(o, font, s, size) {
  const key = `${o.font}|${o.wt}|${o.it}|${o.ls}|${size}|${fonts.version}|${s}`;
  let w = memo.get(key);
  if (w === undefined) { if (memo.size > 6000) memo.clear(); memo.set(key, w = runs(o, font, s, size).width); }
  return w;
}

function wrap(o, font, para, size, max) {
  const out = [], words = para.match(/\S+?-(?=\S)|\S+|\s+/g) || [''];
  let line = '';
  const fits = s => widthOf(o, font, s.trimEnd(), size) <= max + 0.01;
  for (const w of words) {
    if (fits(line + w)) { line += w; continue; }
    if (line.trim()) { out.push(line.trimEnd()); line = ''; }
    if (/^\s+$/.test(w)) continue;
    if (fits(w)) { line = w; continue; }
    for (const ch of w) { if (line && !fits(line + ch)) { out.push(line); line = ''; } line += ch; }    // a word wider than the box
  }
  out.push(line.trimEnd());
  return out;
}

/** { lines: [{ text, x, y, width, parts }], height, size, broken } with y as the baseline, or null while the font loads. */
export function layout(o, size = o.size) {
  const font = fonts.get(o.font, o.wt, o.it);
  if (!font) return null;
  const k = size / font.unitsPerEm, asc = font.ascender * k, desc = -font.descender * k, lh = (o.lh || 1.2) * size, half = (lh - asc - desc) / 2;
  const indent = o.list ? size * 1.15 : 0, max = Math.max(1, o.curve ? Infinity : o.w - indent), lines = [];
  let broken = false;
  shown(o).split('\n').forEach((para, n) => {
    const L = wrap(o, font, para, size, max);
    if (max < Infinity && para.split(/\s+/).some(w => w && widthOf(o, font, w, size) > max + 0.01)) broken = true;
    L.forEach((text, i) => {
      const r = runs(o, font, text, size), slack = o.w - indent - r.width;
      const x = indent + (o.align === 'center' ? slack / 2 : o.align === 'right' ? slack : 0), line = { text, x, y: lines.length * lh + half + asc, width: r.width, parts: r.parts };
      if (o.align === 'justify' && i < L.length - 1 && slack > 0) {
        const gaps = (text.match(/ /g) || []).length; let add = 0;
        if (gaps) { for (const p of line.parts) { p.x += add; if (p.g && p.g.unicode === 32) add += slack / gaps; } line.width += slack; }
      }
      if (o.list && !i && text) line.mark = { x: x - indent, ...runs(o, font, MARK[o.list](n), size) };
      lines.push(line);
    });
  });
  return { lines, height: lines.length * lh, size, lh, asc, desc, font, broken, cap: (font.tables.os2?.sCapHeight || font.ascender * 0.7) * k };
}

const r2 = n => Math.round(n * 100) / 100;
/** Outlines of a text: { d, sys: [{ text, x, y }], lay }. Curved text bends around a circle; its box follows in textBox(). */
export function outline(o) {
  const lay = layout(o);
  if (!lay) return null;
  let d = '';
  const sys = [], put = (parts, x0, y) => { for (const p of parts) { if (p.sys) { sys.push({ text: p.sys, x: r2(x0 + p.x), y: r2(y) }); continue; } const c = p.g.getPath(x0 + p.x, y, lay.size).commands; if (c.length) d += pathToD(c, 2); } };
  if (!o.curve) { for (const l of lay.lines) { put(l.parts, l.x, l.y); if (l.mark) put(l.mark.parts, l.mark.x, l.y); } return { d, sys, lay }; }
  const one = { parts: [], width: 0 };
  for (const l of lay.lines) { for (const p of l.parts) one.parts.push({ ...p, x: p.x + one.width }); one.width += l.width + lay.size * 0.3; }
  one.width -= lay.size * 0.3;
  const B = bend(o, one.width, lay);
  for (const p of one.parts) {
    const mid = p.x + p.w / 2 - one.width / 2, a = mid / B.R, x = B.cx + B.R * Math.sin(a), y = B.cy - B.R * Math.cos(a), c = Math.cos(a), s = Math.sin(a);
    if (p.sys) { sys.push({ text: p.sys, x: r2(x - p.w / 2 * c), y: r2(y - p.w / 2 * s), a }); continue; }
    const cmds = p.g.getPath(-p.w / 2, 0, lay.size).commands;
    if (cmds.length) d += pathToD(mapPath(cmds, (px, py) => [x + px * c - py * s, y + px * s + py * c]), 2);
  }
  return { d, sys, lay };
}
/** Circle for a curve of -100 … 100 (100 = a full circle), with the box the letters fill. */
function bend(o, width, lay) {
  const turn = Math.max(-1, Math.min(1, o.curve / 100)) * 2 * Math.PI * 0.97, R = width / turn, half = Math.abs(turn) / 2, up = lay.cap * 1.05, down = lay.desc;
  const outer = Math.abs(R) + (turn > 0 ? up : down), inner = Math.max(0, Math.abs(R) - (turn > 0 ? down : up));
  const w = half >= Math.PI / 2 ? 2 * outer : 2 * outer * Math.sin(half), low = half >= Math.PI / 2 ? outer * Math.cos(half) : inner * Math.cos(half), h = outer - low;
  return { R, cx: w / 2, cy: turn > 0 ? outer : h - outer, w, h };
}

/** Keeps the height of a text box (and the width of a curved one) in step with its words. The anchored side stays where it is. */
export function fitBox(o) {
  const lay = layout(o);
  if (!lay) return false;
  let w = o.w, h = lay.height;
  if (o.curve) { const B = bend(o, lay.lines.reduce((n, l) => n + l.width, 0) + (lay.lines.length - 1) * lay.size * 0.3, lay); w = B.w; h = B.h; }
  w = r2(w); h = r2(h);
  if (w === o.w && h === o.h) return true;
  const a = (o.rot || 0) * Math.PI / 180, cx = o.x + o.w / 2, cy = o.y + (o.h || h) / 2, dh = h - (o.h || h), s = o.curve ? 0 : ({ middle: 0, bottom: -0.5 }[o.va] ?? 0.5) * dh;
  o.w = w; o.h = h;
  o.x = r2(cx - Math.sin(a) * s - w / 2); o.y = r2(cy + Math.cos(a) * s - h / 2);
  return true;
}

/** Used by templates: the largest size up to o.size at which the words fit a box of height h without breaking a word. */
export function shrink(o, h, lines = 0) {
  const min = o.size * 0.3;
  for (let s = o.size; s > min; s *= 0.96) { const l = layout({ ...o, size: s }); if (!l) return; o.size = r2(s); if (l.height <= h + 0.5 && !l.broken && (!lines || l.lines.length <= lines)) return; }
}
