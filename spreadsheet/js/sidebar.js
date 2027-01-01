// sidebar.js
// Left sidebar: Templates, Sheets & named ranges, and Charts.

import { state, emit, on } from './store.js';
import { el, showMenu, confirmDialog, promptDialog, swatch } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TEMPLATES } from './templates.js';
import { CHART_TYPES, chartData, renderChart } from './charts.js';
import { rangeAddr, quoteSheet } from './formula.js';
import * as tools from './tools.js';

export const TAB_COLORS = ['#16a34a', '#0ea5e9', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#64748b'];

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('sheetstudio.sidetab') || 'sheets';
    this.doc = null;
    const tabs = [
      ['templates', 'template', 'Templates'],
      ['sheets', 'sheets', 'Sheets & ranges'],
      ['charts', 'chartBar', 'Charts'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { templates: el('div.side-view.tpl-view'), sheets: el('div.side-view.sheets-view'), charts: el('div.side-view.charts-view') };
    const head = (title, buttons = []) => el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn })));
    const headers = {
      templates: head('Templates', [['template', 'Template gallery', () => tools.templateGallery()]]),
      sheets: head('Sheets & ranges', [['sheetAdd', 'Add sheet', () => emit('sheet-add')], ['name', 'Define name', () => tools.defineNameDialog()]]),
      charts: head('Charts', [['plus', 'Create chart', () => tools.chartDialog()]]),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, headers[id], this.views[id]));
    this.renderTemplates();
    on('sheet', () => this.render());
    on('chart-select', () => this.tab === 'charts' && this.markChart());
    this.show(this.tab);
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('sheetstudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.render();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), 120); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  render() {
    if (this.tab === 'sheets') this.renderSheets();
    if (this.tab === 'charts') this.renderCharts();
  }

  // ─── Templates ─────────────────────────────────────────────────────────────

  renderTemplates() {
    const v = this.views.templates;
    v.replaceChildren(
      el('p.side-note', t('Ready-made workbooks with working formulas, dropdowns and charts. Each opens in a new tab.')),
      el('div.tpl-list',
        el('button.tpl-item', { onclick: () => tools.newBlank() }, el('span.tpl-ic', { html: icon('filePlus', 18) }), el('span', el('strong', t('Blank workbook')), el('em', t('An empty sheet to start from scratch')))),
        ...TEMPLATES.map(tpl => el('button.tpl-item', { onclick: () => tools.newFromTemplate(tpl.id) },
          el('span.tpl-ic', { html: icon(tpl.icon, 18) }), el('span', el('strong', t(tpl.name)), el('em', t(tpl.desc)))))),
      el('button.btn.block', { onclick: () => tools.templateGallery() }, t('Browse with previews…')));
  }

  // ─── Sheets & ranges ───────────────────────────────────────────────────────

  renderSheets() {
    const v = this.views.sheets, d = this.doc;
    if (!d) { v.replaceChildren(); return; }
    const sheetItems = d.sheets.map((s, i) => {
      const used = d.usedRange(s);
      const cells = [...s.cells.values()].filter(c => c.raw != null || c.formula != null).length;
      const item = el(`div.sh-item${s.id === d.activeSheetId ? '.on' : ''}`, { draggable: true, dataset: { id: s.id } },
        el('span.sh-color', { style: { background: s.tabColor || 'transparent' } }),
        el('span.sh-ic', { html: icon(s.hidden ? 'eyeOff' : 'grid', 16) }),
        el('span.sh-body', el('span.sh-name', s.name), el('span.sh-meta', cells ? t('{n} cells · {range}', { n: cells.toLocaleString(), range: rangeAddr(used) }) : t('Empty'))),
        el('button.icon-btn.sm.sh-more', { 'data-tip': 'More', 'aria-label': t('More'), 'data-menu-trigger': '', html: icon('more', 16), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); showMenu(this.sheetMenu(s), r.left, r.bottom + 2); } }));
      item.addEventListener('click', () => this.viewer.showSheet(s.id));
      item.addEventListener('dblclick', () => this.renameSheet(s));
      item.addEventListener('contextmenu', e => { e.preventDefault(); showMenu(this.sheetMenu(s), e.clientX, e.clientY); });
      item.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-sheet', s.id); });
      item.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-sheet')) { e.preventDefault(); item.classList.add('drop'); } });
      item.addEventListener('dragleave', () => item.classList.remove('drop'));
      item.addEventListener('drop', e => { e.preventDefault(); item.classList.remove('drop'); const src = d.sheetById(e.dataTransfer.getData('text/x-sheet')); if (src && src !== s) d.change('Move sheet', () => d.moveSheet(src, i)); });
      return item;
    });
    const names = Object.entries(d.names);
    const nameItems = names.map(([k, n]) => el('div.nm-item',
      el('span.nm-ic', { html: icon('name', 15) }),
      el('button.nm-body', { onclick: () => this.viewer.gotoName(n.label || k) }, el('strong', n.label || k), el('span', `${quoteSheet(n.sheet)}!${rangeAddr(n)}`)),
      el('button.icon-btn.sm', { 'data-tip': 'Delete name', 'aria-label': t('Delete name'), html: icon('trash', 14), onclick: () => d.change('Delete name', () => { delete d.names[k]; d.structural = true; }) })));
    const sel = d.selection;
    v.replaceChildren(
      el('div.side-sec', el('div.side-sub', t('Sheets')), ...sheetItems,
        el('button.btn.sm.block', { onclick: () => emit('sheet-add') }, el('span', { html: icon('sheetAdd', 14) }), t('Add sheet'))),
      el('div.side-sec', el('div.side-sub', t('Named ranges')),
        names.length ? nameItems : el('p.side-note', t('Give a range a name to use it in formulas, like =SUM(Sales).')),
        el('button.btn.sm.block', { onclick: () => tools.defineNameDialog() }, el('span', { html: icon('name', 14) }), t('Name the selection ({range})', { range: rangeAddr(sel) }))),
      ...[this.rulesSection(d)].filter(Boolean));
  }

  rulesSection(d) {
    const s = d.sheet;
    const cf = s.conditionalRules.map(r => el('div.nm-item',
      el('span.nm-ic', { html: icon('condFormat', 15) }),
      el('button.nm-body', { onclick: () => { this.viewer.select(r.range); tools.cfDialog(r); } }, el('strong', t((tools.CF_TYPES.find(x => x[0] === r.type) || [, r.type])[1])), el('span', rangeAddr(r.range))),
      el('button.icon-btn.sm', { 'data-tip': 'Delete rule', 'aria-label': t('Delete rule'), html: icon('trash', 14), onclick: () => d.change('Delete rule', () => { s.conditionalRules = s.conditionalRules.filter(x => x.id !== r.id); }) })));
    const vals = s.validations.map(x => el('div.nm-item',
      el('span.nm-ic', { html: icon(x.type === 'checkbox' ? 'check' : x.type === 'list' ? 'dropdown' : 'validation', 15) }),
      el('button.nm-body', { onclick: () => this.viewer.select(x.range) }, el('strong', t(x.type === 'list' ? 'Dropdown list' : x.type === 'checkbox' ? 'Checkbox' : x.type === 'other' ? 'Rule from Excel' : 'Number range')), el('span', rangeAddr(x.range))),
      el('button.icon-btn.sm', { 'data-tip': 'Remove validation', 'aria-label': t('Remove validation'), html: icon('trash', 14), onclick: () => d.change('Remove validation', () => { s.validations = s.validations.filter(y => y.id !== x.id); }) })));
    if (!cf.length && !vals.length) return null;
    return el('div.side-sec', el('div.side-sub', t('Rules on this sheet')), ...cf, ...vals);
  }

  sheetMenu(s) {
    const d = this.doc;
    return [
      { label: 'Rename…', icon: 'rename', action: () => this.renameSheet(s) },
      { label: 'Duplicate', icon: 'copy', action: () => { d.change('Duplicate sheet', () => d.duplicateSheet(s)); this.viewer.renderTabs(); } },
      { label: 'Tab colour', icon: 'palette', submenu: [{ label: 'No colour', action: () => d.change('Tab colour', () => { s.tabColor = null; }) }, ...TAB_COLORS.map(c => ({ label: c, raw: true, svg: swatch(c), action: () => d.change('Tab colour', () => { s.tabColor = c; }) }))] },
      { label: 'Move left', icon: 'chevronLeft', disabled: d.sheets.indexOf(s) === 0, action: () => d.change('Move sheet', () => d.moveSheet(s, d.sheets.indexOf(s) - 1)) },
      { label: 'Move right', icon: 'chevronRight', disabled: d.sheets.indexOf(s) === d.sheets.length - 1, action: () => d.change('Move sheet', () => d.moveSheet(s, d.sheets.indexOf(s) + 1)) },
      '-',
      { label: 'Export this sheet as CSV', icon: 'csv', action: () => this.actions.exportSheetCsv(s) },
      '-',
      { label: 'Delete sheet', icon: 'trash', disabled: d.sheets.length < 2, action: () => this.deleteSheet(s) },
    ];
  }

  async renameSheet(s) {
    const name = await promptDialog('Rename sheet', 'Sheet name', s.name);
    if (!name || name.trim() === s.name) return;
    const clean = name.trim().replace(/[\\/?*[\]:]/g, '').slice(0, 31);
    if (this.doc.sheetByName(clean) && this.doc.sheetByName(clean) !== s) { emit('status', t('A sheet named "{name}" already exists.', { name: clean })); return; }
    this.doc.change('Rename sheet', () => this.doc.renameSheet(s, clean));
  }

  async deleteSheet(s) {
    const d = this.doc;
    if (d.sheets.length < 2) return;
    const empty = ![...s.cells.values()].some(c => c.raw != null || c.formula != null);
    if (!empty && !(await confirmDialog('Delete sheet?', t('"{name}" and everything on it will be deleted. You can undo this.', { name: s.name }), { ok: 'Delete', danger: true }))) return;
    const i = d.sheets.indexOf(s);
    const next = d.sheets[i + 1] || d.sheets[i - 1];
    if (s.id === d.activeSheetId) this.viewer.showSheet(next.id);
    d.change('Delete sheet', () => d.deleteSheet(s));
  }

  // ─── Charts ────────────────────────────────────────────────────────────────

  renderCharts() {
    const v = this.views.charts, d = this.doc;
    if (!d) { v.replaceChildren(); return; }
    const s = d.sheet;
    const quick = el('div.chq', CHART_TYPES.map(([type, label, ic]) => el('button.chq-btn', { 'data-tip': label, 'aria-label': t(label), html: icon(ic, 20), onclick: () => tools.chartDialog({ type }) })));
    const items = s.charts.filter(ch => ch.type !== 'object').map(ch => {
      const data = chartData(d, { ...ch, sheetId: s.id });
      const thumb = el('div.chl-thumb', { html: renderChart(data, { ...ch, w: ch.w, h: ch.h }) });
      thumb.firstChild?.setAttribute('width', '100%');
      thumb.firstChild?.setAttribute('height', '100%');
      const item = el(`div.chl-item${this.viewer.selChart === ch.id ? '.on' : ''}`, { dataset: { id: ch.id } },
        thumb,
        el('div.chl-foot', el('span.chl-name', ch.title || t((CHART_TYPES.find(x => x[0] === ch.type) || [, 'Chart'])[1])), el('span.chl-range', ch.range),
          el('button.icon-btn.sm', { 'data-tip': 'Edit chart', 'aria-label': t('Edit chart'), html: icon('edit', 14), onclick: e => { e.stopPropagation(); tools.chartDialog({ id: ch.id }); } }),
          el('button.icon-btn.sm', { 'data-tip': 'Delete chart', 'aria-label': t('Delete chart'), html: icon('trash', 14), onclick: e => { e.stopPropagation(); emit('chart-delete', ch.id); } })));
      item.addEventListener('click', () => this.actions.revealChart(ch.id));
      return item;
    });
    v.replaceChildren(
      el('div.side-sec', el('div.side-sub', t('New chart from the selection')), quick,
        el('p.side-note', t('Select a table (labels in the first column, numbers next to it) and pick a chart type. Charts update as you edit.'))),
      el('div.side-sec', el('div.side-sub', t('Charts on this sheet')),
        items.length ? el('div.chl-list', items) : el('p.side-note', t('No charts on this sheet yet.'))));
  }

  markChart() {
    this.views.charts.querySelectorAll('.chl-item').forEach(n => n.classList.toggle('on', n.dataset.id === this.viewer.selChart));
  }
}

export { state };
