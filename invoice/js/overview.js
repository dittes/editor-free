// overview.js
// The window with your invoices: filters, sums, payments, reminders and a table for the
// tax adviser. The data comes from ledger.js.

import { el, dialog, field, segmented, selectEl, showMenu, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { prefs } from './store.js';
import { money, dateText, today, parseNum, plainNum, daysBetween } from './labels.js';
import * as ledger from './ledger.js';

const STATUS = { open: 'Unpaid', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled', quote: 'Quote', credit: 'Credit note' };
const FILTERS = [['open', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['quote', 'Quotes'], ['all', 'All']];
const KIND = { invoice: 'Invoice', quote: 'Quote', credit: 'Credit note' };
const cash = (c, cur) => money(c, cur, LANG);

/** Asks when and how much was paid. */
export async function paymentDialog(e) {
  const date = el('input.input', { type: 'date', value: today() }), sum = el('input.input', { type: 'text', inputmode: 'decimal', value: plainNum(e.open / 100, LANG), autofocus: true });
  const cents = () => Math.round(parseNum(sum.value, LANG) * 100);
  const ok = await dialog({ title: 'Payment received', width: 380, className: 'pay-dialog', body: el('div.stack', el('p.dlg-hint', t('Invoice {no}, open: {sum}', { no: e.no, sum: cash(e.open, e.currency) })), el('div.row.two', field('Paid on', date), field('Amount', sum))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }], validate: () => { const good = cents() > 0 && !!date.value; if (!good) sum.focus(); return good; } });
  if (!ok) return false;
  ledger.pay(e.id, date.value, cents());
  return true;
}

/**
 * Shows the overview.
 * @param open(entry)      opens the stored document; @param remind(entry) writes a reminder
 * @param invoice(entry)   makes an invoice from a quote; @param saveText(text, name) saves the table
 */
export function overviewDialog({ open, remind, invoice, saveText, create }) {
  const all = () => ledger.overview().sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.no.localeCompare(a.no, undefined, { numeric: true }));
  let filter = prefs('ledgerFilter') || 'open', year = '', query = '', close = null;
  if (!all().some(e => e.status === filter)) filter = 'all';
  const search = el('input.input', { type: 'search', placeholder: t('Search'), 'aria-label': t('Search') }), years = el('span'), sums = el('div.ov-sums'), table = el('div.ov-list'), seg = el('span');
  const inFilter = (e, f) => f === 'all' || e.status === f || (f === 'open' && e.status === 'overdue');
  const rows = f => { const q = query.trim().toLowerCase(); return all().filter(e => inFilter(e, f) && (!year || e.date.startsWith(year)) && (!q || [e.no, e.buyer, dateText(e.date, LANG), cash(e.gross, e.currency)].join(' ').toLowerCase().includes(q))); };

  const act = fn => async e => { close(null); await fn(e); };
  const more = (e, node) => {
    const r = node.getBoundingClientRect();
    showMenu([
      { label: 'Open', icon: 'open', action: () => act(open)(e) },
      e.open ? { label: 'Payment received…', icon: 'okCircle', action: () => paid(e) } : null,
      e.open ? { label: 'Write a payment reminder', icon: 'mail', action: () => act(remind)(e) } : null,
      e.payments.length ? { label: 'Undo the payment', icon: 'undo', action: () => { ledger.unpay(e.id); draw(); } } : null,
      e.kind === 'quote' ? { label: 'Create invoice from this quote', icon: 'invoice', action: () => act(invoice)(e) } : null,
      '-',
      { label: 'Remove from the overview', icon: 'trash', action: () => { const back = ledger.remove(e.id); draw(); toast(t('{no} removed from the overview', { no: e.no }), { action: { label: t('Undo'), run: async () => { await back(); draw(); } } }); } },
    ].filter(Boolean), r.right - 220, r.bottom + 4);
  };
  const paid = async e => { if (await paymentDialog(e)) draw(); };

  const line = e => {
    const late = e.status === 'overdue' ? daysBetween(e.due, today()) : 0, last = e.reminders.at(-1);
    const note = late ? t(late === 1 ? '1 day late' : '{n} days late', { n: late }) : e.kind === 'invoice' && e.open && e.due ? t('Due {date}', { date: dateText(e.due, LANG) }) : e.paidOn ? dateText(e.paidOn, LANG) : e.kind === 'quote' && e.due ? t('Valid until {date}', { date: dateText(e.due, LANG) }) : '';
    return el('div.ov-row', { dataset: { id: e.id, status: e.status } },
      el('button.ov-main', { type: 'button', 'data-tip': 'Open', onclick: () => act(open)(e) }, el('strong', e.no), el('span', e.buyer || t(KIND[e.kind]))),
      el('span.ov-date', dateText(e.date, LANG)),
      el('span.ov-state', el(`span.ov-badge.${e.status}`, t(STATUS[e.status])), el('span.ov-note', [note, last ? t('Reminder {n} on {date}', { n: last.level, date: dateText(last.date, LANG) }) : ''].filter(Boolean).join(' · '))),
      el('span.ov-sum', el('strong', cash(e.kind === 'credit' ? -e.gross : e.gross, e.currency)), e.open && e.open !== e.gross ? el('span', t('{sum} open', { sum: cash(e.open, e.currency) })) : null),
      el('span.ov-act', e.open ? el('button.btn.sm.ov-pay', { type: 'button', onclick: () => paid(e) }, t('Paid')) : null,
        el('button.icon-btn.sm', { type: 'button', 'data-menu-trigger': '', 'aria-label': t('More for {no}', { no: e.no }), 'data-tip': 'More', html: icon('more', 16), onclick: ev => more(e, ev.currentTarget) })));
  };

  const draw = () => {
    const list = all(), ys = [...new Set(list.map(e => e.date.slice(0, 4)).filter(Boolean))].sort().reverse();
    if (year && !ys.includes(year)) year = '';
    years.replaceChildren(...(ys.length > 1 ? [selectEl([['', 'All years'], ...ys.map(y => [y, y])], year, v => { year = v; draw(); })] : []));
    years.firstChild?.setAttribute('aria-label', t('Year'));
    const s = segmented(FILTERS, filter, v => { filter = v; prefs('ledgerFilter', v); draw(); });
    [...s.children].forEach((b, i) => { const n = rows(FILTERS[i][0]).length; b.append(el('span.ov-count', String(n))); });
    seg.replaceChildren(s);
    const now = rows(filter);
    sums.replaceChildren(...ledger.sums(now).map(x => el('div.ov-total', ...[['Net', x.net], ['VAT', x.vat], ['Total', x.gross], ...(x.open ? [['Unpaid', x.open]] : []), ...(x.overdue ? [['Overdue', x.overdue, '.late']] : [])].map(([label, c, cls = '']) => el(`div${cls}`, el('span', t(label)), el('strong', cash(c, x.currency)))))));
    table.replaceChildren(...(now.length ? now.map(line) : [list.length ? el('p.ov-empty', t('Nothing here.'))
      : el('div.ov-empty', el('span', { html: icon('invoice', 34) }), el('p', t('Your invoices appear here as soon as you save, export or print them. You then see what is still open and can write reminders.')), el('button.btn.primary', { type: 'button', onclick: () => { close(null); create(); } }, t('New invoice…')))]));
    const csv = table.closest('.dialog')?.querySelector('.ov-csv');
    if (csv) csv.disabled = !now.length;
  };
  search.addEventListener('input', () => { query = search.value; draw(); });

  const exportCsv = () => {
    const heads = ['Type', 'Number', 'Date', 'Due date', 'Customer', 'Net', 'VAT', 'Total', 'Unpaid', 'Currency', 'Status', 'Paid on'].map(h => t(h));
    const words = Object.fromEntries(Object.entries({ ...STATUS, ...KIND }).map(([k, v]) => [k, t(v)]));
    return saveText(ledger.toCsv([...rows(filter)].reverse(), { heads, words, comma: LANG !== 'en' }), `${t('Invoices')} ${year || today()}.csv`);
  };
  return dialog({ title: 'Open and paid invoices', width: 920, className: 'ov-dialog', buttons: [{ label: 'Close', value: null, primary: true }],
    body: el('div.ov', el('div.ov-tools', seg, el('div.grow'), years, search), sums, table, el('p.dlg-hint', t('Saved only in this browser. Clearing its data deletes the lists, so keep a backup.'))),
    onOpen: (box, c) => { close = c; const csv = el('button.btn.ov-csv', { type: 'button', onclick: exportCsv }, t('Export table (CSV)…')); box.querySelector('.dlg-footer').prepend(csv, el('div.grow')); draw(); } });
}

/** One line for the start screen, or null when nothing is open. */
export function openLine() {
  const rows = ledger.overview().filter(e => e.open), late = rows.filter(e => e.status === 'overdue').length;
  if (!rows.length) return null;
  const list = ledger.sums(rows).map(s => cash(s.open, s.currency)).join(' + ');
  return { text: t(rows.length === 1 ? '1 open invoice, {sum}' : '{n} open invoices, {sum}', { n: rows.length, sum: list }), late: late ? t(late === 1 ? '1 is overdue' : '{n} are overdue', { n: late }) : '' };
}
