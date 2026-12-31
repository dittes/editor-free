// scene.js
// Turns a diagram into drawing primitives, and those into SVG, a canvas or a PDF page.
// Everything on screen and in every export comes from the same primitives:
//   { t: 'path', d, x, y, k, fill, stroke, sw, dash, op, cap, eo }
//   { t: 'text', x, y, s, size, bold, italic, fill, anchor, op }
//   { t: 'img', x, y, w, h, src }

import { SHAPES, textBox, roundRect, HEAD } from './shapes.js';
import { layoutText, STACK } from './text.js';
import { context, resolve, treeEdge, tableRows, ROW } from './tree.js';
import { routeAll, roundedPath, along } from './route.js';
import { mix, inkOn } from './themes.js';
import { pdfLib, fontkit, fontBytes } from './lib.js';

const r = n => Math.round(n * 100) / 100;
const DASH = { dash: [7, 5], dot: [0.1, 5] };
const dashOf = (d, sw) => (DASH[d] ? DASH[d].map(v => v * Math.max(1, sw / 1.6)) : null);

// ─── Nodes ────────────────────────────────────────────────────────────────────

const ANCHOR = { left: 'start', center: 'middle', right: 'end' };

function textPrims(text, st, box, out, over = {}) {
  if (!text) return;
  const s = { ...st, ...over };
  const lay = layoutText(text, s, box[2]);
  const y0 = s.valign === 'top' ? box[1] : s.valign === 'bottom' ? box[1] + box[3] - lay.h : box[1] + (box[3] - lay.h) / 2;
  const x = s.align === 'left' ? box[0] : s.align === 'right' ? box[0] + box[2] : box[0] + box[2] / 2;
  for (const l of lay.lines) if (l.s) out.push({ t: 'text', x, y: y0 + l.y, s: l.s, size: l.size, bold: l.bold, italic: l.italic, fill: s.color, anchor: ANCHOR[s.align], op: l.soft ? 0.78 : 1, w: l.w });
}

