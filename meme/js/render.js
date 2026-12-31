// render.js
// Draws a meme. The same function serves the canvas on screen, thumbnails and every export,
// so what you see is what you save. Sizes are in units (1000 = full width).

import { U } from './doc.js';
import { stack } from './fonts.js';
import { frameAt, isMoving, artImage, loadArt, makeCanvas } from './media.js';
import { loadFonts } from './fonts.js';

// ─── Text ─────────────────────────────────────────────────────────────────────

const probe = makeCanvas(8, 8).getContext('2d');
const layouts = new Map();
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
const WEIGHT = { Inter: 800, ComicNeue: 700 };
export const fontCss = (o, size) => `${WEIGHT[o.font] || 400} ${size}px ${stack(o.font)}`;
export const shown = (o, ph = false) => { const s = o.text || (ph ? o.ph || '' : ''); return o.upper ? s.toLocaleUpperCase() : s; };

/** Forget measured text, e.g. after a font has loaded. */
export const forgetLayouts = () => layouts.clear();

/** Break the text into lines and find the largest size at which it fits its box. */
export function layoutText(o, ph = false) {
  const text = shown(o, ph);
  const pad = o.bg ? 0.35 : o.strokeW / 2;                // of the font size, left and right
  const key = [text, o.font, o.w.toFixed(1), o.h.toFixed(1), o.max, o.line, pad].join('|');
  const hit = layouts.get(key);
  if (hit) return hit;
  probe.font = fontCss(o, 100);
  const wide = s => probe.measureText(s).width / 100;
  const space = wide(' ');
  const paras = text.split('\n').map(line => {
    const words = [];
    for (const w of line.split(/\s+/).filter(Boolean)) {
      if (CJK.test(w)) [...w].forEach((ch, i) => words.push({ s: ch, w: wide(ch), glue: i > 0 }));
      else words.push({ s: w, w: wide(w), glue: false });
    }
    return words;
  });
  const wrap = size => {
    const room = o.w / size - 2 * pad, lines = [];
    let fits = true;
    for (const words of paras) {
      let cur = '', cw = 0;
      const put = (s, w, glue) => {
        const gap = cur && !glue ? space : 0;
        if (cur && cw + gap + w > room) { lines.push({ s: cur, w: cw }); cur = s; cw = w; } else { cur += (gap ? ' ' : '') + s; cw += gap + w; }
      };
      for (const { s, w, glue } of words) {
        if (w <= room) { put(s, w, glue); continue; }
        fits = false;                                     // a word wider than the box: try smaller, else cut it
        let part = '';
        for (const ch of s) { if (part && wide(part + ch) > room) { put(part, wide(part), glue); part = ch; } else part += ch; }
        put(part, wide(part), glue);
      }
      lines.push({ s: cur, w: cw });
    }
    return { lines, fits: fits && lines.length * o.line * size <= o.h + 0.5 };
  };
  let lo = 8, hi = Math.max(8, o.max), best = null;
  const top = wrap(hi);
  if (top.fits) best = { size: hi, lines: top.lines };
  else {
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2, r = wrap(m); if (r.fits) { best = { size: m, lines: r.lines }; lo = m; } else hi = m; }
    best ||= { size: 8, lines: wrap(8).lines };
  }
  if (layouts.size > 600) layouts.clear();
  layouts.set(key, best);
  return best;
}

const JOINED = /[\u0590-\u08ff\u0900-\u0dff]/, RTL = /[\u0590-\u08ff]/;      // scripts whose letters must stay together
const letters = globalThis.Intl?.Segmenter ? s => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(g => g.segment) : s => [...s];

/** The letters of a line with their places on a bent baseline. bend: angle over the width of the box, positive = arch. */
function onArc(ctx, o, row, middle, bend) {
  const R = o.w / bend, r = R + (middle - row.y), units = [];      // concentric lines; r keeps the sign of the bend
  if (Math.sign(r) !== Math.sign(R)) return [];
  const cy = middle + R;
  if (JOINED.test(row.s)) { const w = row.s.split(' '), gap = ctx.measureText(' ').width; let x = 0; for (const s of RTL.test(row.s) ? w.reverse() : w) { const n = ctx.measureText(s).width; units.push([s, x, n]); x += n + gap; } }
  else { let before = ''; for (const s of letters(row.s)) { const x = ctx.measureText(before + s).width - ctx.measureText(s).width; units.push([s, x, ctx.measureText(s).width]); before += s; } }
  return units.map(([s, x, w]) => { const a = (row.x + x + w / 2 - o.w / 2) / r; return { s, w, a, x: o.w / 2 + r * Math.sin(a), y: cy - r * Math.cos(a) }; });
}

