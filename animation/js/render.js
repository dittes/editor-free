// render.js
// Draws the animation at a point in time. Used by the canvas, the thumbnails and every export.

import { valueAt, modsAt, hueShift } from './anim.js';
import { shapePath, pathLength, SHAPES } from './shapes.js';
import { layoutText, cssFont } from './text.js';

const RAD = Math.PI / 180;
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const canFilter = 'filter' in CanvasRenderingContext2D.prototype;

/** Unscaled size of a layer. */
export function sizeOf(l) { if (l.type === 'text') { const q = layoutText(l); return { w: q.w, h: q.h }; } return { w: l.w, h: l.h }; }

export const totalOf = l => l.frames.reduce((n, f) => n + f.delay, 0);
/** Which frame of a frames layer shows at time t (ms since the layer starts). */
export function frameAt(l, t) {
  const total = totalOf(l);
  if (!total) return 0;
  let q = l.once ? Math.min(t, total - 0.01) : ((t % total) + total) % total;
  for (let i = 0; i < l.frames.length; i++) { q -= l.frames[i].delay; if (q < -1e-6) return i; }
  return l.frames.length - 1;
}
export function frameStart(l, i) { let n = 0; for (let k = 0; k < i; k++) n += l.frames[k].delay; return n; }

/** Position, size, turn and opacity of a layer at project time t. */
export function poseAt(s, l, t) {
  const rel = t - l.start, size = sizeOf(l), pos = valueAt(l, 'pos', rel), scale = valueAt(l, 'scale', rel);
  const c = { l, w: Math.abs(size.w * scale[0]), h: Math.abs(size.h * scale[1]), pos, W: s.w, H: s.h }, m = modsAt(l, rel, c);
  return { ...size, pos, scale, rot: valueAt(l, 'rot', rel), opacity: valueAt(l, 'opacity', rel), blur: valueAt(l, 'blur', rel) || 0, m };
}

const pathCache = new Map();
function path2d(l) {
  const q = shapePath(l), key = `${q.d}|${q.sx}|${q.sy}`;
  let p = pathCache.get(key);
  if (!p) {
    p = new Path2D(q.d);
    if (q.box) { const out = new Path2D(); out.addPath(p, new DOMMatrix([q.sx, 0, 0, q.sy, -l.w / 2, -l.h / 2])); p = out; }
    if (pathCache.size > 300) pathCache.clear();
    pathCache.set(key, p);
  }
  return { p, length: () => pathLength(q.d) * (q.box ? (q.sx + q.sy) / 2 : 1) };
}

function paintOf(ctx, l, color, w, h) {
  if (!l.fill2) return color;
  const a = (l.angle ?? 90) * RAD, x = Math.cos(a) * w / 2, y = Math.sin(a) * h / 2, g = ctx.createLinearGradient(-x, -y, x, y);
  g.addColorStop(0, color); g.addColorStop(1, l.fill2);
  return g;
}

function drawShape(ctx, l, rel, m) {
  const { p, length } = path2d(l), open = SHAPES[l.shape]?.open, fill = hueShift(valueAt(l, 'fill', rel), m.hue);
  const draw = Math.min(m.draw, valueAt(l, 'draw', rel) ?? 1);
  ctx.lineJoin = ctx.lineCap = 'round';
  if (draw < 1) {
    // Trace the outline first, then let the area fade in
    const n = length(), w = open || l.strokeW ? l.strokeW || 6 : Math.max(2, Math.min(l.w, l.h) * 0.025);
    if (!open && l.fill && draw > 0.7) { ctx.save(); ctx.globalAlpha *= (draw - 0.7) / 0.3; ctx.fillStyle = paintOf(ctx, l, fill, l.w, l.h); ctx.fill(p, 'evenodd'); ctx.restore(); }
    if (draw <= 0) return;
    ctx.save();
    ctx.setLineDash([n * draw, n * 2]);
    if (!open && !l.strokeW && draw > 0.85) ctx.globalAlpha *= (1 - draw) / 0.15;
    ctx.lineWidth = w; ctx.strokeStyle = open || !l.strokeW ? fill : l.stroke; ctx.stroke(p);
    ctx.restore();
    return;
  }
  if (!open && l.fill) { ctx.fillStyle = paintOf(ctx, l, fill, l.w, l.h); ctx.fill(p, l.shape === 'symbol' ? 'nonzero' : 'evenodd'); }
  if (open || l.strokeW) { ctx.shadowColor = open || !l.fill ? ctx.shadowColor : 'transparent'; ctx.lineWidth = l.strokeW || 6; ctx.strokeStyle = open ? fill : hueShift(l.stroke, m.hue); ctx.stroke(p); }
}

