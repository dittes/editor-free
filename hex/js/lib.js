// lib.js
// Lazy loaders. Hex Studio needs no third-party libraries: everything runs on
// native DataView, BigInt, TextDecoder and Web Crypto. Heavier pieces (the
// background worker, the format parsers, the tool dialogs) load on first use.

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const structure = once(() => import('./structure.js'));

let worker = null, seq = 0;
const jobs = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = e => {
    const { id, progress, result, error, cancelled } = e.data;
    const job = jobs.get(id);
    if (!job) return;
    if (progress !== undefined) { job.onProgress?.(progress); return; }
    jobs.delete(id);
    if (error) { const err = new Error(error); err.cancelled = cancelled; job.reject(err); } else job.resolve(result);
  };
  worker.onerror = e => { for (const j of jobs.values()) j.reject(new Error(e.message || 'Worker failed')); jobs.clear(); worker = null; };
  return worker;
}

/**
 * Run an operation in the background worker.
 * Returns a promise with a cancel() method.
 */
export function runWorker(op, payload, onProgress) {
  const id = ++seq;
  const w = getWorker();
  const p = new Promise((resolve, reject) => jobs.set(id, { resolve, reject, onProgress }));
  w.postMessage({ id, op, ...payload });
  p.cancel = () => w.postMessage({ op: 'cancel', id });
  return p;
}
