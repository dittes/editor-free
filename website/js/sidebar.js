// sidebar.js
// Left panel: Pages & Tree (page switcher plus a collapsible DOM navigator),
// Blocks (click or drag to insert sections) and Assets (local images).

import { state, on, select, prefs } from './store.js';
import { el, showMenu, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { BLOCKS, EMAIL_BLOCKS } from './blocks.js';
import { describeEl } from './viewer.js';

const TABS = [
  ['pages', 'tree', 'Pages & Tree'],
  ['blocks', 'blocks', 'Blocks'],
  ['assets', 'assets', 'Assets'],
];

export const ELEMENTS = [
  ['heading', 'heading', 'Heading'],
  ['paragraph', 'paragraph', 'Paragraph'],
  ['button', 'button', 'Button'],
  ['image', 'image', 'Image'],
  ['list', 'list', 'List'],
  ['columns', 'columns', 'Two columns'],
  ['divider', 'divider', 'Divider'],
  ['spacer', 'spacer', 'Spacer'],
];

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.tab = prefs('sideTab') || 'pages';
    this.open = new Set();     // expanded tree paths
    this.panes = {};
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.buildPages();
    this.buildBlocks();
    this.buildAssets();
    panel.replaceChildren(this.panes.pages, this.panes.blocks, this.panes.assets);
    on('selection', () => { this.expandTo(state.selection); this.renderTree(); });
    on('pageload', () => this.renderTree());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc?.removeEventListener('page', this.onPage);
    this.doc = doc;
    this.open = new Set(['']);
    this.onChange = () => { this.renderPages(); this.renderTreeSoon(); this.renderAssets(); this.renderBlocks(); };
    this.onPage = () => { this.open = new Set(['']); this.renderPages(); };
    doc?.addEventListener('change', this.onChange);
    doc?.addEventListener('page', this.onPage);
    this.renderPages();
    this.renderTree();
    this.renderBlocks();
    this.renderAssets();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (!initial) window.dispatchEvent(new Event('resize'));
  }

  // ─── Pages ──────────────────────────────────────────────────────────────────

  buildPages() {
    this.pageList = el('div.page-list', { role: 'listbox', 'aria-label': t('Pages') });
    this.treeEl = el('div.dom-tree', { role: 'tree', 'aria-label': t('Elements') });
    this.panes.pages = el('div.side-pane',
      el('div.side-head', el('span', t('Pages')), el('div.grow'),
        el('button.icon-btn.xs', { 'data-tip': 'New page', html: icon('plus', 15), onclick: () => this.actions.addPage() })),
      el('div.side-view.pages-view',
        this.pageList,
        el('div.side-head.sub', el('span', t('Elements')), el('div.grow'),
          el('button.icon-btn.xs', { 'data-tip': 'Collapse all', html: icon('chevronUp', 15), onclick: () => { this.open = new Set(['']); this.renderTree(); } })),
        this.treeEl));
  }

  renderPages() {
    const d = this.doc;
    if (!d) { this.pageList.replaceChildren(); return; }
    this.pageList.replaceChildren(...d.pages.map((p, i) => {
      const on_ = p.id === d.activePageId;
      const row = el(`div.page-row${on_ ? '.on' : ''}`, { role: 'option', 'aria-selected': String(on_), tabindex: 0, title: p.title || p.filename },
        el('span.page-ic', { html: icon(i === 0 ? 'home' : 'page', 15) }),
        el('span.page-name', p.filename),
        el('span.page-title', p.title),
        el('button.icon-btn.xs.page-more', { 'aria-label': t('Page options'), html: icon('more', 14), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); this.pageMenu(p, r.left, r.bottom + 2); } }));
      row.addEventListener('click', () => { d.setActivePage(p.id); this.renderPages(); if (document.body.classList.contains('mobile')) document.body.classList.remove('side-open'); });
      row.addEventListener('dblclick', () => this.actions.renamePage(p.id));
      row.addEventListener('keydown', e => { if (e.key === 'Enter') row.click(); if (e.key === 'F2') this.actions.renamePage(p.id); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); this.pageMenu(p, e.clientX, e.clientY); });
      return row;
    }));
  }

  pageMenu(p, x, y) {
    const d = this.doc;
    const i = d.pages.indexOf(p);
    showMenu([
      { label: 'Open', icon: 'page', action: () => d.setActivePage(p.id), disabled: p.id === d.activePageId },
      { label: 'Rename…', icon: 'rename', key: 'F2', action: () => this.actions.renamePage(p.id) },
      { label: 'Duplicate', icon: 'duplicate', action: () => this.actions.duplicatePage(p.id) },
      { label: 'Page settings & SEO…', icon: 'seo', action: () => { d.setActivePage(p.id); this.actions.run('seo'); } },
      '-',
      { label: 'Make home page', icon: 'home', action: () => this.actions.makeHome(p.id), disabled: i === 0 },
      { label: 'Move up', icon: 'arrowUp', action: () => this.actions.movePage(p.id, -1), disabled: i === 0 },
      { label: 'Move down', icon: 'arrowDown', action: () => this.actions.movePage(p.id, 1), disabled: i === d.pages.length - 1 },
      '-',
      { label: 'Delete page', icon: 'trash', action: () => this.actions.deletePage(p.id), disabled: d.pages.length < 2 },
    ], x, y);
  }

  // ─── DOM tree ───────────────────────────────────────────────────────────────

  expandTo(n) {
    const v = this.viewer;
    if (!n || !v.body) return;
    for (let x = n.parentElement; x && x !== v.fdoc.documentElement; x = x.parentElement) this.open.add(v.pathOf(x));
  }

  renderTreeSoon() {
    cancelAnimationFrame(this.treeRaf);
    this.treeRaf = requestAnimationFrame(() => this.renderTree());
  }

  renderTree() {
    const v = this.viewer;
    const body = v.ready ? v.body : null;
    if (!body || !this.doc) { this.treeEl.replaceChildren(); return; }
    const rows = [];
    const sel = state.selection;
    const walk = (n, depth) => {
      const path = v.pathOf(n);
      const kids = [...n.children];
      const isOpen = this.open.has(path);
      const label = n === body ? 'body' : describeEl(n);
      const text = [...n.childNodes].filter(c => c.nodeType === 3).map(c => c.data).join(' ').replace(/\s+/g, ' ').trim().slice(0, 40)
        || (n.localName === 'img' ? n.getAttribute('alt') || n.getAttribute('src')?.split('/').pop() || '' : '');
      const row = el(`div.tree-node${n === sel || (n === body && !sel) ? '.on' : ''}`, { role: 'treeitem', 'aria-expanded': kids.length ? String(isOpen) : null, style: { '--depth': depth }, tabindex: -1 },
        el('button.tree-twist', { type: 'button', tabindex: -1, 'aria-label': t(isOpen ? 'Collapse' : 'Expand'), html: kids.length ? icon(isOpen ? 'chevronDown' : 'chevronRight', 12) : '', onclick: e => { e.stopPropagation(); if (isOpen) this.open.delete(path); else this.open.add(path); this.renderTree(); } }),
        el('span.tree-tag', label),
        text ? el('span.tree-text', text) : null);
      if (['script', 'style', 'template', 'noscript'].includes(n.localName)) row.classList.add('dim');
      row.addEventListener('click', () => { select(n === body ? body : n); if (document.body.classList.contains('mobile') && n !== body) setTimeout(() => document.body.classList.remove('side-open'), 120); });
      row.addEventListener('dblclick', () => { if (kids.length) { if (isOpen) this.open.delete(path); else this.open.add(path); this.renderTree(); } });
      row.addEventListener('pointerenter', () => { v.hover = n === body ? null : n; v.updateOverlay(); });
      row.addEventListener('pointerleave', () => { v.hover = null; v.updateOverlay(); });
      row.addEventListener('contextmenu', e => { e.preventDefault(); select(n); this.actions.elementMenu(e.clientX, e.clientY); });
      rows.push(row);
      if (isOpen) for (const k of kids) walk(k, depth + 1);
    };
    walk(body, 0);
    this.treeEl.replaceChildren(...rows);
    const on_ = this.treeEl.querySelector('.tree-node.on');
    if (on_ && this.tab === 'pages') on_.scrollIntoView({ block: 'nearest' });
  }

  // ─── Blocks ─────────────────────────────────────────────────────────────────

  buildBlocks() {
    this.blockGrid = el('div.block-grid');
    this.elemGrid = el('div.elem-grid');
    this.panes.blocks = el('div.side-pane',
      el('div.side-head', el('span', t('Blocks'))),
      el('div.side-view',
        el('p.side-hint.pad-x', t('Click to add after the selected section, or drag onto the page.')),
        this.blockGrid,
        el('div.side-head.sub', el('span', t('Elements'))),
        this.elemGrid));
    this.renderBlocks();
  }

  renderBlocks() {
    const email = this.doc?.kind === 'email';
    const list = email ? EMAIL_BLOCKS : BLOCKS;
    if (this.blocksFor === (email ? 'email' : 'site')) return;
    this.blocksFor = email ? 'email' : 'site';
    this.blockGrid.replaceChildren(...list.map(b => {
      const card = el('button.block-card', { type: 'button', draggable: 'true', dataset: { block: b.id }, title: t(b.desc) },
        el('span.block-ic', { html: icon(b.icon, 22) }),
        el('span.block-text', el('strong', t(b.name)), el('span', t(b.desc))));
      card.addEventListener('click', () => this.actions.insertBlock(b.id));
      card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-ws-block', b.id); e.dataTransfer.effectAllowed = 'copy'; });
      return card;
    }));
    this.elemGrid.replaceChildren(...ELEMENTS.filter(([id]) => !email || !['columns', 'list'].includes(id)).map(([id, ic, label]) =>
      el('button.quick-btn', { type: 'button', dataset: { elem: id }, onclick: () => this.actions.insertElement(id) }, el('span', { html: icon(ic, 18) }), el('span', t(label)))));
  }

  // ─── Assets ─────────────────────────────────────────────────────────────────

  buildAssets() {
    this.assetGrid = el('div.asset-grid');
    this.assetDrop = el('div.asset-drop', el('span', { html: icon('upload', 22) }), el('span', t('Drop images here or click to add')));
    this.assetDrop.addEventListener('click', () => this.actions.importAssets());
    this.assetDrop.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); this.assetDrop.classList.add('over'); } });
    this.assetDrop.addEventListener('dragleave', () => this.assetDrop.classList.remove('over'));
    this.assetDrop.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation();
      this.assetDrop.classList.remove('over');
      document.body.classList.remove('dragging-files');
      this.actions.addAssets([...e.dataTransfer.files]);
    });
    this.assetInfo = el('span.side-count');
    this.panes.assets = el('div.side-pane',
      el('div.side-head', el('span', t('Assets')), this.assetInfo, el('div.grow'),
        el('button.icon-btn.xs', { 'data-tip': 'Add images', html: icon('plus', 15), onclick: () => this.actions.importAssets() })),
      el('div.side-view', this.assetDrop, this.assetGrid));
  }

  renderAssets() {
    const d = this.doc;
    if (!d) { this.assetGrid.replaceChildren(); return; }
    this.assetInfo.textContent = d.assets.length ? String(d.assets.length) : '';
    this.assetGrid.replaceChildren(...d.assets.map(a => {
      const used = d.assetUsage(a.filename).total;
      const isImg = /^image\//.test(a.mime);
      const tile = el('button.asset-tile', { type: 'button', title: `assets/${a.filename}`, dataset: { asset: a.filename } },
        el('span.asset-thumb.checker', isImg ? el('img', { src: d.assetUrl(a), alt: '', loading: 'lazy' }) : el('span', { html: icon('file', 26) })),
        el('span.asset-name', a.filename),
        el('span.asset-meta', `${formatBytes(a.blob?.size || 0)}${used ? '' : ` · ${t('unused')}`}`));
      tile.addEventListener('click', e => this.actions.assetMenu(a, e.clientX, e.clientY));
      tile.addEventListener('contextmenu', e => { e.preventDefault(); this.actions.assetMenu(a, e.clientX, e.clientY); });
      return tile;
    }));
  }
}
