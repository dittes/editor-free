// fa3.js
// The Polish e-invoice: the structure FA(3) of the national system KSeF, in use since
// 1 February 2026 (http://crd.gov.pl/wzor/2025/06/25/13775/). Writes invoices (VAT) and
// corrections (KOR) and reads FA(3) and its predecessor FA(2).
// KSeF knows no discount on the whole invoice, so that one is shared among the items.

import { totals, taxOf, toCents } from './calc.js';
import { taxNote, vatHome } from './doc.js';
import { word, words, unitName, unitCode, UNITS, EU } from './labels.js';
import { mailOk } from './check.js';
import { nipOf, vatCode, ibanOf, ksefNo } from './ids.js';
import { x, render } from './einvoice.js';

const NS = 'http://crd.gov.pl/wzor/2025/06/25/13775/';
const OLD = /^http:\/\/crd\.gov\.pl\/wzor\//;

// KSeF refuses files with control characters of this range
const safe = s => String(s || '').replace(/[\x7f-\x9f]|\p{Noncharacter_Code_Point}/gu, ' ').trim();
const cut = (s, n = 256) => [...safe(s).replace(/\s+/g, ' ').trim()].slice(0, n).join('').trim();
const dec = (n, d) => String(+(+n || 0).toFixed(d));

/** P_12, the rate of a line, and the field with the sum of its group. */
function rateOf(tax, buyer) {
  if (tax.cat === 'S') return { code: dec(tax.rate, 2), sum: { 23: 1, 22: 1, 8: 2, 7: 2, 5: 3 }[tax.rate], taxed: true };
  if (tax.cat === 'AE') return buyer.country === 'PL' ? { code: 'oo', sum: 10 } : EU.has(buyer.country) ? { code: 'np II', sum: 9 } : { code: 'np I', sum: 8 };
  return { Z: { code: '0 KR', sum: '6_1' }, K: { code: '0 WDT', sum: '6_2' }, G: { code: '0 EX', sum: '6_3' }, E: { code: 'zw', sum: 7 } }[tax.cat];
}

/** Shares a discount in cents among lines in proportion to their amounts. */
function share(cents, amounts) {
  const all = amounts.reduce((a, b) => a + b, 0);
  if (!all) return amounts.map((_, i) => (i ? 0 : cents));
  let seen = 0, given = 0;
  return amounts.map(v => { seen += v; const upTo = Math.round(cents * seen / all), part = upTo - given; given = upTo; return part; });
}

function buyerId(b) {
  const nip = nipOf(b), id = vatCode(b).replace(/[^A-Z0-9+*]/g, '');
  if (nip) return x('NIP', nip);
  const eu = b.country === 'GR' ? 'EL' : b.country, prefix = id.slice(0, 2);
  if (id && b.country !== 'PL' && (EU.has(b.country) || prefix === 'XI')) { const code = prefix === 'XI' ? 'XI' : eu; return [x('KodUE', code), x('NrVatUE', id.replace(new RegExp(`^${code}`), '').slice(0, 12))]; }
  return id ? [x('KodKraju', b.country), x('NrID', id.slice(0, 50))] : x('BrakID', '1');
}

