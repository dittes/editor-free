// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;
const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));

/** Paper.js (core only), used for exact boolean operations on outlines. */
export const paper = once(() => new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = `${SHARED}/paper/paper-core.min.js`;
  s.onload = () => {
    const scope = window.paper;
    scope.settings.insertItems = false;
    scope.setup(new scope.Size(10, 10));
    resolve(scope);
  };
  s.onerror = () => reject(new Error('paper.js'));
  document.head.append(s);
}));

const hbModule = once(async () => WebAssembly.compile(await (await fetch(`${V}/harfbuzz/harfbuzz-subset.wasm`)).arrayBuffer()));
/** A fresh HarfBuzz subsetter (WebAssembly exports). Its memory is fixed at 64 MB, so every job gets its own. */
export async function harfbuzz() {
  const instance = await WebAssembly.instantiate(await hbModule());
  instance.exports._initialize();
  return instance.exports;
}

// WOFF2 compression takes a second or two for big fonts, so it runs in a worker.
let worker = null, seq = 0;
const jobs = new Map();
export function woff2(op, bytes) {
  if (!worker) {
    worker = new Worker(new URL('./woff2-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.out);
    };
    worker.onerror = e => {
      for (const j of jobs.values()) j.reject(new Error(e.message || 'WOFF2'));
      jobs.clear(); worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++seq;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, op, bytes });
  });
}
