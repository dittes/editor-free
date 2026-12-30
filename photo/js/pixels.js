// pixels.js
// Pixel operations on ImageData: adjustments, filter presets, sharpening,
// vignette, blur and pixelate. The same code runs for the screen preview and
// for the full-resolution export, so what you see is what you save.

export const PRESETS = [
  ['none', 'Original'],
  ['auto', 'Auto'],
  ['bw', 'B&W'],
  ['warm', 'Warm'],
  ['cool', 'Cool'],
  ['vivid', 'Vivid'],
  ['fade', 'Fade'],
  ['noir', 'Noir'],
  ['sepia', 'Sepia'],
  ['vintage', 'Vintage'],
  ['cinema', 'Cinema'],
  ['golden', 'Golden'],
  ['film', 'Film'],
  ['rose', 'Rose'],
  ['dramatic', 'Drama'],
];

const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Per-preset colour settings applied after the user's own adjustments. */
function presetParams(name) {
  switch (name) {
    case 'bw': return { mono: 1, contrast: 1.08 };
    case 'noir': return { mono: 1, contrast: 1.4, lift: -8 };
    case 'sepia': return { mono: 1, tone: [1.07, 0.89, 0.66], contrast: 1.02 };
    case 'warm': return { mul: [1.08, 1.0, 0.88], sat: 1.08 };
    case 'cool': return { mul: [0.9, 0.99, 1.1], sat: 1.02 };
    case 'vivid': return { sat: 1.38, contrast: 1.12 };
    case 'fade': return { sat: 0.78, fade: 0.14, contrast: 0.92 };
    case 'vintage': return { sat: 0.7, mul: [1.08, 1.0, 0.82], fade: 0.1, contrast: 0.95 };
    // split: colour added to the shadows and to the highlights
    case 'cinema': return { sat: 1.06, contrast: 1.1, split: [[-14, 4, 18], [16, 4, -16]] };
    case 'golden': return { sat: 1.12, mul: [1.07, 1.0, 0.84], fade: 0.04, split: [[6, 0, 4], [12, 6, -10]] };
    case 'film': return { sat: 0.88, contrast: 0.97, fade: 0.09, split: [[-4, 6, 4], [8, 4, -10]] };
    case 'rose': return { sat: 0.92, mul: [1.05, 0.97, 1.0], fade: 0.06, split: [[10, -4, 8], [6, 0, 2]] };
    case 'dramatic': return { sat: 0.72, contrast: 1.34, lift: -6, split: [[-4, 0, 6], [4, 2, 0]] };
    default: return null;
  }
}

/** The preset at part of its strength (0–1). */
function scaledPreset(p, s) {
  if (!p || s >= 1) return p;
  const to1 = v => 1 + ((v ?? 1) - 1) * s;
  return {
    sat: to1(p.sat), contrast: to1(p.contrast), mul: (p.mul || [1, 1, 1]).map(to1), fade: (p.fade || 0) * s, lift: (p.lift || 0) * s,
    mono: (p.mono || 0) * s, tone: p.tone, split: p.split?.map(c => c.map(v => v * s)),
  };
}

/** A tone curve through points [x, y] (0–1, sorted by x) as a table of 256 values. Never overshoots between two points. */
export function curveTable(points) {
  const n = points.length, out = new Float32Array(256);
  const dx = [], m = [], tan = [];
  for (let i = 0; i < n - 1; i++) { dx.push(Math.max(1e-6, points[i + 1][0] - points[i][0])); m.push((points[i + 1][1] - points[i][1]) / dx[i]); }
  for (let i = 0; i < n; i++) tan.push(i === 0 ? m[0] : i === n - 1 ? m[n - 2] : m[i - 1] * m[i] <= 0 ? 0 : 2 / (1 / m[i - 1] + 1 / m[i]));
  for (let v = 0, i = 0; v < 256; v++) {
    const x = v / 255;
    if (x <= points[0][0]) { out[v] = points[0][1] * 255; continue; }
    if (x >= points[n - 1][0]) { out[v] = points[n - 1][1] * 255; continue; }
    while (x > points[i + 1][0]) i++;
    const h = dx[i], u = (x - points[i][0]) / h, u2 = u * u, u3 = u2 * u;
    const y = (2 * u3 - 3 * u2 + 1) * points[i][1] + (u3 - 2 * u2 + u) * h * tan[i] + (3 * u2 - 2 * u3) * points[i + 1][1] + (u3 - u2) * h * tan[i + 1];
    out[v] = Math.max(0, Math.min(1, y)) * 255;
  }
  return out;
}

