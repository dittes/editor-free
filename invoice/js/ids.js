// ids.js
// Numbers that identify companies, accounts and invoices in Poland and Belgium, and
// what each country uses by default: its e-invoice format and its currency.

const tight = s => String(s || '').replace(/\s/g, '').toUpperCase();

/** The format a company in this country is most likely to need. */
export const defaultFormat = country => ({ PL: 'ksef', BE: 'peppol' }[country] || 'zugferd');
/** Countries whose VAT has to be stated in their own currency, also on invoices in another one. */
export const VAT_CURRENCY = { PL: 'PLN', BE: 'EUR' };
export const homeCurrency = country => ({ CH: 'CHF', LI: 'CHF', PL: 'PLN', CZ: 'CZK' }[country] || 'EUR');
/** Is the VAT of this document still to be converted? */
export const needsRate = data => !!VAT_CURRENCY[data.seller.country] && data.currency !== VAT_CURRENCY[data.seller.country];

/** Polish tax number (NIP): ten digits, the last one checks the others. */
export const nipOk = s => /^[1-9]\d{9}$/.test(s) && [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((n, w, i) => n + w * s[i], 0) % 11 === +s[9];
/** The NIP of a company in Poland, from the VAT ID or, for your own company, the tax number. */
export function nipOf(p) {
  if (p.country !== 'PL') return '';
  const clean = s => tight(s).replace(/^PL/, '').replace(/[-.]/g, '');
  const all = [clean(p.vatId), clean(p.taxNo)];
  return all.find(nipOk) || all.find(s => /^\d{10}$/.test(s)) || '';
}

/** Belgian enterprise number: ten digits starting with 0 or 1, the last two check the others. */
export const beOk = s => /^[01]\d{9}$/.test(s) && 97 - (+s.slice(0, 8) % 97) === +s.slice(8);
export function beOf(p) {
  if (p.country !== 'BE') return '';
  const s = tight(p.vatId || p.taxNo || p.regNo).replace(/^BE/, '').replace(/[-.]/g, '');
  return /^\d{9}$/.test(s) ? `0${s}` : /^\d{10}$/.test(s) ? s : '';
}

/** The VAT ID with its country code, which e-invoices need and many people leave out. */
export function vatCode(p) {
  const s = tight(p.vatId), plain = s.replace(/[-.]/g, '');
  if (p.country === 'PL' && /^(PL)?\d{10}$/.test(plain)) return `PL${plain.slice(-10)}`;
  if (p.country === 'BE' && /^(BE)?\d{9,10}$/.test(plain)) return `BE${plain.replace('BE', '').padStart(10, '0')}`;
  return s;
}

/** Address in the Peppol network, such as 0208:0123456749; for Belgian companies it follows from the VAT ID. */
export const peppolOk = s => /^\d{4}:[A-Z0-9][A-Z0-9._:+-]{1,49}$/i.test(s) && (!s.startsWith('0208:') || beOk(s.slice(5)));
export const peppolOf = p => String(p.peppol || '').replace(/\s/g, '') || (beOk(beOf(p)) ? `0208:${beOf(p)}` : '');

/** Bank account; in Poland the country code is often left out. */
export const ibanOf = s => { const v = tight(s); return /^\d{26}$/.test(v) ? `PL${v}` : v; };

/** The number KSeF gives an invoice, such as 5265877635-20270115-0100A0C1D2E3-5F. */
export const ksefNoOk = s => /^([1-9](\d[1-9]|[1-9]\d)\d{7}|M\d{9}|[A-Z]{3}\d{7})-20[2-9]\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-[0-9A-F]{6}-?[0-9A-F]{6}-[0-9A-F]{2}$/.test(tight(s));
export const ksefNo = s => tight(s);
/** VAT rates an invoice in KSeF can have. */
export const KSEF_RATES = [23, 22, 8, 7, 5, 0];
