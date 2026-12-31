// tree.js
// Mind maps, org charts and logic trees. A root node has `tree: { layout, look, line, gap, hang }`;
// every other member points to its `parent`. Order among siblings is the order in data.nodes.
// Positions of tree members are always computed here, never dragged freely.

import { SHAPES, textBox, ports, HEAD } from './shapes.js';
import { layoutText } from './text.js';
import { themeOf, lookColors } from './themes.js';

export const LAYOUTS = [['mind', 'Both sides', 'treeMind'], ['right', 'To the right', 'treeRight'], ['left', 'To the left', 'treeLeft'], ['down', 'Top down', 'treeDown'], ['up', 'Bottom up', 'treeUp']];
const GAP = { compact: 0.7, normal: 1, wide: 1.5 };

/** Lookup tables for one state of the document: byId, kids, level, root and hidden. */
export function context(data) {
  const byId = new Map(data.nodes.map(n => [n.id, n]));
  const kids = new Map();
  for (const n of data.nodes) if (n.parent && byId.has(n.parent)) { if (!kids.has(n.parent)) kids.set(n.parent, []); kids.get(n.parent).push(n); }
  const ctx = { data, theme: themeOf(data), byId, kids: id => kids.get(id) || [], info: new Map() };
  const walk = (n, root, level, slot, hidden) => {
    ctx.info.set(n.id, { root, level, slot, hidden });
    ctx.kids(n.id).forEach((k, i) => walk(k, root, level + 1, k.c ?? (level === 0 ? (i % 7) + 1 : slot), hidden || !!n.collapsed));
  };
  for (const n of data.nodes) if (!n.parent || !byId.has(n.parent)) walk(n, n.tree ? n : null, 0, n.c ?? 0, false);
  ctx.hidden = id => !!ctx.info.get(id)?.hidden;
  ctx.isTree = n => !!(n && (n.tree || n.parent));
  return ctx;
}

/** Everything needed to draw a node: its own settings over the tree and theme defaults. */
export function resolve(n, ctx) {
  const info = ctx.info.get(n.id) || { level: 0, slot: n.c ?? 0 };
  const L = info.level, treeLook = info.root?.tree?.look;
  let d = { shape: 'round', look: 'soft', size: 14, bold: false };
  if (treeLook === 'mind') d = L === 0 ? { shape: 'pill', look: 'solid', size: 19, bold: true } : L === 1 ? { shape: 'round', look: 'soft', size: 15, bold: true } : { shape: 'line', look: 'plain', size: 13.5, bold: false };
  if (treeLook === 'org') d = { shape: 'card', look: L === 0 ? 'solid' : L === 1 ? 'soft' : 'outline', size: 14, bold: true };
  const shape = n.shape || d.shape;
  const s = SHAPES[shape] || SHAPES.rect;
  const look = n.look || (s.plain ? 'plain' : d.look);
  const c = lookColors(ctx.theme, info.slot, look);
  const base = ctx.theme.colors[(info.slot || 0) % ctx.theme.colors.length];
  if (s.underline) c.stroke = base;
  const pick = (own, def) => (own === undefined ? def : own === 'none' ? null : own);
  return {
    shape, def: s, look, base, level: L, slot: info.slot,
    fill: pick(n.fill, c.fill), stroke: pick(n.stroke, c.stroke), color: pick(n.color, c.color) || ctx.theme.ink,
    sw: n.sw ?? (s.underline ? 2 : 1.5), dash: n.dash || null,
    size: n.size ?? d.size, bold: n.bold ?? (d.bold || !!s.container), italic: !!n.italic, card: !!s.card,
    align: n.align || (s.card || s.table || s.note ? 'left' : 'center'),
    valign: n.valign || (s.note || s.table ? 'top' : 'middle'),
  };
}

// ─── Sizes ────────────────────────────────────────────────────────────────────

const MAXW = { mind: 250, org: 210, tree: 220 };

