// lib.js
// Lazy loaders for the self-hosted libraries and fonts. Nothing here touches the
// network beyond this origin, so the app works offline and files stay private.

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const pdfLib = once(() => import(`${V}/pdf-lib/pdf-lib.esm.min.js`));

export const pdfjs = once(async () => {
  const mod = await import(`${V}/pdfjs/pdf.min.mjs`);
  mod.GlobalWorkerOptions.workerSrc = `${V}/pdfjs/pdf.worker.min.mjs`;
  return mod;
});

/** Open a document with pdf.js (used to import an existing resume). */
export async function openPdfjs(bytes) {
  const mod = await pdfjs();
  return mod.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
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

// ?v=2: vendor files are cached first by the service worker; raise it when fontkit changes.
export const fontkit = once(async () => {
  await loadClassicScript(`${V}/pdf-lib/fontkit.umd.min.js?v=2`);
  return window.fontkit;
});

const fontCache = new Map();
/** Bytes of a bundled font file, e.g. fontFile('Inter-Bold'). */
export function fontFile(name) {
  if (!fontCache.has(name)) {
    fontCache.set(name, fetch(`${V}/fonts/${name}.ttf`).then(r => {
      if (!r.ok) throw new Error(`Font ${name} is missing`);
      return r.arrayBuffer();
    }).then(b => new Uint8Array(b)).catch(err => { fontCache.delete(name); throw err; }));
  }
  return fontCache.get(name);
}

export const fontUrl = name => `${V}/fonts/${name}.ttf`;
