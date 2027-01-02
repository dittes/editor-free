// check.js
// Tells what is still missing before a document can go out: the details an invoice
// needs by law (in Germany § 14 UStG) and those an e-invoice needs (EN 16931 and the
// German rules for XRechnung). Every finding points to the field that fixes it.
//   level: error   the file would be rejected or the invoice is incomplete
//          warn    allowed, but probably not what you want
//   scope: law | en (every e-invoice) | xr (XRechnung only)

import { totals } from './calc.js';
import { EU } from './labels.js';
import { buyerReference } from './einvoice.js';

const mod97 = s => { let r = 0; for (const ch of s) { const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55); r = Number(String(r) + v) % 97; } return r; };
const tight = s => String(s || '').replace(/\s/g, '').toUpperCase();

export function ibanOk(s) { const v = tight(s); return /^[A-Z]{2}\d\d[A-Z0-9]{11,30}$/.test(v) && (!v.startsWith('DE') || v.length === 22) && mod97(v.slice(4) + v.slice(0, 4)) === 1; }
export const bicOk = s => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(tight(s));
/** Leitweg-ID: coarse address, optional fine address and two check digits (ISO 7064 MOD 97-10). */
export function leitwegOk(s) { const v = tight(s); return /^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(v) && mod97(v.replace(/-/g, '')) === 1; }
const leitwegLike = s => /^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(tight(s));
export const vatIdOk = s => { const v = tight(s); return /^[A-Z]{2}[0-9A-Z+*]{2,13}$/.test(v) && (!v.startsWith('DE') || /^DE\d{9}$/.test(v)); };
export const mailOk = s => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(String(s || '').trim());
const dateOk = s => /^\d{4}-\d\d-\d\d$/.test(s);

