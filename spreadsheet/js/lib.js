// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin. The formula engine and the SVG charts are plain modules
// with no dependencies; SheetJS (spreadsheet files), pdf-lib with fontkit (PDF
// export) and fflate (zip) load the first time they are needed.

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

/** SheetJS: reads and writes .xlsx, .xls, .ods, .csv. */
export const xlsx = once(() => import(`${V}/xlsx/xlsx.mjs`));
/** fflate: zip and unzip (used to add cell styles and frozen panes to .xlsx files). */
export const fflate = once(() => import(`${V}/fflate/fflate.js`));
/** pdf-lib: PDF export. */
export const pdfLib = once(() => import(`${V}/pdf-lib/pdf-lib.esm.min.js`));
/** fontkit: embeds the Inter font in PDFs, so every language prints correctly. */
// ?v=2: vendor files are cached first by the service worker; raise it when fontkit changes.
export const fontkit = once(async () => { await loadClassicScript(`${V}/pdf-lib/fontkit.umd.min.js?v=2`); return window.fontkit; });
export const font = once(async () => {
  const [r, b] = await Promise.all(['Inter-Regular.ttf', 'Inter-Bold.ttf'].map(f => fetch(`${V}/fonts/${f}`).then(x => { if (!x.ok) throw new Error(f); return x.arrayBuffer(); })));
  return { regular: new Uint8Array(r), bold: new Uint8Array(b) };
});
