// render.js
// The compositor: draws the frame at time t of a VideoDoc onto a 2D canvas.
// The live preview and every export use this same function, so what you see
// is what you get. Frames of the sources come from a callback, because the
// preview reads them from <video> elements and the export from WebCodecs.

import { clipDur, fadeFactor } from './doc.js';
import { drawText, roundRect } from './titles.js';
import { drawBackdrop } from './backdrops.js';
import { compose, makeLayer } from './transitions.js';
import { applyEffects, hasFx } from './effects.js';
import { placed } from './path.js';

export { FONTS, layoutText, textBox, loadFonts } from './titles.js';
export { fadeFactor };

/** Slow movement inside a picture or video ("Ken Burns"). */
export const MOTIONS = [['', 'None'], ['in', 'Zoom in'], ['out', 'Zoom out'], ['left', 'Pan left'], ['right', 'Pan right'], ['up', 'Pan up'], ['down', 'Pan down']];

const supportsFilter = (() => {
  try { const c = document.createElement('canvas').getContext('2d'); c.filter = 'blur(1px)'; return c.filter === 'blur(1px)'; } catch { return false; }
})();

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
export function drawFrame(ctx, doc, t, W, H, getFrame, { skipId = null, hints = false } = {}) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = doc.settings.background || '#000';
  ctx.fillRect(0, 0, W, H);
  const hidden = new Set(doc.tracks.filter(tr => tr.hidden).map(tr => tr.id));
  for (const c of doc.clipsAt(t)) {
    if (hidden.has(c.trackId) || c.kind === 'audio') continue;
    if (c.kind === 'text') {
      const alpha = (c.transform?.opacity ?? 1) * fadeFactor(c, t);
      if (c.id !== skipId && alpha > 0.001) drawText(ctx, placed(c, t, W / H), W, H, alpha, t);
      continue;
    }
    const tr = c.transition ? doc.transitionInto(c) : null;
    if (tr && t < c.timelineStart + tr.dur) {
      const [a, b, mix] = layersFor(ctx, W, H);
      for (const [layer, clip] of [[a, tr.prev], [b, c]]) { layer.clearRect(0, 0, W, H); drawPicture(layer, doc, clip, t, W, H, getFrame, hints); }
      mix.clearRect(0, 0, W, H);
      compose(mix, tr, a.canvas, b.canvas, (t - c.timelineStart) / tr.dur, W, H);
      ctx.drawImage(mix.canvas, 0, 0);
    } else drawPicture(ctx, doc, c, t, W, H, getFrame, hints);
  }
  ctx.restore();
}

/** Three transparent full-frame layers for transitions, kept per canvas. */
const layerCache = new WeakMap();
function layersFor(ctx, W, H) {
  let set = layerCache.get(ctx);
  if (!set || set[0].canvas.width !== W || set[0].canvas.height !== H) layerCache.set(ctx, set = [0, 1, 2].map(() => makeLayer(W, H).getContext('2d')));
  return set;
}

/** One video, image or colour clip at time t (also a little past its end, during a transition). */
function drawPicture(ctx, doc, c, t, W, H, getFrame, hints) {
  const alpha = (c.transform?.opacity ?? 1) * fadeFactor(c, t);
  if (alpha <= 0.001) return;
  if (c.kind === 'color') {
    const at = placed(c, t, W / H);
    drawVisual(ctx, at, null, W, H, W, H, alpha, 0, t - c.timelineStart);
    if (hints && c.slot) drawSlotHint(ctx, at, W, H, alpha);
    return;
  }
  const f = getFrame(c, doc.sourceTime(c, t));
  if (!f) return;
  const img = f.img || f, iw = f.w || img.displayWidth || img.videoWidth || img.naturalWidth || img.width, ih = f.h || img.displayHeight || img.videoHeight || img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const moved = c.motion ? Math.max(0, Math.min(1, (t - c.timelineStart) / (clipDur(c) + doc.tailOf(c)))) : 0;
  drawVisual(ctx, placed(c, t, W / H), img, iw, ih, W, H, alpha, moved);
}

