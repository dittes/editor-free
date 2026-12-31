// compose.js
// The compositor: puts screen and camera together. The live view, the player, the storyboard
// and every export call the same functions, so what you see is what you get.
// Sizes in a look are fractions of the frame's shorter side, positions fractions of the frame.

export const BACKGROUNDS = {
  dusk: ['#312e81', '#db2777'],
  ocean: ['#0c4a6e', '#22d3ee'],
  mint: ['#065f46', '#a7f3d0'],
  peach: ['#fb7185', '#fde68a'],
  lilac: ['#c4b5fd', '#fbcfe8'],
  graphite: ['#111827', '#4b5563'],
};
export const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 };
const even = n => Math.max(2, Math.round(n / 2) * 2);
const VOICE = { width: 1280, height: 720 };

/** The scene that is really drawn, given what was recorded. */
export function sceneOf(look, has) {
  if (!has.screen && !has.camera) return 'voice';
  if (!has.camera) return 'screen';
  if (!has.screen) return 'camera';
  return look.scene;
}

/** Frame size in pixels. dims = { screen: {width,height}, camera: {…} }; short limits the shorter side. */
export function frameSize(look, dims, short = null) {
  const scene = sceneOf(look, dims);
  const src = scene === 'voice' ? VOICE : scene === 'camera' ? dims.camera : dims.screen;
  let w = src.width || 1280, h = src.height || 720;
  const a = ASPECTS[look.aspect];
  if (a) {
    const s = Math.min(w, h);
    if (a >= 1) { h = s; w = s * a; } else { w = s; h = s / a; }
  }
  const limit = Math.min(short || 2160, 2160);
  const f = Math.min(1, limit / Math.min(w, h), 4096 / Math.max(w, h));
  return { width: even(w * f), height: even(h * f) };
}

const contain = (w, h, box) => {
  const s = Math.min(box.w / w, box.h / h);
  return { x: box.x + (box.w - w * s) / 2, y: box.y + (box.h - h * s) / 2, w: w * s, h: h * s };
};
/** Centre crop of a w×h picture to aspect a, as fractions. */
function cropTo(w, h, a) {
  const s = w / h;
  if (s > a) { const cw = a / s; return { x: (1 - cw) / 2, y: 0, w: cw, h: 1 }; }
  const ch = s / a;
  return { x: 0, y: (1 - ch) / 2, w: 1, h: ch };
}
const FULL = { x: 0, y: 0, w: 1, h: 1 };

/** Where each picture goes: [{ kind, x, y, w, h, crop, radius, mirror }] in pixels, bottom to top. */
export function layers(look, dims, W, H) {
  const scene = sceneOf(look, dims);
  if (scene === 'voice') return [];
  const m = Math.min(W, H);
  const framed = look.bg !== 'none';
  const pad = framed ? look.padding * m : 0;
  const radius = framed ? look.radius * m : 0;
  const inner = { x: pad, y: pad, w: W - 2 * pad, h: H - 2 * pad };
  const { screen, camera } = dims;
  const mirror = look.cam.mirror;
  if (scene === 'camera') {
    return [{ kind: 'camera', ...inner, crop: cropTo(camera.width, camera.height, inner.w / inner.h), radius, mirror }];
  }
  if (scene === 'screen') return [{ kind: 'screen', ...contain(screen.width, screen.height, inner), crop: FULL, radius }];
  if (scene === 'side') {
    const gap = Math.max(pad * 0.6, m * 0.015);
    let a, b;
    if (W > H) {
      const cw = inner.w * 0.26;
      a = { ...inner, w: inner.w - cw - gap };
      const s = contain(screen.width, screen.height, a);
      b = { x: inner.x + inner.w - cw, y: s.y, w: cw, h: s.h };
      a = s;
    } else {
      // Portrait and square: the screen on top, the camera fills the rest below
      const s = contain(screen.width, screen.height, { ...inner, h: inner.h * 0.62 });
      a = { ...s, y: inner.y };
      b = { x: inner.x, y: a.y + a.h + gap, w: inner.w, h: inner.h - a.h - gap };
    }
    return [
      { kind: 'screen', ...a, crop: FULL, radius },
      { kind: 'camera', ...b, crop: cropTo(camera.width, camera.height, b.w / b.h), radius, mirror },
    ];
  }
  const c = look.cam;
  const h = c.size * m, w = c.shape === 'wide' ? h * 16 / 9 : h;
  const x = Math.max(0, Math.min(W - w, c.x * W - w / 2)), y = Math.max(0, Math.min(H - h, c.y * H - h / 2));
  return [
    { kind: 'screen', ...contain(screen.width, screen.height, inner), crop: FULL, radius },
    { kind: 'camera', x, y, w, h, crop: cropTo(camera.width, camera.height, w / h), radius: c.shape === 'circle' ? h / 2 : h * 0.14, mirror },
  ];
}

