// tools.js
// Dialogs: new document, export with the choice of format, another VAT rate.

import { el, dialog, segmented, checkboxEl, field, formatBytes, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { TEMPLATES } from './templates.js';
import { sampleData } from './samples.js';
import { prepareLayout, pageSvg } from './viewer.js';
import { buildPdf } from './ops.js';
import { toCii, toUbl } from './einvoice.js';
import { toFa } from './fa3.js';
import { blockers, concerns } from './check.js';
import { defaultFormat } from './ids.js';
import { findings } from './sidebar.js';
import { prefs } from './store.js';
import { DOC_LANGS, parseNum } from './labels.js';
import { KINDS, nextNumber, hasEinvoice } from './doc.js';
import { company, suggestNumber, isUsed, setNext, setYearly, yearly } from './contacts.js';

/** Resolves with { kind, templateId, sample, lang } or null. */
export async function newDialog({ kind = 'invoice', format = null } = {}) {
  let chosen = company()?.style?.template || prefs('template') || 'classic', sample = false, lang = prefs('docLang') || LANG;
  const grid = el('div.gal-grid', { role: 'radiogroup', 'aria-label': t('Template') });
  const cards = TEMPLATES.map(tp => {
    const c = el('button.gal-card', { type: 'button', role: 'radio', 'aria-checked': String(tp.id === chosen), dataset: { id: tp.id } }, el('div.gal-thumb', el('div.tpl-spin')), el('div.gal-name', t(tp.name)), el('div.gal-desc', t(tp.desc)));
    c.addEventListener('click', () => { chosen = tp.id; cards.forEach(x => x.setAttribute('aria-checked', String(x === c))); });
    c.addEventListener('dblclick', () => c.closest('.dialog').querySelector('.dlg-footer .primary').click());
    return c;
  });
  grid.append(...cards);
  let run = 0;
  const draw = async () => {
    const mine = ++run;
    for (const tp of TEMPLATES) {
      const r = await prepareLayout(sampleData(kind, { lang, templateId: tp.id, format })).catch(() => null);
      if (mine !== run) return;
      if (r) grid.querySelector(`[data-id="${tp.id}"] .gal-thumb`).replaceChildren(pageSvg(r.pages[0], { thumb: true }));
    }
  };
  const body = el('div',
    el('div.row.wrap.gal-opts',
      segmented(Object.entries(KINDS), kind, v => { kind = v; draw(); }),
      el('div.grow'),
      segmented([[false, 'Empty'], [true, 'With example content']], sample, v => { sample = v; }),
      el('label.row.gal-lang', el('span', t('Document language')), selectEl(DOC_LANGS, lang, v => { lang = v; draw(); }))),
    grid);
  const res = dialog({ title: 'New document', body, width: 920, className: 'gal-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  draw();
  const ok = await res;
  run++;
  if (!ok) return null;
  prefs('template', chosen); prefs('docLang', lang);
  return { kind, templateId: chosen, sample, lang };
}

const enc = s => new TextEncoder().encode(s);

const base64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };

/** The bytes and file name for a format: zugferd | pdf | xrechnung | ksef | peppol. page: put the PDF into the Peppol file. */
export async function output(doc, format, { syntax = 'ubl', source = true, page = true } = {}) {
  const name = doc.name.replace(/\.(pdf|xml|json)$/i, '');
  if (format === 'xrechnung') return { bytes: enc((syntax === 'cii' ? toCii : toUbl)(doc.data, 'xrechnung')), name: `${name}.xml`, kind: 'xml' };
  if (format === 'ksef') return { bytes: enc(toFa(doc.data)), name: `${name}.xml`, kind: 'xml' };
  if (format === 'peppol') {
    const pdf = page ? base64((await output(doc, 'pdf', { source: false })).bytes) : '';
    return { bytes: enc(toUbl(doc.data, 'peppol', { pdf, pdfName: `${name}.pdf` })), name: `${name}.xml`, kind: 'xml' };
  }
  const res = await prepareLayout(doc.data);
  return { bytes: await buildPdf(doc.data, res, { zugferd: format === 'zugferd', source }), name: `${name}.pdf`, kind: 'pdf', pages: res.pages.length };
}

/** Best format when nobody is asked (Save): a ZUGFeRD PDF as soon as it is complete, unless
    you want no e-invoice or one that is a file of its own. */
export const autoFormat = doc => (hasEinvoice(doc.kind) && ['zugferd', 'xrechnung'].includes(doc.data.eformat) && !blockers(findings(doc), 'zugferd').length ? 'zugferd' : 'pdf');

/** All formats; formatsFor() picks the ones to offer. */
export const FORMATS = [
  ['zugferd', 'ZUGFeRD', 'PDF with the e-invoice inside. Readable for everyone, fits most companies.'],
  ['xrechnung', 'XRechnung', 'XML file without a page to look at. For public authorities in Germany.'],
  ['ksef', 'KSeF', 'XML file for the national system in Poland, structure FA(3).'],
  ['peppol', 'Peppol', 'XML file for companies in Belgium, Peppol BIS Billing 3.0.'],
  ['pdf', 'PDF', 'Only the page, no e-invoice.'],
];
/** The choices for a document: first the one of the seller's country, then the general ones. */
export function formatsFor(data, chosen = data.eformat) {
  const ids = [...new Set([defaultFormat(data.seller.country), ...(chosen === 'pdf' ? [] : [chosen]), 'zugferd', 'xrechnung', 'pdf'])];
  return (ids[0] === 'zugferd' ? FORMATS : ids.map(id => FORMATS.find(f => f[0] === id))).filter(f => ids.includes(f[0]));
}
/** What is left to do with a file that is not simply sent by e-mail. */
export const NEXT_STEP = {
  ksef: 'This file is not sent yet. Sign in to the free Aplikacja Podatnika KSeF (ap.ksef.mf.gov.pl), choose “Wczytaj fakturę” and add it. Then enter the KSeF number you get in the panel under “E-invoice”.',
  peppol: 'This file is not sent yet. Add it to your accounting program or to a Peppol service, which delivers it to your customer. An e-mail is enough only if your customer agrees.',
};

export async function exportDialog(doc, { saveBytes, goTo, format = null }) {
  const list = findings(doc), quote = !hasEinvoice(doc.kind);
  let fmt = format || (quote ? 'pdf' : doc.data.eformat), syntax = prefs('syntax') || 'ubl', source = prefs('source') ?? true, page = prefs('peppolPage') ?? true, out = null, run = 0, closeIt = null;
  const name = el('input.input', { type: 'text' }), info = el('div.exp-info'), issues = el('div.exp-issues');
  const formats = quote ? [['pdf', 'PDF', 'For e-mail and printing']] : formatsFor(doc.data, fmt);
  const cards = formats.map(([id, label, desc]) => el('button.fmt-card', { type: 'button', role: 'radio', dataset: { fmt: id }, onclick: () => { fmt = id; name.value = ''; refresh(); } }, el('strong', label), el('span', t(desc))));
  const syn = field('Syntax', segmented([['ubl', 'UBL'], ['cii', 'CII']], syntax, v => { syntax = v; prefs('syntax', v); refresh(); }));
  const src = el('div', checkboxEl('Include editable data', source, v => { source = v; prefs('source', v); refresh(); }), el('p.dlg-hint', t('Lets you open the PDF here again and keep editing. Leave it out if the recipient should not have it.')));
  const att = el('div', checkboxEl('Attach the page as PDF', page, v => { page = v; prefs('peppolPage', v); refresh(); })), next = el('p.dlg-hint.exp-next');
  const refresh = async () => {
    const mine = ++run;
    out = null;
    cards.forEach(c => c.setAttribute('aria-checked', String(c.dataset.fmt === fmt)));
    syn.hidden = fmt !== 'xrechnung'; src.hidden = !['zugferd', 'pdf'].includes(fmt); att.hidden = fmt !== 'peppol'; next.hidden = !NEXT_STEP[fmt]; next.textContent = NEXT_STEP[fmt] ? t(NEXT_STEP[fmt]) : '';
    const stop = blockers(list, fmt), shown = stop.length ? stop : concerns(list, fmt);
    issues.replaceChildren(...(shown.length ? [el(`p.exp-lead${stop.length ? '.bad' : ''}`, t(stop.length ? 'This format needs a few more details:' : 'You can export now. Please check:')), ...shown.map(i => el(`button.chk-item.${i.level}`, { type: 'button', onclick: () => { closeIt(null); goTo(i); } }, el('span.chk-ic', { html: icon(i.level === 'error' ? 'failCircle' : 'warnTri', 16) }), el('span', t(i.text, i.params)), el('span.chk-go', { html: icon('chevronRight', 13) })))] : [el('p.exp-lead.good', el('span', { html: icon('okCircle', 16) }), t('Everything needed is there.'))]));
    const btn = name.closest('.dialog')?.querySelector('.dlg-footer .primary');
    if (btn) btn.disabled = true;
    info.textContent = '';
    if (stop.length) return;
    try {
      const o = await output(doc, fmt, { syntax, source, page });
      if (mine !== run) return;
      out = o;
      if (!name.value) name.value = o.name;
      info.textContent = [o.pages ? t(o.pages === 1 ? '1 page' : '{n} pages', { n: o.pages }) : '', formatBytes(o.bytes.length), fmt === 'zugferd' ? 'ZUGFeRD 2 / Factur-X, EN 16931, PDF/A-3' : { xrechnung: 'XRechnung 3.0', ksef: 'FA(3)', peppol: 'Peppol BIS Billing 3.0' }[fmt] || ''].filter(Boolean).join(' · ');
      if (btn) btn.disabled = false;
    } catch (err) { console.error(err); info.textContent = t('The file could not be created: {msg}', { msg: err.message }); }
  };
  const body = el('div.stack', formats.length > 1 ? el(`div.fmt-cards${formats.length > 3 ? '.many' : ''}`, { role: 'radiogroup', 'aria-label': t('Format') }, ...cards) : null, issues, syn, field('File name', name), src, att, info, next);
  const p = dialog({ title: 'Export', body, width: 640, className: 'exp-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }], onOpen: (_, close) => { closeIt = close; refresh(); }, validate: async () => !!out });
  if (!(await p) || !out) return null;
  let file = name.value.trim() || out.name;
  if (!file.toLowerCase().endsWith(`.${out.kind}`)) file += `.${out.kind}`;
  const handle = await saveBytes(out.bytes, file, out.kind);
  return handle === false ? null : { handle, fmt, source };
}

/** Set the next number for invoices, quotes and credit notes. Resolves true when saved. */
export async function numbersDialog({ lang, openDocs = [], kind = 'invoice' }) {
  const restart = { on: yearly() };
  const rows = Object.entries(KINDS).map(([k, label]) => {
    const start = suggestNumber(k, lang, openDocs), input = el('input.input', { type: 'text', value: start, spellcheck: false, autocomplete: 'off', dataset: { next: k }, autofocus: k === kind || null }), hint = el('span.field-hint');
    const show = () => {
      const v = input.value.trim(), a = nextNumber(v, { restart: restart.on }), bad = !a;
      hint.textContent = bad ? t('The number has to contain a digit, so it can count up.') : isUsed(k, v) ? t('This number is already used. The next free one is taken.') : t('Then {a}, {b} …', { a, b: nextNumber(a, { restart: restart.on }) });
      hint.classList.toggle('bad', bad || isUsed(k, v));
      return !bad;
    };
    input.addEventListener('input', show); show();
    const f = field(label, input); f.append(hint);
    return { k, start, input, show, f };
  });
  const body = el('div.stack', el('p.dlg-hint', t('New documents get these numbers and count up from there. You can write them any way you like, for example 2026-0042 or R1001.')), ...rows.map(r => r.f),
    checkboxEl('Start at 1 again each new year', restart.on, v => { restart.on = v; rows.forEach(r => r.show()); }), el('p.dlg-hint', t('Works when the number contains the year.')));
  const ok = await dialog({ title: 'Invoice numbers', body, width: 440, className: 'num-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }], validate: () => { const wrong = rows.find(r => !r.show()); wrong?.input.focus(); return !wrong; } });
  if (!ok) return false;
  setYearly(restart.on);
  for (const r of rows) if (r.input.value.trim() !== r.start) setNext(r.k, r.input.value);
  return true;
}

export async function rateDialog(value) {
  const input = el('input.input', { type: 'text', inputmode: 'decimal', value: value || '' });
  const ok = await dialog({ title: 'Other rate', body: field('VAT in %', input), width: 320 });
  return ok ? Math.max(0, Math.min(100, parseNum(input.value, LANG))) : null;
}
