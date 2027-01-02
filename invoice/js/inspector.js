// inspector.js
// Right-hand panel. Sections for the document, customer, company, VAT, payment and
// design; with an item selected, a form for that item. It edits the same data as the page.

import { state, emit, on, select } from './store.js';
import { el, colorRow, slider, selectEl, segmented, checkboxEl, field, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { FAMILIES } from './fonts.js';
import { TEMPLATES, ACCENTS } from './templates.js';
import { fieldType, KINDS, hasEinvoice, VAT_RATES, taxNote } from './doc.js';
import { DOC_LANGS, CURRENCIES, UNITS, unitName, countryList, num, pct, money, price } from './labels.js';
import { ibanOk, blockers } from './check.js';
import { findings } from './sidebar.js';
import { FORMATS, formatsFor } from './tools.js';
import { needsRate, peppolOf } from './ids.js';
import { saveCustomer, saveProduct } from './contacts.js';
import { pt, enterGoesOn } from '../../shared/phone.js';

/** The paragraph is the one of German law. */
const taxLabels = d => TAX_LABELS.map(([k, l]) => [k, k === 'small' && d.seller.country === 'DE' ? 'Small business (§ 19 UStG)' : l]);
const TAX_LABELS = [['standard', 'Normal VAT'], ['small', 'Small business'], ['reverse', 'Reverse charge'], ['intra', 'Supply within the EU'], ['export', 'Export outside the EU'], ['exempt', 'Exempt for another reason']];

const VAT_HINT = { PL: 'In Poland this is the NIP, ten digits.', BE: 'In Belgium this is the enterprise number, for example BE 0123.456.749.' };

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.open = 'doc';
    enterGoesOn(root);
    on('rendered', () => this.einvStatus());
    on('selection', s => { const was = this.shownItem; if (s) this.open = s.sec === 'item' ? (this.inForm?.() ? 'items' : this.open) : s.sec; this.render(); if (this.inForm?.()) this.place(was); });
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (this.busy) return; if (e.detail?.live) this.sync(); else this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.start();
  }

  /** Phones: a new document starts with the customer, others with their items. */
  start() {
    if (!this.doc) { this.render(); return; }
    if (this.inForm?.()) this.open = this.doc.data.buyer.name ? 'items' : 'buyer'; else if (this.open === 'items') this.open = 'doc';
    this.render();
    this.root.scrollTop = 0;
  }
  /** Phones: an item starts at its top, and closing it leads back to its line in the list. */
  place(was) {
    if (this.shownItem) { if (this.shownItem !== was) this.root.scrollTop = 0; } else if (was) this.root.querySelector(`.m-row[data-item="${was}"]`)?.scrollIntoView({ block: 'center' });
  }

  /** While you type on the page, the matching inputs follow without a rebuild. */
  sync() {
    for (const n of this.root.querySelectorAll('[data-bind]')) if (n !== document.activeElement && 'value' in n) n.value = this.doc.inputValue(n.dataset.bind);
    this.summaries();
  }

  quiet(fn) { this.busy = true; try { return fn(); } finally { this.busy = false; } }
  change(label, fn) { this.doc.change(label, fn); }

  /** An input that edits the document live and records one undo step. */
  input(bind, attrs = {}, tag = 'input') {
    const doc = this.doc, type = fieldType(bind);
    const n = el(`${tag}.input`, { ...(tag === 'input' ? { type: type === 'date' ? 'date' : 'text' } : {}), ...(type === 'num' ? { inputmode: 'decimal' } : {}), autocomplete: 'off', dataset: { bind }, ...attrs, placeholder: attrs.placeholder ? t(attrs.placeholder) : null });
    n.value = doc.inputValue(bind);
    let before = null;
    const commit = () => { if (before === null) return; const changed = before !== doc.snapshot(); this.quiet(() => doc.commitFrom('Edit field', before)); before = null; if (changed) emit('edited', bind); this.summaries(); };
    n.addEventListener('input', () => { before ??= doc.snapshot(); this.quiet(() => doc.live(() => doc.set(bind, n.value))); if (bind === 'meta.date') this.sync(); });
    n.addEventListener('change', commit);
    n.addEventListener('blur', () => { commit(); if (type === 'num') n.value = doc.inputValue(bind); });
    return n;
  }
  f(label, bind, attrs, hint) { return field(label, this.input(bind, attrs), hint); }
  area(label, bind, rows = 2, hint) { return field(label, this.input(bind, { rows, spellcheck: true }, 'textarea'), hint); }
  choice(label, bind, options, after) { const s = selectEl(options, this.doc.get(bind), v => { this.change('Edit field', () => this.doc.set(bind, v)); emit('edited', bind); after?.(v); }); s.dataset.bind = bind; return field(label, s); }
  pair(...k) { return el('div.row.two', ...k); }

  sliderFor(min, max, step, key, fmt) {
    const doc = this.doc;
    let before = null;
    return slider(min, max, step, doc.style[key], (v, final) => {
      before ??= doc.snapshot();
      this.quiet(() => { doc.live(d => { d.style[key] = v; }); if (final) { doc.commitFrom('Change design', before); before = null; emit('edited', `style.${key}`); } });
    }, fmt);
  }

  render() {
    const doc = this.doc, keep = this.root.scrollTop, focus = document.activeElement?.closest?.('#inspector') ? document.activeElement.dataset.bind : null;
    this.root.replaceChildren();
    if (!doc) return;
    const item = state.selection?.sec === 'item' && doc.item(state.selection.item);
    this.shownItem = item ? item.id : null;
    if (item) this.renderItem(item); else this.renderSections();
    this.root.scrollTop = keep;
    if (focus) this.root.querySelector(`[data-bind="${focus}"]`)?.focus({ preventScroll: true });
  }

  /** Opens a section and puts the cursor into a field. */
  focus(sec, bind) {
    if (sec !== 'item' && this.open !== sec) { this.open = sec; this.render(); }
    const go = () => {
      const n = (bind && this.root.querySelector(`[data-bind="${bind}"]`)) || this.root.querySelector('.insp-body input, .insp-body select');
      n?.closest('details')?.setAttribute('open', '');
      n?.scrollIntoView({ block: 'center' }); n?.focus({ preventScroll: true });
    };
    // Right away, so that typing is never lost, and once more after the click that led here,
    // because the browser then moves the focus to the page
    go();
    const typing = document.activeElement;
    requestAnimationFrame(() => { if (!document.activeElement?.closest('.inspector, #inspector') || document.activeElement === typing) go(); });
  }

  renderSections() {
    const einv = hasEinvoice(this.doc.kind), reminder = this.doc.kind === 'reminder';
    if ((!einv && this.open === 'einv') || (reminder && this.open === 'tax')) this.open = 'doc';
    const defs = [
      ['doc', 'fileText', 'Document', () => this.docForm()], ...(einv ? [['einv', 'code', 'E-invoice', () => this.einvForm()]] : []), ['buyer', 'user', 'Customer', () => this.buyerForm()], ['seller', 'briefcase', 'Your company', () => this.sellerForm()],
      ...(reminder ? [] : [['tax', 'percent', 'VAT, discount, shipping', () => this.taxForm()]]), ['pay', 'bank', 'Payment', () => this.payForm()], ['design', 'palette', 'Design', () => this.designForm()],
    ];
    if (this.inForm?.()) {
      defs.push(['items', 'list', 'Items', () => this.itemList()]);
      const order = ['buyer', 'items', 'doc', 'tax', 'pay', 'seller', 'design', 'einv'];
      defs.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    }
    for (const [id, ic, title, body] of defs) {
      const on_ = this.open === id;
      const head = el('button.acc-head', { type: 'button', 'aria-expanded': String(on_), dataset: { sec: id }, onclick: () => { this.open = on_ ? null : id; select(this.open); this.render(); } },
        el('span', { html: icon(ic, 17) }), el('span.acc-title', t(title)), el('span.acc-sum'), el('span.acc-caret', { html: icon(on_ ? 'chevronUp' : 'chevronDown', 14) }));
      this.root.append(el(`section.acc${on_ ? '.open' : ''}`, head, on_ ? el('div.insp-body', ...body().filter(Boolean)) : null));
    }
    this.summaries(); this.einvStatus();
  }

  summaries() {
    const doc = this.doc, d = doc?.data;
    if (!d) return;
    const next = this.root.querySelector('.num-next');
    if (next) next.textContent = t({ invoice: 'Next invoice: {no}', quote: 'Next quote: {no}', credit: 'Next credit note: {no}' }[d.kind], { no: this.actions.nextNumber(d.kind).replace(/-/g, '\u2011') });
    const text = { items: String(d.items.length), doc: d.kind === 'reminder' ? d.meta.refNo : d.meta.number, einv: d.eformat === 'pdf' ? t('None') : FORMATS.find(f => f[0] === d.eformat)[1], buyer: d.buyer.name, seller: d.seller.name, tax: d.taxMode === 'standard' ? '' : t(taxLabels(d).find(x => x[0] === d.taxMode)[1]), pay: d.pay.iban ? `… ${d.pay.iban.replace(/\s/g, '').slice(-4)}` : '', design: t(TEMPLATES.find(x => x.id === d.style.template).name) };
    for (const h of this.root.querySelectorAll('.acc-head')) h.querySelector('.acc-sum').textContent = h.getAttribute('aria-expanded') === 'true' ? '' : text[h.dataset.sec];
  }

  // ─── Document ───────────────────────────────────────────────────────

  docForm() {
    const doc = this.doc, d = doc.data, m = d.meta;
    const langs = this.pair(
      field('Language', selectEl(DOC_LANGS, d.lang, v => this.actions.setDocLang(v))),
      field('Currency', selectEl([...new Set([...CURRENCIES, d.currency])].map(c => [c, c]), d.currency, v => this.change('Change currency', x => { x.currency = v; }))));
    const rate = needsRate(d) ? field(d.seller.country === 'PL' ? 'Exchange rate to PLN' : 'Exchange rate to EUR', this.input('meta.rate'), d.seller.country === 'PL' ? 'Average rate of the NBP from the last working day before the tax point or the invoice date.' : 'The VAT also has to be stated in euros.') : null;
    const texts = [this.area('Introduction', 'text.intro'), this.area('Terms', 'text.terms'), this.area('Closing text', 'text.outro')];
    if (d.kind === 'reminder') return [
      el('div.kind-seg', field('Reminder', segmented([[1, 'First'], [2, 'Second'], [3, 'Last']], d.level, v => this.actions.setLevel(v)))),
      this.pair(this.f('Date', 'meta.date'), this.f('Pay by', 'meta.due')),
      this.pair(this.f('Unpaid invoice', 'meta.refNo'), this.f('Dated', 'meta.refDate')),
      el('button.btn.sm', { type: 'button', onclick: () => this.actions.addFee() }, el('span', { html: icon('plus', 14) }), t('Add a reminder fee')),
      langs, ...texts,
    ];
    const mode = selectEl([['date', 'On one day'], ['period', 'Over a period'], ['none', 'Not stated']], m.deliveryMode, v => this.change('Edit field', x => { x.meta.deliveryMode = v; if (v === 'period' && !x.meta.from) { x.meta.from = x.meta.delivery || x.meta.date; x.meta.to = x.meta.date; } if (v === 'date' && !x.meta.delivery) x.meta.delivery = x.meta.date; }));
    return [
      el('div.kind-seg', field('Type', segmented(Object.entries(KINDS), d.kind, v => this.actions.setKind(v)))),
      this.pair(this.f('Number', 'meta.number', { spellcheck: false }), this.f('Date', 'meta.date')),
      el('div.num-row', el('span.num-next'), el('button.link-btn', { type: 'button', onclick: () => this.actions.editNumbers() }, t('Change…'))),
      d.kind === 'invoice' ? this.f('Due date', 'meta.due') : d.kind === 'quote' ? this.f('Valid until', 'meta.valid') : this.pair(this.f('Corrects invoice', 'meta.refNo'), this.f('Dated', 'meta.refDate')),
      field('Date of supply', mode),
      m.deliveryMode === 'date' ? this.f('Date', 'meta.delivery') : m.deliveryMode === 'period' ? this.pair(this.f('From', 'meta.from'), this.f('To', 'meta.to')) : null,
      this.f('Order number', 'meta.orderNo'),
      this.f('Contract number', 'meta.contractNo'),
      this.f('Leitweg-ID or customer’s reference', 'meta.buyerRef', { spellcheck: false }, 'German public authorities give you a Leitweg-ID, for example 04011000-12345-03.'),
      langs, rate, ...texts,
    ];
  }

  // ─── E-invoice ──────────────────────────────────────────────────────

  einvForm() {
    const d = this.doc.data, credit = d.kind === 'credit', tick = (label, k) => checkboxEl(label, d[k], v => { this.change('Edit field', x => { x[k] = v; }); emit('edited', k); });
    const ids = ['seller', 'buyer'].map(p => { const n = this.input(`${p}.peppol`, { spellcheck: false }); n.placeholder = peppolOf({ ...d[p], peppol: '' }); return field(p === 'seller' ? 'Your Peppol ID' : 'The customer’s Peppol ID', n); });
    const cards = formatsFor(d).map(([id, label, desc]) => el('button.fmt-card', { type: 'button', role: 'radio', 'aria-checked': String(d.eformat === id), dataset: { eformat: id }, onclick: () => { this.change('Change e-invoice format', x => { x.eformat = id; }); this.root.querySelector(`[data-eformat="${id}"]`)?.focus(); } }, el('strong', id === 'pdf' ? t('PDF without e-invoice') : label), el('span', t(desc))));
    return [
      el('div.einv-cards', { role: 'radiogroup', 'aria-label': t('E-invoice') }, ...cards),
      d.eformat === 'xrechnung' ? this.f('Leitweg-ID or customer’s reference', 'meta.buyerRef', { spellcheck: false }, 'German public authorities give you a Leitweg-ID, for example 04011000-12345-03.') : null,
      ...(d.eformat === 'ksef' ? [
        credit ? this.f('KSeF number of the corrected invoice', 'meta.refKsef', { spellcheck: false }) : tick('Split payment (mechanizm podzielonej płatności)', 'splitPay'),
        credit ? null : el('p.field-hint', t('Needed above 15,000 zloty for goods and services of annex 15 of the Polish VAT act.')),
        tick('Cash accounting (metoda kasowa)', 'cashAcc'),
        this.f('KSeF number', 'meta.ksefNo', { spellcheck: false }, 'You get it once the file is in KSeF. It is printed on the page and carried over to a credit note.')] : []),
      ...(d.eformat === 'peppol' ? [...ids, el('p.field-hint', t('In Belgium the ID follows from the VAT number. Enter one only if it differs.'))] : []),
      el('div.einv-status'),
      el('button.btn.primary', { type: 'button', onclick: () => this.actions.exportEinvoice() }, t(d.eformat === 'pdf' ? 'Export PDF…' : 'Export e-invoice…')),
    ];
  }
  /** What the chosen format still needs; follows every edit. */
  einvStatus() {
    const box = this.root.querySelector('.einv-status');
    if (!box || !this.doc) return;
    const stop = blockers(findings(this.doc), this.doc.data.eformat), n = stop.length;
    box.replaceChildren(el(`div.chk-fmt${n ? '' : '.ok'}`, el('span', { html: icon(n ? 'warnTri' : 'okCircle', 18) }), el('div', el('strong', n ? t(n === 1 ? '1 detail missing' : '{n} details missing', { n }) : t('Ready to export')))),
      ...stop.map(i => el(`button.chk-item.${i.level}`, { type: 'button', onclick: () => this.actions.goTo(i) }, el('span.chk-ic', { html: icon('failCircle', 16) }), el('span', t(i.text, i.params)), el('span.chk-go', { html: icon('chevronRight', 13) }))));
  }

  // ─── Customer and company ───────────────────────────────────────────

  address(p) {
    return [
      this.f('Name', `${p}.name`), this.f('Contact person', `${p}.contact`), this.f('Street and number', `${p}.street`), this.f('Address line 2', `${p}.line2`),
      el('div.row.zip', this.f('Postcode', `${p}.zip`), this.f('City', `${p}.city`)),
      this.choice('Country', `${p}.country`, countryList(LANG)),
    ];
  }

  buyerForm() {
    return [
      el('div.row', el('button.btn.sm', { type: 'button', 'data-menu-trigger': '', onclick: e => this.actions.customerMenu(e.currentTarget) }, el('span', { html: icon('user', 14) }), t('Choose customer…')),
        el('button.btn.sm', { type: 'button', onclick: () => { const r = saveCustomer(this.doc.data.buyer); toast(r ? t(r.updated ? 'Customer updated' : 'Customer saved') : t('Enter a name first.'), { kind: r ? 'success' : 'warn' }); emit('book'); } }, el('span', { html: icon('save', 14) }), t('Save customer'))),
      ...this.address('buyer'),
      this.f('E-mail', 'buyer.email', { type: 'email' }), this.f('VAT ID', 'buyer.vatId', { spellcheck: false }, VAT_HINT[this.doc.data.buyer.country]), this.f('Customer number', 'buyer.customerNo'),
    ];
  }

  sellerForm() {
    return [
      el('p.insp-help', t('Your details are remembered in this browser for the next document.')),
      ...this.address('seller'),
      this.f('Phone', 'seller.phone', { type: 'tel' }), this.f('E-mail', 'seller.email', { type: 'email' }), this.f('Website', 'seller.web', { spellcheck: false }),
      this.pair(this.f('VAT ID', 'seller.vatId', { spellcheck: false }), this.f('Tax number', 'seller.taxNo', { spellcheck: false })),
      VAT_HINT[this.doc.data.seller.country] ? el('p.field-hint', t(VAT_HINT[this.doc.data.seller.country])) : null,
      this.f('Register number', 'seller.regNo', { placeholder: 'e.g. HRB 12345' }), this.f('Register court', 'seller.court'), this.f('Management', 'seller.ceo'),
    ];
  }

  // ─── VAT, discount, shipping ────────────────────────────────────────

  taxForm() {
    const doc = this.doc, d = doc.data, rates = VAT_RATES[d.seller.country] || [20, 10, 5, 0], rate = r => pct(r, LANG);
    const mode = selectEl(taxLabels(d), d.taxMode, v => { this.change('Change VAT', x => { x.taxMode = v; x.taxReason = ''; }); emit('edited', 'taxMode'); });
    mode.dataset.bind = 'taxMode';
    const unit = segmented([['percent', '%'], ['amount', d.currency]], d.discount.type, v => this.change('Edit field', x => { x.discount.type = v; }));
    return [
      field('VAT', mode),
      d.taxMode === 'standard' ? field('VAT for all items', el('div.chips', ...rates.map(r => el(`button.chip${d.items.length && d.items.every(i => i.vat === r) ? '.on' : ''}`, { type: 'button', onclick: () => { this.change('Change VAT', x => { x.items.forEach(i => { i.vat = r; }); x.shipping.vat = r; }); emit('edited', 'vat'); } }, pct(r)))))
        : this.reason(d),
      field('Discount on the total', el('div.row.with-unit', this.input('discount.value'), unit)),
      this.pair(this.f('Shipping', 'shipping.amount'), d.taxMode === 'standard' ? this.choice('VAT on shipping', 'shipping.vat', [...new Set([...rates, d.shipping.vat])].map(r => [r, pct(r)])) : null),
      d.kind === 'quote' ? null : this.f('Already paid', 'paid'),
    ];
  }
  reason(d) {
    const n = this.input('taxReason', { rows: 2, placeholder: null }, 'textarea');
    n.placeholder = taxNote({ ...d, taxReason: '' });
    return field('Reason printed on the document', n);
  }

  // ─── Payment ────────────────────────────────────────────────────────

  payForm() {
    const d = this.doc.data;
    const iban = this.input('pay.iban', { spellcheck: false }), hint = el('span.field-hint');
    const show = () => { const v = iban.value.trim(); hint.textContent = !v ? '' : ibanOk(v) ? t('Valid IBAN') : t('The IBAN is not valid.'); hint.classList.toggle('bad', !!v && !ibanOk(v)); };
    iban.addEventListener('input', show); show();
    const ibanField = field('IBAN', iban); ibanField.append(hint);
    const transfer = d.pay.means === 'transfer';
    return [
      field('Payment by', selectEl([['transfer', 'Bank transfer'], ['cash', 'Cash'], ['online', 'Online payment service']], d.pay.means, v => { this.change('Edit field', x => { x.pay.means = v; }); emit('edited', 'pay.means'); })),
      ...(transfer ? [ibanField, this.pair(this.f('BIC', 'pay.bic', { spellcheck: false }), this.f('Bank', 'pay.bank')), this.f('Account holder', 'pay.holder', { placeholder: 'Your company' }),
        checkboxEl('QR code for banking apps', d.pay.qr, v => { this.change('Edit field', x => { x.pay.qr = v; }); emit('edited', 'pay.qr'); }), el('p.field-hint', t('Shown on euro invoices with a valid IBAN.'))] : []),
      d.kind === 'invoice' ? this.pair(this.f('Early payment discount in %', 'pay.skontoPct'), this.f('Within days', 'pay.skontoDays')) : null,
    ];
  }

  // ─── Design ─────────────────────────────────────────────────────────

  designForm() {
    const doc = this.doc, d = doc.data, st = d.style, set = (label, k, v) => { this.change(label, x => { x.style[k] = v; }); emit('edited', `style.${k}`); };
    const pc = v => pct(Math.round(v * 100), LANG);
    const font = selectEl(Object.entries(FAMILIES).map(([k, f]) => [k, f.label]), st.font, v => set('Change font', 'font', v));
    return [
      field('Template', selectEl(TEMPLATES.map(x => [x.id, x.name]), st.template, v => this.actions.setTemplate(v))),
      el('div.field', el('span.field-label', t('Logo')), d.logo ? el('div.logo-prev', el('img', { src: d.logo, alt: '' })) : null,
        el('div.row', el('button.btn.sm', { type: 'button', onclick: () => this.actions.pickLogo() }, t(d.logo ? 'Replace logo…' : 'Add logo…')), d.logo ? el('button.btn.sm', { type: 'button', onclick: () => { this.change('Remove logo', x => { x.logo = ''; }); emit('edited', 'logo'); } }, t('Remove')) : null)),
      d.logo ? field('Logo size', this.sliderFor(0.3, 1.6, 0.05, 'logoScale', pc)) : null,
      el('div.field', el('span.field-label', t('Accent colour')), colorRow(st.accent, v => { this.quiet(() => doc.change('Change colour', x => { x.style.accent = v; })); emit('edited', 'style.accent'); }, { palette: ACCENTS })),
      field('Font', font),
      field('Font size', this.sliderFor(7.5, 12, 0.5, 'size', v => `${num(v, LANG)} pt`)),
      field('Page size', segmented([['A4', 'A4'], ['Letter', 'US Letter']], st.pageSize, v => set('Change page size', 'pageSize', v))),
      checkboxEl('Company details at the bottom of the page', st.footer, v => set('Change design', 'footer', v)),
      checkboxEl('Number the items', st.posCol, v => set('Change design', 'posCol', v)),
      checkboxEl('Fold marks', st.foldMarks, v => set('Change design', 'foldMarks', v)),
      d.kind === 'quote' ? checkboxEl('Line for the customer’s signature', st.signature, v => set('Change design', 'signature', v)) : null,
    ];
  }

  /** Phones: the items as a list to tap. */
  itemList() {
    const doc = this.doc, d = doc.data, lines = doc.totals().lines;
    return [
      el('div.m-items', ...d.items.map((it, i) => el('button.m-row', { type: 'button', dataset: { item: it.id }, onclick: () => select('item', it.id) },
        el('span.m-main', el('b', it.name.split('\n')[0] || t('Item {n}', { n: i + 1 })), d.kind === 'reminder' ? null : el('small', `${num(it.qty, d.lang)} ${unitName(it.unit, d.lang)} × ${price(it.price, d.currency, d.lang)}`)),
        el('span.m-end', lines[i] ? money(lines[i].net, d.currency, d.lang) : ''), el('span', { html: icon('chevronRight', 16) })))),
      el('button.btn.primary', { type: 'button', onclick: () => this.actions.addItem() }, el('span', { html: icon('plus', 16) }), t('Add item')),
    ];
  }

  // ─── Item ───────────────────────────────────────────────────────────

  renderItem(it) {
    const doc = this.doc, d = doc.data, b = `item.${it.id}`, i = d.items.indexOf(it), rates = VAT_RATES[d.seller.country] || [20, 10, 5, 0];
    const units = [...new Set([...Object.keys(UNITS), it.unit])].map(c => [c, unitName(c, d.lang)]);
    const sum = el('div.item-sum');
    const total = () => { const l = doc.totals().lines[doc.data.items.findIndex(x => x.id === it.id)]; sum.replaceChildren(el('span', t('Amount')), el('strong', l ? money(l.net, doc.data.currency, d.lang) : '')); };
    total();
    const body = el('div.insp-body', { oninput: total, onchange: total },
      this.f('Item or service', `${b}.name`), this.area('Details (optional)', `${b}.desc`, 3),
      ...(d.kind === 'reminder' ? [this.f('Amount', `${b}.price`)] : [
      this.pair(this.f('Quantity', `${b}.qty`), this.choice('Unit', `${b}.unit`, units)),
      this.pair(this.f('Unit price', `${b}.price`), this.f('Discount in %', `${b}.disc`)),
      this.pair(d.taxMode === 'standard' ? this.choice('VAT', `${b}.vat`, [...new Set([...rates, it.vat])].sort((x, y) => y - x).map(r => [r, pct(r, LANG)])) : null, this.f('Article number', `${b}.sku`)),
      sum]),
      el('div.row', el('button.btn.sm', { type: 'button', disabled: i === 0, onclick: () => this.actions.moveItem(it.id, -1) }, el('span', { html: icon('arrowUp', 14) }), t('Move up')), el('button.btn.sm', { type: 'button', disabled: i === d.items.length - 1, onclick: () => this.actions.moveItem(it.id, 1) }, el('span', { html: icon('arrowDown', 14) }), t('Move down'))),
      el('div.row', el('button.btn.sm', { type: 'button', onclick: () => emit('dupitem', it.id) }, el('span', { html: icon('duplicate', 14) }), t('Duplicate')),
        el('button.btn.sm', { type: 'button', onclick: () => { const r = saveProduct(doc.item(it.id)); toast(r ? t(r.updated ? 'Product updated' : 'Product saved') : t('Enter a name first.'), { kind: r ? 'success' : 'warn' }); emit('book'); } }, el('span', { html: icon('save', 14) }), t('Save product')),
        el('button.btn.sm.danger-text', { type: 'button', onclick: () => emit('delitem', it.id) }, el('span', { html: icon('trash', 14) }), t('Delete'))));
    if (this.inForm?.()) {
      body.append(el('button.btn.primary', { type: 'button', onclick: () => this.actions.addItem(it.id) }, el('span', { html: icon('plus', 16) }), pt('Add another item')));
      this.root.append(el('div.insp-title.m-back', el('button.icon-btn', { type: 'button', 'aria-label': pt('Back'), html: icon('chevronLeft', 22), onclick: () => select(null) }), el('span', t('Item {n}', { n: i + 1 })), el('div.grow'), el('button.btn', { type: 'button', onclick: () => select(null) }, pt('Done'))), body);
      return;
    }
    this.root.append(el('div.insp-title', el('span', { html: icon('list', 18) }), el('span', t('Item {n}', { n: i + 1 })), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': 'Back to the document', 'aria-label': t('Back to the document'), html: icon('close', 15), onclick: () => select(null) })), body);
  }
}
