// sidebar.js
// Left panel: what is wrong, find and replace, ready-made styles, samples and templates.

import { prefs } from './store.js';
import { el, selectEl, checkboxEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { KINDS, problems } from './checks.js';
import { LIMITS } from './doc.js';
import { STYLES, GROUPS, styleById, loadFont, loadFonts } from './styles.js';
import { SAMPLES, SAMPLE_GROUPS, sampleTexts } from './samples.js';
import { styleThumb } from './render.js';
import { drawBackdrop } from './media.js';
import { plain, stamp } from './markup.js';

const TABS = [
  ['problems', 'warn', 'Problems'],
  ['find', 'search', 'Find and replace'],
  ['styles', 'palette', 'Styles'],
  ['samples', 'template', 'Samples and templates'],
];
const WORDS = { film: 'The sea was calm', social: 'You have to see this', karaoke: 'Every word counts', mood: 'Once upon a time' };

/** A sample as a small picture, also used on the start screen. */
export async function sampleCard(s, texts, run) {
  const tall = s.aspect === '9:16', c = el('canvas', { width: 320, height: 180 }), { title, lines } = texts.get(s.id), { style } = styleById(s.style);
  await loadFont(style.font);
  const line = s.id === 'countdown' ? '3' : lines.find(l => plain(l).length < (tall ? 16 : 27) && plain(l).length > 6) || [...lines].sort((a, b) => plain(a).length - plain(b).length)[0];
  styleThumb(c, style, line, { back: (ctx, W, H) => drawBackdrop(ctx, s.back, W, H, 2) });
  return el('button.sample', { type: 'button', dataset: { sample: s.id }, onclick: run }, c, el('span', title.replace(/^[^:]+: (?=\S)/, m => (s.cat === 'blank' ? '' : m)).replace(/^./, x => x.toLocaleUpperCase())));
}

export class Sidebar {
  constructor({ rail, panel, actions }) {
    Object.assign(this, { rail, actions, doc: null, kind: null });
    this.tab = TABS.some(x => x[0] === prefs('sideTab')) ? prefs('sideTab') : 'problems';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.panes = {}; this.views = {};
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.sv-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    this.badge = el('b.rail-badge', { hidden: true }); rail.firstChild.append(this.badge);
    this.buildProblems(); this.buildFind();
    this.onChange = () => { clearTimeout(this.wait); this.wait = setTimeout(() => this.follow(), 120); };
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange); doc?.addEventListener('change', this.onChange);
    this.doc = doc; this.kind = null;
    this.follow();
  }
  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    this.follow();
  }
  follow() {
    if (!this.doc) return;
    const all = problems(this.doc.cues, this.doc.limits), open = !document.body.classList.contains('side-collapsed');
    this.badge.hidden = !all.size; this.badge.textContent = all.size > 99 ? '99+' : all.size;
    if (this.tab === 'problems') this.renderProblems(all);
    if (this.tab === 'find' && open) this.search();
    if (this.tab === 'styles' && open) this.renderStyles();
    if (this.tab === 'samples' && open) this.renderSamples();
  }

  // ─── Problems ──────────────────────────────────────────────────────────────

  buildProblems() {
    this.limits = selectEl(Object.entries(LIMITS).map(([k, l]) => [k, l.label]), 'video', v => this.doc.change('Reading speed', d => d.setup_({ limits: v })));
    this.limits.id = 'limitsSel';
    this.limitNote = el('p.side-hint');
    this.plist = el('div.problems');
    this.views.problems.replaceChildren(el('label.prop', el('span.prop-label', t('Check for')), this.limits), this.limitNote, this.plist);
  }
  renderProblems(all) {
    const d = this.doc, l = d.limits, of = k => d.cues.filter(c => all.get(c.id)?.includes(k));
    this.limits.value = d.setup.limits;
    this.limitNote.textContent = t('Up to {cps} letters per second, {n} lines of {line} letters', { cps: l.cps, n: l.lines, line: l.line });
    const rows = Object.entries(KINDS).map(([k, [label, how]]) => [k, label, how, of(k)]).filter(r => r[3].length);
    this.plist.replaceChildren(...(rows.length ? [
      el('button.btn.primary.block', { type: 'button', id: 'fixAll', onclick: () => this.actions.fix() }, el('span', { html: icon('wand', 15) }), t('Repair everything')),
      ...rows.map(([k, label, how, list]) => el('div.problem', { dataset: { kind: k } },
        el('button.p-head', { type: 'button', 'aria-expanded': String(this.kind === k), onclick: () => { this.kind = this.kind === k ? null : k; if (this.kind) d.select(list[0].id); this.follow(); } }, el('b', list.length), el('span', t(label)), el('i', { html: icon('chevronDown', 14) })),
        this.kind === k ? el('div.p-body', ...list.slice(0, 60).map(c => el('button', { type: 'button', onclick: () => { d.select(c.id); this.actions.seek(c.start); } }, el('span', stamp(c.start, { digits: 0, hours: c.start >= 3600000, hourDigits: 1 })), el('span', plain(c.text).replace(/\n/g, ' ') || t('Without text')))), el('button.btn.sm', { type: 'button', onclick: () => this.actions.fix([k]) }, t(how))) : null)),
    ] : [el('div.empty-note', el('div.ok', { html: icon('check', 30) }), el('p', t(d.cues.length ? 'No problems found' : 'No subtitles yet')))]));
  }

  // ─── Find and replace ──────────────────────────────────────────────────────

  buildFind() {
    const inp = (id, label) => { const n = el('input.input', { type: 'text', id, placeholder: t(label), 'aria-label': t(label), spellcheck: 'false' }); return n; };
    this.q = inp('findIn', 'Find'); this.r = inp('replaceIn', 'Replace with');
    this.exact = checkboxEl('Match upper and lower case', false, () => this.search());
    this.whole = checkboxEl('Whole words only', false, () => this.search());
    this.count = el('p.side-hint'); this.hits = el('div.p-body');
    this.q.addEventListener('input', () => this.search());
    this.q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.next(e.shiftKey ? -1 : 1); } });
    this.one = el('button.btn.sm', { type: 'button', onclick: () => this.replace(false) }, t('Replace')); this.all = el('button.btn.sm', { type: 'button', id: 'replaceAll', onclick: () => this.replace(true) }, t('Replace all'));
    this.views.find.replaceChildren(el('div.stack', this.q, this.r, this.exact, this.whole, el('div.row', this.one, this.all)), this.count, this.hits);
  }
  get regex() {
    const q = this.q.value; if (!q) return null;
    const body = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(this.whole.input.checked ? `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])` : body, `gu${this.exact.input.checked ? '' : 'i'}`);
  }
  get field() { return document.body.dataset.view === 'translate' ? 'tr' : 'text'; }
  search() {
    const d = this.doc, re = this.regex;
    if (!d) return;
    this.found = re ? d.cues.filter(c => { re.lastIndex = 0; return re.test(c.text) || (re.lastIndex = 0, re.test(c.tr)); }) : [];
    this.one.disabled = this.all.disabled = !this.found.length;
    this.count.textContent = !re ? t('Searches the text and the translation.') : t('Found: {n}', { n: this.found.length });
    this.hits.replaceChildren(...this.found.slice(0, 200).map(c => el('button', { type: 'button', onclick: () => { d.select(c.id); this.actions.seek(c.start); } }, el('span', String(d.cues.indexOf(c) + 1)), el('span', plain(c.text).replace(/\n/g, ' ')))));
  }
  next(dir = 1) {
    const d = this.doc; if (!this.found?.length) return;
    const at = d.index, list = dir > 0 ? this.found : [...this.found].reverse();
    const c = list.find(x => (d.cues.indexOf(x) - at) * dir > 0) || list[0];
    d.select(c.id); this.actions.seek(c.start);
  }
  replace(all) {
    const d = this.doc, re = this.regex; if (!re || !this.found.length) return;
    const to = this.r.value, swap = s => s.replace(re, () => to);
    if (!all && !this.found.some(c => c.id === d.cur)) { this.next(); return; }
    const ids = new Set(all ? this.found.map(c => c.id) : [d.cur]);
    d.change('Replace', x => { x.cues = x.cues.map(c => (ids.has(c.id) ? { ...c, text: swap(c.text), tr: swap(c.tr) } : c)); });
    if (all) toast(t('Changed: {n}', { n: ids.size }), { kind: 'success' });
    this.search(); if (!all) this.next();
  }

  // ─── Styles ────────────────────────────────────────────────────────────────

  renderStyles() {
    if (!this.styleBtns) {
      this.styleBtns = new Map();
      this.views.styles.replaceChildren(el('p.side-hint', t('One click changes the look of all subtitles. Fine-tune it on the right.')), ...GROUPS.flatMap(([g, label]) => [el('h4.side-h', t(label)), el('div.style-grid', ...STYLES.filter(s => s.group === g).map(s => {
        const c = el('canvas', { width: 232, height: 130 }), b = el('button.style-card', { type: 'button', dataset: { style: s.id }, onclick: () => this.actions.useStyle(s.id) }, c, el('span', t(s.label)));
        this.styleBtns.set(s.id, b);
        loadFont(s.style.font).then(() => styleThumb(c, s.style, t(WORDS[g])));
        return b;
      }))]));
    }
    const now = JSON.stringify(this.doc.style);
    for (const [id, b] of this.styleBtns) b.classList.toggle('on', JSON.stringify(styleById(id).clean ??= this.actions.cleanStyle(styleById(id).style)) === now);
  }

  // ─── Samples ───────────────────────────────────────────────────────────────

  async renderSamples() {
    if (this.samplesDone) return;
    this.samplesDone = true;
    const texts = await sampleTexts(LANG);
    const groups = await Promise.all(SAMPLE_GROUPS.map(async ([g, label]) => [el('h4.side-h', t(label)), el('div.style-grid', ...await Promise.all(SAMPLES.filter(s => s.cat === g).map(s => sampleCard(s, texts, () => this.actions.openSample(s.id)))))]));
    this.views.samples.replaceChildren(el('p.side-hint', t('Each one opens in its own tab. Change the words, the times and the look as you like.')), ...groups.flat());
  }
}
export { loadFonts };