/**
 * Apply all colour adjustments in place.
 * @param {ImageData} img
 * @param {object} a  doc.adjustments
 * @param {number} pxScale  target pixels per original pixel (keeps sharpening similar at every size)
 */
export function applyAdjustments(img, a, pxScale = 1) {
  const { data, width: w, height: h } = img;
  const p = scaledPreset(presetParams(a.filterPreset), (a.filterStrength ?? 100) / 100);
  if (a.sharpness > 0) sharpen(img, a.sharpness / 100, pxScale);
  if (a.clarity) clarity(img, a.clarity / 100);

  // Tone curve per channel: levels → exposure → contrast
  const exp = Math.pow(2, (a.exposure || 0) / 100 * 1.5);
  const c = (a.contrast || 0) / 100;
  const cf = c >= 0 ? 1 + c * 1.1 : 1 + c * 0.85;
  const [lo, hi] = a.levels || [0, 255];
  const span = Math.max(1, hi - lo);
  const curve = a.curve || {};
  const master = curve.rgb ? curveTable(curve.rgb) : null;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = (v - lo) / span;                 // 0..1 after levels
    x = Math.max(0, x) * exp;                 // exposure in linear-ish space
    x = (x - 0.5) * cf + 0.5;                 // contrast around mid grey
    if (p?.contrast) x = (x - 0.5) * p.contrast + 0.5;
    if (p?.fade) x = x * (1 - p.fade) + p.fade * 0.55;
    if (p?.lift) x += p.lift / 255;
    lut[v] = x * 255;
    if (master) lut[v] = master[lut[v]];
  }
  const channel = k => { if (!curve[k]) return lut; const c = curveTable(curve[k]); return lut.map(v => c[v]); };
  const lr = channel('r'), lg = channel('g'), lb = channel('b');

  // Highlights and shadows change the brightness of a pixel but keep its colour
  const hl = (a.highlights || 0) / 100, sh = (a.shadows || 0) / 100;
  let gain = null;
  if (hl || sh) {
    gain = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      const x = Math.max(v, 1) / 255;
      const y = x + sh * 1.1 * x * Math.pow(1 - x, 3) * (sh > 0 ? 1.5 : 1) + hl * 0.62 * (1 - x * 0.72) * Math.pow(x, 3);
      gain[v] = Math.max(0, Math.min(1, y)) / x;
    }
  }

  const sat = (1 + (a.saturation || 0) / 100) * (p?.sat || 1);
  const t = (a.temperature || 0) / 100;
  const tn = (a.tint || 0) / 100;                 // green … magenta
  const mr = (1 + 0.14 * t) * (1 + 0.05 * tn) * (p?.mul?.[0] || 1);
  const mg = (1 + 0.02 * t) * (1 - 0.1 * tn) * (p?.mul?.[1] || 1);
  const mb = (1 - 0.14 * t) * (1 + 0.05 * tn) * (p?.mul?.[2] || 1);
  const vib = (a.vibrance || 0) / 100;
  const split = p?.split;
  const grain = (a.grain || 0) / 100 * 34, gs = Math.max(1, Math.min(w, h) / 1100);   // grains keep their size relative to the picture
  const mono = p?.mono || 0;
  const tone = p?.tone;
  const vig = (a.vignette || 0) / 100;
  const colorOps = sat !== 1 || mr !== 1 || mg !== 1 || mb !== 1 || mono || gain || vib || split;

  const cx = w / 2, cy = h / 2;
  const ix = 1 / cx, iy = 1 / cy;
  for (let y = 0; y < h; y++) {
    const dy = (y - cy) * iy;
    let i = y * w * 4;
    for (let x = 0; x < w; x++, i += 4) {
      let r = lr[data[i]], g = lg[data[i + 1]], b = lb[data[i + 2]];
      if (colorOps) {
        r *= mr; g *= mg; b *= mb;
        let l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (gain) { const k = gain[l > 255 ? 255 : l | 0]; r *= k; g *= k; b *= k; l *= k; }
        let s = sat;
        if (vib) {                               // vibrance: mostly the dull colours
          const mx = r > g ? (r > b ? r : b) : g > b ? g : b, mn = r < g ? (r < b ? r : b) : g < b ? g : b;
          s *= 1 + vib * (vib > 0 ? 1 - (mx > 0 ? (mx - mn) / mx : 0) : 0.75);
        }
        if (s !== 1 && mono < 1) { r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s; }
        if (mono) {
          const q = 1 - mono;
          r = r * q + l * mono * (tone ? tone[0] : 1); g = g * q + l * mono * (tone ? tone[1] : 1); b = b * q + l * mono * (tone ? tone[2] : 1);
        }
        if (split) {
          const k = l > 255 ? 1 : l / 255, d = (1 - k) * (1 - k), e = k * k * (1 - 0.6 * k);
          r += split[0][0] * d + split[1][0] * e; g += split[0][1] * d + split[1][1] * e; b += split[0][2] * d + split[1][2] * e;
        }
      }
      if (vig) {
        const dx = (x - cx) * ix;
        const d = (dx * dx + dy * dy) * 0.5;   // 0 centre … 1 corners
        const f = 1 - vig * 0.75 * smooth(0.25, 1, d);
        r *= f; g *= f; b *= f;
      }
      if (grain) {
        const n = noise((x / gs) | 0, (y / gs) | 0) * grain;
        r += n; g += n; b += n;
      }
      data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
    }
  }
  return img;
}

