// sanitize.js
// Files can come from anyone: only known fields with sensible values are taken over.

import { makeId } from './id.js';
import { hexOk, stopOk } from './paint.js';
import { SHAPES } from './shapes.js';
import { isArt } from './art.js';

const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d);
const str = (v, max = 5000) => String(v ?? '').slice(0, max);
const ident = (v, p) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : makeId(p));
const paint = (p, d = null) => {
  if (hexOk(p)) return p;
  if (p && ['linear', 'radial'].includes(p.t) && Array.isArray(p.s)) { const s = p.s.filter(q => Array.isArray(q) && stopOk(q[1])).slice(0, 8).map(q => [num(q[0], 0, 1, 0), q[1]]); if (s.length) return { t: p.t, a: num(p.a, -360, 720, 0), s }; }
  return d;
};
const one = (v, list, d) => (list.includes(v) ? v : d);

function object(o) {
  if (!o || typeof o !== 'object') return null;
  const type = one(o.type, ['text', 'shape', 'line', 'image', 'art', 'qr', 'calendar'], null);
  if (!type) return null;
  const q = { id: ident(o.id, 'o'), type, x: num(o.x, -1e5, 1e5, 0), y: num(o.y, -1e5, 1e5, 0), w: num(o.w, 0.1, 1e5, 100), h: num(o.h, 0.1, 1e5, 100), rot: num(o.rot, -3600, 3600, 0), op: num(o.op, 0, 1, 1) };
  for (const k of ['fx', 'fy', 'lock', 'hidden', 'isBg']) if (o[k]) q[k] = true;
  if (o.grp) q.grp = ident(o.grp, 'g');
  if (o.name) q.name = str(o.name, 120);
  if (o.shadow) q.shadow = { x: num(o.shadow.x, -500, 500, 0), y: num(o.shadow.y, -500, 500, 4), b: num(o.shadow.b, 0, 500, 10), c: hexOk(o.shadow.c) ? o.shadow.c : '#000000', o: num(o.shadow.o, 0, 1, 0.35) };
  const stroke = () => { q.stroke = paint(o.stroke); q.sw = num(o.sw, 0, 2000, 0); if (o.dash) q.dash = one(o.dash, ['dash', 'dot'], null); if (o.join) q.join = one(o.join, ['round', 'miter', 'bevel'], 'miter'); };
  const cols = n => { if (Array.isArray(o.cols)) q.cols = o.cols.slice(0, n).map(c => (hexOk(c) ? c : '#888888')); };
  const form = () => {
    q.shape = o.shape === 'path' || SHAPES[o.shape] ? o.shape : 'rect';
    if (q.shape === 'path') { if (!/^[\sMLHVCSQTAZmlhvcsqtaz\d.,eE+-]{1,400000}$/.test(o.d || '')) q.shape = 'rect'; else { q.d = o.d; q.vb = [num(o.vb?.[0], 0.001, 1e6, 256), num(o.vb?.[1], 0.001, 1e6, 256)]; } }
    for (const [k, a, b] of [['r', 0, 1e4], ['n', 3, 60], ['k', 0, 1]]) if (o[k] !== undefined) q[k] = num(o[k], a, b, a);
  };
  if (type === 'text') {
    Object.assign(q, { text: str(o.text, 20000), font: str(o.font, 100) || 'Inter', wt: num(o.wt, 100, 900, 400), it: !!o.it, size: num(o.size, 0.5, 5000, 24), lh: num(o.lh, 0.5, 4, 1.25), ls: num(o.ls, -0.3, 3, 0), align: one(o.align, ['left', 'center', 'right', 'justify'], 'left'), fill: paint(o.fill) });
    stroke();
    if (!q.fill && !q.stroke) q.fill = '#000000';
    if (o.va) q.va = one(o.va, ['top', 'middle', 'bottom'], 'top');
    if (o.upper) q.upper = true;
    if (o.curve) q.curve = num(o.curve, -100, 100, 0);
    if (o.bg) { q.bg = paint(o.bg); q.pad = num(o.pad, 0, 3, 0.25); q.br = num(o.br, 0, 3, 0); }
    if (o.list) q.list = one(o.list, ['dot', 'dash', 'check', 'num'], null);
    if (o.line) q.line = one(o.line, ['under', 'strike'], null);
  } else if (type === 'shape') { form(); q.fill = paint(o.fill); stroke(); }
  else if (type === 'line') { stroke(); q.stroke ||= '#000000'; for (const k of ['e1', 'e2']) if (o[k]) q[k] = one(o[k], ['arrow', 'dot', 'bar'], null); if (o.wavy) q.wavy = true; }
  else if (type === 'image') {
    form(); stroke();
    if (o.art && isArt(o.art)) { q.art = o.art; cols(8); } else q.asset = ident(o.asset, 'a');
    Object.assign(q, { zoom: num(o.zoom, 1, 20, 1), ox: num(o.ox, -1, 1, 0), oy: num(o.oy, -1, 1, 0) });
    if (o.tint) q.tint = { c: paint(o.tint.c, '#000000'), o: num(o.tint.o, 0, 1, 0.3) };
    if (o.adj) { q.adj = { b: num(o.adj.b, -100, 100, 0), c: num(o.adj.c, -100, 100, 0), s: num(o.adj.s, -100, 100, 0), t: num(o.adj.t, -100, 100, 0), blur: num(o.adj.blur, 0, 100, 0) }; if (Array.isArray(o.adj.duo) && o.adj.duo.length === 2 && o.adj.duo.every(hexOk)) q.adj.duo = o.adj.duo; }
  } else if (type === 'art') { if (!isArt(o.art)) return null; q.art = o.art; cols(8); }
  else if (type === 'qr') { q.data = str(o.data, 2000); q.fill = paint(o.fill, '#000000'); q.bg = paint(o.bg); if (o.dots) q.dots = true; }
  else if (type === 'calendar') { Object.assign(q, { year: Math.round(num(o.year, 1900, 2200, 2027)), month: Math.round(num(o.month, 0, 11, 0)), font: str(o.font, 100) || 'Inter', wt: num(o.wt, 100, 900, 400) }); for (const k of ['sunday', 'head', 'grid']) q[k] = !!o[k]; if (/^[a-z]{2}$/.test(o.lang)) q.lang = o.lang; cols(3); while ((q.cols ||= []).length < 3) q.cols.push('#1c1c21'); }
  return q;
}

export function sanitize(d) {
  const pages = (Array.isArray(d.pages) ? d.pages : []).slice(0, 1000).map(p => { const seen = new Set(); return { id: ident(p?.id, 'p'), bg: paint(p?.bg), objects: (Array.isArray(p?.objects) ? p.objects : []).slice(0, 5000).map(object).filter(o => o && !seen.has(o.id) && seen.add(o.id)) }; });
  const ids = new Set(); for (const p of pages) { if (ids.has(p.id)) p.id = makeId('p'); ids.add(p.id); }
  if (!pages.length) pages.push({ id: makeId('p'), bg: '#ffffff', objects: [] });
  return { w: num(d.w, 8, 20000, 1080), h: num(d.h, 8, 20000, 1080), unit: one(d.unit, ['px', 'mm', 'in'], 'px'), pages, palette: (Array.isArray(d.palette) ? d.palette : []).filter(hexOk).slice(0, 12), pair: Array.isArray(d.pair) ? d.pair.slice(0, 2).map(f => str(f, 100)) : null };
}