function drawText(ctx, o, { placeholder }) {
  if (!shown(o, placeholder)) return;
  const { size, lines } = layoutText(o, placeholder);
  const lh = size * o.line, total = lines.length * lh;
  let y = o.valign === 'top' ? 0 : o.valign === 'bottom' ? o.h - total : (o.h - total) / 2;
  const pad = o.bg ? size * 0.35 : size * o.strokeW / 2;
  ctx.font = fontCss(o, size);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const m = ctx.measureText('Hxg');
  const asc = m.fontBoundingBoxAscent ?? size * 0.95, desc = m.fontBoundingBoxDescent ?? size * 0.25;
  const rows = lines.map(l => {
    const w = l.w * size;
    const x = o.align === 'left' ? pad : o.align === 'right' ? o.w - pad - w : (o.w - w) / 2;
    const base = y + (lh - (asc + desc)) / 2 + asc;
    const row = { s: l.s, x, y: base, top: y, w };
    y += lh;
    return row;
  });
  const bend = o.style === 'emoji' ? 0 : (o.curve || 0) / 100 * Math.PI;
  const write = { fill: (r, dx = 0, dy = 0) => ctx.fillText(r.s, r.x + dx, r.y + dy), stroke: (r, dx = 0, dy = 0) => ctx.strokeText(r.s, r.x + dx, r.y + dy) };
  if (Math.abs(bend) > 0.01 && rows.length) {
    // The bent block stays in the middle of its place: half of the rise goes up, half goes down
    const R = o.w / bend, widest = Math.max(...rows.map(r => r.w)), rise = R * (1 - Math.cos(widest / 2 / R)), middle = (rows[0].y + rows.at(-1).y) / 2 - rise / 2;
    for (const r of rows) { r.y -= rise / 2; r.units = onArc(ctx, o, r, middle, bend); }
    const each = how => (r, dx = 0, dy = 0) => { for (const u of r.units) { ctx.save(); ctx.translate(u.x + dx, u.y + dy); ctx.rotate(u.a); how.call(ctx, u.s, -u.w / 2, 0); ctx.restore(); } };
    write.fill = each(ctx.fillText); write.stroke = each(ctx.strokeText);
    if (o.bg) for (const r of rows) if (r.s) {
      const rad = R + (middle - r.y) + ((asc - desc) / 2), from = (r.x - pad * 0.6 - o.w / 2) / rad, to = (r.x + r.w + pad * 0.6 - o.w / 2) / rad, q = rad > 0 ? -Math.PI / 2 : Math.PI / 2;
      ctx.strokeStyle = o.bg; ctx.lineWidth = lh + 1; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.arc(o.w / 2, middle + R, Math.abs(rad), q + from, q + to, rad < 0); ctx.stroke();
    }
  } else if (o.bg) {
    ctx.fillStyle = o.bg;
    for (const r of rows) if (r.s) { ctx.beginPath(); ctx.roundRect(r.x - pad, r.top - 0.5, r.w + 2 * pad, lh + 1, size * 0.22); ctx.fill(); }
  }
  if (o.shadow) {
    ctx.save();
    ctx.globalAlpha *= 0.45;
    ctx.fillStyle = ctx.strokeStyle = '#000';
    ctx.lineWidth = size * o.strokeW;
    for (const r of rows) { if (o.strokeW) write.stroke(r, size * 0.06, size * 0.08); write.fill(r, size * 0.06, size * 0.08); }
    ctx.restore();
  }
  if (o.strokeW) {
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = size * o.strokeW;
    for (const r of rows) write.stroke(r);
  }
  ctx.fillStyle = o.color;
  for (const r of rows) write.fill(r);
}

