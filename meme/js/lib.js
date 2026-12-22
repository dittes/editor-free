// lib.js
// Lazy loaders for the self-hosted libraries and the shared animation code.

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}
export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const anim = once(() => import('../../shared/anim/index.js'));
