// sidebar.js
// Left panel: the folders of the archive, and the check that finds unsafe or needless files.

import { state, on, emit, prefs } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { check } from './ops.js';
import { dropTarget, files } from './viewer.js';

const TABS = [['folders', 'folder', 'Folders'], ['check', 'verified', 'Check']];
const LIMIT = 4000;

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.viewer = viewer; this.actions = actions; this.doc = null; this.openDirs = new Map();
    this.tab = TABS.some(x => x[0] === prefs('sideTab')) ? prefs('sideTab') : 'folders';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    const head = (title, ic, tip, run) => el('div.side-head', el('span', t(title)), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: run }));
    this.panes = {
      folders: el('div.side-pane', head('Folders', 'folderPlus', 'New folder', () => actions.newFolder()), this.folders = el('div.side-view.folders', { role: 'tree', 'aria-label': t('Folders') })),
      check: el('div.side-pane', head('Check', 'redo', 'Check again', () => this.renderCheck()), this.checks = el('div.side-view.check-list')),
    };
    panel.replaceChildren(...Object.values(this.panes));
    dropTarget(this.folders, viewer);
    on('cwd', () => { this.reveal(); this.render(); });
    on('tested', () => { if (this.tab === 'check') this.renderCheck(); });
    this.onChange = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), 60); };
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    if (doc && !this.openDirs.has(doc.id)) this.openDirs.set(doc.id, new Set(['']));
    this.render();
  }
  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, p] of Object.entries(this.panes)) p.classList.toggle('on', id === this.tab);
    if (!collapsed) this.render();
  }
  render() {
    if (!this.doc || document.body.classList.contains('side-collapsed')) return;
    if (this.tab === 'check') this.renderCheck(); else this.renderFolders();
  }

  // ─── Folders ───────────────────────────────────────────────────────────────

  reveal() { const open = this.openDirs.get(this.doc?.id); if (!open) return; const parts = this.doc.cwd.split('/'); for (let i = 1; i < parts.length; i++) open.add(parts.slice(0, i).join('/')); }
  renderFolders() {
    const { doc } = this, open = this.openDirs.get(doc.id), rows = [];
    const walk = (n, depth) => {
      if (rows.length > LIMIT) return;
      const kids = [...n.kids.values()].filter(k => k.dir).sort((a, b) => a.name.localeCompare(b.name, LANG, { numeric: true })), isOpen = open.has(n.path), on_ = n.path === doc.cwd && !state.query;
      const r = el(`div.tree-row${on_ ? '.on' : ''}`, { role: 'treeitem', tabindex: on_ ? 0 : -1, 'aria-selected': String(on_), 'aria-expanded': kids.length ? String(isOpen) : null, dataset: { drop: n.path }, style: { paddingLeft: `${4 + depth * 14}px` } },
        el(`button.twisty${isOpen ? '.open' : ''}`, { type: 'button', tabindex: -1, 'aria-hidden': 'true', style: { visibility: kids.length && depth ? 'visible' : 'hidden' }, html: icon('chevronRight', 12) }),
        el('span.tree-ic', { html: icon(depth ? (on_ ? 'folderOpen' : 'folder') : 'zip', 16) }), el('span.tree-label', { title: n.path || doc.name }, depth ? n.name : doc.name), el('span.tree-n', n.count.toLocaleString(LANG)));
      const toggle = v => { if (v) open.add(n.path); else open.delete(n.path); this.renderFolders(); };
      r.querySelector('.twisty').addEventListener('click', e => { e.stopPropagation(); toggle(!isOpen); });
      r.addEventListener('click', () => { this.viewer.open(n.path); this.actions.closeSheets(); });
      r.addEventListener('dblclick', () => { if (depth && kids.length) toggle(!isOpen); });
      r.addEventListener('contextmenu', e => { e.preventDefault(); this.actions.folderMenu(n, e.clientX, e.clientY); });
      r.addEventListener('keydown', e => {
        const all = [...this.folders.children], i = all.indexOf(r), move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (move) { e.preventDefault(); all[i + move]?.click(); this.folders.querySelector('.on')?.focus(); } else if (e.key === 'ArrowRight' && kids.length) { e.preventDefault(); toggle(true); this.folders.querySelector('.on')?.focus(); } else if (e.key === 'ArrowLeft' && depth) { e.preventDefault(); toggle(false); this.folders.querySelector('.on')?.focus(); }
      });
      rows.push(r);
      if (isOpen || !depth) for (const k of kids) walk(k, depth + 1);
    };
    walk(doc.root, 0);
    const top = this.folders.scrollTop;
    this.folders.replaceChildren(...rows);
    this.folders.scrollTop = top;
  }

  // ─── Check ─────────────────────────────────────────────────────────────────

  renderCheck() {
    const { doc, actions } = this, list = check(doc), order = { error: 0, warn: 1, info: 2 }, bad = list.some(i => i.level !== 'info'), r = doc.tested?.version === doc.version ? doc.tested : null;
    list.sort((a, b) => order[a.level] - order[b.level]);
    this.checks.replaceChildren(
      el('div.check-test', el('button.btn.block', { type: 'button', onclick: () => actions.testArchive() }, el('span', { html: icon('verified', 15) }), t('Test all files')),
        r ? el(`p.test-result${r.bad.length ? '.bad' : '.ok'}`, r.bad.length ? t('Damaged or unreadable: {what}', { what: files(r.bad.length) }) : t('Everything is intact: {what}', { what: files(r.ok) })) : el('p.muted', t('Unpacks every file in memory and compares the checksums.'))),
      ...(r?.bad || []).slice(0, 100).map(b => el('button.check-row.error', { type: 'button', onclick: () => this.viewer.showEntries([b.id]) }, el('span', { html: icon('warn', 16) }), el('span', b.path))),
      el(`div.check-sum${bad ? '' : '.ok'}`, el('span', { html: icon(bad ? 'warn' : 'verified', 18) }), t(bad ? 'Have a look at these points.' : 'No problems found.')),
      ...list.map(i => el(`div.check-item.${i.level}`,
        el('button.check-row', { type: 'button', dataset: { check: i.id }, onclick: () => { this.viewer.showEntries(i.ids); actions.closeSheets(); } }, el('span', { html: icon(i.level === 'info' ? 'info' : 'warn', 16) }), el('span', t(i.text)), el('b', i.ids.length.toLocaleString(LANG))),
        i.fix ? el('button.btn.sm', { type: 'button', dataset: { fix: i.id }, onclick: () => actions.fix(i) }, t(i.fix)) : null)));
  }
}
export { emit };
