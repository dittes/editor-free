// pivot-ui.js
// Everything you see of pivot tables besides the cells: the "Create pivot
// table" dialog with suggestions, the field panel in the inspector, the filter
// dialog, details behind a value, and charts from a pivot.

import { state, emit } from './store.js';
import { el, dialog, toast, field, segmented, checkboxEl, showMenu, promptDialog, plainSelect } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { uid } from './doc.js';
import { FORMATS, render } from './format.js';
import { key, addr, rangeAddr, parseRange, quoteSheet } from './formula.js';
import {
  AGGS, SHOW_AS, GROUPS, DEFAULT_OPTS, ZONES, compute, newPivot, sourceFields, suggest, openBelow, fieldNames, fieldItems, itemText, isShown, fieldKey,
  axisName, valueName, addField, removeField, autoAdd, dateGroups, usesOf, recordsAt, cellAt, chartRange,
} from './pivot.js';

let app = null;
export function initPivots(a) { app = a; }
const doc = () => app.doc;

export const lockedNote = () => toast(t('These cells belong to a pivot table and are calculated. Change the source data or the fields in the panel.'), { timeout: 4200 });

const errorText = p => {
  const code = p.error?.code;
  if (code === 'blocked') return t('There is no room for the pivot table: {cell} is in the way. Clear it, or move the pivot table.', { cell: p.error.at });
  if (code === 'big') return t('The result is too large. Move a field with many different entries to the filters.');
  if (code === 'source') return t('The source data can’t be found. Choose the range again.');
  return '';
};

// ─── Creating ─────────────────────────────────────────────────────────────────

/** "Sheet1!A1:D20", "A1:D20" or a range name → {sheet, r1, c1, r2, c2}. */
function parseSource(d, text) {
  let s = String(text).trim().replace(/\$/g, '').replace(/^=/, ''), sheet = d.sheet;
  const name = d.names[s.toUpperCase()];
  if (name) return { sheet: name.sheet, r1: name.r1, c1: name.c1, r2: name.r2, c2: name.c2 };
  const bang = s.lastIndexOf('!');
  if (bang > 0) { sheet = d.sheetByName(s.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'")); s = s.slice(bang + 1); }
  const rg = parseRange(s);
  if (!sheet || !rg) return null;
  const u = d.usedRange(sheet);
  return { sheet: sheet.name, r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, u.r2), c2: Math.min(rg.c2, u.c2) };
}
const sourceText = src => (src.sheet ? `${quoteSheet(src.sheet)}!${rangeAddr(src)}` : '');

/** The table around the cursor, without title rows above its header. */
function guessSource(d) {
  const s = d.selection, u = d.usedRange();
  let rg = s.r1 !== s.r2 && (s.c1 !== s.c2 || s.r2 - s.r1 > 1) ? { r1: s.r1, c1: s.c1, r2: Math.min(s.r2, u.r2), c2: Math.min(s.c2, u.c2) } : app.viewer.currentRegion(s.r1, s.c1);
  if (!rg || rg.r1 === rg.r2) {
    const all = d.dataRange();
    if (!all) return null;
    // Nothing useful at the cursor: take the block with the most rows, starting from its last column of data
    rg = app.viewer.currentRegion(all.r2, all.c1) || all;
    for (let r = all.r2; r >= all.r1; r--) { const b = d.value(r, all.c1) !== null ? app.viewer.currentRegion(r, all.c1) : null; if (b && b.r2 - b.r1 > rg.r2 - rg.r1) rg = b; if (b) r = b.r1; }
  }
  // A title in the first cell only is not the header row
  const width = r => { let n = 0; for (let c = rg.c1; c <= rg.c2; c++) if (d.value(r, c) !== null) n++; return n; };
  const full = rg.c2 - rg.c1 + 1;
  let r1 = rg.r1;
  while (full > 1 && r1 < rg.r2 - 1 && r1 < rg.r1 + 6 && width(r1) < Math.max(2, full * 0.6)) r1++;
  return { sheet: d.sheet.name, ...rg, r1: width(r1) >= 2 || full === 1 ? r1 : rg.r1 };
}

/** A small picture of what a definition gives. */
function preview(d, src, def) {
  const p = newPivot({ ...def, src: { ...src }, auto: false, at: { r: 0, c: 0 } });
  const lay = compute(d, p);
  const box = el('div.pv-mini');
  if (lay.error || lay.empty) return box;
  const rows = Math.min(7, lay.h), cols = Math.min(4, lay.w);
  box.style.gridTemplateColumns = `minmax(0,1.3fr) ${'minmax(0,1fr) '.repeat(cols - 1)}`;
  const at = new Map(lay.cells.map(x => [`${x.r}:${x.c}`, x]));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = at.get(`${r}:${c}`), head = r < lay.top + lay.H;
    box.append(el(`span${head ? '.h' : ''}${x?.style?.b ? '.b' : ''}${c ? '.n' : ''}`, { style: { paddingLeft: x?.style?.indent ? `${4 + x.style.indent * 8}px` : '' } }, x && x.value !== null ? render(x.value, x.fmt).text : '\u00a0'));
  }
  return box;
}

