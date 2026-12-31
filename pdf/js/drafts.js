// drafts.js
// Safety net: unsaved work is kept in this browser (IndexedDB), so a crash or a closed tab does not cost
// anything. The files themselves are stored once, the changes every few seconds. Everything goes away when
// the document is saved or closed. Files opened with a password are never kept.

const DB = 'pdfstudio-drafts';

function tx(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('drafts', { keyPath: 'id' }); req.result.createObjectStore('files', { keyPath: 'id' }); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, x = db.transaction(['drafts', 'files'], mode);
      let out;
      try { out = fn(x.objectStore('drafts'), x.objectStore('files')); } catch (err) { x.abort(); db.close(); reject(err); return; }
      x.oncomplete = () => { db.close(); resolve(out?.result); };
      x.onerror = x.onabort = () => { db.close(); reject(x.error); };
    };
  });
}

export const list = async () => { try { return ((await tx('readonly', d => d.getAll())) || []).sort((a, b) => b.date - a.date); } catch { return []; } };

const stored = new Map();   // file id -> what was stored of it, so it is written only once

/** Stores the document. Returns false when it may not be kept, throws when the storage fails. */
export async function put(doc, session) {
  const used = new Set(doc.pages.map(p => p.src).filter(Boolean)), files = [];
  for (const [id, src] of doc.sources) {
    if (!used.has(id)) continue;
    if (src.wasEncrypted) return false;
    files.push({ id: `${doc.id}/${id}`, src: id, name: src.name, mark: src.formDirty ? Date.now() : 'original', bytes: null, get: () => doc.sourceBytes(src) });
  }
  for (const f of files) if (stored.get(f.id) !== f.mark) f.bytes = await f.get();
  const draft = {
    id: doc.id, session, name: doc.name, recentId: doc.recentId || null, date: Date.now(), pages: doc.pages, meta: doc.meta,
    files: files.map(({ id, src, name }) => ({ id, src, name })),
    assets: [...doc.assets].map(([id, a]) => ({ id, bytes: a.bytes, mime: a.mime, w: a.w, h: a.h })),
  };
  await tx('readwrite', (d, s) => { for (const f of files) if (f.bytes) s.put({ id: f.id, bytes: f.bytes }); d.put(draft); });
  for (const f of files) stored.set(f.id, f.mark);
  return true;
}

export const fileOf = async id => (await tx('readonly', (d, s) => s.get(id)))?.bytes;

export const remove = id => tx('readwrite', (d, s) => {
  d.delete(id);
  s.delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`));
}).then(() => { for (const k of stored.keys()) if (k.startsWith(`${id}/`)) stored.delete(k); }).catch(() => {});
