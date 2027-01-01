// styles.js
// How subtitles look: the ready-made styles and the fonts. Drawn by render.js for the preview and for exported videos,
// written into .ass files by assStyle(). Sizes are in percent of the picture's shorter side.

const FONT = (base, file) => new URL(`../../${base}/vendor/fonts/${file}`, import.meta.url).href;
// The fonts live with the editors that brought them along; the same file is used here.
export const FONTS = {
  Inter: { label: 'Inter', files: ['meme/Inter-latin', 'meme/Inter-latin-ext'], stack: 'Inter, "Helvetica Neue", Arial, sans-serif' },
  Poppins: { label: 'Poppins', files: ['animation/Poppins-Bold'], stack: 'Poppins, "Helvetica Neue", Arial, sans-serif' },
  Anton: { label: 'Anton', files: ['meme/Anton-latin', 'meme/Anton-latin-ext'], stack: 'Anton, Impact, sans-serif' },
  BebasNeue: { label: 'Bebas Neue', files: ['animation/BebasNeue-Regular'], stack: 'BebasNeue, Impact, sans-serif' },
  ComicNeue: { label: 'Comic Neue', files: ['meme/ComicNeue-latin', 'meme/ComicNeue-latin-ext'], stack: 'ComicNeue, "Comic Sans MS", sans-serif' },
  Bangers: { label: 'Bangers', files: ['meme/Bangers-latin', 'meme/Bangers-latin-ext'], stack: 'Bangers, Impact, sans-serif' },
  PermanentMarker: { label: 'Permanent Marker', files: ['meme/PermanentMarker-latin', 'meme/PermanentMarker-latin-ext'], stack: 'PermanentMarker, "Comic Sans MS", cursive' },
  LibreCaslon: { label: 'Libre Caslon', files: ['meme/LibreCaslon-latin', 'meme/LibreCaslon-latin-ext'], stack: 'LibreCaslon, Georgia, serif' },
  Righteous: { label: 'Righteous', files: ['animation/Righteous-Regular'], stack: 'Righteous, "Helvetica Neue", sans-serif' },
  SpecialElite: { label: 'Special Elite', files: ['meme/SpecialElite-latin', 'meme/SpecialElite-latin-ext'], stack: 'SpecialElite, "Courier New", monospace' },
  SpaceMono: { label: 'Space Mono', files: ['animation/SpaceMono-Bold'], stack: 'SpaceMono, "Courier New", monospace' },
  PressStart2P: { label: 'Press Start 2P', files: ['meme/PressStart2P-latin', 'meme/PressStart2P-latin-ext'], stack: 'PressStart2P, monospace' },
  system: { label: 'Font of this device', files: [], stack: '"Helvetica Neue", Arial, "Segoe UI", sans-serif' },
};
const RANGE = {
  '-latin': 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  '-latin-ext': 'U+0100-0130,U+0132-0151,U+0154-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113',
};
const ready = new Map();
/** Resolves once the font can be drawn. Never rejects: a missing file means the device's own font. */
export function loadFont(name) {
  const f = FONTS[name];
  if (!f?.files.length) return Promise.resolve();
  if (!ready.has(name)) {
    for (const file of f.files) {
      const [app, n] = file.split('/'), set = /-latin(-ext)?$/.exec(n)?.[0];
      document.fonts.add(new FontFace(name, `url(${FONT(app, `${n}.woff2`)}) format("woff2")`, { weight: '100 900', ...(set ? { unicodeRange: RANGE[set] } : {}) }));
    }
    ready.set(name, document.fonts.load(`40px ${name}`, 'Aa žłš').catch(() => null));
  }
  return ready.get(name);
}
export const loadFonts = () => Promise.all(Object.keys(FONTS).map(loadFont));

const BASE = {
  font: 'Inter', size: 5.6, bold: true, italic: false, upper: false, spacing: 0, color: '#ffffff',
  outline: 0, outlineColor: '#000000', shadow: 0, glow: 0, glowColor: '#ffffff',
  box: 'none', boxColor: '#000000', boxOpacity: 0.7, radius: 0.2,      // box: none | line | block | bar
  place: 2, margin: 6, width: 86, lineHeight: 1.22,                    // place: number pad, 2 = bottom centre
  words: 'none', wordColor: '#ffd60a',                                 // words: none | colour | box | fill | reveal
  anim: 'none',                                                        // anim: none | fade | pop | rise
};
const s = (id, group, label, style) => ({ id, group, label, style: { ...BASE, ...style } });

