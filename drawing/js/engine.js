// engine.js
// The brush engine. A stroke receives points (x, y, pressure, tilt), smooths them, walks along the
// curve and lays down dabs:
//   ink    crisp tapered outline, drawn as vector shapes
//   stamp  a brush tip repeated along the path (pencils, paint, airbrush, texture brushes)
//   pixel  hard square pixels without anti-aliasing
//   mix    wet paint and smudging: picks up the colours that are already on the layer
// Paint first collects in a stroke buffer, so the stroke opacity never builds up on itself.

import { makeCanvas, blit, clipped, union, clampRect, readPixels, cloneCanvas, hexToRgb, rgbToHex, rgbToHsv, hsvToRgb } from './canvas.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ─── Noise, grain and tips ────────────────────────────────────────────────────

/** Tileable fractal noise, values 0–1. */
function noise(size, cells, octaves, seed) {
  const out = new Float32Array(size * size);
  const rnd = rng(seed);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    if (n > size) break;
    const g = Float32Array.from({ length: n * n }, rnd);
    for (let y = 0; y < size; y++) {
      const fy = y / size * n, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = x / size * n, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const a = g[y0 % n * n + x0 % n], b = g[y0 % n * n + (x0 + 1) % n], c = g[(y0 + 1) % n * n + x0 % n], d = g[(y0 + 1) % n * n + (x0 + 1) % n];
        out[y * size + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.6;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function alphaCanvas(size, alpha) {
  const c = makeCanvas(size, size), x = c.getContext('2d'), d = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { d.data[i * 4 + 3] = clamp(alpha(i % size, Math.floor(i / size), i)) * 255; }
  x.putImageData(d, 0, 0);
  return c;
}

const cache = new Map();
const cached = (key, make) => { let v = cache.get(key); if (!v) cache.set(key, v = make()); return v; };

const step = (a, b, v) => { const u = clamp((v - a) / (b - a)); return u * u * (3 - 2 * u); };

/** Paper textures. The alpha says how much paint the paper refuses at that point. */
const GRAINS = {
  paper: () => { const n = noise(256, 128, 2, 7), m = noise(256, 40, 2, 8); return alphaCanvas(256, (x, y, i) => step(0.26, 0.86, n[i] * 0.72 + m[i] * 0.28)); },
  rough: () => { const n = noise(256, 100, 2, 21), m = noise(256, 36, 2, 22); return alphaCanvas(256, (x, y, i) => step(0.32, 0.72, n[i] * 0.62 + m[i] * 0.38)); },
  canvas: () => {   // threads going over and under each other
    const n = noise(256, 128, 2, 5);
    return alphaCanvas(256, (x, y, i) => {
      const over = ((x >> 2) + (y >> 2)) & 1, across = over ? y % 4 : x % 4, thread = Math.sin((across + 0.5) * Math.PI / 4);
      return clamp(0.85 - thread * 0.7 + (n[i] - 0.5) * 0.9);
    });
  },
  water: () => { const n = noise(256, 6, 5, 33); return alphaCanvas(256, (x, y, i) => step(0.32, 0.72, n[i]) * 0.8); },
};
export const grain = name => cached(`grain:${name}`, GRAINS[name] || GRAINS.paper);

const TIP = 256;
const disc = (x, y) => Math.hypot(x - TIP / 2 + 0.5, y - TIP / 2 + 0.5) / (TIP / 2);

function drawnTip(fn) { const c = makeCanvas(TIP, TIP), x = c.getContext('2d'); x.fillStyle = x.strokeStyle = '#000'; fn(x, rng(11)); return c; }

const TIPS = {
  // Soft tips get a little noise: dabs with very low flow would otherwise leave visible 8-bit steps
  round: hardness => { const rnd = rng(5), rough = 0.3 * (1 - hardness) ** 2; return alphaCanvas(TIP, (x, y) => { const d = disc(x, y), h = Math.min(0.97, hardness); if (d <= h) return 1; const u = (d - h) / (1 - h); return u >= 1 ? 0 : (0.5 + 0.5 * Math.cos(Math.PI * u)) * (1 - rough + 2 * rough * rnd()); }); },
  square: () => drawnTip(x => x.fillRect(8, 8, TIP - 16, TIP - 16)),
  pencil: () => { const n = noise(TIP, 24, 4, 3); return alphaCanvas(TIP, (x, y, i) => (1 - step(0.55, 1, disc(x, y))) * (0.45 + 0.9 * step(0.35, 0.65, n[i]))); },
  charcoal: () => { const n = noise(TIP, 14, 5, 9); return alphaCanvas(TIP, (x, y, i) => (1 - step(0.7, 1, disc(x, y) + (n[i] - 0.5) * 0.6)) * step(0.4, 0.6, n[i])); },
  bristle: () => drawnTip((x, r) => {
    for (let i = 0; i < 260; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 112, s = 2 + r() * 7;
      x.globalAlpha = 0.25 + r() * 0.75;
      x.beginPath(); x.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, s, 0, 7); x.fill();
    }
  }),
  comb: () => drawnTip((x, r) => {   // a row of bristles for flat brushes, across the stroke direction
    for (let i = 0; i < 46; i++) { x.globalAlpha = 0.2 + r() * 0.8; const y = 10 + i * 5.2; x.fillRect(70 + r() * 30, y, 90 + r() * 40, 2 + r() * 5); }
  }),
  splatter: () => drawnTip((x, r) => { for (let i = 0; i < 46; i++) { const a = r() * 6.283, d = Math.pow(r(), 0.8) * 112, s = 1.5 + Math.pow(r(), 3) * 24 * (1 - d / 150); x.beginPath(); x.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, s, 0, 7); x.fill(); } }),
  spray: () => drawnTip((x, r) => { for (let i = 0; i < 520; i++) { const a = r() * 6.283, d = (r() + r()) / 2 * 124; x.globalAlpha = 0.4 + r() * 0.6; x.beginPath(); x.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 0.8 + r() * 1.6, 0, 7); x.fill(); } }),
  sponge: () => { const n = noise(TIP, 10, 4, 17); return alphaCanvas(TIP, (x, y, i) => step(0.5, 0.56, n[i]) * (1 - step(0.75, 1, disc(x, y) + (n[i] - 0.5) * 0.5))); },
  cloud: () => { const n = noise(TIP, 5, 5, 25); return alphaCanvas(TIP, (x, y, i) => Math.pow(1 - step(0.1, 1, disc(x, y)), 1.2) * step(0.25, 0.75, n[i])); },
  leaf: () => drawnTip(x => { x.beginPath(); x.moveTo(20, 128); x.bezierCurveTo(70, 40, 180, 50, 236, 128); x.bezierCurveTo(180, 206, 70, 216, 20, 128); x.fill(); x.globalCompositeOperation = 'destination-out'; x.globalAlpha = 0.55; x.lineWidth = 5; x.beginPath(); x.moveTo(30, 128); x.lineTo(215, 128); for (let i = 0; i < 5; i++) { x.moveTo(60 + i * 30, 128); x.lineTo(88 + i * 30, 92); x.moveTo(60 + i * 30, 128); x.lineTo(88 + i * 30, 164); } x.stroke(); }),
  grass: () => drawnTip((x, r) => { for (let i = 0; i < 9; i++) { const bx = 40 + i * 20, lean = (r() - 0.5) * 90, top = 14 + r() * 80; x.beginPath(); x.moveTo(bx - 7, 246); x.quadraticCurveTo(bx - 4, 130, bx + lean, top); x.quadraticCurveTo(bx + 10, 140, bx + 7, 246); x.fill(); } }),
  star: () => drawnTip(x => { x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, d = i % 2 ? 26 : 122; x.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); } x.fill(); }),
};

