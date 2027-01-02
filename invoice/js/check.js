// check.js
// Tells what is still missing before a document can go out: the details an invoice
// needs by law (in Germany § 14 UStG) and those an e-invoice needs (EN 16931 and the
// German rules for XRechnung). Every finding points to the field that fixes it.
//   level: error   the file would be rejected or the invoice is incomplete
//          warn    allowed, but probably not what you want
//   scope: law | en (every e-invoice) | eu (those after EN 16931) | xr (XRechnung only)
//          ks (KSeF, Poland) | pp (Peppol, Belgium)

import { totals } from './calc.js';
import { EU, today } from './labels.js';
import { vatCode, nipOf, nipOk, beOf, beOk, peppolOf, peppolOk, ibanOf, ksefNoOk, needsRate, KSEF_RATES, VAT_CURRENCY } from './ids.js';
import { buyerReference } from './einvoice.js';

const mod97 = s => { let r = 0; for (const ch of s) { const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55); r = Number(String(r) + v) % 97; } return r; };
const tight = s => String(s || '').replace(/\s/g, '').toUpperCase();

export function ibanOk(s) { const v = ibanOf(s); return /^[A-Z]{2}\d\d[A-Z0-9]{11,30}$/.test(v) && (!v.startsWith('DE') || v.length === 22) && (!v.startsWith('PL') || v.length === 28) && mod97(v.slice(4) + v.slice(0, 4)) === 1; }
export const bicOk = s => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(tight(s));
/** Leitweg-ID: coarse address, optional fine address and two check digits (ISO 7064 MOD 97-10). */
export function leitwegOk(s) { const v = tight(s); return /^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(v) && mod97(v.replace(/-/g, '')) === 1; }
const leitwegLike = s => /^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(tight(s));
export const vatIdOk = s => { const v = tight(s); return /^[A-Z]{2}[0-9A-Z+*]{2,13}$/.test(v) && (!v.startsWith('DE') || /^DE\d{9}$/.test(v)); };
/** Like vatIdOk, and with the check digits of Poland and Belgium. */
const vatOk = p => vatIdOk(vatCode(p)) && (p.country !== 'PL' || nipOk(nipOf(p))) && (p.country !== 'BE' || beOk(beOf(p)));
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
  if (seller.vatId.trim() && !vatOk(seller)) warn('en', 'seller.vatId', 'Your VAT ID does not look right.');
  if (buyer.vatId.trim() && !vatOk(buyer)) warn('en', 'buyer.vatId', 'The customer’s VAT ID does not look right.');
  if (m.deliveryMode === 'none' || (m.deliveryMode === 'date' && !dateOk(m.delivery)) || (m.deliveryMode === 'period' && !(dateOk(m.from) && dateOk(m.to)))) smallSum || data.kind === 'credit' ? warn('law', 'meta.delivery', 'The date of supply is missing.') : err('law', 'meta.delivery', 'The date of supply is missing.');
  if (m.deliveryMode === 'period' && dateOk(m.from) && dateOk(m.to) && m.to < m.from) err('en', 'meta.from', 'The service period ends before it starts.');
  if (data.taxMode === 'reverse' || data.taxMode === 'intra') {
    if (!seller.vatId.trim()) err('law', 'seller.vatId', 'This kind of sale needs your VAT ID.');
    // Services from Poland to other continents need none; the standard for the EU always asks for it
    if (!buyer.vatId.trim()) err(data.taxMode === 'reverse' && seller.country === 'PL' && !EU.has(buyer.country) ? 'eu' : 'law', 'buyer.vatId', 'This kind of sale needs the customer’s VAT ID.');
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

  // VAT has to be stated in zloty in Poland and in euros in Belgium
  if (needsRate(data) && s.vat && !(m.rate > 0)) err(seller.country === 'PL' ? 'ks' : 'pp', 'meta.rate', 'Enter the exchange rate, so that the VAT can be stated in {cur}.', { cur: VAT_CURRENCY[seller.country] });

  // Poland: KSeF, structure FA(3)
  if (seller.country !== 'PL') err('ks', 'seller.country', 'KSeF is for companies in Poland. Your country is set to another one.');
  else if (!nipOk(nipOf(seller))) err('ks', 'seller.vatId', 'KSeF needs your NIP, ten digits with a correct check digit.');
  if (buyer.country === 'PL' && buyer.vatId.trim() && !nipOk(nipOf(buyer))) err('ks', 'buyer.vatId', 'The customer’s NIP is not valid.');
  else if (buyer.country === 'PL' && !buyer.vatId.trim()) warn('ks', 'buyer.vatId', 'Without a NIP the customer does not receive the invoice in KSeF. That is fine for private customers.');
  if (data.taxMode === 'standard') {
    const odd = [...data.items.map(i => [i.vat, `item.${i.id}.vat`]), ...(data.shipping.amount ? [[data.shipping.vat, 'shipping.vat']] : [])].find(([v]) => !KSEF_RATES.includes(v));
    if (odd) err('ks', odd[1], 'KSeF has no VAT rate of {rate} %.', { rate: odd[0] });
  }
  const minus = data.kind === 'invoice' && data.items.find(i => i.qty < 0);
  if (minus) warn('ks', `item.${minus.id}.qty`, 'An item has a negative quantity. KSeF expects a credit note for that.');
  if (m.date > today()) warn('ks', 'meta.date', 'KSeF does not accept an invoice before its date.');
  if (data.kind === 'credit') {
    if (!dateOk(m.refDate)) err('ks', 'meta.refDate', 'KSeF needs the date of the invoice you correct.');
    if (!m.refKsef.trim()) warn('ks', 'meta.refKsef', 'Enter the KSeF number of the invoice you correct, unless it was issued outside KSeF.');
    else if (!ksefNoOk(m.refKsef)) err('ks', 'meta.refKsef', 'The KSeF number of the corrected invoice is not valid.');
  }

  // Belgium: Peppol BIS Billing 3.0
  if (seller.country !== 'BE') err('pp', 'seller.country', 'This Peppol format is for companies in Belgium. Your country is set to another one.');
  else if (!beOk(beOf(seller))) err('pp', 'seller.vatId', 'Peppol needs your VAT number, ten digits with correct check digits.');
  else if (!peppolOk(peppolOf(seller))) err('pp', 'seller.peppol', 'Your Peppol ID is not valid.');
  if (!peppolOf(buyer)) { if (buyer.country === 'BE') err('pp', 'buyer.vatId', 'Peppol needs the customer’s VAT number.'); else err('pp', 'buyer.peppol', 'Enter the customer’s Peppol ID, for example 0208:0123456749.'); } else if (!peppolOk(peppolOf(buyer))) err('pp', 'buyer.peppol', 'The customer’s Peppol ID is not valid.');
  if (!buyerReference(data)) warn('pp', 'meta.orderNo', 'If the customer gave you an order number or a reference, enter it.');
  return out;
}

export const secOf = b => (/^meta\.refKsef$|\.peppol$/.test(b) ? 'einv' : b.startsWith('item') ? 'item' : b.startsWith('buyer') ? 'buyer' : b.startsWith('seller') ? 'seller' : b.startsWith('pay') ? 'pay' : /^(tax|discount|shipping|paid)/.test(b) ? 'tax' : b === 'design' ? 'design' : 'doc');

/** Which findings concern a format; the page alone can always be exported. */
const SCOPES = { pdf: ['law'], zugferd: ['law', 'en', 'eu'], xrechnung: ['law', 'en', 'eu', 'xr'], peppol: ['law', 'en', 'eu', 'pp'], ksef: ['law', 'en', 'ks'] };
export const concerns = (list, target) => list.filter(i => SCOPES[target].includes(i.scope));
/** Can this file be written? */
export const blockers = (list, target) => (target === 'pdf' ? [] : concerns(list, target).filter(i => i.level === 'error'));
