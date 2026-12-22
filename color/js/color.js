// color.js
// Colour maths without dependencies: conversions, parsing and formatting, contrast,
// colour-vision simulation, tint scales, harmony rules and descriptive names.
// RGB channels, saturation and lightness are 0–1, hues are degrees.

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mod = (v, n) => ((v % n) + n) % n;

// ─── RGB, hex, HSL, HSV, CMYK ─────────────────────────────────────────────────

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
const h2 = v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0');
export const rgbToHex = ([r, g, b]) => `#${h2(r)}${h2(g)}${h2(b)}`.toUpperCase();

export function rgbToHsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (d < 1e-9) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? mod((g - b) / d, 6) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: clamp(s), l };
}
export function hslToRgb({ h, s, l }) {
  const a = s * Math.min(l, 1 - l);
  const f = n => { const k = mod(n + h / 30, 12); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
export const hslToHex = c => rgbToHex(hslToRgb(c));
export const hexToHsl = hex => rgbToHsl(hexToRgb(hex));

export function rgbToHsv(rgb) {
  const max = Math.max(...rgb), min = Math.min(...rgb);
  return { h: rgbToHsl(rgb).h, s: max ? (max - min) / max : 0, v: max };
}
export function hsvToRgb({ h, s, v }) {
  const f = n => { const k = mod(n + h / 60, 6); return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
/** Simple conversion without a printer profile. */
export function rgbToCmyk([r, g, b]) {
  const k = 1 - Math.max(r, g, b);
  return k >= 1 ? [0, 0, 0, 1] : [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k];
}
export const cmykToRgb = ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

// ─── OKLab, OKLCH, CIE Lab ────────────────────────────────────────────────────

export const toLin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const fromLin = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function rgbToOklab(rgb) {
  const [r, g, b] = rgb.map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function oklabToLin([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
export const oklabToRgb = lab => oklabToLin(lab).map(v => clamp(fromLin(clamp(v))));

export function rgbToOklch(rgb) {
  const [L, a, b] = rgbToOklab(rgb), C = Math.hypot(a, b);
  return { L, C, H: C < 1e-4 ? 0 : mod(Math.atan2(b, a) * 180 / Math.PI, 360) };
}
export const hexToOklch = hex => rgbToOklch(hexToRgb(hex));
const lchToLab = ({ L, C, H }) => [L, C * Math.cos(H * Math.PI / 180), C * Math.sin(H * Math.PI / 180)];

/** OKLCH to hex. Colours a screen cannot show lose chroma until they fit; hue and lightness stay. */
export function oklchToHex(lch) {
  const c = { L: clamp(lch.L), C: Math.max(0, lch.C), H: lch.H };
  const fits = C => oklabToLin(lchToLab({ ...c, C })).every(v => v >= -0.0005 && v <= 1.0005);
  if (!fits(c.C)) {
    let lo = 0, hi = c.C;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
    c.C = lo;
  }
  return rgbToHex(oklabToRgb(lchToLab(c)));
}

/** CIE Lab with the D50 white point, as used by CSS lab() and Photoshop. */
export function rgbToLab(rgb) {
  const [r, g, b] = rgb.map(toLin);
  const f = v => (v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
  const x = f((0.4360747 * r + 0.3850649 * g + 0.1430804 * b) / 0.9642956);
  const y = f(0.2225045 * r + 0.7168786 * g + 0.0606169 * b);
  const z = f((0.0139322 * r + 0.0971045 * g + 0.7141733 * b) / 0.8251046);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function labToRgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const g = v => (v ** 3 > 216 / 24389 ? v ** 3 : (116 * v - 16) * 27 / 24389);
  const X = g(fx) * 0.9642956, Y = g(fy), Z = g(fz) * 0.8251046;
  return [3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z, -0.9787684 * X + 1.9161415 * Y + 0.0334540 * Z, 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z].map(v => clamp(fromLin(clamp(v))));
}

/** Perceived difference in OKLab: about 0.02 is just visible, 0 is identical. */
export function distance(a, b) {
  const x = rgbToOklab(hexToRgb(a)), y = rgbToOklab(hexToRgb(b));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
export function mix(a, b, f) {
  const x = rgbToOklab(hexToRgb(a)), y = rgbToOklab(hexToRgb(b));
  return rgbToHex(oklabToRgb(x.map((v, i) => v + (y[i] - v) * f)));
}

// ─── Contrast and colour vision ───────────────────────────────────────────────

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Black or white, whichever reads better on this colour. */
export const inkOn = hex => (contrast(hex, '#FFFFFF') >= contrast(hex, '#111111') ? '#FFFFFF' : '#111111');
/** WCAG 2 level for a ratio: AAA, AA, AA18 (large text only) or fail. */
export const level = r => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA18' : 'fail');

/** The colour closest to `hex`, same hue, that reaches `target` contrast on `bg`; null if impossible. */
export function fixContrast(hex, bg, target = 4.5) {
  if (contrast(hex, bg) >= target) return hex;
  const c = hexToOklch(hex);
  for (let d = 0.004; d <= 1; d += 0.004) {
    for (const L of [c.L - d, c.L + d]) {
      if (L < 0 || L > 1) continue;
      const out = oklchToHex({ ...c, L });
      if (contrast(out, bg) >= target) return out;
    }
  }
  return null;
}

// Machado, Oliveira & Fernandes (2009), full severity, applied to linear RGB.
const CVD = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.011820, 0.042940, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.303900],
};
export function simulate(hex, kind) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  if (kind === 'achroma') { const y = fromLin(0.2126 * r + 0.7152 * g + 0.0722 * b); return rgbToHex([y, y, y]); }
  const m = CVD[kind];
  if (!m) return hex;
  return rgbToHex([0, 3, 6].map(i => fromLin(clamp(m[i] * r + m[i + 1] * g + m[i + 2] * b))));
}

// ─── Tints and shades ─────────────────────────────────────────────────────────

export const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const STEP_L = [0.971, 0.936, 0.885, 0.81, 0.71, 0.62, 0.54, 0.465, 0.395, 0.335, 0.24];
const STEP_C = [0.12, 0.25, 0.45, 0.7, 0.92, 1, 1, 0.92, 0.8, 0.68, 0.48];

/** Eleven steps from very light to very dark; the colour itself sits unchanged on its closest step. */
export function scale(hex) {
  const c = hexToOklch(hex);
  let at = 0;
  STEP_L.forEach((L, i) => { if (Math.abs(L - c.L) < Math.abs(STEP_L[at] - c.L)) at = i; });
  const colors = STEP_L.map((L, i) => (i === at ? hex : oklchToHex({ L, C: c.C * STEP_C[i] / STEP_C[at], H: c.H })));
  return { at, colors };
}

// ─── Harmony rules ────────────────────────────────────────────────────────────

// Painters' wheel (red, yellow, blue): every 15° of it, as a hue on the screen wheel.
const RYB = [0, 8, 17, 26, 34, 41, 48, 54, 60, 81, 103, 123, 138, 155, 171, 187, 204, 219, 234, 251, 267, 282, 298, 329, 360];
/** Wheel angle to hue and back; both wheels start with red at the top. */
export function angleToHue(a, wheel) {
  a = mod(a, 360);
  if (wheel !== 'ryb') return a;
  const i = Math.floor(a / 15), f = a / 15 - i;
  return mod(RYB[i] + (RYB[i + 1] - RYB[i]) * f, 360);
}
export function hueToAngle(h, wheel) {
  h = mod(h, 360);
  if (wheel !== 'ryb') return h;
  const i = Math.max(0, RYB.findIndex(v => v > h) - 1);
  return mod((i + (h - RYB[i]) / (RYB[i + 1] - RYB[i])) * 15, 360);
}

// offsets: wheel angles of the colours; n: how many colours the rule naturally has.
export const RULES = {
  complementary: { label: 'Complementary', n: 2, offsets: () => [0, 180] },
  analogous: { label: 'Analogous', n: 3, spread: true, offsets: a => [0, a, -a, 2 * a, -2 * a] },
  triadic: { label: 'Triadic', n: 3, offsets: () => [0, 120, 240] },
  split: { label: 'Split complementary', n: 3, spread: true, offsets: a => [0, 180 - a, 180 + a] },
  tetradic: { label: 'Tetradic', n: 4, offsets: () => [0, 60, 180, 240] },
  square: { label: 'Square', n: 4, offsets: () => [0, 90, 180, 270] },
  mono: { label: 'Monochromatic', n: 5, offsets: () => [0] },
};

/** The colours of a rule as HSL, base first. */
export function harmony(base, rule, { count = RULES[rule].n, wheel = 'rgb', spread = 30 } = {}) {
  const { h, s, l } = base;
  if (rule === 'mono') {
    const ls = Array.from({ length: count }, (_, i) => (count === 1 ? l : 0.2 + 0.7 * i / (count - 1)));
    let near = 0;
    ls.forEach((v, i) => { if (Math.abs(v - l) < Math.abs(ls[near] - l)) near = i; });
    ls.splice(near, 1);
    // Tints calm down faster than shades, so the points also spread out on the wheel.
    return [{ h, s, l }, ...ls.map(v => ({ h, s: s * (1 - (v > l ? 0.9 : 0.5) * Math.abs(v - l)), l: v }))];
  }
  const offsets = RULES[rule].offsets(spread), a = hueToAngle(h, wheel);
  return Array.from({ length: count }, (_, k) => {
    const hue = angleToHue(a + offsets[k % offsets.length], wheel), tier = Math.floor(k / offsets.length);
    if (!tier) return { h: k ? hue : h, s, l };
    // Extra colours repeat the hues lighter and darker in turn.
    const d = 0.17 * Math.ceil(tier / 2) * (tier % 2 ? 1 : -1);
    let nl = l + d;
    if (nl > 0.95 || nl < 0.08) nl = l - d * 1.5;
    return { h: hue, s: s * 0.9, l: clamp(nl, 0.05, 0.96) };
  });
}

/** Everything the "From one colour" panel offers: [{ id, label, note, rule?, colors }]. */
export function fromOneColor(hex) {
  const base = hexToHsl(hex), c = hexToOklch(hex);
  const lch = (L, C, dH = 0) => oklchToHex({ L, C, H: c.H + dH });
  const chroma = Math.max(c.C, 0.02);
  const out = Object.entries(RULES).map(([rule, r]) => ({ id: rule, label: r.label, rule, colors: harmony(base, rule).map((x, i) => (i ? hslToHex(x) : hex)) }));
  const full = scale(hex);
  out.push(
    { id: 'interface', label: 'Interface set', note: 'Main, second and accent colour with light and dark neutrals', colors: [hex, lch(0.6, chroma * 0.4), lch(0.62, Math.max(chroma * 0.8, 0.09), 60), lch(0.975, 0.006), lch(0.24, 0.018)] },
    { id: 'shades', label: 'Tints and shades', colors: full.colors.filter((_, i) => i % 2 === 1 || i === full.at) },
    { id: 'pastel', label: 'Pastel', colors: [0, 60, 130, 200, 280].map(d => lch(0.88, 0.065, d)) },
    { id: 'muted', label: 'Muted', colors: [lch(0.35, 0.03), lch(0.52, 0.05, 20), lch(0.66, 0.055, -25), lch(0.79, 0.045, 60), lch(0.92, 0.02, 90)] },
    { id: 'jewel', label: 'Rich and dark', colors: [0, 50, 110, 190, 270].map((d, i) => lch([0.42, 0.36, 0.46, 0.34, 0.4][i], 0.13, d)) },
    { id: 'glow', label: 'Dark with a highlight', colors: [lch(0.17, 0.02), lch(0.26, 0.03), lch(0.42, 0.05), hex, lch(0.94, 0.03)] },
    { id: 'sunset', label: 'Hue journey', colors: [0, 1, 2, 3, 4].map(i => (i ? lch(clamp(c.L + (0.86 - c.L) * i / 4, 0.3, 0.9), Math.max(chroma, 0.1) * (1 - i * 0.08), i * 22) : hex)) },
  );
  return out;
}

// ─── Names ────────────────────────────────────────────────────────────────────

// CSS named colours, "name:rrggbb".
export const CSS_NAMES = Object.fromEntries('aliceblue:F0F8FF antiquewhite:FAEBD7 aqua:00FFFF aquamarine:7FFFD4 azure:F0FFFF beige:F5F5DC bisque:FFE4C4 black:000000 blanchedalmond:FFEBCD blue:0000FF blueviolet:8A2BE2 brown:A52A2A burlywood:DEB887 cadetblue:5F9EA0 chartreuse:7FFF00 chocolate:D2691E coral:FF7F50 cornflowerblue:6495ED cornsilk:FFF8DC crimson:DC143C darkblue:00008B darkcyan:008B8B darkgoldenrod:B8860B darkgray:A9A9A9 darkgreen:006400 darkkhaki:BDB76B darkmagenta:8B008B darkolivegreen:556B2F darkorange:FF8C00 darkorchid:9932CC darkred:8B0000 darksalmon:E9967A darkseagreen:8FBC8F darkslateblue:483D8B darkslategray:2F4F4F darkturquoise:00CED1 darkviolet:9400D3 deeppink:FF1493 deepskyblue:00BFFF dimgray:696969 dodgerblue:1E90FF firebrick:B22222 floralwhite:FFFAF0 forestgreen:228B22 fuchsia:FF00FF gainsboro:DCDCDC ghostwhite:F8F8FF gold:FFD700 goldenrod:DAA520 gray:808080 green:008000 greenyellow:ADFF2F honeydew:F0FFF0 hotpink:FF69B4 indianred:CD5C5C indigo:4B0082 ivory:FFFFF0 khaki:F0E68C lavender:E6E6FA lavenderblush:FFF0F5 lawngreen:7CFC00 lemonchiffon:FFFACD lightblue:ADD8E6 lightcoral:F08080 lightcyan:E0FFFF lightgoldenrodyellow:FAFAD2 lightgray:D3D3D3 lightgreen:90EE90 lightpink:FFB6C1 lightsalmon:FFA07A lightseagreen:20B2AA lightskyblue:87CEFA lightslategray:778899 lightsteelblue:B0C4DE lightyellow:FFFFE0 lime:00FF00 limegreen:32CD32 linen:FAF0E6 maroon:800000 mediumaquamarine:66CDAA mediumblue:0000CD mediumorchid:BA55D3 mediumpurple:9370DB mediumseagreen:3CB371 mediumslateblue:7B68EE mediumspringgreen:00FA9A mediumturquoise:48D1CC mediumvioletred:C71585 midnightblue:191970 mintcream:F5FFFA mistyrose:FFE4E1 moccasin:FFE4B5 navajowhite:FFDEAD navy:000080 oldlace:FDF5E6 olive:808000 olivedrab:6B8E23 orange:FFA500 orangered:FF4500 orchid:DA70D6 palegoldenrod:EEE8AA palegreen:98FB98 paleturquoise:AFEEEE palevioletred:DB7093 papayawhip:FFEFD5 peachpuff:FFDAB9 peru:CD853F pink:FFC0CB plum:DDA0DD powderblue:B0E0E6 purple:800080 rebeccapurple:663399 red:FF0000 rosybrown:BC8F8F royalblue:4169E1 saddlebrown:8B4513 salmon:FA8072 sandybrown:F4A460 seagreen:2E8B57 seashell:FFF5EE sienna:A0522D silver:C0C0C0 skyblue:87CEEB slateblue:6A5ACD slategray:708090 snow:FFFAFA springgreen:00FF7F steelblue:4682B4 tan:D2B48C teal:008080 thistle:D8BFD8 tomato:FF6347 turquoise:40E0D0 violet:EE82EE wheat:F5DEB3 white:FFFFFF whitesmoke:F5F5F5 yellow:FFFF00 yellowgreen:9ACD32'
  .split(' ').map(s => { const [n, h] = s.split(':'); return [n, `#${h}`]; }));

export function nearestCss(hex) {
  let best = null, bd = Infinity;
  for (const [name, h] of Object.entries(CSS_NAMES)) { const d = distance(hex, h); if (d < bd) { bd = d; best = name; } }
  return { name: best, hex: CSS_NAMES[best], exact: CSS_NAMES[best] === hex };
}

/** Plain description as two translatable words: ['Blue', 'dark'] or ['Red', '']. */
export function describe(hex) {
  const { L, C, H } = hexToOklch(hex);
  if (L > 0.985 && C < 0.012) return ['White', ''];
  if (L < 0.13) return ['Black', ''];
  const shade = L > 0.86 && C < 0.1 ? 'pale' : L > 0.74 && C < 0.15 ? 'light' : L < 0.42 ? 'dark' : '';
  if (C < 0.022) return ['Grey', shade === 'pale' ? 'light' : shade];
  if (H >= 20 && H < 85 && L < 0.6 && C < 0.135) return ['Brown', shade];
  if (H >= 40 && H < 100 && C < 0.09 && L >= 0.6) return ['Beige', L < 0.74 ? 'dark' : ''];
  if (H >= 85 && H < 125 && L < 0.68) return ['Olive', shade];
  const name = H < 12 ? 'Pink' : H < 38 ? 'Red' : H < 78 ? 'Orange' : H < 112 ? 'Yellow' : H < 135 ? 'Lime' : H < 165 ? 'Green' : H < 205 ? 'Turquoise' : H < 240 ? 'Sky blue' : H < 276 ? 'Blue' : H < 312 ? 'Purple' : H < 340 ? 'Magenta' : 'Pink';
  if (name === 'Sky blue' && L < 0.62) return [H < 222 ? 'Turquoise' : 'Blue', shade];
  return [name === 'Red' && L > 0.72 ? 'Pink' : name === 'Magenta' && L < 0.5 ? 'Purple' : name, shade];
}

// ─── Text in and out ──────────────────────────────────────────────────────────

const num = (s, pct = 1) => (/%$/.test(s) ? parseFloat(s) / 100 * pct : parseFloat(s));
/** Reads #hex, rgb(), hsl(), hsv/hsb(), oklch(), oklab(), lab(), cmyk() or a CSS name; null when it is no colour. */
export function parseColor(text) {
  const s = String(text).trim().toLowerCase();
  let m = s.match(/^#?([0-9a-f]{3,8})$/);
  if (m && [3, 4, 6, 8].includes(m[1].length)) {
    const x = m[1].length < 6 ? [...m[1]].map(c => c + c).join('') : m[1];
    return `#${x.slice(0, 6).toUpperCase()}`;
  }
  if (Object.hasOwn(CSS_NAMES, s)) return CSS_NAMES[s];
  m = s.match(/^(rgba?|hsla?|hsva?|hsba?|oklch|oklab|lab|cmyk)\(?\s*([^)]+)\)?$/);
  if (!m) return null;
  const p = m[2].split(/[\s,/]+/).filter(Boolean);
  if (p.length < 3 || p.some(v => !/^[-+]?[\d.]+(%|deg)?$/.test(v))) return null;
  const pc = v => clamp(parseFloat(v) / 100), hue = v => mod(parseFloat(v), 360);
  const kind = m[1].replace(/^(rgb|hsl|hsv|hsb)a$/, '$1');
  if (kind === 'rgb') return rgbToHex(p.slice(0, 3).map(v => (/%$/.test(v) ? pc(v) : clamp(parseFloat(v) / 255))));
  if (kind === 'hsl') return hslToHex({ h: hue(p[0]), s: pc(p[1]), l: pc(p[2]) });
  if (kind === 'hsv' || kind === 'hsb') return rgbToHex(hsvToRgb({ h: hue(p[0]), s: pc(p[1]), v: pc(p[2]) }));
  if (kind === 'oklch') return oklchToHex({ L: num(p[0]), C: num(p[1], 0.4), H: parseFloat(p[2]) });
  if (kind === 'oklab') return rgbToHex(oklabToRgb([num(p[0]), num(p[1], 0.4), num(p[2], 0.4)]));
  if (kind === 'lab') return rgbToHex(labToRgb([parseFloat(p[0]), num(p[1], 125), num(p[2], 125)]));
  if (kind === 'cmyk' && p.length >= 4) return rgbToHex(cmykToRgb(p.slice(0, 4).map(pc)));
  return null;
}

/** All colours written anywhere in a text (CSS, SVG, a list …), most frequent first when `rank` is set. */
export function findColors(text, { rank = false } = {}) {
  const count = new Map();
  for (const m of String(text).matchAll(/(?<![\w&#-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hsv|hsb|oklch|oklab|lab|cmyk)\([^()]{5,60}\)/gi)) {
    const hex = parseColor(m[0]);
    if (hex) count.set(hex, (count.get(hex) || 0) + 1);
  }
  const list = [...count.keys()];
  return rank ? list.sort((a, b) => count.get(b) - count.get(a)) : list;
}

const r0 = v => String(Math.round(v)), r1 = (v, n) => String(+v.toFixed(n));
export const FORMATS = [['hex', 'HEX'], ['rgb', 'RGB'], ['hsl', 'HSL'], ['hsb', 'HSB'], ['oklch', 'OKLCH'], ['lab', 'LAB'], ['cmyk', 'CMYK']];
export function formatColor(hex, fmt = 'hex') {
  const rgb = hexToRgb(hex);
  if (fmt === 'rgb') return `rgb(${rgb.map(v => r0(v * 255)).join(', ')})`;
  if (fmt === 'hsl') { const c = rgbToHsl(rgb); return `hsl(${r0(c.h) % 360}, ${r0(c.s * 100)}%, ${r0(c.l * 100)}%)`; }
  if (fmt === 'hsb') { const c = rgbToHsv(rgb); return `hsb(${r0(c.h) % 360}, ${r0(c.s * 100)}%, ${r0(c.v * 100)}%)`; }
  if (fmt === 'oklch') { const c = rgbToOklch(rgb); return `oklch(${r1(c.L * 100, 2)}% ${r1(c.C, 4)} ${r1(c.H, 2)})`; }
  if (fmt === 'lab') return `lab(${rgbToLab(rgb).map((v, i) => r1(v, 2) + (i ? '' : '%')).join(' ')})`;
  if (fmt === 'cmyk') return `cmyk(${rgbToCmyk(rgb).map(v => `${r0(v * 100)}%`).join(', ')})`;
  return hex;
}