export async function pivotDialog() {
  const d = doc();
  if (!d) return;
  if (app.viewer.editing) app.viewer.commitEdit(0, 0);
  const here = d.pivotAt(d.activeCell.r, d.activeCell.c);
  if (here) { showPanel(); return; }
  let src = guessSource(d), options = [], pick = 0, place = 'new';
  const range = el('input.input.mono', { value: src ? sourceText(src) : '', spellcheck: false, 'aria-label': t('Source data') });
  const target = el('input.input.mono', { value: `${quoteSheet(d.sheet.name)}!${addr(0, Math.min(d.usedRange().c2 + 2, 16000))}`, spellcheck: false, hidden: true, 'aria-label': t('First cell') });
  const cards = el('div.pv-cards', { role: 'radiogroup', 'aria-label': t('Start with') });
  const note = el('p.dlg-hint');
  const mark = () => cards.querySelectorAll('.pv-card').forEach((b, i) => b.setAttribute('aria-checked', String(i === pick)));
  const draw = () => {
    src = parseSource(d, range.value);
    const good = src && src.r2 > src.r1;
    range.setAttribute('aria-invalid', String(!good));
    const fields = good ? sourceFields(d, src) : [];
    options = good ? [...suggest(fields), { title: t('Empty, I choose the fields'), def: null }] : [];
    pick = 0;
    note.textContent = good ? t('{rows} rows, {cols} columns. The first row holds the column titles.', { rows: (src.r2 - src.r1).toLocaleString(), cols: src.c2 - src.c1 + 1 }) : t('Choose a table with a title row and at least one row of data, like A1:F200.');
    cards.replaceChildren(...options.map((o, i) => el('button.pv-card', { type: 'button', role: 'radio', onclick: () => { pick = i; mark(); }, ondblclick: () => box.querySelector('.dlg-footer .primary').click() },
      el('strong', o.title), o.def ? preview(d, src, o.def) : el('div.pv-mini.none', { html: icon('pivot', 34) }))));
    mark();
  };
  let box = null, timer = 0;
  range.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 250); });
  draw();
  const res = await dialog({
    title: 'Create pivot table', width: 760, className: 'pv-dialog',
    body: el('div.stack',
      field('Source data', range), note,
      el('div.field', el('span.field-label', t('Start with')), cards),
      el('div.pv-place', el('span.field-label', t('Place it on')), segmented([['new', 'A new sheet'], ['here', 'An existing sheet']], place, v => { place = v; target.hidden = v === 'new'; if (v !== 'new') target.focus(); }), target)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    onOpen: b => { box = b; },
    validate: () => {
      clearTimeout(timer);
      const was = pick, before = range.value;
      if (!src || sourceText(src) !== sourceText(parseSource(d, before) || { sheet: '' })) { draw(); pick = Math.min(was, options.length - 1); }
      if (!src || src.r2 <= src.r1) { toast(t('Choose a table with a title row and at least one row of data, like A1:F200.'), { kind: 'warn' }); return false; }
      if (place === 'here' && !cellOf(target.value)) { toast(t('"{ref}" is not a cell, range or name.', { ref: target.value }), { kind: 'warn' }); return false; }
      return true;
    },
  });
  if (!res) return;
  const def = options[pick]?.def || {};
  const spot = place === 'here' ? cellOf(target.value) : null;
  createPivot(d, src, def, spot);
}

