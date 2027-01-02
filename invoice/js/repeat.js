// repeat.js
// Repeating invoices: the rhythm, the next dates and the next invoice made from the last
// one, with months and years in its texts moved on. The list is in localStorage (prefix
// invoicestudio.), the invoice itself in IndexedDB next to the overview (ledger.js).
// Nothing runs while the app is closed: what is due is shown when it is opened.

import { prefs } from './store.js';
import { uid, normalize } from './doc.js';
import { totals } from './calc.js';
import { today, addDays, addMonths, daysBetween, localeOf } from './labels.js';
import { company } from './contacts.js';
import { putCopy, dropCopy, documentOf } from './ledger.js';

export const UNITS = ['week', 'month', 'year'];
const DAY = /^\d{4}-\d\d-\d\d$/, int = v => Math.max(0, Math.round(Number(v)) || 0), key = id => `repeat-${id}`;

// ─── The list ─────────────────────────────────────────────────────────────────

/** first: date of the next series, n: how many of its dates are already done;
    left: how many invoices are still to come, null for no limit; until: last possible date. */
function clean(e) {
  if (!e || typeof e !== 'object' || !/^\w{4,40}$/.test(e.id) || !DAY.test(e.first) || !UNITS.includes(e.unit)) return null;
  return {
    id: e.id, name: String(e.name || ''), no: String(e.no || ''), gross: Math.round(Number(e.gross)) || 0, currency: /^[A-Z]{3}$/.test(e.currency) ? e.currency : 'EUR',
    unit: e.unit, every: Math.min(99, int(e.every) || 1), first: e.first, n: int(e.n), made: int(e.made),
    left: e.left === null || e.left === undefined ? null : int(e.left), until: DAY.test(e.until) ? e.until : '', shift: e.shift !== false, paused: e.paused === true,
  };
}
export const repeats = () => { const v = prefs('repeats'); return Array.isArray(v) ? v.map(clean).filter(Boolean) : []; };
export const repeatOf = id => repeats().find(e => e.id === id) || null;
/** Unlike other settings this must not get lost silently, so a full storage is an error. */
function store(list) { localStorage.setItem('invoicestudio.repeats', JSON.stringify(list)); }
const put = e => { const list = repeats(), i = list.findIndex(x => x.id === e.id); if (i < 0) list.push(e); else list[i] = e; store(list); };

/** The n-th date, counted from the first one, so that the 31st comes back after February. */
export const dateAt = (e, n) => (e.unit === 'week' ? addDays(e.first, 7 * e.every * n) : addMonths(e.first, (e.unit === 'year' ? 12 : 1) * e.every * n));
/** The next dates from now on, at most max and none after `to`. */
export function dates(e, max = 1, to = '9999') {
  const out = [];
  for (let i = 0; out.length < max && (e.left === null || i < e.left); i++) {
    const d = dateAt(e, e.n + i);
    if (!d || d > to || (e.until && d > e.until)) break;
    out.push(d);
  }
  return out;
}
export const nextDate = e => dates(e)[0] || '';
/** Dates that have come and have no invoice yet. */
export const dueDates = (e, now = today()) => (e.paused ? [] : dates(e, 60, now));
export const dueList = now => repeats().map(e => ({ e, due: dueDates(e, now) })).filter(x => x.due.length);

/** Save a repeating invoice; data is the invoice to repeat, left out when only the rhythm changes. */
export async function save(e, data = null) {
  const old = repeatOf(e.id), entry = clean({ ...old, ...e, ...(data ? { name: data.buyer.name.trim(), no: data.meta.number.trim(), gross: totals({ ...data, paid: 0 }).gross, currency: data.currency } : {}) });
  if (data) await putCopy(key(entry.id), structuredClone(data));
  put(entry);
  return entry;
}
export const change = (id, fn) => { const e = repeatOf(id); if (e) { fn(e); put(e); } };
/** One date is done, whether an invoice was made or not. */
export const advance = (id, made = true) => change(id, e => { e.n++; if (made) e.made++; if (e.left) e.left--; });
/** Takes one out; the returned function puts it back. */
export async function remove(id) {
  const e = repeatOf(id), copy = await documentOf(key(id));
  store(repeats().filter(x => x.id !== id));
  await dropCopy(key(id)).catch(() => {});
  return async () => { if (copy) await putCopy(key(id), copy); if (e) put(e); };
}
export const templateOf = id => documentOf(key(id));

