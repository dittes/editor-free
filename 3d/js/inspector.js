// inspector.js
// Right panel: settings of a ready-made model, size, place, turn and colour of the selection; without a selection the printer.

import { prefs, on, emit, unitName, toShown, fromShown, inch, num } from './store.js';
import { el, selectEl, segmented, checkboxEl, colorRow, pickFiles, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { actions } from './actions.js';
import { MODELS } from './models/index.js';
import { FONTS } from './fonts.js';
import { boxOf, sizeOfParts, volumeOf, PARTS } from './doc.js';
import { PRINTERS } from './printers.js';
import * as tools from './tools.js';

const AX = ['X', 'Y', 'Z'];

export class Inspector {
  constructor(root) {
    this.root = root; this.doc = null;
    this.onChange = () => this.later(); this.onSelect = () => { this.key = null; this.later(); };
    on('select', this.onSelect); on('unit', this.onSelect);
    on('building', b => root.classList.toggle('building', b));
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange); this.doc?.removeEventListener('select', this.onSelect);
    doc?.addEventListener('change', this.onChange); doc?.addEventListener('select', this.onSelect);
    this.doc = doc; this.key = null; this.later();
  }
  later() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.update(); }); }

  update() {
    const d = this.doc;
    if (!d) return;
    const s = d.selected.filter(p => !p.hidden), key = `${s.map(p => p.id).join()}|${s.length ? '' : d.plate.id + d.units().length}|${s.map(p => p.gen).join()}|${s.map(p => p.mesh.info.ok).join()}|${[...new Set(s.map(p => p.group || p.id))].length}`;
    if (key !== this.key) { this.key = key; this.build(s); }
    this.refresh(s);
  }
  sec(title, ...c) { return el('div.insp-sec', el('h3', t(title)), ...c); }
  btn(ic, label, run, id) { return el('button.quick-btn', { type: 'button', dataset: id ? { act: id } : {}, onclick: run }, el('span', { html: icon(ic, 18) }), el('span', t(label))); }

  build(s) {
    this.fields = [];
    const scroll = this.root.scrollTop;
    this.root.replaceChildren(...(s.length ? this.forParts(s) : this.forPlate()));
    this.root.scrollTop = scroll;
  }

  /** A number field in mm or inch that follows the model unless the user is typing in it. */
  num(label, get, set, { unit = null, step, min, ic = null } = {}) {
    const isLen = unit == null, i = el('input.input', { type: 'number', step: step ?? (isLen ? (inch() ? 0.01 : 0.5) : 1), min, 'aria-label': ic ? t(label) : `${label} (${isLen ? unitName() : unit})` });
    i.get = () => (isLen ? toShown(get()) : +get().toFixed(1));
    const go = () => { const v = +i.value; if (i.value === '' || !Number.isFinite(v)) return; set(isLen ? fromShown(v) : v); };
    i.addEventListener('change', go); i.addEventListener('keydown', e => { if (e.key === 'Enter') { go(); i.select(); } });
    this.fields.push(i);
    return el('label.geo-field', el('span', label), i);
  }
  refresh() { for (const f of this.fields || []) if (document.activeElement !== f || f.last !== f.value) { const v = String(f.get()); if (document.activeElement === f && Math.abs(+f.value - v) < 1e-9) continue; f.value = v; f.last = v; } if (this.upd) this.upd(); }

  // ─── Nothing selected ───
  forPlate() {
    const d = this.doc; this.upd = null;
    return [el('div.insp-title', el('span', { html: icon('printer', 18) }), el('span', t('Build plate'))),
      el('p.insp-help', t(d.parts.length ? 'Click a model to change it. Drag empty space to look around, scroll to zoom.' : 'Choose a ready-made model on the left, or drop a file here.')),
      this.sec('Printer', selectEl([...PRINTERS.map(p => [p[0], p[1]]), ['own', 'My own size']], d.plate.id, v => { if (v === 'own') { tools.printerTool(); this.key = null; this.later(); } else { actions.setPlate({ id: v }); emit('fit'); } }),
        el('dl.info', el('dt', t('Plate')), el('dd', `${d.plate.w} × ${d.plate.d} mm`), el('dt', t('Height')), el('dd', `${d.plate.h} mm`))),
      this.sec('Units', segmented([['mm', 'mm'], ['in', 'inch']], prefs('unit') || 'mm', v => { prefs('unit', v); emit('unit'); })),
      this.sec('Handling', checkboxEl('Move in steps of 1 mm, turn in steps of 15°', prefs('snap') !== false, v => prefs('snap', v)), checkboxEl('Keep models on the plate when turning', prefs('down') !== false, v => prefs('down', v))),
      d.parts.length ? el('div.insp-sec', el('div.quick', this.btn('arrange', 'Arrange', () => actions.arrange(), 'arrange'), this.btn('checkup', 'Print check', () => emit('panel', 'check'), 'check'))) : null].filter(Boolean);
  }

  // ─── Selection ───
  forParts(s) {
    const d = this.doc, units = d.units(s), one = units.length === 1, gid = s[0].gen, gen = gid && s.every(p => p.gen === gid) ? d.gens[gid] : null, now = () => d.selected.filter(p => !p.hidden), out = [];
    const title = el('span', gen ? t(MODELS.get(gen.id).name) : one ? s[0].name || t('Model') : t('{n} models', { n: units.length }));
    out.push(el('div.insp-title', el('span', { html: icon(one ? 'cube' : 'group', 18) }), title, el('div.grow'), el('span.spin', { 'aria-hidden': 'true' })));

    const bad = s.filter(p => !p.mesh.info.ok);
    if (bad.length) out.push(el('div.insp-sec', el('div.warn-box', el('span', { html: icon('repair', 16) }), el('div', el('strong', t('Damaged surface')), el('p', t('Red lines show open edges. A slicer may leave gaps there.')), el('button.btn.sm.primary', { type: 'button', dataset: { act: 'repair' }, onclick: () => actions.repair(bad) }, t('Repair'))))));
    if (gen) out.push(this.settings(gid, gen));

    if (!one) out.push(this.sec('Together', el('div.quick.three', this.btn('union', 'Combine', () => actions.combine('union'), 'union'), this.btn('subtract', 'Cut out', () => actions.combine('subtract'), 'subtract'), this.btn('intersect', 'Keep overlap', () => actions.combine('intersect'), 'intersect')),
      el('p.field-hint', t('"Cut out" keeps the model you selected first and removes the others from it.')),
      el('div.prop', el('span.prop-label', t('Align')), el('div.align', ...AX.flatMap((a, i) => [[-1, 'Lower edge'], [0, 'Middle'], [1, 'Upper edge']].map(([k, n]) => el('button.tog', { type: 'button', 'data-tip': `${a}: ${t(n)}`, 'aria-label': `${t('Align')} ${a}: ${t(n)}`, onclick: () => actions.align(i, k) }, el('span', a), el('i', { style: { left: k < 0 ? '4px' : k ? 'auto' : 'calc(50% - 1px)', right: k > 0 ? '4px' : 'auto' } })))))),
      el('button.btn.block', { type: 'button', onclick: () => { actions.group(); } }, el('span', { html: icon('group', 15) }), t('Group'))));

    // Size
    const size = () => sizeOfParts(now()), ratio = checkboxEl('Keep proportions', prefs('ratio') !== false, v => prefs('ratio', v));
    const setSize = i => v => { const z = size(); if (!(v > 0) || !(z[i] > 0) || Math.abs(v - z[i]) < 1e-4) return; const k = v / z[i], f = prefs('ratio') !== false ? [k, k, k] : [1, 1, 1].map((q, j) => (j === i ? k : q)); actions.scale(f, { merge: `size${i}`, parts: now() }); };
    const pct = el('input.input.num', { type: 'number', min: 1, max: 10000, value: 100, 'aria-label': t('Scale in percent') }), scale = () => { const v = +pct.value; if (v > 0 && v !== 100) actions.scale([v / 100, v / 100, v / 100], { parts: now() }); pct.value = 100; };
    pct.addEventListener('change', scale);
    out.push(this.sec('Size', el('div.geo.three', this.num(t('Width').slice(0, 1), () => size()[0], setSize(0), { min: 0 }), this.num(t('Depth').slice(0, 1), () => size()[1], setSize(1), { min: 0 }), this.num(t('Height').slice(0, 1), () => size()[2], setSize(2), { min: 0 })), ratio,
      el('div.row', el('span.prop-label', t('Scale')), pct, el('span.unit', '%'), el('div.grow'), el('button.btn.sm', { type: 'button', onclick: () => { actions.scale([0.5, 0.5, 0.5], { parts: now() }); } }, '½'), el('button.btn.sm', { type: 'button', onclick: () => { actions.scale([2, 2, 2], { parts: now() }); } }, '× 2'))));

    // Place
    const mid = i => { const b = boxOf(now()); return !b ? 0 : i === 2 ? b.min[2] : (b.min[i] + b.max[i]) / 2; };
    out.push(this.sec('Position', el('div.geo.three', ...AX.map((a, i) => this.num(a, () => mid(i), v => { if (Math.abs(v - mid(i)) > 1e-4) actions.moveTo(i, v); }))),
      el('div.quick', this.btn('drop', 'Onto the plate', () => actions.drop(), 'drop'), this.btn('target', 'To the middle', () => actions.center(), 'center'))));

    // Turn
    const deg = el('input.input.num', { type: 'number', min: -360, max: 360, value: 90, 'aria-label': t('Angle in degrees') });
    out.push(this.sec('Turn', el('div.row', el('span.prop-label', t('Angle')), deg, el('span.unit', '°'), el('div.grow'), ...AX.map((a, i) => el('button.btn.sm', { type: 'button', 'data-tip': t('Turn around {axis}', { axis: a }), 'aria-label': t('Turn around {axis}', { axis: a }), dataset: { turn: a }, onclick: () => actions.rotate(i, +deg.value || 0) }, a))),
      el('div.quick', this.btn('flat', 'Lay on a side…', () => actions.setMode('flat'), 'flat'), this.btn('best', 'Best side down', () => actions.bestSide(), 'best')),
      el('div.row', el('span.prop-label', t('Mirror')), el('div.grow'), ...AX.map((a, i) => el('button.btn.sm', { type: 'button', 'aria-label': `${t('Mirror')} ${a}`, onclick: () => actions.mirror(i) }, a)))));

    // Colours: one row per colour in the selection
    const colors = [...new Set(s.map(p => p.color))];
    out.push(this.sec('Colour', ...(colors.length === 1 || colors.length > 5 ? [colorRow(colors[0], v => actions.setColor(v), { palette: PARTS })] : colors.map(c => { const list = s.filter(p => p.color === c).map(p => p.id), one_ = el('input.sw-custom', { type: 'color', value: c, 'aria-label': `${t('Colour')}: ${s.find(p => p.color === c).name}` }); one_.addEventListener('input', () => { const v = one_.value; d.change('Change colour', x => x.update(list, () => ({ color: v })), { merge: `color:${list[0]}` }); }); return el('label.row.color-row', one_, el('span', s.find(p => p.color === c).name || t('Model'))); }))));

    out.push(this.sec('Change shape', el('div.quick.three', this.btn('knife', 'Cut…', () => actions.setMode('cut'), 'cut'), this.btn('split', 'Split', () => actions.split(), 'split'), this.btn('simplify', 'Simplify…', () => tools.simplifyTool(), 'simplify'), this.btn('duplicate', 'Duplicate', () => actions.duplicate(), 'duplicate'), this.btn('arrange', 'Copies…', () => tools.copiesTool(), 'copies'), s.some(p => p.group) ? this.btn('group', 'Ungroup', () => actions.ungroup(), 'ungroup') : this.btn('repair', 'Repair', () => actions.repair(s), 'fix'))));
    const facts = el('dl.info');
    this.upd = () => { const q = now(), v = q.reduce((a, p) => a + volumeOf(p), 0) / 1000; facts.replaceChildren(el('dt', t('Triangles')), el('dd', q.reduce((a, p) => a + p.mesh.idx.length / 3, 0).toLocaleString(LANG)), el('dt', t('Volume')), el('dd', `${num(v, v < 10 ? 2 : 1)} cm³`), el('dt', t('Surface')), el('dd', q.every(p => p.mesh.info.ok) ? t('closed') : t('damaged'))); };
    out.push(this.sec('Details', facts));
    return out;
  }

  /** Controls for the settings of a ready-made model. */
  settings(gid, gen) {
    const model = MODELS.get(gen.id), set = (k, v) => actions.setParams(gid, { [k]: v }), rows = [];
    for (const f of model.fields) {
      const v = gen.params[f.key];
      if (f.type === 'num') {
        const isLen = f.unit === 'mm', show = x => (isLen ? toShown(x) : x), i = el('input.input.num', { type: 'number', min: show(f.min), max: show(f.max), step: isLen && inch() ? 0.01 : f.step, value: show(v), 'aria-label': `${t(f.label)}${f.unit ? ` (${isLen ? unitName() : f.unit})` : ''}` }), r = el('input.slider', { type: 'range', min: f.min, max: f.max, step: f.step, value: v, 'aria-label': t(f.label) });
        const paint = () => r.style.setProperty('--p', `${(r.value - f.min) / (f.max - f.min) * 100}%`); paint();
        r.addEventListener('input', () => { i.value = show(+r.value); paint(); set(f.key, +r.value); });
        i.addEventListener('input', () => { const x = isLen ? fromShown(+i.value) : +i.value; if (i.value === '' || !Number.isFinite(x) || x < f.min || x > f.max) return; r.value = x; paint(); set(f.key, x); });
        i.addEventListener('change', () => { const x = Math.min(f.max, Math.max(f.min, isLen ? fromShown(+i.value) : +i.value || f.min)); i.value = show(x); r.value = x; paint(); set(f.key, x); });
        rows.push(el('div.set-num', { dataset: { field: f.key } }, el('span.prop-label', t(f.label)), r, i, el('span.unit', isLen ? unitName() : f.unit)));
      } else if (f.type === 'pick') rows.push(el('label.prop', { dataset: { field: f.key } }, el('span.prop-label', t(f.label)), selectEl(f.options, v, x => set(f.key, x))));
      else if (f.type === 'yes') rows.push(el('div', { dataset: { field: f.key } }, checkboxEl(f.label, v, x => set(f.key, x))));
      else if (f.type === 'font') rows.push(el('label.prop', { dataset: { field: 'font' } }, el('span.prop-label', t('Font')), selectEl(FONTS.map(x => [x[0], x[1]]), v, x => set('font', x))));
      else if (f.type === 'image') rows.push(el('div', { dataset: { field: f.key } }, el('button.btn.block', { type: 'button', onclick: async () => { const [file] = await pickFiles({ accept: 'image/*' }); if (!file) return; try { set(f.key, await tools.grey(file)); } catch { toast(t('"{name}" could not be opened as a picture.', { name: file.name }), { kind: 'error' }); } } }, el('span', { html: icon('image', 15) }), t(v ? 'Another picture…' : 'Choose a picture…'))));
      else { const i = f.lines > 1 || String(v).includes('\n') ? el('textarea.input', { rows: Math.min(6, f.lines > 1 ? 3 : 2) }) : el('input.input', { type: 'text' }); i.value = v; i.maxLength = 600; i.addEventListener('input', () => set(f.key, i.value)); rows.push(el('label.prop', { dataset: { field: f.key } }, el('span.prop-label', t(f.label)), i)); }
    }
    return el('div.insp-sec.settings', el('h3', t('Settings')), ...rows, el('button.link-btn', { type: 'button', onclick: () => { actions.setParams(gid, Object.fromEntries(model.fields.map(f => [f.key, f.value]))); setTimeout(() => { this.key = null; }, 0); } }, t('Back to the default settings')));
  }
}
