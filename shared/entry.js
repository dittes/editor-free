// entry.js (shared): hands files from an entry page (e.g. /merge-pdf/) to an editor.
//  - The entry page calls send(files) and opens the editor with ?task=<name>&files=<id>.
//  - The editor calls registerEntry({ tasks, active }); the matching task gets the files.
// The files stay in this browser (IndexedDB) and are deleted once the editor has them.

const DB = 'editorfree-entry', STORE = 'files';
const IN_MEMORY = 100 * 1024 * 1024; // up to here files are kept as plain bytes, copied to memory and deleted at once
const STALE = 60 * 60 * 1000;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = t.onabort = () => reject(t.error || req?.error);
    });
  } finally { db.close(); }
}

const remove = id => run('readwrite', s => s.delete(id)).catch(() => {});

/** Deletes files that no editor picked up, and large ones whose editor is long closed. */
export async function sweep() {
  try {
    const known = await indexedDB.databases?.();
    if (known && !known.some(d => d.name === DB)) return;
    await run('readwrite', s => {
      const req = s.openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        if (Date.now() - c.value.date > STALE) c.delete();
        c.continue();
      };
    });
  } catch { /* storage is switched off */ }
}

/** Keeps the files for the editor and returns their id, or null when the browser cannot store them. */
export async function send(files) {
  await sweep();
  files = [...files];
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try {
    // Private windows in Safari store bytes, but no File. Larger files stay Files, to spare the memory.
    if (total(files) <= IN_MEMORY) files = await Promise.all(files.map(async f => ({ name: f.name, type: f.type, lastModified: f.lastModified, size: f.size, bytes: await f.arrayBuffer() })));
    await run('readwrite', s => s.put({ id, date: Date.now(), files }));
    return id;
  } catch (err) { console.warn('entry', err); return null; }
}

const total = files => files.reduce((n, f) => n + f.size, 0);

async function take(id) {
  try {
    const files = (await run('readonly', s => s.get(id)))?.files || [];
    if (total(files) > IN_MEMORY) {
      // Too big to copy: the editor reads from the stored file, so keep it until the page closes.
      addEventListener('pagehide', e => { if (!e.persisted) remove(id); });
      return files;
    }
    const copies = await Promise.all(files.map(async f => new File([f instanceof Blob ? await f.arrayBuffer() : f.bytes], f.name, { type: f.type, lastModified: f.lastModified })));
    await remove(id);
    return copies;
  } catch (err) { console.warn('entry', err); return []; }
}

/**
 * Runs the task named in the address (?task=compress), with the files chosen on the entry page.
 * tasks: { name: files => … }; a task that needs files is only run once there is something to work on.
 * noFile: names of tasks that also make sense without a file.
 * If the browser could not keep the files, the task waits until the user opens one here.
 */
export async function registerEntry({ tasks, active, noFile = [] }) {
  const q = new URLSearchParams(location.search);
  const name = q.get('task'), id = q.get('files');
  const task = Object.hasOwn(tasks, name) ? tasks[name] : null;
  sweep();
  if (!task) return;
  // A reload must not start the task again.
  q.delete('task'); q.delete('files');
  history.replaceState(history.state, '', location.pathname + (String(q) && `?${q}`) + location.hash);
  const files = id ? await take(id) : [];
  if (files.length || noFile.includes(name)) return task(files);
  if (active()) return;
  const timer = setInterval(() => {
    if (!active()) return;
    clearInterval(timer);
    task([]);
  }, 400);
}