/** Repeatable noise between -0.5 and 0.5, so preview, undo and export show the same grain. */
function noise(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

/** Contrast between neighbouring areas (positive) or a soft glow (negative), from a small blurred copy of the brightness. */
function clarity(img, amount) {
  const { data, width: w, height: h } = img;
  const step = Math.max(1, Math.ceil(Math.max(w, h) / 480)), sw = Math.ceil(w / step), sh = Math.ceil(h / step);
  const small = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let sum = 0, n = 0;
    for (let v = y * step, ve = Math.min(h, v + step); v < ve; v += 2) for (let u = x * step, ue = Math.min(w, u + step); u < ue; u += 2) { const i = (v * w + u) * 4; sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
    small[(y * sw + x) * 4] = sum / n;
  }
  boxBlurRGBA(small, sw, sh, Math.max(1, Math.round(Math.max(sw, sh) * 0.02)), 3);
  const k = amount * (amount > 0 ? 0.75 : 0.5);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) / step - 0.5)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) / step - 0.5)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const a = small[(y0 * sw + x0) * 4], b = small[(y0 * sw + x1) * 4], c = small[(y1 * sw + x0) * 4], d = small[(y1 * sw + x1) * 4];
      const i = (y * w + x) * 4, l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      const mid = 1 - Math.abs(l / 127.5 - 1) ** 2;                          // leave deep shadows and bright skies alone
      const add = (l - ((a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty)) * k * mid;
      data[i] = clamp(data[i] + add); data[i + 1] = clamp(data[i + 1] + add); data[i + 2] = clamp(data[i + 2] + add);
    }
  }
}

