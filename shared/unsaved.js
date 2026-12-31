// unsaved.js (shared): keeps a copy of unsaved work in this browser, so a crash or a closed tab loses nothing.
//
//   const keeper = unsaved('photostudio', { write: async doc => bytes, thumb: doc => dataUrl, busy: () => false });
//   keeper.watch(doc);                    after opening: copies it a few seconds after each change, forgets it when saved
//   keeper.close(doc);                    when its tab is closed
//   (await keeper.list())                 what an earlier visit left: [{ id, name, date, bytes, thumb, extra }]
//   keeper.section(list, { t, title, open, refresh, icon, close })   the box for the start screen, null when there is nothing
//
// doc needs id, name, dirty and the events 'change' and 'saved'. Work that is open in another window is not listed.
// Styles come with the module; the words 'Discard all' and the title must be in the app's translations.

import { el } from './ui.js';

const LONGEST = 20000, MAX_AGE = 60 * 864e5;

export function unsaved(app, { write, thumb = () => null, extra = () => null, busy = () => false, delay = 3000 }) {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(`${app}-unsaved`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const tr = db.transaction('docs', mode), out = fn(tr.objectStore('docs'));
      tr.oncomplete = () => { db.close(); res(out?.result); };
      tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
    });
  }
  const docs = new Map();                 // doc → { timer, since, release, off }
  let full = false;

  function schedule(doc, wait = delay) {
    const d = docs.get(doc);
    if (!d || full) return;
    clearTimeout(d.timer);
    d.since ||= Date.now();               // working without a pause must not put the copy off forever
    d.timer = setTimeout(async () => {
      if (!docs.has(doc) || !doc.dirty) return;
      if (busy()) { schedule(doc, 1200); return; }
      d.since = 0;
      try {
        const bytes = await write(doc);
        if (docs.has(doc) && doc.dirty && bytes) await tx('readwrite', s => s.put({ id: doc.id, name: doc.name, date: Date.now(), bytes, thumb: thumb(doc), extra: extra(doc) }));
      } catch (err) { console.info('unsaved copy', err); if (err?.name === 'QuotaExceededError') full = true; }
    }, Math.max(200, Math.min(wait, d.since + LONGEST - Date.now())));
  }
  async function drop(id) { try { await tx('readwrite', s => s.delete(id)); } catch { /* nothing stored */ } }

  const api = {
    watch(doc) {
      const d = { since: 0, release: () => {} };
      docs.set(doc, d);
      navigator.locks?.request(`${app}:${doc.id}`, () => new Promise(r => { if (docs.has(doc)) d.release = r; else r(); })).catch(() => {});
      const change = e => { if (doc.dirty && !['live', 'select'].includes(e.detail?.reason) && !e.detail?.live) schedule(doc); };
      const saved = () => { if (!doc.dirty) { clearTimeout(d.timer); d.since = 0; drop(doc.id); } };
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
      d.release();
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
      const forget = async rows => { for (const r of rows) await drop(r.id); refresh(); };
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
