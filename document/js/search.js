// search.js
// Finding and replacing text on the page.

import { paraText, pointOf } from './model.js';

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function pattern({ q, matchCase, wholeWord }) {
  if (!q) return null;
  const body = escRe(q).replace(/\s+/g, '[\\s\u00a0]+');
  return new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, `gu${matchCase ? '' : 'i'}`);
}
/** All hits: [{ a, b, before, text, after }]. */
export function find(ed, opts, max = 2000) {
  const re = pattern(opts), out = [];
  if (!re || !ed.doc) return out;
  for (const p of ed.allParas()) {
    const s = paraText(p);
    for (const m of s.matchAll(re)) {
      out.push({ a: { p, o: m.index }, b: { p, o: m.index + m[0].length }, before: s.slice(Math.max(0, m.index - 28), m.index).replace(m.index > 28 ? /^\S*\s/ : /^$/, '').replace(/\ufffc/g, ''), text: m[0], after: s.slice(m.index + m[0].length, m.index + m[0].length + 40).replace(/\ufffc/g, '') });
      if (out.length >= max) return out;
    }
  }
  return out;
}
export function rangeOf(hit) {
  const r = document.createRange(), a = pointOf(hit.a, 1), b = pointOf(hit.b, -1);
  try { r.setStart(...a); r.setEnd(...b); } catch { return null; }
  return r;
}
/** Colour the hits on the page (without touching the text). */
export function paint(hits, current = -1) {
  if (!('highlights' in CSS)) return;
  CSS.highlights.delete('ds-find'); CSS.highlights.delete('ds-current');
  const all = hits.filter((h, i) => i !== current && h.a.p.isConnected).map(rangeOf).filter(Boolean);
  if (all.length) CSS.highlights.set('ds-find', new Highlight(...all));
  const cur = hits[current]?.a.p.isConnected && rangeOf(hits[current]);
  if (cur) { const h = new Highlight(cur); h.priority = 1; CSS.highlights.set('ds-current', h); }
}