const customTips = new Map();   // brush id -> canvas, made from the user's own pictures
export async function registerCustomTip(id, dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = makeCanvas(TIP, TIP);
  c.getContext('2d').drawImage(img, 0, 0, TIP, TIP);
  customTips.set(id, c);
}

/** Dark parts of a picture become the brush shape (its own transparency counts too). */
export function tipFromPicture(src) {
  const s = Math.min(TIP / src.width, TIP / src.height) * 0.98, w = src.width * s, h = src.height * s;
  const c = makeCanvas(TIP, TIP), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, (TIP - w) / 2, (TIP - h) / 2, w, h);
  const d = readPixels(c, { x: 0, y: 0, w: TIP, h: TIP });
  for (let i = 0; i < d.data.length; i += 4) {
    const lum = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) / 255;
    d.data[i + 3] *= 1 - lum;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 0;
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** The tip at 256, 128, 64 … 4 px, so small dabs stay smooth. */
function mips(b) {
  const key = b.tip === 'custom' ? `custom:${b.tipId}` : b.tip === 'round' ? `round:${Math.round(b.hardness * 40)}` : b.tip;
  return cached(`tip:${key}`, () => {
    const base = b.tip === 'custom' ? (customTips.get(b.tipId) || TIPS.round(0.9)) : b.tip === 'round' ? TIPS.round(Math.round(b.hardness * 40) / 40) : (TIPS[b.tip] || TIPS.square)();
    const list = [base];
    for (let s = TIP / 2; s >= 4; s /= 2) {
      const c = makeCanvas(s, s), x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(list.at(-1), 0, 0, s, s);
      list.push(c);
    }
    return list;
  });
}