/** See-through captions are drawn whole on a layer first, or the outline would shine through the letters. */
let layer = null;
function drawCaption(ctx, o, placeholder) {
  const alpha = ctx.globalAlpha * (placeholder && !o.text ? 0.55 : 1);
  if (alpha === 1 || !(o.strokeW || o.bg || o.shadow)) { ctx.globalAlpha = alpha; drawText(ctx, o, { placeholder }); return; }
  const { width, height } = ctx.canvas;
  if (layer?.width !== width || layer.height !== height) layer = makeCanvas(width, height);
  const l = layer.getContext('2d');
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.clearRect(0, 0, width, height);
  l.setTransform(ctx.getTransform());
  drawText(l, o, { placeholder });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

// ─── Panels and objects ───────────────────────────────────────────────────────

/** Where a panel's picture goes, relative to the middle of the panel. */
export function pictureBox(p, rect, a) {
  const turned = p.rot % 180 !== 0;
  const w = turned ? a.h : a.w, h = turned ? a.w : a.h;
  const s = (p.fit === 'contain' ? Math.min : Math.max)(rect.w / w, rect.h / h) * p.zoom;
  const dw = w * s, dh = h * s;
  const mx = Math.abs(dw - rect.w) / 2, my = Math.abs(dh - rect.h) / 2;
  return { dw, dh, mx, my, cx: p.ox * mx, cy: p.oy * my, turned };
}

function drawPanel(ctx, doc, p, time, dur) {
  const r = doc.panelRect(p);
  ctx.save();
  ctx.beginPath();
  if (doc.radius) ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(doc.radius, r.w / 2, r.h / 2)); else ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  if (p.color) { ctx.fillStyle = p.color; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2); }
  const a = p.asset && doc.assets.get(p.asset), img = frameAt(a, time);
  if (img) {
    const b = pictureBox(p, r, a);
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
    moveBy(ctx, doc.motion, time, dur, Math.min(r.w, r.h));
    ctx.translate(b.cx, b.cy);
    ctx.rotate(p.rot * Math.PI / 180);
    if (p.flip) ctx.scale(b.turned ? 1 : -1, b.turned ? -1 : 1);
    const w = b.turned ? b.dh : b.dw, h = b.turned ? b.dw : b.dh;
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

/** Movement for pictures: shake, slow zoom, bounce. */
function moveBy(ctx, m, time, dur, size) {
  if (!dur || m.kind === 'none') return;
  const k = m.amount / 100, at = time / dur;
  if (m.kind === 'shake') {
    const n = Math.floor(time / 40), rnd = i => { const v = Math.sin((n + 1) * 127.1 + i * 311.7) * 43758.5; return (v - Math.floor(v)) * 2 - 1; };
    ctx.translate(rnd(1) * size * 0.07 * k, rnd(2) * size * 0.07 * k);
    ctx.rotate(rnd(3) * 0.06 * k);
    ctx.scale(1 + 0.18 * k, 1 + 0.18 * k);
  } else if (m.kind === 'zoom') { const s = 1 + (0.2 + 1.4 * k) * at * at; ctx.scale(s, s); }
  else if (m.kind === 'bounce') { const s = 1 + 0.35 * k * Math.abs(Math.sin(at * Math.PI * 2)); ctx.scale(s, s); }
}

function drawCensor(ctx, o) {
  // Works on the pixels already drawn, so it hides everything below it
  if (o.mode === 'bar') { ctx.fillStyle = o.color || '#000'; ctx.fillRect(0, 0, o.w, o.h); return; }
  const m = ctx.getTransform(), src = ctx.canvas;
  const corners = [[0, 0], [o.w, 0], [0, o.h], [o.w, o.h]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map(c => c[0])))), y0 = Math.max(0, Math.floor(Math.min(...corners.map(c => c[1]))));
  const x1 = Math.min(src.width, Math.ceil(Math.max(...corners.map(c => c[0])))), y1 = Math.min(src.height, Math.ceil(Math.max(...corners.map(c => c[1]))));
  if (x1 - x0 < 1 || y1 - y0 < 1) return;
  const scale = Math.hypot(m.a, m.b);
  const cell = Math.max(2, (10 + o.amount * 0.7) * scale);   // block size in pixels
  const w = Math.max(1, Math.round((x1 - x0) / cell)), h = Math.max(1, Math.round((y1 - y0) / cell));
  // Step down by halves so that every pixel counts, then up again
  let cur = makeCanvas(x1 - x0, y1 - y0);
  cur.getContext('2d').drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  while (cur.width > w * 2 || cur.height > h * 2) { const n = makeCanvas(Math.max(w, cur.width / 2), Math.max(h, cur.height / 2)); n.getContext('2d').drawImage(cur, 0, 0, n.width, n.height); cur = n; }
  const small = makeCanvas(w, h);
  small.getContext('2d').drawImage(cur, 0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  if (o.round) ctx.ellipse(o.w / 2, o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); else ctx.rect(0, 0, o.w, o.h);
  ctx.clip();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = o.mode === 'blur';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

function drawPen(ctx, o) {
  const P = o.pts.map(([x, y]) => [x * o.w, y * o.h]);
  ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(...P[0]);
  if (P.length < 3) ctx.lineTo(...(P[1] || [P[0][0] + 0.1, P[0][1]]));
  else { for (let i = 1; i < P.length - 1; i++) ctx.quadraticCurveTo(...P[i], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); ctx.lineTo(...P.at(-1)); }
  ctx.stroke();
}

export function drawObject(ctx, doc, o, { time = 0, placeholders = false } = {}) {
  ctx.save();
  ctx.globalAlpha = o.opacity ?? 1;
  ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
  if (o.rot) ctx.rotate(o.rot * Math.PI / 180);
  if (o.flip) ctx.scale(-1, 1);
  ctx.translate(-o.w / 2, -o.h / 2);
  if (o.type === 'text') drawCaption(ctx, o, placeholders);
  else if (o.type === 'sticker') { const img = artImage(`sticker:${o.ref}`); if (img) ctx.drawImage(img, 0, 0, o.w, o.h); }
  else if (o.type === 'image') { const img = frameAt(doc.assets.get(o.asset), time); if (img) ctx.drawImage(img, 0, 0, o.w, o.h); }
  else if (o.type === 'censor') drawCensor(ctx, o);
  else if (o.type === 'pen') drawPen(ctx, o);
  ctx.restore();
}

// ─── Timing ───────────────────────────────────────────────────────────────────

const MOTION_MS = { shake: 800, zoom: 2000, bounce: 900 };
/** Length of the loop in ms (0 for a still meme) and the number of pictures per second it needs. */
export function timing(doc) {
  const used = [...doc.panels.map(p => p.asset), ...doc.objects.map(o => o.asset)].filter(Boolean).map(id => doc.assets.get(id)).filter(isMoving);
  if (used.length) {
    const dur = Math.max(...used.map(a => a.dur));
    const fps = Math.max(...used.map(a => a.frames.length / a.dur * 1000));
    return { dur, fps: Math.min(30, Math.max(doc.motion.kind === 'none' ? 1 : 20, fps)), source: 'media' };
  }
  const dur = MOTION_MS[doc.motion.kind] || 0;
  return { dur, fps: dur ? 20 : 0, source: dur ? 'motion' : '' };
}
export const visibleAt = (o, time, dur) => !dur || ((o.from ?? 0) === 0 && (o.to ?? 1) === 1) || (time / dur >= (o.from ?? 0) - 1e-6 && time / dur < (o.to ?? 1) + (o.to >= 1 ? 1 : 0));

// ─── The whole meme ───────────────────────────────────────────────────────────

/** Loads the fonts and stickers a meme uses. */
export async function prepare(doc) {
  await Promise.all([loadFonts(doc.objects.filter(o => o.type === 'text').map(o => o.font)),
    ...doc.objects.filter(o => o.type === 'sticker').map(o => loadArt('sticker', o.ref))]);
}

/** Draw without effects. The canvas must be width × height·width/1000 pixels. */
export function draw(ctx, doc, { time = 0, placeholders = false, hide = null } = {}) {
  const s = ctx.canvas.width / U, { dur } = timing(doc);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = doc.bg;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(s, 0, 0, s, 0, 0);
  if (doc.gap && doc.panels.length > 1) { ctx.fillStyle = doc.lineColor; ctx.fillRect(0, doc.top, U, doc.ph); }
  for (const p of doc.panels) drawPanel(ctx, doc, p, time, dur);
  ctx.fillStyle = doc.barColor;
  if (doc.top) ctx.fillRect(0, 0, U, doc.top);
  if (doc.bottom) ctx.fillRect(0, doc.top + doc.ph, U, doc.bottom + 1);
  for (const o of doc.objects) if (!o.hidden && o.id !== hide && visibleAt(o, time, dur)) drawObject(ctx, doc, o, { time, placeholders });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** A finished picture, effects included. */
export async function renderCanvas(doc, width, opts = {}) {
  const c = makeCanvas(width, doc.height * width / U);
  draw(c.getContext('2d'), doc, opts);
  return applyEffects(c, doc.effects);
}

// ─── Effects ──────────────────────────────────────────────────────────────────

export const hasEffects = fx => Object.values(fx).some(Boolean);

export const EFFECT_PRESETS = [
  ['none', 'No effect', {}],
  ['fried', 'Deep fried', { contrast: 55, saturation: 85, warmth: 35, grain: 30, sharpen: 60, jpeg: 55 }],
  ['nuked', 'Nuked', { brightness: 12, contrast: 95, saturation: 100, warmth: 65, grain: 55, sharpen: 100, jpeg: 88 }],
  ['reposted', 'Reposted 500 times', { contrast: 10, saturation: -15, sharpen: 25, jpeg: 80 }],
  ['old', 'Old photo', { contrast: -12, saturation: -45, warmth: 45, grain: 28, brightness: 4 }],
  ['noir', 'Black and white', { gray: 100, contrast: 28, grain: 12 }],
  ['blocks', 'Pixelated', { pixelate: 45, saturation: 15 }],
  ['cold', 'Cold sadness', { saturation: -35, warmth: -45, brightness: -8, contrast: 8 }],
];

function pixelPass(c, fx) {
  const ctx = c.getContext('2d'), im = ctx.getImageData(0, 0, c.width, c.height), d = im.data, W = c.width, H = c.height;
  if (fx.sharpen) {
    const k = fx.sharpen / 100 * 1.6, src = new Uint8ClampedArray(d), step = Math.max(1, Math.round(W / 900)), row = W * 4;
    for (let y = step; y < H - step; y++) for (let x = step; x < W - step; x++) {
      const i = (y * W + x) * 4;
      for (let j = 0; j < 3; j++) { const v = src[i + j]; d[i + j] = v + k * (4 * v - src[i + j - 4 * step] - src[i + j + 4 * step] - src[i + j - row * step] - src[i + j + row * step]); }
    }
  }
  const con = fx.contrast >= 0 ? 1 + fx.contrast / 100 * 1.8 : 1 + fx.contrast / 100 * 0.8, bri = fx.brightness * 1.4;
  const sat = fx.saturation >= 0 ? 1 + fx.saturation / 100 * 2.2 : 1 + fx.saturation / 100, gray = fx.gray / 100, warm = fx.warmth * 0.55, grain = fx.grain * 0.9;
  // Grain in cells of the same size at every export width
  const cell = W / 700;
  let seed = 7;
  const noise = new Int8Array(4096).map(() => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 254; });
  for (let y = 0, i = 0; y < H; y++) {
    const ny = Math.floor(y / cell) * 733;
    for (let x = 0; x < W; x++, i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b, s = sat * (1 - gray);
      r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
      const n = grain ? noise[(Math.floor(x / cell) * 131 + ny + (Math.floor(x / cell) ^ Math.floor(y / cell)) * 17) & 4095] / 127 * grain : 0;
      d[i] = (r - 128) * con + 128 + bri + warm + n;
      d[i + 1] = (g - 128) * con + 128 + bri + warm * 0.25 + n;
      d[i + 2] = (b - 128) * con + 128 + bri - warm + n;
    }
  }
  ctx.putImageData(im, 0, 0);
}

const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('toBlob'))), type, q));