function nodePrims(n, ctx, { hideText } = {}) {
  const st = resolve(n, ctx), s = st.def, { x, y, w, h } = n, out = [];
  const box = textBox(st.shape, w, h), abs = [x + box[0], y + box[1], box[2], box[3]];
  const line = { stroke: st.stroke, sw: st.sw, dash: dashOf(st.dash, st.sw), cap: st.dash === 'dot' ? 'round' : null };
  if (st.shape === 'icon') {
    const side = Math.max(16, Math.min(w, h - (n.text ? 24 : 0)));
    if (st.fill || st.stroke) out.push({ t: 'path', d: roundRect(0, 0, w, h, 8), x, y, fill: st.fill, ...line });
    out.push({ t: 'path', d: n.icon || '', x: x + (w - side) / 2, y, k: side / 256, fill: n.color && n.color !== 'none' ? n.color : st.base, eo: n.rule === 'evenodd' });
    if (!hideText) textPrims(n.text, st, abs, out, { color: ctx.theme.ink, valign: 'top' });
    return out;
  }
  if (st.shape === 'image') {
    if (st.fill) out.push({ t: 'path', d: roundRect(0, 0, w, h, 0), x, y, fill: st.fill });
    const src = ctx.data.assets?.[n.img];
    if (src) out.push({ t: 'img', x, y, w, h, src });
    if (st.stroke) out.push({ t: 'path', d: s.path(w, h), x, y, fill: null, ...line });
    if (!hideText) textPrims(n.text, st, abs, out, { color: ctx.theme.ink, valign: 'top' });
    return out;
  }
  if (s.underline) out.push({ t: 'path', d: s.path(w, h), x, y, fill: null, ...line, cap: 'round' });
  else if (st.fill || st.stroke) out.push({ t: 'path', d: s.path(w, h, n.turn), x, y, fill: st.fill, ...line });
  if (s.table) {
    const head = st.stroke || st.base;
    out.push({ t: 'path', d: `M0 ${HEAD}L0 6C0 2.7 2.7 0 6 0L${r(w - 6)} 0C${r(w - 2.7)} 0 ${w} 2.7 ${w} 6L${w} ${HEAD}Z`, x, y, fill: head });
    const lines = tableRows(n);
    lines.forEach((l, i) => { if (i) out.push({ t: 'path', d: `M0 0L${w} 0`, x, y: y + HEAD + i * ROW + 2, stroke: head, ...(isMethod(l) && !isMethod(lines[i - 1]) ? { sw: 1.4 } : { sw: 0.7, op: 0.35 }) }); });
    if (!hideText) {
      textPrims(String(n.text || '').split('\n')[0], st, [x + 12, y, w - 24, HEAD], out, { color: inkOn(head), bold: true, valign: 'middle', align: 'left' });
      lines.forEach((l, i) => textPrims(fitLine(l, st.size * 0.93, w - 24), st, [x + 12, y + HEAD + i * ROW + 2, w - 24, ROW], out, { size: r(st.size * 0.93), valign: 'middle' }));
    }
    return out;
  }
  if (s.container && st.stroke) {
    const tint = mix(st.base, ctx.theme.bg, 0.72);
    if (st.shape === 'lane') out.push({ t: 'path', d: `M0 0L110 0L110 ${h}L0 ${h}Z`, x, y, fill: tint, ...line });
    else out.push({ t: 'path', d: `M0 ${HEAD}L0 8C0 3.6 3.6 0 8 0L${r(w - 8)} 0C${r(w - 3.6)} 0 ${w} 3.6 ${w} 8L${w} ${HEAD}Z`, x, y, fill: tint, ...line });
  } else if (s.life) out.push({ t: 'path', d: s.extra(w, h), x, y, fill: null, stroke: ctx.theme.line, sw: 1.2, dash: [6, 5] });
  else if (s.extra && st.stroke) out.push({ t: 'path', d: s.extra(w, h, n.turn), x, y, fill: null, ...line });
  if (s.bar && st.stroke && st.look !== 'solid') out.push({ t: 'path', d: `M0 8C0 3.6 3.6 0 8 0L8 0L5 0L5 ${h}L8 ${h}C3.6 ${h} 0 ${r(h - 3.6)} 0 ${r(h - 8)}Z`, x, y, fill: st.base });
  if (!hideText) textPrims(n.text, st, abs, out, st.shape === 'actor' ? { color: ctx.theme.ink } : {});
  return out;
}