/** A picture sign on an empty template slot. Only the preview shows it, exports do not. */
function drawSlotHint(ctx, c, W, H, alpha) {
  // In the corner, where no template puts its texts; small slots (a logo) have it in the middle
  const tr = c.transform, side = Math.min(tr.w * W, tr.h * H), big = side > Math.min(W, H) * 0.5, s = side * (big ? 0.065 : 0.17);
  const x = big ? (tr.x + tr.w) * W - s * 2 : (tr.x + tr.w / 2) * W, y = big ? tr.y * H + s * 1.9 : (tr.y + tr.h / 2) * H;
  ctx.save();
  ctx.globalAlpha = alpha * 0.55;
  ctx.translate(x, y);
  ctx.strokeStyle = ctx.fillStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.09); ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeRect(-s, -s * 0.75, s * 2, s * 1.5);
  ctx.beginPath(); ctx.arc(-s * 0.45, -s * 0.25, s * 0.17, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-s * 0.8, s * 0.5); ctx.lineTo(-s * 0.1, -s * 0.1); ctx.lineTo(s * 0.2, s * 0.2); ctx.lineTo(s * 0.45, 0); ctx.lineTo(s * 0.8, s * 0.5); ctx.stroke();
  ctx.restore();
}

/** The part of the crop window that shows at progress p (0…1) of a slow movement. */
function motionCrop(cr, motion, p) {
  if (!motion) return cr;
  const Z = 0.86;   // the window at its smallest
  const k = motion === 'in' ? 1 - (1 - Z) * p : motion === 'out' ? Z + (1 - Z) * p : Z;
  const fx = motion === 'left' ? 1 - p : motion === 'right' ? p : 0.5, fy = motion === 'up' ? 1 - p : motion === 'down' ? p : 0.5;
  return { x: cr.x + cr.w * (1 - k) * fx, y: cr.y + cr.h * (1 - k) * fy, w: cr.w * k, h: cr.h * k };
}

/** The blurred background without canvas filters (Safari): made tiny and enlarged again, in two steps. */
let tiny = null;
function blurWithout(ctx, img, sx, sy, sw, sh, W, H, alpha) {
  tiny ||= [makeLayer(1, 1), makeLayer(1, 1)];
  const k = 26 / Math.min(W, H), [a, b] = tiny, w = Math.ceil(W * k), h = Math.ceil(H * k), scale = Math.max(w / sw, h / sh);
  a.width = w; a.height = h; b.width = w * 5; b.height = h * 5;
  const g = a.getContext('2d'), m = b.getContext('2d');
  g.imageSmoothingQuality = m.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, (w - sw * scale) / 2 - 0.5, (h - sh * scale) / 2 - 0.5, sw * scale + 1, sh * scale + 1);
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, w, h);
  m.drawImage(a, 0, 0, b.width, b.height);
  ctx.save();
  ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(b, 0, 0, W, H);
  ctx.restore();
}

function drawVisual(ctx, c, img, iw, ih, W, H, alpha, moved = 0, local = 0) {
  const cr = motionCrop(c.crop || { x: 0, y: 0, w: 1, h: 1 }, c.motion, moved);
  let sx = cr.x * iw, sy = cr.y * ih, sw = Math.max(1, cr.w * iw), sh = Math.max(1, cr.h * ih);
  let filter = colorFilter(c.color);
  if (img && (c.key || hasFx(c) || (filter !== 'none' && !supportsFilter))) {
    const done = applyEffects(img, sx, sy, sw, sh, c.transform.w * W, c.transform.h * H, c);
    if (done) { img = done; sx = sy = 0; sw = done.width; sh = done.height; filter = 'none'; }
  }
  if (c.blurBg && img && !supportsFilter) blurWithout(ctx, img, sx, sy, sw, sh, W, H, alpha);
  if (c.blurBg && img && supportsFilter) {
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
  if (img) ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  else {
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
    ctx.translate(-w / 2, -h / 2);
    drawBackdrop(ctx, c, w, h, local);
  }
  ctx.restore();
}