/** @returns [{ level, scope, text, params, bind, sec }] */
export function check(data, { taken = false, missing = [] } = {}) {
  const out = [], { seller, buyer, meta: m, pay } = data, s = totals(data);
  const add = (level, scope, bind, text, params) => out.push({ level, scope, bind, text, params, sec: secOf(bind) });
  const quote = data.kind === 'quote', de = seller.country === 'DE';
  const err = (...a) => add('error', ...a), warn = (...a) => add('warn', ...a);
  // Up to 250 euros a German invoice may leave out the customer and the number
  const smallSum = de && data.currency === 'EUR' && s.gross > 0 && s.gross <= 25000 && data.kind === 'invoice';
  const law = smallSum ? warn : err;

  if (!seller.name.trim()) err('law', 'seller.name', 'Your company name is missing.');
  if (!seller.street.trim() || !seller.city.trim() || !seller.zip.trim()) err('law', 'seller.street', 'Your address is incomplete.');
  if (!buyer.name.trim()) law('law', 'buyer.name', 'The customer’s name is missing.');
  else if (!buyer.city.trim() || !buyer.zip.trim()) law('law', 'buyer.city', 'The customer’s address is incomplete.');
  if (data.kind === 'reminder') { if (!m.refNo.trim()) err('law', 'meta.refNo', 'The number of the unpaid invoice is missing.'); } else if (!m.number.trim()) law('law', 'meta.number', 'The number is missing.');
  else if (taken) warn('law', 'meta.number', 'You have already used this number for another document.');
  if (!dateOk(m.date)) err('law', 'meta.date', 'The date is missing.');
  if (!data.items.length) err('law', 'items', 'There are no items yet.');
  data.items.forEach((it, i) => {
    if (!it.name.trim()) err('law', `item.${it.id}.name`, 'Item {n} has no description.', { n: i + 1 });
    if (!it.qty) warn('law', `item.${it.id}.qty`, 'The quantity of item {n} is zero.', { n: i + 1 });
    else if (!it.price) warn('law', `item.${it.id}.price`, 'The price of item {n} is zero.', { n: i + 1 });
  });
  if (s.net < 0) err('en', 'discount.value', 'The discount is higher than the total.');
  if (missing.length) warn('law', 'design', 'These letters cannot be printed: {list}', { list: missing.slice(0, 12).join(' ') });
  if (data.kind === 'reminder') {
    if (!dateOk(m.due)) warn('law', 'meta.due', 'There is no due date.');
    if (pay.means === 'transfer' && !pay.iban.trim()) warn('en', 'pay.iban', 'There is no IBAN to pay to.');
    else if (pay.iban.trim() && !ibanOk(pay.iban)) err('en', 'pay.iban', 'The IBAN is not valid.');
    return out;
  }
  if (quote) return out;

  if (!seller.vatId.trim() && !seller.taxNo.trim()) err('law', 'seller.taxNo', 'Your tax number or VAT ID is missing.');
  if (seller.vatId.trim() && !vatIdOk(seller.vatId)) warn('en', 'seller.vatId', 'Your VAT ID does not look right.');
  if (buyer.vatId.trim() && !vatIdOk(buyer.vatId)) warn('en', 'buyer.vatId', 'The customer’s VAT ID does not look right.');
  if (m.deliveryMode === 'none' || (m.deliveryMode === 'date' && !dateOk(m.delivery)) || (m.deliveryMode === 'period' && !(dateOk(m.from) && dateOk(m.to)))) smallSum || data.kind === 'credit' ? warn('law', 'meta.delivery', 'The date of supply is missing.') : err('law', 'meta.delivery', 'The date of supply is missing.');
  if (m.deliveryMode === 'period' && dateOk(m.from) && dateOk(m.to) && m.to < m.from) err('en', 'meta.from', 'The service period ends before it starts.');
  if (data.taxMode === 'reverse' || data.taxMode === 'intra') {
    if (!seller.vatId.trim()) err('law', 'seller.vatId', 'This kind of sale needs your VAT ID.');
    if (!buyer.vatId.trim()) err('law', 'buyer.vatId', 'This kind of sale needs the customer’s VAT ID.');
  }
  if (data.taxMode === 'intra') {
    if (!EU.has(buyer.country) || buyer.country === seller.country) err('law', 'buyer.country', 'A supply within the EU needs a customer in another EU country.');
    if (m.deliveryMode === 'none') err('en', 'meta.delivery', 'The date of supply is missing.');
  }
  if (data.taxMode === 'export' && EU.has(buyer.country)) err('law', 'buyer.country', 'An export needs a customer outside the EU.');
  if (data.taxMode === 'exempt' && !data.taxReason.trim()) err('law', 'taxReason', 'Say why no VAT is charged.');
  if (data.taxMode === 'standard' && data.items.some(i => !i.vat)) warn('law', 'taxMode', 'An item has 0 % VAT. If the sale is exempt, choose the reason under “VAT”.');
  if (data.kind === 'credit' && !m.refNo.trim()) err('law', 'meta.refNo', 'Name the invoice this document corrects.');
  if (data.kind === 'invoice' && s.due > 0 && !dateOk(m.due)) warn('law', 'meta.due', 'There is no due date.');
  if (m.due && m.date && m.due < m.date) warn('law', 'meta.due', 'The due date is before the invoice date.');
  if (s.due < 0) warn('law', 'paid', 'More has been paid than the total.');

  const transfer = pay.means === 'transfer';
  if (transfer && data.kind === 'invoice' && s.due > 0) {
    if (!pay.iban.trim()) warn('en', 'pay.iban', 'There is no IBAN to pay to.');
    else if (!ibanOk(pay.iban)) err('en', 'pay.iban', 'The IBAN is not valid.');
  }
  if (transfer && data.kind === 'credit' && pay.iban.trim() && !ibanOk(pay.iban)) err('en', 'pay.iban', 'The IBAN is not valid.');
  if (pay.bic.trim() && !bicOk(pay.bic)) err('en', 'pay.bic', 'The BIC is not valid.');
  if (!pay.iban.trim() && transfer) err('xr', 'pay.iban', 'XRechnung needs an IBAN for bank transfers.');

  if (!seller.contact.trim()) err('xr', 'seller.contact', 'XRechnung needs a contact person at your company.');
  if (!/\d.*\d.*\d/.test(seller.phone)) err('xr', 'seller.phone', 'XRechnung needs your phone number.');
  if (!mailOk(seller.email)) err('xr', 'seller.email', 'XRechnung needs your e-mail address.');
  if (!buyer.zip.trim() || !buyer.city.trim()) err('xr', 'buyer.city', 'XRechnung needs the customer’s postcode and city.');
  if (!buyerReference(data)) err('xr', 'meta.buyerRef', 'XRechnung needs a reference: the Leitweg-ID for public authorities, otherwise an order or customer number.');
  if (leitwegLike(m.buyerRef) && !leitwegOk(m.buyerRef)) warn('xr', 'meta.buyerRef', 'The check digits of the Leitweg-ID are wrong.');
  if (!leitwegOk(m.buyerRef) && !mailOk(buyer.email)) err('xr', 'buyer.email', 'XRechnung needs the customer’s e-mail address.');
  return out;
}

export const secOf = b => (b.startsWith('item') ? 'item' : b.startsWith('buyer') ? 'buyer' : b.startsWith('seller') ? 'seller' : b.startsWith('pay') ? 'pay' : /^(tax|discount|shipping|paid)/.test(b) ? 'tax' : b === 'design' ? 'design' : 'doc');

/** Can this file be written? */
export const blockers = (list, target) => list.filter(i => i.level === 'error' && (target === 'pdf' ? false : target === 'xrechnung' ? true : i.scope !== 'xr'));