/** A UML operation such as "+ total(): Decimal"; a stronger line parts these from the attributes above. */
const isMethod = s => /^\s*[+\-#~]\s*\w+\s*\(/.test(s);

function fitLine(s, size, max) {
  if (layoutText(s, { size }, Infinity).w <= max) return s;
  let out = s;
  while (out.length > 1 && layoutText(out + '…', { size }, Infinity).w > max) out = out.slice(0, -1);
  return out + '…';
}

// ─── Connectors ───────────────────────────────────────────────────────────────

export const ENDS = [['none', 'None'], ['arrow', 'Arrow'], ['open', 'Open arrow'], ['triangle', 'Hollow triangle'], ['diamond', 'Diamond'], ['diamondOpen', 'Hollow diamond'], ['circle', 'Circle'], ['many', 'Many (crow’s foot)'], ['one', 'One'], ['zeroMany', 'Zero or many'], ['zeroOne', 'Zero or one']];
const BACK = { arrow: 8, triangle: 11, diamond: 13, diamondOpen: 13, circle: 8 };

/** Marks at a connector end. (x, y) is the tip, a the direction the line arrives in. */
function endPrims(kind, x, y, a, stroke, sw, bg) {
  const k = 1 + (sw - 1.6) * 0.28, c = Math.cos(a), s = Math.sin(a);
  const at = (u, v) => `${r(x - (u * c + v * s) * k)} ${r(y - (u * s - v * c) * k)}`;
  const path = (d, fill, line = true) => ({ t: 'path', d, x: 0, y: 0, fill, stroke: line ? stroke : null, sw, cap: 'round' });
  const ring = u => { const q = 4.4 * k, cx = x - u * c * k, cy = y - u * s * k, m = q * 0.5523; return path(`M${r(cx - q)} ${r(cy)}C${r(cx - q)} ${r(cy - m)} ${r(cx - m)} ${r(cy - q)} ${r(cx)} ${r(cy - q)}S${r(cx + q)} ${r(cy - m)} ${r(cx + q)} ${r(cy)}S${r(cx + m)} ${r(cy + q)} ${r(cx)} ${r(cy + q)}S${r(cx - q)} ${r(cy + m)} ${r(cx - q)} ${r(cy)}Z`, bg); };
  switch (kind) {
    case 'arrow': return [path(`M${at(0, 0)}L${at(11, 5)}L${at(8.5, 0)}L${at(11, -5)}Z`, stroke, false)];
    case 'open': return [path(`M${at(9, 5.5)}L${at(0, 0)}L${at(9, -5.5)}`, null)];
    case 'triangle': return [path(`M${at(0, 0)}L${at(11, 6)}L${at(11, -6)}Z`, bg)];
    case 'diamond': return [path(`M${at(0, 0)}L${at(7, 4.5)}L${at(14, 0)}L${at(7, -4.5)}Z`, stroke)];
    case 'diamondOpen': return [path(`M${at(0, 0)}L${at(7, 4.5)}L${at(14, 0)}L${at(7, -4.5)}Z`, bg)];
    case 'circle': return [ring(4.4)];
    case 'many': return [path(`M${at(0, 6)}L${at(11, 0)}L${at(0, -6)}M${at(14, 6)}L${at(14, -6)}`, null)];
    case 'zeroMany': return [path(`M${at(0, 6)}L${at(11, 0)}L${at(0, -6)}`, null), ring(15.5)];
    case 'one': return [path(`M${at(7, 6)}L${at(7, -6)}M${at(12, 6)}L${at(12, -6)}`, null)];
    case 'zeroOne': return [path(`M${at(7, 6)}L${at(7, -6)}`, null), ring(14)];
    default: return [];
  }
}

function edgePrims(e, route, ctx, { hideText } = {}) {
  const { theme } = ctx, bg = theme.bg;
  const stroke = e.stroke || theme.line, sw = e.sw ?? 1.6;
  const start = e.start || 'none', end = e.end || 'arrow', out = [];
  let pts = route.pts;
  const ang = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
  const aEnd = route.curve ? ang(route.curve[2], route.curve[3]) : ang(pts.at(-2), pts.at(-1));
  const aStart = route.curve ? ang(route.curve[1], route.curve[0]) : ang(pts[1], pts[0]);
  const k = 1 + (sw - 1.6) * 0.28;
  const pull = (p, a, kind) => [p[0] - Math.cos(a) * (BACK[kind] || 0) * k, p[1] - Math.sin(a) * (BACK[kind] || 0) * k];
  const S = pull(pts[0], aStart, start), E = pull(pts.at(-1), aEnd, end);
  let d;
  if (route.curve) { const [, c1, c2] = route.curve; d = `M${r(S[0])} ${r(S[1])}C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(E[0])} ${r(E[1])}`; } else {
    pts = [S, ...pts.slice(1, -1), E];
    d = roundedPath(pts, e.sharp ? 0 : 8);
  }
  out.push({ t: 'path', d, x: 0, y: 0, fill: null, stroke, sw, dash: dashOf(e.dash, sw), cap: e.dash === 'dot' ? 'round' : null, main: true });
  out.push(...endPrims(start, ...route.pts[0], aStart, stroke, sw, bg), ...endPrims(end, ...route.pts.at(-1), aEnd, stroke, sw, bg));
  if (e.text && !hideText) {
    const l = labelBox(e, route);
    out.push({ t: 'path', d: roundRect(0, 0, l.w, l.h, 4), x: l.x, y: l.y, fill: bg });
    for (const q of l.lines) if (q.s) out.push({ t: 'text', x: l.x + l.w / 2, y: l.y + 2 + q.y, s: q.s, size: q.size, bold: q.bold, italic: q.italic, fill: e.color || theme.ink, anchor: 'middle', op: 1, w: q.w });
  }
  return out;
}

/** Position and size of a connector's label. */
export function labelBox(e, route) {
  const lay = layoutText(e.text || ' ', { size: e.size || 13, bold: e.bold, italic: e.italic }, 180);
  const [cx, cy] = along(route.pts, e.lt ?? 0.5);
  const w = lay.w + 10, h = lay.h + 4;
  if (route.self) return { x: cx + 4, y: (route.pts[1][1] + route.pts[2][1] - h) / 2, w, h, lines: lay.lines };
  if (e.a.at !== undefined && e.b.at !== undefined) return { x: cx - w / 2, y: cy - h - 3, w, h, lines: lay.lines }; // messages carry their text above the line
  return { x: cx - w / 2, y: cy - h / 2, w, h, lines: lay.lines };
}

// ─── Scene ────────────────────────────────────────────────────────────────────

/** The badge that shows how many topics a collapsed branch hides. */
export function badgeAt(n, ctx, dir) {
  const q = { r: [n.w, n.h / 2], l: [0, n.h / 2], d: [n.w / 2, n.h], u: [n.w / 2, 0] }[dir];
  const under = resolve(n, ctx).def.underline && (dir === 'r' || dir === 'l');
  const o = { r: [13, 0], l: [-13, 0], d: [0, 13], u: [0, -13] }[dir];
  return [n.x + q[0] + o[0], n.y + (under ? n.h : q[1]) + o[1]];
}

/** options: ids (only these), editing (id whose text is hidden) */
export function buildScene(data, { ids, editing, ctx = context(data), growthOf } = {}) {
  const want = id => !ids || ids.has(id);
  const routes = routeAll(data, ctx);
  const items = [];
  const shown = data.nodes.filter(n => !ctx.hidden(n.id) && want(n.id));
  const isBack = n => !!SHAPES[n.shape]?.container || !!SHAPES[n.shape]?.life;
  const push = n => items.push({ id: n.id, kind: 'node', node: n, prims: nodePrims(n, ctx, { hideText: editing === n.id }) });
  shown.filter(isBack).forEach(push);
  for (const n of shown) if (n.parent && want(n.parent)) { const e = treeEdge(n, ctx); items.push({ id: `~${n.id}`, kind: 'tree', prims: [{ t: 'path', d: e.d, x: 0, y: 0, fill: null, stroke: e.stroke, sw: e.w, cap: 'round' }] }); }
  for (const e of data.edges) { const q = routes.get(e.id); if (q && want(e.id)) items.push({ id: e.id, kind: 'edge', edge: e, route: q, prims: edgePrims(e, q, ctx, { hideText: editing === e.id }) }); }
  shown.filter(n => !isBack(n)).forEach(push);
  if (growthOf) for (const n of shown) if (n.collapsed && ctx.kids(n.id).length) {
    const [x, y] = badgeAt(n, ctx, growthOf(n, ctx)), base = resolve(n, ctx).base;
    const count = ids => ids.reduce((a, k) => a + 1 + count(ctx.kids(k.id)), 0);
    items.push({ id: `+${n.id}`, kind: 'badge', prims: [{ t: 'path', d: roundRect(-10, -9, 20, 18, 9), x, y, fill: base }, { t: 'text', x, y: y + 4, s: String(count(ctx.kids(n.id))), size: 11, bold: true, fill: inkOn(base), anchor: 'middle', op: 1 }] });
  }
  return { items, routes, ctx, bg: ctx.theme.bg, bounds: boundsOf(items, data) };
}

export function boundsOf(items) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, w = 0, h = 0) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  for (const it of items) {
    if (it.node) { const s = (it.node.sw ?? 1.5) / 2; add(it.node.x - s, it.node.y - s, it.node.w + 2 * s, it.node.h + 2 * s); }
    if (it.route) it.route.pts.forEach(p => add(p[0] - 3, p[1] - 3, 6, 6));
    for (const p of it.prims) {
      if (p.t === 'text') { const w = p.w ?? p.s.length * p.size * 0.6; add(p.x - (p.anchor === 'middle' ? w / 2 : p.anchor === 'end' ? w : 0), p.y - p.size, w, p.size * 1.3); }
      if (it.kind === 'badge') add(p.x - 10, p.y - 10, 20, 20);
    }
  }
  return x0 === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ─── SVG ──────────────────────────────────────────────────────────────────────

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function primSVG(p) {
  if (p.t === 'img') return `<image x="${r(p.x)}" y="${r(p.y)}" width="${r(p.w)}" height="${r(p.h)}" href="${esc(p.src)}"/>`;
  const op = p.op !== undefined && p.op !== 1 ? ` opacity="${p.op}"` : '';
  if (p.t === 'text') return `<text x="${r(p.x)}" y="${r(p.y)}" font-size="${p.size}"${p.bold ? ' font-weight="700"' : ''}${p.italic ? ' font-style="italic"' : ''} fill="${p.fill}"${p.anchor !== 'start' ? ` text-anchor="${p.anchor}"` : ''}${op} xml:space="preserve">${esc(p.s)}</text>`;
  const tr = p.x || p.y || p.k ? ` transform="translate(${r(p.x)} ${r(p.y)})${p.k ? ` scale(${Math.round(p.k * 1e5) / 1e5})` : ''}"` : '';
  return `<path d="${p.d}"${tr} fill="${p.fill || 'none'}"${p.eo ? ' fill-rule="evenodd"' : ''}${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw}" stroke-linejoin="round"` : ''}${p.stroke && p.dash ? ` stroke-dasharray="${p.dash.map(r).join(' ')}"` : ''}${p.stroke && p.cap ? ` stroke-linecap="${p.cap}"` : ''}${op}/>`;
}

const variant = p => (p.bold ? 'b' : '') + (p.italic ? 'i' : '') || 'r';
const allPrims = scene => scene.items.flatMap(i => i.prims);

const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

const loadKit = {};
/** A fontkit font for one Inter variant. */
const kitFont = v => (loadKit[v] ||= (async () => (await fontkit()).create(await fontBytes(v)))());
const covered = (font, s) => [...s].every(ch => font.hasGlyphForCodePoint(ch.codePointAt(0)));

/** Replaces text by its glyph outlines. Lines with characters Inter lacks (emoji, CJK) stay text. */
async function outlinePrims(prims) {
  const out = [];
  for (const p of prims) {
    if (p.t !== 'text') { out.push(p); continue; }
    const font = await kitFont(variant(p));
    if (!covered(font, p.s)) { out.push(p); continue; }
    const run = font.layout(p.s), k = p.size / font.unitsPerEm;
    let x = p.x - (p.anchor === 'middle' ? run.advanceWidth * k / 2 : p.anchor === 'end' ? run.advanceWidth * k : 0), d = '';
    run.glyphs.forEach((g, i) => {
      const pos = run.positions[i], f = (a, b) => `${r(x + (a + pos.xOffset) * k)} ${r(p.y - (b + pos.yOffset) * k)}`;
      for (const { command, args: a } of g.path.commands) d += { moveTo: () => `M${f(a[0], a[1])}`, lineTo: () => `L${f(a[0], a[1])}`, quadraticCurveTo: () => `Q${f(a[0], a[1])} ${f(a[2], a[3])}`, bezierCurveTo: () => `C${f(a[0], a[1])} ${f(a[2], a[3])} ${f(a[4], a[5])}`, closePath: () => 'Z' }[command]();
      x += pos.xAdvance * k;
    });
    out.push({ t: 'path', d, x: 0, y: 0, fill: p.fill, op: p.op, label: p.s });
  }
  return out;
}

/** text: 'embed' (Inter inside the file), 'outline' (paths) or 'plain' (font by name). */
export async function sceneSVG(scene, { padding = 20, background = true, text = 'plain', metadata = '', title = '' } = {}) {
  const b = scene.bounds, W = Math.max(1, Math.ceil(b.w + 2 * padding)), H = Math.max(1, Math.ceil(b.h + 2 * padding));
  const x = Math.floor(b.x - padding), y = Math.floor(b.y - padding);
  let css = '';
  if (text === 'embed') {
    for (const v of new Set(allPrims(scene).filter(p => p.t === 'text').map(variant))) css += `@font-face{font-family:Inter;font-weight:${v.includes('b') ? 700 : 400};font-style:${v.includes('i') ? 'italic' : 'normal'};src:url(data:font/ttf;base64,${b64(await fontBytes(v))})}`;
  }
  const body = [];
  for (const it of scene.items) body.push(`<g>${(text === 'outline' ? await outlinePrims(it.prims) : it.prims).map(primSVG).join('')}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${W} ${H}" width="${W}" height="${H}" font-family="${esc(STACK)}">${title ? `<title>${esc(title)}</title>` : ''}${metadata}${css ? `<style>${css}</style>` : ''}${background ? `<rect x="${x}" y="${y}" width="${W}" height="${H}" fill="${scene.bg}"/>` : ''}${body.join('\n')}</svg>`;
}