export async function applyEffects(c, fx) {
  if (!hasEffects(fx)) return c;
  const ctx = c.getContext('2d');
  const viaSmall = (w, smooth, src = c) => {
    const s = makeCanvas(w, c.height * w / c.width), x = s.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, s.width, s.height);
    return { s, back: from => { ctx.imageSmoothingEnabled = smooth; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(from, 0, 0, c.width, c.height); ctx.imageSmoothingEnabled = true; } };
  };
  if (fx.pixelate) { const { s, back } = viaSmall(Math.max(12, Math.round(260 * (1 - fx.pixelate / 100) ** 1.6)), false); back(s); }
  if (['brightness', 'contrast', 'saturation', 'warmth', 'grain', 'sharpen', 'gray'].some(k => fx[k])) pixelPass(c, fx);
  if (fx.jpeg) {
    // Really saved as a poor JPEG, on a smaller copy so that the blocks show
    const k = fx.jpeg / 100;
    const { s, back } = viaSmall(Math.min(c.width, Math.round(1000 - 620 * k)), true);
    let cur = s;
    for (let i = 0; i < (k > 0.7 ? 2 : 1); i++) {
      const bmp = await createImageBitmap(await toBlob(cur, 'image/jpeg', Math.max(0.01, 0.42 * (1 - k) ** 1.4)));
      cur = makeCanvas(s.width, s.height);
      cur.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();
    }
    back(cur);
  }
  return c;
}
