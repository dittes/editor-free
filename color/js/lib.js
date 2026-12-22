// lib.js
// Lazy loaders for the self-hosted PDF libraries in /shared/vendor.

const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
export const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) { resolve(window.fontkit); return; }
  const s = document.createElement('script');
  s.src = `${SHARED}/pdf-lib/fontkit.umd.min.js?v=2`;
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit'));
  document.head.append(s);
}));
export const monoFont = once(async () => new Uint8Array(await (await fetch(`${SHARED}/fonts/DejaVuSansMono.ttf`)).arrayBuffer()));
