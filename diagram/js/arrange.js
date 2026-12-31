// arrange.js
// Automatic layout for flowcharts: shapes in layers along the direction of the connectors,
// few crossings, straight main lines. Used by Arrange, by Mermaid import and by the templates.

import { layoutText } from './text.js';

const gap = { layer: 64, node: 44 };

/** Moves `nodes` (objects with id, x, y, w, h) in place. dir: 'down', 'right', 'up' or 'left'. */
export function layered(nodes, edges, dir = 'down', { layer = gap.layer } = {}) {
  if (!nodes.length) return;
  const horiz = dir === 'right' || dir === 'left';
  // Room for the texts on the connectors: beside each other above a shape, or between the columns
  const label = new Map();
  for (const e of edges) if (e.text && e.b.id) label.set(e.b.id, Math.max(label.get(e.b.id) || 0, layoutText(e.text, { size: e.size || 13 }, 180).w));
  const size = n => (horiz ? { b: n.h, d: n.w } : { b: Math.max(n.w, (label.get(n.id) || 0) - gap.node + 28), d: n.h }); // breadth, depth
  const ox = Math.min(...nodes.map(n => n.x)), oy = Math.min(...nodes.map(n => n.y));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const links = [];
  const seen = new Set();
  for (const e of edges) if (e.a.id !== e.b.id && byId.has(e.a.id) && byId.has(e.b.id)) links.push([e.a.id, e.b.id]);
  // 1. Break cycles: links that point back to a node on the current path are reversed
  const out = new Map(nodes.map(n => [n.id, []]));
  links.forEach((l, i) => out.get(l[0]).push(i));
  const mark = new Map(), flipped = new Set();
  const dfs = id => { mark.set(id, 1); for (const i of out.get(id)) { const q = links[i][1]; if (mark.get(q) === 1) flipped.add(i); else if (!mark.has(q)) dfs(q); } mark.set(id, 2); };
  const indeg = new Map(nodes.map(n => [n.id, 0]));
  for (const [, b] of links) indeg.set(b, indeg.get(b) + 1);
  for (const n of nodes) if (!indeg.get(n.id) && !mark.has(n.id)) dfs(n.id);
  for (const n of nodes) if (!mark.has(n.id)) dfs(n.id);
  const dag = [];
  links.forEach(([a, b], i) => { const l = flipped.has(i) ? [b, a] : [a, b], k = l.join('>'); if (!seen.has(k)) { seen.add(k); dag.push(l); } });
  // 2. Layers by longest path
  const rank = new Map(), preds = new Map(nodes.map(n => [n.id, []])), succs = new Map(nodes.map(n => [n.id, []]));
  for (const [a, b] of dag) { preds.get(b).push(a); succs.get(a).push(b); }
  const depth = id => { if (rank.has(id)) return rank.get(id); rank.set(id, 0); const v = Math.max(-1, ...preds.get(id).map(depth)) + 1; rank.set(id, v); return v; };
  nodes.forEach(n => depth(n.id));
  // Sources sit right before their first successor
  for (const n of nodes) if (!preds.get(n.id).length && succs.get(n.id).length) rank.set(n.id, Math.min(...succs.get(n.id).map(q => rank.get(q))) - 1);
  // 3. Long links pass through dummy items
  const layers = [], item = new Map();
  const put = (id, l, s) => { const it = { id, l, ...s, up: [], down: [] }; item.set(id, it); (layers[l] ||= []).push(it); return it; };
  const loose = nodes.filter(n => !preds.get(n.id).length && !succs.get(n.id).length);
  const linked = nodes.filter(n => !loose.includes(n));
  // follow the links depth first, so that the first order is already close
  const visited = new Set(), order = [];
  const visit = id => { if (visited.has(id)) return; visited.add(id); order.push(id); succs.get(id).forEach(visit); };
  linked.filter(n => !preds.get(n.id).length).forEach(n => visit(n.id)); linked.forEach(n => visit(n.id));
  for (const id of order) put(id, rank.get(id), size(byId.get(id)));
  let dn = 0;
  for (const [a, b] of dag) {
    let prev = item.get(a);
    for (let l = rank.get(a) + 1; l < rank.get(b); l++) { const d = put(`#${dn++}`, l, { b: 8, d: 0, dummy: true }); prev.down.push(d); d.up.push(prev); prev = d; }
    const t = item.get(b); prev.down.push(t); t.up.push(prev);
  }
  // 4. Order inside the layers (barycentre sweeps, best result wins)
  const index = () => layers.forEach(L => L.forEach((it, i) => { it.i = i; }));
  const crossings = () => { let c = 0; for (const L of layers) { const ls = L.flatMap(it => it.down.map(q => [it.i, q.i])); for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) if ((ls[i][0] - ls[j][0]) * (ls[i][1] - ls[j][1]) < 0) c++; } return c; };
  index();
  let best = { c: crossings(), o: layers.map(L => [...L]) };
  for (let s = 0; s < 14 && best.c; s++) {
    const key = s % 2 ? 'down' : 'up';
    for (const L of s % 2 ? [...layers].reverse() : layers) {
      const v = new Map(L.map(it => [it, it[key].length ? it[key].reduce((a, q) => a + q.i, 0) / it[key].length : it.i]));
      L.sort((p, q) => v.get(p) - v.get(q));
      L.forEach((it, i) => { it.i = i; });
    }
    const c = crossings();
    if (c < best.c) best = { c, o: layers.map(L => [...L]) };
  }
  best.o.forEach((L, i) => { layers[i] = L; });
  index();
  // The first way out of a decision goes straight on, the other ways branch off to the side
  const main = new Map();
  for (const it of item.values()) if (it.down.length > 1 && ['decision', 'diamond'].includes(byId.get(it.id)?.shape)) for (const q of it.down) if (!main.has(q)) main.set(q, { from: it, straight: q === it.down[0] });
  const straightOn = it => { const m = main.get(it); return m && (m.straight ? m.from.p : m.from.p + Math.sign(it.i - m.from.down[0].i) * ((m.from.down[0].b + it.b) / 2 + gap.node)); };
  // 5. Breadth positions: pull towards the neighbours, keep the order and the gaps
  const sep = (p, q) => (p.b + q.b) / 2 + (p.dummy || q.dummy ? 26 : gap.node);
  for (const L of layers) { let p = 0; L.forEach((it, i) => { p = i ? p + sep(L[i - 1], it) : 0; it.p = p; }); const m = p / 2; L.forEach(it => { it.p -= m; }); }
  const settle = (L, want) => {
    // pool adjacent items that would overlap (isotonic regression)
    const off = [0]; for (let i = 1; i < L.length; i++) off[i] = off[i - 1] + sep(L[i - 1], L[i]);
    const blocks = [];
    L.forEach((it, i) => { const w = main.get(it)?.straight ? 8 : it.dummy ? 3 : 1; let b = { s: (want(it) - off[i]) * w, n: w, from: i, to: i }; while (blocks.length && blocks.at(-1).s / blocks.at(-1).n > b.s / b.n) { const a = blocks.pop(); b = { s: a.s + b.s, n: a.n + b.n, from: a.from, to: b.to }; } blocks.push(b); });
    for (const b of blocks) for (let i = b.from; i <= b.to; i++) L[i].p = b.s / b.n + off[i];
  };
  const med = (a, or) => { if (!a.length) return or; const v = a.map(q => q.p).sort((x, y) => x - y), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  for (let s = 0; s < 12; s++) for (const L of s % 2 ? [...layers].reverse() : layers) settle(L, it => (s % 2 ? med(it.down, med(it.up, it.p)) : med(it.up, med(it.down, it.p))));
  for (const L of layers) settle(L, it => straightOn(it) ?? med([...it.up, ...it.down], it.p));
  if (main.size) for (const L of layers) settle(L, it => straightOn(it) ?? med(it.up, it.p));
  // 6. Depth positions and write back
  let d = 0;
  const pos = new Map();
  for (const [i, L] of layers.entries()) { const m = Math.max(0, ...L.map(it => it.d)); if (horiz && i) d += Math.max(0, Math.max(0, ...L.map(it => label.get(it.id) || 0)) + 50 - layer); for (const it of L) if (!it.dummy) pos.set(it.id, [it.p, d + m / 2]); d += m + layer; }
  const all = [...item.values()].filter(it => !it.dummy);
  const min = all.length ? Math.min(...all.map(it => it.p - it.b / 2)) : 0;
  const total = Math.max(0, d - layer);
  for (const n of linked) {
    let [p, q] = pos.get(n.id);
    p -= min;
    if (dir === 'up' || dir === 'left') q = total - q;
    n.x = Math.round(ox + (horiz ? q : p) - n.w / 2); n.y = Math.round(oy + (horiz ? p : q) - n.h / 2);
  }
  // Two ways out of the same shape share the first half of their path: put the texts above the shapes they lead to
  if (!horiz) for (const e of edges) {
    const a = byId.get(e.a.id), b = byId.get(e.b.id);
    if (!a || !b || a === b || !e.text || a.shape === 'decision' || a.shape === 'diamond' || succs.get(a.id).length < 2) continue;
    const dx = Math.abs(a.x + a.w / 2 - b.x - b.w / 2), dy = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
    if (dx > 20 && dy > 0) e.lt = Math.round((dx + dy / 2) / (dx + dy) * 1000) / 1000;
  }
  // Shapes without connectors go in a row below
  let lx = ox, ly = linked.length ? Math.max(...linked.map(n => n.y + n.h)) + 60 : oy, rowH = 0;
  for (const n of loose) { if (lx > ox + 900) { lx = ox; ly += rowH + 40; rowH = 0; } n.x = lx; n.y = ly; lx += n.w + gap.node; rowH = Math.max(rowH, n.h); }
}