function smooth(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Unsharp mask: out = v + amount·(v − blur(v)). */
function sharpen(img, amount, pxScale) {
  const { data, width: w, height: h } = img;
  const r = Math.max(1, Math.round(1.4 * Math.min(1, pxScale) + (pxScale > 1 ? pxScale - 1 : 0)));
  const blurred = new Uint8ClampedArray(data);
  boxBlurRGBA(blurred, w, h, r, 2);
  const k = amount * 1.6;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = clamp(data[i] + (data[i] - blurred[i]) * k);
    data[i + 1] = clamp(data[i + 1] + (data[i + 1] - blurred[i + 1]) * k);
    data[i + 2] = clamp(data[i + 2] + (data[i + 2] - blurred[i + 2]) * k);
  }
}

/** Separable box blur repeated `passes` times (3 passes ≈ Gaussian). Works in place on RGBA bytes. */
export function boxBlurRGBA(data, w, h, r, passes = 3) {
  if (r < 1) return;
  const tmp = new Float32Array(Math.max(w, h) * 4);
  for (let p = 0; p < passes; p++) {
    blurLines(data, w, h, r, tmp, true);
    blurLines(data, w, h, r, tmp, false);
  }
}

function blurLines(data, w, h, r, tmp, horizontal) {
  const len = horizontal ? w : h, lines = horizontal ? h : w;
  const step = horizontal ? 4 : w * 4;
  const norm = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * w * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      // running sum with clamped edges
      let sum = data[base + c] * (r + 1);
      for (let k = 1; k <= r; k++) sum += data[base + Math.min(k, len - 1) * step + c];
      for (let i = 0; i < len; i++) {
        tmp[i] = sum * norm;
        const add = Math.min(i + r + 1, len - 1), sub = Math.max(i - r, 0);
        sum += data[base + add * step + c] - data[base + sub * step + c];
      }
      for (let i = 0; i < len; i++) data[base + i * step + c] = tmp[i];
    }
  }
}

/** Replace a region by large blocks of its average colour. */
export function pixelate(img, block) {
  const { data, width: w, height: h } = img;
  block = Math.max(2, Math.round(block));
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const ex = Math.min(w, bx + block), ey = Math.min(h, by + block);
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) {
        const i = (y * w + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; n++;
      }
      r /= n; g /= n; b /= n; a /= n;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) {
        const i = (y * w + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
      }
    }
  }
  return img;
}

/**
 * Auto-enhance: stretch the tonal range (ignoring 0.5 % outliers at each end),
 * then add a little contrast and saturation when the photo looks flat.
 * Returns adjustment values; nothing is changed in place.
 */
export function autoEnhanceParams(img) {
  const { data } = img;
  const hist = new Uint32Array(256);
  let n = 0, satSum = 0;
  for (let i = 0; i < data.length; i += 16) {          // every 4th pixel is plenty
    const r = data[i], g = data[i + 1], b = data[i + 2];
    hist[(0.2126 * r + 0.7152 * g + 0.0722 * b) | 0]++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx ? (mx - mn) / mx : 0;
    n++;
  }
  const cut = n * 0.005;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 254 && (acc += hist[lo]) < cut) lo++;
  acc = 0;
  while (hi > lo + 1 && (acc += hist[hi]) < cut) hi--;
  lo = Math.min(lo, 60); hi = Math.max(hi, 190);
  // mean brightness after stretching decides a small exposure correction
  let mean = 0;
  for (let v = 0; v < 256; v++) mean += hist[v] * Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  mean /= n;
  const exposure = Math.round(Math.max(-30, Math.min(40, (0.47 - mean) * 120)));
  const avgSat = satSum / n;
  const saturation = Math.round(Math.max(0, Math.min(30, (0.32 - avgSat) * 90)));
  const contrast = hi - lo > 200 ? 6 : 12;
  return { levels: [lo, hi], exposure, saturation, contrast };
}
