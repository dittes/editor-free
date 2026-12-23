// sidebar.js
// Left sidebar: overlay layers (reorder, show/hide, delete), the edit history
// (click a step to go back to it) and the photo's metadata (EXIF) with
// one-click removal.

import { state, emit, on, select } from './store.js';
import { el, showMenu, toast, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describe, TYPE_ICONS } from './objects.js';
import { exifr } from './lib.js';
import { hasGps } from './ops.js';

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('photostudio.sidetab') || 'layers';
    this.doc = null;

    const tabs = [
      ['layers', 'layers', 'Layers'],
      ['history', 'history', 'History'],
      ['meta', 'info', 'Metadata'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { layers: el('div.side-view.layers-view'), history: el('div.side-view.history-view'), meta: el('div.side-view.meta-view') };
    this.headers = {
      layers: this.header('Layers', [['more', 'More', ev => this.layersMenu(ev.currentTarget)]]),
      history: this.header('History'),
      meta: this.header('Metadata'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    on('selection', () => this.tab === 'layers' && this.renderLayers());
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 16), onclick: fn, 'data-menu-trigger': ic === 'more' ? '' : null })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('photostudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.refresh();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (e.detail?.reason !== 'live') this.refresh(); };
    doc?.addEventListener('change', this.onChange);
    if (doc && !doc.exif && !doc.exifLoading) this.loadExif(doc);
    this.refresh();
  }

  refresh() {
    if (this.tab === 'layers') this.renderLayers();
    if (this.tab === 'history') this.renderHistory();
    if (this.tab === 'meta') this.renderMeta();
  }

  // ─── Layers ─────────────────────────────────────────────────────────────────

  renderLayers() {
    const doc = this.doc;
    const view = this.views.layers;
    if (!doc) { view.replaceChildren(); return; }
    const rows = [...doc.objects].reverse().map(o => {
      const on_ = state.selection?.objId === o.id;
      const label = o.type === 'image' && !o.asset ? t('Empty frame') : o.type === 'text' ? (o.text || t('Text')).split('\n')[0].slice(0, 40) : t(describe(o));
      const row = el(`div.layer${on_ ? '.on' : ''}${o.hidden ? '.off' : ''}`, { draggable: 'true', dataset: { id: o.id }, title: label },
        el('span.layer-icon', { html: icon(TYPE_ICONS[o.type] || 'layers', 16) }),
        el('span.layer-name', label),
        el('button.icon-btn.sm.layer-eye', { 'data-tip': o.hidden ? 'Show' : 'Hide', html: icon(o.hidden ? 'eyeOff' : 'eye', 15), onclick: e => { e.stopPropagation(); this.actions.toggleHidden(o.id); } }),
        el('button.icon-btn.sm.layer-del', { 'data-tip': 'Delete', html: icon('trash', 15), onclick: e => { e.stopPropagation(); this.actions.deleteObject(o.id); } }));
      row.addEventListener('click', () => { select('img', o.id); });
      row.addEventListener('dblclick', () => { if (o.type === 'text') this.viewer.startEditing(o.id); else emit('focusinspector'); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); select('img', o.id); emit('objmenu', { x: e.clientX, y: e.clientY }); });
      row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-layer', o.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', e => {
        if (![...e.dataTransfer.types].includes('text/x-layer')) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        row.classList.toggle('drop-above', e.clientY < r.top + r.height / 2);
        row.classList.toggle('drop-below', e.clientY >= r.top + r.height / 2);
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
      row.addEventListener('drop', e => {
        const id = e.dataTransfer.getData('text/x-layer');
        if (!id) return;
        e.preventDefault();
        const above = row.classList.contains('drop-above');
        row.classList.remove('drop-above', 'drop-below');
        this.actions.reorder(id, o.id, above);
      });
      return row;
    });
    const base = el(`div.layer.base${!state.selection ? '.on' : ''}`, { onclick: () => select(null) },
      el('span.layer-thumb', this.photoThumb()),
      el('span.layer-name', t(doc.template ? 'Background' : 'Photo')),
      doc.hasAdjustments ? el('span.layer-badge', { 'data-tip': 'Adjusted', html: icon('sliders', 13) }) : null);
    view.replaceChildren(el('div.layers',
      ...rows,
      rows.length ? null : el('div.empty-note', t('Text, shapes, arrows, drawings and blur boxes you add appear here. Drag to change their order.')),
      base));
  }

  photoThumb() {
    const doc = this.doc;
    const c = el('canvas');
    try {
      const s = doc.outputSize;
      const k = 64 / Math.max(s.w, s.h);
      import('./ops.js').then(({ renderDoc }) => renderDoc(doc, { width: s.w * k, height: s.h * k, overlays: false, canvas: c }));
    } catch { /* ignore */ }
    return c;
  }

  layersMenu(anchor) {
    const doc = this.doc;
    if (!doc) return;
    const r = anchor.getBoundingClientRect();
    showMenu([
      { label: 'Show all', icon: 'eye', action: () => this.actions.showAll(true), disabled: !doc.objects.some(o => o.hidden) },
      { label: 'Hide all', icon: 'eyeOff', action: () => this.actions.showAll(false), disabled: !doc.objects.some(o => !o.hidden) },
      '-',
      { label: 'Delete all overlays', icon: 'trash', action: () => this.actions.deleteAll(), disabled: !doc.objects.length },
    ], r.left, r.bottom + 4);
  }

  // ─── History ────────────────────────────────────────────────────────────────

  renderHistory() {
    const doc = this.doc;
    const view = this.views.history;
    if (!doc) { view.replaceChildren(); return; }
    const past = doc.past.map((s, i) => ({ label: s.label, n: i + 1 - doc.past.length }));
    const future = [...doc.future].reverse().map((s, i) => ({ label: s.label, n: i + 1, future: true }));
    const item = (label, n, cls, ic) => el(`div.h-item${cls}`, { onclick: () => { this.viewer.finishEditing(); if (n) doc.jump(n); } },
      el('span.h-icon', { html: icon(ic, 14) }), el('span', label));
    view.replaceChildren(el('div.history',
      item(t('Opened'), doc.past.length ? -doc.past.length : 0, doc.past.length ? '' : '.current', 'photo'),
      ...past.map(s => item(t(s.label), s.n, s.n === 0 ? '.current' : '', 'check')),
      ...future.map(s => item(t(s.label), s.n, '.future', 'redo')),
      el('p.empty-note', t('Click a step to go back to it. Nothing is lost: later steps stay available until you make a new change.'))));
  }

  // ─── Metadata ───────────────────────────────────────────────────────────────

  async loadExif(doc) {
    doc.exifLoading = true;
    try {
      const lib = await exifr();
      doc.exif = (await lib.parse(doc.sourceBytes, { tiff: true, exif: true, gps: true, iptc: true, xmp: false, icc: false, ifd1: false, translateValues: true, reviveValues: true })) || {};
    } catch { doc.exif = {}; }
    doc.gps = hasGps(doc.sourceBytes) || (doc.exif && Number.isFinite(doc.exif.latitude));
    doc.exifLoading = false;
    if (doc === this.doc) this.refresh();
    emit('exif', doc);
  }

  renderMeta() {
    const doc = this.doc;
    const view = this.views.meta;
    if (!doc) { view.replaceChildren(); return; }
    const x = doc.exif;
    if (!x) { view.replaceChildren(el('div.empty-note', t('Reading metadata…'))); return; }
    const fmtDate = d => (d instanceof Date && !isNaN(d) ? d.toLocaleString() : d ? String(d) : '');
    const exp = v => (v ? (v >= 1 ? `${v} s` : `1/${Math.round(1 / v)} s`) : '');
    const rows = [
      ['Camera', [x.Make, x.Model].filter(Boolean).join(' ')],
      ['Lens', x.LensModel || ''],
      ['Taken', fmtDate(x.DateTimeOriginal || x.CreateDate)],
      ['Exposure', exp(x.ExposureTime)],
      ['Aperture', x.FNumber ? `f/${x.FNumber}` : ''],
      ['ISO', x.ISO ? String(x.ISO) : ''],
      ['Focal length', x.FocalLength ? `${x.FocalLength} mm` : ''],
      ['Flash', x.Flash ? String(x.Flash) : ''],
      ['Software', x.Software || ''],
      ['Author', x.Artist || x.byline || ''],
      ['Copyright', x.Copyright || ''],
      ['Description', x.ImageDescription || x.Caption || ''],
    ].filter(r => r[1]);
    const gps = Number.isFinite(x.latitude) ? `${x.latitude.toFixed(5)}, ${x.longitude.toFixed(5)}` : '';
    const count = rows.length + (gps ? 1 : 0);
    const s = doc.outputSize;
    const metaNote = {
      noGps: 'When you save as JPEG, camera details are kept and the location is removed.',
      all: 'When you save as JPEG, all camera details including the location are kept.',
      none: 'All metadata is removed when you save.',
    }[doc.meta];
    view.replaceChildren(el('div.meta',
      gps ? el('div.meta-warn', el('span', { html: icon('mapPin', 16) }), el('div', el('strong', t('This photo contains its location')), el('span', gps), el('span', t(doc.meta === 'all' ? 'It is kept when you save.' : 'It is removed when you save.')))) : null,
      el('dl.info.meta-list',
        el('dt', t('File')), el('dd', { title: doc.name }, doc.name),
        el('dt', t('Original')), el('dd', `${doc.naturalWidth} × ${doc.naturalHeight}`),
        el('dt', t('Output')), el('dd', `${s.w} × ${s.h}`),
        ...rows.flatMap(([k, v]) => [el('dt', t(k)), el('dd', { title: v }, v)])),
      !count ? el('p.empty-note', t('This file has no camera metadata.')) : null,
      el('div.meta-save',
        el('div.prop-label', t('When saving')),
        segmented([['noGps', 'Remove location'], ['none', 'Remove all'], ['all', 'Keep all']], doc.meta, v => this.actions.setMeta(v)),
        el('p.dlg-hint', t(metaNote)),
        doc.meta !== 'none' && count ? el('button.btn.block', { onclick: () => this.actions.stripExif() }, el('span', { html: icon('shield', 16) }), t('Strip all metadata')) : null,
        doc.meta === 'none' ? el('p.meta-ok', el('span', { html: icon('check', 14) }), t('Saved copies will contain no metadata.')) : null),
    ));
  }

  focusSearch() { /* no search in a photo; kept for the shared shell */ }
}

export function metaSummary(doc) {
  const n = doc.exif ? Object.keys(doc.exif).length : 0;
  return { n, gps: !!doc.gps };
}

void toast;