function tint(tip, color) {
  const c = cloneCanvas(tip), x = c.getContext('2d');
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

// ─── Walking the path ─────────────────────────────────────────────────────────

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2, tilt: (a.tilt + b.tilt) / 2 });

class PathStroke {
  constructor(doc, layer, brush, { seed = 1 } = {}) {
    this.doc = doc; this.layer = layer; this.b = brush;
    this.mats = doc.symmetryMatrices?.() || [[1, 0, 0, 1, 0, 0]];
    this.seed = seed;
    this.bounds = null;       // everything touched so far
    this.dirty = null;        // touched since the last flush
    this.begin();
  }

  begin() {
    this.rnd = rng(this.seed);
    this.raw = [];            // points as they came in
    this.pts = [];            // smoothed points
    this.dabs = [];           // [x, y, pressure, direction, tilt] along the path
    this.pos = null; this.rest = 0; this.dir = null; this.length = 0;
  }

  /** pt: { x, y, p (0–1), tilt (0 upright – 1 flat), t (ms) } */
  add(pt) {
    pt = { tilt: 0, p: 1, t: 0, ...pt };
    const last = this.raw.at(-1);
    if (last) this.length += Math.hypot(pt.x - last.x, pt.y - last.y);
    this.raw.push(pt);
    const s = this.b.smoothing || 0, prev = this.pts.at(-1);
    let q = pt;
    if (s > 0 && prev) {
      const dt = clamp(pt.t - last.t || 8, 2, 40), k = 1 - Math.pow(s * 0.96, dt / 5);
      q = { x: prev.x + (pt.x - prev.x) * k, y: prev.y + (pt.y - prev.y) * k, p: prev.p + (pt.p - prev.p) * Math.max(k, 0.3), tilt: pt.tilt, t: pt.t };
    } else if (prev) q = { ...pt, p: prev.p + (pt.p - prev.p) * 0.6 };
    this.push(q);
  }

