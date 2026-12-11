// sidebar.js
// Left panel: Layers (reorder, group, lock, hide), Icons (searchable symbol
// library) and Templates (starter logos with your brand name).

import { state, on, select, prefs } from './store.js';
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describe, TYPE_ICONS } from './objects.js';
import { allSymbols, searchSymbols } from './symbols.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import { sceneSVG } from './render.js';

const TABS = [
  ['layers', 'layers', 'Layers'],
  ['icons', 'symbol', 'Icons'],
  ['templates', 'template', 'Templates'],
];

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.tab = prefs('sideTab') || 'layers';
    this.collapsedGroups = new Set();
    this.panes = {};
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.buildLayers();
    this.buildIcons();
    this.buildTemplates();
    panel.replaceChildren(this.panes.layers, this.panes.icons, this.panes.templates);
    on('selection', () => this.renderLayers());
    on('fonts', () => { if (this.tab === 'templates') this.renderTemplates(); });
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.renderLayers();
    doc?.addEventListener('change', this.onChange);
    this.renderLayers();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (!collapsed && this.tab === 'icons') this.renderIcons();
    if (!collapsed && this.tab === 'templates') this.renderTemplates();
    if (!initial) window.dispatchEvent(new Event('resize'));
  }

  refresh() { this.renderLayers(); }

  // ─── Layers ─────────────────────────────────────────────────────────────────

  buildLayers() {
    this.layerList = el('div.layer-list', { role: 'tree', 'aria-label': t('Layers') });
    const head = el('div.side-head',
      el('span', t('Layers')), el('div.grow'),
      el('button.icon-btn.xs', { 'data-tip': 'Group', 'data-key': 'Mod+G', html: icon('group', 15), onclick: () => this.actions.group() }),
      el('button.icon-btn.xs', { 'data-tip': 'Ungroup', 'data-key': 'Mod+Shift+G', html: icon('ungroup', 15), onclick: () => this.actions.ungroup() }),
      el('button.icon-btn.xs', { 'data-tip': 'Delete', 'data-key': 'Delete', html: icon('trash', 15), onclick: () => this.actions.deleteSelection() }));
    this.panes.layers = el('div.side-pane', head, el('div.side-view', this.layerList));
  }

  renderLayers() {
    const list = this.layerList;
    const doc = this.doc;
    if (!doc) { list.replaceChildren(); return; }
    if (!doc.objects.length) {
      list.replaceChildren(el('div.empty-note', el('div', { html: icon('layers', 30) }), el('p', t('No objects yet.')), el('p.muted', t('Draw a shape, add text or pick an icon or template.'))));
      return;
    }
    const rows = [];
    const walk = (objs, depth, parent) => {
      for (let i = objs.length - 1; i >= 0; i--) {
        const o = objs[i];
        rows.push(this.layerRow(o, depth, parent));
        if (o.type === 'group' && !this.collapsedGroups.has(o.id)) walk(o.children, depth + 1, o);
      }
    };
    walk(doc.objects, 0, null);
    list.replaceChildren(...rows);
    list.querySelector('.layer.on')?.scrollIntoView({ block: 'nearest' });
  }

  layerName(o) {
    if (o.name) return o.name;
    if (o.type === 'text' || o.type === 'curvedText') return String(o.text || '').replace(/\n/g, ' ').slice(0, 40) || t(describe(o));
    if (o.type === 'icon' && o.icon) return o.icon.replace(/-/g, ' ');
    return t(describe(o));
  }

  layerRow(o, depth, parent) {
    const on_ = state.selection.includes(o.id);
    const name = el('span.layer-name', this.layerName(o));
    const row = el(`div.layer${on_ ? '.on' : ''}${o.hidden ? '.is-hidden' : ''}${o.locked ? '.is-locked' : ''}`, { role: 'treeitem', 'aria-selected': String(on_), dataset: { id: o.id }, style: { '--depth': depth } },
      o.type === 'group'
        ? el('button.twisty', { 'aria-label': t('Expand'), html: icon(this.collapsedGroups.has(o.id) ? 'chevronRight' : 'chevronDown', 12), onclick: e => { e.stopPropagation(); this.collapsedGroups.has(o.id) ? this.collapsedGroups.delete(o.id) : this.collapsedGroups.add(o.id); this.renderLayers(); } })
        : el('span.twisty-space'),
      el('span.layer-icon', { html: icon(TYPE_ICONS[o.type] || 'rect', 15) }),
      name,
      el('button.icon-btn.xs.layer-lock', { 'data-tip': o.locked ? 'Unlock' : 'Lock', html: icon(o.locked ? 'lock' : 'unlock', 13), onclick: e => { e.stopPropagation(); this.actions.toggleProp(o.id, 'locked'); } }),
      el('button.icon-btn.xs.layer-eye', { 'data-tip': o.hidden ? 'Show' : 'Hide', html: icon(o.hidden ? 'eyeOff' : 'eye', 14), onclick: e => { e.stopPropagation(); this.actions.toggleProp(o.id, 'hidden'); } }),
    );
    void parent;
    row.addEventListener('click', e => {
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        const ids = state.selection.includes(o.id) ? state.selection.filter(x => x !== o.id) : [...state.selection, o.id];
        select(ids);
      } else select(o.id);
    });
    row.addEventListener('dblclick', e => {
      e.stopPropagation();
      const input = el('input.input.layer-rename', { value: this.layerName(o) });
      name.replaceWith(input);
      input.focus(); input.select();
      const done = ok => {
        if (!input.isConnected) return;
        const v = input.value.trim();
        if (ok && v && v !== this.layerName(o)) this.doc.change('Rename layer', () => { this.doc.get(o.id).name = v; });
        else this.renderLayers();
      };
      input.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
      input.addEventListener('blur', () => done(true));
    });
    row.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!state.selection.includes(o.id)) select(o.id);
      this.actions.objectMenu(e.clientX, e.clientY);
    });
    row.addEventListener('pointerdown', e => this.dragLayer(e, row, o));
    return row;
  }

  dragLayer(e, row, o) {
    if (e.button !== 0 || e.target.closest('button, input')) return;
    const sy = e.clientY;
    let dragging = false, marker = null, target = null;
    const list = this.layerList;
    const move = ev => {
      if (!dragging && Math.abs(ev.clientY - sy) < 5) return;
      if (!dragging) { dragging = true; row.classList.add('dragging'); marker = el('div.drop-marker.layer-marker'); list.append(marker); }
      const rows = [...list.querySelectorAll('.layer')].filter(r => r !== row);
      let best = null;
      for (const r of rows) {
        const rr = r.getBoundingClientRect();
        if (ev.clientY >= rr.top && ev.clientY <= rr.bottom) {
          const rel = (ev.clientY - rr.top) / rr.height;
          const isGroup = this.doc.get(r.dataset.id)?.type === 'group';
          best = { id: r.dataset.id, pos: isGroup && rel > 0.3 && rel < 0.7 ? 'into' : rel < 0.5 ? 'above' : 'below', r };
        }
      }
      if (!best && rows.length) {
        const last = rows.at(-1), first = rows[0];
        best = ev.clientY > last.getBoundingClientRect().bottom ? { id: last.dataset.id, pos: 'below', r: last } : { id: first.dataset.id, pos: 'above', r: first };
      }
      target = best;
      if (best) {
        const lr = list.getBoundingClientRect(), rr = best.r.getBoundingClientRect();
        const y = best.pos === 'above' ? rr.top : best.pos === 'below' ? rr.bottom : rr.top;
        Object.assign(marker.style, { left: '6px', right: '6px', top: `${y - lr.top + list.scrollTop - 1}px`, height: best.pos === 'into' ? `${rr.height}px` : '2px', background: best.pos === 'into' ? 'var(--accent-soft)' : '' });
        marker.classList.toggle('into', best.pos === 'into');
      }
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      row.classList.remove('dragging');
      marker?.remove();
      if (dragging && target) this.actions.moveLayer(o.id, target.id, target.pos);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  // ─── Icons ──────────────────────────────────────────────────────────────────

  buildIcons() {
    this.iconSearch = el('input.input', { type: 'search', placeholder: t('Search icons…'), 'aria-label': t('Search icons') });
    this.iconGrid = el('div.icon-grid');
    this.iconHint = el('div.side-hint');
    this.iconCount = el('span.muted.small');
    let timer = 0;
    this.iconSearch.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.renderIcons(), 120); });
    this.iconSearch.addEventListener('keydown', e => e.stopPropagation());
    this.panes.icons = el('div.side-pane',
      el('div.side-head', el('span', t('Icons')), el('div.grow'), this.iconCount),
      el('div.search-box', this.iconSearch, this.iconHint),
      el('div.side-view', this.iconGrid));
    on('selection', () => this.updateIconHint());
  }

  updateIconHint() {
    const sel = state.selection.length === 1 && this.doc?.get(state.selection[0]);
    this.iconHint.textContent = sel?.type === 'icon' ? t('Click an icon to replace the selected one.') : t('Click to add, or drag onto the artboard.');
  }

  async renderIcons() {
    this.updateIconHint();
    const list = await allSymbols();
    const found = searchSymbols(list, this.iconSearch.value);
    this.iconCount.textContent = t('{n} icons', { n: found.length });
    const grid = this.iconGrid;
    grid.replaceChildren();
    if (!found.length) { grid.append(el('div.empty-note', el('p', t('No icons match your search.')))); return; }
    let shown = 0;
    const more = () => {
      const batch = found.slice(shown, shown + 120);
      shown += batch.length;
      for (const s of batch) {
        const b = el('button.icon-cell', { title: s.n.replace(/-/g, ' '), draggable: 'true', dataset: { name: s.n },
          html: `<svg viewBox="0 0 256 256" width="26" height="26"><path d="${s.d}" fill="currentColor"${s.rule ? ` fill-rule="${s.rule}"` : ''}/></svg>` });
        b.addEventListener('click', () => this.actions.addIcon(s));
        b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-logo-icon', s.n); e.dataTransfer.effectAllowed = 'copy'; });
        grid.append(b);
      }
      if (shown < found.length) {
        const sentinel = el('div.icon-more');
        grid.append(sentinel);
        const io = new IntersectionObserver(entries => { if (entries.some(en => en.isIntersecting)) { io.disconnect(); sentinel.remove(); more(); } }, { root: grid.parentElement });
        io.observe(sentinel);
      }
    };
    more();
  }

  focusSearch() {
    this.show('icons');
    if (document.body.classList.contains('mobile')) document.body.classList.add('side-open');
    setTimeout(() => this.iconSearch.focus(), 50);
  }

  // ─── Templates ──────────────────────────────────────────────────────────────

  buildTemplates() {
    const brand = prefs('brand') || {};
    this.brandName = el('input.input', { value: brand.name || '', placeholder: t('Brand Name'), 'aria-label': t('Brand name') });
    this.brandTag = el('input.input', { value: brand.tagline || '', placeholder: t('Est. 2026'), 'aria-label': t('Tagline') });
    let timer = 0;
    for (const inp of [this.brandName, this.brandTag]) {
      inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { prefs('brand', this.brand()); this.renderTemplates(); }, 250); });
      inp.addEventListener('keydown', e => e.stopPropagation());
    }
    this.tplGrid = el('div.tpl-grid');
    this.panes.templates = el('div.side-pane',
      el('div.side-head', el('span', t('Templates'))),
      el('div.search-box', el('label.field', el('span.field-label', t('Brand name')), this.brandName), el('label.field', el('span.field-label', t('Tagline')), this.brandTag)),
      el('div.side-view', this.tplGrid));
  }

  brand() { return { name: this.brandName.value, tagline: this.brandTag.value }; }

  async renderTemplates() {
    const token = (this.tplToken = {});
    const grid = this.tplGrid;
    if (!grid.childElementCount) {
      grid.replaceChildren(...TEMPLATES.map(tpl => el('button.tpl-card', { dataset: { id: tpl.id }, onclick: () => this.actions.applyTemplate(tpl, this.brand()) },
        el('div.tpl-thumb.checker'), el('div.tpl-name', t(tpl.name)), el('div.tpl-kind', t(tpl.kind)))));
    }
    for (const tpl of TEMPLATES) {
      try {
        const data = await buildTemplate(tpl, this.brand());
        if (token !== this.tplToken) return;
        const { svg } = sceneSVG(data, { prefix: `t-${tpl.id}-` });
        const card = grid.querySelector(`[data-id="${tpl.id}"] .tpl-thumb`);
        if (card) card.replaceChildren(el('img', { alt: '', src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }));
      } catch (err) { console.warn('template', tpl.id, err); }
    }
  }
}

export function templateError() { toast(t('This template could not be loaded.'), { kind: 'error' }); }
