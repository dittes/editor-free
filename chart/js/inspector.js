// inspector.js
// Right panel: kind of chart, which column goes where, order, texts, colours and size.

import { el, segmented, checkboxEl, slider, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { on } from './store.js';
import { TYPES, SIZES, kindOf } from './doc.js';
import { PALETTES, LOOKS, theme } from './theme.js';
import { AGGS, GRAINS, colName } from './frame.js';
import { MAPS } from './geo.js';
import { draw } from './viewer.js';
import { lineCols } from './charts.js';

const BANDS = ['column', 'bar', 'line', 'area'];
// Which columns a kind of chart takes: field, label, accepted types, whether it may stay empty.
const FIELDS = {
  column: [['x', 'Horizontal axis', 'any'], ['y', 'Values', 'many'], ['s', 'Split by', 'word', 1]],
  bar: [['x', 'Rows', 'any'], ['y', 'Values', 'many'], ['s', 'Split by', 'word', 1]],
  line: [['x', 'Horizontal axis', 'any'], ['y', 'Values', 'many'], ['s', 'One line for each', 'word', 1]],
  area: [['x', 'Horizontal axis', 'any'], ['y', 'Values', 'many'], ['s', 'One area for each', 'word', 1]],
  combo: [['x', 'Horizontal axis', 'any'], ['y', 'Values', 'many']],
  radar: [['x', 'Shapes or corners', 'any'], ['y', 'Values', 'many'], ['s', 'One shape for each', 'word', 1]],
  pie: [['x', 'Parts', 'any'], ['y', 'Size', 'one', 1]],
  treemap: [['x', 'Parts', 'word'], ['s', 'Groups', 'word', 1], ['y', 'Size', 'one', 1]],
  heatmap: [['x', 'Horizontal axis', 'any'], ['s', 'Vertical axis', 'any', 1], ['y', 'Colour', 'many']],
  calendar: [['x', 'Day', 'date'], ['y', 'Colour', 'one', 1]],
  histogram: [['y', 'Values', 'one']],
  box: [['y', 'Values', 'many'], ['x', 'One box for each', 'word', 1]],
  scatter: [['x', 'Horizontal axis', 'num'], ['y', 'Vertical axis', 'one'], ['size', 'Size of the points', 'num', 1], ['s', 'Colour', 'word', 1], ['label', 'Names', 'word', 1]],
  waterfall: [['x', 'Steps', 'any'], ['y', 'Change', 'one']],
  funnel: [['x', 'Steps', 'any'], ['y', 'Size', 'one', 1]],
  sankey: [['x', 'From', 'word'], ['s', 'To', 'word'], ['y', 'Width of the bands', 'one', 1]],
  gantt: [['x', 'Tasks', 'word'], ['start', 'Start', 'date'], ['end', 'End', 'date'], ['s', 'Colour', 'word', 1]],
  slope: [['x', 'One line for each', 'word'], ['y', 'Values', 'many'], ['s', 'Points in time', 'any', 1]],
  map: [['x', 'Places', 'word'], ['y', 'Colour', 'one', 1]],
  points: [['x', 'Cities or names', 'word', 1], ['lat', 'Latitude', 'num', 1], ['lon', 'Longitude', 'num', 1], ['y', 'Size of the circles', 'one', 1], ['s', 'Colour', 'word', 1]],
};
const ACCEPT = { any: () => true, word: c => c.type !== 'number' || c.distinct <= 30, num: c => c.type === 'number', one: c => c.type === 'number', many: c => c.type === 'number', date: c => c.type === 'date' };
const SWITCHES = [
  ['labels', 'Write the values', T => !['histogram', 'calendar'].includes(T), 1], ['grid', 'Grid lines', T => [...BANDS, 'combo', 'radar', 'scatter', 'box', 'histogram', 'waterfall'].includes(T), 1],
  ['zero', 'Start at zero', T => ['line', 'scatter', 'box'].includes(T), 1], ['smooth', 'Soft curves', T => ['line', 'area', 'combo'].includes(T), 0], ['dots', 'Points on the lines', T => ['line', 'combo'].includes(T), 1], ['right', 'Second axis for the lines', T => T === 'combo', 1],
  ['trend', 'Trend line', T => T === 'scatter', 0], ['mean', 'Mark the average', T => T === 'histogram', 1], ['total', 'Bar for the total', T => T === 'waterfall', 1], ['chain', 'Join steps with the same name', T => T === 'sankey', 1],
];

export class Inspector {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null; this.fits = null;
    this.onChange = e => { if (e.detail?.data) this.fits = null; if (this.busy) { this.stale = true; return; } this.build(); };
    on('view', () => this.build());
    // While someone types or drags in the panel it stays as it is; afterwards it catches up.
    root.addEventListener('focusout', () => setTimeout(() => { if (this.stale && !this.busy) this.build(); }));
  }
  get busy() { const a = document.activeElement; return this.root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio)$/.test(a.type); }
  setDoc(doc) { this.doc?.removeEventListener('change', this.onChange); this.doc = doc; this.fits = null; doc?.addEventListener('change', this.onChange); this.build(); }
  set(label, patch, o) { this.doc.change(label, d => { for (const [k, v] of Object.entries(patch)) if (v === undefined) delete d.spec[k]; else d.spec[k] = v; }, o); }

  build() {
    this.stale = false;
    const { doc } = this; if (!doc) { this.root.replaceChildren(); return; }
    this.scene = draw(doc);
    const focus = document.activeElement?.closest?.('[data-f]')?.dataset.f, body = this.root.querySelector('.insp-body'), top = body?.scrollTop || 0, open = this.open ||= new Set(['kind', 'columns', 'colors']);
    const sec = (id, title, ...c) => { const d = el('details.insp-sec', { open: open.has(id), dataset: { sec: id } }, el('summary', el('h3', t(title)), el('span', { html: icon('chevronDown', 13) })), el('div.sec-body', ...c)); d.addEventListener('toggle', () => (d.open ? open.add(id) : open.delete(id))); return d; };
    this.root.replaceChildren(el('div.insp-title', el('span', { html: icon('column', 18) }), el('span', t('Chart'))),
      el('div.insp-body', sec('kind', 'Kind of chart', this.kinds()), sec('columns', 'Columns', ...this.columns()), sec('colors', 'Colours', ...this.colors()), sec('texts', 'Texts', ...this.texts()), sec('show', 'Display', ...this.display()), sec('size', 'Size', ...this.size())));
    this.root.querySelector('.insp-body').scrollTop = top;
    if (focus) this.root.querySelector(`[data-f="${focus}"]`)?.focus({ preventScroll: true });
  }
  prop(label, control) { return el('label.prop', el('span.prop-label', t(label)), control); }
  pick(f, options, value, fn) { const s = el('select.input', { dataset: { f }, onchange: () => fn(s.value) }, ...options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value) }, l))); return s; }

  // ─── Kind ──────────────────────────────────────────────────────────────────

  /** Kinds that cannot be drawn from this table are pale, but can still be chosen. */
  fitting() {
    const { doc } = this; if (this.fits) return this.fits;
    if (doc.p.n > 20000) return (this.fits = new Set(TYPES.map(k => k[0])));
    this.fits = new Set();
    for (const [id] of TYPES) { try { if (!draw(doc, doc.trial(id), true).empty) this.fits.add(id); } catch (err) { console.warn(id, err); } }
    return this.fits;
  }
  kinds() {
    const now = kindOf(this.doc.spec), fits = this.fitting();
    return el('div.kinds', { role: 'radiogroup', 'aria-label': t('Kind of chart') }, ...TYPES.map(([id, label]) => el(`button.kind${fits.has(id) ? '' : '.off'}`, { type: 'button', role: 'radio', 'aria-checked': String(id === now), 'aria-label': t(label), 'data-tip': label, dataset: { kind: id, f: `kind-${id}` }, html: icon(id, 22), onclick: () => this.actions.setKind(id) })));
  }

  // ─── Columns ───────────────────────────────────────────────────────────────

  columns() {
    const { doc } = this, { spec } = doc, p = doc.p, out = [], name = c => colName(c, t);
    const swap = spec.swap && [...BANDS, 'slope', 'heatmap', 'radar'].includes(spec.type);
    for (const [key, label, want, optional] of FIELDS[spec.type]) {
      const list = p.cols.filter(c => c.role !== 'empty' && ACCEPT[want](c));
      if (want === 'many') {
        const cur = spec.y, one = spec.s !== null && spec.s !== undefined && spec.type !== 'box';
        const add = el('button.btn.sm', { type: 'button', dataset: { f: 'y-add' } }, el('span', { html: icon('plus', 14) }), t(cur.length ? 'Add values' : 'Choose values'));
        const rest = list.filter(c => !cur.includes(c.i));
        add.disabled = !rest.length;
        add.onclick = () => { const r = add.getBoundingClientRect(); showMenu([...rest.slice(0, 40).map(c => ({ label: name(c), raw: true, action: () => this.set('Change columns', { y: one ? [c.i] : [...cur, c.i] }) })), ...(rest.length > 1 && !one ? ['-', { label: 'Add all', action: () => this.set('Change columns', { y: [...cur, ...rest.map(c => c.i)] }) }] : [])], r.left, r.bottom + 3); };
        out.push(el('div.prop', el('span.prop-label', t(label)), el('div.y-list', ...cur.slice(0, 30).map(i => el('div.y-item', el('span', name(p.cols[i])), spec.type === 'combo' ? this.asLine(i, name(p.cols[i])) : null, el('button.icon-btn.xs', { type: 'button', 'data-tip': 'Remove', 'aria-label': `${t('Remove')}: ${name(p.cols[i])}`, html: icon('close', 12), onclick: () => this.set('Change columns', { y: cur.filter(v => v !== i) }) }))), cur.length > 30 ? el('span.prop-label', t('and {n} more', { n: cur.length - 30 })) : null, cur.length ? null : el('span.field-hint', t('Without values, the rows are counted.'))), add));
        continue;
      }
      const cur = key === 'y' ? spec.y[0] : spec[key], none = key === 'y' && optional ? t('Number of rows') : t(optional ? 'None' : 'Choose…');
      const opts = [['', none], ...list.map(c => [c.i, name(c)])];
      if (Number.isInteger(cur) && !list.some(c => c.i === cur) && p.cols[cur]) opts.push([cur, name(p.cols[cur])]);
      out.push(this.prop(label, this.pick(key, opts, Number.isInteger(cur) ? cur : '', v => this.set('Change columns', key === 'y' ? { y: v === '' ? [] : [+v] } : { [key]: v === '' ? null : +v }))));
    }
    if ([...BANDS, 'slope', 'heatmap', 'radar'].includes(spec.type) && spec.y.length > 1 && (spec.s === null || spec.s === undefined)) { const c = checkboxEl('Columns along the axis', !!swap, v => this.set('Swap rows and columns', { swap: v })); c.input.dataset.f = 'swap'; out.push(c); }
    const y = p.cols[spec.y[0]], x = p.cols[spec.x];
    if (y && ![ 'histogram', 'box', 'scatter', 'gantt'].includes(spec.type)) out.push(this.prop('Several rows for one entry', this.pick('agg', [['', t('Automatic: {what}', { what: t(AGGS[spec.y.every(i => p.cols[i]?.additive) ? 'sum' : 'mean']) })], ...Object.entries(AGGS).map(([k, l]) => [k, t(l)])], spec.agg || '', v => this.set('Change calculation', { agg: v || undefined }))));
    if (x?.type === 'date' && !['calendar', 'scatter', 'box'].includes(spec.type)) { const from = Math.max(1, GRAINS.indexOf(x.grain)); out.push(this.prop('Group dates by', this.pick('bucket', [['auto', t('Automatic')], ...GRAINS.slice(from).map(g => [g, t({ day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' }[g])])], spec.bucket || 'auto', v => this.set('Change columns', { bucket: v })))); }
    if (spec.type === 'map' || spec.type === 'points') out.push(this.prop('Map', this.pick('map', [['auto', t('Automatic')], ...Object.entries(MAPS).map(([k, l]) => [k, t(l)])], spec.map || 'auto', v => this.set('Change map', { map: v }))));
    const sorts = { sankey: 0, scatter: 0, histogram: 0, calendar: 0, map: 0, points: 0, slope: 0, line: 0, area: 0, pie: 0, treemap: 0 }[spec.type] === 0 ? null : spec.type === 'gantt' ? [['auto', 'As in the table'], ['start', 'By start date']] : spec.type === 'box' ? [['auto', 'By middle value'], ['data', 'As in the table']] : [['auto', 'Automatic'], ['data', 'As in the table'], ['down', 'Largest first'], ['up', 'Smallest first'], ['name', 'By name']];
    if (sorts) out.push(this.prop('Order', this.pick('sort', sorts.map(([k, l]) => [k, t(l)]), spec.sort || 'auto', v => this.set('Change order', { sort: v }))));
    if (['column', 'bar', 'pie', 'treemap', 'slope', 'heatmap'].includes(spec.type) && x?.type !== 'date') out.push(this.prop('Show only the largest', this.pick('limit', [['0', t('All')], ...[3, 5, 8, 10, 12, 15, 20, 30].map(n => [n, String(n)])], spec.limit || 0, v => this.set('Show only the largest', { limit: +v || undefined }))));
    const names = this.names();
    if (names.length > 1) out.push(this.prop('Highlight', this.pick('focus', [['', t('Nothing')], ...names.map(n => [n, n])], spec.focus || '', v => this.set('Highlight', { focus: v || undefined }))));
    if (spec.type === 'histogram') out.push(this.prop('Number of bars', this.pick('bins', [['', t('Automatic')], ...[5, 8, 10, 15, 20, 30, 50].map(n => [n, String(n)])], spec.bins || '', v => this.set('Number of bars', { bins: +v || undefined }))));
    return out;
  }
  /** Column or line, for one value column of the combined chart. */
  asLine(i, name) {
    const { spec } = this.doc, now = lineCols(spec), on_ = now.includes(i);
    return el('button.icon-btn.xs', { type: 'button', 'data-tip': on_ ? 'Drawn as a line. Click for columns.' : 'Drawn as columns. Click for a line.', 'aria-label': `${name}: ${t(on_ ? 'Line' : 'Columns')}`, dataset: { f: `as-${i}` }, html: icon(on_ ? 'line' : 'column', 14), onclick: () => this.set('Change columns', { line: on_ ? now.filter(v => v !== i) : [...now, i] }) });
  }
  names() {
    const { doc } = this, { spec } = doc, f = this.scene.f;
    if (!['column', 'bar', 'line', 'pie', 'treemap', 'funnel', 'box', 'slope', 'radar'].includes(spec.type)) return [];
    if (spec.type === 'box') { const c = doc.p.cols[spec.x]; return c?.type === 'text' && c.distinct <= 60 ? [...new Set(doc.p.keep.map(k => c.values[k]).filter(Boolean))] : spec.y.map(i => colName(doc.p.cols[i], t)); }
    if (!f) return [];
    return (['pie', 'funnel'].includes(spec.type) || (['column', 'bar'].includes(spec.type) && f.series.length === 1) ? f.cats.map(c => c.label) : f.series.map(s => s.name)).slice(0, 200);
  }

  // ─── Colours ───────────────────────────────────────────────────────────────

  colors() {
    const { doc } = this, { spec } = doc, th = theme(spec), auto = LOOKS[spec.look]?.palette || 'classic';
    const pals = el('div.pals', { role: 'radiogroup', 'aria-label': t('Palette') }, ...Object.entries(PALETTES).map(([id, q]) => { const on_ = (spec.palette || auto) === id; return el(`button.pal${on_ ? '.on' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(on_), 'aria-label': t(q.label), 'data-tip': q.label, dataset: { f: `pal-${id}`, pal: id }, onclick: () => this.set('Change colours', { palette: id === auto ? undefined : id, colors: undefined }) }, ...theme({ ...spec, palette: id }).pal.slice(0, 6).map(c => el('i', { style: { background: c } }))); }));
    const list = Object.entries(this.scene.colors || {}).slice(0, 12);
    return [this.prop('Look', this.pick('look', Object.entries(LOOKS).map(([k, l]) => [k, t(l.label)]), spec.look, v => this.actions.setLook(v))), pals,
      list.length ? el('div.series-colors', ...list.map(([n, c]) => { const well = el('input.well', { type: 'color', value: c, 'aria-label': t('Colour of {name}', { name: n }), dataset: { f: `color-${n.replace(/["\\]/g, '')}` } }); well.addEventListener('input', () => this.set('Change colour', { colors: { ...spec.colors, ...doc.spec.colors, [n]: well.value } }, { merge: true })); return el('label.series-color', well, el('span', n)); })) : null,
      spec.colors ? el('button.link-btn', { type: 'button', onclick: () => this.set('Original colours', { colors: undefined }) }, t('Original colours')) : null, th.dark && !spec.clear ? null : (() => { const c = checkboxEl('Transparent background', !!spec.clear, v => this.set('Transparent background', { clear: v || undefined })); c.input.dataset.f = 'clear'; return c; })()].filter(Boolean);
  }

  // ─── Texts, display, size ──────────────────────────────────────────────────

  texts() {
    const { spec } = this.doc, axes = [...BANDS, 'combo', 'scatter', 'box', 'histogram', 'waterfall'].includes(spec.type);
    const text = (key, label, rows = 1, hint = '') => { const i = el(rows > 1 ? 'textarea.input' : 'input.input', { ...(rows > 1 ? { rows } : { type: 'text' }), maxlength: 400, placeholder: hint, dataset: { f: `text-${key}` } }); i.value = spec[key] || ''; i.addEventListener('input', () => this.set('Edit text', { [key]: i.value || (key === 'title' ? '' : undefined) }, { merge: true })); return this.prop(label, i); };
    return [text('title', 'Title', 2), text('subtitle', 'Subtitle', 2), text('source', 'Source', 1, t('e.g. annual report 2025')), ...(axes ? [text('xTitle', 'Title of the horizontal axis'), text('yTitle', 'Title of the vertical axis')] : []),
      el('div.prop', el('span.prop-label', t('Text size')), slider(70, 160, 5, Math.round((spec.scale || 1) * 100), v => this.set('Text size', { scale: v === 100 ? undefined : v / 100 }, { merge: true }), v => `${v} %`)),
      el('div.prop', el('span.prop-label', t('Title position')), segmented([['left', 'Left'], ['center', 'Centre']], spec.align || 'left', v => this.set('Title position', { align: v })))];
  }
  display() {
    const { spec } = this.doc, T = spec.type;
    const tri = ([key, label, , def]) => { const c = checkboxEl(label, spec[key] ?? (key === 'zero' ? !!this.zero() : key === 'right' ? this.scene.right : !!def), v => this.set(label, { [key]: v })); c.input.dataset.f = `sw-${key}`; return c; };
    const num = (key, label) => { const i = el('input.input', { type: 'text', inputmode: 'decimal', placeholder: t('Automatic'), dataset: { f: `num-${key}` }, value: spec[key] === undefined || spec[key] === null ? '' : String(spec[key]) }); i.addEventListener('change', () => { const v = parseFloat(i.value.replace(',', '.')); this.set('Change axis', { [key]: Number.isFinite(v) ? v : undefined }); }); return this.prop(label, i); };
    return [this.prop('Legend', this.pick('legend', [['auto', t('Automatic')], ['top', t('Top')], ['right', t('Right')], ['bottom', t('Bottom')], ['none', t('None')]], spec.legend || 'auto', v => this.set('Legend', { legend: v }))),
      el('div.switches', ...SWITCHES.filter(s => s[2](T)).map(tri)),
      T === 'map' ? this.prop('Steps of colour', this.pick('steps', [['', t('Automatic')], ['groups', t('Five groups')], ['even', t('Flowing')]], spec.steps || '', v => this.set('Steps of colour', { steps: v || undefined }))) : null,
      [...BANDS, 'combo', 'radar', 'scatter', 'box'].includes(T) ? el('div.row', num('min', 'Axis from'), num('max', 'Axis to')) : null,
      [...BANDS, 'combo'].includes(T) ? el('div.row', num('target', 'Target line at'), (() => { const i = el('input.input', { type: 'text', maxlength: 60, placeholder: t('Target'), dataset: { f: 'text-targetName' }, value: spec.targetName || '' }); i.addEventListener('input', () => this.set('Edit text', { targetName: i.value || undefined }, { merge: true })); return this.prop('Name of the line', i); })()) : null,
      this.prop('Decimal places', this.pick('dec', [['', t('Automatic')], ...[0, 1, 2, 3].map(n => [n, String(n)])], spec.dec ?? '', v => this.set('Decimal places', { dec: v === '' ? undefined : +v })))].filter(Boolean);
  }
  zero() { return this.scene.zero !== false; }
  size() {
    const { spec } = this.doc, now = `${spec.w}x${spec.h}`, known = SIZES.some(s => s[0] === now);
    const num = (key, label) => { const i = el('input.input', { type: 'number', min: 240, max: 2400, step: 10, value: spec[key], dataset: { f: `size-${key}` } }); i.addEventListener('change', () => this.set('Change size', { [key]: Math.round(Math.min(2400, Math.max(240, +i.value || spec[key]))) })); return this.prop(label, i); };
    return [this.prop('Format', this.pick('size', [...(known ? [] : [[now, t('Own size')]]), ...SIZES.map(([k, l]) => [k, t(l)])], now, v => { const [w, h] = v.split('x').map(Number); this.set('Change size', { w, h }); })), el('div.row', num('w', 'Width'), num('h', 'Height'))];
  }
}