// ─── Months and years in texts ────────────────────────────────────────────────

const LANGS = ['de', 'en', 'fr', 'es', 'cs', 'pl', 'nl'], monthCache = {};
/** The names of a month in a language: alone, inside a date, and short. */
function monthForms(lang) {
  return monthCache[lang] ||= ['long', 'date', 'short'].map(kind => Array.from({ length: 12 }, (_, m) => {
    const o = { timeZone: 'UTC', month: kind === 'short' ? 'short' : 'long', ...(kind === 'date' ? { day: 'numeric' } : {}) };
    return new Intl.DateTimeFormat(localeOf(lang), o).formatToParts(new Date(Date.UTC(2027, m, 1))).find(p => p.type === 'month').value.toLowerCase().replace(/\.$/, '');
  }));
}
const pad = (n, like) => (like.length > 1 && like.startsWith('0') ? String(n).padStart(2, '0') : like.length > 1 ? String(n).padStart(2, '0') : String(n));
const like = (word, old) => (old === old.toUpperCase() && old.length > 1 ? word.toUpperCase() : old[0] !== old[0].toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word);
const monthNo = iso => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;
const iso = (y, m, d) => { const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return m >= 1 && m <= 12 && d >= 1 && addDays(s, 0) === s ? s : ''; };
const ordinal = d => `${d}${/1[123]$/.test(d) ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[d % 10] || 'th'}`;
const Y = '(20\\d\\d)(?![\\d]|[./-]\\d)', NOT = '(?<![\\p{L}\\d]|\\d[./-])';

/** Everything in a text that names a month, a date, a quarter or (every year) a year, moved from one
    invoice date to another. @returns { text, changes: [[old, new]] } */
