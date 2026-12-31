// drafts.js (shared): unsaved work survives a crash, a closed tab or an empty battery.
//  - A few seconds after a change the work is kept in this browser (IndexedDB), and at once when the page is hidden.
//  - The draft goes away when the work is saved, undone or closed on purpose.
//  - The start screen shows what is left over from windows that are gone: put section() into it.
//
//   const drafts = keepDrafts({
//     docs: () => state.docs,            open documents (EventTargets with id, name, dirty, and 'change' and 'saved' events)
//     toDraft: doc => ({ data, blobs }), data: anything structuredClone takes; blobs: { key: Blob }, large parts that rarely change
//     open: ({ data, blobs, name, handle, recentId }) => doc,   opens it again as unsaved work; the document takes the draft over
//     changed: () => {},                 the list on the start screen is out of date
//   });
//     isDirty: doc => doc.dirty,         optional
//   drafts.track(doc) for each new document, await drafts.drop(doc) when one is closed.

import { LANG, APP_ID } from './i18n.js';
import { el, dialog, toast } from './ui.js';

const TEXT = {
  en: { title: 'Not saved yet', hint: 'This was open when the window closed. Nothing is lost.', open: 'Restore', drop: 'Discard', ask: 'Discard the unsaved work on “{name}”? This cannot be undone.', cancel: 'Cancel', gone: 'This draft can no longer be read.' },
  de: { title: 'Noch nicht gespeichert', hint: 'Das war offen, als das Fenster geschlossen wurde. Es ist nichts verloren.', open: 'Wiederherstellen', drop: 'Verwerfen', ask: 'Die ungespeicherte Arbeit an „{name}“ verwerfen? Das lässt sich nicht rückgängig machen.', cancel: 'Abbrechen', gone: 'Dieser Entwurf lässt sich nicht mehr lesen.' },
  fr: { title: 'Pas encore enregistré', hint: 'C’était ouvert quand la fenêtre s’est fermée. Rien n’est perdu.', open: 'Restaurer', drop: 'Abandonner', ask: 'Abandonner le travail non enregistré sur « {name} » ? Cette action est définitive.', cancel: 'Annuler', gone: 'Ce brouillon n’est plus lisible.' },
  es: { title: 'Aún sin guardar', hint: 'Estaba abierto cuando se cerró la ventana. No se ha perdido nada.', open: 'Restaurar', drop: 'Descartar', ask: '¿Descartar el trabajo sin guardar en «{name}»? No se puede deshacer.', cancel: 'Cancelar', gone: 'Este borrador ya no se puede leer.' },
  cs: { title: 'Zatím neuloženo', hint: 'Tohle bylo otevřené, když se okno zavřelo. Nic se neztratilo.', open: 'Obnovit', drop: 'Zahodit', ask: 'Zahodit neuloženou práci na „{name}“? Tuto akci nelze vrátit zpět.', cancel: 'Zrušit', gone: 'Tento koncept už nelze přečíst.' },
  pl: { title: 'Jeszcze niezapisane', hint: 'To było otwarte w chwili zamknięcia okna. Nic nie przepadło.', open: 'Przywróć', drop: 'Odrzuć', ask: 'Odrzucić niezapisaną pracę nad „{name}”? Tej operacji nie można cofnąć.', cancel: 'Anuluj', gone: 'Tego szkicu nie można już odczytać.' },
};
const T = TEXT[LANG] || TEXT.en;
const DELAY = 2500;

function tx(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`${APP_ID}-drafts`, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('drafts', { keyPath: 'id' }); req.result.createObjectStore('blobs'); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, x = db.transaction(['drafts', 'blobs'], mode);
      const done = f => () => { db.close(); f(); };
      let out;
      x.oncomplete = done(() => resolve(out?.result));
      x.onerror = e => reject(e.target.error);
      x.onabort = done(() => reject(x.error));
      try { out = fn(x.objectStore('drafts'), x.objectStore('blobs')); } catch (err) { x.abort(); reject(err); }
    };
  });
}
const blobRange = id => IDBKeyRange.bound([id], [id, []]);
const erase = id => tx('readwrite', (d, b) => { d.delete(id); b.delete(blobRange(id)); }).catch(() => {});