  push(q) {
    const n = this.pts.push(q);
    if (n === 2) this.line(this.pts[0], mid(this.pts[0], q));
    else if (n > 2) this.quad(mid(this.pts[n - 3], this.pts[n - 2]), this.pts[n - 2], mid(this.pts[n - 2], q));
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    const raw = this.raw.at(-1), last = this.pts.at(-1);
    if (!raw) return;
    // Let the smoothed line catch up with the pen
    if (Math.hypot(raw.x - last.x, raw.y - last.y) > 0.5) {
      for (const f of [0.35, 0.7, 1]) this.push({ ...raw, x: last.x + (raw.x - last.x) * f, y: last.y + (raw.y - last.y) * f, p: last.p });
    }
    const n = this.pts.length;
    if (n === 1) this.emit(this.pts[0].x, this.pts[0].y, this.pts[0].p, 0, this.pts[0].tilt);
    else this.line(mid(this.pts[n - 2], this.pts[n - 1]), this.pts[n - 1]);
  }

  /** Straight run of exact points, used for shapes. */
  polyline(points, p = 1) {
    for (let i = 1; i < points.length; i++) this.line({ ...points[i - 1], p, tilt: 0 }, { ...points[i], p, tilt: 0 });
  }

  quad(a, c, b) {
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
    const n = clamp(Math.ceil(len / 2.5), 1, 200);
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const u = i / n, v = 1 - u;
      const q = { x: v * v * a.x + 2 * v * u * c.x + u * u * b.x, y: v * v * a.y + 2 * v * u * c.y + u * u * b.y, p: v * v * a.p + 2 * v * u * c.p + u * u * b.p, tilt: a.tilt + (b.tilt - a.tilt) * u };
      this.line(prev, q);
      prev = q;
    }
  }

  line(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (!this.pos) { this.pos = a; this.rest = 0; }
    if (d < 1e-6) return;
    const dir = Math.atan2(dy, dx);
    this.dir = this.dir === null ? dir : this.dir + Math.atan2(Math.sin(dir - this.dir), Math.cos(dir - this.dir)) * 0.5;
    let at = this.rest;
    while (at <= d) {
      const u = at / d, p = a.p + (b.p - a.p) * u;
      this.emit(a.x + dx * u, a.y + dy * u, p, this.dir, a.tilt + (b.tilt - a.tilt) * u);
      at += this.gap(p);
    }
    this.rest = at - d;
  }

  size(p, tilt = 0) {
    const b = this.b, ps = b.pSize || 0;
    return Math.max(0.6, b.size * (1 - ps + ps * Math.max(b.minSize ?? 0.05, p)) * (1 + (b.tilt || 0) * tilt * 3));
  }

  gap(p) { return Math.max(this.b.engine === 'mix' ? 1 : 0.5, this.size(p) * (this.b.spacing || 0.1)); }

  emit(x, y, p, dir, tilt) { this.dabs.push([x, y, p, dir, tilt]); this.dab(x, y, p, dir, tilt); }

  touch(x, y, r) {
    const box = { x: x - r - 2, y: y - r - 2, w: 2 * r + 4, h: 2 * r + 4 };
    this.bounds = union(this.bounds, box);
    this.dirty = union(this.dirty, box);
  }

  takeDirty() { const d = clampRect(this.dirty, this.doc.w, this.doc.h); this.dirty = null; return d; }
}

// ─── Ink, stamp and pixel strokes ─────────────────────────────────────────────

export class Stroke extends PathStroke {
  constructor(doc, layer, brush, opts = {}) {
    super(doc, layer, brush, opts);
    this.erase = !!opts.erase;
    this.simulated = !!opts.simulated;     // no real pen pressure: ink gets tapered ends when the stroke is done
    this.color = this.erase ? '#000000' : opts.color || '#000000';
    this.buf = doc.scratch('stroke');
    this.ctx = this.buf.getContext('2d');
    this.second = brush.grain || brush.wetEdge ? doc.scratch('stroke2') : null;
    this.ctx2 = this.second?.getContext('2d');
    this.tints = new Map();
    this.colors = this.variants();
    this.live = true;
  }

  begin() { super.begin(); this.segs = []; this.last = null; this.lastPixel = null; this.pathBreak = true; }

