// fonts.js
// The self-hosted caption fonts. Files are split into basic and extended Latin; other scripts
// and emoji fall back to the fonts of the computer.

export const FONTS = [
  ['Anton', 'Impact style', { ext: true, stack: 'Anton, Impact, "Arial Narrow Bold", sans-serif' }],
  ['Inter', 'Modern', { ext: true, stack: 'Inter, "Helvetica Neue", Arial, sans-serif' }],
  ['Bangers', 'Comic book', { ext: true, stack: 'Bangers, Impact, sans-serif' }],
  ['ComicNeue', 'Comic', { ext: true, stack: 'ComicNeue, "Comic Sans MS", cursive, sans-serif' }],
  ['PermanentMarker', 'Marker', { ext: true, stack: 'PermanentMarker, "Comic Sans MS", cursive' }],
  ['PressStart2P', 'Pixel', { ext: true, stack: 'PressStart2P, monospace' }],
  ['LibreCaslon', 'Poster', { ext: true, stack: 'LibreCaslon, Georgia, serif' }],
  ['SpecialElite', 'Typewriter', { ext: true, stack: 'SpecialElite, "Courier New", monospace' }],
];   // the extended files of ComicNeue and PermanentMarker are ours: tests/extend_fonts.py
const RANGE = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-0130,U+0132-0151,U+0154-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113',
};

const V = new URL('../vendor/fonts/', import.meta.url).href;
for (const [name, , { ext }] of FONTS) {
  for (const set of ext ? ['latin', 'latin-ext'] : ['latin']) {
    // weight 100-900: every caption uses the one cut we ship
    document.fonts.add(new FontFace(name, `url(${V}${name}-${set}.woff2) format("woff2")`, { unicodeRange: RANGE[set], weight: '100 900', display: 'swap' }));
  }
}
export const stack = name => (FONTS.find(f => f[0] === name) || FONTS[0])[2].stack;

const SAMPLE = 'Aa žłš';
const ready = new Map();
/** Resolves once a font can be drawn on a canvas. Never rejects: a missing file means the fallback is used. */
export function loadFont(name) {
  if (!ready.has(name)) ready.set(name, document.fonts.load(`40px ${name}`, SAMPLE).catch(() => null));
  return ready.get(name);
}
export const loadFonts = names => Promise.all([...new Set(names)].map(loadFont));
