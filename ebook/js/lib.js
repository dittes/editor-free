// lib.js
// Lazy loaders for the self-hosted libraries and fonts. Nothing here leaves this origin.

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const marked = once(async () => (await import(`${V}/marked/marked.esm.js`)).marked);

export const fontUrl = file => `${V}/fonts/${file}.ttf`;
const fontCache = new Map();
export function fontBytes(file) {
  if (!fontCache.has(file)) {
    const p = fetch(fontUrl(file)).then(r => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); }).then(b => new Uint8Array(b));
    p.catch(() => fontCache.delete(file));
    fontCache.set(file, p);
  }
  return fontCache.get(file);
}
