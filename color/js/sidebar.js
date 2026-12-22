// sidebar.js
// Left panel: palettes from one colour, sample palettes, named colours and the user's own collection.

import { prefs } from './store.js';
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { parseColor, fromOneColor, CSS_NAMES, hexToOklch, inkOn } from './color.js';
import { SAMPLES, CATEGORIES } from './samples.js';

const TABS = [
  ['generate', 'wand', 'From one colour'],
  ['samples', 'template', 'Sample palettes'],
  ['library', 'swatches', 'Named colours'],
  ['mine', 'star', 'My palettes'],
];

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.actions = actions; this.doc = null;
    this.tab = TABS.some(x => x[0] === prefs('sideTab')) ? prefs('sideTab') : 'generate';
    this.cat = 'all';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.panes = {}; this.views = {};
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.sv-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    this.buildGenerate(); this.buildSamples(); this.buildLibrary(); this.renderMine();
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
    this.onChange = () => this.follow();
  }

  setDoc(doc) {
    for (const ev of ['change', 'select']) { this.doc?.removeEventListener(ev, this.onChange); doc?.addEventListener(ev, this.onChange); }
    this.doc = doc;
    this.follow();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    this.follow();
  }

  /** The panel's start colour follows the selected colour. */
  follow() {
    if (this.tab !== 'generate' || !this.doc || document.body.classList.contains('side-collapsed')) return;
    const c = this.doc.rule === 'custom' ? this.doc.current : this.doc.base;
    if (c && c.hex !== this.seed && document.activeElement !== this.seedIn) this.setSeed(c.hex);
  }

  bars(hexes) { return el('div.bars', ...hexes.map(h => el('i', { style: { background: h } }))); }
  card(name, hexes, run, { note, extra, data } = {}) {
    return el('div.pal-card', { dataset: data || {} }, el('button.pal-main', { type: 'button', onclick: run }, this.bars(hexes), el('span.pal-name', name), note ? el('span.pal-note', t(note)) : null), extra);
  }

  // ─── From one colour ───────────────────────────────────────────────────────

  buildGenerate() {
    this.seedIn = el('input.input.mono', { type: 'text', id: 'seedIn', spellcheck: 'false', autocomplete: 'off', 'aria-label': t('Colour'), placeholder: '#9AE92B' });
    this.seedWell = el('input.well', { type: 'color', 'aria-label': t('Choose a colour') });
    this.seedErr = el('div.field-err', { hidden: true });
    this.seedIn.addEventListener('input', () => {
      const hex = parseColor(this.seedIn.value);
      this.seedErr.hidden = !!hex || !this.seedIn.value.trim();
      this.seedErr.textContent = t('Not a colour yet. Try #9AE92B, rgb(154 233 43) or teal.');
      if (hex) this.setSeed(hex, true);
    });
    this.seedWell.addEventListener('input', () => this.setSeed(this.seedWell.value.toUpperCase()));
    this.genList = el('div.pal-list');
    this.views.generate.replaceChildren(el('div.seed', this.seedWell, this.seedIn, window.EyeDropper ? el('button.icon-btn', { type: 'button', 'data-tip': 'Pick a colour from the screen', 'aria-label': t('Pick a colour from the screen'), html: icon('dropper', 18), onclick: async () => { const h = await this.actions.eyedrop(); if (h) this.setSeed(h); } }) : null),
      this.seedErr, el('p.side-hint', t('Enter one colour and choose a matching palette.')), this.genList);
    this.setSeed('#9AE92B');
  }
  setSeed(hex, typing = false) {
    this.seed = hex;
    if (!typing) { this.seedIn.value = hex; this.seedErr.hidden = true; }
    this.seedWell.value = hex.toLowerCase();
    this.genList.replaceChildren(...fromOneColor(hex).map(p => this.card(t(p.label), p.colors, () => this.actions.usePalette(p.colors, { name: t(p.label), rule: p.rule }), { note: p.note, data: { gen: p.id } })));
  }

  // ─── Samples ───────────────────────────────────────────────────────────────

  buildSamples() {
    this.chips = el('div.chips', ...[['all', 'All'], ...CATEGORIES].map(([id, label]) => el('button.chip', { type: 'button', 'aria-pressed': String(id === this.cat), dataset: { cat: id }, onclick: () => { this.cat = id; for (const c of this.chips.children) c.setAttribute('aria-pressed', String(c.dataset.cat === id)); this.renderSamples(); } }, t(label))));
    this.sampleList = el('div.pal-list');
    this.views.samples.replaceChildren(this.chips, this.sampleList);
    this.renderSamples();
  }
  renderSamples() {
    this.sampleList.replaceChildren(...SAMPLES.filter(s => this.cat === 'all' || s.cat === this.cat).map(s => this.card(t(s.name), s.colors, () => this.actions.usePalette(s.colors, { name: t(s.name) }), { data: { sample: s.id } })));
  }

  // ─── Named colours ─────────────────────────────────────────────────────────

  buildLibrary() {
    const find = el('input.input', { type: 'search', id: 'nameFind', placeholder: t('Search, e.g. blue'), 'aria-label': t('Search') });
    const list = el('div.name-list');
    const all = Object.entries(CSS_NAMES).map(([name, hex]) => ({ name, hex, ...hexToOklch(hex) }))
      .filter(c => !['aqua', 'fuchsia'].includes(c.name))
      .sort((a, b) => (a.C < 0.02) - (b.C < 0.02) || (a.C < 0.02 ? b.L - a.L : Math.round(a.H / 20) - Math.round(b.H / 20) || b.L - a.L));
    const render = () => {
      const q = find.value.trim().toLowerCase().replace(/\s+/g, '');
      const hits = all.filter(c => !q || c.name.includes(q) || c.hex.toLowerCase().includes(q));
      list.replaceChildren(...hits.map(c => el('button.name-sw', { type: 'button', style: { background: c.hex, color: inkOn(c.hex) }, onclick: () => this.actions.addColor(c.hex) }, el('b', c.name), el('span', c.hex))),
        ...(hits.length ? [] : [el('p.side-hint', t('Nothing found.'))]));
    };
    find.addEventListener('input', render);
    this.views.library.replaceChildren(find, el('p.side-hint', t('The colour names every browser knows. Click one to add it.')), list);
    render();
  }

  // ─── My palettes ───────────────────────────────────────────────────────────

  mine() { const l = prefs('mine'); return Array.isArray(l) ? l.filter(p => Array.isArray(p?.colors) && p.colors.every(h => /^#[0-9A-F]{6}$/.test(h))) : []; }
  addMine(name, colors) {
    const list = this.mine();
    if (list.some(p => p.colors.join() === colors.join())) { toast(t('This palette is already in your collection.')); return; }
    prefs('mine', [{ name, colors }, ...list].slice(0, 200));
    this.renderMine();
    toast(t('Added to My palettes'), { kind: 'success', timeout: 1800 });
  }
  renderMine() {
    const list = this.mine();
    this.views.mine.replaceChildren(el('button.btn.block', { type: 'button', id: 'addMine', onclick: () => this.actions.remember() }, el('span', { html: icon('plus', 15) }), t('Keep the open palette')),
      el('p.side-hint', t('Your collection stays in this browser. Save a file to keep a palette for good.')),
      list.length ? el('div.pal-list', ...list.map((p, i) => this.card(p.name, p.colors, () => this.actions.usePalette(p.colors, { name: p.name }), {
        extra: el('button.icon-btn.xs.pal-x', { type: 'button', 'data-tip': 'Remove from list', 'aria-label': t('Remove from list'), html: icon('close', 13), onclick: () => { const l = this.mine(); l.splice(i, 1); prefs('mine', l); this.renderMine(); } }) })))
        : el('div.empty-note', el('div', { html: icon('star', 28) }), el('p', t('No palettes yet'))));
  }
}
