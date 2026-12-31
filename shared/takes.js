// takes.js (shared): a running recording is written to this browser every second, so a crash or a closed tab
// loses at most the last second of it.
//
//   const takes = takeStore('audiostudio');
//   const take = takes.start({ name, start });   any plain data that helps to rebuild it
//   take.add(chunk);                             a Blob or anything structuredClone takes
//   await take.end();                            the recording is in the document (or was thrown away)
//   for (const { info, chunks, forget } of await takes.lost()) …; await forget();

import { stored } from './safety.js';

export function takeStore(app) {
  const lock = id => `${app}-take:${id}`;
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(`${app}-takes`, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('takes', { keyPath: 'id' }); r.result.createObjectStore('chunks'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    try {
      return await new Promise((res, rej) => {
        const tr = db.transaction(['takes', 'chunks'], mode), out = fn(tr.objectStore('takes'), tr.objectStore('chunks'));
        tr.oncomplete = () => res(out?.result);
        tr.onerror = tr.onabort = () => rej(tr.error || new Error('storage'));
      });
    } finally { db.close(); }
  }
  const range = id => IDBKeyRange.bound([id], [id, []]);
  const erase = id => tx('readwrite', (t, c) => { t.delete(id); c.delete(range(id)); }).catch(() => {});

  return {
    start(info) {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      let n = 0, waiting = [], ended = false, release = () => {}, chain = tx('readwrite', t => t.put({ id, date: Date.now(), info })).catch(() => {});
      navigator.locks?.request(lock(id), () => new Promise(r => { if (ended) r(); else release = r; })).catch(() => {});
      const write = () => {
        if (!waiting.length) return;
        const part = waiting, k = n++;
        waiting = [];
        chain = chain.then(() => tx('readwrite', (_, c) => { c.put(part, [id, k]); })).then(stored).catch(err => console.info('take', err));
      };
      const timer = setInterval(write, 1000);
      addEventListener('pagehide', write);
      return {
        add(chunk) { waiting.push(chunk); },
        async end() { ended = true; clearInterval(timer); removeEventListener('pagehide', write); waiting = []; await chain; await erase(id); release(); },
      };
    },
    async lost() {
      try {
        const all = await tx('readonly', t => t.getAll());
        if (!all.length) return [];
        const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name)), out = [];
        for (const r of all) {
          if (held.has(lock(r.id))) continue;
          const chunks = (await tx('readonly', (_, c) => c.getAll(range(r.id)))).flat();
          if (chunks.length) out.push({ info: r.info, date: r.date, chunks, forget: () => erase(r.id) }); else await erase(r.id);
        }
        return out;
      } catch (err) { console.info('takes', err); return []; }
    },
  };
}
