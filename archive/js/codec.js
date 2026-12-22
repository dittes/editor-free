// codec.js
// A small pool of workers that read and write the files of an archive.

export class ArchiveError extends Error {
  constructor(code, path = '') { super(code); this.code = code; this.path = path; }
}

const SIZE = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
const idle = [], busy = new Set(), queue = [];

function pump() {
  while (queue.length && (idle.length || busy.size < SIZE)) {
    const job = queue.shift(), w = idle.pop() || new Worker(new URL('./codec-worker.js', import.meta.url), { type: 'module' });
    const entry = { w, job };
    busy.add(entry);
    const end = keep => { busy.delete(entry); if (keep) idle.push(w); else w.terminate(); pump(); };
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) { job.onProgress?.(data.progress); return; }
      if (data.error) job.reject(new ArchiveError(data.error)); else job.resolve(data.result);
      end(true);
    };
    w.onerror = e => { e.preventDefault?.(); job.reject(new ArchiveError('worker')); end(false); };
    w.postMessage(job.data);
  }
}

export const run = (data, { onProgress, group } = {}) => new Promise((resolve, reject) => { queue.push({ data, onProgress, group, resolve, reject }); pump(); });

/** Runs fn over a list with a few at a time. The first failure stops the rest. */
export async function pool(list, fn, width = SIZE + 2) {
  let i = 0, stop = false;
  const lane = async () => { while (i < list.length && !stop) { const k = i++; try { await fn(list[k], k); } catch (e) { stop = true; throw e; } } };
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, lane));
}

/** Stops the work of one group (an AbortController-like token object). */
export function cancel(group) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].group === group) queue.splice(i, 1)[0].reject(new ArchiveError('cancelled'));
  for (const b of [...busy]) if (b.job.group === group) { b.w.terminate(); busy.delete(b); b.job.reject(new ArchiveError('cancelled')); }
  pump();
}