  variants() {
    const j = this.b.colorJitter || 0;
    if (!j || this.erase) return [this.color];
    const r = rng(5), [h, s, v] = rgbToHsv(...hexToRgb(this.color));
    return Array.from({ length: 9 }, (_, i) => (i ? rgbToHex(...hsvToRgb((h + (r() - 0.5) * 70 * j + 360) % 360, clamp(s + (r() - 0.5) * 0.5 * j), clamp(v + (r() - 0.5) * 0.7 * j))) : this.color));
  }

  tinted(size, k) {
    const list = mips(this.b);
    let lv = 0;
    while (lv < list.length - 1 && list[lv].width / 2 >= size) lv++;
    const key = lv * 16 + k;
    let c = this.tints.get(key);
    if (!c) this.tints.set(key, c = tint(list[lv], this.colors[k]));
    return c;
  }

  dab(x, y, p, dir, tilt) {
    const b = this.b;
    if (b.engine === 'ink') {
      const r = this.size(p, tilt) / 2;
      if (this.last && !this.pathBreak) this.segs.push([this.last[0], this.last[1], this.last[2], x, y, r]); else this.segs.push([x, y, r, x, y, r]);
      this.pathBreak = false;
      this.last = [x, y, r];
      for (const m of this.mats) this.touch(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], r + 1);
      return;
    }
    if (b.engine === 'pixel') return this.pixelTo(x, y, p);
    const rnd = this.rnd, count = b.count || 1;
    for (let c = 0; c < count; c++) {
      let d = this.size(p, tilt);
      if (b.sizeJitter) d *= 1 - rnd() * b.sizeJitter;
      let px = x, py = y;
      if (b.scatter) { const a = rnd() * 6.283, s = Math.sqrt(rnd()) * b.scatter * b.size; px += Math.cos(a) * s; py += Math.sin(a) * s; }
      let ang = (b.angle || 0) * Math.PI / 180 + (b.angleMode === 'follow' ? dir || 0 : b.angleMode === 'random' ? rnd() * 6.283 : 0);
      if (b.angleJitter) ang += (rnd() - 0.5) * 6.283 * b.angleJitter;
      const po = b.pOpacity || 0;
      let a = (b.flow ?? 1) * (1 - po + po * p) * (1 - (b.tilt || 0) * tilt * 0.6);
      if (b.opJitter) a *= 1 - rnd() * b.opJitter;
      if (a < 0.004) continue;
      const k = this.colors.length > 1 ? 1 + Math.floor(rnd() * (this.colors.length - 1)) : 0;
      const img = this.tinted(d, k), h = d * (b.roundness || 1);
      for (const m of this.mats) {
        this.touch(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5], d * 0.71);
        this.stampOn(this.ctx, m, px, py, ang, img, d, h, a);
        if (b.grain) { const press = a * clamp((p - 0.45) * 1.5) * 0.7; if (press > 0.01) this.stampOn(this.ctx2, m, px, py, ang, img, d, h, press); }
        else if (b.wetEdge) { const rim = Math.max(1.5, d * 0.07); if (d > rim * 2) this.stampOn(this.ctx2, m, px, py, ang, img, d - rim * 2, h - rim * 2, Math.min(1, a * 1.5)); }
      }
    }
  }

  stampOn(ctx, m, x, y, ang, img, w, h, a) {
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.translate(x, y);
    if (ang) ctx.rotate(ang);
    ctx.globalAlpha = a;
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }

  pixelTo(x, y, p) {
    const s = Math.max(1, Math.round(this.size(p)));
    const X = Math.floor(x), Y = Math.floor(y);
    let [cx, cy] = this.lastPixel || [X, Y];
    const dx = Math.abs(X - cx), dy = -Math.abs(Y - cy), sx = cx < X ? 1 : -1, sy = cy < Y ? 1 : -1;
    let err = dx + dy;
    const ctx = this.ctx, o = Math.floor(s / 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.color;
    for (;;) {
      for (const m of this.mats) {
        const u = Math.floor(m[0] * (cx + 0.5) + m[2] * (cy + 0.5) + m[4]), v = Math.floor(m[1] * (cx + 0.5) + m[3] * (cy + 0.5) + m[5]);
        ctx.fillRect(u - o, v - o, s, s);
        this.touch(u, v, s);
      }
      if (cx === X && cy === Y) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; cx += sx; }
      if (e2 <= dx) { err += dx; cy += sy; }
    }
    this.lastPixel = [X, Y];
  }

  /** Lay a filled shape into the stroke (closed list of points). */
  fillShape(path, box) {
    for (const m of this.mats) {
      this.ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      this.ctx.globalAlpha = 1;
      this.ctx.fillStyle = this.color;
      this.ctx.fill(path);
      for (const [x, y] of [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]) this.touch(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], 1);
    }
  }

  /** Draw what is waiting. Returns the rectangle that needs repainting. */
  flush() {
    if (this.segs.length) {
      const ctx = this.ctx;
      ctx.globalAlpha = 1;
      ctx.fillStyle = this.color;
      for (const m of this.mats) {
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.beginPath();
        for (const [x0, y0, r0, x1, y1, r1] of this.segs) {
          const d = Math.hypot(x1 - x0, y1 - y0);
          if (d <= Math.abs(r0 - r1) + 1e-3) { const big = r0 > r1; const x = big ? x0 : x1, y = big ? y0 : y1, r = Math.max(r0, r1); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); continue; }
          const a = Math.atan2(y1 - y0, x1 - x0), c = Math.acos((r0 - r1) / d);
          ctx.moveTo(x0 + Math.cos(a + c) * r0, y0 + Math.sin(a + c) * r0);
          ctx.arc(x0, y0, r0, a + c, a - c + 6.28318);
          ctx.arc(x1, y1, r1, a - c, a + c);
          ctx.closePath();
        }
        ctx.fill();
      }
      this.segs = [];
    }
    return this.takeDirty();
  }

  clearBuffers() {
    const r = clampRect(this.bounds, this.doc.w, this.doc.h);
    for (const c of [this.ctx, this.ctx2]) {
      if (!c) continue;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      if (r) c.clearRect(r.x, r.y, r.w, r.h);
    }
  }

  /** Forget what was drawn, keep the area marked for repainting. */
  reset() {
    const old = this.bounds;
    this.clearBuffers();
    this.begin();
    this.ended = false;
    this.bounds = null;
    this.dirty = old;
    this.prevBounds = union(this.prevBounds, old);
  }

  /** With a mouse or finger, ink strokes get tapered ends once their length is known. */
  finish() {
    this.end();
    const b = this.b;
    if (b.taper && this.simulated && b.engine === 'ink' && this.dabs.length > 6 && !this.noTaper) {
      const dabs = this.dabs, len = [0];
      for (let i = 1; i < dabs.length; i++) len.push(len[i - 1] + Math.hypot(dabs[i][0] - dabs[i - 1][0], dabs[i][1] - dabs[i - 1][1]));
      const total = len.at(-1), t = Math.min(total * 0.35, b.size * 5 * b.taper + 6);
      this.reset();
      this.ended = true;
      dabs.forEach(([x, y, p, d, tl], i) => this.emit(x, y, p * Math.sqrt(clamp(Math.min(len[i], total - len[i]) / t, 0.02)), d, tl));
    }
    return this.flush();
  }

  /** Paint the stroke onto ctx, which already shows the layer. */
  draw(ctx, r) {
    const b = this.b, tmp = this.doc.scratch('tmp'), x = tmp.getContext('2d'), sel = this.doc.selection;
    clipped(x, r, () => {
      x.clearRect(r.x, r.y, r.w, r.h);
      blit(x, this.buf, r);
      if (b.grain) {
        x.globalCompositeOperation = 'destination-out';
        x.globalAlpha = b.grainAmt ?? 0.8;
        const pat = this.pattern ||= x.createPattern(grain(b.grain), 'repeat');
        pat.setTransform?.(new DOMMatrix().scale(b.grainScale || 1));
        x.fillStyle = pat;
        x.fillRect(r.x, r.y, r.w, r.h);
        x.globalCompositeOperation = 'source-over';
        x.globalAlpha = 1;
        blit(x, this.second, r);
      } else if (b.wetEdge) {
        x.globalCompositeOperation = 'destination-out';
        x.globalAlpha = b.wetEdge;
        blit(x, this.second, r);
        const pat = this.pattern ||= x.createPattern(grain('water'), 'repeat');
        x.globalAlpha = 0.45;
        x.fillStyle = pat;
        x.fillRect(r.x, r.y, r.w, r.h);
        x.globalAlpha = 1;
      }
      if (sel) { x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1; blit(x, sel.mask, r); }
    });
    ctx.globalAlpha = b.opacity ?? 1;
    ctx.globalCompositeOperation = this.erase ? 'destination-out' : this.layer?.alphaLock ? 'source-atop' : b.blend || 'source-over';
    if (!(this.erase && this.layer?.alphaLock)) blit(ctx, tmp, r);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  area() { return clampRect(this.bounds, this.doc.w, this.doc.h); }
  dispose() { this.clearBuffers(); }
}

