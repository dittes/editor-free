// fonts.js
// The bundled font families. Text is measured with fontkit from the same files that
// are shown on screen and embedded in the PDF, so line breaks match exactly. Letters
// a family does not have come from DejaVu Sans; letters nobody has become a box.

import { fontkit, fontFile } from './lib.js';

export const FAMILIES = {
  inter: { label: 'Inter', file: 'Inter', css: 'IS Inter' },
  sourceSerif: { label: 'Source Serif 4', file: 'SourceSerif4', css: 'IS Source Serif' },
  plex: { label: 'IBM Plex Sans', file: 'IBMPlexSans', css: 'IS Plex Sans' },
  dejavu: { label: 'DejaVu Sans', file: 'DejaVuSans', css: 'IS DejaVu Sans' },
};
const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
const styleName = (b, i) => (b ? (i ? 'BoldItalic' : 'Bold') : (i ? 'Italic' : 'Regular'));
export const fileName = (fam, b, i) => `${(FAMILIES[fam] || FAMILIES.inter).file}-${styleName(b, i)}`;

/** Same OpenType features on screen, when measuring and in the PDF. tnum: digits of equal width line up in columns. */
export const FEATURES = { liga: false, clig: false, calt: false, dlig: false, kern: false, tnum: true };

const loaded = new Map(), fk = {}, cache = new Map();

export function loadFamily(fam) {
  if (!FAMILIES[fam]) fam = 'inter';
  if (!loaded.has(fam)) {
    const p = (async () => {
      const kitReady = fontkit(), fonts = {};
      await Promise.all(STYLES.map(async st => {
        const [kit, bytes] = await Promise.all([kitReady, fontFile(`${FAMILIES[fam].file}-${st}`)]);
        fonts[st] = kit.create(bytes);
        // From the bytes: with a url() the browser downloads the same file a second time
        const face = new FontFace(FAMILIES[fam].css, bytes, { weight: st.startsWith('Bold') ? '700' : '400', style: st.endsWith('Italic') ? 'italic' : 'normal' });
        document.fonts.add(face);
        await face.load();
      }));
      fk[fam] = fonts;
      cache.clear();
    })();
    p.catch(() => loaded.delete(fam));
    loaded.set(fam, p);
  }
  return loaded.get(fam);
}

const has = (fam, cp) => !!fk[fam]?.Regular.hasGlyphForCodePoint(cp);

/** Loads the fallback font when the text needs it. */
export async function loadFor(fam, text) {
  await loadFamily(fam);
  if (fam !== 'dejavu' && [...new Set(text)].some(ch => ch >= ' ' && !has(fam, ch.codePointAt(0)))) await loadFamily('dejavu');
}

/** Letters that no bundled font can draw. */
export const missingLetters = (fam, text) => [...new Set(text)].filter(ch => ch >= ' ' && !has(fam, ch.codePointAt(0)) && !has('dejavu', ch.codePointAt(0)));

/** Splits text into pieces that one font can draw: [{ text, fam, w }], widths at size 1. */
export function pieces(text, fam, b, i) {
  const st = styleName(b, i), key = `${fam}|${st}|${text}`;
  let out = cache.get(key);
  if (out) return out;
  out = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    let f = fam, c = ch;
    if (cp < 32) continue;
    if (!has(fam, cp)) { if (has('dejavu', cp)) f = 'dejavu'; else { c = has('dejavu', 0x25a1) ? '\u25a1' : '?'; f = c === '?' ? fam : 'dejavu'; } }
    const last = out[out.length - 1];
    if (last?.fam === f) last.text += c; else out.push({ text: c, fam: f });
  }
  for (const p of out) {
    const font = fk[p.fam]?.[st];
    if (!font) { p.w = p.text.length * 0.5; continue; }
    p.w = font.layout(p.text, FEATURES).glyphs.reduce((s, g) => s + g.advanceWidth, 0) / font.unitsPerEm;
  }
  if (cache.size > 30000) cache.clear();
  cache.set(key, out);
  return out;
}

/** Width of a string in points. */
export const measure = (text, fam, b, i, size, tracking = 0) => (text ? pieces(text, fam, b, i).reduce((s, p) => s + p.w, 0) * size + tracking * [...text].length : 0);
