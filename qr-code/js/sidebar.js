// sidebar.js
// Left panel: Content (a clean form for each payload type), Templates (styled presets)
// and Scan / Decode (read an existing code from an image or the camera and edit it).

import { state, on, prefs } from './store.js';
import { el, toast, pickFiles } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { TEMPLATES, SAMPLES } from './templates.js';
import { PAYLOAD_TYPES } from './doc.js';
import { SYSTEMS } from './payment.js';

const TABS = [
  ['content', 'editText', 'Content'],
  ['templates', 'template', 'Templates'],
  ['scan', 'scan', 'Scan / Decode'],
];

export const TYPE_INFO = {
  url: ['url', 'Website'], wifi: ['wifi', 'Wi-Fi'], vcard: ['vcard', 'Contact'], pay: ['pay', 'Payment'], whatsapp: ['whatsapp', 'WhatsApp'], email: ['mail', 'E-mail'], sms: ['sms', 'SMS'],
  phone: ['phone', 'Phone'], geo: ['geo', 'Location'], event: ['event', 'Event'], text: ['textT', 'Text'],
};

// [key, label, kind, placeholder]
const FORMS = {
  url: [['url', 'Web address', 'url', 'https://example.com']],
  wifi: [['ssid', 'Network name (SSID)', 'text', 'Guest Wi-Fi'], ['encryption', 'Security', 'select', [['WPA', 'WPA/WPA2/WPA3'], ['WEP', 'WEP'], ['nopass', 'No password']]], ['password', 'Password', 'password', ''], ['hidden', 'Hidden network', 'checkbox']],
  vcard: [['firstName', 'First name', 'text', 'Alex', 'half'], ['lastName', 'Last name', 'text', 'Morgan', 'half'], ['org', 'Company', 'text', ''], ['title', 'Job title', 'text', ''], ['phone', 'Phone', 'tel', '+1 555 0100'], ['email', 'E-mail', 'email', 'name@example.com'], ['url', 'Website', 'url', 'example.com'], ['address', 'Address', 'textarea', '']],
  email: [['to', 'To', 'email', 'name@example.com'], ['subject', 'Subject', 'text', ''], ['body', 'Message', 'textarea', '']],
  pay: [['system', 'Kind of payment', 'select', SYSTEMS], ['name', 'Recipient', 'text', 'Example Ltd'], ['iban', 'IBAN', 'text', f => ({ epc: 'DE75 5121 0800 1245 1261 99', spayd: '19-2000145399/0800', pl: 'PL61 1090 1014 0000 0712 1981 2874' }[f.system])],
    ['amount', 'Amount', 'text', f => ({ epc: '25,00 €', spayd: '450 Kč', pl: '100,00 zł' }[f.system]), 'half'], ['bic', 'BIC (optional)', 'text', '', 'half', f => f.system !== 'pl'], ['nip', 'NIP (optional)', 'text', '', 'half', f => f.system === 'pl'],
    ['vs', 'Variable symbol', 'text', '', null, f => f.system === 'spayd'], ['text', 'Payment reference', 'text', '']],
  whatsapp: [['phone', 'Phone number with country code', 'tel', '+49 151 23456789'], ['message', 'Message', 'textarea', '']],
  sms: [['phone', 'Phone number', 'tel', '+1 555 0100'], ['message', 'Message', 'textarea', '']],
  phone: [['phone', 'Phone number', 'tel', '+1 555 0100']],
  geo: [['lat', 'Latitude', 'text', '52.5200', 'half'], ['lng', 'Longitude', 'text', '13.4050', 'half'], ['label', 'Place name (optional)', 'text', '']],
  event: [['title', 'Title', 'text', ''], ['allDay', 'All-day event', 'checkbox'], ['start', 'Starts', 'datetime', '', 'half'], ['end', 'Ends', 'datetime', '', 'half'], ['location', 'Location', 'text', ''], ['description', 'Description', 'textarea', '']],
  text: [['text', 'Text', 'textarea', '']],
};

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.tab = prefs('sideTab') || 'content';
    this.panes = {};
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.panes.content = el('div.side-pane', el('div.side-head', el('span', t('Content'))), this.contentView = el('div.side-view.qr-form'));
    this.panes.templates = el('div.side-pane', el('div.side-head', el('span', t('Templates'))), this.tplView = el('div.side-view.tpl-list'));
    this.panes.scan = el('div.side-pane', el('div.side-head', el('span', t('Scan / Decode'))), this.scanView = el('div.side-view.scan-view'));
    panel.replaceChildren(this.panes.content, this.panes.templates, this.panes.scan);
    this.buildScan();
    on('rendered', () => this.renderInfo());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => {
      if (e.detail?.label !== 'Edit content' || !this.contentView.contains(document.activeElement)) this.renderContent();
      if (this.tab === 'templates') this.renderTemplatesSoon();
    };
    doc?.addEventListener('change', this.onChange);
    this.renderContent();
    if (this.tab === 'templates') this.renderTemplates();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (!collapsed && this.tab === 'templates') this.renderTemplates();
    if (!initial) window.dispatchEvent(new Event('resize'));
  }

  focusContent() {
    this.show('content');
    if (document.body.classList.contains('mobile')) document.body.classList.add('side-open');
    setTimeout(() => this.contentView.querySelector('input:not([type=checkbox]), textarea')?.focus(), 60);
  }

  // ─── Content ──────────────────────────────────────────────────────────────

  renderContent() {
    const doc = this.doc, view = this.contentView;
    if (!doc) { view.replaceChildren(); return; }
    const types = el('div.type-grid', { role: 'radiogroup', 'aria-label': t('Content type') }, ...PAYLOAD_TYPES.map(type => {
      const [ic, label] = TYPE_INFO[type];
      const b = el('button.type-btn', { type: 'button', role: 'radio', 'aria-checked': String(type === doc.payloadType), dataset: { type } }, el('span', { html: icon(ic, 18) }), el('span', t(label)));
      b.addEventListener('click', () => this.actions.setType(type));
      return b;
    }));
    const form = el('div.qr-fields');
    const errs = {};
    const setErrors = () => {
      const list = ops.validate(doc.payloadType, doc.fields);
      for (const [k, node] of Object.entries(errs)) {
        const e = list.find(x => x.field === k);
        node.textContent = e ? t(e.msg) : '';
        node.hidden = !e;
      }
    };
    for (const [key, label, kind, hint, cls, when] of FORMS[doc.payloadType]) {
      if (when && !when(doc.fields)) continue;
      const ph = typeof hint === 'function' ? hint(doc.fields) : hint;
      const value = doc.fields[key];
      const commit = v => doc.change('Edit content', d => { d.fields[key] = v; }, { merge: true });
      let control;
      if (kind === 'checkbox') {
        const input = el('input', { type: 'checkbox', checked: !!value, name: key });
        input.addEventListener('change', () => { doc.change(label, d => { d.fields[key] = input.checked; }); this.renderContent(); });
        form.append(el('label.check', input, el('span', t(label))));
        continue;
      }
      if (kind === 'select') {
        control = el('select.input', { name: key }, ...ph.map(([v, l]) => el('option', { value: v, selected: v === value }, t(l))));
        control.addEventListener('change', () => { doc.change('Edit content', d => { d.fields[key] = control.value; }); this.renderContent(); });
      } else if (kind === 'textarea') {
        control = el('textarea.input', { name: key, rows: key === 'text' ? 8 : 3, placeholder: ph ? t(ph) : '' });
        control.value = value ?? '';
        control.addEventListener('input', () => { commit(control.value); setErrors(); });
      } else {
        const type = kind === 'datetime' ? (doc.fields.allDay ? 'date' : 'datetime-local') : kind === 'password' ? 'text' : kind;
        let v = value ?? '';
        if (kind === 'datetime' && doc.fields.allDay) v = String(v).slice(0, 10);
        control = el('input.input', { type, name: key, value: v, placeholder: ph || '', autocomplete: 'off', spellcheck: kind === 'text' ? null : 'false', autocapitalize: kind === 'text' ? null : 'off' });
        control.addEventListener('input', () => { commit(control.value); setErrors(); });
        if (kind === 'password') control.disabled = doc.fields.encryption === 'nopass';
      }
      const err = el('div.field-err', { hidden: true });
      errs[key] = err;
      form.append(el(`label.field${cls ? `.${cls}` : ''}`, el('span.field-label', t(label)), control, err));
    }
    setErrors();
    if (doc.payloadType === 'url') form.append(el('p.field-hint', t('The address is stored in the code itself, so the code keeps working even if this website disappears. No redirect, no tracking.')));
    if (doc.payloadType === 'wifi') form.append(el('p.field-hint', t('Phones join the network by scanning; nobody has to type the password.')));
    if (doc.payloadType === 'pay') form.append(el('p.field-hint', t('The payer scans the code in their banking app, and the transfer is filled in. Without an amount they type it themselves.')));
    if (doc.payloadType === 'whatsapp') form.append(el('p.field-hint', t('Opens a chat with this number, with your message already typed.')));
    if (doc.payloadType === 'geo') form.append(el('button.btn.sm', { type: 'button', onclick: () => this.locate() }, el('span', { html: icon('geo', 14) }), t('Use my location')));
    const sample = SAMPLES[doc.payloadType];
    const isEmpty = Object.entries(doc.fields).every(([k, v]) => k === 'system' || v === '' || v === false || v == null);
    if (sample && isEmpty) form.append(el('button.link-btn', { type: 'button', onclick: () => doc.change('Fill in an example', d => { d.fields = { ...d.fields, ...structuredClone(sample) }; }) }, t('Fill in an example')));
    this.info = el('div.qr-info');
    view.replaceChildren(types, form, this.info,
      el('p.static-note', el('span', { html: icon('shield', 14) }), t('100% static: the content is stored in the code itself. It is permanent, never expires and needs no server or account.')));
    this.renderInfo();
  }

  renderInfo() {
    if (!this.info || !this.doc) return;
    const v = this.viewer;
    if (!v.scene) { this.info.replaceChildren(); return; }
    const bytes = new TextEncoder().encode(v.text).length;
    this.info.replaceChildren(
      el('div.qr-info-row', el('span', t('Encoded text')), el('span', t('{n} bytes', { n: bytes }))),
      el('pre.qr-encoded', v.text),
      el('div.qr-info-row', el('span', t('Version {v} · {n} × {n} modules', { v: v.scene.version, n: v.scene.n })), el('span', t('Error correction {e}', { e: this.doc.ecc }))));
  }

  locate() {
    if (!navigator.geolocation) { toast(t('Your browser cannot share its location.'), { kind: 'warn' }); return; }
    navigator.geolocation.getCurrentPosition(p => {
      this.doc?.change('Use my location', d => { d.fields.lat = p.coords.latitude.toFixed(6); d.fields.lng = p.coords.longitude.toFixed(6); });
    }, () => toast(t('The location is not available.'), { kind: 'warn' }), { timeout: 10000 });
  }

  // ─── Templates ────────────────────────────────────────────────────────────

  renderTemplatesSoon() { clearTimeout(this.tplTimer); this.tplTimer = setTimeout(() => this.renderTemplates(), 300); }

  renderTemplates() {
    const doc = this.doc;
    const text = doc ? (ops.formatPayload(doc.payloadType, doc.fields) || 'https://editor-free.com') : 'https://editor-free.com';
    this.tplView.replaceChildren(...TEMPLATES.map(tpl => {
      let svg = '';
      try {
        const base = doc || { style: {}, logo: {}, frame: {} };
        const sc = ops.buildScene({ text, ecc: tpl.ecc || 'M', style: { ...base.style, ...tpl.style, fgGradient: { ...(base.style?.fgGradient || {}), ...tpl.style.fgGradient } }, logo: doc?.logo || {}, frame: { labelText: '', labelColor: '#fff', frameColor: '#000', ...tpl.frame } });
        svg = ops.sceneToSVG(sc, { width: 120, id: `t${tpl.id}` });
      } catch { /* encoder not ready yet */ }
      const card = el('button.tpl-card', { type: 'button', dataset: { tpl: tpl.id } },
        el('div.tpl-thumb', { html: svg }),
        el('div.tpl-text', el('strong', t(tpl.name)), el('span', t(tpl.desc))));
      card.addEventListener('click', () => this.actions.applyTemplate(tpl));
      return card;
    }));
  }

  // ─── Scan / Decode ────────────────────────────────────────────────────────

  buildScan() {
    const drop = el('div.scan-drop', { tabindex: 0 },
      el('div', { html: icon('scan', 30) }),
      el('strong', t('Drop a picture of a QR code')),
      el('span', t('PNG, JPG, WebP, screenshots or photos')),
      el('div.row.center',
        el('button.btn.primary', { type: 'button', onclick: async () => { const [f] = await pickFiles({ accept: 'image/*' }); if (f) this.decodeFile(f); } }, t('Choose image…')),
        el('button.btn', { type: 'button', onclick: () => this.actions.camera() }, el('span', { html: icon('camera', 15) }), t('Camera'))));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
      const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
      if (f) this.decodeFile(f);
    });
    this.scanResult = el('div.scan-result');
    this.scanView.replaceChildren(drop, this.scanResult, el('p.field-hint', t('The picture is read on this device and never uploaded.')));
  }

  async decodeFile(file) {
    this.scanResult.replaceChildren(el('p.muted', t('Reading…')));
    let text = null;
    try { text = await ops.decodeImageFile(file); } catch (err) { console.warn(err); }
    this.showDecoded(text, file.name);
    return text;
  }

  showDecoded(text, source = '') {
    if (text == null) {
      this.scanResult.replaceChildren(el('div.scan-fail', el('span', { html: icon('warn', 16) }), t('No QR code found in this picture. Try a sharper, straighter photo with the whole code in view.')));
      return;
    }
    const { type, fields } = ops.parsePayload(text);
    const [ic, label] = TYPE_INFO[type];
    this.scanResult.replaceChildren(
      el('div.scan-ok', el('span', { html: icon('verified', 16) }), t('QR code found'), source ? el('span.muted', ` · ${source}`) : null),
      el('div.qr-info-row', el('span', el('span', { html: icon(ic, 14) }), ' ', t(label)), el('span', t('{n} bytes', { n: new TextEncoder().encode(text).length }))),
      el('pre.qr-encoded', text),
      el('div.row',
        el('button.btn.primary.sm', { type: 'button', dataset: { act: 'edit' }, onclick: () => this.actions.loadPayload(type, fields, { newTab: true, name: source }) }, t('Edit and restyle')),
        this.doc ? el('button.btn.sm', { type: 'button', onclick: () => this.actions.loadPayload(type, fields) }, t('Replace current content')) : null,
        el('button.btn.sm', { type: 'button', onclick: () => navigator.clipboard?.writeText(text).then(() => toast(t('Copied'), { kind: 'success', timeout: 1400 })) }, t('Copy text'))));
  }
}
