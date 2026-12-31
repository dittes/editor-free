// sidebar.js
// Left sidebar: file structure & bookmarks, search & replace with a result
// list, checksums, and the list of differences while comparing two files.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, toast, selectEl, checkboxEl, showMenu, promptDialog } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { hex2, toHexString, buildPattern, parseHex, encodeText } from './ops.js';
import { runWorker, structure } from './lib.js';
import { uid } from './doc.js';

export const SEARCH_KINDS = [['hex', 'Hex bytes'], ['utf-8', 'Text (UTF-8)'], ['ascii', 'Text (ASCII)'], ['utf-16le', 'Text (UTF-16 LE)'], ['utf-16be', 'Text (UTF-16 BE)']];
export const BOOKMARK_COLORS = ['#f59f00', '#2f9e44', '#1c7ed6', '#e03131', '#7048e8', '#d6336c'];
const MAX_LIST = 2000;

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('hexstudio.sidetab') || 'structure';
    if (this.tab === 'diff') this.tab = 'structure';
    this.doc = null;
    this.search = { results: [], index: -1, truncated: false, busy: null };

    const tabs = [
      ['structure', 'tree', 'Structure & bookmarks'],
      ['search', 'search', 'Search'],
      ['checksums', 'hash', 'Checksums'],
      ['diff', 'compare', 'Differences'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = {
      structure: el('div.side-view.structure-view'),
      search: el('div.side-view.search-view'),
      checksums: el('div.side-view.checksum-view'),
      diff: el('div.side-view.diff-view'),
    };
    this.headers = {
      structure: this.header('Structure & bookmarks', [['bookmarkAdd', 'Add bookmark', () => this.addBookmark()]]),
      search: this.header('Search'),
      checksums: this.header('Checksums'),
      diff: this.header('Differences', [['close', 'Stop comparing', () => this.actions.endCompare()]]),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    this.buildSearch();
    this.buildChecksums();
    on('compare', () => { this.renderDiff(); this.rail.querySelector('[data-tab="diff"]').hidden = !this.viewer.compare; if (!this.viewer.compare && this.tab === 'diff') this.show('structure'); });
    this.rail.querySelector('[data-tab="diff"]').hidden = true;
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 16), onclick: fn })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    if (tab !== 'diff') localStorage.setItem('hexstudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    if (tab === 'structure') this.renderStructure();
    if (tab === 'diff') this.renderDiff();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.structureFor = null;
    this.onChange = e => {
      if (e.detail?.reason === 'edit' && this.search.results.length && e.detail.label !== 'Replace all') this.clearResults(t('The file changed. Search again to update the results.'));
      this.renderBookmarks();
      if (this.tab === 'structure' && e.detail?.reason !== 'edit') this.renderStructure();
      this.structureStale = true;
    };
    doc?.addEventListener('change', this.onChange);
    this.clearResults();
    this.hashOut?.replaceChildren();
    if (this.tab === 'structure' || !this.tab) this.renderStructure();
    this.renderBookmarks();
  }

  // ─── Structure & bookmarks ──────────────────────────────────────────────────

  async renderStructure() {
    const doc = this.doc;
    const v = this.views.structure;
    if (!doc) { v.replaceChildren(); return; }
    if (this.structureFor === doc && !this.structureStale && v.childElementCount) return;
    this.structureFor = doc; this.structureStale = false;
    const S = await structure();
    const id = await S.identify(doc);
    doc.formatName = id.name;
    const nodes = await S.parse(doc, id.kind);
    const labels = new Set(S.LABELS);
    const name = n => (labels.has(n) ? t(n) : n);
    let count = 0;
    const tree = list => el('ul.tree', ...list.map(n => {
      if (count++ > MAX_LIST) return null;
      const kids = n.children?.length ? tree(n.children) : null;
      const li = el('li', el('div.tree-row', { title: `${name(n.name)} · 0x${n.start.toString(16).toUpperCase()}–0x${(n.end - 1).toString(16).toUpperCase()}` },
        el('span.twisty', kids ? { html: icon('chevronRight', 12) } : null),
        el('span.tree-label', name(n.name)),
        n.value ? el('span.tree-val', n.value) : null,
        el('span.tree-off', `${(n.end - n.start).toLocaleString()} B`)), kids);
      li.firstChild.addEventListener('click', e => {
        if (e.target.closest('.twisty') && kids) { li.classList.toggle('open'); return; }
        v.querySelectorAll('.tree-row.on').forEach(r => r.classList.remove('on'));
        li.firstChild.classList.add('on');
        this.viewer.reveal(n.start, Math.min(doc.size, n.end));
      });
      li.firstChild.addEventListener('dblclick', () => kids && li.classList.toggle('open'));
      return li;
    }));
    this.bmList = el('div.bm-list');
    v.replaceChildren(...[
      el('div.fmt-card', el('span.fmt-icon', { html: icon(id.kind ? 'fileBin' : 'file', 20) }), el('div', el('strong', t(id.name)), el('span', `${doc.size.toLocaleString()} ${t('bytes')}`))),
      nodes.length ? el('div.side-sub', t('Structure')) : null,
      nodes.length ? tree(nodes) : el('p.empty-note.small', t(id.kind ? 'No structure could be read from this file.' : 'Hex Studio shows the structure of PNG, JPEG, GIF, BMP, ICO, PDF, ZIP, ELF, EXE, WebAssembly, SQLite, fonts, MP4, MIDI, FLAC, WAV/AVI/WebP and Gzip files.')),
      el('div.side-sub', el('span', t('Bookmarks')), el('div.grow'), el('button.link-btn', { onclick: () => this.addBookmark() }, t('Add'))),
      this.bmList,
    ].filter(Boolean));
    this.renderBookmarks();
  }

  renderBookmarks() {
    const doc = this.doc, list = this.bmList;
    if (!list) return;
    if (!doc?.bookmarks.length) {
      list.replaceChildren(el('p.empty-note.small', t('Select bytes and press {key} to bookmark them.', { key: 'Mod+B'.replace('Mod', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : t('Ctrl')) })));
      return;
    }
    list.replaceChildren(...doc.bookmarks.map(b => {
      const item = el('div.bm-item', { tabindex: 0 },
        el('span.bm-dot', { style: { background: b.color } }),
        el('div.bm-body', el('div.bm-name', b.name), el('div.bm-range', `0x${b.start.toString(16).toUpperCase()} · ${(b.end - b.start).toLocaleString()} B`)),
        el('button.icon-btn.xs.bm-more', { 'data-tip': 'More', html: icon('more', 14), onclick: e => { e.stopPropagation(); this.bookmarkMenu(b, e.currentTarget); } }));
      item.addEventListener('click', () => this.viewer.reveal(b.start, b.end));
      item.addEventListener('dblclick', () => this.renameBookmark(b));
      item.addEventListener('contextmenu', e => { e.preventDefault(); this.bookmarkMenu(b, null, e.clientX, e.clientY); });
      return item;
    }));
  }

  bookmarkMenu(b, anchor, x, y) {
    const doc = this.doc;
    if (anchor) { const r = anchor.getBoundingClientRect(); x = r.left; y = r.bottom + 2; }
    showMenu([
      { label: 'Go to bookmark', icon: 'goto', action: () => this.viewer.reveal(b.start, b.end) },
      { label: 'Rename…', icon: 'editText', action: () => this.renameBookmark(b) },
      { label: 'Colour', icon: 'palette', submenu: BOOKMARK_COLORS.map(c => ({ label: c, raw: true, checked: b.color === c, action: () => doc.change('Bookmark colour', () => { doc.bookmarks.find(x => x.id === b.id).color = c; }) })) },
      '-',
      { label: 'Delete bookmark', icon: 'trash', action: () => doc.change('Delete bookmark', () => { doc.bookmarks = doc.bookmarks.filter(x => x.id !== b.id); }) },
    ], x, y);
  }

  async renameBookmark(b) {
    const name = await promptDialog('Rename bookmark', 'Name', b.name);
    if (name === null || !name.trim()) return;
    this.doc.change('Rename bookmark', () => { this.doc.bookmarks.find(x => x.id === b.id).name = name.trim(); });
  }

  addBookmark() {
    const doc = this.doc;
    if (!doc || !doc.size) return;
    const r = doc.range();
    const color = BOOKMARK_COLORS[doc.bookmarks.length % BOOKMARK_COLORS.length];
    const bm = { id: uid('m'), start: r.start, end: r.end, name: t('Bookmark {n}', { n: doc.bookmarks.length + 1 }), color };
    doc.change('Add bookmark', () => { doc.bookmarks.push(bm); doc.bookmarks.sort((a, b) => a.start - b.start); });
    if (this.tab !== 'structure') this.show('structure');
    toast(t('Bookmark added'), { kind: 'success', timeout: 1600 });
  }

  // ─── Search & replace ───────────────────────────────────────────────────────

  buildSearch() {
    const o = state.opts.find;
    this.q = el('input.input', { type: 'search', placeholder: t('Find…'), spellcheck: false, autocomplete: 'off', 'aria-label': t('Find') });
    this.r = el('input.input', { type: 'text', placeholder: t('Replace with…'), spellcheck: false, autocomplete: 'off', 'aria-label': t('Replace with'), value: o.replace || '' });
    this.kind = selectEl(SEARCH_KINDS, o.kind, v => { o.kind = v; saveToolOpts(); this.updateSearchHints(); });
    this.kind.setAttribute('aria-label', t('Search type'));
    this.caseBox = checkboxEl('Match case', o.matchCase, v => { o.matchCase = v; saveToolOpts(); });
    this.hint = el('div.field-hint');
    this.count = el('span.search-count');
    this.resultList = el('div.search-results');
    this.q.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.shiftKey ? this.step(-1) : this.findAll(true); }
      if (e.key === 'Escape') { e.preventDefault(); this.viewer.refocus(); }
    });
    this.q.addEventListener('input', () => { this.q.classList.remove('bad'); this.searchFor = null; });
    this.r.addEventListener('input', () => { o.replace = this.r.value; saveToolOpts(); });
    this.r.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.replaceOne(); } });
    this.views.search.append(el('div.search-box',
      this.q,
      el('div.row', this.kind, this.caseBox),
      this.hint,
      el('div.search-actions',
        el('button.btn.sm', { 'data-tip': 'Previous match', 'data-key': 'Shift+F3', html: icon('chevronUp', 14), onclick: () => this.step(-1) }),
        el('button.btn.sm', { 'data-tip': 'Next match', 'data-key': 'F3', html: icon('chevronDown', 14), onclick: () => this.step(1) }),
        el('div.grow'),
        el('button.btn.sm.primary', { onclick: () => this.findAll(true) }, t('Find all'))),
      el('div.side-sub', t('Replace')),
      this.r,
      el('div.search-actions', el('div.grow'),
        el('button.btn.sm', { onclick: () => this.replaceOne() }, t('Replace')),
        el('button.btn.sm', { onclick: () => this.replaceAll() }, t('Replace all'))),
      el('div.search-nav', this.count)),
    this.resultList);
    this.updateSearchHints();
  }

  updateSearchHints() {
    const k = state.opts.find.kind;
    this.hint.textContent = k === 'hex' ? t('Hex bytes like 4D 5A 90 00. Use ?? for any byte.') : t('Text is searched as {enc} bytes.', { enc: SEARCH_KINDS.find(x => x[0] === k)[1].replace(/^Text \((.*)\)$/, '$1') });
    this.r.placeholder = k === 'hex' ? t('Replace with hex bytes…') : t('Replace with text…');
    this.caseBox.style.display = k === 'hex' ? 'none' : '';
  }

  focusSearch(prefill, replace = false) {
    if (this.tab !== 'search' || document.body.classList.contains('side-collapsed')) this.show('search');
    if (document.body.classList.contains('mobile')) document.body.classList.add('side-open');
    if (prefill !== undefined) this.q.value = prefill;
    requestAnimationFrame(() => { (replace ? this.r : this.q).focus(); (replace ? this.r : this.q).select(); });
  }

  pattern() {
    const o = state.opts.find;
    const pat = buildPattern(this.q.value, o.kind, { matchCase: o.matchCase });
    if (!pat) { this.q.classList.add('bad'); emit('status', o.kind === 'hex' ? t('Enter hex bytes such as 4D 5A, with ?? as a wildcard.') : t('Enter something to find.')); }
    return pat;
  }

  replacement() {
    const o = state.opts.find;
    if (o.kind === 'hex') {
      if (!this.r.value.trim()) return new Uint8Array(0);
      const b = parseHex(this.r.value);
      if (!b) { this.r.classList.add('bad'); emit('status', t('The replacement must be plain hex bytes (no ??).')); }
      else this.r.classList.remove('bad');
      return b;
    }
    return encodeText(this.r.value, o.kind);
  }

  clearResults(note) {
    this.search = { results: [], index: -1, truncated: false, busy: null };
    if (this.doc) this.doc.searchHits = [];
    this.resultList?.replaceChildren(note ? el('p.empty-note.small', note) : '');
    if (this.count) this.count.textContent = '';
    this.viewer.render();
  }

  async findAll(jump) {
    const doc = this.doc;
    if (!doc) return;
    const pat = this.pattern();
    if (!pat) return;
    this.search.busy?.cancel();
    const job = runWorker('search', { blob: doc.toBlob(), pattern: { bytes: pat.bytes, mask: pat.mask }, max: 100000 }, f => { this.count.textContent = t('Searching… {p}%', { p: Math.round(f * 100) }); });
    this.search.busy = job;
    let res;
    try { res = await job; } catch (err) { if (!err.cancelled) toast(t('Search failed: {msg}', { msg: err.message }), { kind: 'error' }); return; }
    finally { if (this.search.busy === job) this.search.busy = null; }
    const n = pat.bytes.length;
    this.search.results = res.offsets;
    this.search.len = n;
    this.search.truncated = res.truncated;
    this.searchFor = this.q.value + '|' + state.opts.find.kind + '|' + state.opts.find.matchCase;
    doc.searchHits = res.offsets.map(o => ({ start: o, end: o + n }));
    this.renderResults();
    if (!res.offsets.length) { this.count.textContent = t('No matches'); emit('status', t('No matches for "{q}"', { q: this.q.value })); this.viewer.render(); return; }
    this.search.index = -1;
    if (jump) this.step(1);
    this.viewer.render();
  }

  renderResults() {
    const { results, truncated, len } = this.search;
    const doc = this.doc;
    this.count.textContent = truncated ? t('First {n} matches', { n: results.length.toLocaleString() }) : results.length === 1 ? t('1 match') : t('{n} matches', { n: results.length.toLocaleString() });
    const items = results.slice(0, MAX_LIST).map((o, i) => {
      const item = el('div.s-item', { dataset: { i } },
        el('span.s-off', `0x${o.toString(16).toUpperCase().padStart(8, '0')}`),
        el('span.s-hex', '…'));
      item.addEventListener('click', () => { this.search.index = i; this.goTo(i); });
      return item;
    });
    this.resultList.replaceChildren(...items, results.length > MAX_LIST ? el('p.empty-note.small', t('Showing the first {n} results.', { n: MAX_LIST })) : '');
    // Fill in previews lazily
    (async () => {
      for (const item of items.slice(0, 300)) {
        const o = results[+item.dataset.i];
        const b = await doc.read(o, Math.min(len, 8));
        item.lastChild.textContent = toHexString(b) + (len > 8 ? ' …' : '');
      }
    })();
  }

  async step(dir) {
    const doc = this.doc;
    if (!doc) return;
    const key = this.q.value + '|' + state.opts.find.kind + '|' + state.opts.find.matchCase;
    if (!this.search.results.length || this.searchFor !== key) { await this.findAll(false); }
    const res = this.search.results;
    if (!res.length) return;
    // Next match after (or before) the cursor
    let i;
    const cur = doc.cursor;
    if (dir > 0) { i = res.findIndex(o => o > cur || (o === cur && !doc.sel)); if (i < 0) { i = 0; emit('status', t('Search wrapped to the start')); } }
    else { i = res.findLastIndex(o => o < cur); if (i < 0) { i = res.length - 1; emit('status', t('Search wrapped to the end')); } }
    this.search.index = i;
    this.goTo(i);
  }

  goTo(i) {
    const o = this.search.results[i];
    this.viewer.reveal(o, o + this.search.len);
    this.resultList.querySelectorAll('.s-item.on').forEach(n => n.classList.remove('on'));
    const item = this.resultList.querySelector(`.s-item[data-i="${i}"]`);
    item?.classList.add('on');
    item?.scrollIntoView({ block: 'nearest' });
    this.count.textContent = t('{i} of {n}', { i: (i + 1).toLocaleString(), n: this.search.results.length.toLocaleString() });
  }

  async replaceOne() {
    const doc = this.doc;
    if (!doc) return;
    const pat = this.pattern(), rep = this.replacement();
    if (!pat || !rep) return;
    const sel = doc.sel;
    if (sel && sel.end - sel.start === pat.bytes.length) {
      const cur = await doc.read(sel.start, pat.bytes.length);
      if (cur.every((b, i) => (b & pat.mask[i]) === pat.bytes[i])) {
        const at = sel.start;
        doc.change('Replace', () => { doc.splice(at, pat.bytes.length, rep); doc.setCursor(at + rep.length); });
        this.searchFor = null;
      }
    }
    await this.findAll(false);
    if (this.search.results.length) this.step(1);
  }

  async replaceAll() {
    const doc = this.doc;
    if (!doc) return;
    const pat = this.pattern(), rep = this.replacement();
    if (!pat || !rep) return;
    let res;
    const job = runWorker('search', { blob: doc.toBlob(), pattern: { bytes: pat.bytes, mask: pat.mask }, max: 1000000, nonOverlap: true }, f => { this.count.textContent = t('Searching… {p}%', { p: Math.round(f * 100) }); });
    try { res = await job; } catch (err) { toast(t('Search failed: {msg}', { msg: err.message }), { kind: 'error' }); return; }
    if (!res.offsets.length) { this.count.textContent = t('No matches'); emit('status', t('No matches for "{q}"', { q: this.q.value })); return; }
    doc.change('Replace all', () => { doc.replaceMany(res.offsets, pat.bytes.length, rep); doc.setCursor(res.offsets[0]); });
    this.clearResults();
    const n = res.offsets.length;
    this.count.textContent = n === 1 ? t('1 replacement') : t('{n} replacements', { n: n.toLocaleString() });
    toast(n === 1 ? t('1 replacement') : t('{n} replacements', { n: n.toLocaleString() }), { kind: 'success', action: { label: t('Undo'), run: () => this.actions.undo() } });
    this.viewer.ensureVisible(doc.cursor, true);
  }

  // ─── Checksums ──────────────────────────────────────────────────────────────

  buildChecksums() {
    this.hashScope = 'file';
    const scope = el('div.segmented', { role: 'radiogroup' });
    for (const [v, label] of [['file', 'Whole file'], ['selection', 'Selection']]) {
      const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === 'file'), dataset: { v } }, t(label));
      b.addEventListener('click', () => { scope.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b))); this.hashScope = v; });
      scope.append(b);
    }
    this.hashScopeEl = scope;
    this.hashOut = el('div.hash-list');
    this.expect = el('input.input', { type: 'text', placeholder: t('Paste a checksum to verify…'), spellcheck: false, 'aria-label': t('Expected checksum') });
    this.expect.addEventListener('input', () => this.markMatch());
    this.views.checksums.append(el('div.pad.stack',
      scope,
      el('button.btn.primary.block', { onclick: () => this.computeHashes() }, el('span', { html: icon('hash', 16) }), t('Calculate')),
      this.hashOut,
      this.expect,
      el('p.field-hint', t('CRC-32, MD5 and SHA-1/SHA-256 are calculated on this device. MD5 and SHA-1 are fine for checking downloads, not for security.'))));
  }

  async computeHashes(scope) {
    const doc = this.doc;
    if (!doc) return null;
    if (scope) { this.hashScope = scope; this.hashScopeEl.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.v === scope))); }
    if (this.tab !== 'checksums') this.show('checksums');
    const r = this.hashScope === 'selection' ? doc.range() : { start: 0, end: doc.size };
    const label = this.hashScope === 'selection' ? t('{n} bytes from 0x{off}', { n: (r.end - r.start).toLocaleString(), off: r.start.toString(16).toUpperCase() }) : t('Whole file, {n} bytes', { n: doc.size.toLocaleString() });
    const bar = el('div.progress-bar.determinate', el('div.progress-fill'));
    this.hashOut.replaceChildren(el('div.hash-scope', label), bar);
    let res;
    try {
      res = await runWorker('hash', { blob: doc.toBlob(r.start, r.end) }, f => { bar.firstChild.style.width = `${Math.round(f * 100)}%`; });
    } catch (err) { this.hashOut.replaceChildren(el('p.error-text', t('Could not calculate: {msg}', { msg: err.message }))); return null; }
    const rows = [['crc32', 'CRC-32'], ['md5', 'MD5'], ['sha1', 'SHA-1'], ['sha256', 'SHA-256']].map(([k, name]) =>
      el('div.hash-row', { dataset: { algo: k } }, el('div.hash-name', name, el('button.icon-btn.xs', { 'data-tip': 'Copy', html: icon('copy', 13), onclick: () => this.actions.copyText(res[k]) })), el('code.hash-val', res[k])));
    this.hashOut.replaceChildren(el('div.hash-scope', label), ...rows);
    this.lastHashes = res;
    this.markMatch();
    return res;
  }

  markMatch() {
    const v = this.expect.value.trim().toLowerCase().replace(/^0x/, '');
    let any = false;
    this.hashOut.querySelectorAll('.hash-row').forEach(r => {
      const m = v && r.querySelector('.hash-val').textContent === v;
      r.classList.toggle('match', !!m);
      any ||= m;
    });
    this.expect.classList.toggle('ok', !!(v && any));
    this.expect.classList.toggle('bad', !!(v && this.lastHashes && !any));
  }

  // ─── Differences ────────────────────────────────────────────────────────────

  renderDiff() {
    const v = this.views.diff;
    const cmp = this.viewer.compare;
    if (!cmp) { v.replaceChildren(); return; }
    const { a, b } = cmp;
    const d = a.diff;
    if (!d) { v.replaceChildren(el('p.empty-note.small', t('Comparing…'))); return; }
    const summary = d.count === 0 ? t('The files are identical.') : t('{n} bytes differ in {r} ranges.', { n: d.count.toLocaleString(), r: d.ranges.length.toLocaleString() + (d.truncated ? '+' : '') });
    const items = d.ranges.slice(0, MAX_LIST).map((r, i) => {
      const item = el('div.s-item', { dataset: { i } }, el('span.s-off', `0x${r.start.toString(16).toUpperCase().padStart(8, '0')}`), el('span.s-hex', `${(r.end - r.start).toLocaleString()} B`));
      item.addEventListener('click', () => this.actions.gotoDiff(i));
      return item;
    });
    v.replaceChildren(
      el('div.pad.stack',
        el('div.cmp-files', el('div', el('span.cmp-tag.a', 'A'), a.name, el('span.muted', ` · ${a.size.toLocaleString()} B`)), el('div', el('span.cmp-tag.b', 'B'), b.name, el('span.muted', ` · ${b.size.toLocaleString()} B`))),
        el('div.cmp-summary', { className: d.count ? 'cmp-summary' : 'cmp-summary same' }, summary),
        el('div.search-actions',
          el('button.btn.sm', { 'data-tip': 'Previous difference', 'data-key': 'Shift+F7', html: icon('chevronUp', 14), onclick: () => this.actions.nextDiff(-1) }),
          el('button.btn.sm', { 'data-tip': 'Next difference', 'data-key': 'F7', html: icon('chevronDown', 14), onclick: () => this.actions.nextDiff(1) }),
          el('div.grow'),
          el('button.btn.sm', { onclick: () => this.actions.saveDiffReport() }, t('Save report')))),
      el('div.search-results', ...items));
  }

  markDiff(i) {
    this.views.diff.querySelectorAll('.s-item.on').forEach(n => n.classList.remove('on'));
    const item = this.views.diff.querySelector(`.s-item[data-i="${i}"]`);
    item?.classList.add('on');
    item?.scrollIntoView({ block: 'nearest' });
  }
}

export { hex2 };
