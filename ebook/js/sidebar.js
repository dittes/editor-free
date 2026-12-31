// sidebar.js
// Left panel: Pages (order, names, kinds), Contents (table of contents), Pictures, Search.

import { state, emit, on, prefs } from './store.js';
import { el, toast, showMenu, checkboxEl, formatBytes, promptDialog, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { KINDS } from './templates.js';
import { buildToc, fixLevels, isImageMime } from './epub.js';
import { coverUrl } from './page.js';
import { searchBook, pattern, replaceInHtml } from './search.js';
import { basename } from './xhtml.js';

const TABS = [['pages', 'pages', 'Pages'], ['toc', 'list', 'Contents'], ['media', 'images', 'Pictures and files'], ['search', 'search', 'Search']];

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    Object.assign(this, { rail, panel, viewer, actions });
    this.doc = null;
    this.tab = prefs('sideTab') || 'pages';
    this.query = { q: '', r: '', matchCase: false, wholeWord: false };
    this.hits = []; this.hit = -1;
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    const btn = (ic, tip, fn, extra = {}) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 17), onclick: fn, ...extra });
    this.panes = {
      pages: el('div.side-pane', el('div.side-head', el('span', t('Pages')), el('div.grow'), btn('plus', 'Add a page', e => this.actions.addMenu(e.currentTarget), { 'data-menu-trigger': '', id: 'addPage' })), this.pagesView = el('div.side-view.pg-list', { tabindex: 0, role: 'listbox', 'aria-label': t('Pages') })),
      toc: el('div.side-pane', el('div.side-head', el('span', t('Contents'))), this.tocView = el('div.side-view')),
      media: el('div.side-pane', el('div.side-head', el('span', t('Pictures and files')), el('div.grow'), btn('plus', 'Add pictures', () => this.actions.addPictures())), this.mediaView = el('div.side-view')),
      search: el('div.side-pane', el('div.side-head', el('span', t('Search'))), this.searchView = el('div.side-view')),
    };
    panel.replaceChildren(...Object.values(this.panes));
    this.buildSearch();
    this.pagesView.addEventListener('keydown', e => this.pagesKey(e));
    on('chapter', () => { this.markCurrent(); if (this.tab === 'toc') this.renderToc(); });
    on('shown', () => this.showHits());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), 60); };
    doc?.addEventListener('change', this.onChange);
    this.hits = []; this.hit = -1;
    this.results?.replaceChildren(); this.count && (this.count.textContent = '');
    this.render();
    if (this.query.q && doc) this.search();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (!collapsed) this.render();
    if (this.tab !== 'search' || collapsed) this.viewer.writer.markMatches([]); else this.showHits();
  }

  render() {
    if (!this.doc) return;
    if (this.tab === 'pages') this.renderPages();
    if (this.tab === 'toc') this.renderToc();
    if (this.tab === 'media') this.renderMedia();
  }

  // ─── Pages ─────────────────────────────────────────────────────────────────

  renderPages() {
    const { doc } = this;
    if (this.dragging || this.pagesView.querySelector('input')) return;
    let inPart = false;
    const rows = doc.chapters.map(ch => {
      const k = KINDS[ch.kind] || KINDS.other;
      if (ch.kind === 'part') inPart = true; else if (!k.nest) inPart = false;
      const name = k.special ? t(k.label) : ch.title || t('Untitled');
      const words = k.special ? '' : doc.words(ch).toLocaleString();
      const row = el(`div.pg-row${ch.kind === 'part' ? '.part' : ''}${k.group !== 'main' ? '.minor' : ''}`, { role: 'option', draggable: 'true', title: name, dataset: { id: ch.id }, style: { paddingLeft: inPart && ch.kind !== 'part' ? '24px' : '' } },
        ch.kind === 'cover' ? el('span.pg-cover') : el('span.pg-icon', { html: icon(k.icon, 16) }),
        el('span.pg-name', name), el('span.pg-words', words),
        el('button.icon-btn.xs.pg-more', { 'data-menu-trigger': '', 'aria-label': t('More'), html: icon('more', 15), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); this.actions.pageMenu(ch.id, r.right, r.bottom + 2); } }));
      if (ch.kind === 'cover') coverUrl(doc).then(u => { if (u) row.firstChild.replaceChildren(el('img', { src: u, alt: '' })); });
      row.addEventListener('click', () => { emit('open', { id: ch.id }); this.actions.closeSheets(); });
      row.addEventListener('dblclick', () => (k.special ? ch.kind === 'cover' && this.actions.cover() : this.renameInline(ch.id)));
      row.addEventListener('contextmenu', e => { e.preventDefault(); this.actions.pageMenu(ch.id, e.clientX, e.clientY); });
      row.addEventListener('dragstart', e => { this.dragging = ch.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-page', ch.id); row.classList.add('dragging'); });
      row.addEventListener('dragend', () => { this.dragging = null; row.classList.remove('dragging'); this.dropLine?.remove(); this.renderPages(); });
      row.addEventListener('dragover', e => {
        if (!this.dragging) return;
        e.preventDefault();
        const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        this.dropLine ||= el('div.pg-drop');
        if (after) row.after(this.dropLine); else row.before(this.dropLine);
        this.dropAt = { id: ch.id, after };
      });
      row.addEventListener('drop', e => { e.preventDefault(); this.finishDrag(); });
      return row;
    });
    const top = this.pagesView.scrollTop;
    this.pagesView.replaceChildren(...rows, el('button.pg-add', { onclick: () => this.actions.addPage('chapter') }, el('span', { html: icon('plus', 15) }), t('New chapter')));
    this.pagesView.ondragover = e => { if (this.dragging) e.preventDefault(); };
    this.pagesView.ondrop = e => { if (this.dragging) { e.preventDefault(); this.finishDrag(); } };
    this.pagesView.scrollTop = top;
    this.markCurrent();
  }
  finishDrag() {
    const from = this.dragging, at = this.dropAt;
    this.dropLine?.remove();
    this.dragging = null; this.dropAt = null;
    if (from && at && from !== at.id) this.actions.movePage(from, at.id, at.after);
  }
  markCurrent() {
    for (const r of this.pagesView.querySelectorAll('.pg-row')) { const on_ = r.dataset.id === state.chapterId; r.classList.toggle('on', on_); r.setAttribute('aria-selected', String(on_)); if (on_) r.scrollIntoView({ block: 'nearest' }); }
  }
  renameInline(id) {
    const row = this.pagesView.querySelector(`[data-id="${id}"]`), ch = this.doc.chapter(id);
    if (!row || !ch || KINDS[ch.kind].special) return;
    const input = el('input.input.pg-input', { value: ch.title });
    let done = false;
    const finish = ok => { if (done) return; done = true; const v = input.value.trim(); input.remove(); if (ok && v && v !== ch.title) this.actions.renamePage(id, v); else this.renderPages(); };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    row.draggable = false;
    row.querySelector('.pg-name').replaceChildren(input);
    input.focus(); input.select();
  }
  pagesKey(e) {
    if (e.target.tagName === 'INPUT') return;
    const list = this.doc?.chapters || [], i = list.findIndex(c => c.id === state.chapterId);
    if (e.altKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const to = list[i + (e.key === 'ArrowUp' ? -1 : 1)]; if (to) this.actions.movePage(list[i].id, to.id, e.key === 'ArrowDown'); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const to = list[i + (e.key === 'ArrowUp' ? -1 : 1)]; if (to) emit('open', { id: to.id }); }
    if (e.key === 'F2') { e.preventDefault(); this.renameInline(state.chapterId); }
    if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) { e.preventDefault(); this.actions.deletePage(state.chapterId); }
  }

  // ─── Contents ──────────────────────────────────────────────────────────────

  renderToc() {
    const { doc } = this;
    if (this.tocView.querySelector('.toc-row input')) return;
    const { auto } = doc.toc;
    const items = fixLevels(buildToc(doc));
    const cur = doc.chapter(state.chapterId);
    const setItems = (label, fn) => doc.change(label, d => { d.freezeToc(); fn(d.toc.items); d.toc.items = fixLevels(d.toc.items); });
    const rows = items.map((it, i) => {
      const broken = it.path && !it.chapterId;
      const row = el(`div.toc-row${it.path === cur?.path ? '.near' : ''}${broken ? '.broken' : ''}`, { style: { paddingLeft: `${10 + it.level * 16}px` }, title: it.label, dataset: { i } }, el('span.toc-label', it.label || t('(no text)')));
      row.addEventListener('click', e => { if (e.target.closest('button')) return; if (it.chapterId) { emit('open', { id: it.chapterId, frag: it.frag }); this.actions.closeSheets(); } });
      if (!auto) {
        row.addEventListener('dblclick', async () => { const v = await promptDialog('Edit entry', 'Text in the contents', it.label); if (v != null) setItems('Edit contents', l => { l[i].label = v.trim(); }); });
        const b = (ic, tip, fn, off) => el('button.icon-btn.xs', { 'data-tip': tip, 'aria-label': t(tip), disabled: !!off, html: icon(ic, 14), onclick: () => setItems('Edit contents', fn) });
        row.append(el('span.toc-tools',
          b('outdent', 'Move out a level', l => { l[i].level--; }, it.level === 0), b('indent', 'Move in a level', l => { l[i].level++; }, i === 0 || it.level > items[i - 1].level),
          b('arrowUp', 'Move up', l => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; }, i === 0), b('arrowDown', 'Move down', l => { [l[i + 1], l[i]] = [l[i], l[i + 1]]; }, i === items.length - 1),
          b('close', 'Remove entry', l => { l.splice(i, 1); })));
      }
      return row;
    });
    const depth = selectEl([[1, 'Chapters only'], [2, 'Chapters and headings'], [3, 'Chapters, headings and subheadings']], doc.toc.depth, v => doc.change('Contents depth', d => { d.toc.depth = +v; }));
    depth.setAttribute('aria-label', t('Contents depth'));
    this.tocView.replaceChildren(
      el('div.toc-top',
        checkboxEl('Build automatically from the headings', auto, v => doc.change(v ? 'Automatic contents' : 'Edit contents by hand', d => { if (v) d.toc = { ...d.toc, auto: true, items: [] }; else d.freezeToc(); })),
        auto ? depth : null),
      rows.length ? el('div.toc-list', ...rows) : el('div.empty-note', el('div', { html: icon('list', 28) }), el('p', t('No entries yet. Give your chapters headings and they appear here.'))),
      el('div.toc-foot',
        auto ? el('p.field-hint', t('Untick the box to change the text, order or levels by hand.')) : el('button.btn.sm', { disabled: !cur || ['cover', 'toc'].includes(cur.kind), onclick: () => setItems('Edit contents', l => { let at = l.map(x => x.path).lastIndexOf(cur.path) + 1; if (!at) { const later = doc.chapters.slice(doc.chapters.indexOf(cur) + 1).map(c => c.path); at = l.findIndex(x => later.includes(x.path)); if (at < 0) at = l.length; } l.splice(at, 0, { label: cur.title || t('Untitled'), path: cur.path, frag: '', level: l[at - 1]?.level || 0 }); }) }, t('Add the current page')),
        doc.chapters.some(c => c.kind === 'toc') ? null : el('button.btn.sm', { onclick: () => this.actions.addPage('toc') }, t('Show the contents as a page in the book'))));
  }

  // ─── Pictures and files ────────────────────────────────────────────────────

  renderMedia() {
    const { doc } = this;
    const pics = doc.images, others = [...doc.resources.values()].filter(r => !isImageMime(r.mime));
    const cards = pics.map(r => {
      const used = doc.usage(r.path).length;
      const c = el(`button.md-card${used ? '' : '.unused'}`, { title: basename(r.path), dataset: { path: r.path }, draggable: 'false' }, el('span.md-thumb', el('img', { src: doc.urlFor(r.path), alt: '', loading: 'lazy' })), el('span.md-name', basename(r.path)), el('span.md-meta', `${formatBytes(r.data.length)}${used ? '' : ` · ${t('not used')}`}`));
      const menu = (x, y) => showMenu([
        { label: 'Insert at the cursor', icon: 'plus', action: () => this.actions.insertPicture(r.path), disabled: !this.viewer.writer.editable || state.mode !== 'write' },
        { label: 'Use as cover', icon: 'image', action: () => this.actions.useAsCover(r.path) },
        '-',
        { label: 'Replace…', icon: 'open', action: () => this.actions.replacePicture(r.path) },
        { label: 'Save picture…', icon: 'download', action: () => this.actions.saveResource(r.path) },
        '-',
        { label: 'Delete', icon: 'trash', action: () => this.actions.deleteResource(r.path) },
      ], x, y);
      c.addEventListener('click', e => menu(e.clientX || c.getBoundingClientRect().left + 20, e.clientY || c.getBoundingClientRect().top + 20));
      c.setAttribute('data-menu-trigger', '');
      c.addEventListener('contextmenu', e => { e.preventDefault(); menu(e.clientX, e.clientY); });
      return c;
    });
    this.mediaView.replaceChildren(
      pics.length ? el('div.md-grid', ...cards) : el('div.empty-note', el('div', { html: icon('images', 28) }), el('p', t('No pictures yet.')), el('button.btn.sm', { onclick: () => this.actions.addPictures() }, t('Add pictures…'))),
      others.length ? el('div.md-files', el('div.c-page', t('Other files')), ...others.map(r => {
        const row = el('div.md-file', { title: r.path }, el('span', { html: icon(r.mime === 'text/css' ? 'css' : /font/.test(r.mime) ? 'textT' : 'file', 15) }), el('span.md-name', basename(r.path)), el('span.md-meta', formatBytes(r.data.length)));
        row.addEventListener('contextmenu', e => { e.preventDefault(); showMenu([{ label: 'Save file…', icon: 'download', action: () => this.actions.saveResource(r.path) }, { label: 'Delete', icon: 'trash', action: () => this.actions.deleteResource(r.path) }], e.clientX, e.clientY); });
        return row;
      })) : null);
  }

  // ─── Search ────────────────────────────────────────────────────────────────

  buildSearch() {
    const { query } = this;
    this.qIn = el('input.input', { type: 'search', placeholder: t('Find in the whole book'), name: 'q' });
    this.rIn = el('input.input', { type: 'text', placeholder: t('Replace with'), name: 'r' });
    const later = () => { clearTimeout(this.sTimer); this.sTimer = setTimeout(() => this.search(), 220); };
    this.qIn.addEventListener('input', () => { query.q = this.qIn.value; later(); });
    this.rIn.addEventListener('input', () => { query.r = this.rIn.value; });
    this.qIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (this.hits.length) this.goHit(this.hit + (e.shiftKey ? -1 : 1)); else this.search(true); } });
    this.rIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.replaceOne(); } });
    const chip = (key, label) => { const b = el('button.chip', { 'aria-pressed': 'false' }, t(label)); b.addEventListener('click', () => { query[key] = !query[key]; b.setAttribute('aria-pressed', String(query[key])); this.search(); }); return b; };
    this.count = el('span.search-count');
    this.results = el('div.search-results');
    this.searchView.replaceChildren(
      el('div.search-box', this.qIn, this.rIn),
      el('div.search-opts', chip('matchCase', 'Match case'), chip('wholeWord', 'Whole words')),
      el('div.search-actions', el('button.btn.sm', { onclick: () => this.replaceOne() }, t('Replace')), el('button.btn.sm', { onclick: () => this.replaceAll(), id: 'replaceAll' }, t('Replace all'))),
      el('div.search-nav', { style: { padding: '0 10px' } }, this.count, el('button.icon-btn.sm', { 'data-tip': 'Previous match', html: icon('chevronUp', 16), onclick: () => this.goHit(this.hit - 1) }), el('button.icon-btn.sm', { 'data-tip': 'Next match', html: icon('chevronDown', 16), onclick: () => this.goHit(this.hit + 1) })),
      this.results);
  }
  focusSearch(text = '') {
    this.show('search');
    if (document.body.classList.contains('mobile')) document.body.classList.add('side-open');
    if (text && text.length < 100 && !text.includes('\n')) { this.qIn.value = text; this.query.q = text; this.search(); }
    setTimeout(() => { this.qIn.focus(); this.qIn.select(); }, 50);
  }
  search(jump = false) {
    clearTimeout(this.sTimer);
    if (!this.doc) return;
    this.viewer.flush();
    this.hits = searchBook(this.doc, this.query.q, this.query);
    this.hit = -1;
    this.renderHits();
    this.showHits();
    if (jump && this.hits.length) this.goHit(0);
  }
  renderHits() {
    const n = this.hits.length;
    this.count.textContent = !this.query.q ? '' : n ? t('{n} matches', { n: n >= 2000 ? '2000+' : n }) : t('No matches');
    const out = [];
    let last = null;
    this.hits.slice(0, 400).forEach((h, i) => {
      if (h.chapterId !== last) { last = h.chapterId; out.push(el('div.c-page', this.doc.chapter(h.chapterId)?.title || '')); }
      const a = Math.max(0, h.start - 28);
      const s = el('div.s-item', { dataset: { hit: i } }, `${a ? '…' : ''}${h.text.slice(a, h.start)}`, el('mark', h.text.slice(h.start, h.end)), h.text.slice(h.end, h.end + 60));
      s.addEventListener('click', () => { this.goHit(i); this.actions.closeSheets(); });
      out.push(s);
    });
    this.results.replaceChildren(...out);
  }
  showHits() {
    if (this.tab !== 'search' || state.mode !== 'write') return;
    this.viewer.writer.markMatches(this.hits.filter(h => h.chapterId === state.chapterId), this.hits[this.hit]?.chapterId === state.chapterId ? this.hits[this.hit] : null);
  }
  async goHit(i) {
    const n = this.hits.length;
    if (!n) return;
    this.hit = (i + n) % n;
    const h = this.hits[this.hit];
    if (state.mode !== 'write') await this.actions.mode('write');
    emit('open', { id: h.chapterId, match: h });
    await this.viewer.job;
    this.showHits();
    this.results.querySelectorAll('.s-item').forEach(s => s.classList.toggle('on', +s.dataset.hit === this.hit));
    this.results.querySelector('.s-item.on')?.scrollIntoView({ block: 'nearest' });
  }
  async replaceOne() {
    if (!this.hits.length) return;
    if (this.hit < 0) { await this.goHit(0); return; }
    const h = this.hits[this.hit], at = this.hit;
    const re = pattern(this.query.q, this.query);
    this.doc.change('Replace', d => { d.setHtml(h.chapterId, replaceInHtml(d.chapter(h.chapterId).html, re, this.query.r, m => m.block === h.block && m.start === h.start).html); });
    await this.viewer.job;
    this.search();
    if (this.hits.length) this.goHit(Math.min(at, this.hits.length - 1));
  }
  replaceAll() {
    if (!this.query.q || !this.doc) return;
    this.viewer.flush();
    const re = pattern(this.query.q, this.query);
    let n = 0;
    this.doc.change('Replace all', d => {
      for (const c of d.chapters) {
        if (['cover', 'toc'].includes(c.kind)) continue;
        const res = replaceInHtml(c.html, re, this.query.r);
        if (res.count) { n += res.count; d.setHtml(c.id, res.html); }
      }
    });
    this.search();
    toast(n ? t('Replaced: {n}', { n }) : t('No matches'), { kind: n ? 'success' : 'info', action: n ? { label: t('Undo'), run: () => emit('undo') } : undefined });
  }
}
