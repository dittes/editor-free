// sidebar.js
// Left panel: proposals for the open table, looks for the chart, and example tables.

import { prefs, on } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { toSVG } from './scene.js';
import { LOOKS } from './theme.js';
import { SAMPLES } from './samples.js';
import { draw, proposals, sameIdea } from './viewer.js';

const TABS = [['ideas', 'ideas', 'Suggestions'], ['looks', 'palette', 'Looks'], ['samples', 'template', 'Examples']];

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.actions = actions; this.doc = null;
    this.tab = TABS.some(x => x[0] === prefs('sideTab')) ? prefs('sideTab') : 'ideas';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.panes = {}; this.views = {};
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.sv-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    this.views.samples.replaceChildren(el('p.side-hint', t('Opens in a new tab. Replace the numbers with your own in the table.')), el('div.sample-list', ...SAMPLES.map(s => el('button.sample-row', { type: 'button', dataset: { sample: s.id }, onclick: () => this.actions.openSample(s.id) }, el('span', { html: icon(s.icon, 20) }), el('span', t(s.name))))));
    this.show(prefs('sidebar') === false ? null : this.tab, true);
    this.onChange = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.follow(), 120); };
    on('view', () => this.follow());
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange); doc?.addEventListener('change', this.onChange);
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
  follow() {
    const { doc } = this;
    if (!doc || document.body.classList.contains('side-collapsed')) return;
    if (this.tab === 'ideas') {
      const box = this.views.ideas, top = box.scrollTop, list = proposals(doc);
      box.replaceChildren(...(list.length ? list.map(i => {
        const on_ = sameIdea(i.spec, doc.spec);
        return el(`button.side-idea${on_ ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(on_), onclick: () => this.actions.useIdea(i.spec) }, el('div.idea-pic', { html: i.svg }), el('strong', i.spec.title), el('span', i.why));
      }) : [el('p.side-hint', t('Suggestions appear as soon as the table holds values.'))]));
      box.scrollTop = top;
    }
    if (this.tab === 'looks') {
      const { spec } = doc;
      this.views.looks.replaceChildren(el('div.look-list', ...Object.entries(LOOKS).map(([id, l]) => {
        const { palette, colors, ...rest } = spec, on_ = spec.look === id;
        return el(`button.look${on_ ? '.on' : ''}`, { type: 'button', dataset: { look: id }, 'aria-pressed': String(on_), onclick: () => this.actions.setLook(id) }, el('div.idea-pic', { html: toSVG(draw(doc, { ...rest, clear: false, look: id }, true), { fluid: true }) }), el('span', t(l.label)));
      })));
    }
  }
}
