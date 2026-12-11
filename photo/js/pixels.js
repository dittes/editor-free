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
    default: return null;
  }
}

/**
 * Apply all colour adjustments in place.
 * @param {ImageData} img
 * @param {object} a  doc.adjustments
 * @param {number} pxScale  target pixels per original pixel (keeps sharpening similar at every size)
 */
export function applyAdjustments(img, a, pxScale = 1) {
  const { data, width: w, height: h } = img;
  const p = presetParams(a.filterPreset);
  if (a.sharpness > 0) sharpen(img, a.sharpness / 100, pxScale);

  // Tone curve per channel: levels → exposure → contrast
  const exp = Math.pow(2, (a.exposure || 0) / 100 * 1.5);
  const c = (a.contrast || 0) / 100;
  const cf = c >= 0 ? 1 + c * 1.1 : 1 + c * 0.85;
  const [lo, hi] = a.levels || [0, 255];
  const span = Math.max(1, hi - lo);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = (v - lo) / span;                 // 0..1 after levels
    x = Math.max(0, x) * exp;                 // exposure in linear-ish space
    x = (x - 0.5) * cf + 0.5;                 // contrast around mid grey
    if (p?.contrast) x = (x - 0.5) * p.contrast + 0.5;
    if (p?.fade) x = x * (1 - p.fade) + p.fade * 0.55;
    if (p?.lift) x += p.lift / 255;
    lut[v] = x * 255;
  }

  const sat = (1 + (a.saturation || 0) / 100) * (p?.sat || 1);
  const t = (a.temperature || 0) / 100;
  const mr = (1 + 0.14 * t) * (p?.mul?.[0] || 1);
  const mg = (1 + 0.02 * t) * (p?.mul?.[1] || 1);
  const mb = (1 - 0.14 * t) * (p?.mul?.[2] || 1);
  const mono = p?.mono || 0;
  const tone = p?.tone;
  const vig = (a.vignette || 0) / 100;
  const colorOps = sat !== 1 || mr !== 1 || mg !== 1 || mb !== 1 || mono;

  const cx = w / 2, cy = h / 2;
  const ix = 1 / cx, iy = 1 / cy;
  for (let y = 0; y < h; y++) {
    const dy = (y - cy) * iy;
    let i = y * w * 4;
    for (let x = 0; x < w; x++, i += 4) {
      let r = lut[data[i]], g = lut[data[i + 1]], b = lut[data[i + 2]];
      if (colorOps) {
        r *= mr; g *= mg; b *= mb;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (mono) {
          r = g = b = l;
          if (tone) { r = l * tone[0]; g = l * tone[1]; b = l * tone[2]; }
        } else if (sat !== 1) {
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
        }
      }
      if (vig) {
        const dx = (x - cx) * ix;
        const d = (dx * dx + dy * dy) * 0.5;   // 0 centre … 1 corners
        const f = 1 - vig * 0.75 * smooth(0.25, 1, d);
        r *= f; g *= f; b *= f;
      }
      data[i] = clamp(r); data[i + 1] = clamp(g); data[i + 2] = clamp(b);
    }
  }
  return img;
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