// ─── Canvas (PNG, JPG, WebP) ──────────────────────────────────────────────────

const imgCache = new Map();
export function loadImage(src) {
  if (!imgCache.has(src)) imgCache.set(src, new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { imgCache.delete(src); no(new Error('image')); }; i.src = src; }));
  return imgCache.get(src);
}

function drawPrim(g, p, img) {
  g.globalAlpha = p.op ?? 1;
  if (p.t === 'img') { if (img) g.drawImage(img, p.x, p.y, p.w, p.h); return; }
  if (p.t === 'text') {
    g.font = `${p.italic ? 'italic ' : ''}${p.bold ? 700 : 400} ${p.size}px ${STACK}`;
    g.textAlign = { start: 'left', middle: 'center', end: 'right' }[p.anchor];
    g.fillStyle = p.fill;
    g.fillText(p.s, p.x, p.y);
    return;
  }
  const path = new Path2D(p.d);
  g.save();
  g.translate(p.x || 0, p.y || 0);
  if (p.k) g.scale(p.k, p.k);
  if (p.fill) { g.fillStyle = p.fill; g.fill(path, p.eo ? 'evenodd' : 'nonzero'); }
  if (p.stroke) { g.strokeStyle = p.stroke; g.lineWidth = p.sw; g.lineJoin = 'round'; g.lineCap = p.cap || 'butt'; g.setLineDash(p.dash || []); g.stroke(path); }
  g.restore();
}

