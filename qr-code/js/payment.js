// payment.js
// Payment codes that banking apps read: EPC (GiroCode, euro transfers), SPAYD (Czech "QR platba")
// and the Polish 2D code. Formatting, checking and reading back; nothing is ever sent anywhere.

const clean = s => String(s ?? '').trim();

export const SYSTEMS = [['epc', 'Euro (GiroCode)'], ['spayd', 'Czech (QR platba)'], ['pl', 'Polish (kod 2D)']];
export const homeSystem = lang => ({ cs: 'spayd', pl: 'pl' }[lang] || 'epc');

const mod97 = s => [...s].reduce((a, c) => { const v = /\d/.test(c) ? c : String(c.charCodeAt(0) - 55); return (a * 10 ** v.length + +v) % 97; }, 0);
const LENGTH = { AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27 };
export const ibanOk = s => /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) && (!LENGTH[s.slice(0, 2)] || LENGTH[s.slice(0, 2)] === s.length) && mod97(s.slice(4) + s.slice(0, 4)) === 1;
const withCheck = (country, bban) => `${country}${String(98 - mod97(`${bban}${country}00`)).padStart(2, '0')}${bban}`;

/** The IBAN as typed, or built from a Czech "19-2000145399/0800" or a Polish 26-digit account number. */
export function toIban(value, system) {
  const s = clean(value).toUpperCase();
  const cz = system === 'spayd' && s.match(/^(?:(\d{1,6})\s*-\s*)?(\d{2,10})\s*\/\s*(\d{4})$/);
  if (cz) return withCheck('CZ', cz[3] + (cz[1] || '').padStart(6, '0') + cz[2].padStart(10, '0'));
  const flat = s.replace(/[\s.-]/g, '');
  return system === 'pl' && /^\d{26}$/.test(flat) ? `PL${flat}` : flat;
}

/** "1.234,50", "1,234.50", "12,5" → 12.5 and so on; NaN when it is not an amount, null when empty. */
export function toAmount(v) {
  let s = clean(v).replace(/[\s\u00a0'’]|€|EUR|CZK|PLN|Kč|zł/gi, '');
  if (!s) return null;
  const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (last >= 0) { const tail = s.length - last - 1, once = s.split(s[last]).length === 2; s = tail <= 2 && once ? `${s.slice(0, last).replace(/[.,]/g, '')}.${s.slice(last + 1)}` : s.replace(/[.,]/g, ''); }
  return /^\d+(\.\d*)?$/.test(s) ? Math.round(+s * 100) / 100 : NaN;
}

const line = (s, n) => clean(s).replace(/\s*[\r\n]+\s*/g, ' ').slice(0, n);

export function formatPayment(f) {
  const iban = toIban(f.iban, f.system), amount = toAmount(f.amount), sum = amount > 0 ? amount.toFixed(2) : '';
  if (!iban) return '';
  if (f.system === 'spayd') {
    const esc = s => s.replace(/[%*]|[^\x20-\x7e]+/g, m => (m === '*' ? '%2A' : encodeURIComponent(m)));
    const out = ['SPD', '1.0', `ACC:${iban}${clean(f.bic) ? `+${clean(f.bic).toUpperCase()}` : ''}`];
    if (sum) out.push(`AM:${sum}`);
    out.push('CC:CZK');
    if (clean(f.name)) out.push(`RN:${esc(line(f.name, 35))}`);
    if (clean(f.text)) out.push(`MSG:${esc(line(f.text, 60))}`);
    if (clean(f.vs)) out.push(`X-VS:${clean(f.vs).replace(/\D/g, '').slice(0, 10)}`);
    return out.join('*');
  }
  if (f.system === 'pl') {
    const bar = s => s.replace(/\|/g, '/');
    return [clean(f.nip).replace(/\D/g, ''), 'PL', iban.replace(/^PL/, ''), String(Math.round((amount || 0) * 100)).padStart(6, '0'), bar(line(f.name, 20)), bar(line(f.text, 32)), '', '', ''].join('|');
  }
  if (!clean(f.name)) return '';
  // European Payments Council guideline, version 002: BIC optional, lines after the last one in use left out
  return ['BCD', '002', '1', 'SCT', clean(f.bic).toUpperCase().replace(/\s/g, ''), line(f.name, 70), iban, sum ? `EUR${sum}` : '', '', '', line(f.text, 140)].join('\n').replace(/\n+$/, '');
}

export function validatePayment(f) {
  const out = [], add = (field, msg) => out.push({ field, msg });
  const iban = toIban(f.iban, f.system), amount = toAmount(f.amount);
  if (iban && !ibanOk(iban)) add('iban', 'This account number is not correct. Check it for typing mistakes.');
  else if (iban && f.system === 'pl' && !iban.startsWith('PL')) add('iban', 'This code needs a Polish account number.');
  if (Number.isNaN(amount)) add('amount', 'This is not an amount.');
  else if (amount !== null && (amount < 0.01 || amount > (f.system === 'pl' ? 9999.99 : f.system === 'epc' ? 999999999.99 : 9999999.99))) add('amount', 'This amount is outside the allowed range.');
  if (iban && f.system === 'epc' && !clean(f.name)) add('name', 'Enter who receives the money: banking apps need the name.');
  if (clean(f.bic) && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/i.test(clean(f.bic).replace(/\s/g, ''))) add('bic', 'A BIC has 8 or 11 characters.');
  if (clean(f.vs) && !/^\d{1,10}$/.test(clean(f.vs))) add('vs', 'The variable symbol has up to 10 digits.');
  if (clean(f.nip) && !/^\d{10}$/.test(clean(f.nip).replace(/[\s-]/g, ''))) add('nip', 'A NIP has 10 digits.');
  return out;
}

const spaced = s => s.replace(/(.{4})(?=.)/g, '$1 ');
export const EMPTY = { system: 'epc', name: '', iban: '', bic: '', amount: '', text: '', vs: '', nip: '' };

/** The fields of a scanned payment code, or null. */
export function parsePayment(s) {
  if (/^BCD\r?\n00[12]\r?\n/.test(s)) {
    const l = s.split(/\r?\n/);
    return l[3] === 'SCT' && l[6] ? { ...EMPTY, system: 'epc', bic: l[4] || '', name: l[5] || '', iban: spaced(l[6]), amount: (l[7] || '').replace(/^EUR/, ''), text: l[10] || l[9] || '' } : null;
  }
  if (/^SPD\*\d+\.\d+\*/i.test(s)) {
    const get = {};
    for (const p of s.split('*').slice(2)) { const i = p.indexOf(':'); if (i > 0) { let v = p.slice(i + 1); try { v = decodeURIComponent(v); } catch { /* keep it as it is */ } get[p.slice(0, i).toUpperCase()] = v; } }
    if (!get.ACC || (get.CC && get.CC !== 'CZK')) return null;
    const [iban, bic = ''] = get.ACC.split('+');
    return { ...EMPTY, system: 'spayd', iban: spaced(iban), bic, name: get.RN || '', amount: get.AM || '', text: get.MSG || '', vs: get['X-VS'] || '' };
  }
  const p = s.split('|');
  if (p.length === 9 && p[1] === 'PL' && /^\d{26}$/.test(p[2])) return { ...EMPTY, system: 'pl', nip: p[0], iban: spaced(`PL${p[2]}`), amount: +p[3] ? (+p[3] / 100).toFixed(2) : '', name: p[4], text: p[5] };
  return null;
}
