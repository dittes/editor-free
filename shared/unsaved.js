// unsaved.js (shared): keeps a copy of unsaved work in this browser, so a crash or a closed tab loses nothing.
//
//   const keeper = unsaved('photostudio', { write: async doc => bytes, thumb: doc => dataUrl, busy: () => false });
//   keeper.watch(doc);                    after opening: copies it a few seconds after each change, forgets it when saved
//   keeper.close(doc);                    when its tab is closed
//   keeper.replaces(doc, id);             after restoring: the old copy stays until the new document has one of its own
//   (await keeper.list())                 what an earlier visit left: [{ id, name, date, bytes, thumb, extra }]
//   keeper.section(list, { t, title, open, refresh, icon, close })   the box for the start screen, null when there is nothing
//
// active: () => the document in front. typing: () => true while words are typed into the document. They count as work before the box is closed; write(doc, true) then.
// doc needs id, name, dirty and the events 'change' and 'saved'. Work that is open in another window is not listed.
// Styles come with the module; the words 'Discard all' and the title must be in the app's translations.

import { el } from './ui.js';
import { onLeave, stored, notKept, isFull, askDiscard, RETRY } from './safety.js';

const LONGEST = 10000, MAX_AGE = 60 * 864e5;

export function unsaved(app, { write, thumb = () => null, extra = () => null, busy = () => false, typing = () => false, active = null, delay = 3000 }) {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(`${app}-unsaved`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const tr = db.transaction('docs', mode);
      let out;
      try { out = fn(tr.objectStore('docs')); } catch (err) { tr.abort(); db.close(); rej(err); return; }   // all or nothing
      tr.oncomplete = () => { db.close(); res(out?.result); };
      tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
    });
  }
  const docs = new Map();                 // doc → { timer, since, release, off }
  const older = new Map();                // restored doc → { id, release } of the copy it came from
  let full = 0;                           // when the storage was found full

  const work = doc => doc.dirty || docs.get(doc)?.live;     // live: typed words that are not a finished step yet
  function schedule(doc, wait = delay) {
    const d = docs.get(doc);
    if (!d) return;
    clearTimeout(d.timer);
    d.since ||= Date.now();               // working without a pause must not put the copy off forever
    d.timer = setTimeout(() => {
      if (!docs.has(doc) || !work(doc)) return;
      if (busy() && !typing() && Date.now() - d.since < LONGEST) { schedule(doc, 1200); return; }   // not in the middle of an edit, unless it takes very long
      store(doc);
    }, Math.max(200, Math.min(wait, d.since + LONGEST - Date.now()), full + RETRY - Date.now()));
  }
  async function store(doc) {
    const d = docs.get(doc);
    clearTimeout(d.timer);
    d.since = 0;
    try {
      const bytes = await write(doc, d.live);
      if (!docs.has(doc) || !work(doc) || !bytes) return;
      const row = { id: doc.id, name: doc.name, date: Date.now(), bytes, thumb: thumb(doc), extra: extra(doc) }, old = older.get(doc);
      await tx('readwrite', s => { if (old) s.delete(old.id); return s.put(row); });
      full = 0;
      stored();
      dropOlder(doc);
    } catch (err) {
      console.info('unsaved copy', err);
      if (!isFull(err)) return;
      full = Date.now();
      notKept(doc.name);
      schedule(doc);
    }
  }
  onLeave(() => { for (const [doc, d] of docs) if (d.since && work(doc)) store(doc); });
  document.addEventListener('input', () => {
    if (!typing()) return;
    for (const [doc, d] of docs) if (!active || active() === doc) { d.live = true; schedule(doc); }
  }, true);
  async function dropOlder(doc) {
    const o = older.get(doc);
    if (!o) return;
    older.delete(doc);
    await drop(o.id);
    o.release();
  }
  async function drop(id) { try { await tx('readwrite', s => s.delete(id)); } catch { /* nothing stored */ } }

  const api = {
    watch(doc) {
      const d = { since: 0, release: () => {} };
      docs.set(doc, d);
      navigator.locks?.request(`${app}:${doc.id}`, () => new Promise(r => { if (docs.has(doc)) d.release = r; else r(); })).catch(() => {});
      const clean = () => { if (!doc.dirty) { clearTimeout(d.timer); d.since = 0; drop(doc.id); dropOlder(doc); } };
      const change = e => {
        if (['live', 'select'].includes(e.detail?.reason) || e.detail?.live) return;
        d.live = false;
        if (doc.dirty) schedule(doc); else clean();      // everything was undone
      };
      const saved = () => { d.live = false; clean(); };
      doc.addEventListener('change', change); doc.addEventListener('saved', saved);
      d.off = () => { doc.removeEventListener('change', change); doc.removeEventListener('saved', saved); };
      if (doc.dirty) schedule(doc);
    },
    async close(doc) {
      const d = docs.get(doc);
      if (!d) return;
      docs.delete(doc);
      clearTimeout(d.timer); d.off();
      await drop(doc.id);
      await dropOlder(doc);
      d.release();
    },
    replaces(doc, id) {
      if (doc.id === id) return;
      const o = { id, release: () => {} };
      older.set(doc, o);
      navigator.locks?.request(`${app}:${id}`, () => new Promise(r => { if (older.get(doc) === o) o.release = r; else r(); })).catch(() => {});
      if (doc.dirty) schedule(doc, 500);
    },
    drop,
    async list() {
      try {
        const all = (await tx('readonly', s => s.getAll())) || [], old = Date.now() - MAX_AGE;
        const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
        for (const r of all) if (r.date < old) drop(r.id);
        return all.filter(r => r.date >= old && !held.has(`${app}:${r.id}`)).sort((a, b) => b.date - a.date);
      } catch { return []; }
    },
    section(list, { t, title, open: openOne, refresh, icon, close }) {
      if (!list.length) return null;
      if (!document.getElementById('unsavedCss')) document.head.append(el('style#unsavedCss', '.start-unsaved{margin-bottom:20px;padding:12px 14px;border:1px solid var(--accent);border-radius:12px;background:var(--accent-soft)}.start-unsaved .start-h{margin:0 0 8px}'));
      const forget = async rows => { if (!(await askDiscard(rows.map(r => r.name)))) return; for (const r of rows) await drop(r.id); refresh(); };
      return el('div.start-unsaved',
        el('div.start-h', el('span', t(title)), el('div.grow'), el('button.link-btn', { type: 'button', onclick: () => forget(list) }, t('Discard all'))),
        el('div.recent-grid', ...list.map(r => el('button.recent', { type: 'button', title: r.name, onclick: () => openOne(r) },
          el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon })),
          el('div.recent-name', r.name),
          el('div.recent-meta', new Date(r.date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })),
          el('span.recent-x', { 'data-tip': 'Remove from list', html: close, onclick: e => { e.stopPropagation(); forget([r]); } })))));
    },
  };
  return api;
}
