// library.js
// Own templates and unsaved memes, kept as .meme files in this browser's database only.

import { onLeave, stored, notKept, isFull, RETRY } from '../../shared/safety.js';

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('memestudio-library', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('templates', { keyPath: 'id' }); r.result.createObjectStore('unsaved', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tr = db.transaction(store, mode), out = fn(tr.objectStore(store));
    tr.oncomplete = () => { db.close(); res(out?.result); };
    tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
  });
}
const byDate = l => (l || []).sort((a, b) => b.date - a.date);

export const templates = {
  list: async () => { try { return byDate(await tx('templates', 'readonly', s => s.getAll())); } catch { return []; } },
  add: entry => tx('templates', 'readwrite', s => s.put(entry)),
  remove: id => tx('templates', 'readwrite', s => s.delete(id)),
};

// ─── Unsaved memes: a copy a few seconds after each change ────────────────────

const timers = new Map(), waiting = new Map();   // waiting: id → { doc, pack, since } with changes that are not stored yet
const LONGEST = 10000;
let full = 0;                                    // when the storage was found full
export function keep(doc, pack, delay = 3000) {
  clearTimeout(timers.get(doc.id));
  // Editing without a pause must not put the copy off forever
  if (!waiting.has(doc.id)) waiting.set(doc.id, { doc, pack, since: Date.now() });
  timers.set(doc.id, setTimeout(() => store(doc, pack), Math.max(200, Math.min(delay, waiting.get(doc.id).since + LONGEST - Date.now()), full + RETRY - Date.now())));
}
async function store(doc, pack) {
  clearTimeout(timers.get(doc.id)); waiting.delete(doc.id);
  if (!(doc.dirty || doc.typing) || doc.closed) return;
  try {
    const { bytes, thumb } = await pack(doc);
    if (!(doc.dirty || doc.typing) || doc.closed) return;
    await tx('unsaved', 'readwrite', s => s.put({ id: doc.id, name: doc.name, date: Date.now(), bytes, thumb }));
    full = 0;
    stored();
  } catch (err) {
    console.info('unsaved copy', err);
    if (!isFull(err)) return;
    full = Date.now();
    notKept(doc.name);
    keep(doc, pack);
  }
}
onLeave(() => { for (const { doc, pack } of [...waiting.values()]) store(doc, pack); });
export async function drop(id) { clearTimeout(timers.get(id)); waiting.delete(id); try { await tx('unsaved', 'readwrite', s => s.delete(id)); } catch { /* nothing stored */ } }

/** Mark a meme as open in this window, so other windows don't offer to restore it. */
export function hold(id) {
  let release = () => {};
  navigator.locks?.request(`memestudio:${id}`, () => new Promise(r => { release = r; })).catch(() => {});
  return () => release();
}
export async function lost() {
  try {
    const all = await tx('unsaved', 'readonly', s => s.getAll());
    const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
    return byDate(all).filter(d => !held.has(`memestudio:${d.id}`));
  } catch { return []; }
}
