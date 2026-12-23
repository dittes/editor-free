// mockup.js
// Puts the logo on photo-like product scenes. The scenes in ../mockups/ were
// rendered once in 3D with plain white products (see _src/mockups). Each one
// brings the light on the product, its reflections, a mask of what can be
// coloured and a map that says which point of the print area each pixel shows.
// From these the picture is computed here, in linear light:
//   pixel = reflection + light × colour of the product, or of the logo on it

import { fflate, once } from './lib.js';
import { sceneSVG } from './render.js';
import { prepare, svgToImage } from './ops.js';

const ROOT = new URL('../mockups', import.meta.url).href;
export const FULL = { width: 2000, height: 1500 };
const STEP = 8, SCALE = 12000, NONE = -32768;

/**
 * zones: colours that can be changed (0 = red, 1 = green, 2 = blue channel of the mask). color: '#hex', or
 *   'brand' for the main colour of the logo.
 * areas: places for the logo. aspect: width / height of the print area; size: share of it the logo fills at 100 %;
 *   round: measure the logo by its diagonal so it fits a circle; raise: thickness of raised lettering.
 */
export const SCENES = [
  { id: 'cards', name: 'Business cards',
    zones: [{ ch: 0, label: 'Front colour', color: '#ffffff' }, { ch: 1, label: 'Back colour', color: 'brand' }, { ch: 2, label: 'Table colour', color: '#d8d3ca' }],
    areas: [{ label: 'Front', zone: 0, aspect: 85 / 55, size: 0.7 }, { label: 'Back', zone: 1, aspect: 85 / 55, size: 0.62 }] },
  { id: 'shirt', name: 'T-shirt',
    zones: [{ ch: 0, label: 'Shirt colour', color: '#2b2f36' }, { ch: 2, label: 'Background colour', color: '#cfc9bf' }],
    areas: [{ label: 'Shirt', zone: 0, aspect: 0.31 / 0.355, size: 0.72, y: 0.62, spots: [['Chest', 0.5, 0.62, 1], ['Left chest', 0.8, 0.8, 0.32], ['Large', 0.5, 0.5, 1.3]] }] },
  { id: 'sign', name: 'Shop sign',
    zones: [{ ch: 0, label: 'Sign colour', color: '#ffffff' }, { ch: 2, label: 'Wall colour', color: '#b9a898' }],
    areas: [{ label: 'Sign', zone: 0, aspect: 1, size: 0.78, round: true }] },
  { id: 'wall', name: 'Office wall',
    zones: [{ ch: 2, label: 'Wall colour', color: '#e9e5dd' }],
    areas: [{ label: 'Wall', zone: 0, aspect: 26 / 11, size: 0.78, raise: 0.009 }] },
  { id: 'mug', name: 'Mug',
    zones: [{ ch: 0, label: 'Mug colour', color: '#ffffff' }, { ch: 2, label: 'Background colour', color: 'tint' }],
    areas: [{ label: 'Mug', zone: 0, aspect: (0.41 * 124 * Math.PI / 180) / 0.74, size: 0.72 }] },
  { id: 'tote', name: 'Tote bag',
    zones: [{ ch: 0, label: 'Bag colour', color: '#efe6d3' }, { ch: 2, label: 'Wall colour', color: '#c4cbc8' }],
    areas: [{ label: 'Bag', zone: 0, aspect: 1, size: 0.74 }] },
  { id: 'carton', name: 'Shipping box',
    zones: [{ ch: 0, label: 'Box colour', color: '#c99f72' }, { ch: 2, label: 'Table colour', color: '#e6e1d8' }],
    areas: [{ label: 'Top', zone: 0, aspect: 3.1 / 2.3, size: 0.56 }, { label: 'Front side', zone: 0, aspect: 3.0 / 0.9, size: 0.6 }] },
  { id: 'notebook', name: 'Notebook',
    zones: [{ ch: 0, label: 'Cover colour', color: 'brand' }, { ch: 1, label: 'Band and pencil', color: '#23262b' }, { ch: 2, label: 'Table colour', color: '#ddd8cf' }],
    areas: [{ label: 'Cover', zone: 0, aspect: 1.45 / 2.1, size: 0.6, x: 0.44, y: 0.55 }] },
];

