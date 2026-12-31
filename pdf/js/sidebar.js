// sidebar.js
// Left sidebar: page thumbnails (reorder, multi-select, page actions),
// bookmarks, comments list and search.

import { matchesIn } from './rich.js';
import { state, emit, on, select } from './store.js';
import { el, showMenu, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { renderObject, describe, bounds } from './objects.js';
import { renderPageCanvas, pageText } from './viewer.js';

const THUMB_W = 132;

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('pdfstudio.sidetab') || 'pages';
    this.selected = new Set();
    this.anchor = null;
    this.thumbs = new Map();
    this.doc = null;
    this.search = { query: '', matchCase: false, wholeWord: false, results: [], index: -1 };

    const tabs = [
      ['pages', 'pages', 'Pages'],
      ['outline', 'outline', 'Bookmarks'],
      ['comments', 'comments', 'Comments'],
      ['search', 'search', 'Search'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = {
      pages: el('div.side-view.pages-view'),
      outline: el('div.side-view.outline-view'),
      comments: el('div.side-view.comments-view'),
      search: el('div.side-view.search-view'),
    };
    this.headers = {
      pages: this.header('Pages', [
        ['insertPage', 'Insert pages from file', () => this.actions.insertFromFile(this.insertIndex())],
        ['blankPage', 'Insert blank page', () => this.actions.insertBlank(this.insertIndex())],
        ['more', 'More', ev => this.pagesMenu(ev.currentTarget)],
      ]),
      outline: this.header('Bookmarks'),
      comments: this.header('Comments'),
      search: this.header('Search'),
    };
    this.thumbList = el('div.thumbs', { tabindex: 0 });
    this.views.pages.append(this.thumbList);
    this.io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) this.renderThumb(e.target.dataset.id);
    }, { root: this.views.pages, rootMargin: '400px 0px' });

    this.buildSearch();
    this.bindThumbEvents();
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));

    on('page', i => this.markCurrent(i));
    on('selection', () => this.tab === 'comments' && this.renderComments());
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
    localStorage.setItem('pdfstudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    if (tab === 'outline') this.renderOutline();
    if (tab === 'comments') this.renderComments();
    if (tab === 'search') requestAnimationFrame(() => this.searchInput.focus());
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.selected.clear();
    this.thumbs.clear();
    this.thumbList.replaceChildren();
    this.outlineFor = null;
    this.clearSearch();
    if (!doc) return;
    this.onChange = () => this.refresh();
    doc.addEventListener('change', this.onChange);
    this.refresh();
    if (this.tab === 'outline') this.renderOutline();
  }

  refresh() {
    if (!this.doc) return;
    this.renderThumbs();
    if (this.tab === 'comments') this.renderComments();
    if (this.tab === 'outline') this.renderOutline();
    if (this.search.query) this.runSearchDebounced();
  }

  // ─── Thumbnails ─────────────────────────────────────────────────────────────

  renderThumbs() {
    const doc = this.doc;
    const seen = new Set();
    let prev = null;
    doc.pages.forEach((page, i) => {
      let th = this.thumbs.get(page.id);
      if (!th) {
        const canvasBox = el('div.thumb-canvas');
        const objs = el('div.thumb-objs');
        const page_ = el('div.thumb-page', canvasBox, objs);
        const label = el('div.thumb-label');
        const tools = el('div.thumb-tools',
          el('button.icon-btn.xs', { 'data-tip': 'Rotate left', html: icon('rotateLeft', 14), onclick: e => { e.stopPropagation(); this.actions.rotate([page.id], -90); } }),
          el('button.icon-btn.xs', { 'data-tip': 'Rotate right', html: icon('rotateRight', 14), onclick: e => { e.stopPropagation(); this.actions.rotate([page.id], 90); } }),
          el('button.icon-btn.xs', { 'data-tip': 'Delete page', html: icon('trash', 14), onclick: e => { e.stopPropagation(); this.actions.deletePages([page.id]); } }),
        );
        const node = el('div.thumb', { dataset: { id: page.id }, draggable: false }, el('div.thumb-frame', page_, tools), label);
        th = { node, page_, canvasBox, objs, label, key: null, rendered: false };
        this.thumbs.set(page.id, th);
        this.io.observe(node);
      }
      th.page = page;
      seen.add(page.id);
      const key = `${page.src}:${page.index}`;
      if (th.key !== key) { th.key = key; th.rendered = false; th.canvasBox.replaceChildren(); if (this.isNear(th.node)) this.renderThumb(page.id); }
      const disp = doc.displaySize(page);
      const scale = THUMB_W / Math.max(disp.w, disp.h * 0.78);
      th.node.style.setProperty('--tw', `${disp.w * scale}px`);
      th.node.style.setProperty('--th', `${disp.h * scale}px`);
      Object.assign(th.page_.style, { width: `${page.w * scale}px`, height: `${page.h * scale}px`, transform: `translate(-50%, -50%) rotate(${page.rot || 0}deg)` });
      th.page_.style.setProperty('--scale-factor', scale);
      th.objs.replaceChildren(...page.objects.filter(o => o.type !== 'note').map(o => renderObject(o, page, { thumb: true, assets: doc.assets })));
      for (const o of page.objects) if (o.cover) th.objs.prepend(Object.assign(el('div.obj.cover'), { style: `left:${o.cover.x * 100}%;top:${o.cover.y * 100}%;width:${o.cover.w * 100}%;height:${o.cover.h * 100}%;background:${o.cover.fill}` }));
      th.label.textContent = String(i + 1);
      th.node.classList.toggle('selected', this.selected.has(page.id));
      const expected = prev ? prev.node.nextSibling : this.thumbList.firstChild;
      if (expected !== th.node) this.thumbList.insertBefore(th.node, expected);
      prev = th;
    });
    for (const [id, th] of this.thumbs) if (!seen.has(id)) { this.io.unobserve(th.node); th.node.remove(); this.thumbs.delete(id); this.selected.delete(id); }
    this.markCurrent(this.viewer.current);
  }

  isNear(node) {
    const r = node.getBoundingClientRect(), pr = this.views.pages.getBoundingClientRect();
    return r.bottom > pr.top - 400 && r.top < pr.bottom + 400;
  }

  async renderThumb(id) {
    const th = this.thumbs.get(id);
    if (!th || th.rendered || !this.doc) return;
    th.rendered = true;
    const canvas = el('canvas');
    const scale = (THUMB_W / Math.max(th.page.w, th.page.h * 0.78)) * Math.min(2, window.devicePixelRatio || 1);
    try {
      const task = await renderPageCanvas(this.doc, th.page, scale, canvas);
      if (task) await task.promise;
      th.canvasBox.replaceChildren(canvas);
    } catch (err) { th.rendered = false; if (err?.name !== 'RenderingCancelledException') console.warn(err); }
  }

  markCurrent(i) {
    const id = this.doc?.pages[i]?.id;
    for (const [pid, th] of this.thumbs) th.node.classList.toggle('current', pid === id);
    const th = this.thumbs.get(id);
    if (th && this.tab === 'pages' && !this.dragging) {
      const r = th.node.getBoundingClientRect(), pr = this.views.pages.getBoundingClientRect();
      if (r.top < pr.top + 30 || r.bottom > pr.bottom) th.node.scrollIntoView({ block: 'nearest' });
    }
  }

  selectedIds() {
    const ids = this.doc.pages.filter(p => this.selected.has(p.id)).map(p => p.id);
    if (ids.length) return ids;
    const cur = this.doc.pages[this.viewer.current];
    return cur ? [cur.id] : [];
  }

  insertIndex() {
    const ids = this.selectedIds();
    const last = ids.length ? this.doc.pageIndex(ids[ids.length - 1]) : this.viewer.current;
    return last + 1;
  }

  setSelection(ids) {
    this.selected = new Set(ids);
    for (const [id, th] of this.thumbs) th.node.classList.toggle('selected', this.selected.has(id));
    emit('pageselection', [...this.selected]);
  }

  bindThumbEvents() {
    const list = this.thumbList;
    list.addEventListener('pointerdown', e => {
      const node = e.target.closest('.thumb');
      if (!node || e.button !== 0 || e.target.closest('button')) return;
      const id = node.dataset.id;
      const index = this.doc.pageIndex(id);
      list.focus({ preventScroll: true });
      if (e.shiftKey && this.anchor) {
        const a = this.doc.pageIndex(this.anchor);
        const [lo, hi] = a < index ? [a, index] : [index, a];
        this.setSelection(this.doc.pages.slice(lo, hi + 1).map(p => p.id));
      } else if (e.metaKey || e.ctrlKey) {
        const s = new Set(this.selected);
        s.has(id) ? s.delete(id) : s.add(id);
        this.setSelection([...s]);
        this.anchor = id;
      } else if (!this.selected.has(id)) {
        this.setSelection([id]);
        this.anchor = id;
      }
      this.viewer.scrollToIndex(index);
      this.startDrag(e, id);
    });
    list.addEventListener('contextmenu', e => {
      const node = e.target.closest('.thumb');
      if (!node) return;
      e.preventDefault();
      if (!this.selected.has(node.dataset.id)) this.setSelection([node.dataset.id]);
      emit('pagemenu', { x: e.clientX, y: e.clientY, ids: this.selectedIds() });
    });
    list.addEventListener('keydown', e => {
      if (!this.doc) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this.actions.deletePages(this.selectedIds()); }
      if ((e.key === 'a' || e.key === 'A') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); this.setSelection(this.doc.pages.map(p => p.id)); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation();
        const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        const i = Math.max(0, Math.min(this.doc.pages.length - 1, this.viewer.current + step));
        if (e.shiftKey) { const s = new Set(this.selected); s.add(this.doc.pages[i].id); this.setSelection([...s]); }
        else { this.setSelection([this.doc.pages[i].id]); this.anchor = this.doc.pages[i].id; }
        this.viewer.scrollToIndex(i);
      }
    });
    // Files dropped onto the thumbnails are inserted where they land
    list.addEventListener('dragover', e => {
      if (![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      this.showDropMarker(this.dropIndexAt(e.clientX, e.clientY));
    });
    list.addEventListener('dragleave', () => this.hideDropMarker());
    list.addEventListener('drop', e => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault(); e.stopPropagation();
      const at = this.dropIndexAt(e.clientX, e.clientY);
      this.hideDropMarker();
      this.actions.insertFiles([...e.dataTransfer.files], at);
    });
  }

  dropIndexAt(x, y) {
    const nodes = [...this.thumbList.children];
    for (let i = 0; i < nodes.length; i++) {
      const r = nodes[i].getBoundingClientRect();
      if (y < r.top) return i;
      if (y <= r.bottom && x < r.left + r.width / 2) return i;
    }
    return nodes.length;
  }

  showDropMarker(index) {
    if (!this.marker) this.marker = el('div.drop-marker');
    const nodes = [...this.thumbList.children];
    const ref = nodes[index] || nodes[nodes.length - 1];
    if (!ref) return;
    const vr = this.views.pages.getBoundingClientRect();
    const r = ref.getBoundingClientRect();
    const grid = document.body.classList.contains('organize');
    const after = !nodes[index];
    if (grid) {
      Object.assign(this.marker.style, { left: `${(after ? r.right + 4 : r.left - 5) - vr.left}px`, top: `${r.top - vr.top + this.views.pages.scrollTop}px`, width: '3px', height: `${r.height}px` });
    } else {
      Object.assign(this.marker.style, { left: '12px', right: '12px', width: 'auto', height: '3px', top: `${(after ? r.bottom + 3 : r.top - 4) - vr.top + this.views.pages.scrollTop}px` });
    }
    if (!this.marker.parentNode) this.views.pages.append(this.marker);
  }

  hideDropMarker() { this.marker?.remove(); }

  startDrag(e, id) {
    const sx = e.clientX, sy = e.clientY;
    let started = false, ghost = null, target = -1;
    const ids = this.selectedIds().includes(id) ? this.selectedIds() : [id];
    const mv = ev => {
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!started) {
        started = true; this.dragging = true;
        const th = this.thumbs.get(id);
        ghost = el('div.thumb-ghost', th.page_.cloneNode(true), ids.length > 1 ? el('span.badge', String(ids.length)) : null);
        document.body.append(ghost);
        for (const pid of ids) this.thumbs.get(pid)?.node.classList.add('dragging');
      }
      ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
      target = this.dropIndexAt(ev.clientX, ev.clientY);
      this.showDropMarker(target);
      const pr = this.views.pages.getBoundingClientRect();
      if (ev.clientY < pr.top + 30) this.views.pages.scrollTop -= 10;
      if (ev.clientY > pr.bottom - 30) this.views.pages.scrollTop += 10;
    };
    const up = () => {
      document.removeEventListener('pointermove', mv);
      document.removeEventListener('pointerup', up);
      if (!started) return;
      this.dragging = false;
      ghost.remove();
      this.hideDropMarker();
      for (const pid of ids) this.thumbs.get(pid)?.node.classList.remove('dragging');
      if (target >= 0) this.actions.movePages(ids, target);
    };
    document.addEventListener('pointermove', mv);
    document.addEventListener('pointerup', up);
  }

  pagesMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    emit('pagemenu', { x: r.left, y: r.bottom + 4, ids: this.selectedIds() });
  }

  // ─── Outline ────────────────────────────────────────────────────────────────

  async renderOutline() {
    const view = this.views.outline;
    const doc = this.doc;
    if (!doc) { view.replaceChildren(); return; }
    const firstSrcId = doc.pages.find(p => p.src)?.src;
    const src = firstSrcId && doc.sources.get(firstSrcId);
    if (this.outlineFor === src?.id && view.childElementCount) return;
    this.outlineFor = src?.id;
    const outline = src ? await src.pdf.getOutline().catch(() => null) : null;
    if (!outline?.length) {
      view.replaceChildren(el('div.empty-note', el('div', { html: icon('outline', 28) }), el('p', t('This document has no bookmarks.'))));
      return;
    }
    const build = (items, depth) => el('ul.tree', items.map(item => {
      const hasKids = item.items?.length > 0;
      const li = el('li');
      const rowEl = el('div.tree-row', { style: { paddingLeft: `${6 + depth * 14}px` } },
        hasKids ? el('button.twisty', { 'aria-label': t('Show sub-entries'), 'aria-expanded': String(depth === 0 && items.length < 8), html: icon('chevronRight', 12), onclick: e => { e.stopPropagation(); e.currentTarget.setAttribute('aria-expanded', String(li.classList.toggle('open'))); } }) : el('span.twisty'),
        el('span.tree-label', { title: item.title }, item.title));
      rowEl.addEventListener('click', async () => {
        try {
          const dest = typeof item.dest === 'string' ? await src.pdf.getDestination(item.dest) : item.dest;
          if (!dest) return;
          const index = typeof dest[0] === 'object' ? await src.pdf.getPageIndex(dest[0]) : dest[0];
          this.viewer.goToSourcePage(src.id, index);
          this.views.outline.querySelectorAll('.tree-row.on').forEach(n => n.classList.remove('on'));
          rowEl.classList.add('on');
        } catch { toast(t('This bookmark does not point to a page.')); }
      });
      li.append(rowEl);
      if (hasKids) li.append(build(item.items, depth + 1));
      if (depth === 0 && hasKids && items.length < 8) li.classList.add('open');
      return li;
    }), null);
    view.replaceChildren(build(outline, 0));
  }

  // ─── Comments list ──────────────────────────────────────────────────────────

  renderComments() {
    const view = this.views.comments;
    const doc = this.doc;
    if (!doc) { view.replaceChildren(); return; }
    const groups = [];
    doc.pages.forEach((page, i) => { if (page.objects.length) groups.push([page, i]); });
    if (!groups.length) {
      view.replaceChildren(el('div.empty-note', el('div', { html: icon('comments', 28) }), el('p', t('No comments or edits yet.')), el('p.muted', t('Highlights, notes, shapes, text and signatures you add appear here.'))));
      return;
    }
    const ICON = { text: 'text', rect: 'rect', ellipse: 'ellipse', line: 'line', arrow: 'arrow', ink: 'pen', highlight: 'highlight', underline: 'underline', strike: 'strike', whiteout: 'whiteout', redact: 'redact', stamp: 'stamp', image: 'image', note: 'note' };
    view.replaceChildren(...groups.map(([page, i]) => el('div.c-group',
      el('div.c-page', t('Page {n}', { n: i + 1 })),
      ...page.objects.map(o => {
        const isSel = state.selection?.objId === o.id;
        const snippet = o.type === 'text' ? o.text : o.type === 'note' ? o.text : o.type === 'stamp' ? o.text : '';
        const item = el(`div.c-item${isSel ? '.on' : ''}`,
          el('span.c-icon', { html: icon(o.type === 'image' && o.signature ? 'signature' : ICON[o.type] || 'file', 16), style: { color: o.color || o.stroke || 'inherit' } }),
          el('div.c-body', el('div.c-title', t(describe(o))), snippet ? el('div.c-snippet', snippet) : null,
            o.type === 'note' && (o.author || o.date) ? el('div.c-meta', [o.author, o.date ? new Date(o.date).toLocaleString() : ''].filter(Boolean).join(' · ')) : null),
          el('button.icon-btn.xs.c-del', { 'data-tip': 'Delete', html: icon('trash', 14), onclick: e => { e.stopPropagation(); this.actions.deleteObject(o.id); } }));
        item.addEventListener('click', () => {
          select(page.id, o.id);
          this.viewer.scrollToRect(page.id, bounds(o, page));
          if (o.type === 'note') emit('editnote', o.id);
        });
        return item;
      }))));
  }

  // ─── Search ─────────────────────────────────────────────────────────────────

  buildSearch() {
    const input = el('input.input.search-input', { type: 'search', placeholder: t('Find in document'), spellcheck: false });
    this.searchInput = input;
    const count = el('span.search-count');
    this.searchCount = count;
    const prev = el('button.icon-btn.sm', { 'data-tip': 'Previous result', 'data-key': 'Shift+Enter', html: icon('chevronUp', 16), onclick: () => this.step(-1) });
    const next = el('button.icon-btn.sm', { 'data-tip': 'Next result', 'data-key': 'Enter', html: icon('chevronDown', 16), onclick: () => this.step(1) });
    const opt = (label, key) => {
      const b = el('button.chip', { type: 'button', 'aria-pressed': 'false' }, t(label));
      b.addEventListener('click', () => { this.search[key] = !this.search[key]; b.setAttribute('aria-pressed', String(this.search[key])); this.runSearch(); });
      return b;
    };
    this.resultsEl = el('div.search-results');
    const actionsRow = el('div.search-actions',
      el('button.btn.sm', { onclick: () => this.markAll('highlight') }, t('Highlight all')),
      el('button.btn.sm', { onclick: () => this.markAll('redact') }, t('Redact all')),
    );
    this.searchActions = actionsRow;
    const swap = el('input.input', { placeholder: t('Replace with'), 'aria-label': t('Replace with'), spellcheck: false });
    const replace = async all => {
      const { results, index } = this.search;
      if (!results.length) return;
      replaceRow.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try { await this.actions.replaceResults(all ? results : [results[Math.max(0, index)]], swap.value); } finally { replaceRow.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
      await this.runSearch(all ? 0 : index);
    };
    const replaceRow = el('div.search-replace', swap, el('div.row',
      el('button.btn.sm', { onclick: () => replace(false) }, t('Replace')),
      el('button.btn.sm', { onclick: () => replace(true) }, t('Replace all'))));
    swap.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); replace(false); } });
    this.replaceRow = replaceRow;
    input.addEventListener('input', () => { this.search.query = input.value; this.runSearchDebounced(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); input.value = ''; this.search.query = ''; this.runSearch(); this.viewer.root.focus(); }
    });
    this.views.search.append(
      el('div.search-box', input, el('div.search-nav', count, prev, next)),
      el('div.search-opts', opt('Match case', 'matchCase'), opt('Whole words', 'wholeWord')),
      replaceRow,
      actionsRow,
      this.resultsEl,
    );
    actionsRow.hidden = true; replaceRow.hidden = true;
  }

  focusSearch(text) {
    this.show('search');
    if (text) { this.searchInput.value = text; this.search.query = text; this.runSearch(); }
    requestAnimationFrame(() => { this.searchInput.focus(); this.searchInput.select(); });
  }

  clearSearch() {
    this.search.results = []; this.search.index = -1;
    this.resultsEl?.replaceChildren();
    if (this.searchCount) this.searchCount.textContent = '';
    this.viewer.setHits(new Map(), null);
  }

  runSearchDebounced() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.runSearch(), 180);
  }

  searchRegExp() {
    const esc = this.search.query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(this.search.wholeWord ? `(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])` : esc, (this.search.matchCase ? 'g' : 'gi') + 'u');
  }

  async runSearch(at = 0) {
    const doc = this.doc;
    const q = this.search.query.trim();
    const token = (this.searchToken = Symbol());
    if (!doc || !q) { this.clearSearch(); this.searchActions.hidden = this.replaceRow.hidden = true; return; }
    const re = this.searchRegExp();
    const results = [];
    const hits = new Map();
    this.resultsEl.replaceChildren(el('div.muted.pad', t('Searching…')));
    for (let i = 0; i < doc.pages.length; i++) {
      const page = doc.pages[i];
      const info = await pageText(doc, page);
      if (token !== this.searchToken) return;
      let text = '';
      const spans = [];
      for (const it of info.items) {
        spans.push([text.length, it]);
        text += it.str + (it.eol ? ' ' : '');
      }
      for (const m of text.matchAll(re)) {
        const s = m.index, e = s + m[0].length;
        const rects = [];
        for (const [start, it] of spans) {
          const end = start + it.str.length;
          if (end <= s || start >= e || !it.horizontal) continue;
          const a = Math.max(s, start) - start, b = Math.min(e, end) - start;
          const len = it.str.length || 1;
          rects.push({ x: (it.x + it.w * a / len) / info.W, y: (it.base - it.size * 0.93) / info.H, w: (it.w * (b - a) / len) / info.W, h: (it.size * 1.18) / info.H });
        }
        if (!rects.length) continue;
        // Text that was edited is found in its new form below
        const mid = { x: rects[0].x + rects[0].w / 2, y: rects[0].y + rects[0].h / 2 };
        if (page.objects.some(o => o.source === 'text' && (o.cut || [o.cover]).some(c => c && mid.x >= c.x && mid.x <= c.x + c.w && mid.y >= c.y - rects[0].h && mid.y <= c.y + c.h))) continue;
        const r = { page, index: i, rects, snippet: [text.slice(Math.max(0, s - 30), s), m[0], text.slice(e, e + 40)] };
        results.push(r);
        const list = hits.get(page.id) || [];
        list.push(...rects.map(x => Object.assign(x, { result: r })));
        hits.set(page.id, list);
      }
      for (const o of page.objects) {
        if (o.type !== 'text' || !o.text) continue;
        for (const at of matchesIn(o.text, re)) {
          const rects = [{ x: o.x, y: o.y, w: o.w, h: o.h }], plain = (a, b) => o.text.slice(a, b).replace(/\u00ad/g, '');
          const r = { page, index: i, rects, obj: o, at, snippet: [plain(Math.max(0, at[0] - 30), at[0]), plain(...at), plain(at[1], at[1] + 40)] };
          results.push(r);
          const list = hits.get(page.id) || [];
          list.push(...rects.map(x => Object.assign(x, { result: r })));
          hits.set(page.id, list);
        }
      }
    }
    this.search.results = results;
    this.search.index = Math.min(at, results.length - 1);
    this.searchCount.textContent = results.length ? `${this.search.index + 1} / ${results.length}` : t('No results');
    this.searchActions.hidden = this.replaceRow.hidden = !results.length;
    this.hitMap = hits;
    this.renderResults();
    this.focusResult(false);
  }

  renderResults() {
    const res = this.search.results;
    let lastPage = -1;
    const nodes = [];
    res.forEach((r, k) => {
      if (r.index !== lastPage) { nodes.push(el('div.c-page', t('Page {n}', { n: r.index + 1 }))); lastPage = r.index; }
      const item = el(`div.s-item${k === this.search.index ? '.on' : ''}`, el('span', (r.snippet[0].length >= 30 ? '…' : '') + r.snippet[0]), el('mark', r.snippet[1]), el('span', r.snippet[2] + '…'));
      item.addEventListener('click', () => { this.search.index = k; this.focusResult(true); });
      nodes.push(item);
    });
    this.resultsEl.replaceChildren(...nodes);
  }

  step(dir) {
    const n = this.search.results.length;
    if (!n) { if (this.search.query) this.runSearch(); return; }
    this.search.index = (this.search.index + dir + n) % n;
    this.focusResult(true);
  }

  focusResult(scroll) {
    const r = this.search.results[this.search.index];
    const current = r ? (this.hitMap.get(r.page.id) || []).find(h => h.result === r) : null;
    this.viewer.setHits(this.hitMap || new Map(), current);
    if (!r) return;
    this.searchCount.textContent = `${this.search.index + 1} / ${this.search.results.length}`;
    this.resultsEl.querySelectorAll('.s-item').forEach((n, k) => n.classList.toggle('on', k === this.search.index));
    this.resultsEl.querySelectorAll('.s-item')[this.search.index]?.scrollIntoView({ block: 'nearest' });
    if (scroll || true) this.viewer.scrollToRect(r.page.id, r.rects[0]);
    // current hit highlight needs all rects of this result marked
    for (const h of this.hitMap.get(r.page.id) || []) if (h.result === r) h.cur = true;
  }

  markAll(type) {
    const res = this.search.results;
    if (!res.length) return;
    this.actions.markSearchResults(res, type);
  }
}
