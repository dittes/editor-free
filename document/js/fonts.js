// fonts.js
// Documents name fonts such as Calibri or Times New Roman that cannot be shipped with a web app.
// Each name is shown with a free font of the same letter widths (Carlito for Calibri, Liberation
// for Arial and Times …), so lines break where they do in Word. The name in the file never changes.
// The PDF embeds exactly the font shown on screen.

import { fontUrl } from './lib.js';

/** Bundled families: natural line height and ascent as fractions of the size. */
const FILES = {
  Carlito: { line: 1.2207, asc: 0.9521, kind: 'sans' },
  Caladea: { line: 1.1719, asc: 0.9, kind: 'serif' },
  LiberationSans: { line: 1.1499, asc: 0.9053, kind: 'sans' },
  LiberationSerif: { line: 1.1499, asc: 0.8911, kind: 'serif' },
  LiberationMono: { line: 1.1328, asc: 0.8325, kind: 'mono' },
  Gelasio: { line: 1.1362, asc: 0.9277, kind: 'serif' },
  Inter: { line: 1.21, asc: 0.96875, kind: 'sans' },
  DejaVuSans: { line: 1.1641, asc: 0.9282, kind: 'sans' },
};

/** The names offered in the font menu. */
export const MENU_FONTS = ['Arial', 'Calibri', 'Cambria', 'Courier New', 'Georgia', 'Inter', 'Times New Roman', 'Verdana'];

const ALIAS = {
  calibri: 'Carlito', 'calibri light': 'Carlito', carlito: 'Carlito', aptos: 'Carlito', 'aptos display': 'Carlito', candara: 'Carlito', corbel: 'Carlito', 'segoe ui': 'Carlito', 'gill sans mt': 'Carlito',
  cambria: 'Caladea', caladea: 'Caladea', 'cambria math': 'Caladea', constantia: 'Caladea',
  arial: 'LiberationSans', helvetica: 'LiberationSans', 'helvetica neue': 'LiberationSans', 'liberation sans': 'LiberationSans', arimo: 'LiberationSans',
  'times new roman': 'LiberationSerif', times: 'LiberationSerif', 'liberation serif': 'LiberationSerif', tinos: 'LiberationSerif', garamond: 'LiberationSerif', 'book antiqua': 'LiberationSerif', 'palatino linotype': 'LiberationSerif',
  'courier new': 'LiberationMono', courier: 'LiberationMono', consolas: 'LiberationMono', 'liberation mono': 'LiberationMono', cousine: 'LiberationMono', menlo: 'LiberationMono', 'cascadia code': 'LiberationMono',
  georgia: 'Gelasio', gelasio: 'Gelasio', inter: 'Inter', roboto: 'Inter', 'open sans': 'Inter',
  verdana: 'DejaVuSans', 'dejavu sans': 'DejaVuSans', tahoma: 'DejaVuSans', 'segoe ui symbol': 'DejaVuSans',
};
const SAME_WIDTH = new Set(['calibri', 'cambria', 'arial', 'helvetica', 'times new roman', 'times', 'courier new', 'courier', 'georgia', 'inter', 'carlito', 'caladea', 'gelasio', 'liberation sans', 'liberation serif', 'liberation mono', 'dejavu sans', 'arimo', 'tinos', 'cousine']);

export const FALLBACK = 'DS Fallback';
const norm = name => (name || '').trim().toLowerCase();

export function fileFor(name) {
  const n = norm(name);
  if (ALIAS[n]) return ALIAS[n];
  if (/mono|code|courier|console|typewriter/.test(n)) return 'LiberationMono';
  if (/serif|roman|times|garamond|palatino|bodoni|baskerville|century|book|minion|didot|caslon/.test(n) && !/sans/.test(n)) return 'LiberationSerif';
  return 'LiberationSans';
}
export const metrics = name => FILES[fileFor(name)];
export const lineRatio = name => metrics(name).line;
/** True when the replacement has the same letter widths as the named font. */
export const isExact = name => SAME_WIDTH.has(norm(name));
export const styleName = (b, i) => (b ? (i ? 'BoldItalic' : 'Bold') : (i ? 'Italic' : 'Regular'));

const added = new Set();
function face(family, file) {
  for (const st of ['Regular', 'Bold', 'Italic', 'BoldItalic']) {
    document.fonts.add(new FontFace(family, `url("${fontUrl(`${file}-${st}`)}")`, { weight: st.startsWith('Bold') ? '700' : '400', style: st.endsWith('Italic') ? 'italic' : 'normal', display: 'block' }));
  }
}
face(FALLBACK, 'DejaVuSans');

/** CSS font-family for a font name from a document. */
export function cssFamily(name) {
  const safe = (name || 'Calibri').replace(/["\\;{}<>]/g, '');
  const key = norm(safe);
  if (!added.has(key)) { added.add(key); face(safe, fileFor(safe)); }
  return `"${safe}","${FALLBACK}",sans-serif`;
}

/** Wait until the fonts used by the elements below root are ready to be measured. */
export async function fontsReady(root) {
  const seen = new Set();
  for (const n of root.querySelectorAll('p, span[data-r]')) {
    const c = getComputedStyle(n);
    seen.add(`${c.fontStyle} ${c.fontWeight >= 600 ? 700 : 400} 16px ${c.fontFamily}`);
  }
  if (!seen.size) seen.add(`400 16px ${cssFamily('Calibri')}`);
  await Promise.all([...seen].map(f => document.fonts.load(f, 'aÄ').catch(() => {})));
}
