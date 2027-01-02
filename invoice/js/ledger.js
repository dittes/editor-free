// ledger.js
// The overview of your own invoices, quotes and credit notes: what is open, overdue or
// paid. An entry is written when a document is saved, exported or printed. The entries are
// in localStorage (prefix invoicestudio.), a copy of each document in IndexedDB, so that it
// can be opened again long after it left the list of recent documents.

import { prefs } from './store.js';
import { today } from './labels.js';

// ─── Copies of the documents ──────────────────────────────────────────────────

const DB = 'invoicestudio-documents', STORE = 'documents';
function tx(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, x = db.transaction(STORE, mode); let out;
      try { out = fn(x.objectStore(STORE)); } catch (err) { db.close(); reject(err); return; }
      x.oncomplete = () => { db.close(); resolve(out?.result); };
      x.onerror = x.onabort = () => { db.close(); reject(x.error); };
    };
  });
}
/** Also used by repeat.js for the invoices to repeat; fails when the browser stores nothing. */
export const putCopy = (id, data) => tx('readwrite', s => s.put(data, id));
export const dropCopy = id => tx('readwrite', s => s.delete(id));
const keep = (id, data) => putCopy(id, data).catch(err => console.warn('overview', err));
/** The stored copy of a document, or null. */
export const documentOf = id => tx('readonly', s => s.get(id)).then(d => d || null, () => null);

// ─── Entries ──────────────────────────────────────────────────────────────────

const text = v => String(v ?? ''), int = v => Math.round(Number(v)) || 0, day = v => (/^\d{4}-\d\d-\d\d$/.test(v) ? v : '');
function clean(e) {
  if (!e || typeof e !== 'object' || !/^\w{4,40}$/.test(e.id) || !['invoice', 'quote', 'credit'].includes(e.kind)) return null;
  return {
    id: e.id, kind: e.kind, no: text(e.no), date: day(e.date), due: day(e.due), refNo: text(e.refNo), buyer: text(e.buyer), currency: /^[A-Z]{3}$/.test(e.currency) ? e.currency : 'EUR',
    net: int(e.net), vat: int(e.vat), gross: int(e.gross), owed: int(e.owed),
    payments: (Array.isArray(e.payments) ? e.payments : []).map(p => ({ date: day(p?.date), cents: int(p?.cents) })).filter(p => p.cents),
    reminders: (Array.isArray(e.reminders) ? e.reminders : []).map(r => ({ id: text(r?.id), date: day(r?.date), level: Math.min(3, Math.max(1, int(r?.level))) })),
  };
}
export const entries = () => { const v = prefs('ledger'); return Array.isArray(v) ? v.map(clean).filter(Boolean) : []; };
const store = list => prefs('ledger', list);
export const entry = id => entries().find(e => e.id === id) || null;

/** Called when a document leaves the app. Examples and invoices of others stay out. */
export function record(doc) {
  const d = doc.data, m = d.meta, list = entries();
  if (d.kind === 'reminder') {
    const e = list.find(x => x.id === d.claim);
    if (!e || !doc.ownNumber) return;
    const r = { id: d.docId, date: m.date, level: d.level }, i = e.reminders.findIndex(x => x.id === r.id);
    if (i < 0) e.reminders.push(r); else e.reminders[i] = r;
    store(list);
    return;
  }
  if (!doc.ownNumber || !m.number.trim()) return;
  const s = doc.totals(), i = list.findIndex(x => x.id === d.docId), old = list[i];
  const e = clean({ ...old, id: d.docId, kind: d.kind, no: m.number.trim(), date: m.date, due: d.kind === 'quote' ? m.valid : m.due, refNo: m.refNo.trim(), buyer: d.buyer.name.trim(), currency: d.currency, net: s.net, vat: s.vat, gross: s.gross, owed: s.due });
  if (i < 0) list.push(e); else list[i] = e;
  store(list);
  keep(e.id, structuredClone(d));
}

