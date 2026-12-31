// autosave.js
// Keeps a copy of unsaved animations in this browser (IndexedDB), so a crash or a closed tab loses nothing.

import { writeProject } from './formats.js';
import { onLeave, stored, notKept, isFull, RETRY } from '../../shared/safety.js';

const DB = 'animationstudio-autosave', STORE = 'docs';

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tr = db.transaction(STORE, mode), out = fn(tr.objectStore(STORE));
    tr.oncomplete = () => { db.close(); res(out?.result); };
    tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
  });
}

const timers = new Map(), waiting = new Map();   // waiting: since when an animation has changes that are not stored yet
const LONGEST = 10000;
const docs = new Map();
let full = 0;                                    // when the storage was found full

export function schedule(doc, busy, delay = 4000) {
  clearTimeout(timers.get(doc.id));
  docs.set(doc.id, doc);
  // Editing without a pause must not put the copy off forever
  if (!waiting.has(doc.id)) waiting.set(doc.id, Date.now());
  const left = Math.max(300, Math.min(delay, waiting.get(doc.id) + LONGEST - Date.now()), full + RETRY - Date.now());
  timers.set(doc.id, setTimeout(() => {
    if (doc.closed || !(doc.dirty || doc.typing)) return;
    if (busy() && !doc.typing) { schedule(doc, busy, 1500); return; }     // never in the middle of an edit
    store(doc, busy);
  }, left));
}
async function store(doc, busy = () => false) {
  clearTimeout(timers.get(doc.id));
  waiting.delete(doc.id); docs.delete(doc.id);
  try {
    const bytes = await writeProject(doc);
    if (!(doc.dirty || doc.typing) || doc.closed) return;
    await tx('readwrite', s => s.put({ id: doc.id, name: doc.name, date: Date.now(), bytes, thumb: doc.thumb || null }));
    full = 0;
    stored();
  } catch (err) {
    console.info('autosave', err);
    if (!isFull(err)) return;
    full = Date.now();
    notKept(doc.name);
    schedule(doc, busy);
  }
}
onLeave(() => { for (const doc of [...docs.values()]) if ((doc.dirty || doc.typing) && !doc.closed) store(doc); });

export async function drop(id) { clearTimeout(timers.get(id)); waiting.delete(id); docs.delete(id); try { await tx('readwrite', s => s.delete(id)); } catch { /* nothing stored */ } }

/** Mark an animation as open in this window, so other windows don't offer to restore it. */
export function hold(id) {
  let release = () => {};
  navigator.locks?.request(`animationstudio:${id}`, () => new Promise(r => { release = r; })).catch(() => {});
  return () => release();
}

/** Animations left over from an earlier visit. */
export async function list() {
  try {
    const all = (await tx('readonly', s => s.getAll())) || [];
    const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
    return all.filter(d => !held.has(`animationstudio:${d.id}`)).sort((a, b) => b.date - a.date);
  } catch { return []; }
}
