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
    party: data.seller, logo: data.logo, currency: data.currency, taxMode: ['standard', 'small'].includes(data.taxMode) ? data.taxMode : 'standard',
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

const used = () => list('numbers');
/** Called when a document is saved or exported. */
export function rememberNumber(doc) {
  const no = doc.data.meta.number.trim();
  if (!no) return;
  const key = `${doc.kind}|${no}`, id = doc.data.docId;
  if (used().some(x => x.key === key)) return;
  prefs('numbers', [...used(), { key, id }].slice(-3000));
  prefs(`last.${doc.kind}`, no);
}
/** True when another document was saved under the same number. */
export const numberTaken = doc => { const x = used().find(n => n.key === `${doc.kind}|${doc.data.meta.number.trim()}`); return !!x && x.id !== doc.data.docId; };

export function suggestNumber(kind, lang, openDocs = []) {
  let no = nextNumber(prefs(`last.${kind}`)) || firstNumber(kind, lang);
  const taken = new Set([...used().map(x => x.key), ...openDocs.map(d => `${d.kind}|${d.data.meta.number}`)]);
  for (let i = 0; i < 5000 && taken.has(`${kind}|${no}`); i++) no = nextNumber(no) || `${no}-1`;
  return no;
}

/** Everything above as one file, to move it to another computer. */
export const exportBook = () => ({ app: 'invoice-studio-data', version: 1, company: company(), customers: customers(), products: products(), numbers: used(), last: Object.fromEntries(['invoice', 'quote', 'credit'].map(k => [k, prefs(`last.${k}`)])) });
export function importBook(b) {
  if (b?.app !== 'invoice-studio-data') return false;
  const merge = (key, extra) => { const have = list(key), names = new Set(have.map(x => x.name)); prefs(key, [...have, ...(Array.isArray(extra) ? extra : []).filter(x => x && typeof x.name === 'string' && !names.has(x.name)).map(x => ({ ...x, id: uid() }))].sort((a, z) => a.name.localeCompare(z.name))); };
  if (b.company?.party && !company()) prefs('company', b.company);
  merge('customers', b.customers); merge('products', b.products);
  const keys = new Set(used().map(x => x.key));
  prefs('numbers', [...used(), ...(Array.isArray(b.numbers) ? b.numbers : []).filter(x => typeof x?.key === 'string' && !keys.has(x.key))].slice(-3000));
  for (const k of ['invoice', 'quote', 'credit']) if (!prefs(`last.${k}`) && typeof b.last?.[k] === 'string') prefs(`last.${k}`, b.last[k]);
  return true;
}