export function shiftText(text, from, to, { lang = 'en', unit = 'month' } = {}) {
  const months = monthNo(to) - monthNo(from), days = daysBetween(from, to), quarters = Math.floor(monthNo(to) / 3) - Math.floor(monthNo(from) / 3);
  const date = d => (unit === 'week' ? addDays(d, days) : addMonths(d, months));
  const found = [], add = (re, fn) => { for (const m of String(text).matchAll(new RegExp(re, 'giu'))) { const s = fn(...m); if (typeof s === 'string') found.push({ at: m.index, old: m[0], now: s }); } };
  const numbers = (y, m, d, build) => { const now = iso(y, m, d) && date(iso(y, m, d)); return now ? build(now.slice(0, 4), now.slice(5, 7), now.slice(8)) : null; };

  // 2027-01-31, 31.01.2027, 31. 1. 2027, 31/01/2027
  add(`${NOT}(20\\d\\d)-(\\d\\d)-(\\d\\d)(?![\\d-])`, (_, y, m, d) => numbers(y, m, d, (a, b, c) => `${a}-${b}-${c}`));
  add(`${NOT}(\\d{1,2})([./-])(\\s?)(\\d{1,2})\\2(\\s?)${Y}`, (_, d, s, g, m, h, y) => numbers(y, m, d, (a, b, c) => `${pad(+c, d)}${s}${g}${pad(+b, m)}${s}${h}${a}`));
  // 01/2027, 01.2027, 2027-01
  const plain = (y, m) => { const n = +y * 12 + +m - 1 + months; return m >= 1 && m <= 12 ? [Math.floor(n / 12), n % 12 + 1] : null; };
  add(`${NOT}(\\d{1,2})(\\s?[./]\\s?)${Y}`, (_, m, s, y) => { const r = plain(y, m); return r && `${pad(r[1], m)}${s}${r[0]}`; });
  add(`${NOT}(20\\d\\d)([-/])(0[1-9]|1[0-2])(?![\\d]|[./-]\\d)`, (_, y, s, m) => { const r = plain(y, m); return r && `${r[0]}${s}${pad(r[1], m)}`; });
  // Q1 2027, 1. Quartal 2027
  const quarter = (q, y) => { const n = +y * 4 + +q - 1 + quarters; return [n % 4 + 1, Math.floor(n / 4)]; };
  add(`${NOT}([QTK])([1-4])([\\s/-]{1,3})${Y}`, (_, a, q, s, y) => { const r = quarter(q, y); return `${a}${r[0]}${s}${r[1]}`; });
  add(`${NOT}([1-4])(\\.?\\s?(?:quartal|quarter|kwartał|kwartaal|čtvrtletí)\\s)${Y}`, (_, q, s, y) => { const r = quarter(q, y); return `${r[0]}${s}${r[1]}`; });
  // January 2027, 31 January 2027, 1. bis 31. Januar 2027, January to March 2027
  for (const l of new Set([lang, ...LANGS])) for (const names of monthForms(l)) {
    const any = names.map(x => x.replace(/[.]/g, '\\.')).join('|'), move = (name, n) => like(names[(((names.indexOf(name.toLowerCase()) + n) % 12) + 12) % 12], name);
    const joint = '(?:\\s?[–—-]\\s?|\\s(?:bis|und|to|and|au|à|et|a|y|až|do|i|tot|t/m|en)\\s)';
    add(`${NOT}(?:(\\d{1,2})(st|nd|rd|th|er|\\.)?(${joint}))?(\\d{1,2})(st|nd|rd|th|er|\\.)?(\\s(?:of |de )?)(${any})(\\.?,?\\s(?:de |del )?)${Y}`, (_, d1, o1, j, d, o, g, name, s, y) => {
      const m = names.indexOf(name.toLowerCase()) + 1, end = (x, was) => (/^(st|nd|rd|th)$/i.test(was || '') ? ordinal(x) : `${x}${was || ''}`);
      return numbers(y, m, d, (a, b, c) => { const first = d1 && iso(y, m, d1) && date(iso(y, m, d1)); if (d1 && first?.slice(0, 7) !== `${a}-${b}`) return null; return `${d1 ? `${end(+first.slice(8), o1)}${j}` : ''}${end(+c, o)}${g}${move(name, +b - m)}${s}${a}`; });
    });
    add(`${NOT}(?:(${any})(\\.?${joint}))?(${any})(\\.?,?\\s(?:de |del )?|[/-])${Y}`, (_, n1, j, name, s, y) => {
      const n = +y * 12 + names.indexOf(name.toLowerCase()) + months;
      return `${n1 ? `${move(n1, months)}${j}` : ''}${move(name, months)}${s}${Math.floor(n / 12)}`;
    });
  }
  // A year alone, only when the invoice comes once a year
  const years = +to.slice(0, 4) - +from.slice(0, 4);
  if (unit === 'year') add(`${NOT}(20\\d\\d)(/(?:20)?(\\d\\d))?(?![\\p{L}\\d]|[./-]\\d)`, (_, y, rest, z) => (rest ? (+z === (+y + 1) % 100 ? `${+y + years}/${rest.length > 3 ? +y + years + 1 : String((+z + years) % 100).padStart(2, '0')}` : null) : String(+y + years)));

  // The longest find at each place counts, so that nothing moves twice
  found.sort((a, b) => a.at - b.at || b.old.length - a.old.length);
  let out = '', end = 0; const changes = [];
  for (const f of found) { if (f.at < end) continue; out += text.slice(end, f.at) + f.now; end = f.at + f.old.length; if (f.now !== f.old) changes.push([f.old, f.now]); }
  return { text: out + String(text).slice(end), changes };
}