// ─── Colour helpers ───────────────────────────────────────────────────────────

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const OUT_N = 8192;
const OUT = Float32Array.from({ length: OUT_N + 1 }, (_, i) => { const x = i / OUT_N; return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); });
const hexLin = hex => { const n = parseInt(hex.slice(1), 16); return [LIN[(n >> 16) & 255], LIN[(n >> 8) & 255], LIN[n & 255]]; };
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The logo's main colour (its most used one that is neither nearly white nor grey), and a pale tint of it. */
export function brandColors(colors) {
  const info = colors.map(hex => { const n = parseInt(hex.slice(1), 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; const max = Math.max(...rgb), min = Math.min(...rgb); return { hex, rgb, sat: max ? (max - min) / max : 0, max }; });
  const main = info.find(c => c.sat > 0.35 && c.max > 60) || info.find(c => c.max < 200) || { hex: '#23262b', rgb: [35, 38, 43] };
  const tint = '#' + main.rgb.map(v => Math.round(v * 0.22 + 236 * 0.78).toString(16).padStart(2, '0')).join('');
  return { brand: main.hex, tint };
}

/** Starting settings of a scene for a logo with these colours. */
export function defaults(scene, colors, hasBackground) {
  const pal = brandColors(colors);
  return {
    zones: scene.zones.map(z => (z.color === 'brand' ? pal.brand : z.color === 'tint' ? pal.tint : z.color)),
    areas: scene.areas.map(a => ({ x: a.x ?? 0.5, y: a.y ?? 0.5, scale: 1, ink: 'auto', background: false })),
    raised: true, hasBackground,
  };
}

// ─── Loading ──────────────────────────────────────────────────────────────────

const grids = once(async () => (await get(`${ROOT}/grids.json`)).json());
async function get(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r; }

async function picture(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function pixels(img, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

const files = new Map();
function sceneFiles(id) {
  if (!files.has(id)) {
    const p = (async () => {
      const [info, light, gloss, mask, bin, { unzlibSync }] = await Promise.all([grids(), picture(`${ROOT}/${id}/light.webp`), picture(`${ROOT}/${id}/gloss.webp`), picture(`${ROOT}/${id}/mask.webp`), get(`${ROOT}/${id}/print.bin`).then(r => r.arrayBuffer()), fflate()]);
      const raw = unzlibSync(new Uint8Array(bin));
      const n = raw.length / 2;
      const v = new Int16Array(n);
      for (let i = 0; i < n; i++) v[i] = raw[i] | (raw[i + n] << 8);
      let at = 0;
      const areas = info[id].areas.map(a => {
        const size = a.w * a.h;
        const read = () => {
          const out = new Float32Array(size);
          for (let y = 0; y < a.h; y++) for (let x = 0, s = 0; x < a.w; x++) { s = (s + v[at++]) << 16 >> 16; out[y * a.w + x] = s === NONE ? NaN : s / SCALE; }
          return out;
        };
        return { ...a, u: read(), v: read() };
      });
      return { light, gloss, mask, areas, gain: info[id].gain };
    })();
    p.catch(() => files.delete(id));
    files.set(id, p);
  }
  return files.get(id);
}

/** A scene's pictures at the given width, ready for compose(). */
export async function loadScene(scene, width) {
  const f = await sceneFiles(scene.id);
  const w = width, h = Math.round(width * FULL.height / FULL.width);
  return { scene, w, h, light: pixels(f.light, w, h), gloss: pixels(f.gloss, w, h), mask: pixels(f.mask, w, h), areas: f.areas, gain: f.gain };
}

// ─── The logo as a texture ────────────────────────────────────────────────────

/** Draw the logo once in good size and find the part that is not empty. */
export async function logoArt(doc, { background = false } = {}) {
  await prepare(doc);
  const { width: W, height: H } = doc.artboard;
  const k = 1600 / Math.max(W, H);
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const { svg } = sceneSVG(doc, { width: w, height: h, background });
  const img = await svgToImage(svg);
  const px = pixels(img, w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  return { img, x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h, aspect: (x1 - x0 + 1) / (y1 - y0 + 1), iw: w, ih: h };
}

function drawArt(art, tw, th, pad) {
  const c = document.createElement('canvas');
  c.width = tw + 2 * pad; c.height = th + 2 * pad;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(art.img, art.x * art.iw, art.y * art.ih, art.w * art.iw, art.h * art.ih, pad, pad, tw, th);
  return { c, g };
}

/**
 * How much of the logo would melt into this colour? Walks in from every empty spot through everything that is
 * hard to tell from the background. White lettering inside a solid badge is not reached and does not count.
 * Pale decoration that is hardly visible on white paper either counts little, unless nothing else remains.
 */
function lostShare(art, bg) {
  const s = 120, w = art.aspect >= 1 ? s : Math.max(4, Math.round(s * art.aspect)), h = art.aspect >= 1 ? Math.max(4, Math.round(s / art.aspect)) : s;
  const { c, g } = drawArt(art, w, h, 1);
  const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data;
  const kind = new Uint8Array(W * H);          // 0 empty, 1 hard to see, 2 clear
  const weight = new Float32Array(W * H);
  let ink = 0;
  const bl = lum(bg);
  for (let i = 0; i < W * H; i++) {
    if (d[i * 4 + 3] < 128) continue;
    ink++;
    const col = [LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]];
    const away = Math.abs(Math.cbrt(col[0]) - Math.cbrt(bg[0])) + Math.abs(Math.cbrt(col[1]) - Math.cbrt(bg[1])) + Math.abs(Math.cbrt(col[2]) - Math.cbrt(bg[2]));
    kind[i] = contrast(lum(col), bl) < 1.35 || (contrast(lum(col), bl) < 2.2 && away < 0.95) ? 1 : 2;
    weight[i] = Math.min(1, (contrast(lum(col), 1) - 1) / 2);
  }
  let lost = 0, gone = 0;
  const seen = new Uint8Array(W * H), stack = [];
  for (let i = 0; i < W * H; i++) if (!kind[i]) { seen[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % W, y = (i - x) / W;
    if (kind[i] === 1) { lost += weight[i]; gone++; }
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const j = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[j] || kind[j] === 2) continue;
      seen[j] = 1; stack.push(j);
    }
  }
  return !ink ? 0 : gone > ink * 0.8 ? 1 : lost / ink;
}

/** 'color', 'black' or 'white': what reads best on a product of this colour. */
export function pickInk(art, hex) {
  const bg = hexLin(hex);
  if (lostShare(art, bg) < 0.06) return 'color';
  return contrast(lum(bg), 1) >= contrast(lum(bg), 0) * 0.5 ? 'white' : 'black';
}

// One colour: near-white parts of a coloured logo become holes, so lettering inside a badge stays readable.
function flatten(d, ink) {
  let all = 0, dark = 0;
  const keep = (r, g, b) => { const m = Math.min(r, g, b); return m <= 165 ? 1 : m >= 225 ? 0 : (225 - m) / 60; };
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a) { all += a; dark += a * keep(d[i], d[i + 1], d[i + 2]); } }
  const holes = dark > all * 0.12;
  const v = ink === 'white' ? 255 : 18;
  for (let i = 0; i < d.length; i += 4) {
    if (holes && d[i + 3]) d[i + 3] *= keep(d[i], d[i + 1], d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/** Logo picture for one print area: { data (RGBA), shadow, w, h } plus where it sits in the area. */
function texture(art, def, set, ink, raised, density) {
  const D = 1;                                         // height of the print area = 1, width = aspect
  const share = def.size * set.scale;
  const k = def.round ? share * D / Math.hypot(art.aspect, 1) : Math.min((def.aspect * share) / art.aspect, D * share);
  const lh = k, lw = k * art.aspect;                   // size of the logo in area heights
  const px = Math.min(2200, density * 1.6);
  const tw = Math.max(2, Math.min(2600, Math.round(lw * px))), th = Math.max(2, Math.min(2600, Math.round(lh * px)));
  const depth = raised ? def.raise * th / lh : 0;
  const pad = 2 + Math.ceil(depth * 4);
  const { c, g } = drawArt(art, tw, th, pad);
  const W = c.width, H = c.height;
  if (ink !== 'color') { const im = g.getImageData(0, 0, W, H); flatten(im.data, ink); g.putImageData(im, 0, 0); }
  let shadow = null;
  if (raised) {
    const face = document.createElement('canvas'); face.width = W; face.height = H;
    face.getContext('2d').drawImage(c, 0, 0);
    // the sides of the letters: the same shape, darker, pushed out step by step from the wall
    const side = document.createElement('canvas'); side.width = W; side.height = H;
    const sg = side.getContext('2d');
    sg.drawImage(c, 0, 0);
    sg.globalCompositeOperation = 'source-atop';
    sg.fillStyle = 'rgba(112,109,104,.55)';
    sg.fillRect(0, 0, W, H);
    g.clearRect(0, 0, W, H);
    const n = Math.max(2, Math.ceil(depth));
    for (let i = 0; i < n; i++) g.drawImage(side, 0.25 * depth * (i / n), -0.7 * depth * (i / n));
    g.drawImage(face, 0.25 * depth, -0.7 * depth);
    // shadow on the wall: soft contact shadow plus one that follows the sun
    const sh = document.createElement('canvas'); sh.width = W; sh.height = H;
    const hg = sh.getContext('2d', { willReadFrequently: true });
    const black = document.createElement('canvas'); black.width = W; black.height = H;
    const bg = black.getContext('2d');
    bg.drawImage(face, 0, 0); bg.globalCompositeOperation = 'source-in'; bg.fillRect(0, 0, W, H);
    const soft = (blur, dx, dy, a) => { hg.globalAlpha = a; blurDraw(hg, black, blur, dx, dy); hg.globalAlpha = 1; };
    soft(depth * 0.9, depth * 0.6, depth * 0.7, 0.45);
    soft(depth * 0.18, depth * 1.2, depth * 0.55, 0.5);
    shadow = hg.getImageData(0, 0, W, H).data;
  }
  return { data: g.getImageData(0, 0, W, H).data, shadow, w: W, h: H, sx: tw / lw, sy: th / lh, lw, lh };
}

/** Draw src blurred. Safari's canvas has no filter, so the blur is made of shrinking and enlarging. */
function blurDraw(g, src, radius, dx, dy) {
  const f = Math.max(1, radius / 1.2);
  let cur = src, w = src.width, h = src.height, left = f;
  while (left > 1.01) {
    const k = Math.min(2, left);
    const n = document.createElement('canvas');
    n.width = Math.max(1, Math.round(w / k)); n.height = Math.max(1, Math.round(h / k));
    n.getContext('2d').drawImage(cur, 0, 0, n.width, n.height);
    cur = n; w = n.width; h = n.height; left /= k;
  }
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, dx, dy, src.width, src.height);
}

// ─── Putting it together ──────────────────────────────────────────────────────

/** Bilinear look-up in an area's map, at a pixel of the 2000 px wide picture. Returns false outside the map. */
function lookup(a, X, Y, out) {
  const gx = X / STEP - a.x, gy = Y / STEP - a.y;
  const x = Math.floor(gx), y = Math.floor(gy);
  if (x < 0 || y < 0 || x >= a.w - 1 || y >= a.h - 1) return false;
  const fx = gx - x, fy = gy - y, i = y * a.w + x;
  const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
  out[0] = a.u[i] * w0 + a.u[i + 1] * w1 + a.u[i + a.w] * w2 + a.u[i + a.w + 1] * w3;
  out[1] = a.v[i] * w0 + a.v[i + 1] * w1 + a.v[i + a.w] * w2 + a.v[i + a.w + 1] * w3;
  return out[0] === out[0];
}

/** Which print area lies under a point (0–1 across the picture)? Returns { area, u, v } or null. */
export function hit(data, fx, fy) {
  const uv = [0, 0];
  const px = Math.min(data.w - 1, Math.max(0, Math.floor(fx * data.w))), py = Math.min(data.h - 1, Math.max(0, Math.floor(fy * data.h)));
  for (let k = 0; k < data.areas.length; k++) {
    const ch = data.scene.zones[data.scene.areas[k].zone].ch;
    if (data.mask[(py * data.w + px) * 4 + ch] < 128) continue;
    if (lookup(data.areas[k], fx * FULL.width, fy * FULL.height, uv) && uv[0] > -0.02 && uv[0] < 1.02 && uv[1] > -0.02 && uv[1] < 1.02) return { area: k, u: uv[0], v: uv[1] };
  }
  return null;
}

/** Print-area position of any point near an area, for dragging. */
export function locate(data, k, fx, fy) {
  const uv = [0, 0];
  return lookup(data.areas[k], fx * FULL.width, fy * FULL.height, uv) ? { u: uv[0], v: uv[1] } : null;
}

// Largest number of picture pixels per area height, so the logo is drawn sharp enough
function density(a, aspect, scale) {
  let best = 0;
  for (let y = 0; y < a.h - 1; y += 3) for (let x = 0; x < a.w - 1; x += 3) {
    const i = y * a.w + x;
    if (!(a.u[i] > 0 && a.u[i] < 1 && a.v[i] > 0 && a.v[i] < 1)) continue;
    const du = Math.hypot(a.u[i + 1] - a.u[i], a.u[i + a.w] - a.u[i]) * aspect, dv = Math.hypot(a.v[i + 1] - a.v[i], a.v[i + a.w] - a.v[i]);
    const m = Math.min(du, dv);
    if (m > 1e-6) best = Math.max(best, Math.min(STEP / m, 4000));
  }
  return (best || 1000) * scale;
}

/**
 * Compute the picture. arts: { plain, withBackground } from logoArt(). Returns ImageData of data.w × data.h.
 */
export function compose(data, settings, arts) {
  const { scene, w, h, light, gloss, mask } = data;
  const N = w * h;
  const zone = [[1, 1, 1], [1, 1, 1], [1, 1, 1]];
  scene.zones.forEach((z, i) => { zone[z.ch] = hexLin(settings.zones[i]); });
  // colour of the product at every pixel, before the light falls on it
  const alb = new Float32Array(N * 3);
  const [z0, z1, z2] = zone;
  for (let i = 0; i < N; i++) {
    const a = mask[i * 4] / 255, b = mask[i * 4 + 1] / 255, c = mask[i * 4 + 2] / 255;
    const rest = Math.max(0, 1 - a - b - c);
    for (let k = 0; k < 3; k++) alb[i * 3 + k] = a * z0[k] + b * z1[k] + c * z2[k] + rest;
  }
  const f = FULL.width / w, uv = [0, 0];
  scene.areas.forEach((def, n) => {
    const set = settings.areas[n], grid = data.areas[n];
    const art = set.background && arts.withBackground ? arts.withBackground : arts.plain;
    if (!art) return;
    const zoneIndex = def.zone, ch = scene.zones[zoneIndex].ch, zc = zone[ch];
    const ink = set.ink === 'auto' ? pickInk(art, settings.zones[zoneIndex]) : set.ink;
    const raised = !!def.raise && settings.raised;
    const tex = texture(art, def, set, ink, raised, density(grid, def.aspect, 1 / f));
    const X0 = Math.max(0, Math.floor(grid.x * STEP / f)), X1 = Math.min(w, Math.ceil((grid.x + grid.w) * STEP / f));
    const Y0 = Math.max(0, Math.floor(grid.y * STEP / f)), Y1 = Math.min(h, Math.ceil((grid.y + grid.h) * STEP / f));
    const T = tex.data, S = tex.shadow, tw = tex.w, th = tex.h;
    const kx = def.aspect * tex.sx, ky = tex.sy;
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const i = y * w + x, m = mask[i * 4 + ch];
      if (!m) continue;
      let r = 0, g = 0, b = 0, al = 0, sh = 0;
      for (let q = 0; q < 4; q++) {
        if (!lookup(grid, (x + (q & 1 ? 0.75 : 0.25)) * f, (y + (q & 2 ? 0.75 : 0.25)) * f, uv)) continue;
        const tx = (uv[0] - set.x) * kx + tw / 2 - 0.5, ty = (set.y - uv[1]) * ky + th / 2 - 0.5;
        const ix = Math.floor(tx), iy = Math.floor(ty);
        if (ix < 0 || iy < 0 || ix >= tw - 1 || iy >= th - 1) continue;
        const ax = tx - ix, ay = ty - iy, j = (iy * tw + ix) * 4;
        for (let c = 0; c < 4; c++) {
          const o = j + (c & 1) * 4 + (c >> 1) * tw * 4;
          const wt = (c & 1 ? ax : 1 - ax) * (c >> 1 ? ay : 1 - ay);
          const a = T[o + 3] * wt;
          if (a) { r += LIN[T[o]] * a; g += LIN[T[o + 1]] * a; b += LIN[T[o + 2]] * a; al += a; }
          if (S) sh += S[o + 3] * wt;
        }
      }
      if (!al && !sh) continue;
      const k = m / 255, d = 1 / 1020, cover = al * d, dark = 1 - 0.62 * sh * d;
      const p = i * 3;
      alb[p] += k * (zc[0] * dark * (1 - cover) + r * d - zc[0]);
      alb[p + 1] += k * (zc[1] * dark * (1 - cover) + g * d - zc[1]);
      alb[p + 2] += k * (zc[2] * dark * (1 - cover) + b * d - zc[2]);
    }
  });
  const out = new ImageData(w, h), D = out.data;
  let seed = 1;
  for (let i = 0; i < N; i++) {
    const p = i * 4, m = Math.min(1, (mask[p] + mask[p + 1] + mask[p + 2]) / 255);
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 2147483647 * 1.6 - 0.3;       // a breath of grain keeps soft gradients free of bands
    for (let k = 0; k < 3; k++) {
      let v = data.gain * (LIN[gloss[p + k]] * m + LIN[light[p + k]] * alb[i * 3 + k]);
      if (v > 0.8) v = 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2));   // highlights fade out softly
      D[p + k] = OUT[(v * OUT_N) | 0] + noise;
    }
    D[p + 3] = 255;
  }
  return out;
}

export function toCanvas(imageData, canvas = document.createElement('canvas')) {
  canvas.width = imageData.width; canvas.height = imageData.height;
  canvas.getContext('2d').putImageData(imageData, 0, 0);
  return canvas;
}

/** A finished picture as bytes, 2000 × 1500. format: 'jpeg' or 'png' */
export async function renderFile(scene, settings, arts, format = 'jpeg') {
  const canvas = toCanvas(compose(await loadScene(scene, FULL.width), settings, arts));
  const blob = await new Promise(r => canvas.toBlob(r, `image/${format}`, 0.93));
  if (!blob) throw new Error('The image could not be created.');
  return new Uint8Array(await blob.arrayBuffer());
}

export const fileName = scene => ({ cards: 'business-cards', shirt: 't-shirt', sign: 'shop-sign', wall: 'office-wall', mug: 'mug', tote: 'tote-bag', carton: 'shipping-box', notebook: 'notebook' })[scene.id];
