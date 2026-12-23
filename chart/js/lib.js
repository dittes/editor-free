// lib.js
// Lazy loaders: the spreadsheet reader and the fonts of this app, and the PDF libraries in /shared/vendor.

const SHARED = new URL('../../shared/vendor', import.meta.url).href, OWN = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}
const bytes = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url); return new Uint8Array(await r.arrayBuffer()); };

export const xlsx = once(() => import(`${OWN}/xlsx/xlsx.mjs`));
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
export const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) { resolve(window.fontkit); return; }
  const s = document.createElement('script');
  s.src = `${SHARED}/pdf-lib/fontkit.umd.min.js?v=2`;
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit'));
  document.head.append(s);
}));
/** Inter for PDF files (whole font), and as small web fonts that go into SVG and HTML files. */
export const pdfFonts = once(() => Promise.all(['Regular', 'Bold'].map(w => bytes(`${OWN}/fonts/Inter-${w}.ttf`))));
export const webFonts = once(async () => {
  const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
  const [r, b] = await Promise.all(['Regular', 'Bold'].map(w => bytes(`${OWN}/fonts/Inter-${w}.woff2`)));
  return [[400, r], [700, b]].map(([w, f]) => `@font-face{font-family:"Chart Inter";font-weight:${w};src:url(data:font/woff2;base64,${b64(f)}) format("woff2")}`).join('');
});
