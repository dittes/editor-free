// sidebar.js
// Left panel: character groups with search, kerning pairs, and the font check.

import { state, on, emit, prefs, options } from './store.js';
import { el, toast, promptDialog } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { CATEGORIES, STATUS, BLOCKS } from './charsets.js';
import { checkFont } from './ops.js';
import { setPairKerning } from './spacing.js';

const TABS = [['chars', 'grid', 'Characters'], ['kern', 'kerning', 'Kerning'], ['check', 'verified', 'Font check']];
const LEVEL_ICON = { error: 'warn', warn: 'warn', info: 'info' };

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.viewer = viewer; this.actions = actions; this.doc = null;
    this.tab = prefs('sideTab') || 'chars';
    if (!TABS.some(x => x[0] === this.tab)) this.tab = 'chars';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.search = el('input.input', { type: 'search', placeholder: t('Search: ä, U+00E4 or name'), 'aria-label': t('Search characters'), spellcheck: 'false' });
    this.search.addEventListener('input', () => { state.query = this.search.value; if (state.query && state.mode !== 'glyphs') viewer.setMode('glyphs'); emit('filter'); });
    this.search.addEventListener('keydown', e => { if (e.key === 'Enter') { const g = viewer.grid.list[0]; if (g) actions.openGlyph(g.id); } if (e.key === 'Escape') { this.search.value = ''; state.query = ''; emit('filter'); } });
    this.panes = {
      chars: el('div.side-pane', el('div.side-head', el('span', t('Characters')), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': 'Add characters…', 'aria-label': t('Add characters…'), html: icon('plus', 16), onclick: () => actions.addChars() })), el('div.side-search', this.search), this.chars = el('div.side-view.cat-list')),
      kern: el('div.side-pane', el('div.side-head', el('span', t('Kerning')), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': 'Add a pair…', 'aria-label': t('Add a pair…'), html: icon('plus', 16), onclick: () => this.addPair() })), this.kern = el('div.side-view.kern-list')),
      check: el('div.side-pane', el('div.side-head', el('span', t('Font check')), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': 'Check again', 'aria-label': t('Check again'), html: icon('redo', 16), onclick: () => this.renderCheck() })), this.check = el('div.side-view.check-list')),
    };
    panel.replaceChildren(...Object.values(this.panes));
    on('filter', () => this.markCategory());
    on('pair', () => { if (this.tab === 'kern') this.markPair(); });
    this.onChange = e => { if (e.detail?.live) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), this.doc?.glyphs.length > 5000 ? 900 : 120); };
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    state.category = 'all'; state.query = ''; this.search.value = '';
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
    if (!initial) window.dispatchEvent(new Event('resize'));
  }
  render() {
    if (!this.doc || document.body.classList.contains('side-collapsed')) return;
    ({ chars: () => this.renderChars(), kern: () => this.renderKern(), check: () => this.renderCheck() })[this.tab]();
  }

  // ─── Characters ────────────────────────────────────────────────────────────

  renderChars() {
    const { doc } = this, row = (id, label, ic, n, raw) => {
      const b = el('button.cat', { type: 'button', dataset: { cat: id } }, ic ? el('span.cat-ic', { html: icon(ic, 16) }) : null, el('span.cat-label', raw ? label : t(label)), el('span.cat-n', String(n)));
      b.addEventListener('click', () => { state.category = id; state.query = ''; this.search.value = ''; if (state.mode !== 'glyphs') this.viewer.setMode('glyphs'); emit('filter'); this.actions.closeSheets(); });
      return b;
    };
    const count = test => { let n = 0; for (const g of doc.glyphs) if (test(g, doc)) n++; return n; };
    // Telling empty from drawn glyphs decodes every outline: skip that for very large fonts.
    const big = doc.glyphs.length > 12000;
    const groups = CATEGORIES.map(([id, label, ic, test]) => [id, label, ic, id === 'all' ? doc.glyphs.length : count(test)]).filter(x => x[3]);
    const status = big ? [] : STATUS.map(([id, label, ic, test]) => [id, label, ic, count(test)]).filter(x => x[3] || x[0] === state.category);
    const blocks = new Array(BLOCKS.length).fill(0);
    for (const g of doc.glyphs) { const u = g.unicodes[0]; if (u === undefined) continue; const i = BLOCKS.findIndex(b => u >= b[0] && u <= b[1]); if (i >= 0) blocks[i]++; }
    this.chars.replaceChildren(...groups.map(g => row(...g)), status.length ? el('div.cat-h', t('Progress')) : '', ...status.map(g => row(...g)),
      el('div.cat-h', t('Unicode blocks')), ...BLOCKS.map((b, i) => (blocks[i] ? row(`block:${i}`, t(b[2]), null, blocks[i], true) : '')).filter(Boolean));
    this.markCategory();
  }
  markCategory() { for (const b of this.chars.querySelectorAll('.cat')) b.classList.toggle('on', !state.query && b.dataset.cat === state.category); }
  focusSearch() { this.show('chars'); if (document.body.classList.contains('mobile')) document.body.classList.add('side-open'); this.search.focus(); this.search.select(); }

  // ─── Kerning ───────────────────────────────────────────────────────────────

  renderKern() {
    const { doc } = this, seen = new Set(), rows = [];
    const push = (l, r, own) => { const k = `${l},${r}`; if (seen.has(k)) return; seen.add(k); const L = doc.byId(l), R = doc.byId(r), v = doc.kerning(l, r); if (!L || !R || (!v && !own)) return; rows.push({ L, R, v, own, k }); };
    for (const k of doc.kern.keys()) push(...k.split(',').map(Number), true);
    const total = seen.size;
    for (const [l, r] of doc.source?.kerning.pairs() || []) { if (rows.length > 600 + total) break; push(l, r, false); }
    const name = g => (g.unicodes[0] > 32 ? String.fromCodePoint(g.unicodes[0]) : g.name);
    const note = doc.source?.kerning.hasClasses ? el('p.side-note', t('This font also kerns whole groups of letters. Their values show up in the spacing view.')) : null;
    if (!rows.length) { this.kern.replaceChildren(...[el('div.empty-note', el('div', { html: icon('kerning', 30) }), el('p', t('No kerning pairs yet.')), el('p.muted', t('Kerning moves two letters closer together or further apart, such as A and V.')), el('button.btn.sm', { type: 'button', onclick: () => this.viewer.setMode('spacing') }, t('Open the spacing view'))), note].filter(Boolean)); return; }
    this.kern.replaceChildren(...[note, ...rows.map(({ L, R, v, own, k }) => {
      const n = el(`div.kern-row${own ? '.own' : ''}`, { dataset: { k }, role: 'button', tabindex: 0 }, el('span.kern-pair', `${name(L)} ${name(R)}`), el('span.kern-v', String(v)),
        own ? el('button.icon-btn.xs', { 'data-tip': 'Remove change', 'aria-label': t('Remove change'), html: icon('close', 12), onclick: e => { e.stopPropagation(); const m = new Map(doc.kern); m.delete(k); doc.change('Remove kerning', d => { d.kern = m; }); } }) : null);
      const open = () => { if (state.mode !== 'spacing') this.viewer.setMode('spacing'); this.viewer.spacing.show(L.id, R.id); };
      n.addEventListener('click', open); n.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
      return n;
    })].filter(Boolean));
    this.markPair();
  }
  markPair() { const p = this.viewer.spacing.pair(), k = p && `${p.l.id},${p.r.id}`; for (const r of this.kern.querySelectorAll('.kern-row')) r.classList.toggle('on', r.dataset.k === k); }
  async addPair() {
    const v = await promptDialog('Add a kerning pair', 'Two letters and a value, for example “AV -80”', 'AV -80');
    const m = v && /^\s*(\S)\s*(\S)\s*([-−+]?\d+)?\s*$/u.exec(v);
    if (v === null) return;
    const l = m && this.doc.byUnicode(m[1].codePointAt(0)), r = m && this.doc.byUnicode(m[2].codePointAt(0));
    if (!l || !r) { toast(t('Type two letters that exist in this font, then a number.'), { kind: 'warn' }); return; }
    setPairKerning(this.doc, l.id, r.id, parseInt((m[3] || '0').replace('−', '-'), 10), options.kernAccents !== false);
    if (state.mode !== 'spacing') this.viewer.setMode('spacing');
    this.viewer.spacing.show(l.id, r.id);
  }

  // ─── Font check ────────────────────────────────────────────────────────────

  renderCheck() {
    const issues = checkFont(this.doc), order = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level]);
    const ok = !issues.some(i => i.level !== 'info');
    this.check.replaceChildren(el(`div.check-sum${ok ? '.ok' : ''}`, el('span', { html: icon(ok ? 'verified' : 'warn', 18) }), t(ok ? 'No problems found.' : 'Have a look at these points before you export.')),
      ...issues.map(i => {
        const n = el(`button.check-row.${i.level}`, { type: 'button', disabled: !i.glyphs.length }, el('span', { html: icon(LEVEL_ICON[i.level], 16) }), el('span', t(i.text, i.params)));
        if (i.glyphs.length) n.addEventListener('click', () => {
          this.viewer.setMode('glyphs'); state.category = 'all'; state.query = ''; emit('filter');
          this.actions.pick(i.glyphs); this.viewer.grid.show(i.glyphs[0]); this.actions.closeSheets();
        });
        return n;
      }));
  }
}
