// recent.js (shared by all editor-free.com apps)
// Recently opened files, kept in IndexedDB in this browser only. With the
// File System Access API we keep the file handle; otherwise a copy of small files.
// Each app has its own database, named by <meta name="app-id">.

const DB = document.querySelector('meta[name="app-id"]')?.content || 'editorfree';
const STORE = 'recent', MAX = 16, MAX_BYTES = 25 * 1024 * 1024;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function list() {
  try {
    const all = await tx('readonly', s => s.getAll());
    return (all || []).sort((a, b) => b.date - a.date);
  } catch { return []; }
}

export async function remember({ id, name, size, handle, bytes }) {
  try {
    const all = await list();
    const old = all.find(r => r.id === id) || all.find(r => r.name === name && r.size === size);
    const entry = { ...(old || {}), id: old?.id || id, name, size, date: Date.now(), handle: handle || old?.handle || null, bytes: handle ? null : (bytes && bytes.length <= MAX_BYTES ? bytes : null) };
    await tx('readwrite', s => {
      if (old && old.id !== entry.id) s.delete(old.id);
      s.put(entry);
      for (const r of all.filter(r => r.id !== entry.id && r.id !== old?.id).slice(MAX - 1)) s.delete(r.id);
    });
    return entry.id;
  } catch (err) { console.warn('recent', err); return id; }
}

export async function setThumb(id, thumb, pages) {
  try {
    const all = await list();
    const r = all.find(x => x.id === id);
    if (!r) return;
    await tx('readwrite', s => s.put({ ...r, thumb, pages }));
  } catch { /* ignore */ }
}

export async function forget(id) { try { await tx('readwrite', s => s.delete(id)); } catch { /* ignore */ } }
export async function clear() { try { await tx('readwrite', s => s.clear()); } catch { /* ignore */ } }
