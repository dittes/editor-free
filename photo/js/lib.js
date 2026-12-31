// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin, so the app keeps working offline and files never leave the device.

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

/** exifr (full build): EXIF, GPS, IPTC and XMP parsing. */
export const exifr = once(async () => (await import(`${V}/exifr/exifr.esm.mjs`)).default);

/** fflate: ZIP for batch downloads. */
export const fflate = once(() => import(`${V}/fflate/fflate.js`));

/** UPNG.js (+ pako): optimised and colour-reduced PNG encoding. */
export const upng = once(async () => {
  if (!window.pako) await loadClassicScript(`${V}/upng/pako.min.js`);
  if (!window.UPNG) await loadClassicScript(`${V}/upng/UPNG.js`);
  return window.UPNG;
});

/** UTIF.js: TIFF scans. */
export const utif = once(async () => {
  if (!window.pako) await loadClassicScript(`${V}/upng/pako.min.js`);
  if (!window.UTIF) await loadClassicScript(`${V}/utif/UTIF.js`);
  return window.UTIF;
});

/** libheif (WebAssembly): decodes HEIC/HEIF photos from iPhones when the browser can't. */
export const libheif = once(async () => {
  const mod = await import(`${V}/libheif/libheif-bundle.mjs`);
  const lib = await mod.default();
  if (lib.ready) await lib.ready;
  return lib;
});
