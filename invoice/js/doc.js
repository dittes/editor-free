// doc.js
// The document model: one invoice, quote or credit note as plain JSON. Every edit
// goes through doc.change(label, fn), which keeps a snapshot for undo and redo.
// Fields have addresses such as "buyer.city", "meta.date" or "item.<id>.price".

import { t, LANG } from './i18n.js';
import { template } from './templates.js';
import { word, dateText, today, addDays, daysBetween, money, num, parseNum, plainNum } from './labels.js';
import { TAX_MODES, totals, times } from './calc.js';
import { defaultFormat, homeCurrency, needsRate, VAT_CURRENCY } from './ids.js';

export const uid = () => Math.random().toString(36).slice(2, 10);
/** What the recipient should get: a PDF with the e-invoice inside, an XML file or only the page. */
export const EFORMATS = ['zugferd', 'xrechnung', 'ksef', 'peppol', 'pdf'];
export const KINDS = { invoice: 'Invoice', quote: 'Quote', credit: 'Credit note' };
/** Payment reminders are made from an invoice, so they are not among the types to choose from. */
export const ALL_KINDS = { ...KINDS, reminder: 'Payment reminder' };
/** Only invoices and credit notes have an e-invoice. */
export const hasEinvoice = kind => kind === 'invoice' || kind === 'credit';
/** Names of texts in labels.js that depend on the type, and for reminders on the level. */
export const introKey = d => (d.kind === 'reminder' ? `intro_reminder_${d.level}` : `intro_${d.kind}`);
const titleKey = d => (d.kind === 'reminder' ? `reminder_${d.level}` : d.kind);

const PARTY = { name: '', contact: '', street: '', line2: '', zip: '', city: '', country: 'DE', vatId: '', email: '', peppol: '' };
const SELLER = { ...PARTY, taxNo: '', phone: '', web: '', regNo: '', court: '', ceo: '' };
const BUYER = { ...PARTY, customerNo: '' };
const META = { number: '', date: '', due: '', valid: '', deliveryMode: 'date', delivery: '', from: '', to: '', buyerRef: '', orderNo: '', contractNo: '', refNo: '', refDate: '', ksefNo: '', refKsef: '', rate: 0 };
const PAY = { means: 'transfer', iban: '', bic: '', bank: '', holder: '', qr: true, skontoPct: 0, skontoDays: 0 };

export const newItem = (init = {}) => ({ id: uid(), name: '', desc: '', sku: '', qty: 1, unit: 'C62', price: 0, disc: 0, vat: 19, ...init });

/** Which fields hold numbers, dates or a choice; everything else is text. */
export function fieldType(bind) {
  if (/^item\..+\.(qty|price|disc)$/.test(bind) || /^(paid|discount\.value|shipping\.amount|pay\.skontoPct|pay\.skontoDays|meta\.rate)$/.test(bind)) return 'num';
  if (/^item\..+\.(unit|vat)$/.test(bind) || /\.country$/.test(bind) || bind === 'shipping.vat') return 'choice';
  if (/^meta\.(date|due|valid|delivery|from|to|refDate)$/.test(bind)) return 'date';
  return 'text';
}
export const MULTI = /^(text\.(intro|outro|terms)$|item\..+\.(name|desc)$)/;

export const DEFAULT_VAT = { DE: 19, AT: 20, CH: 8.1, FR: 20, ES: 21, CZ: 21, PL: 23, IT: 22, NL: 21, BE: 21, LU: 17 };
export const VAT_RATES = { DE: [19, 7, 0], AT: [20, 13, 10, 0], CH: [8.1, 3.8, 2.6, 0], FR: [20, 10, 5.5, 2.1, 0], ES: [21, 10, 4, 0], CZ: [21, 12, 0], PL: [23, 8, 5, 0], BE: [21, 12, 6, 0] };

export function defaultStyle(id) {
  const tp = template(id);
  return { template: tp.id, font: tp.font, accent: tp.accent, size: tp.size, logoScale: 1, pageSize: 'A4', foldMarks: false, footer: true, posCol: true, signature: false };
}

