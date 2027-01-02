// repeatview.js
// Repeating invoices on the screen: the dialog that sets one up and the window with all
// of them. The dates and the invoices themselves come from repeat.js.

import { el, dialog, field, selectEl, checkboxEl, showMenu, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { uid } from './doc.js';
import { money, dateText, today } from './labels.js';
import * as R from './repeat.js';

const EVERY = { week: ['Every week', 'Every {n} weeks'], month: ['Every month', 'Every {n} months'], year: ['Every year', 'Every {n} years'] };
const rhythm = e => t(EVERY[e.unit][e.every === 1 ? 0 : 1], { n: e.every });
const day = iso => dateText(iso, LANG);
const failed = err => { console.error(err); toast(t('This browser could not store the repeating invoice. Free some space or leave private browsing, then try again.'), { kind: 'error', timeout: 9000 }); };

/**
 * Sets up or changes a repeating invoice.
 * @param data  the invoice to repeat; old: the entry it already belongs to
 * Resolves with the stored entry or null.
 */
export async function repeatDialog(data, old = null, { fresh = true } = {}) {
  const e = { id: uid(), unit: 'month', every: 1, n: 0, left: null, until: '', shift: true, paused: false, ...old }, from = data.planned || data.meta.date || today(), now = today();
  const suggest = () => { for (let i = 1; i < 600; i++) { const d = R.dateAt({ ...e, first: from }, i); if (d >= now) return d; } return now; };
  let own = !!old, end = e.left !== null ? 'count' : e.until ? 'date' : 'never';
  const every = el('input.input', { type: 'number', min: 1, max: 99, value: e.every, 'aria-label': t('Number') });
  const next = el('input.input', { type: 'date', value: (old && R.nextDate(old)) || suggest() });
  const until = el('input.input', { type: 'date', value: e.until, 'aria-label': t('Last day') }), left = el('input.input', { type: 'number', min: 1, max: 999, value: e.left ?? 12, 'aria-label': t('Number of invoices') });
  const preview = el('div.rp-preview', { role: 'status' });
  const draft = () => ({ ...e, every: Math.max(1, Math.min(99, Math.round(+every.value) || 1)), first: next.value, n: 0, until: end === 'date' ? until.value : '', left: end === 'count' ? Math.max(1, Math.round(+left.value) || 1) : null });
  const wrong = () => (!next.value ? 'Enter the date of the next invoice.' : end === 'date' && !until.value ? 'Enter the last day.' : end === 'date' && until.value < next.value ? 'The last day is before the next invoice.' : '');
  const draw = () => {
    until.hidden = end !== 'date'; left.hidden = end !== 'count';
    const bad = wrong(), x = draft();
    preview.classList.toggle('bad', !!bad);
    if (bad) { preview.replaceChildren(el('p', t(bad))); return; }
    const list = R.dates(x, 4), r = R.invoiceFor(data, x, list[0], { now: '' }), seen = new Map(r.changes.map(c => [c.join('|'), c])), p = [data.meta, r.data.meta];
    if (data.meta.deliveryMode === 'period' && data.meta.from && data.meta.to) { const c = p.map(m => `${dateText(m.from, data.lang)} – ${dateText(m.to, data.lang)}`); if (c[0] !== c[1]) seen.set(c.join('|'), c); }
    preview.replaceChildren(
      el('p', el('strong', t('Next dates')), ' ', list.slice(0, 3).map(day).join(', ') + (list.length > 3 ? ' …' : '')),
      seen.size ? el('p', el('strong', t('Moves on in the text')), ...[...seen.values()].slice(0, 6).flatMap(([a, b]) => [el('br'), `${a} → ${b}`])) : e.shift ? el('p', t('No month or date found in the texts. Write one into an item, for example “{text}”, and it moves on by itself.', { text: new Date().toLocaleDateString(LANG, { month: 'long', year: 'numeric' }) })) : null);
  };
  const again = () => { if (!own) { e.every = draft().every; next.value = suggest(); } draw(); };
  every.addEventListener('input', again);
  next.addEventListener('input', () => { own = true; draw(); });
  until.addEventListener('input', draw); left.addEventListener('input', draw);
  const unit = selectEl([['week', 'Weeks'], ['month', 'Months'], ['year', 'Years']], e.unit, v => { e.unit = v; again(); });
  unit.setAttribute('aria-label', t('Unit of time'));
  const ends = selectEl([['never', 'Never'], ['date', 'On a date'], ['count', 'After a number of invoices']], end, v => { end = v; draw(); });
  const shift = checkboxEl('Move months and dates in the texts on', e.shift, v => { e.shift = v; draw(); });
  const body = el('div.stack',
    el('p.dlg-hint', t(fresh ? 'This invoice is the pattern for the next ones. Each gets a new number, and you check it before it goes out.' : 'To change items or prices, open the newest invoice of this series, edit it and choose “Repeat this invoice…” again.')),
    el('div.row.two', el('div.field', el('span.field-label', t('Repeat every')), el('div.row', every, unit)), field('Next invoice on', next)),
    el('div.row.two', field('Ends', ends), el('div.rp-end', until, left)), shift, preview);
  draw();
  const ok = await dialog({ title: 'Repeat invoice', body, width: 520, className: 'rp-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }], validate: () => { draw(); return !wrong(); } });
  if (!ok) return null;
  const x = draft();
  // An unchanged date keeps its place in the series, so that the 31st comes back after February
  if (old && old.unit === x.unit && old.every === x.every && R.nextDate(old) === x.first) Object.assign(x, { first: old.first, n: old.n });
  try { return await R.save(x, fresh ? data : null); } catch (err) { failed(err); return null; }
}

/**
 * The window with all repeating invoices.
 * @param create([{ id, date }])  makes the invoices; @param saveText(text, name) saves the calendar file
 * @param current()               opens the dialog for the open document, or null when there is none
 */
export function repeatsDialog({ create, saveText, current, blank }) {
  let close = null;
  const table = el('div.ov-list'), btn = () => table.closest('.dialog')?.querySelector('.rp-all');
  const make = async list => { close(null); await create(list); };
  const all = () => R.repeats().map(e => ({ e, next: R.nextDate(e), due: R.dueDates(e) })).sort((a, b) => (!a.next - !b.next) || (a.e.paused - b.e.paused) || a.next.localeCompare(b.next));
  const edit = async e => { const d = await R.templateOf(e.id); if (!d) { failed(new Error('copy missing')); return; } if (await repeatDialog(d, e, { fresh: false })) draw(); };
  const set = (e, fn) => { try { R.change(e.id, fn); } catch (err) { failed(err); } draw(); };
  const calendar = e => saveText(R.toIcs(e, { title: t('Invoice for {name}', { name: e.name || e.no }), text: `${t('Create it in Invoice Studio under “Repeating invoices”:')} https://editor-free.com/invoice/` }), `${t('Repeating invoice')} ${e.name}`.trim().replace(/[\\/:*?"<>|\n]+/g, '-') + '.ics');
  const more = ({ e, next }, node) => {
    const r = node.getBoundingClientRect();
    showMenu([
      { label: 'Change…', icon: 'editText', action: () => edit(e) },
      next ? { label: e.paused ? 'Continue' : 'Pause', icon: e.paused ? 'redo' : 'pause', action: () => set(e, x => { x.paused = !x.paused; }) } : null,
      next ? { label: 'Skip the next one', icon: 'chevronRight', action: () => { try { R.advance(e.id, false); } catch (err) { failed(err); } draw(); } } : null,
      next ? { label: 'Add to your calendar…', icon: 'download', action: () => calendar(e) } : null,
      '-',
      { label: 'Delete', icon: 'trash', action: async () => { const back = await R.remove(e.id); draw(); toast(t('Repeating invoice deleted'), { action: { label: t('Undo'), run: async () => { try { await back(); } catch (err) { failed(err); } draw(); } } }); } },
    ].filter(Boolean), r.right - 220, r.bottom + 4);
  };
  const line = x => {
    const { e, next, due } = x, name = e.name || e.no || t('Invoice');
    const [cls, state] = !next ? ['cancelled', 'Finished'] : e.paused ? ['quote', 'Paused'] : due.length ? ['open', 'Due'] : ['paid', 'Active'];
    const note = [due.length > 1 ? t('{n} invoices, since {date}', { n: due.length, date: day(due[0]) }) : next ? t('Next on {date}', { date: day(next) }) : '', e.left ? t('{n} left', { n: e.left }) : next && e.until ? t('until {date}', { date: day(e.until) }) : ''].filter(Boolean).join(' · ');
    return el('div.ov-row.rp-row', { dataset: { id: e.id, status: cls } },
      el('button.ov-main', { type: 'button', 'data-tip': 'Change', onclick: () => edit(e) }, el('strong', name), el('span', rhythm(e))),
      el('span.ov-state', el(`span.ov-badge.${cls}`, t(state)), el('span.ov-note', note)),
      el('span.ov-sum', el('strong', money(e.gross, e.currency, LANG))),
      el('span.ov-act', next && !e.paused ? el('button.btn.sm.rp-make', { type: 'button', 'aria-label': t('Create the next invoice for {name}', { name }), onclick: () => make((due.length ? due : [next]).map(date => ({ id: e.id, date }))) }, t(due.length > 1 ? 'Create {n}' : due.length ? 'Create' : 'Create now', { n: due.length })) : null,
        el('button.icon-btn.sm', { type: 'button', 'data-menu-trigger': '', 'aria-label': t('More for {no}', { no: name }), 'data-tip': 'More', html: icon('more', 16), onclick: ev => more(x, ev.currentTarget) })));
  };
  const draw = () => {
    const list = all(), due = list.flatMap(x => x.due);
    table.replaceChildren(...(list.length ? list.map(line)
      : [el('div.ov-empty', el('span', { html: icon('repeat', 34) }), el('p', t('Rent, maintenance, subscriptions: write the invoice once, then choose “Repeat this invoice…” in the Document menu. When the next one is due, it is ready with a new number and date.')),
        el('button.btn.primary', { type: 'button', onclick: () => { close(null); (current || blank)(); } }, t(current ? 'Repeat this invoice…' : 'New invoice…')))]));
    const b = btn(); if (b) { b.hidden = due.length < 2; b.textContent = t('Create all {n} due invoices', { n: due.length }); }
  };
  return dialog({ title: 'Repeating invoices', width: 760, className: 'ov-dialog', buttons: [{ label: 'Close', value: null, primary: true }],
    body: el('div.ov', table, el('p.dlg-hint', t('The app reminds you when you open it; it cannot send invoices by itself. Add a date to your calendar if you want a reminder there. Saved only in this browser, so keep a backup.'))),
    onOpen: (box, c) => { close = c; const b = el('button.btn.rp-all', { type: 'button', onclick: () => make(all().flatMap(x => x.due.map(date => ({ id: x.e.id, date }))).sort((a, z) => a.date.localeCompare(z.date))) }); box.querySelector('.dlg-footer').prepend(b, el('div.grow')); draw(); } });
}

/** One line for the start screen, or null when nothing is due. */
export function dueLine() {
  const n = R.dueList().reduce((s, x) => s + x.due.length, 0);
  return n ? t(n === 1 ? '1 repeating invoice is due' : '{n} repeating invoices are due', { n }) : null;
}