function box(ctx, l) {
  ctx.beginPath();
  if (l.radius > 0.5 && ctx.roundRect) ctx.roundRect(l.x, l.y, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2));
  else ctx.rect(l.x, l.y, l.w, l.h);
}

export function fillBackground(ctx, bg, W, H) {
  const g = BACKGROUNDS[bg];
  if (g) {
    const lin = ctx.createLinearGradient(0, 0, W, H);
    lin.addColorStop(0, g[0]); lin.addColorStop(1, g[1]);
    ctx.fillStyle = lin;
  } else ctx.fillStyle = /^#/.test(bg) ? bg : '#000';
  ctx.fillRect(0, 0, W, H);
}

function shadow(ctx, l, m, strong, hollow = false) {
  ctx.save();
  if (hollow) {   // only around the picture, so nothing dark stays behind when it is moved later
    box(ctx, l);
    ctx.rect(-1e4, -1e4, 3e4, 3e4);
    ctx.clip('evenodd');
  }
  ctx.shadowColor = `rgba(0,0,0,${strong ? 0.45 : 0.35})`;
  ctx.shadowBlur = m * 0.035;
  ctx.shadowOffsetY = m * 0.01;
  ctx.fillStyle = '#000';
  box(ctx, l);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw one frame. frames = { screen, camera }: anything drawImage takes, or null while nothing has arrived.
 * wave = { data, perSecond, time } draws the sound of a voice-only recording.
 * zoom = { scale, x, y } enlarges the screen (the camera, if there is no screen); sub = { text, size, place } is a subtitle.
 * only = 'background' leaves the pictures out (used for the Video Studio project).
 */
export function drawFrame(ctx, look, dims, frames, W, H, { wave = null, zoom = null, sub = null, only = null, placeholder = null } = {}) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingQuality = 'high';
  const m = Math.min(W, H);
  const list = layers(look, dims, W, H);
  if (!list.length) { drawWave(ctx, look, wave, W, H); if (sub) drawSubtitle(ctx, sub, W, H); return; }
  fillBackground(ctx, look.bg, W, H);
  const zoomed = zoomLayer(list);
  for (const l of list) {
    const floating = l.kind === 'camera' && sceneOf(look, dims) === 'bubble';
    if (look.shadow && (look.bg !== 'none' || floating) && !(only && floating)) shadow(ctx, l, m, floating, !!only);
    if (only) continue;
    const img = frames[l.kind];
    ctx.save();
    box(ctx, l);
    ctx.clip();
    if (!img) { ctx.fillStyle = placeholder || '#18181b'; ctx.fillRect(l.x, l.y, l.w, l.h); ctx.restore(); continue; }
    const iw = img.videoWidth || img.displayWidth || img.width, ih = img.videoHeight || img.displayHeight || img.height;
    if (zoom && l === zoomed) {
      const f = zoomRect(zoom);
      ctx.translate(l.x, l.y); ctx.scale(1 / f.w, 1 / f.h); ctx.translate(-l.x - f.x * l.w, -l.y - f.y * l.h);
    }
    if (l.mirror) { ctx.translate(2 * l.x + l.w, 0); ctx.scale(-1, 1); }
    // A shared window can change its size while recording: keep its proportions inside its box
    const natural = l.crop === FULL ? contain(iw, ih, l) : l;
    if (l.crop === FULL && (Math.abs(natural.w - l.w) > 2 || Math.abs(natural.h - l.h) > 2)) { ctx.fillStyle = '#000'; ctx.fillRect(l.x, l.y, l.w, l.h); }
    const c = l.crop === FULL ? FULL : cropTo(iw, ih, l.w / l.h);
    ctx.drawImage(img, c.x * iw, c.y * ih, c.w * iw, c.h * ih, natural.x, natural.y, natural.w, natural.h);
    ctx.restore();
  }
  if (sub && !only) drawSubtitle(ctx, sub, W, H);
}