export function toFa(data, now = new Date()) {
  const s = totals(data), { meta: m, seller, buyer, pay } = data, credit = data.kind === 'credit', sign = credit ? -1 : 1;
  // A correction states the differences, so amounts to be refunded are negative
  const a = c => (c ? (sign * c / 100).toFixed(2) : '0');
  const address = p => { const l1 = cut([p.street, p.line2].filter(Boolean).join(', '), 512), l2 = cut([p.zip, p.city].filter(Boolean).join(' '), 512); return l1 || l2 ? x('Adres', x('KodKraju', p.country), x('AdresL1', l1 || l2), x('AdresL2', l1 ? l2 : '')) : null; };
  const phone = p => { const v = safe(p.phone).replace(/[\s()/.-]/g, ''); return v.length <= 16 ? v : ''; };
  const contact = p => x('DaneKontaktowe', x('Email', mailOk(p.email) ? p.email.trim() : ''), x('Telefon', phone(p)));

  const extra = s.lines.map(() => 0);
  for (const g of s.taxes) if (g.discount) { const idx = s.lines.flatMap((l, i) => (l.cat === g.cat && l.rate === g.rate ? [i] : [])); share(g.discount, idx.map(i => s.lines[i].net)).forEach((v, k) => { extra[idx[k]] = v; }); }
  const rate = vatHome(data) !== null ? dec(m.rate, 6) : '';
  const row = (n, r) => x('FaWiersz', x('NrWierszaFa', String(n)), x('P_7', cut(r.name, 512)), x('Indeks', cut(r.sku, 50)), x('P_8A', cut(r.unit)), x('P_8B', dec(sign * r.qty, 6)), x('P_9A', dec(r.price, 8)),
    r.discount ? x('P_10', a(r.discount)) : null, x('P_11', a(r.net)), x('P_12', rateOf(r.tax, buyer).code), rate && r.tax.cat === 'S' ? x('KursWaluty', rate) : null);
  const rows = data.items.map((it, i) => { const l = s.lines[i]; return row(i + 1, { ...it, unit: unitName(it.unit, 'pl'), discount: l.discount + extra[i], net: l.net - extra[i], tax: l }); });
  if (s.shipping) rows.push(row(rows.length + 1, { name: word('pl', 'shipping'), unit: unitName('E48', 'pl'), qty: 1, price: s.shipping / 100, net: s.shipping, tax: taxOf(data, data.shipping.vat) }));
  // Details of an item, in pieces the structure allows
  const details = data.items.flatMap((it, i) => { return (cut(it.desc, 5000).match(/.{1,256}(?=\s|$)|.{1,256}/gu) || []).map(s => x('DodatkowyOpis', x('NrWiersza', String(i + 1)), x('Klucz', 'Opis'), x('Wartosc', s.trim()))); });

  const sums = new Map();
  for (const g of s.taxes) { const r = rateOf(g, buyer), o = sums.get(r.sum) || { net: 0, tax: 0, taxed: r.taxed }; o.net += g.basis; o.tax += g.tax; sums.set(r.sum, o); }
  const group = k => { const o = sums.get(k); return o ? [x(`P_13_${k}`, a(o.net)), o.taxed ? x(`P_14_${k}`, a(o.tax)) : null, o.taxed && rate ? x(`P_14_${k}W`, a(vatHome(data, o.tax))) : null] : null; };
  const yes = v => (v ? '1' : '2'), exempt = s.taxes.some(g => g.cat === 'E'), basis = cut(taxNote(data));
  const when = m.deliveryMode === 'date' && m.delivery && m.delivery !== m.date ? x('P_6', m.delivery) : m.deliveryMode === 'period' && m.from && m.to ? x('OkresFa', x('P_6_Od', m.from), x('P_6_Do', m.to)) : null;
  const means = { transfer: '6', cash: '1' }[pay.means], open = !credit && s.due > 0;
  const intro = Object.values(words[`intro_${data.kind}`] || {}).includes(data.text.intro) ? '' : data.text.intro;
  const foot = [intro, data.text.outro, data.text.terms, [seller.court, seller.ceo].filter(Boolean).join(', ')].map(safe).filter(Boolean).join('\n\n');
  const reg = String(seller.regNo || '').replace(/\D/g, '');
  const ref = ksefNo(m.refKsef);

  return render(x('Faktura', { xmlns: NS },
    x('Naglowek', x('KodFormularza', { kodSystemowy: 'FA (3)', wersjaSchemy: '1-0E' }, 'FA'), x('WariantFormularza', '3'), x('DataWytworzeniaFa', `${now.toISOString().slice(0, 19)}Z`), x('SystemInfo', 'Invoice Studio')),
    x('Podmiot1', data.taxMode === 'intra' || sums.has(9) ? x('PrefiksPodatnika', 'PL') : null, x('DaneIdentyfikacyjne', x('NIP', nipOf(seller)), x('Nazwa', cut(seller.name, 512))), address(seller), contact(seller)),
    x('Podmiot2', x('DaneIdentyfikacyjne', buyerId(buyer), x('Nazwa', cut(buyer.name, 512))), address(buyer), contact(buyer), x('NrKlienta', cut(buyer.customerNo)), x('JST', '2'), x('GV', '2')),
    x('Fa', x('KodWaluty', data.currency), x('P_1', m.date), x('P_2', cut(m.number)), when,
      [1, 2, 3, '6_1', '6_2', '6_3', 7, 8, 9, 10].map(group), x('P_15', a(s.gross)),
      x('Adnotacje', x('P_16', yes(data.cashAcc)), x('P_17', '2'), x('P_18', yes(data.taxMode === 'reverse')), x('P_18A', yes(data.splitPay)),
        x('Zwolnienie', exempt ? [x('P_19', '1'), x(/2006\/112/.test(basis) ? 'P_19B' : 'P_19A', basis)] : x('P_19N', '1')), x('NoweSrodkiTransportu', x('P_22N', '1')), x('P_23', '2'), x('PMarzy', x('P_PMarzyN', '1'))),
      x('RodzajFaktury', credit ? 'KOR' : 'VAT'),
      credit ? x('DaneFaKorygowanej', x('DataWystFaKorygowanej', m.refDate), x('NrFaKorygowanej', cut(m.refNo)), ref ? [x('NrKSeF', '1'), x('NrKSeFFaKorygowanej', ref)] : x('NrKSeFN', '1')) : null,
      details, rows,
      s.paid && !credit ? x('Rozliczenie', x('Odliczenia', x('Kwota', a(s.paid)), x('Powod', word('pl', 'paid'))), x('SumaOdliczen', a(s.paid)), s.due < 0 ? x('DoRozliczenia', a(-s.due)) : x('DoZaplaty', a(s.due))) : null,
      credit ? null : x('Platnosc', open && m.due ? x('TerminPlatnosci', x('Termin', m.due)) : null, means ? x('FormaPlatnosci', means) : [x('PlatnoscInna', '1'), x('OpisPlatnosci', 'Płatność online')],
        pay.means === 'transfer' && pay.iban ? x('RachunekBankowy', x('NrRB', ibanOf(pay.iban)), x('SWIFT', safe(pay.bic).replace(/\s/g, '').toUpperCase()), x('NazwaBanku', cut(pay.bank)), x('OpisRachunku', cut(pay.holder))) : null,
        open && pay.skontoPct > 0 && pay.skontoDays > 0 ? x('Skonto', x('WarunkiSkonta', `Zapłata w ciągu ${Math.round(pay.skontoDays)} dni`), x('WysokoscSkonta', `${dec(pay.skontoPct, 2).replace('.', ',')}%`)) : null),
      x('WarunkiTransakcji', x('Umowy', x('NrUmowy', cut(m.contractNo))), x('Zamowienia', x('NrZamowienia', cut(m.orderNo || m.buyerRef))))),
    x('Stopka', x('Informacje', x('StopkaFaktury', [...foot].slice(0, 3500).join(''))), x('Rejestry', /^\d{10}$/.test(reg) ? x('KRS', reg) : /^(\d{9}|\d{14})$/.test(reg) ? x('REGON', reg) : null))));
}

