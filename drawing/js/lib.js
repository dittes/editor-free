// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const agPsd = once(() => import(`${V}/ag-psd/ag-psd.js`));