export function update(id, fn) { const list = entries(), e = list.find(x => x.id === id); if (e) { fn(e); store(list); } }
export const pay = (id, date, cents) => update(id, e => { e.payments.push({ date, cents }); });
export const unpay = id => update(id, e => { e.payments = []; });
/** Takes an entry out; the returned function puts it back. */
export function remove(id) {
  const e = entry(id), copy = documentOf(id);
  store(entries().filter(x => x.id !== id));
  copy.then(() => dropCopy(id)).catch(() => {});
  return async () => { if (!entry(id)) store([...entries(), e]); const d = await copy; if (d) await keep(id, d); };
}

// ─── What is open ─────────────────────────────────────────────────────────────

/** Adds `open` (cents), `paidOn` and `status` to each entry: open, overdue, paid, cancelled, quote or credit. */
export function overview(list = entries(), now = today()) {
  const credits = new Map(), key = (no, cur) => `${cur}|${no}`;
  for (const e of list) if (e.kind === 'credit' && e.refNo) credits.set(key(e.refNo, e.currency), (credits.get(key(e.refNo, e.currency)) || 0) + e.gross);
  return list.map(e => {
    if (e.kind !== 'invoice') return { ...e, open: 0, paidOn: '', status: e.kind };
    const credit = credits.get(key(e.no, e.currency)) || 0, paid = e.payments.reduce((s, p) => s + p.cents, 0);
    const open = Math.max(0, e.owed - credit - paid), cancelled = credit > 0 && credit >= e.gross;
    const status = open ? (e.due && e.due < now ? 'overdue' : 'open') : cancelled ? 'cancelled' : 'paid';
    return { ...e, open, paidOn: open ? '' : e.payments.reduce((m, p) => (p.date > m ? p.date : m), ''), status };
  });
}

/** Sums per currency; credit notes count negative, quotes not at all. */
export function sums(rows) {
  const out = new Map();
  for (const e of rows) {
    if (e.kind === 'quote') continue;
    const s = out.get(e.currency) || { currency: e.currency, net: 0, vat: 0, gross: 0, open: 0, overdue: 0 }, k = e.kind === 'credit' ? -1 : 1;
    s.net += k * e.net; s.vat += k * e.vat; s.gross += k * e.gross; s.open += e.open; if (e.status === 'overdue') s.overdue += e.open;
    out.set(e.currency, s);
  }
  return [...out.values()].sort((a, b) => Math.abs(b.gross) - Math.abs(a.gross));
}

/** The rows as CSV. heads: the column names; statuses: words for the status. */
export function toCsv(rows, { heads, words, comma = false }) {
  const sep = comma ? ';' : ',';
  const amount = c => (c / 100).toFixed(2).replace('.', comma ? ',' : '.');
  // A cell starting with = or @ would run as a formula in a spreadsheet
  const cell = v => { let s = String(v ?? ''); if (/^[=+@\t\r-]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`; return /["\r\n;,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map(e => { const k = e.kind === 'credit' ? -1 : 1; return [words[e.kind], e.no, e.date, e.due, e.buyer, amount(k * e.net), amount(k * e.vat), amount(k * e.gross), amount(e.open), e.currency, e.kind === 'invoice' ? words[e.status] : '', e.paidOn]; });
  return `\ufeff${[heads, ...lines].map(l => l.map(cell).join(sep)).join('\r\n')}\r\n`;
}

// ─── Backup ───────────────────────────────────────────────────────────────────

export async function exportLedger() {
  const list = entries(), documents = {};
  for (const e of list) { const d = await documentOf(e.id); if (d) documents[e.id] = d; }
  return { ledger: list, documents };
}
export async function importLedger(b) {
  const have = new Set(entries().map(e => e.id)), extra = (Array.isArray(b?.ledger) ? b.ledger : []).map(clean).filter(e => e && !have.has(e.id));
  if (extra.length) store([...entries(), ...extra]);
  for (const e of extra) if (b.documents?.[e.id] && typeof b.documents[e.id] === 'object') await keep(e.id, b.documents[e.id]);
}
