// render.js
// The compositor: draws the frame at time t of a VideoDoc onto a 2D canvas.
// The live preview and every export use this same function, so what you see
// is what you get. Frames of the sources come from a callback, because the
// preview reads them from <video> elements and the export from WebCodecs.

import { clipEnd } from './doc.js';

export const FONTS = {
  sans: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", Courier, monospace',
  impact: 'Impact, "Arial Black", "Helvetica Neue", sans-serif',
  rounded: '"Arial Rounded MT Bold", "Trebuchet MS", Verdana, sans-serif',
  hand: '"Comic Sans MS", "Marker Felt", "Segoe Print", cursive',
};

const supportsFilter = (() => {
  try { const c = document.createElement('canvas').getContext('2d'); c.filter = 'blur(1px)'; return c.filter === 'blur(1px)'; } catch { return false; }
})();

/** Opacity factor of a clip at time t from its fade-in and fade-out. */
export function fadeFactor(c, t) {
  const local = t - c.timelineStart, rest = clipEnd(c) - t;
  let f = 1;
  if (c.fadeIn > 0) f = Math.min(f, Math.max(0, local / c.fadeIn));
  if (c.fadeOut > 0) f = Math.min(f, Math.max(0, rest / c.fadeOut));
  return f;
}

/** Source time of clip c at timeline time t. */
export const srcTime = (c, t) => c.inSec + (t - c.timelineStart) * (c.speed || 1);

function colorFilter(col) {
  if (!col) return 'none';
  const parts = [];
  if (col.brightness !== 1) parts.push(`brightness(${col.brightness})`);
  if (col.contrast !== 1) parts.push(`contrast(${col.contrast})`);
  if (col.saturation !== 1) parts.push(`saturate(${col.saturation})`);
  return parts.join(' ') || 'none';
}

/**
 * Draw the frame at time t.
 * getFrame(clip, sourceTime) → CanvasImageSource with width/height (or {img, w, h}), or null
 */
export function drawFrame(ctx, doc, t, W, H, getFrame, { skipId = null } = {}) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = doc.settings.background || '#000';
  ctx.fillRect(0, 0, W, H);
  const hidden = new Set(doc.tracks.filter(tr => tr.hidden).map(tr => tr.id));
  for (const c of doc.clipsAt(t)) {
    if (hidden.has(c.trackId) || c.kind === 'audio') continue;
    const alpha = (c.transform?.opacity ?? 1) * fadeFactor(c, t);
    if (alpha <= 0.001) continue;
    if (c.kind === 'text') {
      if (c.id !== skipId) drawText(ctx, c, W, H, alpha);
      continue;
    }
    const f = getFrame(c, srcTime(c, t));
    if (!f) continue;
    const img = f.img || f, iw = f.w || img.displayWidth || img.videoWidth || img.naturalWidth || img.width, ih = f.h || img.displayHeight || img.videoHeight || img.naturalHeight || img.height;
    if (!iw || !ih) continue;
    drawVisual(ctx, c, img, iw, ih, W, H, alpha);
  }
  ctx.restore();
}

