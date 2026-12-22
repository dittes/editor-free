// sidebar.js
// Left panel: Shapes (click or drag), Icons (searchable), Templates and Outline (every
// shape and topic as an indented list, with search).

import { state, on, select, prefs } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { SHAPES, CATEGORIES, byCategory } from './shapes.js';
import { context, resolve, normalize } from './tree.js';
import { buildScene, sceneSVG } from './scene.js';
import { allSymbols, searchSymbols, symbolsByName } from './symbols.js';
import { TEMPLATES } from './templates.js';

const TABS = [['shapes', 'shapes', 'Shapes'], ['icons', 'symbol', 'Icons'], ['templates', 'template', 'Templates'], ['outline', 'outlineList', 'Contents']];

/** Small picture of a shape for lists and menus. */
export function shapeThumb(id, W = 44, H = 34) {
  const s = SHAPES[id], k = Math.min((W - 5) / s.w, (H - 5) / s.h), w = s.w * k, h = s.h * k;
  const f = (d, fill) => `<path d="${d}" fill="${fill}" stroke="currentColor" stroke-width="${1.4 / k}" stroke-linejoin="round"/>`;
  if (id === 'text') return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="M${W / 2 - 8} ${H / 2 - 5}V${H / 2 - 8}H${W / 2 + 8}V${H / 2 - 5}M${W / 2} ${H / 2 - 8}V${H / 2 + 8}M${W / 2 - 3.5} ${H / 2 + 8}H${W / 2 + 3.5}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const body = f(s.path(s.w, s.h), 'var(--thumb-fill)') + (s.extra ? f(s.extra(s.w, s.h), 'none') : '') + (s.bar ? `<path d="M0 0H12V${s.h}H0Z" fill="currentColor"/><path d="M28 24H120M28 42H90" stroke="currentColor" stroke-width="7" opacity=".5"/>` : '') + (s.table ? [58, 82, 106].map(y => `<path d="M16 ${y}H150" stroke="currentColor" stroke-width="6" opacity=".4"/>`).join('') : '');
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g transform="translate(${(W - w) / 2} ${(H - h) / 2}) scale(${k})">${body}</g></svg>`;
}

/** Builds a template and its preview picture. */
export async function buildTemplate(tpl) { const d = tpl.build(tpl.icons ? await symbolsByName(tpl.icons) : {}); normalize(d); return d; }
export async function templateImage(data) { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await sceneSVG(buildScene(data), { padding: 14 }))}`; }

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.actions = actions; this.doc = null;
    this.tab = prefs('sideTab') || 'shapes';
    if (!TABS.some(x => x[0] === this.tab)) this.tab = 'shapes';
    this.panes = {};
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.buildShapes(); this.buildIcons(); this.buildTemplates(); this.buildOutline();
    panel.replaceChildren(...TABS.map(x => this.panes[x[0]]));
    on('selection', () => { if (this.tab === 'outline') this.renderOutline(); });
    on('tool', () => this.markTool());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (this.tab === 'outline') this.renderOutline(); };
    doc?.addEventListener('change', this.onChange);
    this.onChange();
  }

  show(tab, initial = false) {
    document.body.classList.toggle('side-collapsed', !tab);
    if (!initial) prefs('sidebar', !!tab);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !!tab && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (tab === 'icons') this.renderIcons();
    if (tab === 'templates') this.renderTemplates();
    if (tab === 'outline') this.renderOutline();
    if (!initial) dispatchEvent(new Event('resize'));
  }

  focus(tab, input) {
    this.show(tab);
    if (document.body.classList.contains('mobile')) document.body.classList.add('side-open');
    input?.focus();
  }
  focusIcons() { this.focus('icons', this.iconSearch); }
  focusFind() { this.focus('outline', this.findBox); }

  // ─── Shapes ─────────────────────────────────────────────────────────────────

  buildShapes() {
    const view = el('div.side-view', ...CATEGORIES.map(([cat, name]) => el('div.shape-group', el('h4', t(name)),
      el('div.shape-grid', ...byCategory(cat).map(([id, s]) => {
        const b = el('button.shape-cell', { 'data-tip': s.name, 'aria-label': t(s.name), dataset: { shape: id }, draggable: 'true', html: shapeThumb(id) });
        b.addEventListener('click', () => this.actions.addShape(id));
        b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-diagram-shape', id); e.dataTransfer.effectAllowed = 'copy'; });
        return b;
      })))),
    el('div.shape-group', el('h4', t('Trees that lay themselves out')), el('div.tree-btns',
      ...[['mindmap', 'Mind map', 'mind'], ['orgchart', 'Org chart', 'org'], ['treeRight', 'Logic tree', 'tree']].map(([ic, name, kind]) => el('button.btn.sm', { onclick: () => this.actions.addTree(kind) }, el('span', { html: icon(ic, 16) }), t(name))))));
    this.panes.shapes = el('div.side-pane', el('div.side-head', el('span', t('Shapes'))), el('p.side-hint.pad-x', t('Click to add, or drag onto the canvas.')), view);
  }
  markTool() { for (const b of this.panes.shapes.querySelectorAll('.shape-cell')) b.classList.toggle('on', state.tool === `shape:${b.dataset.shape}`); }

  // ─── Icons ──────────────────────────────────────────────────────────────────

  buildIcons() {
    this.iconSearch = el('input.input', { type: 'search', placeholder: t('Search icons…'), 'aria-label': t('Search icons…') });
    this.iconGrid = el('div.icon-grid');
    this.iconCount = el('span.muted.small');
    let timer = 0;
    this.iconSearch.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.renderIcons(), 100); });
    this.iconSearch.addEventListener('keydown', e => e.stopPropagation());
    this.panes.icons = el('div.side-pane', el('div.side-head', el('span', t('Icons')), el('div.grow'), this.iconCount),
      el('div.search-box', this.iconSearch, el('div.side-hint', t('Search in English, for example server, user or cloud.'))), el('div.side-view', this.iconGrid));
  }

  async renderIcons() {
    const found = searchSymbols(await allSymbols(), this.iconSearch.value);
    this.iconCount.textContent = String(found.length);
    if (!found.length) { this.iconGrid.replaceChildren(el('div.empty-note', el('p', t('No icons match your search.')))); return; }
    this.iconGrid.replaceChildren(...found.map(s => {
      const b = el('button.icon-cell', { title: s.n.replace(/-/g, ' '), draggable: 'true', dataset: { name: s.n }, html: `<svg viewBox="0 0 256 256" width="26" height="26"><path d="${s.d}" fill="currentColor"/></svg>` });
      b.addEventListener('click', () => this.actions.addIcon(s));
      b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-diagram-icon', s.n); e.dataTransfer.effectAllowed = 'copy'; });
      return b;
    }));
  }

  // ─── Templates ──────────────────────────────────────────────────────────────

  buildTemplates() {
    this.tplGrid = el('div.tpl-grid');
    this.panes.templates = el('div.side-pane', el('div.side-head', el('span', t('Templates'))), el('div.side-view', this.tplGrid));
  }
  renderTemplates() {
    if (this.tplGrid.childElementCount) return;
    this.tplGrid.replaceChildren(...templateCards(tpl => this.actions.useTemplate(tpl)));
  }

  // ─── Outline ────────────────────────────────────────────────────────────────

  buildOutline() {
    this.findBox = el('input.input', { type: 'search', placeholder: t('Find text…'), 'aria-label': t('Find text…') });
    this.findBox.addEventListener('input', () => this.renderOutline());
    this.findBox.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { const q = this.list.querySelector('.layer'); q?.click(); } });
    this.list = el('div.layer-list', { role: 'tree', 'aria-label': t('Contents') });
    this.panes.outline = el('div.side-pane',
      el('div.side-head', el('span', t('Contents')), el('div.grow'), el('button.icon-btn.xs', { 'data-tip': 'Copy as text', html: icon('copy', 15), onclick: () => this.actions.copyOutline() })),
      el('div.search-box', this.findBox), el('div.side-view', this.list));
  }

  renderOutline() {
    const doc = this.doc;
    if (!doc) { this.list.replaceChildren(); return; }
    const ctx = context(doc.data), q = this.findBox.value.trim().toLowerCase(), rows = [];
    const name = o => String(o.text || '').replace(/\n/g, ' · ').trim();
    const row = (o, depth, thumb, label) => {
      const b = el(`div.layer${state.selection.includes(o.id) ? '.on' : ''}`, { role: 'treeitem', 'aria-selected': String(state.selection.includes(o.id)), dataset: { id: o.id }, style: { '--depth': q ? 0 : depth } },
        el('span.layer-icon', { html: thumb }), el('span.layer-name', label));
      b.addEventListener('click', e => { if (e.shiftKey || e.ctrlKey || e.metaKey) select([...state.selection, o.id]); else { this.actions.reveal(o.id); } });
      b.addEventListener('dblclick', () => this.actions.editText(o.id));
      rows.push(b);
    };
    const walk = (n, depth) => {
      const st = resolve(n, ctx), label = name(n) || t(st.def.name);
      if (!q || label.toLowerCase().includes(q)) row(n, depth, st.shape === 'icon' ? icon('symbol', 15) : st.shape === 'image' ? icon('image', 15) : shapeThumb(st.def.underline ? 'text' : st.shape, 20, 16), label);
      ctx.kids(n.id).forEach(k => walk(k, depth + 1));
    };
    doc.nodes.filter(n => !n.parent).forEach(n => walk(n, 0));
    for (const e of doc.edges) {
      const label = name(e), a = ctx.byId.get(e.a.id), b = ctx.byId.get(e.b.id);
      if (q && !label.toLowerCase().includes(q)) continue;
      if (!q && !label) continue;
      row(e, 0, icon('connect', 15), label || `${name(a || {})} → ${name(b || {})}`);
    }
    this.list.replaceChildren(...(rows.length ? rows : [el('div.empty-note', el('div', { html: icon('outlineList', 30) }), el('p', t(q ? 'Nothing found.' : 'Nothing on the canvas yet.')))]));
    this.list.querySelector('.layer.on')?.scrollIntoView({ block: 'nearest' });
  }
}

export function templateCards(onPick) {
  return TEMPLATES.map(tpl => {
    const thumb = el('div.tpl-thumb');
    buildTemplate(tpl).then(templateImage).then(src => thumb.replaceChildren(el('img', { src, alt: '' }))).catch(err => console.error('template', tpl.id, err));
    return el('button.tpl-card', { dataset: { id: tpl.id }, onclick: () => onPick(tpl) }, thumb, el('div.tpl-name', t(tpl.name)), el('div.tpl-kind', t(tpl.desc)));
  });
}
