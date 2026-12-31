// shapes.js
// The shape library. Every shape draws itself for any width and height:
//   path(w, h)   the filled outline            extra(w, h)  lines drawn on top, not filled
//   box(w, h)    [x, y, w, h] for the text     poly(w, h)   corners, to attach connectors on slanted sides
//   round: true  the outline is an ellipse     ports(w, h)  overrides the four connection points
//   turns: true  can be turned by quarters; path and extra get the number of quarter turns as third argument

const r = n => Math.round(n * 100) / 100;
export const polyPath = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${r(p[0])} ${r(p[1])}`).join('') + 'Z';
const K = 0.5523;
export const ellipse = (cx, cy, a, b) => `M${r(cx - a)} ${r(cy)}C${r(cx - a)} ${r(cy - b * K)} ${r(cx - a * K)} ${r(cy - b)} ${r(cx)} ${r(cy - b)}S${r(cx + a)} ${r(cy - b * K)} ${r(cx + a)} ${r(cy)}S${r(cx + a * K)} ${r(cy + b)} ${r(cx)} ${r(cy + b)}S${r(cx - a)} ${r(cy + b * K)} ${r(cx - a)} ${r(cy)}Z`;
export function roundRect(x, y, w, h, rad) {
  const q = Math.min(rad, w / 2, h / 2), c = q * (1 - K);
  if (q <= 0) return polyPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  return `M${r(x + q)} ${r(y)}L${r(x + w - q)} ${r(y)}C${r(x + w - c)} ${r(y)} ${r(x + w)} ${r(y + c)} ${r(x + w)} ${r(y + q)}L${r(x + w)} ${r(y + h - q)}C${r(x + w)} ${r(y + h - c)} ${r(x + w - c)} ${r(y + h)} ${r(x + w - q)} ${r(y + h)}L${r(x + q)} ${r(y + h)}C${r(x + c)} ${r(y + h)} ${r(x)} ${r(y + h - c)} ${r(x)} ${r(y + h - q)}L${r(x)} ${r(y + q)}C${r(x)} ${r(y + c)} ${r(x + c)} ${r(y)} ${r(x + q)} ${r(y)}Z`;
}
const P = 10;
const inset = (w, h, l = P, t = 6, rr = l, b = t) => [l, t, Math.max(8, w - l - rr), Math.max(8, h - t - b)];
const polyShape = (name, cat, w, h, poly, box, more) => ({ name, cat, w, h, poly, path: (a, b) => polyPath(poly(a, b)), box, ...more });

export const LIFE = 40;   // head of a lifeline
export const HEAD = 34;   // title bar of containers and tables

/** Path commands in the unturned frame of a shape, written turned clockwise by quarters into a box of w × h. */
function pen(w, h, turn) {
  const at = [(x, y) => [x, y], (x, y) => [w - y, x], (x, y) => [w - x, h - y], (x, y) => [y, h - x]][turn || 0];
  const f = (...a) => { const out = []; for (let i = 0; i < a.length; i += 2) out.push(...at(a[i], a[i + 1]).map(r)); return out.join(' '); };
  const M = (...a) => `M${f(...a)}`, L = (...a) => `L${f(...a)}`, C = (...a) => `C${f(...a)}`;
  const line = (x, y, ...a) => { let d = M(x, y); for (let i = 0; i < a.length; i += 2) d += L(a[i], a[i + 1]); return d; };
  const oval = (cx, cy, a, b = a) => `${M(cx - a, cy)}${C(cx - a, cy - b * K, cx - a * K, cy - b, cx, cy - b)}${C(cx + a * K, cy - b, cx + a, cy - b * K, cx + a, cy)}${C(cx + a, cy + b * K, cx + a * K, cy + b, cx, cy + b)}${C(cx - a * K, cy + b, cx - a, cy + b * K, cx - a, cy)}Z`;
  const box = (x, y, bw, bh, rad = 0) => {
    const q = Math.min(rad, bw / 2, bh / 2), c = q * (1 - K), X = x + bw, Y = y + bh;
    if (!q) return `${line(x, y, X, y, X, Y, x, Y)}Z`;
    return `${M(x + q, y)}${L(X - q, y)}${C(X - c, y, X, y + c, X, y + q)}${L(X, Y - q)}${C(X, Y - c, X - c, Y, X - q, Y)}${L(x + q, Y)}${C(x + c, Y, x, Y - c, x, Y - q)}${L(x, y + q)}${C(x, y + c, x + c, y, x + q, y)}Z`;
  };
  return { M, L, C, line, oval, box };
}
/** Furniture and fittings seen from above. fill and extra get the pen and the unturned width and height. */
const plan = (name, w, h, fill, extra) => {
  const draw = fn => (a, b, turn = 0) => fn(pen(a, b, turn), ...(turn % 2 ? [b, a] : [a, b]));
  return { name, cat: 'plan', w, h, turns: true, path: draw(fill), ...(extra ? { extra: draw(extra) } : {}), box: (a, b) => inset(a, b, 4, 3) };
};
const whole = rad => (p, w, h) => p.box(0, 0, w, h, rad);

export const SHAPES = {
  rect: { name: 'Rectangle', cat: 'basic', w: 140, h: 64, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]) },
  round: { name: 'Rounded rectangle', cat: 'basic', w: 140, h: 64, path: (w, h) => roundRect(0, 0, w, h, 10) },
  pill: { name: 'Pill', cat: 'basic', w: 140, h: 52, path: (w, h) => roundRect(0, 0, w, h, h / 2), box: (w, h) => inset(w, h, Math.min(w / 4, h / 2.6)) },
  ellipse: { name: 'Ellipse', cat: 'basic', w: 130, h: 84, round: true, path: (w, h) => ellipse(w / 2, h / 2, w / 2, h / 2), box: (w, h) => inset(w, h, w * 0.14, h * 0.14) },
  diamond: polyShape('Diamond', 'basic', 150, 100, (w, h) => [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], (w, h) => inset(w, h, w * 0.2, h * 0.2)),
  triangle: polyShape('Triangle', 'basic', 120, 100, (w, h) => [[w / 2, 0], [w, h], [0, h]], (w, h) => [w * 0.22, h * 0.42, w * 0.56, h * 0.54], { ports: (w, h) => ({ n: [w / 2, 0], e: [w * 0.75, h / 2], s: [w / 2, h], w: [w * 0.25, h / 2] }) }),
  hexagon: polyShape('Hexagon', 'basic', 150, 72, (w, h) => { const q = Math.min(w * 0.18, h * 0.5); return [[q, 0], [w - q, 0], [w, h / 2], [w - q, h], [q, h], [0, h / 2]]; }, (w, h) => inset(w, h, Math.min(w * 0.15, h * 0.4))),
  star: polyShape('Star', 'basic', 110, 106, (w, h) => Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 0.46 : 1; return [w / 2 + w / 2 * q * Math.cos(a), h * 0.53 + h * 0.53 * q * Math.sin(a)]; }), (w, h) => inset(w, h, w * 0.28, h * 0.36, w * 0.28, h * 0.24)),
  cloud: { name: 'Cloud', cat: 'basic', w: 150, h: 92, path: (w, h) => { const f = (x, y) => `${r(x * w)} ${r(y * h)}`; return `M${f(0.26, 0.94)}C${f(0.08, 0.95)} ${f(0, 0.84)} ${f(0, 0.7)}C${f(0, 0.55)} ${f(0.08, 0.46)} ${f(0.17, 0.44)}C${f(0.17, 0.2)} ${f(0.29, 0.1)} ${f(0.42, 0.12)}C${f(0.5, -0.02)} ${f(0.72, -0.05)} ${f(0.8, 0.27)}C${f(0.93, 0.27)} ${f(1, 0.42)} ${f(1, 0.6)}C${f(1, 0.8)} ${f(0.92, 0.94)} ${f(0.78, 0.94)}Z`; }, box: (w, h) => [w * 0.14, h * 0.32, w * 0.72, h * 0.56], ports: (w, h) => ({ n: [w * 0.55, h * 0.06], e: [w, h * 0.58], s: [w / 2, h * 0.94], w: [0, h * 0.68] }) },
  arrow: polyShape('Block arrow', 'basic', 150, 72, (w, h) => { const q = Math.min(w * 0.35, h * 0.55); return [[0, h * 0.22], [w - q, h * 0.22], [w - q, 0], [w, h / 2], [w - q, h], [w - q, h * 0.78], [0, h * 0.78]]; }, (w, h) => [8, h * 0.24, w - 8 - h * 0.3, h * 0.52]),
  callout: { name: 'Speech bubble', cat: 'basic', w: 150, h: 84, path: (w, h) => { const b = h - 16, q = Math.min(10, w / 2, b / 2), c = q * (1 - K), f = (...a) => a.map(r).join(' '); return `M${f(q, 0)}L${f(w - q, 0)}C${f(w - c, 0, w, c, w, q)}L${f(w, b - q)}C${f(w, b - c, w - c, b, w - q, b)}L${f(w * 0.38, b)}L${f(w * 0.2, h)}L${f(w * 0.22, b)}L${f(q, b)}C${f(c, b, 0, b - c, 0, b - q)}L${f(0, q)}C${f(0, c, c, 0, q, 0)}Z`; }, box: (w, h) => [P, 6, w - 2 * P, h - 28], ports: (w, h) => ({ n: [w / 2, 0], e: [w, h / 2 - 8], s: [w / 2, h - 16], w: [0, h / 2 - 8] }) },
  text: { name: 'Text', cat: 'basic', w: 120, h: 32, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]), plain: true, box: (w, h) => inset(w, h, 4, 3) },

  terminator: { name: 'Start / End', cat: 'flow', w: 140, h: 48, path: (w, h) => roundRect(0, 0, w, h, h / 2), box: (w, h) => inset(w, h, Math.min(w / 5, h / 3.2)) },
  process: { name: 'Process', cat: 'flow', w: 140, h: 64, path: (w, h) => roundRect(0, 0, w, h, 4) },
  decision: polyShape('Decision', 'flow', 160, 104, (w, h) => [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], (w, h) => inset(w, h, w * 0.19, h * 0.2)),
  data: polyShape('Input / Output', 'flow', 150, 64, (w, h) => { const q = Math.min(w * 0.16, 24); return [[q, 0], [w, 0], [w - q, h], [0, h]]; }, (w, h) => inset(w, h, Math.min(w * 0.16, 24)), { ports: (w, h) => { const q = Math.min(w * 0.16, 24) / 2; return { n: [w / 2, 0], e: [w - q, h / 2], s: [w / 2, h], w: [q, h / 2] }; } }),
  document: { name: 'Document', cat: 'flow', w: 140, h: 76, path: (w, h) => { const a = Math.min(12, h * 0.16), b = h - a; return `M0 0L${w} 0L${w} ${r(b)}C${r(w * 0.75)} ${r(b - a * 1.4)} ${r(w * 0.6)} ${r(b - a * 0.6)} ${r(w / 2)} ${r(b)}C${r(w * 0.38)} ${r(b + a * 0.7)} ${r(w * 0.2)} ${r(b + a * 1.4)} 0 ${r(b)}Z`; }, box: (w, h) => inset(w, h, P, 5, P, 16), ports: (w, h) => ({ n: [w / 2, 0], e: [w, h / 2], s: [w / 2, h - Math.min(12, h * 0.16)], w: [0, h / 2] }) },
  subprocess: { name: 'Subprocess', cat: 'flow', w: 150, h: 64, path: (w, h) => roundRect(0, 0, w, h, 4), extra: (w, h) => `M10 0L10 ${h}M${w - 10} 0L${w - 10} ${h}`, box: (w, h) => inset(w, h, 16) },
  database: { name: 'Database', cat: 'flow', w: 110, h: 84, path: (w, h) => { const b = Math.min(12, h * 0.16), a = w / 2; return `M0 ${r(b)}C0 ${r(b * (1 - K))} ${r(a * (1 - K))} 0 ${r(a)} 0S${w} ${r(b * (1 - K))} ${w} ${r(b)}L${w} ${r(h - b)}C${w} ${r(h - b * (1 - K))} ${r(a * (1 + K))} ${h} ${r(a)} ${h}S0 ${r(h - b * (1 - K))} 0 ${r(h - b)}Z`; }, extra: (w, h) => { const b = Math.min(12, h * 0.16), a = w / 2; return `M0 ${r(b)}C0 ${r(b * (1 + K))} ${r(a * (1 - K))} ${r(2 * b)} ${r(a)} ${r(2 * b)}S${w} ${r(b * (1 + K))} ${w} ${r(b)}`; }, box: (w, h) => { const b = Math.min(12, h * 0.16); return [8, 2 * b, w - 16, h - 3 * b]; } },
  manual: polyShape('Manual input', 'flow', 140, 68, (w, h) => [[0, h * 0.24], [w, 0], [w, h], [0, h]], (w, h) => inset(w, h, P, h * 0.24, P, 4), { ports: (w, h) => ({ n: [w / 2, h * 0.12], e: [w, h / 2], s: [w / 2, h], w: [0, h * 0.62] }) }),
  prep: polyShape('Preparation', 'flow', 150, 64, (w, h) => { const q = Math.min(w * 0.18, h * 0.5); return [[q, 0], [w - q, 0], [w, h / 2], [w - q, h], [q, h], [0, h / 2]]; }, (w, h) => inset(w, h, Math.min(w * 0.15, h * 0.4))),
  delay: { name: 'Delay', cat: 'flow', w: 130, h: 64, path: (w, h) => { const q = Math.min(h / 2, w / 2); return `M0 0L${r(w - q)} 0C${r(w - q * (1 - K))} 0 ${w} ${r(h / 2 * (1 - K))} ${w} ${r(h / 2)}S${r(w - q * (1 - K))} ${h} ${r(w - q)} ${h}L0 ${h}Z`; }, box: (w, h) => inset(w, h, P, 6, h * 0.25, 6) },
  offpage: polyShape('Off-page link', 'flow', 90, 76, (w, h) => [[0, 0], [w, 0], [w, h * 0.68], [w / 2, h], [0, h * 0.68]], (w, h) => [8, 5, w - 16, h * 0.66]),
  connector: { name: 'Connector point', cat: 'flow', w: 44, h: 44, round: true, path: (w, h) => ellipse(w / 2, h / 2, w / 2, h / 2), box: (w, h) => inset(w, h, 4, 4) },

  card: { name: 'Person card', cat: 'org', w: 180, h: 62, card: true, path: (w, h) => roundRect(0, 0, w, h, 8), bar: true, box: (w, h) => inset(w, h, 14, 8, 10, 8) },
  container: { name: 'Container', cat: 'struct', w: 320, h: 220, container: true, path: (w, h) => roundRect(0, 0, w, h, 8), extra: w => `M0 ${HEAD}L${w} ${HEAD}`, box: w => [12, 4, w - 24, HEAD - 8] },
  lane: { name: 'Swimlane', cat: 'struct', w: 680, h: 150, container: true, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]), extra: (w, h) => `M110 0L110 ${h}`, box: (w, h) => [8, 6, 96, h - 12] },
  table: { name: 'Table', cat: 'struct', w: 190, h: 130, table: true, path: (w, h) => roundRect(0, 0, w, h, 6), extra: w => `M0 ${HEAD}L${w} ${HEAD}`, box: (w, h) => [12, 7, w - 24, h - 12] },
  note: { name: 'Sticky note', cat: 'struct', w: 130, h: 110, note: true, path: (w, h) => `M0 0L${w} 0L${w} ${h - 18}L${w - 18} ${h}L0 ${h}Z`, extra: (w, h) => `M${w} ${h - 18}L${w - 18} ${h - 18}L${w - 18} ${h}`, box: (w, h) => inset(w, h, 10, 8, 10, 18) },
  actor: { name: 'Person', cat: 'struct', w: 60, h: 96, path: (w, h) => { const b = h - 22, q = Math.min(w * 0.2, b * 0.18), c = w / 2; return `${ellipse(c, q, q, q)}M${r(c - w * 0.34)} ${r(b)}L${r(c - w * 0.34)} ${r(q * 3.6)}C${r(c - w * 0.34)} ${r(q * 2.3)} ${r(c + w * 0.34)} ${r(q * 2.3)} ${r(c + w * 0.34)} ${r(q * 3.6)}L${r(c + w * 0.34)} ${r(b)}Z`; }, box: (w, h) => [-20, h - 20, w + 40, 20], ports: (w, h) => ({ n: [w / 2, 0], e: [w * 0.84, h * 0.5], s: [w / 2, h], w: [w * 0.16, h * 0.5] }) },
  lifeline: { name: 'Lifeline', cat: 'struct', w: 140, h: 320, life: true, path: w => roundRect(0, 0, w, LIFE, 5), extra: (w, h) => `M${r(w / 2)} ${LIFE}L${r(w / 2)} ${r(h)}`, box: w => [8, 3, w - 16, LIFE - 6], ports: (w, h) => ({ n: [w / 2, 0], e: [w / 2, h / 2], s: [w / 2, h], w: [w / 2, h / 2] }) },
  step: polyShape('Process step', 'struct', 160, 64, (w, h) => { const q = Math.min(22, w * 0.2); return [[0, 0], [w - q, 0], [w, h / 2], [w - q, h], [0, h], [q, h / 2]]; }, (w, h) => inset(w, h, 26, 6, 20), { ports: (w, h) => ({ n: [w / 2, 0], e: [w, h / 2], s: [w / 2, h], w: [Math.min(22, w * 0.2), h / 2] }) }),
  wall: { name: 'Wall', cat: 'plan', w: 180, h: 12, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]) },
  window: { name: 'Window', cat: 'plan', w: 110, h: 12, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]), extra: (w, h) => (w >= h ? `M0 ${r(h / 2)}L${w} ${r(h / 2)}` : `M${r(w / 2)} 0L${r(w / 2)} ${h}`) },
  door: plan('Door', 64, 64, (p, w, h) => `${p.line(0, h, 0, 0, w, 0)}${p.C(w, h * K, w * K, h, 0, h)}Z`),
  stairs: plan('Stairs', 80, 180, whole(0), (p, w, h) => { const n = Math.max(3, Math.round(h / 20)); return Array.from({ length: n - 1 }, (_, i) => p.line(0, (i + 1) * h / n, w, (i + 1) * h / n)).join('') + p.line(w / 2, h - 8, w / 2, 8) + p.line(w / 2 - 7, 18, w / 2, 8, w / 2 + 7, 18); }),
  bed: plan('Bed', 130, 160, whole(8), (p, w, h) => (w > 100 ? p.box(8, 8, w / 2 - 12, h * 0.2, 6) + p.box(w / 2 + 4, 8, w / 2 - 12, h * 0.2, 6) : p.box(8, 8, w - 16, h * 0.2, 6)) + p.line(0, h * 0.36, w, h * 0.36)),
  sofa: plan('Sofa', 160, 68, whole(10), (p, w, h) => { const a = Math.min(16, w * 0.14), b = h * 0.3; return p.line(a, h, a, b, w - a, b, w - a, h) + p.line(w / 2, b, w / 2, h); }),
  chair: plan('Chair', 38, 38, whole(8), (p, w, h) => p.line(0, h * 0.24, w, h * 0.24)),
  desk: plan('Desk with chair', 140, 100, (p, w, h) => p.box(0, 0, w, h * 0.6, 4) + p.box(w / 2 - 19, h * 0.66, 38, h * 0.34, 8), (p, w, h) => p.box(w / 2 - 22, h * 0.1, 44, 6)),
  wardrobe: plan('Wardrobe', 140, 50, whole(2), (p, w, h) => p.line(6, h / 2, w - 6, h / 2) + Array.from({ length: Math.max(2, Math.floor(w / 18)) }, (_, i, n = Math.max(2, Math.floor(w / 18))) => p.line((i + 0.7) * w / n, h * 0.2, (i + 0.4) * w / n, h * 0.8)).join('')),
  stove: plan('Cooker', 56, 52, whole(3), (p, w, h) => [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]].map(([x, y]) => p.oval(w * x, h * y, Math.min(w, h) * 0.15)).join('')),
  sink: plan('Kitchen sink', 72, 52, whole(3), (p, w, h) => p.box(w * 0.08, h * 0.26, w * 0.5, h * 0.62, 6) + p.line(w * 0.33, h * 0.1, w * 0.33, h * 0.42) + [0.7, 0.8, 0.9].map(x => p.line(w * x, h * 0.26, w * x, h * 0.88)).join('')),
  basin: plan('Washbasin', 56, 40, (p, w, h) => `${p.line(0, h * 0.5, 0, 0, w, 0, w, h * 0.5)}${p.C(w, h * 1.17, 0, h * 1.17, 0, h * 0.5)}Z`, (p, w, h) => p.oval(w / 2, h * 0.52, w * 0.34, h * 0.28) + p.line(w / 2, h * 0.06, w / 2, h * 0.36)),
  toilet: plan('Toilet', 40, 60, (p, w, h) => p.box(0, 0, w, h * 0.28, 4) + p.oval(w / 2, h * 0.64, w * 0.42, h * 0.36), (p, w, h) => p.oval(w / 2, h * 0.66, w * 0.27, h * 0.24)),
  bath: plan('Bathtub', 150, 66, whole(6), (p, w, h) => p.box(8, 8, w - 16, h - 16, h * 0.32) + p.oval(24, h / 2, 3)),
  plant: plan('Plant', 44, 44, (p, w, h) => p.oval(w / 2, h / 2, w / 2, h / 2), (p, w, h) => Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return p.line(w / 2, h / 2, w / 2 + Math.cos(a) * w * 0.38, h / 2 + Math.sin(a) * h * 0.38); }).join('') + p.oval(w / 2, h / 2, w * 0.13, h * 0.13)),

  // Only used through other parts of the app
  line: { name: 'Underlined topic', cat: null, w: 100, h: 30, underline: true, path: (w, h) => `M0 ${h}L${w} ${h}`, box: (w, h) => inset(w, h, 6, 3, 6, 5), ports: (w, h) => ({ n: [w / 2, 0], e: [w, h], s: [w / 2, h], w: [0, h] }) },
  icon: { name: 'Icon', cat: null, w: 72, h: 92, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]), plain: true, box: (w, h) => [-24, h - 22, w + 48, 22] },
  image: { name: 'Image', cat: null, w: 160, h: 120, path: (w, h) => polyPath([[0, 0], [w, 0], [w, h], [0, h]]), plain: true, box: (w, h) => [0, h + 2, w, 22] },
};

export const CATEGORIES = [['basic', 'Basic shapes'], ['flow', 'Flowchart'], ['org', 'Org chart'], ['struct', 'Structure'], ['plan', 'Floor plan']];
export const byCategory = cat => Object.entries(SHAPES).filter(([, s]) => s.cat === cat);

export function textBox(shape, w, h) {
  const s = SHAPES[shape] || SHAPES.rect;
  return s.box ? s.box(w, h) : inset(w, h);
}

/** The four connection points, relative to the shape. */
export function ports(shape, w, h) {
  const s = SHAPES[shape] || SHAPES.rect;
  return s.ports ? s.ports(w, h) : { n: [w / 2, 0], e: [w, h / 2], s: [w / 2, h], w: [0, h / 2] };
}

/** Where the line from the centre of the shape towards (tx, ty) leaves its outline. All in absolute px. */
export function outlineHit(shape, x, y, w, h, tx, ty) {
  const s = SHAPES[shape] || SHAPES.rect;
  const cx = x + w / 2, cy = y + h / 2, dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  if (s.round) { const k = 1 / Math.hypot(dx / (w / 2), dy / (h / 2)); return [cx + dx * k, cy + dy * k]; }
  const pts = s.poly ? s.poly(w, h).map(p => [p[0] + x, p[1] + y]) : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  let best = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const u = ((ax - cx) * ey - (ay - cy) * ex) / den, v = ((ax - cx) * dy - (ay - cy) * dx) / den;
    if (u > best && v >= -1e-6 && v <= 1 + 1e-6) best = u;
  }
  return best ? [cx + dx * best, cy + dy * best] : [cx, cy];
}
