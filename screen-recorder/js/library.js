// library.js
// The recordings kept in this browser (IndexedDB), and the safety net while recording:
// every second of a running recording is stored as a chunk, so a closed or crashed tab
// loses at most the last second. Stores:
//   takes   { id, name, date, duration, tracks, edit, thumb, status: 'recording' | 'ready' }
//   files   "<id>/<kind>" → Blob
//   chunks  [id, kind, n] → Blob

const DB = 'screenrecorder-library';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('takes', { keyPath: 'id' });
      req.result.createObjectStore('files');
      req.result.createObjectStore('chunks');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let dbp = null;
const db = () => (dbp ||= open().then(d => { d.onversionchange = () => { d.close(); dbp = null; }; d.onclose = () => { dbp = null; }; return d; }).catch(e => { dbp = null; throw e; }));

async function tx(stores, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error || new Error('storage'));
  });
}
const range = id => IDBKeyRange.bound([id], [id, []]);

export async function list() {
  try {
    const all = await tx('takes', 'readonly', t => t.objectStore('takes').getAll());
    return all.filter(r => r.status === 'ready').sort((a, b) => b.date - a.date);
  } catch { return []; }
}
export const get = id => tx('takes', 'readonly', t => t.objectStore('takes').get(id));

export const saveMeta = meta => tx('takes', 'readwrite', t => { t.objectStore('takes').put(meta); });

/** Stores a finished recording and drops its chunks, all or nothing. */
export const saveTake = (meta, blobs) => tx(['takes', 'files', 'chunks'], 'readwrite', t => {
  t.objectStore('takes').put(meta);
  for (const [kind, blob] of Object.entries(blobs)) t.objectStore('files').put(blob, `${meta.id}/${kind}`);
  t.objectStore('chunks').delete(range(meta.id));
});

export async function loadFiles(meta) {
  const out = {};
  for (const kind of Object.keys(meta.tracks)) {
    const blob = await tx('files', 'readonly', t => t.objectStore('files').get(`${meta.id}/${kind}`));
    if (blob) out[kind] = blob;
  }
  return out;
}

export const remove = id => tx(['takes', 'files', 'chunks'], 'readwrite', t => {
  t.objectStore('takes').delete(id);
  for (const kind of ['screen', 'camera', 'mic']) t.objectStore('files').delete(`${id}/${kind}`);
  t.objectStore('chunks').delete(range(id));
});

export const addChunk = (id, kind, n, blob) => tx('chunks', 'readwrite', t => { t.objectStore('chunks').put(blob, [id, kind, n]); });

/** A running recording holds this lock, so other tabs can tell it from a crashed one. */
export function holdLock(id) {
  if (!navigator.locks) return () => {};
  let release;
  navigator.locks.request(`screenrecorder-${id}`, () => new Promise(r => { release = r; })).catch(() => {});
  return () => release?.();
}

/**
 * Recordings that were cut off by a closed or crashed tab: [{ meta, blobs }].
 * onFreed runs when another tab lets go of a recording that is still running now.
 */
export async function interrupted(onFreed) {
  try {
    const all = (await tx('takes', 'readonly', t => t.objectStore('takes').getAll())).filter(r => r.status === 'recording');
    if (!all.length) return [];
    const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
    const out = [];
    for (const meta of all) {
      const lock = `screenrecorder-${meta.id}`;
      if (held.has(lock)) { navigator.locks.request(lock, () => {}).then(onFreed, () => {}); continue; }
      // Browsers without locks: leave anything recent alone, it may still be running in another tab
      if (!navigator.locks && Date.now() - meta.date < 12 * 3600e3) continue;
      const keys = await tx('chunks', 'readonly', t => t.objectStore('chunks').getAllKeys(range(meta.id)));
      const values = await tx('chunks', 'readonly', t => t.objectStore('chunks').getAll(range(meta.id)));
      const parts = {};
      keys.forEach(([, kind], i) => { (parts[kind] ||= []).push(values[i]); });
      if (!keys.length) { await remove(meta.id); continue; }
      const blobs = Object.fromEntries(Object.entries(parts).map(([k, list]) => [k, new Blob(list, { type: list[0].type })]));
      out.push({ meta, blobs });
    }
    return out;
  } catch (err) { console.warn('recover', err); return []; }
}

/** { usage, free } in bytes, or null when the browser does not say. */
export async function space() {
  try { const e = await navigator.storage.estimate(); return { usage: e.usage, free: e.quota - e.usage }; } catch { return null; }
}
export const persist = () => navigator.storage?.persist?.().catch(() => false);
