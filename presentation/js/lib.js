// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin. PptxGenJS (PowerPoint export), pdf-lib with fontkit (PDF
// export) and fflate (zip, PowerPoint/OpenDocument import) load when first needed.

const V = new URL('../vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

function loadClassicScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

/** PptxGenJS: writes .pptx files (bundled with its own zip library). */
export const pptxgen = once(async () => { if (!window.PptxGenJS) await loadClassicScript(`${V}/pptxgenjs/pptxgen.bundle.js`); return window.PptxGenJS; });
/** fflate: zip and unzip. */
export const fflate = once(() => import(`${V}/fflate/fflate.js`));
/** pdf-lib: PDF export. */
export const pdfLib = once(() => import(`${V}/pdf-lib/pdf-lib.esm.min.js`));
/** fontkit: embeds the deck's fonts in PDFs, so every language prints correctly. */
// ?v=2: vendor files are cached first by the service worker; raise it when fontkit changes.
export const fontkit = once(async () => { await loadClassicScript(`${V}/pdf-lib/fontkit.umd.min.js?v=2`); return window.fontkit; });

export const FONT_FILES = {
  'Inter': { regular: 'Inter-Regular.ttf', bold: 'Inter-Bold.ttf', italic: 'Inter-Italic.ttf', boldItalic: 'Inter-BoldItalic.ttf' },
  'Plus Jakarta Sans': { regular: 'PlusJakartaSans-Regular.ttf', bold: 'PlusJakartaSans-Bold.ttf' },
  'Source Serif 4': { regular: 'SourceSerif4-Regular.ttf', bold: 'SourceSerif4-Bold.ttf', italic: 'SourceSerif4-Italic.ttf' },
};

const fontCache = new Map();
/** Raw bytes of one font file. */
export function fontBytes(file) {
  if (!fontCache.has(file)) fontCache.set(file, fetch(`${V}/fonts/${file}`).then(r => { if (!r.ok) throw new Error(file); return r.arrayBuffer(); }).then(b => new Uint8Array(b)));
  return fontCache.get(file);
}

/** A font file as a data: URL (to embed fonts inside exported SVG and HTML). */
export async function fontDataUrl(file) {
  const bytes = await fontBytes(file);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:font/ttf;base64,${btoa(bin)}`;
}

export const vendorUrl = V;
