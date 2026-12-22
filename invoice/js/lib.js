// lib.js
// Loaders for the self-hosted libraries and fonts. Nothing here leaves this origin.

const V = new URL('../vendor', import.meta.url).href;
const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
export const qrcodegen = once(async () => (await import(`${V}/qrcodegen/qrcodegen.js`)).default);

// ?v=2: vendor files are cached first by the service worker; raise it when fontkit changes.
export const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) { resolve(window.fontkit); return; }
  const s = document.createElement('script');
  s.src = `${SHARED}/pdf-lib/fontkit.umd.min.js?v=2`;
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit could not be loaded'));
  document.head.append(s);
}));

export const fontUrl = name => `${V}/fonts/${name}.ttf`;
const fontCache = new Map();
/** Bytes of a bundled font file, e.g. fontFile('Inter-Bold'). */
export function fontFile(name) {
  if (!fontCache.has(name)) {
    const p = fetch(fontUrl(name)).then(r => { if (!r.ok) throw new Error(`Font ${name} is missing`); return r.arrayBuffer(); }).then(b => new Uint8Array(b));
    p.catch(() => fontCache.delete(name));
    fontCache.set(name, p);
  }
  return fontCache.get(name);
}
