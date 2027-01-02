// contacts.js
// What the app remembers between documents, only in this browser: your company,
// customers, products and the numbers already used.

import { prefs } from './store.js';
import { nextNumber, firstNumber, uid } from './doc.js';

/** Your company: party, logo, bank details, tax treatment and design for new documents. */
export const company = () => prefs('company');
export function saveCompany(data) {
  const { iban, bic, bank, holder, means, qr } = data.pay;
  const { template, font, accent, size, logoScale, pageSize, foldMarks, footer, posCol } = data.style;
  prefs('company', {
    party: data.seller, logo: data.logo, currency: data.currency, taxMode: ['standard', 'small'].includes(data.taxMode) ? data.taxMode : 'standard', cashAcc: !!data.cashAcc,
    pay: { iban, bic, bank, holder, means, qr }, style: { template, font, accent, size, logoScale, pageSize, foldMarks, footer, posCol },
  });
}

const list = key => { const v = prefs(key); return Array.isArray(v) ? v : []; };
export const customers = () => list('customers');
export const products = () => list('products');

export function saveCustomer(buyer) {
  if (!buyer.name.trim()) return null;
  const all = customers();
  const same = x => (buyer.customerNo && x.customerNo === buyer.customerNo) || x.name.trim().toLowerCase() === buyer.name.trim().toLowerCase();
  const old = all.find(same);
  const entry = { ...buyer, id: old?.id || uid() };
  prefs('customers', [entry, ...all.filter(x => x !== old)].sort((a, b) => a.name.localeCompare(b.name)));
  return { entry, updated: !!old };
}
export function saveProduct(item) {
  if (!item.name.trim()) return null;
  const all = products();
  const old = all.find(x => x.name.trim().toLowerCase() === item.name.trim().toLowerCase());
  const { name, desc, sku, unit, price, vat } = item;
  const entry = { id: old?.id || uid(), name, desc, sku, unit, price, vat };
  prefs('products', [entry, ...all.filter(x => x !== old)].sort((a, b) => a.name.localeCompare(b.name)));
  return { entry, updated: !!old };
}
export const forget = (key, id) => prefs(key, list(key).filter(x => x.id !== id));

// ─── Numbers ──────────────────────────────────────────────────────────────────

const KINDS_ = ['invoice', 'quote', 'credit'];
const used = () => list('numbers');
const keyOf = (kind, no) => `${kind}|${no}`;
export const yearly = () => prefs('yearly') !== false;
const following = no => nextNumber(no, { restart: yearly() });

/** Is number a earlier than number b of the same series (RE-2026-004 and RE-2026-010)? */
function earlier(a, b) {
  const split = s => /^(.*?)(\d+)(\D*)$/s.exec(s || ''), x = split(a), y = split(b);
  return !!x && !!y && x[1] === y[1] && x[3] === y[3] && BigInt(x[2]) < BigInt(y[2]);
}

/** Take a number back that never left this computer, so that it can be used again. */
function release(all, entry) {
  const [kind] = entry.key.split('|'), no = entry.key.slice(kind.length + 1);
  if (prefs(`last.${kind}`) === no) { prefs(`last.${kind}`, entry.prev || null); if (entry.next && !prefs(`next.${kind}`)) prefs(`next.${kind}`, entry.next); }
  return all.filter(x => x !== entry).map(x => (x.prev === no && x.key.startsWith(`${kind}|`) ? { ...x, prev: entry.prev } : x));
}

/** Keeps the list of used numbers in step with a document. A number counts from the moment
    the document is really in use: it has a customer or an item, or you typed the number.
    Until the document is saved, exported or printed (sent) it is a draft: change the number
    and the old one is free again. */