function drawText(ctx, l, rel, m) {
  const q = layoutText(l), fill = paintOf(ctx, l, hueShift(valueAt(l, 'fill', rel), m.hue), q.w, q.h);
  if (l.box) { ctx.fillStyle = l.box.color; ctx.beginPath(); ctx.roundRect(-q.w / 2, -q.h / 2, q.w, q.h, Math.min(l.box.radius ?? l.size * 0.25, q.h / 2)); ctx.fill(); ctx.shadowColor = 'transparent'; }
  ctx.font = cssFont(l); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  const put = (s, x, y) => { if (l.strokeW) { ctx.lineWidth = l.strokeW * 2; ctx.strokeStyle = l.stroke; ctx.strokeText(s, x, y); } ctx.fillStyle = fill; ctx.fillText(s, x, y); };
  const single = !m.chars.length && !q.gap;
  if (l.strokeW && !single) {   // outlines of all letters go below all letters
    each((s, x, y) => { ctx.lineWidth = l.strokeW * 2; ctx.strokeStyle = l.stroke; ctx.strokeText(s, x, y); });
    ctx.shadowColor = 'transparent';
    each((s, x, y) => { ctx.fillStyle = fill; ctx.fillText(s, x, y); });
  } else if (single) for (const ln of q.lines) put(ln.text, ln.x, ln.y);
  else each(put);
  function each(fn) {
    let caret = null;
    for (const ln of q.lines) {
      ln.chars.forEach((s, i) => {
        const x = ln.x + ln.xs[i], w = ln.widths[i];
        let dy = 0, sc = 1, rot = 0, op = 1;
        for (const f of m.chars) { const k = f(ln.first + i, q.count); dy += k.dy || 0; sc *= k.s ?? 1; rot += k.rot || 0; op *= k.op ?? 1; }
        if (op <= 0) return;
        caret = [x + w, ln.y];
        if (!s.trim()) return;
        ctx.save();
        ctx.globalAlpha *= op;
        ctx.translate(x + w / 2, ln.y - l.size * 0.35 + dy);
        if (rot) ctx.rotate(rot * RAD);
        if (sc !== 1) ctx.scale(sc, sc);
        fn(s, -w / 2, l.size * 0.35);
        ctx.restore();
      });
    }
    if (m.caret) { const [x, y] = caret || [q.lines[0].x, q.lines[0].y]; ctx.fillStyle = fill; ctx.fillRect(x + l.size * 0.05, y - l.size * 0.75, Math.max(1.5, l.size * 0.06), l.size * 0.9); }
  }
}

function drawPicture(ctx, l, src) {
  if (!src) return;
  if (l.radius) { ctx.save(); ctx.beginPath(); ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2)); ctx.clip(); }
  ctx.imageSmoothingEnabled = !l.pixel; ctx.imageSmoothingQuality = 'high';
  if (l.crop) { const [x, y, w, h] = l.crop; ctx.drawImage(src, x * src.width, y * src.height, w * src.width, h * src.height, -l.w / 2, -l.h / 2, l.w, l.h); } else ctx.drawImage(src, -l.w / 2, -l.h / 2, l.w, l.h);
  if (l.radius) ctx.restore();
}

function paint(ctx, doc, l, rel, m, opts) {
  if (l.type === 'shape') drawShape(ctx, l, rel, m);
  else if (l.type === 'text') drawText(ctx, l, rel, m);
  else if (l.type === 'image') drawPicture(ctx, l, doc.asset(l.asset));
  else if (l.type === 'frames') {
    const i = opts.frame?.[l.id] ?? frameAt(l, rel), f = l.frames[i];
    drawPicture(ctx, l, opts.live?.layer === l.id && opts.live.frame === f?.id ? opts.live.canvas : f?.asset && doc.asset(f.asset));
  }
}

const pool = [];
function borrow(w, h) { const c = pool.pop() || makeCanvas(1, 1); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else { const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); } return c; }
const giveBack = c => { if (pool.length < 3) pool.push(c); };