// ─── Reading ──────────────────────────────────────────────────────────────────

export const isFa = root => root.localName === 'Faktura' && OLD.test(root.namespaceURI || '') && [...root.children].some(c => c.localName === 'Fa');
const UNIT_OF = Object.fromEntries(Object.entries(UNITS).flatMap(([c, u]) => [u.pl, u.en, c].map(n => [n.toLowerCase().replace(/\.$/, ''), c])));
const CAT = { '0 KR': 'Z', '0 WDT': 'K', '0 EX': 'G', zw: 'E', oo: 'AE', 'np I': 'AE', 'np II': 'AE', np: 'AE' };

/** Fills the document d from the file. T: the helpers of eimport.js. */
export function readFa(root, d, { kids, at, txt, n, lineOf }) {
  const notes = [], cats = [], m = d.meta, fa = at(root, 'Fa'), credit = txt(fa, 'RodzajFaktury').startsWith('KOR');
  const party = e => {
    const i = at(e, 'DaneIdentyfikacyjne'), a = at(e, 'Adres'), l1 = txt(a, 'AdresL1'), l2 = txt(a, 'AdresL2');
    const one = !l2 && /^(.*?)[,\s]*(\d\d-\d{3})\s+(.+)$/.exec(l1), two = /^(\S*\d\S*)\s+(.+)$/.exec(l2);
    const nip = txt(i, 'NIP'), country = txt(a, 'KodKraju') || txt(i, 'KodKraju') || (nip ? 'PL' : txt(i, 'KodUE')) || 'PL';
    return { name: txt(i, 'Nazwa'), vatId: nip ? `PL${nip}` : txt(i, 'NrVatUE') ? txt(i, 'KodUE') + txt(i, 'NrVatUE') : txt(i, 'NrID'), email: txt(e, 'DaneKontaktowe/Email'), phone: txt(e, 'DaneKontaktowe/Telefon'),
      street: one ? one[1] : l1, zip: one ? one[2] : two ? two[1] : '', city: one ? one[3] : two ? two[2] : l2, country: country === 'EL' ? 'GR' : country };
  };
  const reg = at(root, 'Stopka/Rejestry');
  d.kind = credit ? 'credit' : 'invoice'; d.eformat = 'ksef'; d.currency = txt(fa, 'KodWaluty');
  d.seller = { ...party(at(root, 'Podmiot1')), regNo: txt(reg, 'KRS') || txt(reg, 'REGON') };
  d.buyer = { ...party(at(root, 'Podmiot2')), customerNo: txt(root, 'Podmiot2/NrKlienta') };
  m.number = txt(fa, 'P_2'); m.date = txt(fa, 'P_1');
  m.from = txt(fa, 'OkresFa/P_6_Od'); m.to = txt(fa, 'OkresFa/P_6_Do'); m.delivery = m.from ? '' : txt(fa, 'P_6') || txt(fa, 'FaWiersz/P_6A') || m.date;
  m.refNo = txt(fa, 'DaneFaKorygowanej/NrFaKorygowanej'); m.refDate = txt(fa, 'DaneFaKorygowanej/DataWystFaKorygowanej'); m.refKsef = txt(fa, 'DaneFaKorygowanej/NrKSeFFaKorygowanej');
  m.orderNo = txt(fa, 'WarunkiTransakcji/Zamowienia/NrZamowienia'); m.contractNo = txt(fa, 'WarunkiTransakcji/Umowy/NrUmowy');
  const ad = at(fa, 'Adnotacje');
  d.cashAcc = txt(ad, 'P_16') === '1'; d.splitPay = txt(ad, 'P_18A') === '1';
  d.taxReason = (txt(ad, 'Zwolnienie/P_19A') || txt(ad, 'Zwolnienie/P_19B') || txt(ad, 'Zwolnienie/P_19C')).replace(/\s+/g, ' ');

  const lines = kids(fa, 'FaWiersz'), texts = new Map();
  for (const e of kids(fa, 'DodatkowyOpis')) { const k = txt(e, 'NrWiersza'), label = txt(e, 'Klucz'), v = txt(e, 'Wartosc'); texts.set(k, [...(texts.get(k) || []), label === 'Opis' ? v : `${label}: ${v}`]); }
  for (const [i, l] of lines.entries()) {
    const code = txt(l, 'P_12'), vat = /^\d/.test(code) && !CAT[code] ? parseFloat(code) : 0, k = 1 + vat / 100;
    cats.push(CAT[code] || (code ? 'S' : 'Z'));
    m.rate ||= n(l, 'KursWaluty');
    // Corrections state the lines before and after, or only the difference
    const back = credit ? (txt(l, 'StanPrzed') === '1' ? 1 : -1) : 1;
    const net = back * (txt(l, 'P_11') ? n(l, 'P_11') : n(l, 'P_11A') / k), qty = back * (n(l, 'P_8B') || 1), unit = txt(l, 'P_8A');
    const price = txt(l, 'P_9A') ? n(l, 'P_9A') : txt(l, 'P_9B') ? +(n(l, 'P_9B') / k).toFixed(6) : net / qty;
    d.items.push(lineOf({ name: txt(l, 'P_7'), desc: (texts.get(txt(l, 'NrWierszaFa')) || []).join(' '), sku: txt(l, 'Indeks') || txt(l, 'GTIN'), qty, unit: UNIT_OF[unit.toLowerCase().replace(/\.$/, '')] || unitCode(unit || 'C62'), price, vat }, net, notes, i));
  }
  // Advance payments have no lines of their own, only sums
  if (!lines.length) for (const [k, vat, cat] of [['1', 23, 'S'], ['2', 8, 'S'], ['3', 5, 'S'], ['6_1', 0, 'Z'], ['6_2', 0, 'K'], ['6_3', 0, 'G'], ['7', 0, 'E'], ['8', 0, 'AE'], ['9', 0, 'AE'], ['10', 0, 'AE']]) {
    const net = n(fa, `P_13_${k}`) * (credit ? -1 : 1);
    if (net) { cats.push(cat); d.items.push(lineOf({ name: txt(fa, 'RodzajFaktury').endsWith('ZAL') ? 'Zaliczka' : 'Razem', qty: 1, price: net, vat }, net, notes, d.items.length)); }
  }
  if (!lines.length && d.items.length) notes.push(['The file contains totals only, no items.']);

  const gross = n(fa, 'P_15') * (credit ? -1 : 1), p = at(fa, 'Platnosc'), bank = at(p, 'RachunekBankowy');
  if (txt(fa, 'Rozliczenie/DoZaplaty')) d.paid = Math.max(0, +(gross - n(fa, 'Rozliczenie/DoZaplaty')).toFixed(2));
  else if (txt(p, 'Zaplacono') === '1') d.paid = gross;
  else d.paid = +kids(p, 'ZaplataCzesciowa').reduce((s, e) => s + n(e, 'KwotaZaplatyCzesciowej'), 0).toFixed(2);
  m.due = txt(p, 'TerminPlatnosci/Termin');
  Object.assign(d.pay, { means: { 1: 'cash', 6: 'transfer' }[txt(p, 'FormaPlatnosci')] || (bank || !p ? 'transfer' : 'online'), iban: txt(bank, 'NrRB'), bic: txt(bank, 'SWIFT'), bank: txt(bank, 'NazwaBanku'), holder: txt(bank, 'OpisRachunku') });
  if (at(root, 'Zalacznik')) notes.push(['Attached files are not taken over: {list}', { list: 'Załącznik' }]);
  const foot = kids(at(root, 'Stopka'), 'Informacje').map(e => txt(e, 'StopkaFaktury')).filter(Boolean);
  // The note goes below the items, not above them
  return { notes, cats, texts: ['', ...(texts.get('') || []), ...foot], gross: toCents(gross) };
}
