// sidebar.js
// Left panel: Outline (headings), Review (comments and tracked changes) and Search.

import { on, prefs } from './store.js';
import { el, toast, checkboxEl, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { headings } from './toc.js';
import { find, paint, rangeOf } from './search.js';
import { paraText, textLen } from './model.js';

const TABS = [['outline', 'toc', 'Outline'], ['review', 'comment', 'Comments and changes'], ['search', 'search', 'Search']];
const when = d => { const x = new Date(d); return d && !Number.isNaN(+x) ? x.toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' }) : ''; };

export class Sidebar {
  constructor({ rail, panel, editor, actions }) {
    Object.assign(this, { rail, panel, ed: editor, actions });
    this.doc = null;
    this.tab = prefs('sideTab') || 'outline';
    if (!TABS.some(x => x[0] === this.tab)) this.tab = 'outline';
    this.query = { q: '', r: '', matchCase: false, wholeWord: false };
    this.hits = []; this.hit = -1;
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    const btn = (ic, tip, fn, extra = {}) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 17), onclick: fn, ...extra });
    this.panes = {
      outline: el('div.side-pane', el('div.side-head', el('span', t('Outline'))), this.outView = el('div.side-view')),
      review: el('div.side-pane', el('div.side-head', el('span', t('Review')), el('div.grow'), btn('commentAdd', 'Add comment', () => actions.comment()), btn('more', 'More', e => this.reviewMenu(e.currentTarget), { 'data-menu-trigger': '' })), this.revView = el('div.side-view')),
      search: el('div.side-pane', el('div.side-head', el('span', t('Search'))), this.searchView = el('div.side-view')),
    };
    panel.replaceChildren(...Object.values(this.panes));
    this.buildSearch();
    on('layout', () => this.later());
    on('selection', () => this.markCurrent());
    on('comment', id => { this.current = id; if (this.tab === 'review' && this.open) this.focusComment(id); });
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }
  get open() { return !document.body.classList.contains('side-collapsed') || document.body.classList.contains('side-open'); }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.later();
    doc?.addEventListener('change', this.onChange);
    this.hits = []; this.hit = -1; paint([]);
    this.results?.replaceChildren(); if (this.count) this.count.textContent = '';
    this.sig = null;
    this.render();
    if (this.query.q && doc) setTimeout(() => this.search());
  }
  later() { if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; this.render(); }, 180); }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    this.sig = null;
    if (!collapsed) this.render();
    if (this.tab !== 'search' || collapsed) paint([]); else if (this.doc) this.search(false);
  }
  render() {
    if (!this.doc || !this.open) return;
    if (this.tab === 'outline') this.renderOutline();
    if (this.tab === 'review') this.renderReview();
    if (this.tab === 'search' && this.query.q && !this.panel.contains(document.activeElement)) this.search(false);
  }

  // ─── Outline ───────────────────────────────────────────────────────────────

  renderOutline() {
    const list = this.heads = headings(this.ed), sig = list.map(h => `${h.level}${h.mark}${h.text}`).join('\n');
    if (sig !== this.sig || !this.outView.childElementCount) {
      this.sig = sig;
      this.outView.replaceChildren(list.length ? el('div.ol-list', ...list.map((h, i) => el(`button.ol-row.l${h.level}`, { title: h.text, onclick: () => { const x = this.heads[i]; this.actions.closeSheets(); this.ed.select({ p: x.p, o: 0 }); this.ed.show(x.p); } }, `${h.mark ? `${h.mark} ` : ''}${h.text}`)))
        : el('p.side-empty', t('Headings show up here. Give a line the style "Heading 1" to start a chapter.')));
    }
    this.markCurrent();
  }
  markCurrent() {
    if (this.tab !== 'outline' || !this.heads?.length || !this.open) return;
    const p = this.ed.lastSel?.a.p;
    let on = -1;
    if (p?.isConnected && this.ed.flow.contains(p)) this.heads.forEach((h, i) => { if (h.p === p || h.p.compareDocumentPosition(p) & 4) on = i; });
    [...(this.outView.firstElementChild?.children || [])].forEach((n, i) => n.classList.toggle('on', i === on));
  }

  // ─── Comments and tracked changes ──────────────────────────────────────────

  reviewMenu(anchor) {
    const r = anchor.getBoundingClientRect(), { doc, ed } = this;
    if (!doc) return;
    const none = () => !ed.changes().length;
    showMenu([
      { label: 'Track changes', checked: doc.track, action: () => this.actions.track() },
      '-',
      { label: 'Accept all changes', disabled: none, action: () => ed.resolveChanges(ed.changes(), true) },
      { label: 'Reject all changes', disabled: none, action: () => ed.resolveChanges(ed.changes(), false) },
      { label: 'Delete all comments', disabled: () => !Object.keys(doc.comments).length, action: () => this.actions.deleteComments() },
      '-',
      { label: 'Your name…', action: () => this.actions.askName(true) },
    ], r.left, r.bottom + 4);
  }
  renderReview() {
    const { doc, ed } = this;
    if (this.revView.querySelector('textarea')) return;
    const items = [], seen = new Set();
    for (const n of ed.flow.querySelectorAll('[data-cm]')) for (const id of n.dataset.cm.split(',')) if (doc.comments[id] && !doc.comments[id].parent && !seen.has(id)) { seen.add(id); items.push({ type: 'cm', id, n }); }
    for (const c of ed.changes()) items.push({ type: 'ch', c, n: c.nodes[0] });
    items.sort((a, b) => (a.n === b.n ? 0 : a.n.compareDocumentPosition(b.n) & 4 ? -1 : 1));
    for (const id of Object.keys(doc.comments)) if (!seen.has(id) && !doc.comments[id].parent) items.push({ type: 'cm', id, n: null });
    const sig = JSON.stringify([items.map(i => (i.type === 'cm' ? i.id : [i.c.kind, i.c.author, i.c.text])), doc.comments]);
    this.changeList = items.filter(i => i.type === 'ch').map(i => i.c);
    if (sig === this.sig && this.revView.childElementCount) { this.revItems = items; return; }
    this.sig = sig; this.revItems = items;
    if (!items.length) { this.revView.replaceChildren(el('p.side-empty', t('No comments or tracked changes. Select text and click the plus to comment on it.'))); return; }
    this.revView.replaceChildren(el('div.cm-list', ...items.map((it, i) => (it.type === 'cm' ? this.commentCard(it.id, i) : this.changeCard(it.c, i)))));
    this.focusComment(this.current, false);
  }
  quote(id) { let s = ''; for (const n of this.ed.flow.querySelectorAll('[data-cm]')) if (n.dataset.cm.split(',').includes(id)) s += n.textContent; return s.trim().slice(0, 160); }
  commentCard(id, i) {
    const { doc, ed } = this, c = doc.comments[id], q = this.quote(id), kids = Object.entries(doc.comments).filter(([, x]) => x.parent === id);
    const head = x => el('div.cm-head', el('strong', x.author || t('Unknown')), el('span', when(x.date)));
    const card = el(`div.cm-card${c.done ? '.done' : ''}`, { dataset: { id }, onclick: e => { if (e.target.closest('button, textarea')) return; this.jump(i); this.focusComment(id, false); } },
      head(c), q ? el('div.cm-quote', q) : null, el('div.cm-text', c.text),
      ...kids.map(([k, x]) => el('div.cm-reply', { dataset: { id: k } }, head(x), el('div.cm-text', x.text))),
      el('div.cm-foot',
        el('button.link-btn', { onclick: () => this.write(card, '', text => ed.reply(id, text), 'Reply') }, t('Reply')),
        el('button.link-btn', { onclick: () => this.write(card, c.text, text => ed.editComment(id, { text }), 'Save') }, t('Edit')),
        el('button.link-btn', { onclick: () => ed.editComment(id, { done: c.done ? undefined : true }, 'Resolve comment') }, t(c.done ? 'Reopen' : 'Resolve')),
        el('button.link-btn', { onclick: () => ed.deleteComment(id) }, t('Delete'))));
    return card;
  }
  write(card, value, save, label) {
    const area = el('textarea.input', { rows: 3, value }), end = () => { box.remove(); this.sig = null; this.renderReview(); };
    area.value = value;
    const ok = () => { const v = area.value.trim(); box.remove(); this.sig = null; if (v) this.actions.withName(() => save(v)); this.renderReview(); };
    const box = el('div.cm-reply', area, el('div.cm-foot', el('button.btn.sm.primary', { onclick: ok }, t(label)), el('button.btn.sm', { onclick: end }, t('Cancel'))));
    area.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); end(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ok(); });
    card.querySelector('.cm-foot').hidden = true; card.append(box); area.focus();
  }
  changeCard(c, i) {
    const { ed } = this, cur = () => this.revItems[i].c;
    return el('div.cm-card', { onclick: e => { if (!e.target.closest('button')) this.jump(i); } },
      el('div.cm-head', el('strong', c.author || t('Unknown')), el(`span.cm-badge.${c.kind}`, t(c.kind === 'ins' ? 'Added' : 'Deleted')), el('span', when(c.date))),
      el('div.cm-text', c.text.length > 200 ? `${c.text.slice(0, 200)}…` : c.text),
      el('div.cm-foot', el('button.link-btn', { onclick: () => ed.resolveChanges([cur()], true) }, t('Accept')), el('button.link-btn', { onclick: () => ed.resolveChanges([cur()], false) }, t('Reject'))));
  }
  jump(i) { const n = this.revItems[i]?.n; if (!n?.isConnected) return; const pos = this.ed.posBefore(n); this.ed.select(pos); this.ed.show(n); }
  focusComment(id, scroll = true) {
    for (const n of this.ed.flow.querySelectorAll('.cm-on')) n.classList.remove('cm-on');
    for (const c of this.revView.querySelectorAll('.cm-card')) { const on = !!id && c.dataset.id === id; c.classList.toggle('on', on); if (on && scroll) c.scrollIntoView({ block: 'nearest' }); }
    if (id) for (const n of this.ed.flow.querySelectorAll('[data-cm]')) if (n.dataset.cm.split(',').includes(id)) n.classList.add('cm-on');
  }

  // ─── Search ────────────────────────────────────────────────────────────────

  buildSearch() {
    const q = this.query, input = (ph, k) => { const n = el('input.input', { type: 'search', placeholder: t(ph), 'aria-label': t(ph) }); n.addEventListener('input', () => { q[k] = n.value; if (k === 'q') { clearTimeout(this.sTimer); this.sTimer = setTimeout(() => this.search(), 120); } }); return n; };
    this.qInput = input('Find', 'q'); this.rInput = input('Replace with', 'r');
    this.qInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); } });
    this.rInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.replace(); } });
    this.count = el('div.fr-count'); this.results = el('div.fr-hits');
    const opt = (label, k) => checkboxEl(label, q[k], v => { q[k] = v; this.search(); });
    this.searchView.replaceChildren(el('div.fr-box', this.qInput, this.rInput, opt('Match case', 'matchCase'), opt('Whole words', 'wholeWord'),
      el('div.row', el('button.btn.sm', { onclick: () => this.step(-1), 'aria-label': t('Previous hit'), html: icon('chevronUp', 15) }), el('button.btn.sm', { onclick: () => this.step(1), 'aria-label': t('Next hit'), html: icon('chevronDown', 15) }), el('button.btn.sm', { onclick: () => this.replace() }, t('Replace')), el('button.btn.sm', { onclick: () => this.replaceAll() }, t('Replace all'))), this.count), this.results);
  }
  focusSearch(text = '') { this.actions.side('search'); if (text && !/\n/.test(text) && text.length < 100) { this.qInput.value = this.query.q = text; } this.qInput.focus(); this.qInput.select(); this.search(); }
  search(jump = true) {
    if (!this.doc) return;
    const at = this.hits[this.hit]?.a;
    this.hits = find(this.ed, this.query);
    this.hit = this.hits.length ? Math.max(0, at ? this.hits.findIndex(h => h.a.p === at.p && h.a.o >= at.o) : 0) : -1;
    this.count.textContent = !this.query.q ? '' : this.hits.length ? t('{n} hits', { n: this.hits.length }) : t('Nothing found');
    this.results.replaceChildren(...this.hits.slice(0, 200).map((h, i) => el('button.fr-hit', { onclick: () => this.go(i) }, h.before, el('mark', h.text), h.after)));
    this.showHits();
    if (jump && this.hit >= 0) this.go(this.hit, false);
  }
  showHits() { if (this.tab === 'search' && this.open) paint(this.hits, this.hit); [...this.results.children].forEach((n, i) => n.classList.toggle('on', i === this.hit)); }
  go(i, close = true) {
    this.hit = i; this.showHits();
    const h = this.hits[i], r = h?.a.p.isConnected && rangeOf(h);
    if (!r) return;
    this.ed.lastSel = { a: h.a, b: h.b, collapsed: false, root: this.ed.flow };
    this.ed.reveal(r.getBoundingClientRect(), 140);
    this.results.children[i]?.scrollIntoView({ block: 'nearest' });
    if (close) this.actions.closeSheets();
  }
  step(d) { if (!this.hits.length) { this.search(); return; } this.go((this.hit + d + this.hits.length) % this.hits.length, false); }
  replace() {
    const h = this.hits[this.hit];
    if (!h?.a.p.isConnected) { this.search(); return; }
    this.ed.edit('Replace', () => { this.ed.replaceRange(h.a, h.b, this.query.r); }, { focus: false, reveal: false });
    const i = this.hit; this.hits = []; this.hit = -1; this.search(false);
    if (this.hits.length) this.go(Math.min(i, this.hits.length - 1), false);
  }
  replaceAll() {
    const all = find(this.ed, this.query, 1e5);
    if (!all.length) { toast(t('Nothing found')); return; }
    this.ed.edit('Replace all', () => { for (const h of all.reverse()) this.ed.replaceRange(h.a, h.b, this.query.r); }, { focus: false, reveal: false });
    this.hits = []; this.hit = -1; this.search(false);
    toast(t('{n} replaced', { n: all.length }), { kind: 'success' });
  }
}
void paraText; void textLen;
