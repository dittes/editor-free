// objects.js
// Overlays on the photo: pictures and photo frames, text, rectangle, ellipse, arrow, freehand pen,
// blur and pixelate boxes, and the watermark. Drawing, measuring and hit testing.
//
// A "mapping" M describes where the oriented image lands on a target canvas:
//   W, H     oriented image size in pixels
//   rx, ry   top-left of the visible region in oriented pixels
//   k        target pixels per oriented pixel
//   w, h     target canvas size (the output frame)

import { applyAdjustments, boxBlurRGBA, pixelate } from './pixels.js';

export const FONTS = [
  ['sans', 'Sans serif', '-apple-system, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif'],
  ['serif', 'Serif', 'Georgia, "Times New Roman", Times, serif'],
  ['impact', 'Poster', 'Impact, Haettenschweiler, "Arial Narrow Bold", "Franklin Gothic Bold", sans-serif'],
  ['round', 'Rounded', 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Varela Round", sans-serif'],
  ['mono', 'Monospace', 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace'],
  ['hand', 'Handwriting', '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive'],
  // Shipped with the app (vendor/fonts, declared in photo.css), used by the templates
  ['poppins', 'Poppins', '"PS Poppins", system-ui, sans-serif'],
  ['bebas', 'Bebas Neue', '"PS Bebas", Impact, sans-serif'],
  ['dmserif', 'DM Serif Display', '"PS DM Serif", Georgia, serif'],
  ['pacifico', 'Pacifico', '"PS Pacifico", cursive'],
];

/** Load the shipped fonts among the given font ids, so canvas text uses them from the first frame. */
export async function loadFonts(ids) {
  const own = { poppins: 'PS Poppins', bebas: 'PS Bebas', dmserif: 'PS DM Serif', pacifico: 'PS Pacifico' };
  await Promise.all([...new Set(ids)].filter(id => own[id]).flatMap(id => [400, 700].map(w =>
    document.fonts.load(`${w} 20px "${own[id]}"`, 'aäčł').catch(() => {}))));
}

export const fontStack = id => (FONTS.find(f => f[0] === id) || FONTS[0])[2];

export const TYPE_NAMES = {
  image: 'Photo', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow', pen: 'Drawing',
  redactBlur: 'Blur', redactPixelate: 'Pixelate', watermark: 'Watermark',
};
export const TYPE_ICONS = {
  image: 'photo', text: 'text', rect: 'rect', ellipse: 'ellipse', arrow: 'arrow', pen: 'pen',
  redactBlur: 'blur', redactPixelate: 'pixelate', watermark: 'watermark',
};

export const describe = o => TYPE_NAMES[o.type] || 'Object';

export function makeMapping(doc, region, w, h) {
  const { W, H } = doc.oriented;
  const r = region || doc.cropPx();
  return { W, H, rx: r.x, ry: r.y, rw: r.w, rh: r.h, k: w / r.w, ky: h / r.h, w, h, unit: Math.min(W, H) * (w / r.w) };
}

const px = (M, fx, fy) => [(fx * M.W - M.rx) * M.k, (fy * M.H - M.ry) * M.ky];

// ─── Text layout ──────────────────────────────────────────────────────────────

let measureCtx = null;
function mctx() {
  measureCtx ||= (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas')).getContext('2d');
  return measureCtx;
}

export const textFont = (o, sizePx) => `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${sizePx}px ${fontStack(o.font)}`;

/**
 * Break text into lines that fit the box width.
 * Works in "unit" space where 1 = the oriented image's shorter side, so the result
 * is independent of zoom. Returns { lines, lineH, width, height } in units.
 */
export function layoutText(o, doc) {
  const ctx = mctx();
  const size = 100;                       // measure at 100 px, then scale
  ctx.font = textFont(o, size);
  const scale = o.size / size;            // units per measured pixel
  const { W } = doc.oriented, unit = doc.unit;
  const maxW = o.w > 0 ? (o.w * W / unit) / scale : Infinity;
  const lines = [];
  for (const para of String(o.text ?? '').split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const word of words) {
      const test = line + word;
      if (line && ctx.measureText(test).width > maxW && word.trim()) { lines.push(line.trimEnd()); line = word.trimStart(); }
      else line = test;
    }
    lines.push(line);
  }
  const widths = lines.map(l => ctx.measureText(l).width * scale);
  const lineH = o.size * (o.lh || 1.22);
  return { lines, widths, lineH, width: Math.max(0, ...widths), height: lines.length * lineH };
}

/** Pad around text with a background ("callout"), in units. */
const textPad = o => (o.bg ? o.size * 0.35 : 0);

/** Bounding box of an overlay as fractions of the oriented image. */
export function bounds(o, doc) {
  const { W, H } = doc.oriented, unit = doc.unit;
  switch (o.type) {
    case 'arrow': {
      const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2);
      return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
    }
    case 'pen': {
      const xs = o.points.map(p => p[0]), ys = o.points.map(p => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    case 'text': {
      const L = layoutText(o, doc);
      const pad = textPad(o) * unit;
      const w = o.w > 0 ? o.w : (L.width * unit + pad * 2) / W;
      return { x: o.x, y: o.y, w, h: (L.height * unit + pad * 2) / H };
    }
    case 'watermark': return { x: 0, y: 0, w: 0, h: 0 };
    default: return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
}

export function move(o, du, dv) {
  if (o.type === 'arrow') { o.x1 += du; o.x2 += du; o.y1 += dv; o.y2 += dv; }
  else if (o.type === 'pen') o.points = o.points.map(([x, y]) => [x + du, y + dv]);
  else if ('x' in o) { o.x += du; o.y += dv; }
}

/** Resize an overlay so its bounding box becomes nb (fractions). */
export function resizeTo(o, ob, nb, doc) {
  const sx = ob.w ? nb.w / ob.w : 1, sy = ob.h ? nb.h / ob.h : 1;
  const mx = x => nb.x + (x - ob.x) * sx, my = y => nb.y + (y - ob.y) * sy;
  if (o.type === 'pen') o.points = o.points.map(([x, y]) => [mx(x), my(y)]);
  else if (o.type === 'arrow') { o.x1 = mx(o.x1); o.x2 = mx(o.x2); o.y1 = my(o.y1); o.y2 = my(o.y2); }
  else if (o.type === 'text') {
    o.x = nb.x; o.y = nb.y;
    if (Math.abs(sy - 1) > 1e-6 && Math.abs(sx - 1) > 1e-6) o.size = Math.max(0.004, o.size * Math.sqrt(sx * sy));
    if (o.w > 0 || Math.abs(sx - 1) > 1e-6) o.w = nb.w;
    o.h = bounds(o, doc).h;
  } else Object.assign(o, nb);
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

/**
 * Draw the overlays onto ctx (whose canvas already holds the adjusted photo).
 * @param {CanvasRenderingContext2D} ctx
 * @param {PhotoDoc} doc
 * @param {object} M  mapping from makeMapping
 * @param {{skip?: string, noWatermark?: boolean}} opts
 */
export function drawObjects(ctx, doc, M, { skip, noWatermark, adjust = true, placeholders = false } = {}) {
  for (const o of doc.objects) {
    if (o.hidden || o.id === skip || (noWatermark && o.type === 'watermark')) continue;
    ctx.save();
    try { drawObject(ctx, o, doc, M, { adjust, placeholders }); } finally { ctx.restore(); }
  }
}

export function drawObject(ctx, o, doc, M, opts = {}) {
  ctx.globalAlpha = o.opacity ?? 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (o.type) {
    case 'rect':
    case 'ellipse': {
      const [x, y] = px(M, o.x, o.y);
      const w = o.w * M.W * M.k, h = o.h * M.H * M.ky;
      const lw = o.width * M.unit;
      ctx.beginPath();
      if (o.type === 'rect') {
        const r = Math.min(Math.abs(w), Math.abs(h)) * (o.radius ?? 0.04);
        ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
      } else ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
      if (o.stroke && lw > 0) { ctx.strokeStyle = o.stroke; ctx.lineWidth = lw; ctx.stroke(); }
      break;
    }
    case 'arrow': {
      const [x1, y1] = px(M, o.x1, o.y1), [x2, y2] = px(M, o.x2, o.y2);
      const lw = o.width * M.unit;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const head = Math.min(len * 0.6, Math.max(lw * 4, 8 * (M.unit / 1000)));
      ctx.strokeStyle = ctx.fillStyle = o.stroke;
      ctx.lineWidth = lw;
      const bx = x2 - Math.cos(ang) * head * 0.8, by = y2 - Math.sin(ang) * head * 0.8;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(bx, by); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(ang - 0.42) * head, y2 - Math.sin(ang - 0.42) * head);
      ctx.lineTo(x2 - Math.cos(ang + 0.42) * head, y2 - Math.sin(ang + 0.42) * head);
      ctx.closePath(); ctx.fill();
      ctx.lineWidth = lw * 0.5; ctx.stroke();
      break;
    }
    case 'pen': {
      const pts = o.points.map(([x, y]) => px(M, x, y));
      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = o.width * M.unit;
      ctx.beginPath();
      if (pts.length === 1) { ctx.arc(pts[0][0], pts[0][1], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fillStyle = o.stroke; ctx.fill(); break; }
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      ctx.stroke();
      break;
    }
    case 'image': drawImageObject(ctx, o, doc, M, opts); break;
    case 'text': drawText(ctx, o, doc, M); break;
    case 'redactBlur':
    case 'redactPixelate': drawRedact(ctx, o, M); break;
    case 'watermark': drawWatermark(ctx, o, doc, M); break;
  }
}

// ─── Pictures and photo frames ────────────────────────────────────────────────
//
// {type: 'image', asset, x, y, w, h, fit: 'cover'|'contain', zoom, px, py, rot, flipH, flipV,
//  shape: 'rect'|'ellipse'|'arch', radius, angle, polaroid, shadow, slot}
// px and py (−1…1) say which part of the picture shows inside the frame. A slot is a
// frame that belongs to a template: dragging it moves the picture, not the frame.
// Without an asset the frame is empty and only drawn on screen.

/** The picture area inside the frame, leaving room for a polaroid border. All in the units of w and h. */
function photoArea(o, w, h) {
  if (!o.polaroid) return { x: 0, y: 0, w, h };
  const m = Math.min(w, h) * 0.06;
  return { x: m, y: m, w: w - 2 * m, h: h - m * 4.2 };
}

/** Where the picture lands in its area: size and centre offset, plus how far it can move (ox, oy). */
export function placePicture(o, asset, w, h) {
  const side = (o.rot || 0) % 180 !== 0;
  const iw = side ? asset.h : asset.w, ih = side ? asset.w : asset.h;
  const s = (o.fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)) * (o.zoom || 1);
  const ox = Math.abs(iw * s - w) / 2, oy = Math.abs(ih * s - h) / 2;
  return { s, ox, oy, dx: (o.px || 0) * ox, dy: (o.py || 0) * oy };
}

/** Shift the picture inside its frame by fractions of the design (dragging a slot). */
export function panPicture(o, doc, du, dv) {
  const asset = doc.assets.get(o.asset);
  if (!asset) return;
  const { W, H } = doc.oriented;
  const area = photoArea(o, o.w * W, o.h * H);
  const p = placePicture(o, asset, area.w, area.h);
  const a = -(o.angle || 0) * Math.PI / 180;
  const x = du * W, y = dv * H;
  const clamp = v => Math.max(-1, Math.min(1, v));
  if (p.ox > 0.5) o.px = clamp((o.px || 0) + (x * Math.cos(a) - y * Math.sin(a)) / p.ox);
  if (p.oy > 0.5) o.py = clamp((o.py || 0) + (x * Math.sin(a) + y * Math.cos(a)) / p.oy);
}

function shapePath(ctx, o, x, y, w, h) {
  ctx.beginPath();
  if (o.shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (o.shape === 'arch') { const r = Math.min(w / 2, h); ctx.roundRect(x, y, w, h, [r, r, 0, 0]); }
  else ctx.roundRect(x, y, w, h, Math.min(w, h) * (o.radius || 0) / 2);
}

function drawImageObject(ctx, o, doc, M, { adjust, placeholders }) {
  const asset = o.asset ? doc.assets.get(o.asset) : null;
  if (!asset && !placeholders) return;
  const w = Math.abs(o.w * M.W * M.k), h = Math.abs(o.h * M.H * M.ky);
  if (w < 1 || h < 1) return;
  const [x, y] = px(M, o.x, o.y);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((o.angle || 0) * Math.PI / 180);
  if (o.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,.36)';
    ctx.shadowBlur = M.unit * 0.03;
    ctx.shadowOffsetY = M.unit * 0.012;
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pictureLayer(o, asset, doc, w, h, M, adjust), -w / 2, -h / 2, w, h);
}

/** The finished frame on its own canvas. Kept per overlay while nothing in it changes. */
function pictureLayer(o, asset, doc, w, h, M, adjust) {
  const adj = adjust && doc.template && doc.hasAdjustments ? doc.adjustments : null;
  const { x, y, hidden, angle, shadow, opacity, id, ...look } = o;
  const key = JSON.stringify([Math.round(w), Math.round(h), look, adj]);
  doc.layers ||= new Map();
  const hit = doc.layers.get(id);
  if (hit?.key === key) return hit.canvas;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d', { willReadFrequently: !!adj });
  const cw = c.width, ch = c.height;
  if (o.polaroid) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); }
  const a = photoArea(o, cw, ch);
  if (!asset) drawPlaceholder(ctx, o, a);
  else {
    const p = placePicture(o, asset, a.w, a.h);
    ctx.save();
    if (o.fit !== 'contain' || o.shape || o.radius) { shapePath(ctx, o, a.x, a.y, a.w, a.h); ctx.clip(); }
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(a.x + a.w / 2 + p.dx, a.y + a.h / 2 + p.dy);
    ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
    ctx.rotate((o.rot || 0) * Math.PI / 180);
    ctx.drawImage(asset.bitmap, -asset.w * p.s / 2, -asset.h * p.s / 2, asset.w * p.s, asset.h * p.s);
    ctx.restore();
    if (adj) {
      const r = [Math.floor(a.x), Math.floor(a.y), Math.ceil(a.w), Math.ceil(a.h)];
      const img = ctx.getImageData(...r);
      applyAdjustments(img, adj, 1);
      ctx.putImageData(img, r[0], r[1]);
    }
  }
  // Full-size exports are not kept: they would hold a lot of memory for one use
  if (M.w * M.h < 6e6) doc.layers.set(id, { key, canvas: c });
  return c;
}

function drawPlaceholder(ctx, o, a) {
  ctx.save();
  shapePath(ctx, o, a.x, a.y, a.w, a.h);
  ctx.clip();
  ctx.fillStyle = '#cfd6dc';
  ctx.fillRect(a.x, a.y, a.w, a.h);
  const s = Math.min(a.w, a.h) * 0.16, cx = a.x + a.w / 2, cy = a.y + a.h / 2;
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.beginPath(); ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#0d9488'; ctx.lineWidth = Math.max(1, s * 0.16); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - s * 0.45, cy); ctx.lineTo(cx + s * 0.45, cy); ctx.moveTo(cx, cy - s * 0.45); ctx.lineTo(cx, cy + s * 0.45); ctx.stroke();
  ctx.restore();
}

function drawText(ctx, o, doc, M) {
  const L = layoutText(o, doc);
  const u = M.unit;
  const size = o.size * u;
  const pad = textPad(o) * u;
  const [x0, y0] = px(M, o.x, o.y);
  const boxW = o.w > 0 ? o.w * M.W * M.k : L.width * u + pad * 2;
  const boxH = L.height * u + pad * 2;
  if (o.bg) {
    ctx.fillStyle = o.bg;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x0, y0, boxW, boxH, size * 0.28) : ctx.rect(x0, y0, boxW, boxH);
    ctx.fill();
  }
  ctx.font = textFont(o, size);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = o.align === 'center' ? 'center' : o.align === 'right' ? 'right' : 'left';
  const ax = o.align === 'center' ? x0 + boxW / 2 : o.align === 'right' ? x0 + boxW - pad : x0 + pad;
  const lh = L.lineH * u;
  const ascent = size * 0.92;
  L.lines.forEach((line, i) => {
    const y = y0 + pad + i * lh + (lh - size * 1.22) / 2 + ascent + size * 0.05;
    if (o.shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = size * 0.18;
      ctx.shadowOffsetY = size * 0.05;
      ctx.fillStyle = o.color;
      ctx.fillText(line, ax, y);
      ctx.restore();
    }
    if (o.outline) {
      ctx.strokeStyle = o.outline;
      ctx.lineWidth = Math.max(1, size * 0.11);
      ctx.strokeText(line, ax, y);
    }
    ctx.fillStyle = o.color;
    ctx.fillText(line, ax, y);
  });
}

function drawRedact(ctx, o, M) {
  const [x, y] = px(M, o.x, o.y);
  let x0 = Math.max(0, Math.floor(Math.min(x, x + o.w * M.W * M.k)));
  let y0 = Math.max(0, Math.floor(Math.min(y, y + o.h * M.H * M.ky)));
  const x1 = Math.min(M.w, Math.ceil(Math.max(x, x + o.w * M.W * M.k)));
  const y1 = Math.min(M.h, Math.ceil(Math.max(y, y + o.h * M.H * M.ky)));
  const w = x1 - x0, h = y1 - y0;
  if (w < 1 || h < 1) return;
  const s = o.strength ?? 0.5;
  if (o.type === 'redactPixelate') {
    // Blocks are anchored to the image grid so they don't shimmer while moving
    const block = Math.max(3, s * 0.07 * M.unit);
    const img = ctx.getImageData(x0, y0, w, h);
    pixelate(img, block);
    ctx.putImageData(img, x0, y0);
  } else {
    const r = Math.max(2, Math.round(s * 0.045 * M.unit));
    // Blur a margin around the box too, so edges blend, but only write back the box
    const mx0 = Math.max(0, x0 - r), my0 = Math.max(0, y0 - r);
    const mw = Math.min(M.w, x1 + r) - mx0, mh = Math.min(M.h, y1 + r) - my0;
    const img = ctx.getImageData(mx0, my0, mw, mh);
    boxBlurRGBA(img.data, mw, mh, r, 3);
    ctx.putImageData(img, mx0, my0, x0 - mx0, y0 - my0, w, h);
  }
}

/** The watermark belongs to the output frame (not the photo), so crop and resize keep it in place. */
function drawWatermark(ctx, o, doc, M) {
  const W = M.w, H = M.h, base = Math.min(W, H);
  const size = o.size * base;
  const asset = o.asset ? doc.assets.get(o.asset) : null;
  let iw, ih;
  if (asset) { ih = size * 2.2; iw = ih * asset.w / asset.h; }
  else {
    ctx.font = `700 ${size}px ${fontStack(o.font || 'sans')}`;
    iw = ctx.measureText(o.text || '').width; ih = size;
  }
  const paint = (cx, cy) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((o.angle || 0) * Math.PI / 180);
    if (asset) ctx.drawImage(asset.bitmap, -iw / 2, -ih / 2, iw, ih);
    else {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = o.color || '#ffffff';
      if (o.outline !== false) { ctx.strokeStyle = isLight(o.color) ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.35)'; ctx.lineWidth = size * 0.06; ctx.strokeText(o.text || '', 0, 0); }
      ctx.fillText(o.text || '', 0, 0);
    }
    ctx.restore();
  };
  ctx.globalAlpha = o.opacity ?? 0.5;
  if (o.tiled) {
    const gx = iw + size * 2.2, gy = ih + size * 2.4;
    const diag = Math.hypot(W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    let row = 0;
    for (let y = -diag / 2; y < diag / 2 + gy; y += gy, row++) {
      for (let x = -diag / 2 - (row % 2) * gx / 2; x < diag / 2 + gx; x += gx) paint(x, y);
    }
    ctx.restore();
    return;
  }
  const m = base * (o.margin ?? 0.04);
  const pos = o.pos || 'br';
  const rad = (o.angle || 0) * Math.PI / 180;
  const ew = Math.abs(iw * Math.cos(rad)) + Math.abs(ih * Math.sin(rad));
  const eh = Math.abs(iw * Math.sin(rad)) + Math.abs(ih * Math.cos(rad));
  const cx = pos[1] === 'l' ? m + ew / 2 : pos[1] === 'r' ? W - m - ew / 2 : W / 2;
  const cy = pos[0] === 't' ? m + eh / 2 : pos[0] === 'b' ? H - m - eh / 2 : H / 2;
  paint(cx, cy);
}

function isLight(hex = '#fff') {
  const v = parseInt(hex.slice(1).padEnd(6, hex.slice(1)), 16);
  return ((v >> 16 & 255) * 0.3 + (v >> 8 & 255) * 0.59 + (v & 255) * 0.11) > 150;
}

// ─── Hit testing ──────────────────────────────────────────────────────────────

/** Topmost overlay under the point (fractions), with a tolerance in fractions. */
export function hitTest(doc, fx, fy, tol) {
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const o = doc.objects[i];
    if (o.hidden || o.locked || o.type === 'watermark') continue;
    if (hits(o, doc, fx, fy, tol)) return o;
  }
  return null;
}

