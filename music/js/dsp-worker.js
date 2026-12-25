// dsp-worker.js
// Runs dsp.js away from the page, so that long recordings don't block it.
import { run } from './dsp.js';

self.onmessage = e => {
  const { id, ...task } = e.data;
  try { const out = run(task); self.postMessage({ id, out }, Array.isArray(out) ? out.map(x => x.buffer) : []); }
  catch (err) { self.postMessage({ id, error: String(err?.message || err) }); }
};
