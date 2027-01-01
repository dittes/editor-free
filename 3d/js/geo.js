// geo.js
// The page's side of geo-worker.js: run('combine', {…}) → promise. Starts a new worker when one ran out of memory.

let worker = null, next = 1;
const waiting = new Map();

function start() {
  worker = new Worker(new URL('./geo-worker.js', import.meta.url), { type: 'module' });
  const lost = code => { const all = [...waiting.values()]; waiting.clear(); worker?.terminate(); worker = null; for (const w of all) w.reject(new GeoError(code)); };
  worker.onmessage = ({ data }) => {
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) w?.reject(new GeoError(data.error)); else w?.resolve(data.result);
    if (data.fatal) lost('memory');
  };
  worker.onerror = e => { console.warn(e.message); lost('failed'); };
}
export class GeoError extends Error { constructor(code) { super(code); this.code = code; } }

export function run(job, args = {}, transfer = []) {
  if (!worker) start();
  return new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); worker.postMessage({ id, job, args }, transfer); });
}
export const busy = () => waiting.size;
/** Stops everything that is running. */
export function stop() { const all = [...waiting.values()]; waiting.clear(); worker?.terminate(); worker = null; for (const w of all) w.reject(new GeoError('stopped')); }

/** Only the newest of many calls counts, for sliders: each call waits for the running one; older waiting ones are dropped. */
export function latest() {
  let active = false, queued = null;
  const pump = async () => {
    active = true;
    while (queued) { const q = queued; queued = null; try { q.done(await run(q.job, q.args), !!queued); } catch (err) { q.fail?.(err, !!queued); } }
    active = false;
  };
  return (job, args, done, fail) => { queued = { job, args, done, fail }; if (!active) pump(); };
}

/** What to tell the user for an error code (English; the caller translates). */
export const MESSAGES = {
  empty: 'This file has no model in it.', damaged: 'This file is damaged or not a 3D model.', large: 'This model is too large. Up to 12 million triangles can be opened.', points: 'This file only holds points, no surfaces.', packed: 'This file uses a compression that cannot be opened here.', outside: 'This file refers to other files that are missing.',
  open: 'One of the models has holes that could not be closed. Repair it first.', nothing: 'Nothing would be left.', many: 'This model has more than 500 loose pieces. Repair it first to remove crumbs.', memory: 'Not enough memory for this step. Try it with a simpler model.', failed: 'That did not work.',
};