function hits(o, doc, fx, fy, tol) {
  const { W, H } = doc.oriented;
  if (o.type === 'arrow') return distSeg(fx * W, fy * H, o.x1 * W, o.y1 * H, o.x2 * W, o.y2 * H) <= tol * W + o.width * doc.unit;
  if (o.type === 'pen') {
    for (let i = 0; i < o.points.length; i++) {
      const a = o.points[i], b = o.points[Math.min(i + 1, o.points.length - 1)];
      if (distSeg(fx * W, fy * H, a[0] * W, a[1] * H, b[0] * W, b[1] * H) <= tol * W + o.width * doc.unit) return true;
    }
    return false;
  }
  const b = bounds(o, doc);
  if (o.angle) {
    // Tilted pictures: test in the frame's own direction
    const a = -o.angle * Math.PI / 180, cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H;
    const x = fx * W - cx, y = fy * H - cy;
    fx = (cx + x * Math.cos(a) - y * Math.sin(a)) / W;
    fy = (cy + x * Math.sin(a) + y * Math.cos(a)) / H;
  }
  const x0 = Math.min(b.x, b.x + b.w), x1 = Math.max(b.x, b.x + b.w), y0 = Math.min(b.y, b.y + b.h), y1 = Math.max(b.y, b.y + b.h);
  const inside = fx >= x0 - tol && fx <= x1 + tol && fy >= y0 - tol * W / H && fy <= y1 + tol * W / H;
  if (!inside) return false;
  // Unfilled rectangles and ellipses are only picked on their outline, so the photo underneath stays clickable
  if ((o.type === 'rect' || o.type === 'ellipse') && !o.fill) {
    const e = tol + o.width * doc.unit / W;
    const ey = e * W / H;
    return fx < x0 + e || fx > x1 - e || fy < y0 + ey || fy > y1 - ey;
  }
  return true;
}

function distSeg(px_, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px_ - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px_ - (ax + t * dx), py - (ay + t * dy));
}