/** Smallest size whose text box holds tw × th. */
function fitBox(shape, tw, th, minW, minH, fixedW) {
  let w = fixedW || Math.max(minW, tw + 12), h = Math.max(minH, th + 6);
  for (let i = 0; i < 40; i++) {
    const [, , bw, bh] = textBox(shape, w, h);
    const dw = fixedW ? 0 : tw - bw, dh = th - bh;
    if (dw <= 0.5 && dh <= 0.5) break;
    if (dw > 0.5) w += dw; if (dh > 0.5) h += dh;
  }
  return [Math.ceil(w), Math.ceil(h)];
}

export const tableRows = n => String(n.text || '').split('\n').slice(1);
export const ROW = 24;

function sizeNode(n, ctx) {
  const st = resolve(n, ctx);
  if (st.def.table) { n.h = Math.max(HEAD + 12, HEAD + tableRows(n).length * ROW + 4); return; }
  if (ctx.isTree(n) && !['icon', 'image'].includes(st.shape)) {
    const look = ctx.info.get(n.id)?.root?.tree?.look || 'tree';
    const fixed = n.mw || 0;
    const inner = fixed ? textBox(st.shape, fixed, 60)[2] : MAXW[look];
    const tx = layoutText(n.text || ' ', st, inner);
    const min = st.card ? [150, 46] : st.level === 0 && look === 'mind' ? [120, 46] : st.def.underline ? [36, 20] : [54, 34];
    const [w, h] = fitBox(st.shape, Math.ceil(tx.w) + 1, Math.ceil(tx.h), min[0], min[1], fixed);
    const root = !n.parent;
    if (root && n.w) { n.x += (n.w - w) / 2; if (n.tree?.layout !== 'down') n.y += (n.h - h) / 2; }
    n.w = w; n.h = h;
    return;
  }
  // Free shapes keep their size but grow when the text no longer fits
  if (st.def.container || st.def.life || ['icon', 'image', 'actor'].includes(st.shape)) return;
  const box = textBox(st.shape, n.w, n.h);
  const need = layoutText(n.text, st, box[2]).h;
  if (n.text && need > box[3] + 1) n.h = fitBox(st.shape, 0, Math.ceil(need), n.w, n.h, n.w)[1];
}

// ─── Layout ───────────────────────────────────────────────────────────────────

/** Children laid out to the right of n. Writes rel = [dx, dy] of each member from the root's top left. */
function sideways(root, kids, ctx, k) {
  const H = new Map();
  const gapY = lv => (lv === 0 ? 16 : 9) * k, gapX = lv => (lv === 0 ? 58 : 42) * k;
  const vis = n => (n.collapsed ? [] : ctx.kids(n.id));
  const height = (n, lv) => { const c = vis(n); const s = c.reduce((a, b) => a + height(b, lv + 1), 0) + Math.max(0, c.length - 1) * gapY(lv); const h = Math.max(n.h, s); H.set(n.id, h); return h; };
  const total = kids.reduce((a, b) => a + height(b, 1), 0) + Math.max(0, kids.length - 1) * gapY(0);
  const out = [];
  const place = (list, x, top, lv, sum) => {
    let y = top + (sum.box - sum.all) / 2;
    for (const c of list) {
      const h = H.get(c.id);
      out.push([c, x, y + (h - c.h) / 2]);
      const sub = vis(c), all = sub.reduce((a, b) => a + H.get(b.id), 0) + Math.max(0, sub.length - 1) * gapY(lv);
      place(sub, x + c.w + gapX(lv), y, lv + 1, { box: h, all });
      y += h + gapY(lv - 1);
    }
  };
  place(kids, root.w + gapX(0), (root.h - total) / 2, 1, { box: total, all: total });
  return out;
}

export const isHanging = (n, ctx) => {
  const c = ctx.kids(n.id), tree = ctx.info.get(n.id)?.root?.tree;
  return !!tree?.hang && ['down', 'up'].includes(tree.layout) && c.length > 1 && ctx.info.get(n.id).level > 0 && c.every(x => !ctx.kids(x.id).length);
};
const HANG = 26;