function drawVisual(ctx, c, img, iw, ih, W, H, alpha) {
  const cr = c.crop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = cr.x * iw, sy = cr.y * ih, sw = Math.max(1, cr.w * iw), sh = Math.max(1, cr.h * ih);
  const filter = colorFilter(c.color);
  if (c.blurBg && supportsFilter) {
    // A blurred, zoomed copy of the frame fills the empty bars (for 9:16 and 1:1 formats)
    const scale = Math.max(W / sw, H / sh);
    const bw = sw * scale, bh = sh * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.035)}px) brightness(0.72) ${filter === 'none' ? '' : filter}`;
    ctx.drawImage(img, sx, sy, sw, sh, (W - bw) / 2 - 20, (H - bh) / 2 - 20, bw + 40, bh + 40);
    ctx.restore();
  }
  const tr = c.transform;
  const x = tr.x * W, y = tr.y * H, w = tr.w * W, h = tr.h * H;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (filter !== 'none' && supportsFilter) ctx.filter = filter;
  ctx.translate(x + w / 2, y + h / 2);
  if (tr.rotation) ctx.rotate(tr.rotation * Math.PI / 180);
  ctx.scale(tr.flipH ? -1 : 1, tr.flipV ? -1 : 1);
  ctx.imageSmoothingQuality = 'high';
  if (c.radius > 0) {   // fraction of the shorter side; 0.5 makes a square picture round
    roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(0.5, c.radius) * Math.min(w, h));
    ctx.clip();
  }
  ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** Text layout in frame pixels: {font, lines, lineH, width, height, pad}. */
export function layoutText(ctx, c, W, H) {
  const st = c.style || {};
  const px = Math.max(4, (st.size || 0.07) * H);
  const font = `${st.italic ? 'italic ' : ''}${st.bold ? '700' : '400'} ${px}px ${FONTS[st.font] || FONTS.sans}`;
  ctx.save();
  ctx.font = font;
  const maxW = Math.max(px, (c.transform?.w ?? 0.86) * W);
  const lines = [];
  for (const para of String(c.text ?? '').split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (line && ctx.measureText(test.trimEnd()).width > maxW) { lines.push(line.trimEnd()); line = w.trimStart(); }
      else line = test;
    }
    lines.push(line.trimEnd());
  }
  const widths = lines.map(l => ctx.measureText(l).width);
  ctx.restore();
  const lineH = px * 1.22;
  const pad = st.bg ? px * 0.32 : 0;
  return { font, px, lines, widths, lineH, width: Math.min(maxW, Math.max(0, ...widths)), height: lines.length * lineH, pad, maxW };
}

/** Frame-pixel box of a text clip: {x, y, w, h} (w is the wrap width). */
export function textBox(ctx, c, W, H) {
  const L = layoutText(ctx, c, W, H);
  const cx = c.transform.x * W, cy = c.transform.y * H;
  return { x: cx - L.maxW / 2, y: cy - L.height / 2 - L.pad, w: L.maxW, h: L.height + L.pad * 2, L };
}

function drawText(ctx, c, W, H, alpha) {
  const st = c.style || {};
  const L = layoutText(ctx, c, W, H);
  const cx = c.transform.x * W, cy = c.transform.y * H;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (c.transform.rotation) ctx.rotate(c.transform.rotation * Math.PI / 180);
  ctx.font = L.font;
  ctx.textBaseline = 'middle';
  const align = st.align || 'center';
  ctx.textAlign = align;
  const top = -L.height / 2;
  const ax = align === 'left' ? -L.maxW / 2 : align === 'right' ? L.maxW / 2 : 0;
  L.lines.forEach((line, i) => {
    const y = top + L.lineH * (i + 0.5);
    if (st.bg && line) {
      const w = L.widths[i];
      const bx = align === 'left' ? ax : align === 'right' ? ax - w : -w / 2;
      ctx.fillStyle = st.bg;
      ctx.globalAlpha = alpha * (st.bgOpacity ?? 0.78);
      roundRect(ctx, bx - L.pad, y - L.lineH / 2 - (i === 0 ? L.pad * 0.6 : 0), w + L.pad * 2, L.lineH + (i === 0 ? L.pad * 0.6 : 0) + (i === L.lines.length - 1 ? L.pad * 0.6 : 0), L.px * 0.14);
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    if (st.outline) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, L.px * 0.12);
      ctx.strokeStyle = st.outlineColor || 'rgba(0,0,0,.85)';
      ctx.strokeText(line, ax, y);
    } else if (!st.bg) {
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = L.px * 0.12;
      ctx.shadowOffsetY = L.px * 0.03;
    }
    ctx.fillStyle = st.color || '#fff';
    ctx.fillText(line, ax, y);
    ctx.shadowColor = 'transparent';
  });
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}
