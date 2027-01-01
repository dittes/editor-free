// inspector.js
// Right panel: the selected subtitle, and how all subtitles look.

import { el, selectEl, segmented, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state, prefs, on, setView } from './store.js';
import { anchorOf, isOn, parseTime, plain } from './markup.js';
import { KINDS, problems, speed, letters, readingTime } from './checks.js';
import { FONTS } from './styles.js';
import { clock } from './viewer.js';

const LOOKS = [['plain', 'One colour'], ['gradient', 'Gradient'], ['glow', 'Glow'], ['rays', 'Rays'], ['stripes', 'Stripes'], ['dots', 'Dots'], ['rings', 'Rings'], ['spotlight', 'Spotlight']];
const PLACES = { 7: 'Top left', 8: 'Top centre', 9: 'Top right', 4: 'Middle left', 5: 'Middle', 6: 'Middle right', 1: 'Bottom left', 2: 'Bottom centre', 3: 'Bottom right' };

export class Inspector {
  constructor(root, actions) {
    Object.assign(this, { root, actions, doc: null, page: 'cue' });
    this.onChange = () => this.update();
    this.tabs = segmented([['cue', 'Subtitle'], ['style', 'Style']], 'cue', v => this.show(v));
    this.cue = el('div'); this.style = el('div'); this.sync = [];
    this.buildCue(); this.buildStyle();
    root.replaceChildren(el('div.insp-tabs', this.tabs), this.cue, this.style);
    on('view', v => { if (v === 'look') this.show('style'); else if (this.page === 'style') this.show('cue'); });
    on('media', () => this.update());
    this.show('cue');
  }
  setDoc(doc) {
    for (const ev of ['change', 'select']) { this.doc?.removeEventListener(ev, this.onChange); doc?.addEventListener(ev, this.onChange); }
    this.doc = doc;
    this.update();
  }
  show(page) {
    this.page = page;
    this.cue.hidden = page !== 'cue'; this.style.hidden = page !== 'style';
    [...this.tabs.children].forEach((b, i) => b.setAttribute('aria-checked', String(['cue', 'style'][i] === page)));
    if (page === 'style' && state.active && state.view === 'edit') setView('look'); else if (page === 'cue' && state.view === 'look') setView('edit');
    this.update();
  }

  // ─── The subtitle ──────────────────────────────────────────────────────────