function downwards(root, ctx, k) {
  const gapX = 22 * k, gapY = 48 * k;
  const vis = n => (n.collapsed ? [] : ctx.kids(n.id));
  const W = new Map(), rows = [];
  const width = (n, lv) => {
    rows[lv] = Math.max(rows[lv] || 0, n.h);
    const c = vis(n);
    let w;
    if (c.length && isHanging(n, ctx)) w = Math.max(n.w, HANG + Math.max(...c.map(x => x.w)));
    else w = Math.max(n.w, c.reduce((a, b) => a + width(b, lv + 1), 0) + Math.max(0, c.length - 1) * gapX);
    W.set(n.id, w);
    return w;
  };
  const total = width(root, 0);
  const tops = [0];
  rows.forEach((h, i) => { tops[i + 1] = tops[i] + h + gapY; });
  const out = [];
  const place = (n, left, lv) => {
    const w = W.get(n.id), c = vis(n), hang = c.length && isHanging(n, ctx);
    const x = hang ? left : left + (w - n.w) / 2;
    out.push([n, x, tops[lv]]);
    if (hang) {
      let y = tops[lv] + n.h + 16 * k;
      for (const q of c) { out.push([q, x + HANG, y]); y += q.h + 12 * k; }
      return;
    }
    const all = c.reduce((a, b) => a + W.get(b.id), 0) + Math.max(0, c.length - 1) * gapX;
    let cx = left + (w - all) / 2;
    for (const q of c) { place(q, cx, lv + 1); cx += W.get(q.id) + gapX; }
  };
  place(root, 0, 0);
  void total;
  const [, rx] = out[0];
  return out.slice(1).map(([n, x, y]) => [n, x - rx, y]);
}

function layoutTree(root, ctx) {
  const k = GAP[root.tree.gap] || 1, lay = root.tree.layout;
  const set = (list, fx, fy) => { for (const [n, x, y] of list) { n.x = root.x + (fx ? root.w - x - n.w : x); n.y = root.y + (fy ? root.h - y - n.h : y); } };
  const kids = root.collapsed ? [] : ctx.kids(root.id);
  if (lay === 'down' || lay === 'up') { if (kids.length) set(downwards(root, ctx, k), false, lay === 'up'); return; }
  if (lay === 'mind') {
    const all = ctx.kids(root.id);
    if (all.length && all.every(n => !n.side)) all.forEach((n, i) => { n.side = i < Math.ceil(all.length / 2) ? 'r' : 'l'; });
    for (const n of all) if (!n.side) { const right = all.filter(x => x.side === 'r').length, left = all.filter(x => x.side === 'l').length; n.side = right <= left ? 'r' : 'l'; }
    set(sideways(root, kids.filter(n => n.side === 'r'), ctx, k), false);
    set(sideways(root, kids.filter(n => n.side === 'l'), ctx, k), true);
    return;
  }
  set(sideways(root, kids, ctx, k), lay === 'left');
}

/** Which way a tree member's children grow: r, l, d or u. */
export function growth(n, ctx) {
  const info = ctx.info.get(n.id), tree = info?.root?.tree;
  if (!tree) return 'd';
  if (tree.layout === 'mind') { let p = n; while (p.parent && ctx.byId.get(p.parent)?.parent) p = ctx.byId.get(p.parent); return p.parent ? (p.side === 'l' ? 'l' : 'r') : 'r'; }
  return { right: 'r', left: 'l', down: 'd', up: 'u' }[tree.layout] || 'r';
}

