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

/** Paper.js (core only), used for exact joining and cutting of outlines. */
export const paper = once(() => new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = new URL('../../shared/vendor/paper/paper-core.min.js', import.meta.url).href;
  s.onload = () => {
    window.paper.settings.insertItems = false;
    window.paper.setup(new window.paper.Size(10, 10));
    resolve(window.paper);
  };
  s.onerror = () => reject(new Error('paper.js'));
  document.head.append(s);
}));
