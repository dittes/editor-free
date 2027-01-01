// inspector.js
// Right panel: formatting for the selected cells (number format, font,
// alignment, colours, borders), conditional formatting, data validation and
// selection statistics, or the properties of the selected chart.

import { state, emit, on } from './store.js';
import { el, selectEl, colorRow, plainSelect, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { FORMATS, formatKind, render as formatRender } from './format.js';
import { addr, rangeAddr, FErr, MAX_ROWS, MAX_COLS, key } from './formula.js';
import { CHART_TYPES, PALETTES, paletteName } from './charts.js';
import { LOC, shownNumber, toLocal } from './locale.js';
import * as tools from './tools.js';
import { pivotPanel } from './pivot-ui.js';

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const FILL_PALETTE = ['#ffffff', '#f1f5f9', '#dcfce7', '#86efac', '#16a34a', '#fef9c3', '#fde68a', '#fee2e2', '#fca5a5', '#dbeafe', '#93c5fd', '#ede9fe'];
const TEXT_PALETTE = ['#0f172a', '#475569', '#94a3b8', '#ffffff', '#15803d', '#16a34a', '#b45309', '#dc2626', '#2563eb', '#7c3aed'];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.schedule());
    on('chart-select', () => this.render());
    on('sheet', () => this.render());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.schedule();
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  schedule() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; this.render(); });
  }

  section(title, ...children) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children); }

  render() {
    const d = this.doc;
    if (!d) { this.root.replaceChildren(); return; }
    // Keep focus in an input while typing in it
    if (this.root.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && this.lastKey === this.selKey()) return;
    this.lastKey = this.selKey();
    const chart = this.viewer.selChart && d.sheet.charts.find(c => c.id === this.viewer.selChart);
    if (chart) { this.renderChart(chart); return; }
    const pivot = d.pivotAt(d.activeCell.r, d.activeCell.c);
    if (pivot && state.pivotTab === 'pivot') { this.renderPivot(pivot); return; }
    this.renderCells(pivot);
  }

  selKey() { const s = this.doc?.selection; return s ? `${this.doc.activeSheetId}|${s.r1}|${s.c1}|${s.r2}|${s.c2}` : ''; }

  pivotTabs() {
    return el('div.pv-tabs', segmented([['pivot', 'Pivot'], ['cells', 'Cells']], state.pivotTab, v => { state.pivotTab = v; this.render(); }));
  }

  renderPivot(p) {
    // Keep the scroll position while fields are ticked and moved
    const y = this.root.querySelector(`.pv-panel[data-id="${p.id}"]`) ? this.root.scrollTop : 0;
    const body = el('div.insp-scroll.pv-panel', { dataset: { id: p.id } }, pivotPanel(this.doc, p, (title, ...c) => this.section(title, ...c)));
    this.root.replaceChildren(
      el('div.insp-title', el('span', t('Pivot table')), el('div.grow'), el('button.icon-btn.sm.m-only', { 'data-tip': 'Close', 'aria-label': t('Close'), html: icon('close', 16), onclick: () => emit('close-sheets') })),
      this.pivotTabs(), body);
    this.root.scrollTop = y;
  }

  renderCells(pivot = null) {
    const d = this.doc, a = d.activeCell, sel = d.selection;
    const cell = d.getCell(a.r, a.c);
    const st = cell?.style || {};
    const act = this.actions;
    const single = sel.r1 === sel.r2 && sel.c1 === sel.c2 || !!d.mergeAt(sel.r1, sel.c1) && rangeAddr(d.mergeAt(sel.r1, sel.c1)) === rangeAddr(sel);

    // Header: where we are and what's in it
    const kind = !cell || (cell.raw == null && cell.formula == null) ? t('Empty') : cell.formula != null ? t('Formula') : typeof cell.value === 'number' ? t('Number') : typeof cell.value === 'boolean' ? t('Logical') : t('Text');
    const head = el('div.insp-title', el('span', single ? addr(a.r, a.c) : rangeAddr(sel)), el('span.insp-kind', kind), el('div.grow'),
      el('button.icon-btn.sm.m-only', { 'data-tip': 'Close', 'aria-label': t('Close'), html: icon('close', 16), onclick: () => emit('close-sheets') }));

    // Number format
    const fk = formatKind(cell?.fmt);
    const fmtSel = selectEl([...FORMATS, ...(fk === 'custom' ? [['custom', 'Custom']] : [])], fk, v => { if (v !== 'custom') act.setFormat(v); });
    const custom = el('input.input.mono', { value: cell?.fmt || 'General', spellcheck: false, 'aria-label': t('Format code') });
    custom.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); act.setFormat(custom.value.trim() || 'General'); this.viewer.focusGrid(); } });
    custom.addEventListener('change', () => act.setFormat(custom.value.trim() || 'General'));
    const sample = cell && typeof cell.value === 'number' ? formatRender(cell.value, cell.fmt).text : '';
    const numSec = this.section('Number format',
      fmtSel,
      el('div.tog-row',
        this.tog('currency', 'Currency', () => act.setFormat(LOC.currency)),
        this.tog('percent', 'Percent', () => act.setFormat('0%')),
        this.tog('hash2', 'Number with separators', () => act.setFormat('#,##0.00')),
        this.tog('decDec', 'Fewer decimals', () => act.decimals(-1)),
        this.tog('decInc', 'More decimals', () => act.decimals(1))),
      el('label.field', el('span.field-label', t('Format code')), custom, sample ? el('span.field-hint', t('Shows as: {text}', { text: sample })) : null));

    // Font
    const size = plainSelect(FONT_SIZES.map(n => [n, `${n} pt`]), st.size || 11, v => act.style({ size: +v === 11 ? null : +v }, 'Font size'));
    const fontSec = this.section('Text',
      el('div.tog-row',
        this.tog('bold', 'Bold', () => act.toggle('b'), st.b, 'Mod+B'),
        this.tog('italic', 'Italic', () => act.toggle('i'), st.i, 'Mod+I'),
        this.tog('underline', 'Underline', () => act.toggle('u'), st.u, 'Mod+U'),
        this.tog('strike', 'Strikethrough', () => act.toggle('s'), st.s),
        size),
      el('div.field', el('span.field-label', t('Text colour')), colorRow(st.color || null, c => act.style({ color: c }, 'Text colour'), { allowNone: true, palette: TEXT_PALETTE })),
      el('div.field', el('span.field-label', t('Fill colour')), colorRow(st.fill || null, c => act.style({ fill: c }, 'Fill colour'), { allowNone: true, palette: FILL_PALETTE })));

    // Alignment
    const merged = !!d.sheet.merges.find(m => m.r1 <= sel.r2 && m.r2 >= sel.r1 && m.c1 <= sel.c2 && m.c2 >= sel.c1);
    const alignSec = this.section('Alignment',
      el('div.tog-row',
        this.tog('alignLeft', 'Align left', () => act.style({ align: st.align === 'left' ? null : 'left' }, 'Align'), st.align === 'left'),
        this.tog('alignCenter', 'Align centre', () => act.style({ align: st.align === 'center' ? null : 'center' }, 'Align'), st.align === 'center'),
        this.tog('alignRight', 'Align right', () => act.style({ align: st.align === 'right' ? null : 'right' }, 'Align'), st.align === 'right'),
        el('span.tog-gap'),
        this.tog('valignTop', 'Align top', () => act.style({ valign: 'top' }, 'Align'), st.valign === 'top'),
        this.tog('valignMid', 'Align middle', () => act.style({ valign: 'middle' }, 'Align'), st.valign === 'middle'),
        this.tog('valignBottom', 'Align bottom', () => act.style({ valign: null }, 'Align'), !st.valign || st.valign === 'bottom')),
      el('div.tog-row',
        this.tog('wrap', 'Wrap text', () => act.toggle('wrap'), st.wrap),
        this.tog(merged ? 'unmerge' : 'merge', merged ? 'Unmerge cells' : 'Merge cells', () => act.mergeToggle(), merged),
        el('button.btn.sm', { onclick: () => act.style({ indent: Math.min(10, (st.indent || 0) + 1) }, 'Indent') }, t('Indent')),
        el('button.btn.sm', { onclick: () => act.style({ indent: Math.max(0, (st.indent || 0) - 1) || null }, 'Indent') }, t('Outdent'))));

    // Borders
    const borderSec = this.section('Borders',
      el('div.tog-row',
        this.tog('borderAll', 'All borders', () => act.borders('all')),
        this.tog('borderOuter', 'Outside borders', () => act.borders('outer')),
        this.tog('borderBottom', 'Bottom border', () => act.borders('bottom')),
        this.tog('border', 'Thick outside border', () => act.borders('thick')),
        this.tog('borderNone', 'No borders', () => act.borders('none'))),
      el('div.field', el('span.field-label', t('Border colour')), colorRow(state.borderColor || '#94a3b8', c => { state.borderColor = c || '#94a3b8'; }, { palette: ['#0f172a', '#94a3b8', '#cbd5e1', '#16a34a', '#dc2626', '#2563eb'] })));

    // Conditional formatting touching the selection
    const rules = d.sheet.conditionalRules.filter(r => r.range.r1 <= sel.r2 && r.range.r2 >= sel.r1 && r.range.c1 <= sel.c2 && r.range.c2 >= sel.c1);
    const cfSec = this.section('Conditional formatting',
      ...rules.map(r => el('div.rule-item',
        el('span.rule-sw', { style: { background: r.type === 'scale' ? `linear-gradient(90deg, ${r.colors?.[0] || '#f8696b'}, ${r.colors?.[1] || '#63be7b'})` : r.type === 'bars' ? (r.colors?.[0] || '#16a34a') : r.style?.fill || '#fff', color: r.style?.color || '' } }, r.style?.b ? 'B' : ''),
        el('button.rule-body', { onclick: () => tools.cfDialog(r) }, el('strong', t((tools.CF_TYPES.find(x => x[0] === r.type) || [, r.type])[1]) + (r.a !== undefined && r.a !== '' && !['scale', 'bars', 'icons', 'dup', 'unique', 'empty', 'notEmpty', 'aboveAvg', 'belowAvg'].includes(r.type) ? ` ${r.type === 'formula' ? `=${toLocal(String(r.a).replace(/^=/, ''))}` : shownNumber(r.a)}${r.type === 'between' ? `–${shownNumber(r.b)}` : ''}` : '')), el('span', rangeAddr(r.range))),
        el('button.icon-btn.sm', { 'data-tip': 'Delete rule', 'aria-label': t('Delete rule'), html: icon('trash', 14), onclick: () => d.change('Delete rule', () => { d.sheet.conditionalRules = d.sheet.conditionalRules.filter(x => x.id !== r.id); }) }))),
      el('div.chip-row',
        el('button.chip', { onclick: () => act.quickCF('bars') }, t('Data bars')),
        el('button.chip', { onclick: () => act.quickCF('scale') }, t('Colour scale')),
        el('button.chip', { onclick: () => act.quickCF('aboveAvg') }, t('Above average')),
        el('button.chip', { onclick: () => act.quickCF('dup') }, t('Duplicates'))),
      el('button.btn.sm.block', { onclick: () => tools.cfDialog() }, el('span', { html: icon('condFormat', 14) }), t('New rule…')));

    // Validation
    const v = this.viewer.validationAt(a.r, a.c);
    const valSec = this.section('Data validation',
      v ? el('p.insp-help.tight', v.type === 'list' ? t('Dropdown list: {items}', { items: this.viewer.listValues(v).slice(0, 8).join(', ') }) : v.type === 'checkbox' ? t('Checkbox (TRUE / FALSE)') : v.type === 'other' ? t('A rule from Excel. It stays in the file, but is not checked here.') : t('Number between {a} and {b}', { a: shownNumber(v.min) || '−∞', b: shownNumber(v.max) || '∞' })) : null,
      el('div.tog-row',
        el('button.btn.sm', { onclick: () => tools.validationDialog() }, el('span', { html: icon('dropdown', 14) }), t(v ? 'Edit…' : 'Dropdown or checkbox…')),
        !v ? el('button.btn.sm', { onclick: () => act.quickCheckbox() }, el('span', { html: icon('check', 14) }), t('Checkboxes')) : null));

    // Statistics of the selection
    const stats = this.stats(d, sel);
    const statSec = stats ? this.section('Selection', el('dl.stats', ...stats.flatMap(([k, val]) => [el('dt', t(k)), el('dd', val)]))) : null;

    this.root.replaceChildren(head, ...(pivot ? [this.pivotTabs()] : []), el('div.insp-scroll', numSec, fontSec, alignSec, borderSec, cfSec, valSec, statSec));
  }

  tog(ic, tip, fn, on = false, key) {
    return el('button.tog', { type: 'button', 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), 'aria-pressed': String(!!on), html: icon(ic, 16), onclick: fn });
  }

  stats(d, sel) {
    const s = d.sheet;
    let sum = 0, n = 0, count = 0, min = Infinity, max = -Infinity;
    const big = (sel.r2 - sel.r1 + 1) * (sel.c2 - sel.c1 + 1) > 400000;
    if (sel.r1 === sel.r2 && sel.c1 === sel.c2) return null;
    if (big) {
      for (const [k, cell] of s.cells) {
        const i = k.indexOf(':'), r = +k.slice(0, i), c = +k.slice(i + 1);
        if (r < sel.r1 || r > sel.r2 || c < sel.c1 || c > sel.c2) continue;
        const v = cell.value;
        if (v === null || v === '' || cell.raw == null && cell.formula == null) continue;
        count++;
        if (typeof v === 'number') { sum += v; n++; if (v < min) min = v; if (v > max) max = v; }
      }
    } else {
      const u = d.usedRange();
      for (let r = sel.r1; r <= Math.min(sel.r2, u.r2); r++) for (let c = sel.c1; c <= Math.min(sel.c2, u.c2); c++) {
        if (d.isRowHidden(r)) continue;
        const cell = s.cells.get(key(r, c));
        if (!cell || cell.raw == null && cell.formula == null) continue;
        const v = cell.value;
        if (v === null || v === '') continue;
        count++;
        if (typeof v === 'number') { sum += v; n++; if (v < min) min = v; if (v > max) max = v; }
      }
    }
    const fmt = d.getCell(d.activeCell.r, d.activeCell.c)?.fmt;
    const f = x => formatRender(x, fmt && !/%|@/.test(fmt) ? fmt : null).text;
    const rows = [['Count', count.toLocaleString()]];
    if (n) rows.push(['Sum', f(+sum.toPrecision(15))], ['Average', f(+(sum / n).toPrecision(12))], ['Min', f(min)], ['Max', f(max)], ['Numbers', n.toLocaleString()]);
    return rows;
  }

  renderChart(ch) {
    const d = this.doc;
    const set = (patch, label = 'Edit chart') => d.change(label, () => Object.assign(d.sheet.charts.find(c => c.id === ch.id), patch));
    const title = el('input.input', { value: ch.title || '', placeholder: t('Chart title') });
    title.addEventListener('change', () => set({ title: title.value }));
    const range = el('input.input.mono', { value: ch.range, spellcheck: false });
    range.addEventListener('change', () => set({ range: range.value.trim(), values: undefined, pivot: undefined, names: undefined, seriesBy: undefined }));
    const types = el('div.tog-row', CHART_TYPES.map(([v, label, ic]) => this.tog(ic, label, () => set({ type: v, ...(/pie|donut/.test(v) !== /pie|donut/.test(ch.type) ? { colors: undefined } : {}) }), ch.type === v)));
    const pal = el('div.ch-palettes', Object.entries(PALETTES).map(([k, cols]) => el('button.ch-pal', { type: 'button', 'aria-pressed': String((ch.palette || 'forest') === k), 'data-tip': paletteName(k), onclick: () => set({ palette: k, colors: undefined }) }, cols.slice(0, 5).map(c => el('span', { style: { background: c } })))));
    const num = (k, label) => {
      const i = el('input.input.num', { type: 'number', value: Math.round(ch[k]), min: k === 'w' ? 160 : k === 'h' ? 110 : 0 });
      i.addEventListener('change', () => set({ [k]: Math.max(+i.min, +i.value || 0) }, k === 'w' || k === 'h' ? 'Resize chart' : 'Move chart'));
      return el('label.unit', el('span', label), i);
    };
    if (ch.type === 'object') {
      this.root.replaceChildren(
        el('div.insp-title', el('span', t('Object')), el('div.grow'), el('button.icon-btn.sm.m-only', { 'aria-label': t('Close'), html: icon('close', 16), onclick: () => emit('close-sheets') })),
        el('div.insp-scroll',
          this.section(null, el('p.insp-help.tight', t('This came with the Excel file and is saved with it unchanged. You can move, resize or delete it.'))),
          this.section('Position & size', el('div.xywh', num('x', 'X'), num('y', 'Y'), num('w', 'W'), num('h', 'H'))),
          this.section(null, el('button.btn.sm', { onclick: () => emit('chart-delete', ch.id) }, el('span', { html: icon('trash', 14) }), t('Delete')))));
      return;
    }
    this.root.replaceChildren(
      el('div.insp-title', el('span', t('Chart')), el('div.grow'), el('button.icon-btn.sm.m-only', { 'aria-label': t('Close'), html: icon('close', 16), onclick: () => emit('close-sheets') })),
      el('div.insp-scroll',
        this.section('Chart type', types),
        this.section('Data', el('label.field', el('span.field-label', t('Data range')), range), ch.values ? el('p.insp-help.tight', t('Values: {range}', { range: ch.values })) : null),
        this.section('Look', el('label.field', el('span.field-label', t('Title')), title), el('div.field', el('span.field-label', t('Colours')), pal),
          el('div.check-col',
            this.check('Legend', ch.legend !== false, v => set({ legend: v })),
            this.check('Data labels', !!ch.labels, v => set({ labels: v })),
            this.check('Stacked', !!ch.stacked, v => set({ stacked: v })))),
        this.section('Position & size', el('div.xywh', num('x', 'X'), num('y', 'Y'), num('w', 'W'), num('h', 'H'))),
        this.section(null, el('div.tog-row',
          el('button.btn.sm', { onclick: () => tools.chartDialog({ id: ch.id }) }, el('span', { html: icon('edit', 14) }), t('Edit…')),
          el('button.btn.sm', { onclick: () => tools.chartDialog({ id: ch.id, exportOnly: true }) }, el('span', { html: icon('download', 14) }), t('Export…')),
          el('button.btn.sm', { onclick: () => emit('chart-delete', ch.id) }, el('span', { html: icon('trash', 14) }), t('Delete'))))));
  }

  check(label, value, fn) {
    const i = el('input', { type: 'checkbox', checked: value });
    i.addEventListener('change', () => fn(i.checked));
    return el('label.check', i, el('span', t(label)));
  }
}

export { MAX_ROWS, MAX_COLS, FErr };