/** "Sheet1!H2" → {sheet, r, c}. */
function cellOf(text) {
  const d = doc();
  let s = String(text).trim().replace(/\$/g, ''), sheet = d.sheet;
  const bang = s.lastIndexOf('!');
  if (bang > 0) { sheet = d.sheetByName(s.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'")); s = s.slice(bang + 1); }
  const rg = parseRange(s);
  return sheet && rg ? { sheet, r: rg.r1, c: rg.c1 } : null;
}

/** Adds a pivot to the workbook and shows it. spot: {sheet, r, c}, or null for a new sheet. */
export function createPivot(d, src, def = {}, spot = null) {
  let p, home;
  d.change('Create pivot table', () => {
    const from = d.sheetByName(src.sheet);
    home = spot?.sheet || d.addSheet(t('Pivot'), d.sheets.indexOf(from) + 1);
    p = newPivot({ ...def, name: d.uniquePivotName(), src: { ...src }, auto: openBelow(from, src), at: { r: spot?.r || 0, c: spot?.c || 0 } });
    p.dirty = true;
    home.pivots.push(p);
  });
  if (p.error) {
    toast(errorText(p), { kind: 'warn', timeout: 7000 });
    app.undo();
    return null;
  }
  app.viewer.showSheet(home.id);
  app.viewer.selectCell(p.at.r, p.at.c);
  showPanel();
  return p;
}

function showPanel() {
  state.pivotTab = 'pivot';
  if (document.body.classList.contains('mobile')) {
    if (!document.body.classList.contains('insp-open')) app.actions.toggleInspector();
  } else if (document.body.classList.contains('insp-collapsed')) app.actions.toggleInspector();
  emit('selection');
}

// ─── Editing a pivot ──────────────────────────────────────────────────────────

/** One undoable change to a pivot's definition. */
export function editPivot(id, label, fn) {
  const d = doc(), hit = d.pivotById(id);
  if (!hit) return;
  document.activeElement?.closest?.('.inspector') && document.activeElement.blur();
  d.change(label, () => { fn(hit.pivot); hit.pivot.dirty = true; });
  const p = hit.pivot;
  if (p.error) toast(errorText(p), { kind: 'warn', timeout: 6000 });
  // The table may have shrunk away from under the cursor
  if (d.sheet === hit.sheet && !d.pivotAt(d.activeCell.r, d.activeCell.c)) app.viewer.select({ r1: p.at.r, c1: p.at.c, r2: p.at.r, c2: p.at.c }, undefined, { scroll: false });
}

export async function filterDialog(id, x) {
  const d = doc(), hit = d.pivotById(id);
  if (!hit) return;
  const p = hit.pivot, k = fieldKey(x), items = fieldItems(d, p, x), on = new Set(items.filter(it => isShown(p.sel[k], it.key)).map(it => it.key));
  const list = el('div.fm-list.pv-items'), search = el('input.input', { type: 'search', placeholder: t('Search') });
  const count = el('span.dlg-hint');
  const tell = () => { count.textContent = t('{n} of {total} shown', { n: on.size, total: items.length }); };
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const show = items.filter(it => !q || itemText(it).toLowerCase().includes(q)).slice(0, 1000);
    list.replaceChildren(...show.map(it => {
      const i = el('input', { type: 'checkbox', checked: on.has(it.key) });
      i.addEventListener('change', () => { if (i.checked) on.add(it.key); else on.delete(it.key); tell(); });
      return el('label.check', i, el('span.pv-item', itemText(it)), el('em', it.n.toLocaleString()));
    }));
    tell();
  };
  const visible = () => { const q = search.value.trim().toLowerCase(); return items.filter(it => !q || itemText(it).toLowerCase().includes(q)); };
  search.addEventListener('input', draw);
  draw();
  const res = await dialog({
    title: t('Filter: {field}', { field: axisName(x, fieldNames(d, p.src)) }), width: 380,
    body: el('div.stack', search,
      el('div.chip-row', el('button.chip', { type: 'button', onclick: () => { visible().forEach(it => on.add(it.key)); draw(); } }, t('Select all')), el('button.chip', { type: 'button', onclick: () => { visible().forEach(it => on.delete(it.key)); draw(); } }, t('Select none')), count),
      list),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    validate: () => { if (!on.size) toast(t('Keep at least one entry.'), { kind: 'warn' }); return on.size > 0; },
  });
  if (!res) return;
  editPivot(id, 'Filter pivot table', q => {
    if (on.size === items.length) delete q.sel[k];
    else if (on.size === 1 && q.filters.some(f => fieldKey(f) === k)) q.sel[k] = { only: [...on] };
    else q.sel[k] = { hide: items.filter(it => !on.has(it.key)).map(it => it.key) };
  });
}

/** Sort buttons inside a pivot sort its rows by the column the cursor is in. */
export function sortPivot(p, desc) {
  const d = doc(), a = d.activeCell, x = cellAt(d, p, a.r, a.c);
  const val = x ? (x.vi >= 0 ? x.vi : x.head ?? -1) : -1;
  editPivot(p.id, desc ? 'Sort Z to A' : 'Sort A to Z', q => {
    const inCols = x?.axis && q.cols.some(f => fieldKey(f) === fieldKey(x.axis));
    const list = inCols ? q.cols : q.rows;
    if (val >= 0 && q.values[val]) { if (q.rows.length) q.rows.at(-1).sort = { by: q.values[val].id, desc }; return; }
    const f = (x?.axis && list.find(y => fieldKey(y) === fieldKey(x.axis))) || list[0];
    if (f) f.sort = { by: 'label', desc };
  });
}

/** Opens the source rows behind a value on a sheet of their own. */
export function showDetails(p, r, c) {
  const d = doc(), rows = recordsAt(d, p, r, c);
  if (!rows?.length) { emit('status', t('Pick a value in the pivot table to see the rows behind it.')); return false; }
  const src = p.src, from = d.sheetByName(src.sheet);
  let s;
  d.change('Show details', () => {
    s = d.addSheet(t('Details'), d.sheets.indexOf(d.sheet) + 1);
    [src.r1, ...rows].forEach((sr, i) => {
      for (let cc = src.c1; cc <= src.c2; cc++) {
        const cell = from.cells.get(key(sr, cc));
        if (!cell) continue;
        const v = cell.value;
        d.setCell(i, cc - src.c1, { raw: cell.formula != null ? (v === null ? null : render(v, null).text) : cell.raw, value: v, formula: null, fmt: cell.fmt, style: i ? {} : { b: true } }, s);
      }
    });
    for (let cc = src.c1; cc <= src.c2; cc++) if (from.colWidths[cc]) s.colWidths[cc - src.c1] = from.colWidths[cc];
    s.frozen = { rows: 1, cols: 0 };
  });
  app.viewer.showSheet(s.id);
  emit('status', t('{n} source rows', { n: rows.length.toLocaleString() }));
  return true;
}

export function pivotChart(p) {
  const d = doc(), hit = d.pivotById(p.id), lay = compute(d, p);
  if (!hit || lay.error || !lay.values.length || !lay.lines.length) { toast(t('Add a value field first.'), { kind: 'warn' }); return; }
  const v = app.viewer, id = uid('c');
  const overTime = lay.rows.some(x => x.g || lay.column(x.f).kind === 'date');
  v.axes();
  const x = Math.round(v.cols.pos(p.out.c2 + 1) / v.zoom + 24), y = Math.round(v.rows.pos(p.at.r) / v.zoom + 8);
  d.change('Insert chart', () => {
    hit.sheet.charts.push({ id, pivot: p.id, type: overTime ? 'line' : 'column', range: chartRange(hit.sheet, hit.sheet, p, lay), title: lay.vnames.length === 1 ? lay.vnames[0] : '', legend: lay.leaves.filter(q => q.t !== 'grand').length > 1, palette: 'forest', x, y, w: 480, h: 300 });
  });
  v.selectChart(id);
}

export function removePivot(p) {
  const d = doc(), hit = d.pivotById(p.id);
  if (hit) d.change('Delete pivot table', () => d.deletePivot(hit.pivot, hit.sheet));
}

export function pivotMenu(p, r, c) {
  const x = cellAt(doc(), p, r, c), fld = x?.axis || x?.filter;
  return [
    { label: 'Pivot table fields', icon: 'pivot', action: showPanel },
    { label: 'Show the rows behind this value', icon: 'search', disabled: !(x && x.vi >= 0 && x.value !== null), action: () => showDetails(p, r, c) },
    fld ? { label: 'Filter entries…', icon: 'filter', action: () => filterDialog(p.id, fld) } : null,
    { label: 'Sort A to Z', icon: 'sortAsc', action: () => sortPivot(p, false) },
    { label: 'Sort Z to A', icon: 'sortDesc', action: () => sortPivot(p, true) },
    { label: 'Create chart…', icon: 'chartBar', action: () => pivotChart(p) },
    { label: 'Delete pivot table', icon: 'trash', action: () => removePivot(p) },
  ];
}

// ─── Field panel ──────────────────────────────────────────────────────────────

const ZONE_NAMES = { filters: 'Filters', cols: 'Columns', rows: 'Rows', values: 'Values' };
const ZONE_ICONS = { filters: 'filter', cols: 'colInsert', rows: 'rowInsert', values: 'sigma' };
const KIND_ICONS = { number: 'hash2', date: 'calendar', text: 'name' };
let dragged = null;

export function pivotPanel(d, p, section) {
  const src = d.sheetByName(p.src.sheet), fields = src ? sourceFields(d, p.src) : [];
  const names = fields.map(f => f.name), byF = new Map(fields.map(f => [f.f, f]));
  const edit = (label, fn) => editPivot(p.id, label, fn);
  const drop = (zone, at) => {
    const x = dragged;
    dragged = null;
    if (!x) return;
    edit('Move field', q => {
      const fld = byF.get(x.f);
      if (x.zone === zone) { const [it] = q[zone].splice(x.i, 1); q[zone].splice(at > x.i ? at - 1 : at, 0, it); return; }
      place(q, x, zone, at, fld);
    });
  };
  /** Moves a chip (or a field from the list) to another zone. */
  const place = (q, x, zone, at, fld) => {
    if (x.zone === 'values') removeField(q, 'values', x.i);
    if (x.zone && x.zone !== 'values' && zone !== 'values') {
      const it = q[x.zone][x.i], sel = q.sel[fieldKey(it)];
      const moved = addField(q, zone, fld, { g: it.g || null, at });
      if (it.sort) moved.sort = it.sort;
      if (sel) q.sel[fieldKey(moved)] = sel;
      return;
    }
    if (x.zone && x.zone !== 'values') removeField(q, x.zone, x.i);
    if (zone === 'values' || fld.kind !== 'date' || x.zone) { addField(q, zone, fld, { at }); return; }
    // Years go above months, wherever the date is dropped
    (zone === 'filters' ? [null] : dateGroups(fld)).forEach((g, i) => addField(q, zone, fld, { g, at: at === null ? null : at + i }));
  };

  // Fields
  const list = fields.map(f => {
    const uses = usesOf(p, f.f), box = el('input', { type: 'checkbox', checked: uses.length > 0 });
    box.addEventListener('change', () => edit(box.checked ? 'Add field' : 'Remove field', q => {
      if (box.checked) autoAdd(q, f);
      else for (const z of ZONES) for (let i = q[z].length - 1; i >= 0; i--) if (q[z][i].f === f.f) removeField(q, z, i);
    }));
    const addTo = zone => edit('Add field', q => place(q, { f: f.f, zone: null }, zone, null, f));
    const row = el('div.pv-field', { draggable: 'true', dataset: { f: f.f } },
      el('label.check', box, el('span.pv-kind', { html: icon(KIND_ICONS[f.kind], 14) }), el('span.pv-fname', f.name)),
      el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Add to…', 'aria-label': t('Add to…'), 'data-menu-trigger': '', html: icon('plus', 14), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(['rows', 'cols', 'values', 'filters'].map(z => ({ label: ZONE_NAMES[z], icon: ZONE_ICONS[z], action: () => addTo(z) })), r.right, r.bottom + 2, { align: 'right' }); } }));
    row.addEventListener('dragstart', e => { dragged = { f: f.f, zone: null }; e.dataTransfer.setData('text/x-pivot', f.name); e.dataTransfer.effectAllowed = 'copyMove'; });
    row.addEventListener('dragend', () => { dragged = null; });
    return row;
  });

  // Zones with their chips
  const zone = z => {
    const chips = p[z].filter(x => byF.has(x.f)).map(x => {
      const i = p[z].indexOf(x);
      const name = z === 'values' ? valueName(x, names) : axisName(x, names);
      const filtered = z !== 'values' && p.sel[fieldKey(x)];
      const chip = el('button.pv-chip', { type: 'button', draggable: 'true', title: name, 'data-menu-trigger': '', onclick: () => { const r = chip.getBoundingClientRect(); showMenu(chipMenu(z, i, x), r.left, r.bottom + 3); } },
        el('span.pv-cname', name), filtered ? el('span.pv-filtered', { 'data-tip': 'Filtered', html: icon('filter', 12) }) : null,
        x.sort ? el('span.pv-sorted', { html: icon(x.sort.desc ? 'sortDesc' : 'sortAsc', 12) }) : null, el('span.pv-caret', { html: icon('chevronDown', 11) }));
      chip.addEventListener('dragstart', e => { dragged = { f: x.f, zone: z, i }; e.dataTransfer.setData('text/x-pivot', name); e.dataTransfer.effectAllowed = 'move'; });
      chip.addEventListener('dragend', () => { dragged = null; });
      return chip;
    });
    const box = el('div.pv-drop', { dataset: { zone: z } }, chips.length ? chips : el('span.pv-hint', t(z === 'values' ? 'Drop a field here to add it up' : 'Drop a field here')));
    const node = el('div.pv-zone', { dataset: { zone: z } },
      el('div.pv-zhead', el('span', { html: icon(ZONE_ICONS[z], 13) }), t(ZONE_NAMES[z]), el('div.grow'),
        el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Add a field', 'aria-label': `${t('Add a field')}: ${t(ZONE_NAMES[z])}`, 'data-menu-trigger': '', html: icon('plus', 13), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(fields.map(f => ({ label: f.name, raw: true, icon: KIND_ICONS[f.kind], action: () => edit('Add field', q => place(q, { f: f.f, zone: null }, z, null, f)) })), r.right, r.bottom + 2, { align: 'right' }); } })),
      box);
    const index = e => { const cs = [...box.querySelectorAll('.pv-chip')]; const k = cs.findIndex(c => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }); return k < 0 ? cs.length : k; };
    node.addEventListener('dragover', e => {
      if (!dragged) return;
      e.preventDefault();
      node.classList.add('over');
      const k = index(e), cs = [...box.querySelectorAll('.pv-chip')];
      cs.forEach((c, j) => { c.classList.toggle('before', j === k); c.classList.toggle('after', k === cs.length && j === k - 1); });
    });
    const clear = () => { node.classList.remove('over'); box.querySelectorAll('.before, .after').forEach(c => c.classList.remove('before', 'after')); };
    node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) clear(); });
    node.addEventListener('drop', e => { e.preventDefault(); const k = index(e); clear(); drop(z, k); });
    return node;
  };

  const chipMenu = (z, i, x) => {
    const fld = byF.get(x.f), n = p[z].length;
    const move = to => edit('Move field', q => { const [it] = q[z].splice(i, 1); q[z].splice(to, 0, it); });
    const common = [
      '-',
      n > 1 ? { label: 'Move up', icon: 'chevronUp', disabled: i === 0, action: () => move(i - 1) } : null,
      n > 1 ? { label: 'Move down', icon: 'chevronDown', disabled: i === n - 1, action: () => move(i + 1) } : null,
      { label: 'Move to', submenu: ['rows', 'cols', 'values', 'filters'].filter(q => q !== z).map(q => ({ label: ZONE_NAMES[q], icon: ZONE_ICONS[q], action: () => edit('Move field', y => place(y, { f: x.f, zone: z, i }, q, null, fld)) })) },
      { label: 'Remove field', icon: 'trash', action: () => edit('Remove field', q => removeField(q, z, i)) },
    ];
    if (z === 'values') {
      const upd = patch => edit('Change value field', q => Object.assign(q.values[i], patch));
      return [
        { header: 'Summarise by' },
        ...AGGS.map(([a, label]) => ({ label, checked: x.agg === a, action: () => upd({ agg: a, fmt: null, name: null }) })),
        '-',
        { label: 'Show as', icon: 'percent', submenu: SHOW_AS.map(([s, label]) => ({ label, checked: (x.show || 'normal') === s, action: () => upd({ show: s, fmt: null }) })) },
        { label: 'Number format', icon: 'hash2', submenu: FORMATS.map(([f, label]) => ({ label, checked: (x.fmt || '') === f, action: () => upd({ fmt: f }) })) },
        { label: 'Rename…', icon: 'rename', action: async () => { const nm = await promptDialog('Rename value field', 'Name', valueName(x, names)); if (nm !== null && nm !== undefined) upd({ name: nm.trim() || null }); } },
        ...common,
      ];
    }
    const sortBy = (by, desc) => edit('Sort pivot table', q => { q[z][i].sort = { by, desc }; });
    const is = (by, desc) => (x.sort ? x.sort.by === by && !!x.sort.desc === desc : by === 'label' && !desc);
    const groups = fld.kind === 'date' ? [
      { header: 'Group dates by' },
      { label: 'Each date', checked: !x.g, action: () => edit('Group dates', q => { const at = q[z].findIndex(y => y.f === x.f); addField(q, z, fld, { g: null, at }); }) },
      ...GROUPS.map(([g, label]) => {
        const used = p[z].some(y => y.f === x.f && y.g === g);
        return { label, checked: used, action: () => edit('Group dates', q => {
          if (used) { if (q[z].filter(y => y.f === x.f).length > 1) removeField(q, z, q[z].findIndex(y => y.f === x.f && y.g === g)); return; }
          // Coarser groups first
          const order = GROUPS.map(y => y[0]), first = q[z].findIndex(y => y.f === x.f);
          let at = q[z].findIndex(y => y.f === x.f && y.g && order.indexOf(y.g) > order.indexOf(g));
          if (at < 0) at = x.g ? q[z].findLastIndex(y => y.f === x.f) + 1 : first;
          addField(q, z, fld, { g, at });
        }) };
      }),
      '-',
    ] : [];
    return [
      ...groups,
      { label: 'Filter entries…', icon: 'filter', checked: !!p.sel[fieldKey(x)], action: () => filterDialog(p.id, x) },
      ...(z === 'filters' ? [] : [
        { label: fld.kind === 'text' ? 'Sort A to Z' : 'Smallest first', icon: 'sortAsc', checked: is('label', false), action: () => sortBy('label', false) },
        { label: fld.kind === 'text' ? 'Sort Z to A' : 'Largest first', icon: 'sortDesc', checked: is('label', true), action: () => sortBy('label', true) },
        ...p.values.flatMap(v => [{ label: t('{value}: largest first', { value: valueName(v, names) }), raw: true, checked: is(v.id, true), action: () => sortBy(v.id, true) }, { label: t('{value}: smallest first', { value: valueName(v, names) }), raw: true, checked: is(v.id, false), action: () => sortBy(v.id, false) }]),
      ]),
      ...common,
    ];
  };

  // Source, options, actions
  const range = el('input.input.mono', { value: sourceText(p.src), spellcheck: false, 'aria-label': t('Source data') });
  range.addEventListener('keydown', e => { if (e.key === 'Enter') range.blur(); });
  range.addEventListener('change', () => {
    const s = parseSource(d, range.value);
    if (!s || s.r2 <= s.r1) { toast(t('Choose a table with a title row and at least one row of data, like A1:F200.'), { kind: 'warn' }); range.value = sourceText(p.src); return; }
    edit('Change source data', q => {
      // Fields follow their column titles into the new range
      const had = fieldNames(d, q.src), now = fieldNames(d, s).map(n => n.toLowerCase()), moved = f => { const k = now.indexOf((had[f] || '').toLowerCase()); return k >= 0 ? k : f <= s.c2 - s.c1 && !src ? f : null; };
      const sel = {};
      for (const z of ZONES) q[z] = q[z].map(x => { const f = moved(x.f), old = fieldKey(x); if (f === null) return null; const y = { ...x, f }; if (z !== 'values' && q.sel[old]) sel[fieldKey(y)] = q.sel[old]; return y; }).filter(Boolean);
      q.sel = sel; q.src = s; q.auto = openBelow(d.sheetByName(s.sheet), s);
    });
  });
  const o = { ...DEFAULT_OPTS, ...p.opts };
  const setOpt = patch => edit('Pivot table layout', q => { q.opts = { ...q.opts, ...patch }; });
  const nested = p.rows.length > 1 || p.cols.length > 1;
  return [
    p.error ? el('div.pv-error', { role: 'alert' }, el('span', { html: icon('info', 15) }), errorText(p)) : null,
    section('Fields', list.length ? el('div.pv-fields', list) : null, el('p.insp-help.tight', t('Tick a field, or drag it into an area below.'))),
    section('Areas', zone('rows'), zone('cols'), zone('values'), zone('filters')),
    section('Layout',
      segmented([['compact', 'Compact'], ['tabular', 'Tabular']], o.layout, v => setOpt({ layout: v })),
      el('div.check-col',
        checkboxEl('Grand total row', o.grandRow, v => setOpt({ grandRow: v })),
        checkboxEl('Grand total column', o.grandCol, v => setOpt({ grandCol: v })),
        nested ? checkboxEl('Subtotals', o.subtotals, v => setOpt({ subtotals: v })) : null)),
    section('Source data', range, el('p.insp-help.tight', t(p.auto ? 'Updates by itself when the data changes, also when you add rows below it.' : 'Updates by itself when the data changes.'))),
    section(null, el('div.tog-row',
      el('button.btn.sm', { type: 'button', onclick: () => pivotChart(p) }, el('span', { html: icon('chartBar', 14) }), t('Chart')),
      el('button.btn.sm', { type: 'button', onclick: () => removePivot(p) }, el('span', { html: icon('trash', 14) }), t('Delete pivot table')))),
  ];
}
