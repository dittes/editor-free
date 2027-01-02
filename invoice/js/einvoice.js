// einvoice.js
// Writes the document as a structured e-invoice after EN 16931, in both syntaxes:
//   UN/CEFACT CII  used inside ZUGFeRD / Factur-X PDFs, also valid for XRechnung
//   UBL 2.1        the other syntax of XRechnung, and Peppol BIS Billing 3.0 (Belgium)
// The Polish structure FA(3) is not based on EN 16931 and has its own file, fa3.js.
// Comments name the business terms (BT-…, BG-…) of the standard. The rules a
// document has to meet are checked beforehand in check.js.

import { totals, TAX_MODES } from './calc.js';
import { taxNote, textOf } from './doc.js';
import { leitwegOk } from './check.js';
import { vatCode, peppolOf, beOk, beOf, ibanOf } from './ids.js';
import { vatHome } from './doc.js';

export const XRECHNUNG = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const EN16931 = 'urn:cen.eu:en16931:2017';
/** Peppol BIS Billing 3.0; the identifier is the same in all 3.x releases. */
export const PEPPOL_BIS = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
const PEPPOL = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

// ─── A tiny XML writer: x('ram:ID', { schemeID: 'VA' }, 'DE…') ────────────────

const esc = s => String(s).replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An element, or null when it has no content; empty elements are not allowed. */
export function x(name, ...rest) {
  const attrs = rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0]) && !rest[0].xml ? rest.shift() : {};
  const kids = rest.flat(9).filter(k => k !== null && k !== undefined && k !== '' && k !== false);
  if (!kids.length) return null;
  const a = Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return { xml: ind => (kids[0].xml ? `${ind}<${name}${a}>\n${kids.map(k => k.xml(`${ind}  `)).join('')}${ind}</${name}>\n` : `${ind}<${name}${a}>${esc(kids.join(''))}</${name}>\n`) };
}
export const render = root => `<?xml version="1.0" encoding="UTF-8"?>\n${root.xml('')}`;

const amt = c => (c / 100).toFixed(2);
const dec = (n, d = 6) => String(+(+n || 0).toFixed(d));
const trim = s => String(s || '').trim();
const flat = s => trim(s).replace(/\s+/g, ' ');
const code = s => trim(s).replace(/\s/g, '').toUpperCase();

/** What both syntaxes say, with the checks' fallbacks applied. */
function model(data, flavor) {
  const s = totals(data), m = data.meta, xr = flavor === 'xrechnung', pp = flavor === 'peppol';
  const mode = TAX_MODES[data.taxMode], note = taxNote(data);
  const due = data.kind === 'invoice' && s.due > 0 ? m.due : '';
  let terms = trim(textOf(data, 'terms'));
  // XRechnung has a fixed notation for discounts for early payment (BR-DE-18)
  if (xr && data.pay.skontoPct > 0 && data.pay.skontoDays > 0 && data.kind === 'invoice') terms = `${terms.replace(/#/g, '')}\n#SKONTO#TAGE=${Math.round(data.pay.skontoDays)}#PROZENT=${(+data.pay.skontoPct).toFixed(2)}#\n`;
  const leitweg = leitwegOk(m.buyerRef);
  const net = p => { const i = peppolOf(p).indexOf(':'); return i < 0 ? null : [peppolOf(p).slice(0, i), peppolOf(p).slice(i + 1)]; };
  return {
    s, m, xr, pp, due, terms, credit: data.kind === 'credit',
    guideline: xr ? XRECHNUNG : pp ? PEPPOL_BIS : EN16931,
    typeCode: data.kind === 'credit' ? '381' : '380',
    notes: [data.text.intro, note, data.text.outro].map(trim).filter(Boolean),
    // Peppol asks for a reference even when the customer gave none
    buyerRef: buyerReference(data) || (pp ? 'NA' : ''),
    exemption: mode.cat ? { reason: flat(note), code: mode.code } : null,
    // Electronic addresses: e-mail, or the Leitweg-ID for public authorities
    sellerAddr: pp ? net(data.seller) : trim(data.seller.email) ? ['EM', trim(data.seller.email)] : null,
    buyerAddr: pp ? net(data.buyer) : leitweg ? ['0204', code(m.buyerRef)] : trim(data.buyer.email) ? ['EM', trim(data.buyer.email)] : null,
    means: { transfer: data.currency === 'EUR' ? '58' : '30', cash: '10', online: '68' }[data.pay.means] || '30',
    account: data.pay.means === 'transfer' && data.pay.iban ? { iban: ibanOf(data.pay.iban), bic: code(data.pay.bic), name: trim(data.pay.holder) || trim(data.seller.name) } : null,
    deliverTo: data.taxMode === 'intra' ? data.buyer : null,
    period: m.deliveryMode === 'period' && (m.from || m.to) ? { from: m.from, to: m.to } : null,
    delivery: m.deliveryMode === 'date' ? m.delivery : '',
    legal: [data.seller.court, data.seller.ceo].map(trim).filter(Boolean).join(', '),
  };
}