  buildCue() {
    const a = this.actions, tb = (ic, tip, run, key) => el('button.icon-btn.sm', { type: 'button', 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), html: icon(ic, 15), onclick: run });
    const time = (k, label) => {
      const n = el('input.input.mono', { type: 'text', spellcheck: 'false', id: `t-${k}` });
      n.addEventListener('change', () => { const v = k === 'dur' ? parseFloat(n.value.replace(',', '.')) * 1000 : parseTime(n.value); if (Number.isFinite(v)) { if (k === 'dur') a.setTime('end', this.doc.current.start + v); else a.setTime(k, v); } this.update(true); });
      this[k] = n;
      const nudge = by => (k === 'start' ? a.setTime('start', this.doc.current.start + by, true) : a.setTime('end', this.doc.current.end + by, true));
      return el('div.time-row', el('label', { for: n.id }, t(label)), n, tb('chevronLeft', '0.1 seconds earlier', () => nudge(-100)), tb('chevronRight', '0.1 seconds later', () => nudge(100)), k === 'dur' ? el('span') : tb('clock', k === 'start' ? 'Starts at the playhead' : 'Ends at the playhead', () => a.setTime(k, a.now()), k === 'start' ? 'Alt+[' : 'Alt+]'));
    };
    this.many = el('p.insp-help');
    this.b = tb('bold', 'Bold', () => a.format('b'), 'Mod+B'); this.i = tb('italic', 'Italic', () => a.format('i'), 'Mod+I'); this.u = tb('underline', 'Underline', () => a.format('u'), 'Mod+U');
    this.grid = el('div.place-grid', ...[7, 8, 9, 4, 5, 6, 1, 2, 3].map(n => el('button', { type: 'button', dataset: { n }, 'data-tip': PLACES[n], 'aria-label': t(PLACES[n]), onclick: () => a.place(n) })));
    this.facts = el('div.facts'); this.probs = el('div.cue-probs');
    const btn = (ic, label, run, id) => el('button.btn.sm', { type: 'button', id, onclick: run }, el('span', { html: icon(ic, 14) }), t(label));
    this.acts = el('div.acts', btn('split', 'Split', () => a.split()), btn('merge', 'Join', () => a.join()), btn('duplicate', 'Duplicate', () => a.duplicate()), btn('trash', 'Delete', () => a.remove()));
    this.nothing = el('p.insp-help', t('Select a subtitle to see its details.'));
    this.cueBody = el('div', this.many,
      el('div.insp-sec', el('h3', t('Time')), time('start', 'Start'), time('end', 'End'), time('dur', 'Length')),
      el('div.insp-sec', el('h3', t('Format and place')), el('div.row', el('div.fmt', this.b, this.i, this.u), el('div.grow'), this.grid)),
      el('div.insp-sec', el('h3', t('Reading')), this.facts, this.probs),
      el('div.insp-sec', this.acts));
    this.cue.replaceChildren(this.nothing, this.cueBody);
  }

  // ─── The look ──────────────────────────────────────────────────────────────

  buildStyle() {
    const set = (k, v) => this.doc.change('Style', d => { d.style = { ...d.style, [k]: v }; }, { merge: `style-${k}` });
    const slide = (k, label, min, max, step, unit = '') => {
      const out = el('span.cs-val'), n = el('input.slider', { type: 'range', min, max, step, 'aria-label': t(label), dataset: { k } }), show = v => { out.textContent = `${v}${unit}`; n.style.setProperty('--p', `${(v - min) / (max - min) * 100}%`); };
      n.addEventListener('input', () => { show(+n.value); set(k, +n.value); });
      this.sync.push(v => { n.value = v[k]; show(+(+v[k]).toFixed(2)); });
      return el('label.cs-slider', el('span.cs-slabel', t(label)), out, n);
    };
    const colour = (k, label) => { const n = el('input.well', { type: 'color', 'aria-label': t(label), dataset: { k } }); n.addEventListener('input', () => set(k, n.value)); this.sync.push(v => { n.value = v[k]; }); return el('label.colour', n, el('span', t(label))); };
    const choose = (k, label, list) => { const n = selectEl(list, list[0][0], v => set(k, v)); n.dataset.k = k; this.sync.push(v => { n.value = v[k]; }); return el('label.prop', el('span.prop-label', t(label)), n); };
    const check = (k, label) => { const n = checkboxEl(label, false, v => set(k, v)); n.input.dataset.k = k; this.sync.push(v => { n.input.checked = v[k]; }); return n; };
    const when = (test, ...c) => { const n = el('div.stack.tight', ...c); this.sync.push(v => { n.hidden = !test(v); }); return n; };
    const sec = (title, ...c) => el('div.insp-sec', el('h3', t(title)), ...c);
    const backSet = (k, v) => this.doc.change('Background', d => d.setup_({ back: { ...d.setup.back, [k]: v } }), { merge: `back-${k}` });
    this.look = selectEl(LOOKS, 'glow', v => backSet('look', v));
    this.cols = [0, 1].map(i => { const n = el('input.well', { type: 'color', 'aria-label': t('Background colour') }); n.addEventListener('input', () => backSet('colors', this.doc.setup.back.colors.map((c, j) => (i === j ? n.value : c)))); return n; });
    this.backSec = sec('Background', el('div.row', this.look, ...this.cols), el('p.field-hint', t('Used when there is no video, also in exported videos.')));
    this.show_ = selectEl([['text', 'Original'], ['tr', 'Translation'], ['both', 'Both']], prefs('show') || 'text', v => { prefs('show', v); this.actions.repaint(); });
    this.showSec = sec('Show', this.show_);
    this.placeGrid = el('div.place-grid', ...[7, 8, 9, 4, 5, 6, 1, 2, 3].map(n => el('button', { type: 'button', dataset: { n }, 'data-tip': PLACES[n], 'aria-label': t(PLACES[n]), onclick: () => set('place', n) })));
    this.style.replaceChildren(this.showSec,
      el('div.insp-sec', el('button.btn.block', { type: 'button', onclick: () => this.actions.panel('styles') }, el('span', { html: icon('palette', 15) }), t('Ready-made styles'))),
      sec('Font', choose('font', 'Font', Object.entries(FONTS).map(([k, f]) => [k, f.label])), slide('size', 'Size', 2, 16, 0.2, ' %'), el('div.row.wrap', check('bold', 'Bold'), check('italic', 'Italic'), check('upper', 'Capitals')), colour('color', 'Text colour'), slide('spacing', 'Letter spacing', -5, 30, 1, ' %')),
      sec('Outline and shadow', slide('outline', 'Outline', 0, 20, 1), when(v => v.outline, colour('outlineColor', 'Outline colour')), slide('shadow', 'Shadow', 0, 20, 1), slide('glow', 'Glow', 0, 20, 1), when(v => v.glow, colour('glowColor', 'Glow colour'))),
      sec('Box', choose('box', 'Shape', [['none', 'No box'], ['line', 'Around each line'], ['block', 'Around the text'], ['bar', 'Full width']]), when(v => v.box !== 'none', colour('boxColor', 'Box colour'), slide('boxOpacity', 'Opacity', 0, 1, 0.05)), when(v => /line|block/.test(v.box), slide('radius', 'Round corners', 0, 0.5, 0.05))),
      sec('Position', el('div.row', el('span.prop-label', t('Place')), el('div.grow'), this.placeGrid), slide('margin', 'Distance to the edge', 0, 40, 1, ' %'), slide('width', 'Width', 30, 100, 1, ' %'), slide('lineHeight', 'Line height', 0.9, 2, 0.02)),
      sec('Movement', choose('words', 'Spoken word', [['none', 'Not marked'], ['colour', 'Changes colour'], ['box', 'In a box'], ['fill', 'Fills like karaoke'], ['reveal', 'Appears when spoken']]), when(v => /colour|box|fill/.test(v.words), colour('wordColor', 'Word colour')), choose('anim', 'Appearance', [['none', 'At once'], ['fade', 'Fade in'], ['pop', 'Pop up'], ['rise', 'Rise']])),
      this.backSec);
  }

  update(force = false) {
    const d = this.doc;
    if (!d || (document.body.classList.contains('insp-collapsed') && !document.body.classList.contains('mobile'))) return;
    if (this.page === 'style') {
      for (const f of this.sync) f(d.style);
      for (const b of this.placeGrid.children) b.classList.toggle('on', +b.dataset.n === d.style.place);
      this.look.value = d.setup.back.look; this.cols.forEach((n, i) => { n.value = d.setup.back.colors[i]; }); this.cols[1].hidden = d.setup.back.look === 'plain';
      this.backSec.hidden = d.media?.kind === 'video'; this.showSec.hidden = !d.translated;
      return;
    }
    const c = d.current, n = d.sel.size;
    this.cueBody.hidden = !c; this.nothing.hidden = !!c;
    if (!c) return;
    this.many.hidden = n < 2; this.many.textContent = t('{n} subtitles selected. Format, place and the buttons below change all of them.', { n });
    for (const [k, v] of [['start', clock(c.start)], ['end', clock(c.end)], ['dur', ((c.end - c.start) / 1000).toFixed(3)]]) if (force || document.activeElement !== this[k]) this[k].value = v;
    for (const k of ['b', 'i', 'u']) { const on_ = isOn(c.text, k); this[k].classList.toggle('on', on_); this[k].setAttribute('aria-pressed', String(on_)); }
    const at = anchorOf(c), own = at === 2 ? d.style.place : at;
    for (const b of this.grid.children) b.classList.toggle('on', +b.dataset.n === own);
    const cps = speed(c), lim = d.limits, longest = Math.max(0, ...plain(c.text).split('\n').map(l => l.trim().length));
    const fact = (label, v, max, unit) => el(v > max ? 'div.fact.bad' : 'div.fact', el('span', t(label)), el('b', Number.isFinite(v) ? Math.round(v) : '–'), el('small', t(unit, { n: max })), el('i', { style: { width: `${Math.min(100, Number.isFinite(v) ? v / max * 100 : 100)}%` } }));
    this.facts.replaceChildren(fact('Letters per second', cps, lim.cps, 'of {n}'), fact('Longest line', longest, lim.line, 'of {n}'));
    const bad = problems(d.cues, lim).get(c.id) || [], want = readingTime(c.text, lim);
    this.probs.replaceChildren(...bad.map(k => el('div.cue-prob', el('span', { html: icon('warn', 14) }), t(KINDS[k][0]))), ...(bad.length ? [el('button.btn.sm', { type: 'button', onclick: () => this.actions.fix(null, new Set([c.id])) }, t('Repair'))] : []), letters(c.text) ? el('p.field-hint', t('This text needs about {s} seconds.', { s: (want / 1000).toFixed(1) })) : null);
    this.acts.children[1].disabled = n < 2 && d.index === d.cues.length - 1;
  }
}