export function blankData(kind = 'invoice', { seller = null, lang = LANG, templateId = 'classic' } = {}) {
  const date = today();
  const s = { ...SELLER, ...(seller?.party || {}) };
  const vat = DEFAULT_VAT[s.country] ?? 19;
  return {
    version: 1, docId: uid(), kind, eformat: defaultFormat(s.country), lang, currency: seller?.currency || homeCurrency(s.country),
    seller: s, buyer: { ...BUYER, country: s.country || 'DE' }, logo: seller?.logo || '',
    meta: { ...META, date, deliveryMode: kind === 'quote' ? 'none' : 'date', delivery: date, due: kind === 'invoice' ? addDays(date, seller?.days ?? 14) : '', valid: kind === 'quote' ? addDays(date, 30) : '' },
    items: [newItem({ vat })],
    taxMode: seller?.taxMode || 'standard', taxReason: '', splitPay: false, cashAcc: !!seller?.cashAcc,
    discount: { type: 'percent', value: 0 }, shipping: { amount: 0, vat }, paid: 0,
    pay: { ...PAY, ...(seller?.pay || {}) },
    text: { title: '', intro: word(lang, `intro_${kind}`), outro: '', terms: '' },
    style: { ...defaultStyle(templateId), ...(seller?.style || {}) },
  };
}

/** A payment reminder for claims [{ no, date, due, cents }] of one customer. */
export function reminderData({ claims, buyer, currency, lang, level = 1, claim = '', seller = null, days = 7 }) {
  const d = blankData('invoice', { seller, lang });
  Object.assign(d, { kind: 'reminder', level, claim, currency, buyer: { ...BUYER, ...buyer }, taxMode: 'exempt' });
  Object.assign(d.meta, { number: '', deliveryMode: 'none', delivery: '', due: addDays(d.meta.date, days), refNo: claims[0]?.no || '', refDate: claims[0]?.date || '' });
  Object.assign(d.style, { posCol: false });
  d.items = claims.map(c => newItem({ name: word(lang, 'claim', { no: c.no }), desc: word(lang, c.due ? 'claim_due' : 'claim_date', { date: dateText(c.date, lang), due: dateText(c.due, lang) }), price: c.cents / 100, vat: 0 }));
  d.text.intro = word(lang, introKey(d));
  return d;
}

const str = o => { for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined) o[k] = ''; return o; };
const finite = v => (Number.isFinite(+v) ? +v : 0);

/** Where a document came from, kept with it so that reopening never loses it:
    { type: 'sample' | 'import', name, notes, derived, number } or null for the user's own. */
function originOf(o) {
  if (!['sample', 'import'].includes(o?.type)) return null;
  const notes = (Array.isArray(o.notes) ? o.notes : []).filter(n => Array.isArray(n) && typeof n[0] === 'string').map(([k, p]) => (p && typeof p === 'object' ? [k, p] : [k]));
  return { type: o.type, name: String(o.name || ''), notes, derived: !!o.derived, ...(typeof o.number === 'string' ? { number: o.number } : {}) };
}