// ─── Wet mixing and smudging ──────────────────────────────────────────────────

const TILE = 256;

export class MixStroke extends PathStroke {
  constructor(doc, layer, brush, opts = {}) {
    super(doc, layer, brush, opts);
    this.before = cloneCanvas(layer.canvas);
    this.target = layer.canvas.getContext('2d');
    this.paint = opts.smudge ? null : hexToRgb(opts.color || '#000000');
    this.w = doc.w; this.h = doc.h;
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
    this.tw = Math.ceil(this.w / TILE);
    this.loaded = new Uint8Array(this.tw * Math.ceil(this.h / TILE));
    this.sel = doc.selection ? new Uint8Array(this.w * this.h) : null;
    this.carry = this.mats.map(() => null);
    this.masks = new Map();
    this.R = Math.ceil(brush.size / 2) + 1;
    this.live = false;
  }

  load(x0, y0, x1, y1) {
    for (let ty = y0 >> 8; ty <= (y1 - 1) >> 8; ty++) for (let tx = x0 >> 8; tx <= (x1 - 1) >> 8; tx++) {
      const k = ty * this.tw + tx;
      if (this.loaded[k]) continue;
      this.loaded[k] = 1;
      const r = { x: tx * TILE, y: ty * TILE, w: Math.min(TILE, this.w - tx * TILE), h: Math.min(TILE, this.h - ty * TILE) };
      const d = readPixels(this.before, r).data, s = this.sel && readPixels(this.doc.selection.mask, r).data;
      for (let y = 0; y < r.h; y++) {
        this.px.set(d.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * this.w + r.x) * 4);
        if (s) for (let x = 0; x < r.w; x++) this.sel[(r.y + y) * this.w + r.x + x] = s[(y * r.w + x) * 4 + 3];
      }
    }
  }

  mask(r) {
    let m = this.masks.get(r);
    if (m) return m;
    const n = 2 * r + 1, tip = mips(this.b).find((c, i, all) => c.width <= n * 1.5 || i === all.length - 1);
    const c = makeCanvas(n, n), x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(tip, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data;
    m = new Float32Array(n * n);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
    this.masks.set(r, m);
    return m;
  }

  dab(x, y, p) {
    this.mats.forEach((m, k) => this.dabAt(k, Math.round(m[0] * x + m[2] * y + m[4]), Math.round(m[1] * x + m[3] * y + m[5]), p));
  }

  dabAt(k, cx, cy, p) {
    const { px, w, h, sel, paint, b } = this, R = this.R, N = 2 * R + 1;
    const r = Math.min(R, Math.max(1, Math.round(this.size(p) / 2))), n = 2 * r + 1, mask = this.mask(r);
    const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r), x1 = Math.min(w, cx + r + 1), y1 = Math.min(h, cy + r + 1);
    if (x1 <= x0 || y1 <= y0) return;
    this.load(x0, y0, x1, y1);
    let carry = this.carry[k];
    const first = !carry;
    if (first) {
      carry = this.carry[k] = new Float32Array(N * N * 4);
      if (paint) for (let i = 0; i < carry.length; i += 4) { carry[i] = paint[0]; carry[i + 1] = paint[1]; carry[i + 2] = paint[2]; carry[i + 3] = 255; }
    }
    const po = b.pOpacity || 0, strength = (paint ? b.flow ?? 0.8 : 1) * (b.opacity ?? 1) * (1 - po + po * p);
    const pick = paint ? (b.mix ?? 0.3) * 0.35 : 0.25, reload = paint ? 0.05 * (1 - (b.mix ?? 0.3) * 0.8) : 0;
    const lock = this.layer.alphaLock, rnd = Math.random;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const mk = mask[(y - cy + r) * n + x - cx + r];
      if (mk < 0.004) continue;
      const i = (y * w + x) * 4, c = ((y - cy + R) * N + x - cx + R) * 4;
      const a = px[i + 3], f = a / 255, dr = px[i] * f, dg = px[i + 1] * f, db = px[i + 2] * f;
      if (first && !paint) { carry[c] = dr; carry[c + 1] = dg; carry[c + 2] = db; carry[c + 3] = a; continue; }
      let m = mk * strength;
      if (sel) m *= sel[y * w + x] / 255;
      if (m > 0) {
        const cr = carry[c], cg = carry[c + 1], cb = carry[c + 2], ca = carry[c + 3];
        const na = a + (ca - a) * m;
        if (na < 0.5) { if (!lock) px[i + 3] = 0; }
        else if (!lock || a > 0) {
          const q = 255 / na, o = rnd() - 0.5;
          px[i] = (dr + (cr - dr) * m) * q + o; px[i + 1] = (dg + (cg - dg) * m) * q + o; px[i + 2] = (db + (cb - db) * m) * q + o;
          if (!lock) px[i + 3] = na + rnd() - 0.5;
        }
      }
      // An empty canvas has no paint to pick up
      const pk = paint ? pick * f : pick;
      carry[c] += (dr - carry[c]) * pk; carry[c + 1] += (dg - carry[c + 1]) * pk; carry[c + 2] += (db - carry[c + 2]) * pk; carry[c + 3] += (a - carry[c + 3]) * pk;
      if (paint) { carry[c] += (paint[0] - carry[c]) * reload; carry[c + 1] += (paint[1] - carry[c + 1]) * reload; carry[c + 2] += (paint[2] - carry[c + 2]) * reload; carry[c + 3] += (255 - carry[c + 3]) * reload; }
    }
    this.touch(cx, cy, r);
  }

  flush() {
    const r = this.takeDirty();
    if (!r) return null;
    this.load(r.x, r.y, r.x + r.w, r.y + r.h);
    const img = new ImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++) { const s = ((r.y + y) * this.w + r.x) * 4; img.data.set(this.px.subarray(s, s + r.w * 4), y * r.w * 4); }
    this.target.putImageData(img, r.x, r.y);
    return r;
  }

  finish() { this.end(); return this.flush(); }
  area() { return clampRect(this.bounds, this.doc.w, this.doc.h); }
  /** Put the layer back the way it was. */
  revert() {
    const r = this.area();
    if (r) { this.target.clearRect(r.x, r.y, r.w, r.h); blit(this.target, this.before, r); }
    return r;
  }
  dispose() { this.px = this.before = null; }
}

export function makeStroke(doc, layer, brush, opts) {
  return brush.engine === 'mix' && !opts.erase ? new MixStroke(doc, layer, brush, opts) : new Stroke(doc, layer, brush.engine === 'mix' ? { ...brush, engine: 'stamp' } : brush, opts);
}

/** A stand-in document for brush previews. */
export function previewDoc(w, h) {
  const store = {};
  return { w, h, selection: null, scratch(n) { return (store[n] ||= makeCanvas(w, h)); } };
}