/** The picture that a zoom enlarges. */
export const zoomLayer = list => list.find(l => l.kind === 'screen') || list[0];
/** The part of the picture a zoom shows, as fractions. It never leaves the picture. */
export function zoomRect({ scale, x, y }) {
  const w = 1 / scale;
  return { x: Math.max(0, Math.min(1 - w, x - w / 2)), y: Math.max(0, Math.min(1 - w, y - w / 2)), w, h: w };
}

const SUB_SIZE = { small: 0.038, medium: 0.05, large: 0.068 };
/** How many characters of a subtitle fit into two lines. */
export function subtitleChars(size, W, H) { return Math.max(16, Math.floor(W * 0.84 / (SUB_SIZE[size] * Math.min(W, H) * 0.53)) * 2); }

function drawSubtitle(ctx, { text, size, place }, W, H) {
  const m = Math.min(W, H), px = SUB_SIZE[size] * m, max = W * 0.84;
  ctx.save();
  ctx.font = `600 ${px}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const lines = [];
  for (const row of text.trim().split('\n')) {
    // Languages without spaces are broken between characters
    const words = /\s/.test(row) || ctx.measureText(row).width <= max ? row.split(/(?<=\s)/) : [...row];
    let line = '';
    for (const w of words) { if (line && ctx.measureText((line + w).trimEnd()).width > max) { lines.push(line.trim()); line = w; } else line += w; }
    lines.push(line.trim());
  }
  // Two lines of about the same length read better than a full one and a single word
  if (lines.length === 2 && !text.includes('\n') && /\s/.test(text)) {
    const words = text.trim().split(/\s+/);
    let best = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), d = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
      if (d < best) { best = d; lines[0] = a; lines[1] = b; }
    }
  }
  const lh = px * 1.3, pad = px * 0.42, h = lines.length * lh + pad, w = Math.max(...lines.map(l => ctx.measureText(l).width)) + pad * 2.4;
  const y = place === 'top' ? m * 0.05 : H - m * 0.05 - h;
  ctx.fillStyle = 'rgba(12,12,16,.78)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect((W - w) / 2, y, w, h, px * 0.3); else ctx.rect((W - w) / 2, y, w, h);
  ctx.fill();
  ctx.fillStyle = '#fff';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y + pad / 2 + (i + 0.5) * lh + px * 0.04));
  ctx.restore();
}

function drawWave(ctx, look, wave, W, H) {
  fillBackground(ctx, look.bg === 'none' ? 'graphite' : look.bg, W, H);
  const n = 72, gap = W * 0.84 / n, x0 = W * 0.08;
  const level = i => {
    if (!wave?.data) return 0;
    const at = Math.round((wave.time + (i - n / 2) * 0.05) * wave.perSecond);
    let v = 0;
    for (let k = at; k < at + wave.perSecond * 0.05; k++) v = Math.max(v, wave.data[k] || 0);
    return v;
  };
  for (let i = 0; i < n; i++) {
    const h = Math.max(gap * 0.5, Math.min(1, Math.pow(level(i), 0.6)) * H * 0.55);
    ctx.fillStyle = i < n / 2 ? '#fff' : 'rgba(255,255,255,.45)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x0 + i * gap, (H - h) / 2, gap * 0.55, h, gap * 0.27); else ctx.rect(x0 + i * gap, (H - h) / 2, gap * 0.55, h);
    ctx.fill();
  }
}
