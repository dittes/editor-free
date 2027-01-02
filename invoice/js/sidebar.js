// sidebar.js
// Left sidebar: Check (what is still missing, for the PDF and for e-invoices), Templates
// (live thumbnails of your document) and Contacts (saved customers and products).

import { emit, on, prefs } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TEMPLATES } from './templates.js';
import { prepareLayout, pageSvg, lettersMissing } from './viewer.js';
import { check, blockers, concerns } from './check.js';
import { defaultFormat } from './ids.js';
import { customers, products, forget, numberTaken } from './contacts.js';
import { price } from './labels.js';
import { ALL_KINDS, hasEinvoice } from './doc.js';

export const findings = doc => check(doc.data, { taken: numberTaken(doc), missing: lettersMissing(doc.data) });

/** Formats to report on: the usual one of the seller's country and the one chosen. */
const reported = d => { const home = defaultFormat(d.seller.country), list = home === 'zugferd' ? ['zugferd', 'xrechnung'] : [home]; return d.eformat === 'pdf' || list.includes(d.eformat) ? list : [...list, d.eformat]; };
const NAMES = { zugferd: 'ZUGFeRD', xrechnung: 'XRechnung', ksef: 'KSeF', peppol: 'Peppol' };

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    Object.assign(this, { rail, panel, viewer, actions, doc: null, tab: prefs('sidetab') || 'check', query: '' });
    this.views = {};
    for (const [id, ic, label] of [['check', 'okCircle', 'Check'], ['templates', 'template', 'Templates'], ['book', 'user', 'Customers and products']]) {
      rail.append(el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20), onclick: () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id) }));
      this.views[id] = el('div.side-view');
      panel.append(el('div.side-pane', { dataset: { pane: id } }, el('div.side-head', el('span', t(label))), this.views[id]));
    }
    on('rendered', () => this.refreshSoon());
    on('book', () => { if (this.tab === 'book') this.renderBook(); });
    this.show(document.body.classList.contains('side-collapsed') ? null : this.tab);
  }

  show(tab) {
    document.body.classList.toggle('side-collapsed', !tab);
    if (tab) { this.tab = tab; prefs('sidetab', tab); }
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === this.tab));
    this.refresh();
    emit('layout');
  }
  setDoc(doc) { this.doc = doc; this.thumbKey = null; this.refresh(); }
  refreshSoon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.refresh(), this.tab === 'templates' ? 500 : 120); }
  refresh() {
    if (!this.doc) return;
    if (document.body.classList.contains('side-collapsed') && !document.body.classList.contains('side-open')) return;
    if (this.tab === 'check') this.renderCheck();
    if (this.tab === 'templates') this.renderTemplates();
    if (this.tab === 'book' && !this.views.book.contains(document.activeElement)) this.renderBook();
  }

  // ─── Check ──────────────────────────────────────────────────────────

  renderCheck() {
    const doc = this.doc, list = findings(doc), quote = !hasEinvoice(doc.kind);
    const row = i => el(`button.chk-item.${i.level}`, { type: 'button', onclick: () => this.actions.goTo(i) }, el('span.chk-ic', { html: icon(i.level === 'error' ? 'failCircle' : 'warnTri', 16) }), el('span', t(i.text, i.params)), el('span.chk-go', { html: icon('chevronRight', 13) }));
    const group = (title, help, items) => (items.length ? el('div.chk-group', el('h3', t(title)), help ? el('p.side-note', t(help)) : null, ...items.map(row)) : null);
    const law = list.filter(i => i.scope === 'law'), formats = reported(doc.data), of = (scope, format) => (formats.includes(format) ? list.filter(i => i.scope === scope) : []);
    const en = list.filter(i => i.scope === 'en' || (i.scope === 'eu' && formats.some(f => concerns([i], f).length)));
    const status = (name, target, sub) => { const n = blockers(list, target).length; return el(`div.chk-fmt${n ? '' : '.ok'}`, el('span', { html: icon(n ? 'warnTri' : 'okCircle', 18) }), el('div', el('strong', name), el('span', n ? t(n === 1 ? '1 detail missing' : '{n} details missing', { n }) : t(sub)))); };
    const errors = law.filter(i => i.level === 'error').length;
    this.views.check.replaceChildren(...[
      quote ? el(`div.chk-fmt${errors ? '' : '.ok'}`, el('span', { html: icon(errors ? 'warnTri' : 'okCircle', 18) }), el('div', el('strong', t(ALL_KINDS[doc.kind])), el('span', errors ? t(errors === 1 ? '1 detail missing' : '{n} details missing', { n: errors }) : t('Complete'))))
        : el('div.chk-fmts', ...formats.map(f => status(NAMES[f], f, 'Ready to export'))),
      group(quote ? 'To complete' : 'Needed on every invoice', null, law),
      group('For e-invoices', null, en),
      group('Only for XRechnung', 'Public authorities in Germany ask for XRechnung. For companies, ZUGFeRD is enough.', of('xr', 'xrechnung')),
      group('For KSeF', 'The national system for invoices in Poland.', of('ks', 'ksef')),
      group('For Peppol', 'The network that carries invoices between companies in Belgium.', of('pp', 'peppol')),
      law.length || en.length || formats.some(f => concerns(list, f).length) ? null : el('p.side-note', t('Nothing is missing.')),
      quote ? null : el('p.side-note', t('This check covers the rules most invoices meet. It is no tax advice.')),
    ].filter(Boolean));
  }

  // ─── Templates ──────────────────────────────────────────────────────

  async renderTemplates() {
    const doc = this.doc, view = this.views.templates;
    if (view.dataset.doc !== doc.id) {
      view.dataset.doc = doc.id;
      view.replaceChildren(el('div.tpl-grid', ...TEMPLATES.map(tp => el('button.tpl-card.s-item', { type: 'button', dataset: { id: tp.id }, title: t(tp.desc), onclick: () => this.actions.setTemplate(tp.id) }, el('div.tpl-thumb', el('div.tpl-spin')), el('div.tpl-name', t(tp.name)), el('div.tpl-desc', t(tp.desc))))));
    }
    view.querySelectorAll('.tpl-card').forEach(c => c.classList.toggle('on', c.dataset.id === doc.style.template));
    const key = doc.id + doc.snapshot();
    if (key === this.thumbKey) return;
    this.thumbKey = key;
    for (const tp of TEMPLATES) {
      if (this.thumbKey !== key || this.doc !== doc) return;
      const res = await prepareLayout(doc.data, { style: { template: tp.id, font: tp.font, accent: tp.accent, size: tp.size } }).catch(() => null);
      const box = view.querySelector(`[data-id="${tp.id}"] .tpl-thumb`);
      if (res && box) { box.replaceChildren(pageSvg(res.pages[0], { thumb: true })); box.style.aspectRatio = `${res.pages[0].w} / ${res.pages[0].h}`; }
      await new Promise(r => setTimeout(r));
    }
  }

  // ─── Customers and products ─────────────────────────────────────────

  renderBook() {
    const view = this.views.book, hit = x => Object.values(x).join(' ').toLowerCase().includes(this.query.trim().toLowerCase());
    const lang = this.doc.data.lang, cur = this.doc.data.currency;
    const row = (kind, x, sub, use, tip) => el('div.book-row', el('button.book-use', { type: 'button', 'data-tip': tip, onclick: use }, el('strong', x.name), el('span', sub)),
      el('button.icon-btn.xs', { 'data-tip': 'Remove from list', 'aria-label': t('Remove from list'), html: icon('close', 13), onclick: () => { forget(kind, x.id); this.renderBook(); } }));
    const list = (title, kind, all, make, empty) => el('div.chk-group', el('h3', t(title)), ...(all.filter(hit).map(make)), all.length ? null : el('p.side-note', t(empty)));
    const input = el('input.input', { type: 'search', placeholder: t('Search'), 'aria-label': t('Search'), value: this.query });
    const body = el('div');
    const fill = () => { body.replaceChildren(
      list('Customers', 'customers', customers(), c => row('customers', c, [c.zip, c.city].filter(Boolean).join(' ') || c.customerNo, () => this.actions.useCustomer(c), 'Use in this document'), 'Save a customer in the panel on the right to use them again.'),
      list('Products and services', 'products', products(), p => row('products', p, price(p.price, cur, lang), () => this.actions.useProduct(p), 'Add to this document'), 'Select an item and save it to use it again.')); };
    input.addEventListener('input', () => { this.query = input.value; fill(); });
    fill();
    view.replaceChildren(el('div.book-search', input), body,
      el('p.side-note', t('Saved only in this browser. Clearing its data deletes the lists, so keep a backup.')),
      el('div.row.book-btns', el('button.btn.sm', { type: 'button', onclick: () => this.actions.saveBook() }, t('Save backup…')), el('button.btn.sm', { type: 'button', onclick: () => this.actions.loadBook() }, t('Load backup…'))));
  }
}
