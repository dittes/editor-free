// drafts.js
// Safety net for writers: unsaved documents are kept in this browser (IndexedDB) every few seconds,
// so a crash or a closed tab does not cost any text. A draft goes away when the document is saved or discarded.

const DB = 'documentstudio-drafts', STORE = 'drafts';

function tx(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, x = db.transaction(STORE, mode);
      let out;
      try { out = fn(x.objectStore(STORE)); } catch (err) { x.abort(); db.close(); reject(err); return; }
      x.oncomplete = () => { db.close(); resolve(out?.result); };
      x.onerror = x.onabort = () => { db.close(); reject(x.error); };
    };
  });
}

export const list = async () => { try { return ((await tx('readonly', s => s.getAll())) || []).sort((a, b) => b.date - a.date); } catch { return []; } };
export const put = draft => tx('readwrite', s => s.put({ ...draft, date: Date.now() }));
export const remove = id => tx('readwrite', s => s.delete(id)).catch(() => {});
