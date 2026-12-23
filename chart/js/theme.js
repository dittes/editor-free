// theme.js
// Colours of a chart: palettes for series, ramps for amounts, and the looks a whole chart can take.
// Every palette keeps neighbours apart for readers with red-green blindness (OKLab distance 8 or more after
// Machado et al. 2009) and for everyone else (15 or more); change the order only with a check.

const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const hexOf = a => `#${a.map(c => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')}`;
function toLab(h) {
  const [r, g, b] = rgb(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return hexOf([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam));
}
export const mix = (a, b, t) => { const p = toLab(a), q = toLab(b); return fromLab(p.map((v, i) => v + (q[i] - v) * t)); };
export const luminance = h => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** White or near-black, whichever reads better on the colour. */
export const inkOn = h => { const l = luminance(h); return 1.05 / (l + 0.05) >= (l + 0.05) / 0.06 * 0.72 ? '#ffffff' : '#17181c'; };
/** Lifts dark colours so they stand out from a dark background. */
const lift = h => { const [L, a, b] = toLab(h); return L >= 0.62 ? h : fromLab([0.62, a * 0.95, b * 0.95]); };

export const PALETTES = {
  classic: { label: 'Classic', light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] },
  ink: { label: 'Printing ink', light: ['#1f4e9e', '#b5651d', '#5aa6d6', '#d8432f', '#e0a526', '#3c8d5a', '#7e57a8', '#d77fa1'] },
  fresh: { label: 'Fresh', light: ['#0f9d8a', '#f0b429', '#2c9fcb', '#f26b5e', '#7a5ac8', '#5fb760', '#3b6fd4', '#e28bc0'] },
  earth: { label: 'Earth', light: ['#b4532a', '#4c9fb5', '#d49a2a', '#3d5a98', '#7f8f2f', '#8e4a7e', '#e28a6b', '#2f7f79'] },
  berry: { label: 'Berry', light: ['#8b2fc9', '#e0457b', '#d9a400', '#c98bdb', '#1fa187', '#5b4bc4', '#f2994a', '#2e86c1'] },
  neon: { label: 'Neon', light: ['#22a7f0', '#ff5c8a', '#f5a524', '#9b7bff', '#6cbf3f', '#c86be0', '#ff7a45', '#19b88a'] },
  safe: { label: 'Colour-blind safe', light: ['#0072b2', '#d55e00', '#56b4e9', '#8a6d3b', '#7b5cc4', '#009e73', '#e69f00', '#cc79a7'] },
};

export const LOOKS = {
  clean: { label: 'Clean', palette: 'classic', bg: '#ffffff', ink: '#191b20', ink2: '#5d626d', grid: '#e4e6ea', soft: '#eceef2', radius: 4 },
  paper: { label: 'Newspaper', palette: 'ink', bg: '#fbf6ec', ink: '#23201a', ink2: '#6b6455', grid: '#e3dac8', soft: '#ece4d3', radius: 0, rule: '#d8432f' },
  card: { label: 'Soft', palette: 'fresh', bg: '#eff4f7', ink: '#16303a', ink2: '#55707b', grid: '#d6e1e7', soft: '#dde7ec', radius: 9 },
  blush: { label: 'Blush', palette: 'berry', bg: '#fff5f6', ink: '#3a1530', ink2: '#7d5a72', grid: '#f3dce2', soft: '#f6e3e8', radius: 9 },
  sand: { label: 'Desert', palette: 'earth', bg: '#f6efe6', ink: '#33241a', ink2: '#77624f', grid: '#e4d6c5', soft: '#ebdfd0', radius: 2 },
  report: { label: 'Plain', palette: 'safe', bg: '#ffffff', ink: '#000000', ink2: '#4a4a4a', grid: '#dedede', soft: '#e8e8e8', radius: 0 },
  night: { label: 'Night', palette: 'classic', dark: true, bg: '#16181d', ink: '#f1f2f4', ink2: '#a3a8b3', grid: '#2e323a', soft: '#262a31', radius: 4 },
  stage: { label: 'Neon', palette: 'neon', dark: true, bg: '#120f2b', ink: '#f6f4ff', ink2: '#a9a3d0', grid: '#2b2653', soft: '#241f49', radius: 9 },
};

/** Everything the drawing code needs to know about colour. */
export function theme(spec) {
  const look = LOOKS[spec.look] || LOOKS.clean, p = PALETTES[spec.palette] || PALETTES[look.palette];
  const pal = look.dark ? p.dark || p.light.map(lift) : p.light, base = pal[0], bg = look.bg;
  const end = look.dark ? mix(base, '#ffffff', 0.45) : mix(base, '#0b1020', 0.42), start = mix(bg, base, look.dark ? 0.28 : 0.16);
  // From almost nothing to strong, in one hue.
  const ramp = t => (t < 0.55 ? mix(start, base, t / 0.55) : mix(base, end, (t - 0.55) / 0.45));
  const warm = pal[0] === '#b4532a' ? '#2f7f79' : '#d8432f', cold = pal[0];
  const mid = look.dark ? '#3a3f49' : mix(bg, '#8a8f99', 0.18);
  // Below zero one hue, above zero the other, grey in between.
  const diverge = t => (t < 0 ? mix(mid, look.dark ? lift(warm) : warm, Math.min(1, -t)) : mix(mid, cold, Math.min(1, t)));
  return { ...look, pal, ramp, diverge, base, down: look.dark ? '#f0716a' : '#d6453d', up: look.dark ? '#35b37e' : '#1f8a5b', other: look.dark ? '#5b616d' : '#a9aeb8', mute: look.dark ? '#4a505b' : mix(bg, look.ink, 0.22) };
}
