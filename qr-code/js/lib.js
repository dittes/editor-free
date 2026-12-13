// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;
const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const qrcodegen = once(async () => (await import(`${V}/qrcodegen/qrcodegen.js`)).default);
export const jsQR = once(async () => (await import(`${V}/jsqr/jsqr.js`)).default);
export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
