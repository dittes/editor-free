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
    let out;
    try { out = fn(store); } catch (err) { t.abort(); db.close(); reject(err); return; }   // all or nothing
    t.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  });
}

export async function list() {
  try {
    const all = await tx('readonly', s => s.getAll());
    return (all || []).sort((a, b) => b.date - a.date);
  } catch { return []; }
}

/**
 * unsaved (true or false): for editors whose list holds the work itself, not only a way back to a file. Such an entry is
 * only ever replaced by the same document, and while it is unsaved it is not dropped to make room for others.
 */
export async function remember({ id, name, size, handle, bytes, unsaved = null }) {
  const own = unsaved !== null;
  try {
    const all = await list();
    const old = all.find(r => r.id === id) || (own ? null : all.find(r => r.name === name && r.size === size && !r.unsaved));
    const entry = { ...(old || {}), id: old?.id || id, name, size, date: Date.now(), handle: handle || old?.handle || null, bytes: handle ? null : (bytes && (own || bytes.length <= MAX_BYTES) ? bytes : null), unsaved: !!unsaved };
    await tx('readwrite', s => {
      if (old && old.id !== entry.id) s.delete(old.id);
      s.put(entry);
      for (const r of all.filter(r => r.id !== entry.id && r.id !== old?.id && !r.unsaved).slice(MAX - 1)) s.delete(r.id);
    });
    return entry.id;
  } catch (err) { console.warn('recent', err); if (own) throw err; return id; }
}

export async function setThumb(id, thumb, pages) {
  try {
    const all = await list();
    const r = all.find(x => x.id === id);
    if (!r) return;
    await tx('readwrite', s => s.put({ ...r, thumb, pages }));
  } catch { /* ignore */ }
}

/** The user chose not to save: the entry is an ordinary one from now on. */
export async function letGo(id) {
  try { const r = (await list()).find(x => x.id === id); if (r?.unsaved) await tx('readwrite', s => s.put({ ...r, unsaved: false })); } catch { /* ignore */ }
}

export async function forget(id) { try { await tx('readwrite', s => s.delete(id)); } catch { /* ignore */ } }
export async function clear() { try { await tx('readwrite', s => s.clear()); } catch { /* ignore */ } }
