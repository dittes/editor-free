// inspector.js
// Right panel: Text (or the selected picture or table), Page (paper, margins, columns, headers)
// and Document (design, styles, details, statistics).

import { on } from './store.js';
import { el, segmented, selectEl, colorRow, checkboxEl, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { usesLetter } from './doc.js';
import { DESIGNS, styleLabel, resolve } from './styles.js';
import { cssRun } from './props.js';
import { MENU_FONTS, cssFamily } from './fonts.js';
import * as T from './tables.js';

const sec = (title, ...c) => el('section.insp-sec', title ? el('h3', t(title)) : null, ...c);
const prop = (label, ...c) => el('div.prop', el('span.prop-label', t(label)), ...c);
export const COLORS = ['#000000', '#595959', '#c00000', '#e36c09', '#bf9000', '#2e7d32', '#0f766e', '#1d4ed8', '#7030a0', '#9d174d'];
export const MARKS = [['yellow', '#ffff00'], ['green', '#00ff00'], ['cyan', '#00ffff'], ['magenta', '#ff00ff'], ['lightGray', '#d3d3d3'], ['red', '#ff0000'], ['darkYellow', '#808000'], ['blue', '#0000ff']];
export const PAPERS = [['A4', 595.3, 841.9], ['A3', 841.9, 1190.55], ['A5', 419.55, 595.3], ['Letter', 612, 792], ['Legal', 612, 1008], ['B5', 498.9, 708.65]];
export const MARGINS = [['Normal', 72, 72, 72, 72], ['Narrow', 36, 36, 36, 36], ['Wide', 72, 144, 72, 144], ['DIN letter', 85.05, 56.7, 56.7, 70.85]];
const inch = usesLetter() && LANG === 'en', UNIT = inch ? 72 : 28.3465, UNAME = inch ? 'in' : 'cm';
export const toUnit = v => Math.round(v / UNIT * 100) / 100;
export const fromUnit = v => Math.round(v * UNIT * 20) / 20;
export const LINES = [['1', 'Single'], ['1.15', '1.15'], ['1.5', '1.5'], ['2', 'Double']];

export class Inspector {
  constructor(root, editor, actions) {
    Object.assign(this, { root, ed: editor, actions });
    this.tab = 'text'; this.info = { type: 'none' };
    on('layout', () => { clearTimeout(this.statTimer); this.statTimer = setTimeout(() => { if (this.doc && this.stats?.isConnected) this.fillStats(); }, 250); });
    on('selection', s => { const was = this.info; this.info = s; if (s.type === 'image' && was.type !== 'image' && this.tab !== 'text') this.show('text'); else if (this.tab === 'text') { if (was.type !== s.type || !!was.cell !== !!s.cell || s.image && JSON.stringify(s.image) !== JSON.stringify(was.image) && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) this.render(); else this.sync(); } else if (this.tab === 'page' && was.sec !== s.sec) this.render(); });
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc; this.info = { type: 'none' };
    this.onChange = e => { if (this.busy || this.root.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox') return; if (this.tab === 'text' && !e.detail?.undo) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), this.tab === 'text' ? 0 : 250); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }
  show(tab) { this.tab = tab; this.render(); }
  render() {
    const { root, doc } = this;
    if (!doc) { root.replaceChildren(); return; }
    const top = this.last === this.tab ? root.querySelector('.insp-scroll')?.scrollTop || 0 : 0;
    this.last = this.tab; this.syncs = [];
    const tabs = el('div.insp-tabs', { role: 'tablist' }, ...[['text', 'Text'], ['page', 'Page'], ['doc', 'Document']].map(([id, label]) => el(`button${this.tab === id ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(this.tab === id), dataset: { tab: id }, onclick: () => this.show(id) }, t(label))));
    const body = el('div.insp-scroll', ...({ text: () => (this.info.type === 'image' ? this.imageTab() : [...(this.info.cell ? this.tableSecs() : []), ...this.textTab()]), page: () => this.pageTab(), doc: () => this.docTab() }[this.tab]()));
    root.replaceChildren(tabs, body);
    body.scrollTop = top;
    body.addEventListener('mousedown', e => { if (!e.target.closest('input, select, textarea')) e.preventDefault(); }); // the cursor stays in the text
    this.sync();
  }
  sync() { for (const f of this.syncs || []) f(this.info); }

  num(label, get, set, { min = 0, max = 1000, step = 1, unit = 'pt' } = {}) {
    const n = el('input.input', { type: 'number', min, max, step });
    n.addEventListener('change', () => { const v = parseFloat(n.value); if (Number.isFinite(v)) set(Math.max(min, Math.min(max, v))); });
    const f = () => { if (document.activeElement !== n) { const v = get(); n.value = v === '' || v === undefined ? '' : Math.round(v * 100) / 100; } };
    this.syncs.push(f);
    return prop(`${label}`, el('div.with-unit', n, el('span.unit', unit)));
  }
  toggles(list) {
    const box = el('div.togs');
    for (const [ic, tip, fn, on] of list) { const b = el('button', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 18), onclick: fn }); this.syncs.push(i => { const v = !!on?.(i); b.classList.toggle('on', v); if (on) b.setAttribute('aria-pressed', String(v)); }); box.append(b); }
    return box;
  }

  // ─── Text ──────────────────────────────────────────────────────────────────

  textTab() {
    const { ed } = this, is = k => i => !!i.rp?.[k] && i.rp[k] !== 'none', al = v => i => (i.pp?.al || 'left') === v;
    const styles = el('div.style-list'), draw = () => {
      const { doc } = this, cur = this.info.style, map = doc.styles.map, main = Object.values(map).filter(s => s.type === 'paragraph' && !s.hidden && (s.q || s.id === cur || s.custom));
      const order = ['normal', 'title', 'subtitle', 'heading 1', 'heading 2', 'heading 3', 'heading 4'], at = s => { const i = order.indexOf(s.name.toLowerCase()); return i < 0 ? 99 : i; };
      main.sort((a, b) => at(a) - at(b) || styleLabel(a).localeCompare(styleLabel(b)));
      styles.replaceChildren(...main.slice(0, 40).map(s => {
        const r = resolve(doc.styles, s.id, { defaults: true }).rp, b = el(`button.style-btn${s.id === cur ? '.on' : ''}`, { type: 'button', dataset: { style: s.id }, onclick: () => ed.setStyle(s.id), oncontextmenu: e => { e.preventDefault(); this.styleMenu(s.id, e.clientX, e.clientY); } }, el('span', styleLabel(s)),
          el('span.icon-btn.xs.st-more', { role: 'button', 'data-menu-trigger': '', 'aria-label': t('More'), html: icon('more', 14), onclick: e => { e.stopPropagation(); const q = e.currentTarget.getBoundingClientRect(); this.styleMenu(s.id, q.right, q.bottom + 2); } }));
        const css = cssRun({ font: r.font, b: r.b, i: r.i, sc: r.sc, caps: r.caps, color: undefined }); b.firstChild.style.cssText = `${css};font-size:${Math.max(12, Math.min(18, (r.size || 11) * 1.05))}px`;
        if (r.color && r.color !== 'auto') b.firstChild.style.color = r.color;
        return b;
      }));
      this.styleSig = doc.styles; this.styleCur = cur;
    };
    this.syncs.push(i => { if (this.styleSig !== this.doc.styles || !styles.childElementCount || !styles.querySelector(`[data-style="${CSS.escape(i.style || '')}"]`)) draw(); for (const b of styles.children) b.classList.toggle('on', !i.mixedStyle && b.dataset.style === i.style); });
    const font = selectEl([], '', v => ed.format({ font: v }, 'Font')); font.setAttribute('aria-label', t('Font'));
    this.syncs.push(i => { const f = i.rp?.font || '', list = [...new Set([...(f ? [f] : []), ...MENU_FONTS])].sort(); const s = list.join(); if (font.dataset.sig !== s + f) { font.dataset.sig = s + f; font.replaceChildren(...(f ? [] : [el('option', { value: '' }, '')]), ...list.map(x => { const o = el('option', { value: x }, x); o.style.fontFamily = cssFamily(x); return o; })); } font.value = f; });
    const line = selectEl([...LINES, ['', 'Other…']], '1', v => { if (v) ed.formatPara({ ls: +v, lx: undefined, lm: undefined }, 'Line spacing'); });
    this.syncs.push(i => { const ls = i.pp?.lx || i.pp?.lm ? '' : Math.round((i.pp?.ls || 1) * 100) / 100, v = LINES.find(x => Math.abs(x[0] - ls) < 0.005); line.value = v ? v[0] : ''; line.lastChild.textContent = ls && !v ? String(ls) : i.pp?.lx || i.pp?.lm ? `${i.pp.lx || i.pp.lm} pt` : t('Other…'); });
    const cr = colorRow(null, v => ed.format({ color: v || undefined }, 'Text colour', { merge: true, key: 'color' }), { palette: COLORS, allowNone: true });
    const hl = el('div.swatches', el('button.sw.none', { type: 'button', 'data-tip': 'No colour', onclick: () => ed.format({ hl: undefined, shd: undefined }, 'Highlight') }), ...MARKS.map(([k, c]) => el('button.sw', { type: 'button', 'aria-label': c, style: { '--c': c }, dataset: { v: k }, onclick: () => ed.format({ hl: k }, 'Highlight') })));
    this.syncs.push(i => { cr.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(i.rp?.color && i.rp.color !== 'auto' ? i.rp.color : null))); hl.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', (s.dataset.v || '') === (i.rp?.hl && i.rp.hl !== 'none' ? i.rp.hl : ''))); });
    const P = (label, k, o) => this.num(label, () => this.info.pp?.[k] || 0, v => ed.formatPara({ [k]: v }, 'Spacing'), o), U = { unit: UNAME, step: 0.1, max: 40 };
    const chk = (label, k) => { const c = checkboxEl(label, false, v => ed.formatPara({ [k]: v ? 1 : this.base(k) ? 0 : undefined }, label)); this.syncs.push(i => { c.input.checked = !!i.pp?.[k]; }); return c; };
    return [
      sec('Paragraph style', styles, el('div.row', el('button.btn.sm', { onclick: () => this.actions.newStyle() }, t('New style…')))),
      sec('Characters', el('div.row', el('div.field', font), el('div.field', { style: { flex: '0 0 74px' } }, this.sizeInput())),
        this.toggles([['bold', 'Bold', () => ed.toggle('b'), is('b')], ['italic', 'Italic', () => ed.toggle('i'), is('i')], ['underline', 'Underline', () => ed.toggle('u'), is('u')], ['strike', 'Strikethrough', () => ed.toggle('strike'), is('strike')], ['superscript', 'Superscript', () => ed.toggle('super'), i => i.rp?.va === 'super'], ['subscript', 'Subscript', () => ed.toggle('sub'), i => i.rp?.va === 'sub'], ['smallCaps', 'Small caps', () => ed.toggle('sc'), is('sc')], ['clearFormat', 'Clear formatting', () => ed.clearFormat()]]),
        prop('Text colour', cr), prop('Highlight', hl)),
      sec('Paragraph',
        this.toggles([['alignLeft', 'Left', () => ed.formatPara({ al: 'left' }, 'Alignment'), al('left')], ['alignCenter', 'Centred', () => ed.formatPara({ al: 'center' }, 'Alignment'), al('center')], ['alignRight', 'Right', () => ed.formatPara({ al: 'right' }, 'Alignment'), al('right')], ['alignJustify', 'Justified', () => ed.formatPara({ al: 'justify' }, 'Alignment'), al('justify')], ['outdent', 'Decrease indent', () => ed.indent(-1)], ['indent', 'Increase indent', () => ed.indent(1)]]),
        el('div.num-row', prop('Line spacing', line), this.num('First line', () => toUnit(this.info.pp?.fi || 0), v => ed.formatPara({ fi: fromUnit(v) }, 'Indent'), { ...U, min: -20 })),
        el('div.num-row', P('Space before', 'sb'), P('Space after', 'sa')),
        el('div.num-row', this.num('Left indent', () => toUnit(this.info.pp?.il || 0), v => ed.formatPara({ il: fromUnit(v) }, 'Indent'), U), this.num('Right indent', () => toUnit(this.info.pp?.ir || 0), v => ed.formatPara({ ir: fromUnit(v) }, 'Indent'), U)),
        prop('Background', this.shade()), el('div.row', el('button.btn.sm', { 'data-menu-trigger': '', onclick: e => this.borderMenu(e.currentTarget) }, t('Borders…'))),
        chk('Keep with next paragraph', 'kn'), chk('Keep lines together', 'kl'), chk('Start on a new page', 'pb')),
    ];
  }
  base(k) { return resolve(this.doc.styles, this.info.style).pp[k]; }
  sizeInput() { const n = el('input.input', { type: 'number', min: 1, max: 400, step: 0.5, 'aria-label': t('Font size') }); n.addEventListener('change', () => { const v = parseFloat(n.value); if (v > 0) this.ed.format({ size: Math.min(v, 400) }, 'Font size'); }); this.syncs.push(i => { if (document.activeElement !== n) n.value = i.rp?.size || ''; }); return n; }
  shade() { const c = colorRow(null, v => this.ed.formatPara({ shd: v || (this.base('shd') ? 'none' : undefined) }, 'Background', { merge: true, key: 'shd' }), { allowNone: true, palette: ['#f3f4f6', '#e5e7eb', '#fef3c7', '#fee2e2', '#dcfce7', '#ccfbf1', '#dbeafe', '#ede9fe', '#fce7f3', '#1f2937'] }); this.syncs.push(i => c.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(i.pp?.shd && i.pp.shd !== 'none' ? i.pp.shd : null)))); return c; }
  borderMenu(a) {
    const r = a.getBoundingClientRect(), b = { s: 'solid', w: 0.75, c: '#000000', p: 1 }, S = { ...b, p: 4 }, set = bd => () => this.ed.formatPara({ bd }, 'Borders');
    showMenu([{ label: 'Line below', action: set({ b }) }, { label: 'Line above', action: set({ t: b }) }, { label: 'Lines above and below', action: set({ t: b, b }) }, { label: 'Bar on the left', action: set({ l: { s: 'solid', w: 3, c: '#2f5496', p: 8 } }) }, { label: 'Box', action: set({ t: S, r: S, b: S, l: S }) }, '-', { label: 'No borders', action: () => this.ed.formatPara({ bd: this.base('bd') ? { t: { s: 'none' }, r: { s: 'none' }, b: { s: 'none' }, l: { s: 'none' } } : undefined }, 'Borders') }], r.left, r.bottom + 4);
  }
  styleMenu(id, x, y) {
    const s = this.doc.styles.map[id];
    showMenu([{ label: 'Apply', action: () => this.ed.setStyle(id) }, { label: 'Match to selection', action: () => this.actions.styleFromSelection(id) }, { label: 'Edit style…', action: () => this.actions.editStyle(id) }, '-', { label: 'Delete style', icon: 'trash', disabled: !s.custom, action: () => this.actions.deleteStyle(id) }], x, y);
  }

  // ─── Picture ───────────────────────────────────────────────────────────────

  imageTab() {
    const { ed } = this, d = () => this.info.image || {}, i = d(), ratio = i.h / i.w || 1;
    const alt = el('textarea.input', { rows: 2, placeholder: t('What does the picture show?') }); alt.value = i.alt || '';
    alt.addEventListener('change', () => ed.updateImage({ alt: alt.value.trim() || undefined }, 'Picture description'));
    const lock = checkboxEl('Keep proportions', this.lock !== false, v => { this.lock = v; });
    const wrap = selectEl([['inline', 'In the line of text'], ['left', 'Left, text flows around'], ['right', 'Right, text flows around'], ['top', 'On its own line'], ['front', 'In front of the text'], ['behind', 'Behind the text']], i.wr || 'inline', v => ed.updateImage(v === 'inline' ? { wr: undefined, x: undefined, y: undefined, xr: undefined, yr: undefined, xa: undefined, ya: undefined, al: undefined, di: undefined } : { wr: v, x: 0, y: 0, xr: 'col', yr: 'para', xa: undefined, ya: undefined, al: v === 'top' ? 'center' : undefined, di: [0, 9, 0, 9] }, 'Text flow'));
    const size = (k, o) => this.num(k === 'w' ? 'Width' : 'Height', () => toUnit(d()[k] || 0), v => { const p = fromUnit(v); ed.updateImage(this.lock === false ? { [k]: p } : k === 'w' ? { w: p, h: Math.round(p * ratio * 10) / 10 } : { h: p, w: Math.round(p / ratio * 10) / 10 }, 'Resize picture'); this.render(); }, { unit: UNAME, step: 0.1, min: 0.1, max: 60, ...o });
    const free = i.wr === 'front' || i.wr === 'behind';
    return [
      sec('Picture', el('div.num-row', size('w'), size('h')), lock, el('div.row', el('button.btn.sm', { onclick: () => this.actions.replaceImage() }, t('Replace…')), el('button.btn.sm', { onclick: () => this.actions.cropImage() }, t('Crop…')), el('button.btn.sm', { onclick: () => this.actions.originalSize() }, t('Original size')))),
      sec('Position', prop('Text flow', wrap),
        i.wr ? null : prop('Alignment', this.toggles([['alignLeft', 'Left', () => ed.formatPara({ al: 'left' }, 'Alignment')], ['alignCenter', 'Centred', () => ed.formatPara({ al: 'center' }, 'Alignment')], ['alignRight', 'Right', () => ed.formatPara({ al: 'right' }, 'Alignment')]])),
        free ? el('div.num-row', this.num('From the left', () => toUnit(d().x || 0), v => ed.updateImage({ x: fromUnit(v), xa: undefined }, 'Move picture'), { unit: UNAME, step: 0.1, min: -20, max: 60 }), this.num('From the top', () => toUnit(d().y || 0), v => ed.updateImage({ y: fromUnit(v), ya: undefined }, 'Move picture'), { unit: UNAME, step: 0.1, min: -40, max: 60 })) : null,
        this.num('Rotation', () => d().rot || 0, v => ed.updateImage({ rot: v || undefined }, 'Rotate picture'), { unit: '°', min: -360, max: 360 })),
      sec('Description', alt, el('p.field-hint', t('Screen readers read this text aloud.'))),
    ];
  }

  // ─── Table ─────────────────────────────────────────────────────────────────

  tableSecs() {
    const { ed } = this, B = (ic, label, fn) => el('button.btn.sm', { onclick: fn }, t(label)), c = () => (this.info.cell?.isConnected ? T.cellInfo(this.info.cell) : {});
    void icon;
    const shd = colorRow(null, v => T.cellFormat(ed, { shd: v || undefined }, 'Cell colour'), { allowNone: true, palette: ['#f3f4f6', '#eef2f7', '#dbeafe', '#ccfbf1', '#dcfce7', '#fef3c7', '#fee2e2', '#ede9fe', '#2f5496', '#1f2937'] });
    this.syncs.push(() => shd.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(c().shd || null))));
    const head = checkboxEl('Repeat the first row on every page', false, v => T.headRow(ed, v)); this.syncs.push(() => { head.input.checked = !!c().head; });
    const va = v => i => { void i; return (c().va || 'top') === v; };
    return [sec('Table',
      el('div.btn-grid', B('', 'Row above', () => T.addRow(ed, false)), B('', 'Row below', () => T.addRow(ed, true)), B('', 'Column left', () => T.addColumn(ed, false)), B('', 'Column right', () => T.addColumn(ed, true)), B('', 'Merge cells', () => T.mergeCells(ed)), B('', 'Split cell', () => T.splitCell(ed)), B('', 'Delete row', () => T.deleteRows(ed)), B('', 'Delete column', () => T.deleteColumns(ed))),
      prop('Cell colour', shd),
      prop('Vertical position', this.toggles([['arrowUp', 'Top', () => T.cellFormat(ed, { va: undefined }), va('top')], ['rows', 'Middle', () => T.cellFormat(ed, { va: 'center' }), va('center')], ['arrowDown', 'Bottom', () => T.cellFormat(ed, { va: 'bottom' }), va('bottom')]])),
      el('div.row', el('button.btn.sm', { 'data-menu-trigger': '', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(this.actions.borderItems(), r.left, r.bottom + 4); } }, t('Borders…')), B('', 'Even columns', () => T.evenColumns(ed))), head)];
  }

  // ─── Page ──────────────────────────────────────────────────────────────────

  pageTab() {
    const { doc, ed } = this, s = doc.section(this.info.sec) || doc.section(ed.currentPage()?.sec.id) || doc.sections[0], many = doc.sections.length > 1;
    this.whole ??= true;
    const target = () => (this.whole && many ? '*' : s.id), set = (label, patch, all = false) => doc.change(label, d => { for (const x of d.sections) if (all || target() === '*' || x.id === s.id) d.setSection(x.id, typeof patch === 'function' ? patch(x) : patch); });
    const wide = s.w > s.h, a = Math.min(s.w, s.h), b = Math.max(s.w, s.h), paper = PAPERS.find(p => Math.abs(p[1] - a) < 2 && Math.abs(p[2] - b) < 2), mar = MARGINS.find(m => [s.mt, s.mr, s.mb, s.ml].every((v, i) => Math.abs(v - m[i + 1]) < 1));
    const M = (label, k) => this.num(label, () => toUnit(Math.abs(s[k])), v => set('Margins', { [k]: fromUnit(v) }), { unit: UNAME, step: 0.1, max: 15 });
    const size = (label, k) => this.num(label, () => toUnit(s[k]), v => set('Page size', { [k]: fromUnit(v) }), { unit: UNAME, step: 0.1, min: 3, max: 120 });
    return [
      many ? sec('', checkboxEl('Change all sections', this.whole, v => { this.whole = v; }), el('p.field-hint', t('This document has {n} sections with their own page settings.', { n: doc.sections.length }))) : null,
      sec('Paper', prop('Size', selectEl([...PAPERS.map(p => [p[0], p[0]]), ['', 'Own size']], paper?.[0] || '', v => { const p = PAPERS.find(x => x[0] === v); if (p) set('Page size', x => (x.w > x.h ? { w: p[2], h: p[1] } : { w: p[1], h: p[2] })); })), el('div.num-row', size('Width', 'w'), size('Height', 'h')),
        prop('Orientation', segmented([['p', 'Portrait'], ['l', 'Landscape']], wide ? 'l' : 'p', v => set('Orientation', x => ((x.w > x.h) === (v === 'l') ? {} : { w: x.h, h: x.w }))))),
      sec('Margins', selectEl([...MARGINS.map(m => [m[0], m[0]]), ['', 'Own margins']], mar?.[0] || '', v => { const m = MARGINS.find(x => x[0] === v); if (m) set('Margins', { mt: m[1], mr: m[2], mb: m[3], ml: m[4] }); }), el('div.num-row', M('Top', 'mt'), M('Bottom', 'mb'), M('Left', 'ml'), M('Right', 'mr'))),
      sec('Columns', segmented([['1', '1'], ['2', '2'], ['3', '3']], String(Math.min(s.cols, 3)), v => set('Columns', { cols: +v, gap: s.gap || 36 })), s.cols > 1 ? checkboxEl('Line between the columns', !!s.line, v => set('Columns', { line: v || undefined })) : null),
      sec('Header and footer', el('div.row', el('button.btn.sm', { onclick: () => this.actions.hf('hdr') }, t('Edit header')), el('button.btn.sm', { onclick: () => this.actions.hf('ftr') }, t('Edit footer'))),
        el('div.row', el('button.btn.sm', { 'data-menu-trigger': '', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(this.actions.pageNumberItems(), r.left, r.bottom + 4); } }, t('Page numbers…'))),
        checkboxEl('Different on the first page', !!s.title, v => set('First page', { title: v || undefined })),
        checkboxEl('Different on odd and even pages', doc.evenOdd, v => doc.change('Odd and even pages', d => { d.evenOdd = v; })),
        el('div.num-row', this.num('First page number', () => s.start ?? '', v => doc.change('Page numbers', d => d.setSection(s.id, { start: v })), { unit: '', max: 9999 }), this.num('Distance from the edge', () => toUnit(s.hd), v => set('Header', { hd: fromUnit(v), ft: fromUnit(v) }), { unit: UNAME, step: 0.1, max: 10 }))),
    ];
  }

  // ─── Document ──────────────────────────────────────────────────────────────

  fillStats() {
    const c = this.doc.counts(), stat = (label, v) => el('div.stat', el('span', t(label)), el('span', typeof v === 'number' ? v.toLocaleString(LANG) : v));
    this.stats.replaceChildren(stat('Pages', this.ed.pager.pages.length), stat('Words', c.words), stat('Characters', c.chars), stat('Characters without spaces', c.noSpace), stat('Paragraphs', c.paras), stat('Reading time', t('{n} min', { n: Math.max(1, Math.round(c.words / 220)) })));
  }

  docTab() {
    const { doc } = this, meta = (label, k, area) => { const n = area ? el('textarea.input', { rows: 2 }) : el('input.input', { type: 'text' }); n.value = doc.meta[k] || ''; n.addEventListener('change', () => doc.change('Details', d => { d.meta = { ...d.meta, [k]: n.value.trim() }; })); return prop(label, n); };
    this.stats = el('div'); this.fillStats();
    const langs = ['en-US', 'en-GB', 'de-DE', 'de-AT', 'de-CH', 'fr-FR', 'es-ES', 'cs-CZ', 'pl-PL', 'it-IT', 'pt-PT', 'pt-BR', 'nl-NL', 'sk-SK', 'hu-HU', 'da-DK', 'sv-SE', 'nb-NO', 'fi-FI'], names = new Intl.DisplayNames([LANG], { type: 'language' }), cur = doc.meta.language || '';
    const lang = selectEl([], cur, v => { doc.change('Language', d => { d.meta = { ...d.meta, language: v }; }); this.ed.flow.lang = v || LANG; });
    for (const l of [...new Set(['', ...(cur ? [cur] : []), ...langs])]) { let n = l; try { n = l ? names.of(l) : t('Not set'); } catch { n = l; } lang.append(el('option', { value: l, selected: l === cur }, n)); }
    return [
      sec('Design', el('p.field-hint', t('Changes fonts and colours of all styles at once.')), el('div.ds-list', ...Object.entries(DESIGNS).map(([id, d]) => { const b = el('button.ds-card', { type: 'button', dataset: { design: id }, onclick: () => this.actions.design(id) }, el('b', t('Heading')), el('span', t(d.label))); b.firstChild.style.cssText = `font-family:${cssFamily(d.head)};color:${d.c1}`; b.lastChild.style.fontFamily = cssFamily(d.body); return b; }))),
      sec('Statistics', this.stats),
      sec('Details', meta('Title', 'title'), meta('Author', 'author'), meta('Subject', 'subject'), meta('Keywords', 'keywords'), meta('Comment', 'description', true), prop('Language of the text', lang)),
    ];
  }
}
