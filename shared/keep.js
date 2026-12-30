// keep.js (shared): keeps a copy of unsaved work in this browser, so a crash or a closed tab loses nothing.
//
//   const kept = keeper('audiostudio', { write: async doc => ({ data, files: Map(id → Blob), thumb }), busy: () => false });
//   kept.watch(doc)            when a document opens: stores it a few seconds after each change, forgets it when it is saved
//   kept.schedule(doc)         after work was restored: it has no change event yet
//   await kept.drop(id)        the document was closed or its copy is no longer wanted
//   await kept.list()          what an earlier visit left behind: [{ id, name, date, thumb, data }]
//   await kept.files(id)       its files: Map(id → Blob)
//
// data is small and written again each time; files (pictures, sound, video) never change, so each is written once.
// A document needs: id, name, dirty, and the events 'change' (detail.reason 'live' is ignored) and 'saved'.

const LONGEST = 20000;

export function keeper(app, { write, busy = () => false, delay = 3000 }) {
  const lock = id => `${app}:${id}`;
  const timers = new Map(), since = new Map(), locks = new Map(), gone = new Set();
  let full = false;

  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(`${app}-kept`, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    try {
      return await new Promise((res, rej) => {
        const tr = db.transaction(['docs', 'files'], mode), out = fn(tr.objectStore('docs'), tr.objectStore('files'));
        tr.oncomplete = () => res(out?.result);
        tr.onerror = tr.onabort = () => rej(tr.error || new Error('storage'));
      });
    } finally { db.close(); }
  }
  const range = id => IDBKeyRange.bound([id], [id, []]);

  async function store(doc) {
    since.delete(doc.id);
    try {
      const { data, files = new Map(), thumb = null } = await write(doc);
      const have = new Set((await tx('readonly', (_, f) => f.getAllKeys(range(doc.id)))).map(k => k[1]));
      if (!doc.dirty || gone.has(doc.id)) return;
      await tx('readwrite', (d, f) => {
        for (const [id, blob] of files) if (!have.has(id)) f.put(blob, [doc.id, id]);
        for (const id of have) if (!files.has(id)) f.delete([doc.id, id]);
        d.put({ id: doc.id, name: doc.name, date: Date.now(), data, thumb });
      });
    } catch (err) { console.info('keep', err); if (err?.name === 'QuotaExceededError') full = true; }
  }

  const api = {
    schedule(doc) {
      clearTimeout(timers.get(doc.id));
      if (full || gone.has(doc.id)) return;
      // Editing without a pause must not put the copy off forever
      if (!since.has(doc.id)) since.set(doc.id, Date.now());
      const wait = Math.max(200, Math.min(delay, since.get(doc.id) + LONGEST - Date.now()));
      timers.set(doc.id, setTimeout(() => {
        if (!doc.dirty || gone.has(doc.id)) return;
        if (busy()) { api.schedule(doc); return; }
        store(doc);
      }, wait));
    },
    watch(doc) {
      gone.delete(doc.id);
      // Held while the document is open, so other windows don't offer to restore it
      navigator.locks?.request(lock(doc.id), () => new Promise(r => locks.set(doc.id, r))).catch(() => {});
      doc.addEventListener('change', e => { if (e.detail?.reason !== 'live' && doc.dirty) api.schedule(doc); });
      doc.addEventListener('saved', () => { if (doc.dirty) api.schedule(doc); else api.forget(doc.id); });
      if (doc.dirty) api.schedule(doc);
    },
    async forget(id) {
      clearTimeout(timers.get(id)); since.delete(id);
      try { await tx('readwrite', (d, f) => { d.delete(id); f.delete(range(id)); }); } catch { /* nothing stored */ }
    },
    async drop(id) { gone.add(id); locks.get(id)?.(); locks.delete(id); await api.forget(id); },
    /** Store at once, e.g. in tests. */
    now: store,
    async list() {
      try {
        const all = await tx('readonly', d => d.getAll());
        const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
        return all.filter(d => !held.has(lock(d.id))).sort((a, b) => b.date - a.date);
      } catch { return []; }
    },
    async files(id) {
      const out = new Map();
      const keys = await tx('readonly', (_, f) => f.getAllKeys(range(id))), all = await tx('readonly', (_, f) => f.getAll(range(id)));
      keys.forEach((k, i) => out.set(k[1], all[i]));
      return out;
    },
  };
  return api;
}