export const GROUPS = [['film', 'Film and TV'], ['social', 'Social media'], ['karaoke', 'Word by word'], ['mood', 'With character']];
export const STYLES = [
  s('classic', 'film', 'Classic white', { bold: false, outline: 5, shadow: 2 }),
  s('bold', 'film', 'Bold white', { outline: 6, shadow: 0 }),
  s('cinema', 'film', 'Cinema yellow', { color: '#ffe14d', outline: 5, shadow: 3 }),
  s('box', 'film', 'Black box', { bold: false, box: 'line', boxOpacity: 0.78, radius: 0 }),
  s('soft', 'film', 'Soft box', { bold: false, box: 'block', boxOpacity: 0.55, radius: 0.35, size: 5.2 }),
  s('shadow', 'film', 'Only a shadow', { shadow: 9, size: 5.4, font: 'Inter', bold: false }),
  s('serif', 'film', 'Art house', { font: 'LibreCaslon', italic: false, shadow: 6, size: 5.4, color: '#f8f4e8' }),
  s('docu', 'film', 'Documentary', { bold: false, size: 4.6, outline: 3, place: 1, margin: 8, width: 60 }),
  s('bar', 'film', 'Full-width bar', { box: 'bar', boxOpacity: 0.72, size: 5, bold: false, margin: 4 }),
  s('caps', 'film', 'Hard of hearing', { font: 'SpaceMono', box: 'line', boxOpacity: 1, size: 4.8, radius: 0 }),
  s('reel', 'social', 'Reel', { font: 'Poppins', size: 8, outline: 9, place: 5, width: 80, anim: 'pop' }),
  s('impact', 'social', 'Big and loud', { font: 'Anton', size: 11, upper: true, bold: false, outline: 9, place: 5, width: 84, anim: 'pop', lineHeight: 1.16 }),
  s('sticker', 'social', 'Sticker', { font: 'Poppins', size: 6.6, color: '#111111', box: 'line', boxColor: '#ffffff', boxOpacity: 1, radius: 0.3, place: 5, width: 78 }),
  s('sun', 'social', 'Sunny label', { font: 'Poppins', size: 6.4, color: '#1a1a1a', box: 'line', boxColor: '#ffd60a', boxOpacity: 1, radius: 0.18, margin: 14 }),
  s('coral', 'social', 'Coral label', { font: 'Poppins', size: 6.2, box: 'block', boxColor: '#f43f5e', boxOpacity: 0.95, radius: 0.5, margin: 14, anim: 'rise' }),
  s('tall', 'social', 'Tall and tight', { font: 'BebasNeue', size: 10, upper: true, bold: false, outline: 5, shadow: 4, margin: 16, lineHeight: 1.05 }),
  s('quiet', 'social', 'Quiet corner', { font: 'Inter', size: 4.4, bold: false, shadow: 5, place: 1, margin: 7, width: 64, anim: 'fade' }),
  s('hero', 'social', 'Centre stage', { font: 'Poppins', size: 9, shadow: 7, place: 5, width: 84, anim: 'fade' }),
  s('pop', 'karaoke', 'Yellow word', { font: 'Poppins', size: 8, outline: 8, place: 5, width: 80, words: 'colour', wordColor: '#ffd60a' }),
  s('chip', 'karaoke', 'Word in a box', { font: 'Poppins', size: 7.6, outline: 5, place: 5, width: 80, words: 'box', wordColor: '#7c3aed' }),
  s('green', 'karaoke', 'Green flash', { font: 'Anton', bold: false, size: 9.6, upper: true, outline: 8, place: 5, width: 82, words: 'colour', wordColor: '#22e06b', lineHeight: 1.16 }),
  s('sing', 'karaoke', 'Karaoke', { font: 'Inter', size: 7, outline: 6, words: 'fill', wordColor: '#38bdf8', margin: 10 }),
  s('party', 'karaoke', 'Karaoke party', { font: 'Righteous', bold: false, size: 8, outline: 7, outlineColor: '#4c1d95', words: 'fill', wordColor: '#f472b6', margin: 10 }),
  s('reveal', 'karaoke', 'Appears as spoken', { font: 'Inter', size: 6.6, shadow: 6, words: 'reveal', margin: 10 }),
  s('comic', 'mood', 'Comic', { font: 'Bangers', bold: false, size: 8.4, color: '#ffeb3b', outline: 9, spacing: 3, anim: 'pop' }),
  s('neon', 'mood', 'Neon sign', { font: 'Righteous', bold: false, size: 7.4, color: '#fff0fb', glow: 14, glowColor: '#ff2bd6', margin: 10 }),
  s('ice', 'mood', 'Ice blue', { font: 'Inter', size: 6.2, color: '#e0f7ff', glow: 10, glowColor: '#22b8ff', margin: 9, anim: 'fade' }),
  s('marker', 'mood', 'Felt pen', { font: 'PermanentMarker', bold: false, size: 7.2, outline: 6, anim: 'rise' }),
  s('type', 'mood', 'Typewriter', { font: 'SpecialElite', bold: false, size: 5.8, color: '#1f1b16', box: 'line', boxColor: '#f3ead7', boxOpacity: 0.94, radius: 0, words: 'reveal', margin: 9 }),
  s('silent', 'mood', 'Silent film', { font: 'LibreCaslon', bold: false, size: 7.4, color: '#f5f0df', place: 5, width: 76, shadow: 3, anim: 'fade', lineHeight: 1.35 }),
  s('pixel', 'mood', 'Video game', { font: 'PressStart2P', bold: false, size: 4.2, box: 'block', boxColor: '#111a6b', boxOpacity: 0.95, radius: 0, margin: 7, lineHeight: 1.6, words: 'reveal' }),
  s('story', 'mood', 'Storybook', { font: 'ComicNeue', size: 6.6, color: '#3b2b6b', box: 'block', boxColor: '#fff7e6', boxOpacity: 0.95, radius: 0.5, margin: 8 }),
];
export const styleById = id => STYLES.find(x => x.id === id) || STYLES[0];