export async function sceneCanvas(scene, { padding = 20, background = true, scale = 2 } = {}) {
  const b = scene.bounds, W = b.w + 2 * padding, H = b.h + 2 * padding;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * scale)); c.height = Math.max(1, Math.round(H * scale));
  const g = c.getContext('2d');
  if (background) { g.fillStyle = scene.bg; g.fillRect(0, 0, c.width, c.height); }
  g.scale(scale, scale);
  g.translate(padding - b.x, padding - b.y);
  for (const p of allPrims(scene)) drawPrim(g, p, p.t === 'img' ? await loadImage(p.src).catch(() => null) : null);
  return c;
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

export const PAGES = { a4: [595.28, 841.89], a3: [841.89, 1190.55], letter: [612, 792] };

const toPng = async c => new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer());

/** Vector PDF with real, selectable text. page: 'fit' (page as large as the diagram) or a key of PAGES. */
export async function scenePDF(scene, { padding = 20, background = true, page = 'fit', title = '' } = {}) {
  const L = await pdfLib();
  const pdf = await L.PDFDocument.create();
  pdf.setTitle(title || 'Diagram'); pdf.setCreator('Diagram Studio (editor-free.com)'); pdf.setProducer('Diagram Studio (editor-free.com)');
  pdf.registerFontkit(await fontkit());
  const b = scene.bounds, W = b.w + 2 * padding, H = b.h + 2 * padding;
  let pw = W * 0.75, ph = H * 0.75, k = 0.75; // 1 px = 0.75 pt
  if (PAGES[page]) {
    [pw, ph] = W > H ? [PAGES[page][1], PAGES[page][0]] : PAGES[page];
    k = Math.min((pw - 48) / b.w, (ph - 48) / b.h, 1.1);
  } else if (Math.max(pw, ph) > 14000) { const q = 14000 / Math.max(pw, ph); pw *= q; ph *= q; k *= q; }
  const pg = pdf.addPage([Math.max(3, pw), Math.max(3, ph)]);
  const col = h => { const n = parseInt(h.slice(1), 16); return L.rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  if (background && scene.bg !== '#ffffff') pg.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: col(scene.bg) });
  const ox = (pw - b.w * k) / 2 - b.x * k, oy = ph - (ph - b.h * k) / 2 + b.y * k;
  const X = x => ox + x * k, Y = y => oy - y * k;
  const fonts = {}, imgs = new Map();
  const font = async v => (fonts[v] ||= await pdf.embedFont(await fontBytes(v), { subset: true }));
  for (const p of allPrims(scene)) {
    if (p.t === 'path') {
      if (!p.d) continue;
      const s = k * (p.k || 1);
      pg.drawSvgPath(p.d, {
        x: X(p.x || 0), y: Y(p.y || 0), scale: s, color: p.fill ? col(p.fill) : undefined, opacity: p.op ?? 1,
        ...(p.stroke ? { borderColor: col(p.stroke), borderWidth: p.sw / (p.k || 1), borderOpacity: p.op ?? 1, borderDashArray: p.dash || undefined, borderLineCap: p.cap === 'round' ? L.LineCapStyle.Round : L.LineCapStyle.Butt } : {}),
      });
      continue;
    }
    if (p.t === 'img') {
      let im = imgs.get(p.src);
      if (!im) {
        const el = await loadImage(p.src).catch(() => null);
        if (!el) continue;
        const bytes = async () => new Uint8Array(await (await fetch(p.src)).arrayBuffer());
        try { im = /^data:image\/jpe?g/.test(p.src) ? await pdf.embedJpg(await bytes()) : /^data:image\/png/.test(p.src) ? await pdf.embedPng(await bytes()) : null; } catch { im = null; }
        if (!im) { const c = document.createElement('canvas'), q = Math.max(1, 1200 / Math.max(el.naturalWidth, el.naturalHeight, 1)); c.width = Math.round((el.naturalWidth || p.w) * q); c.height = Math.round((el.naturalHeight || p.h) * q); c.getContext('2d').drawImage(el, 0, 0, c.width, c.height); im = await pdf.embedPng(await toPng(c)); }
        imgs.set(p.src, im);
      }
      pg.drawImage(im, { x: X(p.x), y: Y(p.y + p.h), width: p.w * k, height: p.h * k });
      continue;
    }
    const v = variant(p);
    if (covered(await kitFont(v), p.s)) {
      const f = await font(v), size = p.size * k, w = f.widthOfTextAtSize(p.s, size);
      pg.drawText(p.s, { x: X(p.x) - (p.anchor === 'middle' ? w / 2 : p.anchor === 'end' ? w : 0), y: Y(p.y), size, font: f, color: col(p.fill), opacity: p.op ?? 1 });
    } else { // characters outside Inter: draw the line as a sharp picture
      const q = 4, w = p.w + 8, h = p.size * 1.6, c = document.createElement('canvas');
      c.width = Math.ceil(w * q); c.height = Math.ceil(h * q);
      const g = c.getContext('2d'); g.scale(q, q);
      drawPrim(g, { ...p, x: 4, y: p.size * 1.15, anchor: 'start' });
      const left = p.x - (p.anchor === 'middle' ? p.w / 2 : p.anchor === 'end' ? p.w : 0) - 4;
      pg.drawImage(await pdf.embedPng(await toPng(c)), { x: X(left), y: Y(p.y - p.size * 1.15 + h), width: w * k, height: h * k });
    }
  }
  return pdf.save();
}