/** Bring older, foreign or damaged data into the current shape. */
export function normalize(raw) {
  const d = raw && typeof raw === 'object' ? structuredClone(raw) : {};
  d.version = 1;
  d.docId = /^\w{4,40}$/.test(d.docId) ? d.docId : uid();   // stays the same when the file is opened again
  d.origin = originOf(d.origin);
  if (!ALL_KINDS[d.kind]) d.kind = 'invoice';
  if (d.kind === 'reminder') { d.level = [1, 2, 3].includes(d.level) ? d.level : 1; d.claim = String(d.claim || ''); d.taxMode = 'exempt'; }
  if (!EFORMATS.includes(d.eformat)) d.eformat = defaultFormat(d.seller?.country);
  if (!/^(de|en|fr|es|cs|pl|nl)$/.test(d.lang)) d.lang = LANG;
  if (!/^[A-Z]{3}$/.test(d.currency)) d.currency = 'EUR';
  const text = (base, o) => { const out = str({ ...base, ...(o && typeof o === 'object' ? o : {}) }); for (const k of Object.keys(base)) if (typeof base[k] === 'string') out[k] = String(out[k]); return out; };
  d.seller = text(SELLER, d.seller); d.buyer = text(BUYER, d.buyer); d.meta = text(META, d.meta); d.meta.rate = Math.max(0, finite(d.meta.rate));
  d.pay = text(PAY, d.pay); d.pay.skontoPct = finite(d.pay.skontoPct); d.pay.skontoDays = finite(d.pay.skontoDays); d.pay.qr = d.pay.qr !== false && d.pay.qr !== '';
  d.text = text({ title: '', intro: '', outro: '', terms: '' }, d.text);
  if (!TAX_MODES[d.taxMode]) d.taxMode = 'standard';
  d.taxReason = String(d.taxReason || '');
  d.splitPay = d.splitPay === true; d.cashAcc = d.cashAcc === true;
  d.series = /^\w{4,40}$/.test(d.series) ? d.series : '';   // the repeating invoice it was made from
  d.planned = d.series && /^\d{4}-\d\d-\d\d$/.test(d.planned) ? d.planned : '';   // and the day it was due, which its texts follow
  // Only pictures stored inside the document, never addresses on the network
  d.logo = /^data:image\/(png|jpeg);base64,/.test(d.logo) ? d.logo : '';
  d.discount = { type: d.discount?.type === 'amount' ? 'amount' : 'percent', value: finite(d.discount?.value) };
  d.shipping = { amount: finite(d.shipping?.amount), vat: finite(d.shipping?.vat) };
  d.paid = finite(d.paid);
  d.items = (Array.isArray(d.items) ? d.items : []).map(it => {
    const x = newItem(str({ ...it }));
    for (const k of ['qty', 'price', 'disc', 'vat']) x[k] = finite(x[k]);
    for (const k of ['name', 'desc', 'sku', 'unit']) x[k] = String(x[k]);
    x.id = String(x.id || uid()).replace(/\W/g, '') || uid();
    return x;
  });
  const st = d.style && typeof d.style === 'object' ? d.style : {};
  d.style = { ...defaultStyle(st.template), ...st };
  d.style.template = template(d.style.template).id;
  if (!/^#[0-9a-f]{6}$/i.test(d.style.accent)) d.style.accent = template(d.style.template).accent;
  if (!/^(inter|sourceSerif|plex|dejavu)$/.test(d.style.font)) d.style.font = 'inter';
  d.style.size = Math.max(7, Math.min(13, finite(d.style.size) || 9.5));
  d.style.logoScale = Math.max(0.3, Math.min(2, finite(d.style.logoScale) || 1));
  d.style.pageSize = d.style.pageSize === 'Letter' ? 'Letter' : 'A4';
  return d;
}

// ─── Texts the app writes until the user replaces them ────────────────────────

export function autoText(data, k) {
  const { lang, meta, pay } = data;
  if (k === 'title') return word(lang, titleKey(data));
  if (k === 'terms') {
    if (data.kind === 'credit') return word(lang, 'terms_credit');
    if (data.kind === 'quote') return meta.valid ? word(lang, 'terms_quote', { date: dateText(meta.valid, lang) }) : '';
    if (data.kind === 'reminder') return meta.due ? word(lang, 'terms_reminder', { date: dateText(meta.due, lang) }) : '';
    const sum = totals(data);
    if (sum.due <= 0 && sum.gross > 0) return word(lang, 'terms_paid');
    const parts = [];
    if (pay.means === 'cash') parts.push(word(lang, 'pay_cash'));
    if (pay.means === 'online') parts.push(word(lang, 'pay_online'));
    if (meta.due) parts.push(word(lang, 'terms_due', { date: dateText(meta.due, lang) }));
    if (pay.skontoPct > 0 && pay.skontoDays > 0) parts.push(word(lang, 'terms_skonto', { days: num(pay.skontoDays, lang), pct: num(pay.skontoPct, lang), amount: money(Math.round(sum.due * pay.skontoPct / 100), data.currency, lang) }));
    return parts.join(' ');
  }
  return '';
}
export const textOf = (data, k) => data.text[k] || autoText(data, k);
/** Why no VAT is charged; printed on the page and part of the e-invoice. */
export const taxNote = data => (data.taxMode === 'standard' || data.kind === 'reminder' ? '' : data.taxReason.trim() || (data.taxMode === 'small' && SMALL[data.seller.country]?.[data.lang]) || word(data.lang, `mode_${data.taxMode}`));
/** The legal basis of the exemption for small businesses, where it differs from the general sentence. */
const PL_113 = 'art. 113 ust. 1 i 9 ustawy o VAT';
const SMALL = {
  PL: { pl: `Zwolnienie z VAT na podstawie ${PL_113}.`, en: `No VAT is charged (small business, ${PL_113}).`, de: `Keine Umsatzsteuer (Kleinunternehmen, ${PL_113}).`, fr: `TVA non applicable (petite entreprise, ${PL_113}).`, es: `Exento de IVA (pequeña empresa, ${PL_113}).`, cs: `DPH se neúčtuje (malý podnik, ${PL_113}).`, nl: `Geen btw (kleine onderneming, ${PL_113}).` },
  BE: { fr: 'Régime particulier de franchise des petites entreprises : TVA non applicable.', nl: 'Bijzondere vrijstellingsregeling kleine ondernemingen: btw niet toepasselijk.', de: 'Sonderregelung der Steuerbefreiung für Kleinunternehmen: keine MwSt.' },
};
/** The VAT in the seller's own currency, in cents; null when it is not needed or the rate is missing. */
export function vatHome(data, cents = totals(data).vat) { return needsRate(data) && data.meta.rate > 0 ? times(cents / 100, data.meta.rate) : null; }
/** Sentences the law asks for on some invoices. The Polish ones have to be in Polish. */
export function legalNotes(data) {
  if (!hasEinvoice(data.kind)) return [];
  const pl = data.seller.country === 'PL', vat = vatHome(data), cur = VAT_CURRENCY[data.seller.country];
  return [pl && data.splitPay ? 'Mechanizm podzielonej płatności' : '', pl && data.cashAcc ? 'Metoda kasowa' : '', vat ? word(data.lang, 'vatHome', { cur, sum: money(vat, cur, data.lang), from: data.currency, rate: plainNum(data.meta.rate, data.lang) }) : ''].filter(Boolean);
}

export function defaultName(data) {
  return [word(data.lang, titleKey(data)), data.kind === 'reminder' ? data.meta.refNo : data.meta.number, data.buyer.name].filter(Boolean).join(' ').replace(/[\\/:*?"<>|\n]+/g, '-').slice(0, 90);
}

/** RE-2026-009 → RE-2026-010; a new year is written into the number and restarts the count. */
export function nextNumber(last, { restart = true, year = new Date().getFullYear() } = {}) {
  const m = /^(.*?)(\d+)(\D*)$/s.exec(last || '');
  if (!m) return '';
  const old = /(^|\D)(20\d\d)(?=\D)/.exec(m[1]);
  const turn = old && +old[2] < year;
  if (turn && restart) return `${m[1].replace(old[0], `${old[1]}${year}`)}${'1'.padStart(m[2].length, '0')}${m[3]}`;
  return `${turn ? m[1].replace(old[0], `${old[1]}${year}`) : m[1]}${String(BigInt(m[2]) + 1n).padStart(m[2].length, '0')}${m[3]}`;
}
const PREFIX = { invoice: { de: 'RE', en: 'INV', fr: 'FA', es: 'F', cs: 'FA', pl: 'FV' }, quote: { de: 'AN', en: 'QU', fr: 'DE', es: 'P', cs: 'NA', pl: 'OF' }, credit: { de: 'RK', en: 'CN', fr: 'AV', es: 'R', cs: 'DO', pl: 'KO' } };
PREFIX.invoice.nl = 'F'; PREFIX.quote.nl = 'O'; PREFIX.credit.nl = 'CN';
export const firstNumber = (kind, lang) => `${PREFIX[kind][lang] || PREFIX[kind].en}-${new Date().getFullYear()}-001`;

// ─── Document ─────────────────────────────────────────────────────────────────

const MAX_UNDO = 200;

export class InvoiceDoc extends EventTarget {
  constructor(data, { name, handle = null } = {}) {
    super();
    this.id = uid();
    this.data = normalize(data);
    this.autoName = !name;
    this.name = name || defaultName(this.data);
    this.fileHandle = handle;
    this.undoStack = []; this.redoStack = [];
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.recentId = null;
    this.startNo = this.data.meta.number;
    this.suggested = new Set();   // numbers the app chose, kept outside undo so that undo can't make them yours
  }

  get kind() { return this.data.kind; }
  get style() { return this.data.style; }
  /** Is the seller the user? Not in examples and not in invoices of others. */
  get ownSeller() { return !this.data.origin; }
  /** Does the number come from the user's own sequence? Also in a copy of an opened invoice. */
  get ownNumber() { return !this.data.origin || (this.data.origin.type === 'import' && this.data.origin.derived); }
  /** Did you type another number since the document was opened? */
  get numberChanged() { return this.data.meta.number !== this.startNo && !this.numberSuggested; }
  get numberSuggested() { return this.suggested.has(this.data.meta.number); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  snapshot() { return JSON.stringify(this.data); }
  restore(snap) { this.data = JSON.parse(snap); }

  change(label, fn, detail = {}) {
    const before = this.snapshot();
    const res = fn(this.data);
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record a step whose changes were already made live (typing, dragging). */
  commitFrom(label, before, detail = {}) {
    if (this.snapshot() === before) { this.emitChange(detail); return; }
    this.undoStack.push({ label, snap: before });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.emitChange({ label, ...detail });
  }

  live(fn) { fn(this.data); this.emitChange({ live: true }); }

  step(from, to, detail) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot() });
    this.restore(s.snap);
    this.emitChange(detail);
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack, { undo: true }); }
  redo() { return this.step(this.redoStack, this.undoStack, { redo: true }); }

  emitChange(detail) {
    this.dirty = this.snapshot() !== this.savedSnap;
    if (this.autoName && !this.fileHandle) this.name = defaultName(this.data);
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }
  markSaved() {
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  // ─── Fields ────────────────────────────────────────────────────────

  item(id) { return this.data.items.find(i => i.id === id) || null; }

  place(bind) {
    const p = bind.split('.');
    if (p[0] === 'item') return [this.item(p[1]), p[2]];
    return p.length === 1 ? [this.data, p[0]] : [this.data[p[0]], p[1]];
  }

  get(bind) { const [o, k] = this.place(bind); return o?.[k] ?? ''; }

  /** The text shown in an input for this field. */
  inputValue(bind) {
    const v = this.get(bind);
    if (fieldType(bind) === 'num') return v ? plainNum(v, this.data.lang) : '';
    if (/^text\./.test(bind)) return v || autoText(this.data, bind.slice(5));
    return String(v);
  }

  /** Set a field from input text (callers wrap it in change() or live()). */
  set(bind, value) {
    const [o, k] = this.place(bind);
    if (!o) return;
    const type = fieldType(bind);
    if (type === 'num') {
      let n = parseNum(value, this.data.lang);
      if (/disc$|skonto/.test(k)) n = Math.max(0, k === 'skontoDays' ? Math.round(n) : Math.min(100, n));
      if (k === 'price') n = Math.max(0, n);
      o[k] = n;
    } else if (/^text\./.test(bind)) {
      o[k] = value.trim() === autoText(this.data, k).trim() ? '' : value;
    } else if (bind === 'meta.date') {
      // Moving the invoice date moves the deadline with it
      const shift = o.date && value ? daysBetween(o.date, value) : 0;
      if (shift) for (const x of ['due', 'valid']) if (o[x]) o[x] = addDays(o[x], shift);
      if (o.delivery === o.date) o.delivery = value;
      o.date = value;
    } else if (bind === 'seller.country') this.moveTo(value);
    else if (/^item\..+\.vat$|^shipping\.vat$/.test(bind)) o[k] = Number(value) || 0;
    else o[k] = value;
  }

  /** The seller's country brings its currency, VAT rate and e-invoice format, unless you chose others. */
  moveTo(country) {
    const d = this.data, was = d.seller.country, rate = DEFAULT_VAT[was] ?? 19, next = DEFAULT_VAT[country] ?? 19;
    if (d.eformat === defaultFormat(was)) d.eformat = defaultFormat(country);
    if (d.currency === homeCurrency(was)) d.currency = homeCurrency(country);
    for (const i of [...d.items, d.shipping]) if (i.vat === rate) i.vat = next;
    if (d.buyer.country === was && !d.buyer.name.trim() && !d.buyer.city.trim()) d.buyer.country = country;
    d.seller.country = country;
  }

  totals() { return totals(this.data); }
}
void t;
