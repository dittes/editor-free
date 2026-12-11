// lib.js
// Lazy loaders for the self-hosted libraries, fonts and the symbol library.
// Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const opentype = once(() => import(`${V}/opentype/opentype.module.js`));
export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const symbols = once(async () => (await import(`${V}/symbols/phosphor.js`)).default);

export const fontUrl = file => `${V}/fonts/${file}`;