/** Reference the buyer needs (BT-10): Leitweg-ID or, for companies, any reference they know. */
export const buyerReference = data => trim(data.meta.buyerRef) || trim(data.meta.orderNo) || trim(data.buyer.customerNo);

// ─── UN/CEFACT Cross Industry Invoice ─────────────────────────────────────────

export function toCii(data, flavor = 'en16931') {
  const M = model(data, flavor), { s, m } = M, { seller, buyer } = data;
  const date = (iso, tag = 'udt:DateTimeString') => (iso ? x(tag, { format: '102' }, iso.replace(/-/g, '')) : null);
  const tax = (cat, rate) => [x('ram:TypeCode', 'VAT'), x('ram:CategoryCode', cat), x('ram:RateApplicablePercent', dec(rate, 2))];
  const party = (tag, p, own) => x(tag,
    own ? null : x('ram:ID', trim(p.customerNo)),                                                   // BT-46
    x('ram:Name', flat(p.name)),
    own ? x('ram:Description', M.legal) : null,                                                     // BT-33
    own ? x('ram:SpecifiedLegalOrganization', x('ram:ID', trim(p.regNo))) : null,                   // BT-30
    x('ram:DefinedTradeContact', x('ram:PersonName', flat(p.contact)), own ? [x('ram:TelephoneUniversalCommunication', x('ram:CompleteNumber', trim(p.phone))), x('ram:EmailURIUniversalCommunication', x('ram:URIID', trim(p.email)))] : null),
    address('ram:PostalTradeAddress', p),
    own ? uri(M.sellerAddr) : uri(M.buyerAddr),
    p.vatId ? x('ram:SpecifiedTaxRegistration', x('ram:ID', { schemeID: 'VA' }, vatCode(p))) : null,
    own && p.taxNo ? x('ram:SpecifiedTaxRegistration', x('ram:ID', { schemeID: 'FC' }, trim(p.taxNo))) : null);
  const uri = a => (a ? x('ram:URIUniversalCommunication', x('ram:URIID', { schemeID: a[0] }, a[1])) : null);
  const address = (tag, p) => x(tag, x('ram:PostcodeCode', trim(p.zip)), x('ram:LineOne', flat(p.street)), x('ram:LineTwo', flat(p.line2)), x('ram:CityName', flat(p.city)), x('ram:CountryID', p.country));

  const lines = data.items.map((it, i) => {
    const l = s.lines[i];
    return x('ram:IncludedSupplyChainTradeLineItem',
      x('ram:AssociatedDocumentLineDocument', x('ram:LineID', String(i + 1))),
      x('ram:SpecifiedTradeProduct', x('ram:SellerAssignedID', trim(it.sku)), x('ram:Name', flat(it.name)), x('ram:Description', trim(it.desc))),
      x('ram:SpecifiedLineTradeAgreement', x('ram:NetPriceProductTradePrice', x('ram:ChargeAmount', dec(it.price)))),
      x('ram:SpecifiedLineTradeDelivery', x('ram:BilledQuantity', { unitCode: it.unit || 'C62' }, dec(it.qty))),
      x('ram:SpecifiedLineTradeSettlement',
        x('ram:ApplicableTradeTax', tax(l.cat, l.rate)),
        l.discount ? x('ram:SpecifiedTradeAllowanceCharge', x('ram:ChargeIndicator', x('udt:Indicator', 'false')), x('ram:CalculationPercent', dec(it.disc, 4)), x('ram:BasisAmount', amt(l.gross)), x('ram:ActualAmount', amt(l.discount)), x('ram:ReasonCode', '95')) : null,
        x('ram:SpecifiedTradeSettlementLineMonetarySummation', x('ram:LineTotalAmount', amt(l.net)))));
  });
  const adjust = (g, charge) => x('ram:SpecifiedTradeAllowanceCharge',
    x('ram:ChargeIndicator', x('udt:Indicator', String(charge))),
    !charge && data.discount.type === 'percent' ? [x('ram:CalculationPercent', dec(data.discount.value, 4)), x('ram:BasisAmount', amt(g.lines))] : null,
    x('ram:ActualAmount', amt(charge ? g.shipping : g.discount)), x('ram:ReasonCode', charge ? 'FC' : '95'),
    x('ram:CategoryTradeTax', tax(g.cat, g.rate)));

  return render(x('rsm:CrossIndustryInvoice', {
    'xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100', 'xmlns:ram': 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    'xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100', 'xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
  },
  x('rsm:ExchangedDocumentContext', M.xr ? x('ram:BusinessProcessSpecifiedDocumentContextParameter', x('ram:ID', PEPPOL)) : null, x('ram:GuidelineSpecifiedDocumentContextParameter', x('ram:ID', M.guideline))),
  x('rsm:ExchangedDocument', x('ram:ID', trim(m.number)), x('ram:TypeCode', M.typeCode), x('ram:IssueDateTime', date(m.date)), M.notes.map(n => x('ram:IncludedNote', x('ram:Content', n)))),
  x('rsm:SupplyChainTradeTransaction', lines,
    x('ram:ApplicableHeaderTradeAgreement', x('ram:BuyerReference', M.buyerRef), party('ram:SellerTradeParty', seller, true), party('ram:BuyerTradeParty', buyer, false),
      x('ram:BuyerOrderReferencedDocument', x('ram:IssuerAssignedID', trim(m.orderNo))), x('ram:ContractReferencedDocument', x('ram:IssuerAssignedID', trim(m.contractNo)))),
    // This element has to be there even without content
    x('ram:ApplicableHeaderTradeDelivery', M.deliverTo ? x('ram:ShipToTradeParty', x('ram:Name', flat(buyer.name)), address('ram:PostalTradeAddress', buyer)) : null, M.delivery ? x('ram:ActualDeliverySupplyChainEvent', x('ram:OccurrenceDateTime', date(M.delivery))) : null) || { xml: ind => `${ind}<ram:ApplicableHeaderTradeDelivery/>\n` },
    x('ram:ApplicableHeaderTradeSettlement',
      M.account ? x('ram:PaymentReference', trim(m.number)) : null, x('ram:InvoiceCurrencyCode', data.currency),
      x('ram:SpecifiedTradeSettlementPaymentMeans', x('ram:TypeCode', M.means), M.account ? [x('ram:PayeePartyCreditorFinancialAccount', x('ram:IBANID', M.account.iban), x('ram:AccountName', flat(M.account.name))), x('ram:PayeeSpecifiedCreditorFinancialInstitution', x('ram:BICID', M.account.bic))] : null),
      s.taxes.map(g => x('ram:ApplicableTradeTax', x('ram:CalculatedAmount', amt(g.tax)), x('ram:TypeCode', 'VAT'), M.exemption ? x('ram:ExemptionReason', M.exemption.reason) : null, x('ram:BasisAmount', amt(g.basis)), x('ram:CategoryCode', g.cat), M.exemption ? x('ram:ExemptionReasonCode', M.exemption.code) : null, x('ram:RateApplicablePercent', dec(g.rate, 2)))),
      M.period ? x('ram:BillingSpecifiedPeriod', x('ram:StartDateTime', date(M.period.from)), x('ram:EndDateTime', date(M.period.to))) : null,
      s.taxes.filter(g => g.discount).map(g => adjust(g, false)), s.taxes.filter(g => g.shipping).map(g => adjust(g, true)),
      x('ram:SpecifiedTradePaymentTerms', x('ram:Description', M.terms), M.due ? x('ram:DueDateDateTime', date(M.due)) : null),
      x('ram:SpecifiedTradeSettlementHeaderMonetarySummation', x('ram:LineTotalAmount', amt(s.lineSum)), s.shipping ? x('ram:ChargeTotalAmount', amt(s.shipping)) : null, s.discount ? x('ram:AllowanceTotalAmount', amt(s.discount)) : null,
        x('ram:TaxBasisTotalAmount', amt(s.net)), x('ram:TaxTotalAmount', { currencyID: data.currency }, amt(s.vat)), x('ram:GrandTotalAmount', amt(s.gross)), s.paid ? x('ram:TotalPrepaidAmount', amt(s.paid)) : null, x('ram:DuePayableAmount', amt(s.due))),
      m.refNo ? x('ram:InvoiceReferencedDocument', x('ram:IssuerAssignedID', trim(m.refNo)), m.refDate ? x('ram:FormattedIssueDateTime', date(m.refDate, 'qdt:DateTimeString')) : null) : null))));
}

