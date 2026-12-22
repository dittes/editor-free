// lib.js
// Lazy loaders for the self-hosted libraries, fonts and the icon library.
// Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;
const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const symbols = once(async () => (await import(`${V}/symbols/phosphor.js`)).default);
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
export const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) return resolve(window.fontkit);
  const s = document.createElement('script');
  s.src = `${SHARED}/pdf-lib/fontkit.umd.min.js?v=2`;
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit'));
  document.head.append(s);
}));

const FILES = { r: 'Inter-Regular.ttf', b: 'Inter-Bold.ttf', i: 'Inter-Italic.ttf', bi: 'Inter-BoldItalic.ttf' };
const cache = {};
/** Bytes of one Inter variant: r, b, i or bi. */
export const fontBytes = v => (cache[v] ||= once(async () => new Uint8Array(await (await fetch(`${V}/fonts/${FILES[v]}`)).arrayBuffer())))();