/** The line between a tree member and its parent: { d, w, stroke, dash }. */
export function treeEdge(n, ctx) {
  const p = ctx.byId.get(n.parent), info = ctx.info.get(n.id), tree = info.root?.tree || {};
  const dir = growth(n, ctx), line = tree.line || 'curve';
  const st = resolve(n, ctx), ps = resolve(p, ctx);
  const pp = ports(ps.shape, p.w, p.h), np = ports(st.shape, n.w, n.h);
  const r = v => Math.round(v * 100) / 100, at = (o, q) => [r(o.x + q[0]), r(o.y + q[1])];
  const w = tree.look === 'mind' ? [3, 2.5, 2, 1.6][Math.min(3, info.level - 1)] : 1.6;
  const stroke = tree.look === 'mind' ? st.base : ctx.theme.line;
  if (isHanging(p, ctx)) {
    const x = p.x + 12, up = dir === 'u', y0 = up ? p.y : p.y + p.h, y1 = n.y + n.h / 2, q = 6 * (up ? -1 : 1);
    return { d: line === 'straight' ? `M${r(x)} ${r(y0)}L${r(x)} ${r(y1)}L${r(n.x)} ${r(y1)}` : `M${r(x)} ${r(y0)}L${r(x)} ${r(y1 - q)}Q${r(x)} ${r(y1)} ${r(x + 6)} ${r(y1)}L${r(n.x)} ${r(y1)}`, w, stroke };
  }
  const [a, b] = { r: ['e', 'w'], l: ['w', 'e'], d: ['s', 'n'], u: ['n', 's'] }[dir];
  const [x0, y0] = at(p, pp[a]), [x1, y1] = at(n, np[b]);
  const horiz = dir === 'r' || dir === 'l';
  let d;
  if (line === 'straight') d = `M${x0} ${y0}L${x1} ${y1}`;
  else if (line === 'elbow') d = elbow(x0, y0, x1, y1, horiz);
  else if (horiz) { const m = r((x0 + x1) / 2); d = `M${x0} ${y0}C${m} ${y0} ${m} ${y1} ${x1} ${y1}`; } else { const m = r((y0 + y1) / 2); d = `M${x0} ${y0}C${x0} ${m} ${x1} ${m} ${x1} ${y1}`; }
  return { d, w, stroke };
}

function elbow(x0, y0, x1, y1, horiz) {
  const r = v => Math.round(v * 100) / 100;
  // The bend sits close to the child so that siblings share one trunk line
  if (horiz) {
    const s = Math.sign(x1 - x0) || 1, m = r(x1 - s * Math.min(22, Math.abs(x1 - x0) / 2)), dy = y1 - y0, q = Math.min(8, Math.abs(dy) / 2, Math.abs(x1 - m)), t = Math.sign(dy);
    if (Math.abs(dy) < 0.5) return `M${x0} ${y0}L${x1} ${y1}`;
    return `M${x0} ${y0}L${r(m - s * q)} ${y0}Q${m} ${y0} ${m} ${r(y0 + t * q)}L${m} ${r(y1 - t * q)}Q${m} ${y1} ${r(m + s * q)} ${y1}L${x1} ${y1}`;
  }
  const s = Math.sign(y1 - y0) || 1, m = r(y1 - s * Math.min(24, Math.abs(y1 - y0) / 2)), dx = x1 - x0, q = Math.min(8, Math.abs(dx) / 2, Math.abs(y1 - m)), t = Math.sign(dx);
  if (Math.abs(dx) < 0.5) return `M${x0} ${y0}L${x1} ${y1}`;
  return `M${x0} ${y0}L${x0} ${r(m - s * q)}Q${x0} ${m} ${r(x0 + t * q)} ${m}L${r(x1 - t * q)} ${m}Q${x1} ${m} ${x1} ${r(m + s * q)}L${x1} ${y1}`;
}

/** Sizes, tree positions and references brought up to date. Called after every edit. */
export function normalize(data) {
  const ids = new Set(data.nodes.map(n => n.id));
  for (const n of data.nodes) {
    if (n.parent && !ids.has(n.parent)) { delete n.parent; delete n.side; }
    if (n.parent) delete n.tree;
    else delete n.side;
  }
  data.edges = data.edges.filter(e => (!e.a.id || ids.has(e.a.id)) && (!e.b.id || ids.has(e.b.id)));
  let ctx = context(data);
  // A former member that lost its parent becomes a root of its own when it has children
  for (const n of data.nodes) if (!n.parent && !n.tree && ctx.kids(n.id).length) { n.tree = { layout: 'right', look: 'mind', line: 'curve' }; ctx = context(data); }
  for (const n of data.nodes) sizeNode(n, ctx);
  for (const n of data.nodes) if (n.tree) layoutTree(n, ctx);
  return ctx;
}

/** n and everything below it. */
export function subtree(id, ctx, out = []) {
  out.push(id);
  for (const k of ctx.kids(id)) subtree(k.id, ctx, out);
  return out;
}