/** Moves the context to the layer's own coordinates. */
export function toLayer(ctx, pose) {
  const { m, pos, scale, h } = pose;
  ctx.translate(pos[0] + m.dx, pos[1] + m.dy);
  if (m.top && !m.foot) { const y = -h * scale[1] / 2; ctx.translate(0, y); ctx.rotate((pose.rot + m.rot) * RAD); ctx.translate(0, -y); } else ctx.rotate((pose.rot + m.rot) * RAD);
  ctx.scale(scale[0] * m.s, scale[1] * m.s);
  if (m.foot) { ctx.translate(0, h / 2); ctx.scale(m.sx, m.sy); ctx.translate(0, -h / 2); } else if (m.sx !== 1 || m.sy !== 1) ctx.scale(m.sx, m.sy);
}

export function drawLayer(ctx, doc, l, t, opts = {}) {
  const pose = poseAt(doc.s, l, t), { m } = pose, rel = t - l.start, k = opts.k ?? 1;
  const alpha = Math.max(0, Math.min(1, pose.opacity * m.op)) * (opts.alpha ?? 1), blur = (pose.blur + m.blur) * k;
  if (alpha <= 0.002) return;
  const stacked = alpha < 1 && (l.type === 'text' && (l.box || l.strokeW || m.chars.length) || l.type === 'shape' && l.strokeW && l.fill || l.shadow);
  const hue = m.hue && (l.type === 'image' || l.type === 'frames') && canFilter;
  const separate = stacked || blur > 0.3 || hue;
  const run = x => {
    toLayer(x, pose);
    if (m.wipe < 1) { x.beginPath(); x.rect(-pose.w / 2 - 20, -pose.h / 2 - 20, (pose.w + 40) * m.wipe, pose.h + 40); x.clip(); }
    if (l.shadow) { x.shadowColor = l.shadow.color; x.shadowBlur = l.shadow.blur * k; x.shadowOffsetX = l.shadow.x * k; x.shadowOffsetY = l.shadow.y * k; }
    paint(x, doc, l, rel, m, opts);
  };
  ctx.save();
  if (!separate) { ctx.globalAlpha = alpha; ctx.globalCompositeOperation = l.blend || 'source-over'; run(ctx); ctx.restore(); return; }
  const tmp = borrow(ctx.canvas.width, ctx.canvas.height), x = tmp.getContext('2d');
  x.save(); x.setTransform(ctx.getTransform()); run(x); x.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha; ctx.globalCompositeOperation = l.blend || 'source-over';
  if (canFilter) { ctx.filter = [blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : '', hue ? `hue-rotate(${m.hue}deg)` : ''].filter(Boolean).join(' ') || 'none'; ctx.drawImage(tmp, 0, 0); ctx.filter = 'none'; }
  else {   // Safari: a small copy scaled up again looks blurred
    const q = Math.max(1, blur * 1.2), small = borrow(Math.max(1, Math.round(tmp.width / q)), Math.max(1, Math.round(tmp.height / q))), sx = small.getContext('2d');
    sx.imageSmoothingQuality = 'high'; sx.drawImage(tmp, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(small, 0, 0, tmp.width, tmp.height);
    giveBack(small);
  }
  giveBack(tmp);
  ctx.restore();
}

export const isOn = (l, t, dur) => l.visible && t >= l.start - 0.01 && (t < l.end - 0.01 || (l.end >= dur && t <= l.end));

/** Draws everything at time t. The context must already be scaled to project units; k is that scale. */
export function renderAt(ctx, doc, t, opts = {}) {
  const { s } = doc, bg = 'bg' in opts ? opts.bg : s.bg;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, s.w, s.h); }
  for (const l of s.layers) if (isOn(l, t, s.dur) && !opts.hide?.has(l.id)) { opts.under?.(l); drawLayer(ctx, doc, l, t, opts); }
}

/** A finished picture of time t, `scale` times the project size. */
export function snapshot(doc, t, scale = 1, opts = {}) {
  const c = makeCanvas(doc.s.w * scale, doc.s.h * scale), x = c.getContext('2d');
  x.scale(c.width / doc.s.w, c.height / doc.s.h);
  renderAt(x, doc, t, { ...opts, k: c.width / doc.s.w });
  return c;
}