// ─── UBL 2.1 ──────────────────────────────────────────────────────────────────

/** pdf: the page as base64, which many customers in Belgium like to get with the data. */
export function toUbl(data, flavor = 'xrechnung', { pdf = '', pdfName = 'invoice.pdf' } = {}) {
  const M = model(data, flavor), { s, m } = M, { seller, buyer } = data, cn = M.credit;
  const home = M.pp ? vatHome(data) : null;   // VAT in euros on an invoice in another currency
  const a = (tag, c) => x(tag, { currencyID: data.currency }, amt(c));
  const vat = () => x('cac:TaxScheme', x('cbc:ID', 'VAT'));
  const cat = (tag, g, reason) => x(tag, x('cbc:ID', g.cat), x('cbc:Percent', dec(g.rate, 2)), reason && M.exemption ? [x('cbc:TaxExemptionReasonCode', M.exemption.code), x('cbc:TaxExemptionReason', M.exemption.reason)] : null, vat());
  const address = (tag, p) => x(tag, x('cbc:StreetName', flat(p.street)), x('cbc:AdditionalStreetName', flat(p.line2)), x('cbc:CityName', flat(p.city)), x('cbc:PostalZone', trim(p.zip)), x('cac:Country', x('cbc:IdentificationCode', p.country)));
  const party = (tag, p, own) => x(tag, x('cac:Party',
    (e => (e ? x('cbc:EndpointID', { schemeID: e[0] }, e[1]) : null))(own ? M.sellerAddr : M.buyerAddr),
    own ? null : x('cac:PartyIdentification', x('cbc:ID', trim(p.customerNo))),
    address('cac:PostalAddress', p),
    p.vatId ? x('cac:PartyTaxScheme', x('cbc:CompanyID', vatCode(p)), vat()) : null,
    own && p.taxNo && !M.pp ? x('cac:PartyTaxScheme', x('cbc:CompanyID', trim(p.taxNo)), x('cac:TaxScheme', x('cbc:ID', 'FC'))) : null,
    x('cac:PartyLegalEntity', x('cbc:RegistrationName', flat(p.name)), M.pp && beOk(beOf(p)) ? [x('cbc:CompanyID', { schemeID: '0208' }, beOf(p)), own ? x('cbc:CompanyLegalForm', [trim(p.regNo), M.legal].filter(Boolean).join(', ')) : null] : own ? [x('cbc:CompanyID', trim(p.regNo)), x('cbc:CompanyLegalForm', M.legal)] : null),
    x('cac:Contact', x('cbc:Name', flat(p.contact)), own ? [x('cbc:Telephone', trim(p.phone)), x('cbc:ElectronicMail', trim(p.email))] : null)));
  const adjust = (g, charge) => x('cac:AllowanceCharge', x('cbc:ChargeIndicator', String(charge)), x('cbc:AllowanceChargeReasonCode', charge ? 'FC' : '95'),
    !charge && data.discount.type === 'percent' ? x('cbc:MultiplierFactorNumeric', dec(data.discount.value, 4)) : null, a('cbc:Amount', charge ? g.shipping : g.discount),
    !charge && data.discount.type === 'percent' ? a('cbc:BaseAmount', g.lines) : null, cat('cac:TaxCategory', g));
  const root = cn ? 'CreditNote' : 'Invoice';
  return render(x(`ubl:${root}`, { 'xmlns:ubl': `urn:oasis:names:specification:ubl:schema:xsd:${root}-2`, 'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2', 'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2' },
    x('cbc:CustomizationID', M.guideline), M.xr || M.pp ? x('cbc:ProfileID', PEPPOL) : null, x('cbc:ID', trim(m.number)), x('cbc:IssueDate', m.date), cn ? null : x('cbc:DueDate', M.due), x(`cbc:${root}TypeCode`, M.typeCode),
    // UBL allows one note only in the rules for EN 16931
    x('cbc:Note', M.notes.join('\n\n')), x('cbc:DocumentCurrencyCode', data.currency), home === null ? null : x('cbc:TaxCurrencyCode', 'EUR'), x('cbc:BuyerReference', M.buyerRef),
    M.period ? x('cac:InvoicePeriod', x('cbc:StartDate', M.period.from), x('cbc:EndDate', M.period.to)) : null,
    x('cac:OrderReference', x('cbc:ID', trim(m.orderNo))),
    m.refNo ? x('cac:BillingReference', x('cac:InvoiceDocumentReference', x('cbc:ID', trim(m.refNo)), x('cbc:IssueDate', m.refDate))) : null,
    x('cac:ContractDocumentReference', x('cbc:ID', trim(m.contractNo))),
    pdf ? x('cac:AdditionalDocumentReference', x('cbc:ID', trim(m.number)), x('cac:Attachment', x('cbc:EmbeddedDocumentBinaryObject', { mimeCode: 'application/pdf', filename: pdfName }, pdf))) : null,
    party('cac:AccountingSupplierParty', seller, true), party('cac:AccountingCustomerParty', buyer, false),
    x('cac:Delivery', x('cbc:ActualDeliveryDate', M.delivery), M.deliverTo ? [x('cac:DeliveryLocation', address('cac:Address', buyer)), x('cac:DeliveryParty', x('cac:PartyName', x('cbc:Name', flat(buyer.name))))] : null),
    x('cac:PaymentMeans', x('cbc:PaymentMeansCode', M.means), M.account ? [x('cbc:PaymentID', trim(m.number)), x('cac:PayeeFinancialAccount', x('cbc:ID', M.account.iban), x('cbc:Name', flat(M.account.name)), x('cac:FinancialInstitutionBranch', x('cbc:ID', M.account.bic)))] : null),
    x('cac:PaymentTerms', x('cbc:Note', M.terms)),
    s.taxes.filter(g => g.discount).map(g => adjust(g, false)), s.taxes.filter(g => g.shipping).map(g => adjust(g, true)),
    x('cac:TaxTotal', a('cbc:TaxAmount', s.vat), s.taxes.map(g => x('cac:TaxSubtotal', a('cbc:TaxableAmount', g.basis), a('cbc:TaxAmount', g.tax), cat('cac:TaxCategory', g, true)))),
    home === null ? null : x('cac:TaxTotal', x('cbc:TaxAmount', { currencyID: 'EUR' }, amt(home))),
    x('cac:LegalMonetaryTotal', a('cbc:LineExtensionAmount', s.lineSum), a('cbc:TaxExclusiveAmount', s.net), a('cbc:TaxInclusiveAmount', s.gross), s.discount ? a('cbc:AllowanceTotalAmount', s.discount) : null, s.shipping ? a('cbc:ChargeTotalAmount', s.shipping) : null, s.paid ? a('cbc:PrepaidAmount', s.paid) : null, a('cbc:PayableAmount', s.due)),
    data.items.map((it, i) => {
      const l = s.lines[i];
      return x(`cac:${root}Line`, x('cbc:ID', String(i + 1)), x(cn ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', { unitCode: it.unit || 'C62' }, dec(it.qty)), a('cbc:LineExtensionAmount', l.net),
        l.discount ? x('cac:AllowanceCharge', x('cbc:ChargeIndicator', 'false'), x('cbc:AllowanceChargeReasonCode', '95'), x('cbc:MultiplierFactorNumeric', dec(it.disc, 4)), a('cbc:Amount', l.discount), a('cbc:BaseAmount', l.gross)) : null,
        x('cac:Item', x('cbc:Description', trim(it.desc)), x('cbc:Name', flat(it.name)), x('cac:SellersItemIdentification', x('cbc:ID', trim(it.sku))), cat('cac:ClassifiedTaxCategory', l)),
        x('cac:Price', x('cbc:PriceAmount', { currencyID: data.currency }, dec(it.price))));
    })));
}
