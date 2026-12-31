// fonts.js
// The bundled font families. Text is measured with fontkit from the same TTF
// files that are shown on screen (via FontFace) and embedded in the PDF, so line
// breaks and page breaks are identical in the editor and in the exported file.

import { fontkit, fontFile } from './lib.js';

export const FAMILIES = {
  inter: { label: 'Inter', file: 'Inter', css: 'RS Inter', kind: 'sans' },
  sourceSerif: { label: 'Source Serif 4', file: 'SourceSerif4', css: 'RS Source Serif', kind: 'serif' },
  plex: { label: 'IBM Plex Sans', file: 'IBMPlexSans', css: 'RS Plex Sans', kind: 'sans' },
  dejavu: { label: 'DejaVu Sans', file: 'DejaVuSans', css: 'RS DejaVu Sans', kind: 'sans' },
};

export const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
export const styleName = (b, i) => (b ? (i ? 'BoldItalic' : 'Bold') : (i ? 'Italic' : 'Regular'));
export const fileName = (fam, b, i) => `${(FAMILIES[fam] || FAMILIES.inter).file}-${styleName(b, i)}`;

/** OpenType features switched off everywhere, so screen and PDF place glyphs the same way. */
export const FEATURES = { liga: false, clig: false, calt: false, dlig: false, kern: false };

const loaded = new Map();   // fam → Promise<{Regular: fkFont, …}>
const fk = {};              // fam → {style: fontkit font}
const widthCache = new Map();

export function familyReady(fam) { return !!fk[fam]; }

/** Load a family for measuring (fontkit) and drawing on screen (FontFace). */
export function loadFamily(fam) {
  if (!FAMILIES[fam]) fam = 'inter';
  if (!loaded.has(fam)) {
    const p = (async () => {
      const kitReady = fontkit();
      const fonts = {};
      await Promise.all(STYLES.map(async st => {
        const [kit, bytes] = await Promise.all([kitReady, fontFile(`${FAMILIES[fam].file}-${st}`)]);
        fonts[st] = kit.create(bytes);
        // From the bytes: with a url() the browser downloads the same file a second time
        const face = new FontFace(FAMILIES[fam].css, bytes, {
          weight: st.startsWith('Bold') ? '700' : '400', style: st.endsWith('Italic') ? 'italic' : 'normal',
        });
        document.fonts.add(face);
        await face.load();
      }));
      fk[fam] = fonts;
      return fonts;
    })();
    p.catch(() => loaded.delete(fam));
    loaded.set(fam, p);
  }
  return loaded.get(fam);
}

export function loadFamilies(list) { return Promise.all([...new Set(list)].map(loadFamily)); }

/** Width of a string in points. */
export function measure(text, fam, bold, italic, size, tracking = 0) {
  if (!text) return 0;
  const st = styleName(bold, italic);
  const f = fk[fam]?.[st] || fk.inter?.[st];
  if (!f) return text.length * size * 0.5;
  const key = `${fam}|${st}|${text}`;
  let units = widthCache.get(key);
  if (units === undefined) {
    const run = f.layout(text, FEATURES);
    units = 0;
    for (const g of run.glyphs) units += g.advanceWidth;
    units /= f.unitsPerEm;
    if (widthCache.size > 40000) widthCache.clear();
    widthCache.set(key, units);
  }
  return units * size + tracking * [...text].length;
}

/** Ascent / descent of a family as fractions of the font size. */
export function metrics(fam) {
  const f = fk[fam]?.Regular || fk.inter?.Regular;
  if (!f) return { ascent: 0.9, descent: 0.22, cap: 0.7 };
  return { ascent: f.ascent / f.unitsPerEm, descent: -f.descent / f.unitsPerEm, cap: (f.capHeight || f.ascent * 0.7) / f.unitsPerEm };
}
