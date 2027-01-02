// eimport.js
// Opens files: PDFs made here (with their editable data), ZUGFeRD / Factur-X PDFs,
// XRechnung and other EN 16931 XML in both syntaxes, and Invoice Studio's own JSON.
// The amounts of a foreign invoice are calculated again and compared with the file.

import { pdfLib } from './lib.js';
import { normalize, newItem } from './doc.js';
import { totals, toCents } from './calc.js';
import { unitCode, UNITS, money } from './labels.js';
import { LANG } from './i18n.js';
import { SOURCE_NAME } from './ops.js';
import { isFa, readFa } from './fa3.js';
import { defaultFormat } from './ids.js';

export class OpenError extends Error {}

/** @returns {{ data, exact, notes: [string, params?][] }}; exact = written by this app */
export async function openAny(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (head.includes('%PDF-')) return fromPdf(bytes);
  const text = decode(bytes);
  if (/^\s*[{[]/.test(text)) {
    let o; try { o = JSON.parse(text); } catch { throw new OpenError('This file is damaged.'); }
    if (o?.app === 'invoice-studio-data') return { book: o };
    if (!o?.seller || !o?.items) throw new OpenError('This is not an invoice.');
    return { data: normalize(o), exact: true, notes: [] };
  }
  return fromXml(text);
}

function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const enc = /encoding\s*=\s*["']([\w-]+)["']/.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 200)))?.[1];
  try { return new TextDecoder(enc || 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

// ─── PDF attachments ──────────────────────────────────────────────────────────

export async function attachments(bytes) {
  const { PDFDocument, PDFDict, PDFArray, PDFName, PDFString, PDFHexString, PDFRawStream, decodePDFRawStream } = await pdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) { throw new OpenError(/encrypt/i.test(e.message) ? 'This PDF is protected with a password.' : 'This file is damaged.'); }
  // A broken file can load without a catalog
  if (!(pdf.catalog instanceof PDFDict)) throw new OpenError('This file is damaged.');
  const out = new Map(), seen = new Set();
  const spec = d => {
    if (!(d instanceof PDFDict)) return;
    const n = d.lookup(PDFName.of('UF')) || d.lookup(PDFName.of('F')), ef = d.lookup(PDFName.of('EF'));
    const s = ef instanceof PDFDict && (ef.lookup(PDFName.of('F')) || ef.lookup(PDFName.of('UF')));
    if (!(s instanceof PDFRawStream)) return;
    const name = n instanceof PDFString || n instanceof PDFHexString ? n.decodeText() : 'file';
    if (!out.has(name)) try { out.set(name, decodePDFRawStream(s).decode()); } catch { /* unreadable attachment */ }
  };
  const tree = d => {
    if (!(d instanceof PDFDict) || seen.has(d)) return;
    seen.add(d);
    const names = d.lookup(PDFName.of('Names')), kids = d.lookup(PDFName.of('Kids'));
    if (names instanceof PDFArray) for (let i = 1; i < names.size(); i += 2) spec(names.lookup(i));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) tree(kids.lookup(i));
  };
  const nm = pdf.catalog.lookup(PDFName.of('Names'));
  if (nm instanceof PDFDict) tree(nm.lookup(PDFName.of('EmbeddedFiles')));
  const af = pdf.catalog.lookup(PDFName.of('AF'));
  if (af instanceof PDFArray) for (let i = 0; i < af.size(); i++) spec(af.lookup(i));
  return out;
}

async function fromPdf(bytes) {
  const files = await attachments(bytes);
  const own = files.get(SOURCE_NAME);
  if (own) try { return { data: normalize(JSON.parse(new TextDecoder().decode(own))), exact: true, notes: [] }; } catch { /* fall through to the XML */ }
  const known = ['factur-x.xml', 'xrechnung.xml', 'zugferd-invoice.xml'];
  const xml = [...files].find(([n]) => known.includes(n.toLowerCase())) || [...files].find(([n]) => /\.xml$/i.test(n));
  if (!xml) throw new OpenError('This PDF contains no e-invoice. Only PDFs from Invoice Studio and ZUGFeRD or Factur-X PDFs can be opened.');
  const res = fromXml(decode(xml[1]));
  const extra = [...files.keys()].filter(n => n !== xml[0]);
  if (extra.length) res.notes.push(['Attached files are not taken over: {list}', { list: extra.join(', ') }]);
  return res;
}

// ─── XML ──────────────────────────────────────────────────────────────────────

const kids = (n, name) => (n ? [...n.children].filter(c => c.localName === name) : []);
/** First element at a path of local names, e.g. at(n, 'Party/PostalAddress'). */
const at = (n, path) => path.split('/').reduce((e, name) => e && kids(e, name)[0], n) || null;
const txt = (n, path) => (path ? at(n, path) : n)?.textContent.trim() || '';
const n = (e, path) => { const v = parseFloat(txt(e, path)); return Number.isFinite(v) ? v : 0; };
const isoOf = s => (/^\d{8}/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : '');
const TYPES = { 381: 'credit', 384: 'credit', 396: 'credit', 261: 'credit', 83: 'credit' };

export function fromXml(text) {
  if (/<!DOCTYPE/i.test(text)) throw new OpenError('This is not an e-invoice after EN 16931.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new OpenError('This file is damaged.');
  const root = doc.documentElement;
  const r = root.localName === 'CrossIndustryInvoice' ? cii(root) : ['Invoice', 'CreditNote'].includes(root.localName) && /ubl/i.test(root.namespaceURI || '') ? ubl(root) : isFa(root) ? fa(root) : null;
  if (!r) throw new OpenError(root.localName === 'CrossIndustryDocument' ? 'This is an invoice in the old ZUGFeRD 1.0 format, which cannot be opened.' : 'This is not an e-invoice after EN 16931.');
  const { d, stated, notes, cats } = r;
  if (!d.items.length) notes.push(['The file contains totals only, no items.']);
  // One tax treatment per document here; the standard allows several
  const set = [...new Set(cats)], code = set.find(c => !['S', 'Z'].includes(c));
  d.taxMode = !code ? 'standard' : { AE: 'reverse', K: 'intra', G: 'export' }[code] || (/19 (Abs|UStG)|Kleinunternehmer|art\. ?113\b|franchise des petites|kleine onderneming/i.test(d.taxReason) ? 'small' : 'exempt');
  if (code && set.length > 1) { d.taxMode = 'standard'; notes.push(['The invoice mixes taxed and tax-free items; the reason for the exemption is only kept as text.']); d.text.outro = [d.taxReason, d.text.outro].filter(Boolean).join('\n\n'); }
  if (d.taxMode === 'standard') d.taxReason = '';
  // The app's own sentence comes back as automatic text, not as a second note
  d.lang = d.seller.country === 'AT' || d.seller.country === 'CH' ? 'de' : { DE: 'de', FR: 'fr', ES: 'es', CZ: 'cs', PL: 'pl', BE: 'nl', NL: 'nl' }[d.seller.country] || 'en';
  // The first note opens the page, the others follow after the sums
  const free = r.texts.filter(p => p && p.replace(/\s+/g, ' ') !== d.taxReason);
  d.text.intro = free[0] || '';
  d.text.outro = [d.text.outro, ...free.slice(1)].filter(Boolean).join('\n\n');
  d.eformat ||= defaultFormat(d.seller.country);
  const data = normalize(d);
  // Do our own sums agree with the file?
  const s = totals(data);
  if (Math.abs(s.gross - stated.gross) > 1) notes.push(['The amounts differ from the file: it says {a}, the items add up to {b}.', { a: money(stated.gross, data.currency, LANG), b: money(s.gross, data.currency, LANG) }]);
  const unknown = [...new Set(data.items.map(i => i.unit))].filter(u => !UNITS[u]);
  if (unknown.length) notes.push(['Units without a name are shown as their code: {list}', { list: unknown.join(', ') }]);
  return { data, exact: false, notes, stated };
}

const base = () => ({ items: [], text: { intro: '', outro: '', terms: '' }, meta: {}, seller: {}, buyer: {}, pay: { means: 'transfer' }, discount: { type: 'amount', value: 0 }, shipping: { amount: 0, vat: 0 }, taxReason: '' });

/** Unit price and discount that give the stated line amount. */
function lineOf(o, net, notes, i) {
  const it = newItem(o);
  const calc = () => { const g = Math.round(it.qty * it.price * 100); return g - Math.round(g * it.disc / 100); };
  if (Math.abs(calc() - toCents(net)) > 1) {
    const g = it.qty * it.price, pct = g ? (1 - net / g) * 100 : 0;
    if (g && pct > 0 && pct < 100) it.disc = +pct.toFixed(4);
    else if (it.qty) { it.price = Math.abs(+(net / it.qty).toFixed(6)); it.disc = 0; if (net * it.qty < 0) it.qty = -it.qty; notes.push(['The price of item {n} was worked out from its amount.', { n: i + 1 }]); }
  }
  return it;
}
/** Skonto in the notation of XRechnung becomes the two fields. */
function terms(d, s) {
  const m = /#SKONTO#TAGE=(\d+)#PROZENT=([\d.]+)#/.exec(s);
  if (m) { d.pay.skontoDays = +m[1]; d.pay.skontoPct = +m[2]; }
  d.text.terms = s.replace(/#(SKONTO|VERZUG)#[^\n]*#/g, '').trim();
}
const MEANS = { 10: 'cash', 20: 'online', 48: 'online', 54: 'online', 55: 'online', 68: 'online' };

function adjustments(d, list, notes) {
  // [{ charge, amount, rate, reason }]
  const off = list.filter(a => !a.charge), on = list.filter(a => a.charge);
  d.discount.value = +off.reduce((s, a) => s + a.amount, 0).toFixed(2);
  if (on.length) { d.shipping = { amount: +on.reduce((s, a) => s + a.amount, 0).toFixed(2), vat: on[0].rate }; if (on.length > 1) notes.push(['Several surcharges were added up: {list}', { list: on.map(a => a.reason).filter(Boolean).join(', ') }]); }
}

function cii(root) {
  const d = base(), notes = [], cats = [];
  const ex = at(root, 'ExchangedDocument'), tr = at(root, 'SupplyChainTradeTransaction');
  const ag = at(tr, 'ApplicableHeaderTradeAgreement'), de = at(tr, 'ApplicableHeaderTradeDelivery'), se = at(tr, 'ApplicableHeaderTradeSettlement');
  d.kind = TYPES[txt(ex, 'TypeCode')] || 'invoice';
  const date = (e, p) => isoOf(txt(e, `${p}/DateTimeString`));
  const m = d.meta;
  m.number = txt(ex, 'ID'); m.date = date(ex, 'IssueDateTime');
  const texts = kids(ex, 'IncludedNote').map(e => txt(e, 'Content'));
  d.currency = txt(se, 'InvoiceCurrencyCode');
  const party = e => {
    const c = at(e, 'DefinedTradeContact'), a = at(e, 'PostalTradeAddress'), reg = Object.fromEntries(kids(e, 'SpecifiedTaxRegistration').map(x => [at(x, 'ID')?.getAttribute('schemeID'), txt(x, 'ID')]));
    const u = at(e, 'URIUniversalCommunication/URIID');
    return { name: txt(e, 'Name'), contact: txt(c, 'PersonName') || txt(c, 'DepartmentName'), phone: txt(c, 'TelephoneUniversalCommunication/CompleteNumber'), email: txt(c, 'EmailURIUniversalCommunication/URIID') || (u?.getAttribute('schemeID') === 'EM' ? u.textContent.trim() : ''),
      street: txt(a, 'LineOne'), line2: [txt(a, 'LineTwo'), txt(a, 'LineThree')].filter(Boolean).join(', '), zip: txt(a, 'PostcodeCode'), city: txt(a, 'CityName'), country: txt(a, 'CountryID') || 'DE', vatId: reg.VA || '', taxNo: reg.FC || '' };
  };
  const sp = at(ag, 'SellerTradeParty'), bp = at(ag, 'BuyerTradeParty');
  d.seller = { ...party(sp), regNo: txt(sp, 'SpecifiedLegalOrganization/ID'), court: txt(sp, 'Description') };
  d.buyer = { ...party(bp), customerNo: txt(bp, 'ID') };
  m.buyerRef = txt(ag, 'BuyerReference'); m.orderNo = txt(ag, 'BuyerOrderReferencedDocument/IssuerAssignedID'); m.contractNo = txt(ag, 'ContractReferencedDocument/IssuerAssignedID');
  m.delivery = date(de, 'ActualDeliverySupplyChainEvent/OccurrenceDateTime');
  const pe = at(se, 'BillingSpecifiedPeriod');
  if (pe) { m.from = date(pe, 'StartDateTime'); m.to = date(pe, 'EndDateTime'); }
  const ref = at(se, 'InvoiceReferencedDocument'); m.refNo = txt(ref, 'IssuerAssignedID'); m.refDate = date(ref, 'FormattedIssueDateTime');
  const pt = kids(se, 'SpecifiedTradePaymentTerms');
  m.due = pt.map(e => date(e, 'DueDateDateTime')).find(Boolean) || '';
  terms(d, pt.map(e => txt(e, 'Description')).filter(Boolean).join('\n'));
  const pm = kids(se, 'SpecifiedTradeSettlementPaymentMeans'), pay = pm.find(e => txt(e, 'PayeePartyCreditorFinancialAccount/IBANID')) || pm[0];
  Object.assign(d.pay, { means: MEANS[txt(pay, 'TypeCode')] || 'transfer', iban: txt(pay, 'PayeePartyCreditorFinancialAccount/IBANID') || txt(pay, 'PayeePartyCreditorFinancialAccount/ProprietaryID'), holder: txt(pay, 'PayeePartyCreditorFinancialAccount/AccountName'), bic: txt(pay, 'PayeeSpecifiedCreditorFinancialInstitution/BICID') });
  for (const g of kids(se, 'ApplicableTradeTax')) { cats.push(txt(g, 'CategoryCode')); d.taxReason ||= txt(g, 'ExemptionReason').replace(/\s+/g, ' '); }
  adjustments(d, kids(se, 'SpecifiedTradeAllowanceCharge').map(a => ({ charge: txt(a, 'ChargeIndicator/Indicator') === 'true', amount: n(a, 'ActualAmount'), rate: n(a, 'CategoryTradeTax/RateApplicablePercent'), reason: txt(a, 'Reason') })), notes);
  kids(tr, 'IncludedSupplyChainTradeLineItem').forEach((l, i) => {
    const pr = at(l, 'SpecifiedTradeProduct'), q = at(l, 'SpecifiedLineTradeDelivery/BilledQuantity'), np = at(l, 'SpecifiedLineTradeAgreement/NetPriceProductTradePrice'), st = at(l, 'SpecifiedLineTradeSettlement');
    const bq = n(np, 'BasisQuantity') || 1;
    d.items.push(lineOf({ name: txt(pr, 'Name'), desc: [txt(pr, 'Description'), ...kids(at(l, 'AssociatedDocumentLineDocument'), 'IncludedNote').map(e => txt(e, 'Content'))].filter(Boolean).join('\n'), sku: txt(pr, 'SellerAssignedID'), qty: n(q), unit: unitCode(q?.getAttribute('unitCode') || 'C62'), price: +(n(np, 'ChargeAmount') / bq).toFixed(6), vat: n(st, 'ApplicableTradeTax/RateApplicablePercent') }, n(st, 'SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount'), notes, i));
  });
  const sum = at(se, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  d.paid = n(sum, 'TotalPrepaidAmount');
  if (kids(ag, 'AdditionalReferencedDocument').some(e => at(e, 'AttachmentBinaryObject'))) notes.push(['Attached files are not taken over: {list}', { list: kids(ag, 'AdditionalReferencedDocument').map(e => at(e, 'AttachmentBinaryObject')?.getAttribute('filename')).filter(Boolean).join(', ') }]);
  return finish(d, texts, notes, cats, toCents(n(sum, 'GrandTotalAmount')));
}

function ubl(root) {
  const d = base(), notes = [], cats = [], m = d.meta, cn = root.localName === 'CreditNote';
  d.kind = cn ? 'credit' : TYPES[txt(root, 'InvoiceTypeCode')] || 'invoice';
  m.number = txt(root, 'ID'); m.date = txt(root, 'IssueDate');
  const texts = kids(root, 'Note').map(e => e.textContent.trim().replace(/^#[A-Z]{3}#/, ''));
  d.currency = txt(root, 'DocumentCurrencyCode');
  const party = e => {
    const p = at(e, 'Party'), a = at(p, 'PostalAddress'), c = at(p, 'Contact'), le = at(p, 'PartyLegalEntity'), ep = at(p, 'EndpointID');
    const tax = kids(p, 'PartyTaxScheme'), id = vat => txt(tax.find(x => (txt(x, 'TaxScheme/ID').toUpperCase() === 'VAT') === vat), 'CompanyID');
    return { name: txt(le, 'RegistrationName') || txt(p, 'PartyName/Name'), contact: txt(c, 'Name'), phone: txt(c, 'Telephone'), email: txt(c, 'ElectronicMail') || (ep?.getAttribute('schemeID') === 'EM' ? ep.textContent.trim() : ''),
      street: txt(a, 'StreetName'), line2: [txt(a, 'AdditionalStreetName'), txt(a, 'AddressLine/Line')].filter(Boolean).join(', '), zip: txt(a, 'PostalZone'), city: txt(a, 'CityName'), country: txt(a, 'Country/IdentificationCode') || 'DE', vatId: id(true), taxNo: id(false) };
  };
  const sp = at(root, 'AccountingSupplierParty'), bp = at(root, 'AccountingCustomerParty');
  d.seller = { ...party(sp), regNo: txt(sp, 'Party/PartyLegalEntity/CompanyID'), court: txt(sp, 'Party/PartyLegalEntity/CompanyLegalForm') };
  d.buyer = { ...party(bp), customerNo: txt(bp, 'Party/PartyIdentification/ID') };
  m.buyerRef = txt(root, 'BuyerReference'); m.orderNo = txt(root, 'OrderReference/ID'); m.contractNo = txt(root, 'ContractDocumentReference/ID');
  m.refNo = txt(root, 'BillingReference/InvoiceDocumentReference/ID'); m.refDate = txt(root, 'BillingReference/InvoiceDocumentReference/IssueDate');
  m.delivery = txt(root, 'Delivery/ActualDeliveryDate'); m.from = txt(root, 'InvoicePeriod/StartDate'); m.to = txt(root, 'InvoicePeriod/EndDate');
  const pm = kids(root, 'PaymentMeans'), pay = pm.find(e => txt(e, 'PayeeFinancialAccount/ID')) || pm[0];
  m.due = txt(root, 'DueDate') || txt(pay, 'PaymentDueDate');
  terms(d, kids(root, 'PaymentTerms').map(e => txt(e, 'Note')).filter(Boolean).join('\n'));
  Object.assign(d.pay, { means: MEANS[txt(pay, 'PaymentMeansCode')] || 'transfer', iban: txt(pay, 'PayeeFinancialAccount/ID'), holder: txt(pay, 'PayeeFinancialAccount/Name'), bic: txt(pay, 'PayeeFinancialAccount/FinancialInstitutionBranch/ID') });
  for (const g of kids(at(root, 'TaxTotal'), 'TaxSubtotal')) { cats.push(txt(g, 'TaxCategory/ID')); d.taxReason ||= txt(g, 'TaxCategory/TaxExemptionReason').replace(/\s+/g, ' '); }
  adjustments(d, kids(root, 'AllowanceCharge').map(a => ({ charge: txt(a, 'ChargeIndicator') === 'true', amount: n(a, 'Amount'), rate: n(a, 'TaxCategory/Percent'), reason: txt(a, 'AllowanceChargeReason') })), notes);
  kids(root, cn ? 'CreditNoteLine' : 'InvoiceLine').forEach((l, i) => {
    const it = at(l, 'Item'), q = at(l, cn ? 'CreditedQuantity' : 'InvoicedQuantity');
    d.items.push(lineOf({ name: txt(it, 'Name'), desc: [txt(it, 'Description'), txt(l, 'Note')].filter(Boolean).join('\n'), sku: txt(it, 'SellersItemIdentification/ID'), qty: n(q), unit: unitCode(q?.getAttribute('unitCode') || 'C62'), price: +(n(l, 'Price/PriceAmount') / (n(l, 'Price/BaseQuantity') || 1)).toFixed(6), vat: n(it, 'ClassifiedTaxCategory/Percent') }, n(l, 'LineExtensionAmount'), notes, i));
  });
  const sum = at(root, 'LegalMonetaryTotal');
  d.paid = n(sum, 'PrepaidAmount');
  const files = kids(root, 'AdditionalDocumentReference').map(e => at(e, 'Attachment/EmbeddedDocumentBinaryObject')?.getAttribute('filename')).filter(Boolean);
  if (files.length) notes.push(['Attached files are not taken over: {list}', { list: files.join(', ') }]);
  return finish(d, texts, notes, cats, toCents(n(sum, 'TaxInclusiveAmount')));
}

function fa(root) {
  const d = base(), r = readFa(root, d, { kids, at, txt, n, lineOf });
  return finish(d, r.texts, r.notes, r.cats, r.gross);
}

function finish(d, texts, notes, cats, gross) {
  const m = d.meta;
  m.deliveryMode = m.from || m.to ? 'period' : m.delivery ? 'date' : 'none';
  return { d, texts, notes, cats, stated: { gross } };
}