/** The invoice for one date. date: the day printed on it, today when the planned day has passed.
    @returns { data, changes } */
export function invoiceFor(template, e, planned, { number = '', now = today() } = {}) {
  const d = normalize(template), m = d.meta, printed = DAY.test(m.date) ? m.date : planned, from = d.planned || printed, changes = [], opts = { lang: d.lang, unit: e.unit };
  const months = monthNo(planned) - monthNo(from), days = daysBetween(from, planned), move = x => (!DAY.test(x) ? x : e.unit === 'week' ? addDays(x, days) : addMonths(x, months));
  const date = planned < now ? now : planned, due = DAY.test(m.due) ? daysBetween(printed, m.due) : null;
  Object.assign(m, { number, due: due === null ? '' : addDays(date, due), delivery: m.delivery === from || m.delivery === printed ? planned : move(m.delivery), from: move(m.from), to: move(m.to), date, ksefNo: '', refKsef: '', rate: 0 });
  if (e.shift) {
    const text = s => { const r = shiftText(s, from, planned, opts); changes.push(...r.changes); return r.text; };
    for (const it of d.items) { it.name = text(it.name); it.desc = text(it.desc); }
    for (const k of ['title', 'intro', 'outro', 'terms']) d.text[k] = text(d.text[k]);
  }
  d.items.forEach(i => { i.id = uid(); });
  Object.assign(d, { kind: 'invoice', docId: uid(), series: e.id, planned, paid: 0 });
  // A new address or bank account of your company counts for the next invoice as well
  const co = company(), same = s => String(s || '').trim().toLowerCase();
  if (!d.origin && co?.party && same(co.party.name) === same(d.seller.name)) {
    Object.assign(d.seller, co.party);
    for (const k of ['iban', 'bic', 'bank', 'holder']) if (typeof co.pay?.[k] === 'string') d.pay[k] = co.pay[k];
  }
  if (d.origin) Object.assign(d.origin, { notes: [], derived: true, ...(d.origin.type === 'sample' ? { number } : {}) });
  return { data: d, changes };
}

// ─── Calendar ─────────────────────────────────────────────────────────────────

/** An entry for any calendar program, which reminds you even while the app is closed. */
export function toIcs(e, { title, text }) {
  const d = nextDate(e), day = +e.first.slice(8), plain = s => s.replace(/-/g, ''), esc = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const every = (e.unit === 'year' ? 12 : 1) * e.every, last = addDays(e.first, 1).endsWith('-01');
  const on = e.unit === 'week' ? '' : last ? ';BYMONTHDAY=-1' : day > 28 ? `;BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : '';
  const end = e.left !== null ? `;COUNT=${e.left}` : e.until ? `;UNTIL=${plain(e.until)}` : '';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//editor-free.com//Invoice Studio//EN', 'BEGIN:VEVENT', `UID:${e.id}@editor-free.com`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${plain(d)}`, `RRULE:${e.unit === 'week' ? `FREQ=WEEKLY;INTERVAL=${e.every}` : `FREQ=MONTHLY;INTERVAL=${every}`}${on}${end}`, `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(text)}`, 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT9H', `DESCRIPTION:${esc(title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  // Lines may have 75 bytes at most
  const fold = s => { let out = '', n = 0; for (const ch of s) { const b = new TextEncoder().encode(ch).length; if (n + b > 73) { out += '\r\n '; n = 1; } out += ch; n += b; } return out; };
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ─── Backup ───────────────────────────────────────────────────────────────────

export async function exportRepeats() {
  const list = [];
  for (const e of repeats()) list.push({ ...e, template: await templateOf(e.id) });
  return { repeats: list };
}
export async function importRepeats(b) {
  const have = new Set(repeats().map(e => e.id));
  for (const x of Array.isArray(b?.repeats) ? b.repeats : []) {
    const e = clean(x);
    if (!e || have.has(e.id) || !x.template || typeof x.template !== 'object') continue;
    await putCopy(key(e.id), x.template); put(e);
  }
}