export function keepDrafts({ docs, toDraft, open, changed = () => {}, isDirty = doc => doc.dirty }) {
  const session = crypto.randomUUID?.() || Math.random().toString(36).slice(2);
  const lockName = s => `${APP_ID}-draft-${s}`;
  navigator.locks?.request(lockName(session), () => new Promise(() => {}));   // held as long as this window lives
  const timers = new Map(), stored = new Map();   // doc → timer; doc → { key: Blob } already kept
  const older = new Map();                        // restored doc → id of the draft it came from, until its own is stored
  let chain = Promise.resolve();                  // one write after the other, so a dropped draft never comes back
  const idOf = doc => `${session}-${doc.id}`;
  const next = fn => (chain = chain.then(fn, fn));

  async function eraseOlder(doc) {
    const id = older.get(doc);
    if (!id) return;
    older.delete(doc);
    await erase(id);
  }
  function write(doc) {
    clearTimeout(timers.get(doc));
    timers.delete(doc);
    return next(async () => {
      if (!isDirty(doc) || !docs().includes(doc)) return;
      const made = toDraft(doc);
      if (!made) { stored.delete(doc); return erase(idOf(doc)); }
      const { data, blobs = {} } = made, old = stored.get(doc) || {}, id = idOf(doc);
      try {
        await tx('readwrite', (d, b) => {
          for (const k of Object.keys(old)) if (!(k in blobs)) b.delete([id, k]);
          for (const [k, blob] of Object.entries(blobs)) if (old[k] !== blob) b.put(blob, [id, k]);
          d.put({ id, session, date: Date.now(), name: doc.name, handle: doc.fileHandle || null, recentId: doc.recentId || null, data });
        });
        stored.set(doc, { ...blobs });
        await eraseOlder(doc);
      } catch (err) { console.warn('draft', err); }
    });
  }
  function drop(doc) {
    clearTimeout(timers.get(doc));
    timers.delete(doc);
    stored.delete(doc);
    return next(async () => { await erase(idOf(doc)); await eraseOlder(doc); });
  }
  function soon(doc) {
    if (!isDirty(doc)) { if (stored.has(doc) || timers.has(doc) || older.has(doc)) drop(doc); return; }
    if (!timers.has(doc)) timers.set(doc, setTimeout(() => write(doc), DELAY));
  }
  const flush = () => { for (const doc of [...timers.keys()]) write(doc); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('pagehide', flush);

  async function lost() {
    try {
      const all = (await tx('readonly', d => d.getAll())) || [];
      const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
      return all.filter(d => d.session !== session && !held.has(lockName(d.session))).sort((a, b) => b.date - a.date);
    } catch { return []; }
  }

  async function restore(d) {
    try {
      const blobs = {};
      await tx('readonly', (_, b) => { b.openCursor(blobRange(d.id)).onsuccess = e => { const c = e.target.result; if (c) { blobs[c.key[1]] = c.value; c.continue(); } }; });
      const doc = await open({ ...d, blobs });
      older.set(doc, d.id);
      await write(doc);
      return doc;
    } catch (err) { console.error(err); toast(T.gone, { kind: 'error' }); return null; }
  }

  /** The box for the start screen, or null when nothing is left over. */
  async function section() {
    const list = await lost();
    if (!list.length) return null;
    return el('div.start-drafts', el('strong', T.title), el('p.field-hint', T.hint), ...list.map(d => el('div.lost-row',
      el('span.lost-name', { title: d.name }, d.name),
      el('span.lost-date', new Date(d.date).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' })),
      el('button.btn', { type: 'button', onclick: async () => {
        const yes = await dialog({ title: T.drop, width: 420, body: el('p.dlg-text', T.ask.replace('{name}', d.name)), buttons: [{ label: T.cancel, value: null }, { label: T.drop, value: true, danger: true }] });
        if (yes) { await erase(d.id); changed(); }
      } }, T.drop),
      el('button.btn.primary', { type: 'button', onclick: () => restore(d) }, T.open))));
  }

  return {
    track(doc) { doc.addEventListener('change', () => soon(doc)); doc.addEventListener('saved', () => soon(doc)); soon(doc); },
    soon, drop, flush, lost, restore, section,
  };
}