export function trackNumber(doc, { sent = false } = {}) {
  if (!KINDS_.includes(doc.kind)) return;
  const { kind, data } = doc, no = data.meta.number.trim(), id = data.docId, key = keyOf(kind, no);
  let all = used();
  const draft = all.find(x => x.id === id && x.draft);
  // An example counts only with another number than the one it came with
  const own = doc.ownNumber || (data.origin?.type === 'sample' && no !== (data.origin.number ?? doc.startNo));
  if (!own && !draft) return;
  const inUse = own && no && (sent || doc.numberChanged || data.buyer.name.trim() || data.items.some(i => i.name.trim()));
  if (draft && draft.key === key && inUse) { if (sent) prefs('numbers', all.map(x => (x === draft ? { key, id } : x))); return; }
  if (draft) all = release(all, draft);
  if (inUse && !all.some(x => x.key === key)) {
    const last = prefs(`last.${kind}`), next = prefs(`next.${kind}`), typed = doc.numberChanged, after = following(last);
    const planned = !!next && (no === next || earlier(next, no)), ahead = !last || no === after || earlier(last, no) || earlier(after, no);
    all = [...all, { key, id, ...(sent ? {} : { draft: true, auto: !typed, prev: last, next }) }];
    // Finishing an older document must not turn the count back, typing a number may
    if (/\d/.test(no) && (typed || planned || ahead)) prefs(`last.${kind}`, no);
    if (planned || (typed && /\d/.test(no))) prefs(`next.${kind}`, null);
  } else if (!draft) return;
  prefs('numbers', all.slice(-3000));
}
/** The number of a deleted draft can be used again. */
export function releaseDraft(docId) { const all = used(), x = all.find(e => e.id === docId && e.draft); if (x) prefs('numbers', release(all, x)); }
/** Did the app choose the number of this document? */
export const autoNumber = doc => doc.numberSuggested || !!used().find(x => x.id === doc.data.docId && x.draft && x.auto && x.key === keyOf(doc.kind, doc.data.meta.number.trim()));

export const isUsed = (kind, no) => used().some(x => x.key === keyOf(kind, no.trim()));
/** True when another document has the same number. */
export const numberTaken = doc => { const x = used().find(n => n.key === keyOf(doc.kind, doc.data.meta.number.trim())); return !!x && x.id !== doc.data.docId; };

export function suggestNumber(kind, lang, openDocs = []) {
  if (!KINDS_.includes(kind)) return '';   // a payment reminder has no number
  let no = prefs(`next.${kind}`) || following(prefs(`last.${kind}`)) || firstNumber(kind, lang);
  const taken = new Set([...used().map(x => x.key), ...openDocs.map(d => keyOf(d.kind, d.data.meta.number.trim()))]);
  for (let i = 0; i < 5000 && taken.has(keyOf(kind, no)); i++) no = following(no) || `${no}-1`;
  return no;
}
/** The number the next new document gets, and whether to start at 1 again each year. */
export const setNext = (kind, no) => prefs(`next.${kind}`, no.trim());
export const setYearly = on => prefs('yearly', !!on);

/** Everything above as one file, to move it to another computer. */
export const exportBook = () => ({ app: 'invoice-studio-data', version: 1, company: company(), customers: customers(), products: products(), numbers: used(), yearly: yearly(),
  last: Object.fromEntries(KINDS_.map(k => [k, prefs(`last.${k}`)])), next: Object.fromEntries(KINDS_.map(k => [k, prefs(`next.${k}`)])) });
export function importBook(b) {
  if (b?.app !== 'invoice-studio-data') return false;
  const merge = (key, extra) => { const have = list(key), names = new Set(have.map(x => x.name)); prefs(key, [...have, ...(Array.isArray(extra) ? extra : []).filter(x => x && typeof x.name === 'string' && !names.has(x.name)).map(x => ({ ...x, id: uid() }))].sort((a, z) => a.name.localeCompare(z.name))); };
  if (b.company?.party && !company()) prefs('company', b.company);
  merge('customers', b.customers); merge('products', b.products);
  const keys = new Set(used().map(x => x.key));
  prefs('numbers', [...used(), ...(Array.isArray(b.numbers) ? b.numbers : []).filter(x => typeof x?.key === 'string' && !keys.has(x.key))].slice(-3000));
  for (const k of KINDS_) {
    if (!prefs(`next.${k}`) && !prefs(`last.${k}`) && typeof b.next?.[k] === 'string') prefs(`next.${k}`, b.next[k]);
    if (!prefs(`last.${k}`) && typeof b.last?.[k] === 'string') prefs(`last.${k}`, b.last[k]);
  }
  if (b.yearly === false && prefs('yearly') === null) setYearly(false);
  return true;
}