const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d), pick = (v, list) => (list.includes(v) ? v : list[0]), hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
/** A style from a file: every value within its limits. */
export function cleanStyle(x) {
  const v = { ...BASE, ...x };
  return {
    font: FONTS[v.font] ? v.font : 'Inter', size: num(v.size, 2, 20, BASE.size), bold: !!v.bold, italic: !!v.italic, upper: !!v.upper, spacing: num(v.spacing, 0, 20, 0), color: hex(v.color, '#ffffff'),
    outline: num(v.outline, 0, 20, 0), outlineColor: hex(v.outlineColor, '#000000'), shadow: num(v.shadow, 0, 20, 0), glow: num(v.glow, 0, 30, 0), glowColor: hex(v.glowColor, '#ffffff'),
    box: pick(v.box, ['none', 'line', 'block', 'bar']), boxColor: hex(v.boxColor, '#000000'), boxOpacity: num(v.boxOpacity, 0, 1, 0.7), radius: num(v.radius, 0, 0.6, 0.2),
    place: pick(+v.place, [2, 1, 3, 4, 5, 6, 7, 8, 9]), margin: num(v.margin, 0, 40, 6), width: num(v.width, 30, 100, 86), lineHeight: num(v.lineHeight, 0.9, 2, 1.22),
    words: pick(v.words, ['none', 'colour', 'box', 'fill', 'reveal']), wordColor: hex(v.wordColor, '#ffd60a'), anim: pick(v.anim, ['none', 'fade', 'pop', 'rise']),
  };
}

/** The style as a line of an .ass file. */
export function assStyle(v, [W, H]) {
  const m = Math.min(W, H) / 100, c = (h, a = 1) => `&H${Math.round((1 - a) * 255).toString(16).padStart(2, '0')}${h.slice(5)}${h.slice(3, 5)}${h.slice(1, 3)}`.toUpperCase();
  const boxed = v.box !== 'none', font = { Inter: 'Inter', Poppins: 'Poppins', system: 'Arial' }[v.font] || FONTS[v.font].label;
  const px = v.size * m, r = n => Math.round(n * 10) / 10, side = Math.round(W * (100 - v.width) / 200);
  return { W, H, line: `Style: ${['Default', font, Math.round(px * 1.2), c(v.color), c(v.wordColor), boxed ? c(v.boxColor, v.boxOpacity) : c(v.outlineColor), boxed ? c(v.boxColor, v.boxOpacity) : c('#000000', 0.5), v.bold ? -1 : 0, v.italic ? -1 : 0, 0, 0, 100, 100, r(v.spacing / 100 * px), 0, boxed ? 3 : 1, boxed ? r(px * 0.2) : r(v.outline / 100 * px), boxed ? 0 : r(v.shadow / 200 * px), v.place, side, side, Math.round(v.margin * m), 1].join(',')}` };
}
