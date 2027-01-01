// handoff.js (shared by all editor-free.com apps)
// Hands files from one editor to another, inside this browser only. The sending app opens
//   ../video/#handoff=<id>
// and stores the files in IndexedDB under that id; the receiving app waits for them, reads
// them once and deletes them. Nothing leaves the device.
//
//   sender:   const win = window.open(handoffUrl('video', id));  await sendHandoff(id, payload);
//   receiver: const id = handoffId();  if (id) { const payload = await takeHandoff(id); … }
//
// payload is any structured-cloneable object; Blobs and Files are fine.

const DB = 'editorfree-handoff', STORE = 'items', DAY = 24 * 60 * 60 * 1000;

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
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('storage'));
    });
  } finally { db.close(); }
}

export const newHandoffId = () => crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
export const handoffUrl = (app, id) => new URL(`../${app}/#handoff=${id}`, document.baseURI).href;

export async function sendHandoff(id, payload) {
  await cleanUp();
  const put = payload => tx('readwrite', s => s.put({ id, date: Date.now(), payload }));
  try { await put(payload); } catch (err) {
    // Private windows in Safari store bytes, but no File
    if (!payload?.files?.length) throw err;
    await put({ ...payload, files: await Promise.all(payload.files.map(async f => ({ name: f.name, type: f.type, bytes: await f.arrayBuffer() }))) });
  }
}
/** Tells a waiting receiver that nothing will come. */
export const cancelHandoff = id => tx('readwrite', s => s.put({ id, date: Date.now(), payload: null })).catch(() => {});

/** The id in this page's address, or null. Removes it from the address, so a reload starts normally. */
export function handoffId() {
  const m = /[#&]handoff=([\w-]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1];
}

/** Waits for the payload, returns it and removes it from storage. Null when it does not arrive in time. */
export async function takeHandoff(id, timeout = 120000) {
  const end = Date.now() + timeout;
  for (;;) {
    const item = await tx('readonly', s => s.get(id));
    if (item) {
      await tx('readwrite', s => s.delete(id));
      const p = item.payload;
      return p?.files ? { ...p, files: p.files.map(f => (f instanceof Blob ? f : new File([f.bytes], f.name, { type: f.type }))) } : p;
    }
    if (Date.now() > end) return null;
    await new Promise(r => setTimeout(r, 250));
  }
}

async function cleanUp() {
  const old = (await tx('readonly', s => s.getAllKeys())) || [];
  for (const id of old) {
    const item = await tx('readonly', s => s.get(id));
    if (item && Date.now() - item.date > DAY) await tx('readwrite', s => s.delete(id));
  }
}
