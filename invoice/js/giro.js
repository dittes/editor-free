// giro.js
// The payment QR code ("GiroCode", EPC069-12) that European banking apps read.

import { qrcodegen } from './lib.js';
import { ibanOk } from './check.js';
import { ibanOf } from './ids.js';

let Q = null;
export async function qrReady() { Q ||= await qrcodegen(); }

const clean = (s, n) => [...String(s || '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/** Text of the code, or null when the payment can't be described by one (euro transfers only). */
export function epcText(data, sum) {
  const { pay, seller, meta } = data;
  const iban = ibanOf(pay.iban), name = clean(pay.holder || seller.name, 70);
  if (data.currency !== 'EUR' || !ibanOk(iban) || !name || sum.due < 1 || sum.due > 99999999999) return null;
  return ['BCD', '002', '1', 'SCT', pay.bic.replace(/\s/g, '').toUpperCase(), name, iban, `EUR${(sum.due / 100).toFixed(2)}`, '', '', clean([data.kind === 'reminder' ? meta.refNo : meta.number, data.buyer.customerNo].filter(Boolean).join(' '), 140)].join('\n');
}

export function giroCode(data, sum) {
  const text = Q && epcText(data, sum);
  return text ? Q.QrCode.encodeText(text, Q.QrCode.Ecc.MEDIUM) : null;
}

/** One path for all dark modules, scaled to size. */
export function qrPath(qr, size) {
  const n = qr.size, k = size / n, r = v => +v.toFixed(3);
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!qr.getModule(x, y)) continue;
    let e = x; while (e < n && qr.getModule(e, y)) e++;
    d += `M${r(x * k)} ${r(y * k)}L${r(e * k)} ${r(y * k)}L${r(e * k)} ${r((y + 1) * k)}L${r(x * k)} ${r((y + 1) * k)}Z`;
    x = e;
  }
  return d;
}
