// viewer.js
// The file list: path bar, search, sortable columns and rows that are only created while
// they are visible, so archives with a hundred thousand files scroll smoothly.

import { state, on, emit, prefs } from './store.js';
import { el, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { iconOf, typeLabel, kindOf } from './types.js';
import { baseOf, dirOf, isLink } from './doc.js';

export const formatSize = n => {
  if (n < 1000) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 999.5 && i < 3);
  return `${n.toLocaleString(LANG, { maximumFractionDigits: n < 10 ? 1 : 0 })} ${u[i]}`;
};
const dateFmt = new Intl.DateTimeFormat(LANG, { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = ms => (ms ? dateFmt.format(ms) : '–');
/** "1 file", "12 files" and the same for rows. Czech and Polish have an extra form for 2 to 4. */
const plural = new Intl.PluralRules(LANG), count = (n, one, many, few) => (n === 1 ? t(one) : t(plural.select(n) === 'few' ? few : many, { n: n.toLocaleString(LANG) }));
export const files = n => count(n, '1 file', '{n} files', '{n} files (few)');
export const items = n => count(n, '1 item', '{n} items', '{n} items (few)');
const collator = new Intl.Collator(LANG, { numeric: true, sensitivity: 'base' });

export const keyOf = n => (n.dir ? `d:${n.path}` : `f:${n.entry.id}`);
const COLS = [['name', 'Name'], ['size', 'Size'], ['csize', 'Packed'], ['type', 'Type'], ['mtime', 'Modified']];
export const DRAG = 'application/x-archive-items';

export class Viewer {
  constructor(root, actions) {
    this.actions = actions; this.doc = null; this.rows = []; this.focus = -1; this.anchor = -1;
    this.sort = prefs('sort') || { by: 'name', down: false };
    this.crumbs = el('nav.crumbs', { 'aria-label': t('Folder') });
    this.search = el('input.input', { type: 'search', placeholder: t('Search, e.g. *.jpg'), 'aria-label': t('Search this archive'), spellcheck: 'false' });
    this.search.addEventListener('input', () => { state.query = this.search.value.trim(); this.select([]); this.refresh(); });
    this.search.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.clearSearch(); this.list.focus(); } if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); this.list.focus(); this.go(0); } });
    this.up = el('button.icon-btn.sm', { 'data-tip': 'Up one folder', 'data-key': 'Backspace', 'aria-label': t('Up one folder'), html: icon('folderUp', 18), onclick: () => this.goUp() });
    this.head = el('div.fl-head', { role: 'row' }, ...COLS.map(([id, label]) => el('button', { type: 'button', role: 'columnheader', class: `c-${id}`, dataset: { col: id }, onclick: () => this.sortBy(id) }, el('span', t(label)), el('i'))));
    this.space = el('div.fl-space');
    this.list = el('div.fl-list', { tabindex: 0, role: 'grid', 'aria-label': t('Files'), 'aria-multiselectable': 'true' }, this.space);
    this.empty = el('div.fl-empty', { hidden: true });
    root.replaceChildren(el('div.fl-bar', this.up, this.crumbs, el('label.fl-search', el('span', { html: icon('search', 15) }), this.search)), this.head, el('div.fl-body', this.list, this.empty));
    this.list.addEventListener('scroll', () => this.draw(), { passive: true });
    new ResizeObserver(() => this.draw(true)).observe(this.list);
    this.bindPointer(); this.bindDrag(root);
    this.list.addEventListener('keydown', e => this.onKey(e));
    this.onChange = () => this.refresh();
    on('open-folder', p => this.open(p));
  }
  get rowHeight() { return document.body.classList.contains('mobile') ? 52 : 32; }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    state.query = ''; this.search.value = '';
    state.sel = new Set(); this.focus = this.anchor = -1; this.list.scrollTop = 0;
    if (doc) this.refresh();
    emit('sel');
  }

  // ─── Folders, search, sorting ──────────────────────────────────────────────

  open(path) {
    if (!this.doc) return;
    this.doc.cwd = path; state.query = ''; this.search.value = '';
    state.sel = new Set(); this.focus = this.anchor = -1; this.list.scrollTop = 0;
    this.refresh(); emit('sel'); emit('cwd');
  }
  goUp() {
    if (state.query) { this.clearSearch(); return; }
    const from = this.doc?.cwd;
    if (!from) return;
    this.open(dirOf(from));
    this.reveal([`d:${from}`]);
  }
  clearSearch() { this.search.value = ''; state.query = ''; this.refresh(); }
  sortBy(by) {
    this.sort = { by, down: this.sort.by === by ? !this.sort.down : by === 'size' || by === 'csize' || by === 'mtime' };
    prefs('sort', this.sort); this.refresh();
  }

  refresh() {
    const { doc } = this;
    if (!doc) return;
    while (doc.cwd && !doc.folder(doc.cwd)) doc.cwd = dirOf(doc.cwd);
    let list;
    if (state.query) {
      const q = state.query.toLowerCase(), wild = /[*?]/.test(q) ? new RegExp(`^${q.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
      list = [];
      const walk = n => { for (const k of n.kids.values()) { if (wild ? wild.test(k.name) : k.name.toLowerCase().includes(q)) list.push(k); if (k.dir) walk(k); } };
      walk(doc.root);
    } else list = [...doc.folder(doc.cwd).kids.values()];
    const { by, down } = this.sort, name = (a, b) => collator.compare(a.name, b.name) || collator.compare(a.path, b.path);
    const cmp = { name, size: (a, b) => a.size - b.size, csize: (a, b) => a.csize - b.csize, mtime: (a, b) => a.mtime - b.mtime, type: (a, b) => collator.compare(t(typeLabel(a.path)), t(typeLabel(b.path))) }[by];
    list.sort((a, b) => b.dir - a.dir || (cmp(a, b) || (by === 'name' ? 0 : name(a, b))) * (down ? -1 : 1));
    this.rows = list; this.index = new Map(list.map((n, i) => [keyOf(n), i]));
    const kept = [...state.sel].filter(k => this.index.has(k));
    if (kept.length !== state.sel.size) { state.sel = new Set(kept); emit('sel'); }
    this.focus = Math.min(this.focus, list.length - 1);
    this.renderBar();
    this.empty.hidden = list.length > 0;
    if (!list.length) this.renderEmpty();
    this.draw(true);
    emit('listed');
  }
  renderBar() {
    const { doc } = this, parts = doc.cwd ? doc.cwd.split('/') : [], crumb = (label, path, last) => {
      const b = el(`button.crumb${last ? '.on' : ''}`, { type: 'button', dataset: { drop: path }, title: label, onclick: () => this.open(path) }, path === '' ? el('span', { html: icon('zip', 16) }) : null, el('span', label));
      return b;
    };
    const nodes = [crumb(doc.name, '', !parts.length)];
    parts.forEach((p, i) => nodes.push(el('span.crumb-sep', { html: icon('chevronRight', 12) }), crumb(p, parts.slice(0, i + 1).join('/'), i === parts.length - 1)));
    this.crumbs.replaceChildren(...nodes);
    this.crumbs.scrollLeft = 1e6;
    this.up.disabled = !doc.cwd && !state.query;
    for (const b of this.head.children) { const on_ = b.dataset.col === this.sort.by; b.classList.toggle('on', on_); b.setAttribute('aria-sort', on_ ? (this.sort.down ? 'descending' : 'ascending') : 'none'); b.lastChild.innerHTML = on_ ? icon(this.sort.down ? 'chevronDown' : 'chevronUp', 12) : ''; }
    this.head.parentElement.classList.toggle('no-packed', doc.solid || !doc.canLock);
  }
  renderEmpty() {
    const found = !!state.query;
    this.empty.replaceChildren(el('div', { html: icon(found ? 'search' : 'folderOpen', 38) }), el('strong', t(found ? 'Nothing found' : this.doc.cwd ? 'This folder is empty' : 'This archive is empty')),
      el('p', found ? t('No name matches “{q}”.', { q: state.query }) : t('Drop files or folders here, or add them with the buttons.')),
      found ? '' : el('div.row.center', el('button.btn.primary', { type: 'button', onclick: () => this.actions.addFiles() }, t('Add files…')), el('button.btn', { type: 'button', onclick: () => this.actions.addFolder() }, t('Add a folder…'))));
  }

  // ─── Rows ──────────────────────────────────────────────────────────────────

  draw(force = false) {
    const h = this.rowHeight, total = this.rows.length, top = this.list.scrollTop, from = Math.max(0, Math.floor(top / h) - 6), to = Math.min(total, Math.ceil((top + this.list.clientHeight) / h) + 6);
    if (!force && this.shown && this.shown[0] === from && this.shown[1] === to) return;
    this.shown = [from, to];
    // Browsers limit the height of an element; far larger archives scroll in coarser steps.
    this.space.style.height = `${total * h}px`;
    this.list.setAttribute('aria-rowcount', total);
    if (this.renaming && !force) return;
    this.space.replaceChildren(...this.rows.slice(from, to).map((n, i) => this.row(n, from + i, h)));
  }
  row(n, i, h) {
    const key = keyOf(n), sel = state.sel.has(key), where = state.query ? dirOf(n.path) : '', e = n.entry, cut = this.actions.isCut?.(n);
    const r = el(`div.fl-row${sel ? '.is-sel' : ''}${i === this.focus ? '.is-focus' : ''}${cut ? '.is-cut' : ''}`, { role: 'row', 'aria-selected': String(sel), draggable: true, dataset: { i }, style: { top: `${i * h}px`, height: `${h}px` } },
      el('span.fl-tick', { 'aria-hidden': 'true', html: sel ? icon('check', 13) : '' }),
      el('span.c-name', { role: 'gridcell' }, el(`span.fl-ic.k-${n.dir ? 'folder' : kindOf(n.path)}`, { html: icon(n.dir ? 'folder' : e && isLink(e) ? 'link' : iconOf(n.path), 18) }),
        el('span.fl-name', el('bdi', { title: n.path }, n.name), where ? el('small', where) : null, el('small.m-meta', n.dir ? files(n.count) : `${formatSize(n.size)} · ${formatDate(n.mtime)}`)),
        n.locked && !n.dir ? el('span.fl-lock', { title: t('Password-protected'), html: icon('lock', 13) }) : null),
      el('span.c-size', { role: 'gridcell' }, n.dir ? files(n.count) : formatSize(n.size)),
      el('span.c-csize', { role: 'gridcell' }, n.dir ? '' : e.content.packed ? `${formatSize(n.csize)}${n.size ? ` · ${Math.min(999, Math.round(100 * n.csize / n.size))} %` : ''}` : e.content.packed === false && (this.doc.origin || isLink(e)) ? '' : t('new')),
      el('span.c-type', { role: 'gridcell' }, n.dir ? t('Folder') : e && isLink(e) ? t('Link') : t(typeLabel(n.path))),
      el('span.c-mtime', { role: 'gridcell' }, formatDate(n.mtime)),
      el('button.icon-btn.fl-more', { type: 'button', tabindex: -1, 'aria-label': t('More'), html: icon('more', 18) }));
    if (n.dir) r.dataset.drop = n.path;
    return r;
  }

  // ─── Selection ─────────────────────────────────────────────────────────────

  get selected() { return [...state.sel].map(k => this.rows[this.index.get(k)]).filter(Boolean); }
  select(keys, focus) { state.sel = new Set(keys); if (focus !== undefined) this.focus = focus; this.mark(); emit('sel'); }
  /** Shows the selection on the rows that exist: replacing them would break a double click or a drag. */
  mark() {
    for (const r of this.space.children) {
      const i = +r.dataset.i, sel = !!this.rows[i] && state.sel.has(keyOf(this.rows[i]));
      r.classList.toggle('is-sel', sel); r.classList.toggle('is-focus', i === this.focus); r.setAttribute('aria-selected', String(sel));
      r.firstChild.innerHTML = sel ? icon('check', 13) : '';
    }
  }
  selectAll() { this.select(this.rows.map(keyOf)); }
  /** Goes to a row; with extend the selection grows from the anchor. */
  go(i, { extend = false } = {}) {
    if (!this.rows.length) return;
    i = Math.max(0, Math.min(this.rows.length - 1, i));
    if (!extend || this.anchor < 0) this.anchor = i;
    const [a, b] = [Math.min(this.anchor, i), Math.max(this.anchor, i)];
    this.select(this.rows.slice(a, b + 1).map(keyOf), i);
    this.scrollTo(i);
  }
  scrollTo(i) { const h = this.rowHeight, { list } = this; if (i * h < list.scrollTop) list.scrollTop = i * h; else if ((i + 1) * h > list.scrollTop + list.clientHeight) list.scrollTop = (i + 1) * h - list.clientHeight; }
  /** Selects rows by key and scrolls to the first; opens the right folder for entries elsewhere. */
  reveal(keys) {
    const at = keys.map(k => this.index.get(k)).filter(i => i !== undefined);
    if (!at.length) return;
    this.anchor = at[0]; this.select(keys, at[0]); this.scrollTo(at[0]);
  }
  showEntries(ids) {
    const list = ids.map(id => this.doc.byId(id)).filter(Boolean);
    if (!list.length) return;
    const e = list[0];
    this.open(dirOf(e.path));
    this.reveal(list.map(x => (x.dir ? `d:${x.path}` : `f:${x.id}`)));
  }

  bindPointer() {
    const { list } = this;
    const mobile = () => document.body.classList.contains('mobile');
    list.addEventListener('click', e => {
      const r = e.target.closest('.fl-row');
      if (this.renaming) return;
      if (!r) { if (!mobile()) { this.anchor = this.focus = -1; this.select([]); } return; }
      const i = +r.dataset.i, n = this.rows[i], key = keyOf(n);
      if (e.target.closest('.fl-more')) { if (!state.sel.has(key)) this.go(i); const b = e.target.closest('.fl-more').getBoundingClientRect(); this.actions.rowMenu(b.right - 200, b.bottom); return; }
      if (e.target.closest('.fl-tick') || (isMac ? e.metaKey : e.ctrlKey)) { const s = new Set(state.sel); if (s.has(key)) s.delete(key); else s.add(key); this.anchor = i; this.select(s, i); return; }
      if (e.shiftKey) { this.go(i, { extend: true }); return; }
      if (mobile()) { if (state.sel.size) this.select([]); this.actions.openRow(n); return; }
      this.go(i);
    });
    list.addEventListener('dblclick', e => { const r = e.target.closest('.fl-row'); if (r && !mobile() && !e.target.closest('.fl-more,.fl-tick') && !this.renaming) this.actions.openRow(this.rows[+r.dataset.i]); });
    list.addEventListener('contextmenu', e => {
      if (this.renaming) return;
      e.preventDefault();
      const r = e.target.closest('.fl-row');
      if (r) { const i = +r.dataset.i; if (!state.sel.has(keyOf(this.rows[i]))) this.go(i); } else this.select([]);
      this.actions.rowMenu(e.clientX, e.clientY);
    });
  }
  onKey(e) {
    if (this.renaming) return;
    const mod = e.ctrlKey || e.metaKey, page = Math.max(1, Math.floor(this.list.clientHeight / this.rowHeight) - 1), k = e.key;
    if (e.altKey && k === 'ArrowUp') { e.preventDefault(); this.goUp(); return; }
    if (mod || e.altKey) return;
    const to = { ArrowDown: this.focus + 1, ArrowUp: this.focus < 0 ? 0 : this.focus - 1, Home: 0, End: this.rows.length - 1, PageDown: this.focus + page, PageUp: this.focus - page }[k];
    if (to !== undefined) { e.preventDefault(); this.go(to, { extend: e.shiftKey }); return; }
    const n = this.rows[this.focus];
    if (k === 'Enter' && n) { e.preventDefault(); this.actions.openRow(n); } else if (k === 'ArrowRight' && n?.dir) this.open(n.path);
    else if (k === 'Backspace' && !isMac || k === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.goUp(); } else if (k === ' ' && n) { e.preventDefault(); this.actions.openRow(n); } else if (k === 'Escape') { if (state.query) this.clearSearch(); else this.select([]); } else if (k.length === 1 && k !== '?' && /\S/.test(k)) {
      // Type the start of a name to jump to it.
      this.typed = (performance.now() - (this.typedAt || 0) < 900 ? this.typed : '') + k.toLowerCase(); this.typedAt = performance.now();
      const i = this.rows.findIndex(r => r.name.toLowerCase().startsWith(this.typed));
      if (i >= 0) this.go(i);
    }
  }

  // ─── Rename in place ───────────────────────────────────────────────────────

  rename(n) {
    const i = this.rows.indexOf(n);
    if (i < 0) return;
    this.scrollTo(i); this.draw(true);
    const slot = this.space.querySelector(`[data-i="${i}"] .fl-name`);
    if (!slot) return;
    const row = slot.closest('.fl-row'), input = el('input.input.fl-rename', { type: 'text', value: n.name, spellcheck: 'false', 'aria-label': t('New name') });
    row.draggable = false; this.renaming = true;
    slot.replaceChildren(input);
    input.focus();
    const dot = n.name.lastIndexOf('.');
    input.setSelectionRange(0, !n.dir && dot > 0 ? dot : n.name.length);
    let over = false;
    const end = ok => {
      if (over) return;
      over = true; this.renaming = false;
      const v = input.value.trim();
      this.draw(true); this.list.focus({ preventScroll: true });
      if (ok && v && v !== n.name) this.actions.renameTo(n, v);
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(true); } if (e.key === 'Escape') end(false); });
    input.addEventListener('blur', () => end(true));
    input.addEventListener('click', e => e.stopPropagation());
  }

  // ─── Drag rows onto folders ────────────────────────────────────────────────

  bindDrag(root) {
    this.list.addEventListener('dragstart', e => {
      const r = e.target.closest?.('.fl-row');
      if (!r || this.renaming) { e.preventDefault(); return; }
      const i = +r.dataset.i;
      if (!state.sel.has(keyOf(this.rows[i]))) this.go(i);
      e.dataTransfer.setData(DRAG, '1'); e.dataTransfer.effectAllowed = 'move';
      const n = this.selected.length, ghost = el('div.drag-ghost', n === 1 ? this.selected[0].name : items(n));
      document.body.append(ghost); e.dataTransfer.setDragImage(ghost, -12, -6); setTimeout(() => ghost.remove());
      this.dragging = true;
    });
    this.list.addEventListener('dragend', () => { this.dragging = false; markDrop(null); });
    dropTarget(root, this);
  }
}

let marked = null;
export function markDrop(n) { if (marked === n) return; marked?.classList.remove('drop-on'); marked = n; n?.classList.add('drop-on'); }
/** Any element with data-drop="<folder path>" accepts rows, and files from the computer. */
export function dropTarget(root, viewer) {
  const spot = e => e.target.closest?.('[data-drop]');
  root.addEventListener('dragover', e => {
    const s = spot(e), rows = e.dataTransfer.types.includes(DRAG);
    if (rows && s && viewer.actions.canMoveTo(s.dataset.drop)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; markDrop(s); } else markDrop(!rows && e.dataTransfer.types.includes('Files') ? s : null);
  });
  root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) markDrop(null); });
  root.addEventListener('drop', e => {
    const s = spot(e);
    markDrop(null);
    if (!e.dataTransfer.types.includes(DRAG)) return;
    e.preventDefault(); e.stopPropagation();
    if (s) viewer.actions.moveTo(s.dataset.drop);
  });
}
export { baseOf };
