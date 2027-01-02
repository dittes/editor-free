// sidebar.js
// Left panel: ready-made models, basic shapes, the list of parts and the print check.

import { prefs, on, dims, len, num } from './store.js';
import { el, toast, selectEl, slider } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { run } from './geo.js';
import { actions, slim } from './actions.js';
import { TEMPLATES, SHAPES, CATEGORIES } from './models/index.js';
import { boxOf, sizeOfParts, volumeOf, areaOf } from './doc.js';
import { MATERIALS, plastic } from './printers.js';

const TABS = [['models', 'template', 'Ready-made models'], ['shapes', 'shapes', 'Basic shapes'], ['parts', 'parts', 'Parts'], ['check', 'checkup', 'Print check']];
export const DEG = 50;       // steeper than this needs support on most printers
const plainText = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function modelCard(m, run_) {
  return el('button.model-card', { type: 'button', dataset: { model: m.id }, title: t(m.name), onclick: run_ }, el('img', { src: `templates/${m.id}.webp`, alt: '', width: 160, height: 120, loading: 'lazy', draggable: false }), el('span', t(m.name)));
}
/** Search field, categories and cards; also used on the start page. */
export function gallery({ pick, limit = Infinity, more = null }) {
  let cat = 'all', q = '';
  const find = el('input.input', { type: 'search', placeholder: t('Search, e.g. hook'), 'aria-label': t('Search models') }), chips = el('div.chips'), grid = el('div.model-grid');
  const show = () => {
    const words = plainText(q).split(/\s+/).filter(Boolean), hits = TEMPLATES.filter(m => (cat === 'all' || m.cat === cat) && words.every(w => plainText(`${t(m.name)} ${m.name} ${t(CATEGORIES.find(c => c[0] === m.cat)[1])}`).includes(w))), cut = cat === 'all' && !q ? hits.slice(0, limit) : hits;
    grid.replaceChildren(...cut.map(m => modelCard(m, () => pick(m))), ...(hits.length ? [] : [el('p.side-hint', t('Nothing found.'))]));
    if (more) more.hidden = cut.length === hits.length;
  };
  chips.append(...[['all', 'All'], ...CATEGORIES].map(([id, label]) => el('button.chip', { type: 'button', 'aria-pressed': String(id === cat), dataset: { cat: id }, onclick: () => { cat = id; for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.cat === id)); show(); } }, t(label))));
  find.addEventListener('input', () => { q = find.value.trim(); show(); });
  show();
  return { find, chips, grid, all: () => { limit = Infinity; show(); } };
}

export class Sidebar {
  constructor({ rail, panel }) {
    this.rail = rail; this.doc = null;
    this.tab = TABS.some(x => x[0] === prefs('sideTab')) ? prefs('sideTab') : 'models';
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    this.panes = {}; this.views = {};
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.sv-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    const add = m => { actions.addModel(m.id); actions.closeSheets?.(); }, g = gallery({ pick: add });
    this.views.models.replaceChildren(el('div.side-tools', g.find, g.chips), g.grid);
    this.views.shapes.replaceChildren(el('p.side-hint', t('Click a shape to put it on the plate. Combine shapes, or cut one out of another.')), el('div.model-grid.three', ...SHAPES.map(m => modelCard(m, () => add(m)))));
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.onChange = () => this.later();
    on('repaired', r => { this.report = r; this.later(); });
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }
  setDoc(doc) {
    for (const ev of ['change', 'select']) { this.doc?.removeEventListener(ev, this.onChange); doc?.addEventListener(ev, this.onChange); }
    this.doc = doc; this.report = null; this.later();
  }
  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    this.later();
  }
  later() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; if (!this.doc || document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile')) return; if (this.tab === 'parts') this.renderParts(); if (this.tab === 'check') this.renderCheck(); }); }

  // ─── Parts ───
  renderParts() {
    const d = this.doc, v = this.views.parts;
    if (v.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    if (!d.parts.length) { v.replaceChildren(el('div.empty-note', el('div', { html: icon('cube', 30) }), el('p', t('There is nothing on the plate yet.')))); return; }
    const row = (list, name, color, sub_) => {
      const id = list.map(p => p.id), sel = id.every(i => d.selection.has(i)), hid = list.every(p => p.hidden), lock = list.every(p => p.locked), bad = list.some(p => !p.mesh.info.ok);
      const r = el(`div.part-row${sel ? '.on' : ''}${hid ? '.off' : ''}${sub_ ? '.sub' : ''}`, { role: 'option', tabindex: 0, 'aria-selected': String(sel), dataset: { part: id[0] } }, el('i.part-dot', { style: { background: color } }), el('span.part-name', name), bad ? el('span.part-bad', { 'data-tip': 'Has holes or damaged spots', html: icon('repair', 14) }) : null,
        el('button.icon-btn.xs', { type: 'button', 'data-tip': lock ? 'Unlock' : 'Lock', 'aria-label': `${t(lock ? 'Unlock' : 'Lock')}: ${name}`, 'aria-pressed': String(lock), html: icon(lock ? 'lock' : 'unlock', 14), onclick: e => { e.stopPropagation(); actions.toggle(id, 'locked'); } }),
        el('button.icon-btn.xs', { type: 'button', 'data-tip': hid ? 'Show' : 'Hide', 'aria-label': `${t(hid ? 'Show' : 'Hide')}: ${name}`, 'aria-pressed': String(hid), html: icon(hid ? 'eyeOff' : 'eye', 14), onclick: e => { e.stopPropagation(); actions.toggle(id, 'hidden'); } }));
      const pick = e => { if (e.shiftKey || e.ctrlKey || e.metaKey) d.select(sel ? [...d.selection].filter(i => !id.includes(i)) : [...d.selection, ...id]); else d.select(id); };
      r.addEventListener('click', pick); r.addEventListener('keydown', e => { if (e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(e); } });
      r.addEventListener('dblclick', () => { if (list.length > 1 && !sub_) return; const p = list[0], i = el('input.input', { value: p.name, 'aria-label': t('Name') }); const done = ok => { if (!i.isConnected) return; const val = i.value.trim(); i.blur(); i.remove(); if (ok && val && val !== p.name) actions.rename(p.id, val); this.later(); }; i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }); i.addEventListener('blur', () => done(true)); r.querySelector('.part-name').replaceChildren(i); i.focus(); i.select(); });
      return r;
    };
    const rows = d.units(d.parts).flatMap(u => (u.length === 1 ? [row(u, u[0].name || t('Model'), u[0].color)] : [row(u, t('{name} + {n}', { name: u[0].name || t('Model'), n: u.length - 1 }), u[0].color), ...u.map(p => row([p], p.name || t('Model'), p.color, true))]));
    v.replaceChildren(el('div.part-list', { role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': t('Parts') }, ...rows), el('p.side-hint', t('Hold Shift to select several. Double-click a name to change it.')));
  }

  // ─── Print check ───
  renderCheck() {
    const d = this.doc, v = this.views.check, units = d.units(), pl = d.plate;
    if (v.contains(document.activeElement) && /^(SELECT|INPUT)$/.test(document.activeElement.tagName) && this.busy) return;
    if (!units.length) { v.replaceChildren(el('div.empty-note', el('div', { html: icon('checkup', 30) }), el('p', t('Put a model on the plate to check it.')))); return; }
    const out = [], name = u => u[0].name || t('Model'), go = (label, fn, id) => el('button.btn.sm', { type: 'button', dataset: { fix: id }, onclick: fn }, t(label));
    const item = (kind, title, text, ...btns) => out.push(el(`div.chk.${kind}`, { role: 'listitem' }, el('span.chk-ic', { html: icon(kind === 'good' ? 'check' : kind === 'bad' ? 'close' : 'info', 15) }), el('div', el('strong', t(title)), text ? el('p', text) : null, btns.length ? el('div.row.wrap', ...btns) : null)));

    const bad = d.visible.filter(p => !p.mesh.info.ok);
    if (bad.length) {
      const q = bad.reduce((a, p) => { const i = p.mesh.info; a.open += i.open; a.turned += i.turned; a.crowded += i.crowded; a.inverted += i.inverted ? 1 : 0; return a; }, { open: 0, turned: 0, crowded: 0, inverted: 0 });
      item('bad', 'Damaged surface', [bad.length > 1 ? t('{n} models', { n: bad.length }) : bad[0].name, q.open ? t('{n} open edges', { n: q.open }) : '', q.turned ? t('{n} faces the wrong way round', { n: q.turned }) : '', q.crowded ? t('{n} edges with too many faces', { n: q.crowded }) : '', q.inverted ? t('inside out') : ''].filter(Boolean).join(' · '), go('Repair', () => actions.repair(bad), 'repair'));
    } else item('good', 'Closed surface', this.report?.worked ? repairText(this.report.count) : t('No holes and no damaged spots.'));

    const sizes = units.map(u => [u, sizeOfParts(u)]), big = sizes.filter(([, s]) => s[2] > pl.h + 0.01 || !((s[0] <= pl.w + 0.01 && s[1] <= pl.d + 0.01) || (s[1] <= pl.w + 0.01 && s[0] <= pl.d + 0.01))), tiny = sizes.filter(([, s]) => Math.max(...s) < 8);
    if (big.length) item('bad', 'Too large for the printer', `${name(big[0][0])}: ${dims(big[0][1])}`, go('Scale to fit', () => actions.fitPlate(), 'fit'), go('Cut in two', () => actions.setMode('cut'), 'cut'));
    else item('good', 'Fits the printer', dims(sizeOfParts(d.visible)));
    if (tiny.length) item('warn', 'Very small', `${name(tiny[0][0])}: ${dims(tiny[0][1])}. ${t('Maybe the file was made in inches or metres.')}`, go('From inches (× 25.4)', () => tiny.forEach(([u]) => actions.scale([25.4, 25.4, 25.4], { parts: u })), 'inch'), go('From metres (× 1000)', () => tiny.forEach(([u]) => actions.scale([1000, 1000, 1000], { parts: u })), 'metre'));

    const air = units.filter(u => Math.abs(boxOf(u).min[2]) > 0.02);
    if (air.length) item('warn', 'Not on the plate', `${name(air[0])}: ${len(boxOf(air[0]).min[2])}`, go('Put on the plate', () => d.change('Put on the plate', x => x.drop(air.flat().map(p => p.id))), 'drop'));
    else item('good', 'Stands on the plate');

    const boxes = units.map(boxOf), outside = boxes.some((b, i) => !big.some(([u]) => u === units[i]) && (b.min[0] < -pl.w / 2 - 0.01 || b.max[0] > pl.w / 2 + 0.01 || b.min[1] < -pl.d / 2 - 0.01 || b.max[1] > pl.d / 2 + 0.01));
    const near = boxes.some((a, i) => boxes.some((b, j) => j > i && [0, 1, 2].every(k => a.min[k] < b.max[k] - 0.05 && b.min[k] < a.max[k] - 0.05)));
    if (outside) item('warn', 'Partly beside the plate', '', go('Arrange', () => actions.arrange(), 'arrange'));
    const hit = el('div'), hang = el('div'); out.push(hit, hang);
    if (near && units.length <= 40) this.ask('overlap', () => run('overlaps', { groups: units.map(slim) }), list => { if (list.length) hit.replaceWith(box('warn', 'Models run into each other', `${name(units[list[0][0]])} + ${name(units[list[0][1]])}`, go('Arrange', () => actions.arrange(), 'arrange'), go('Combine', () => { d.select(list[0].flatMap(i => units[i].map(p => p.id))); actions.combine('union'); }, 'union'))); });
    const box = (kind, title, text, ...btns) => { item(kind, title, text, ...btns); return out.pop(); };
    this.ask('hang', () => run('hang', { parts: slim(d.visible), deg: DEG }), a => {
      const cm = a.reduce((x, y) => x + y, 0) / 100, over = document.body.classList.contains('show-over');
      hang.replaceWith(cm > 0.5 ? box('warn', 'Overhangs', t('About {n} cm² hang over steeply and may need support.', { n: num(cm, cm < 10 ? 1 : 0) }), go(over ? 'Hide overhangs' : 'Show overhangs', () => { actions.toggleOver(); this.later(); }, 'over'), go('Find the best side', () => { if (!d.targets().length) d.select(d.visible.map(p => p.id)); actions.bestSide(); }, 'side')) : box('good', 'Hardly any overhangs', t('Should print without support.')));
    });

    const mat = MATERIALS.find(m => m[0] === (prefs('material') || (pl.resin ? 'resin' : 'pla'))) || MATERIALS[0], fill = mat[0] === 'resin' ? 100 : prefs('infill') ?? 15, vol = d.visible.reduce((a, p) => a + volumeOf(p), 0);
    const grams = el('dd'), setG = (f) => { const u = d.visible.reduce((a, p) => a + plastic(volumeOf(p), areaOf(p), f), 0); grams.textContent = `${num(u / 1000 * mat[2], u / 1000 * mat[2] < 10 ? 1 : 0)} g`; };
    setG(fill);
    const range = slider(0, 100, 5, fill, x => { prefs('infill', x); setG(x); }, x => `${x}%`); range.querySelector('input').setAttribute('aria-label', t('Filling'));
    v.replaceChildren(el('div.chk-list', { role: 'list', 'aria-label': t('Print check') }, ...out), el('div.side-sec', el('h3', t('Material')),
      Object.assign(selectEl(MATERIALS.map(m => [m[0], m[1]]), mat[0], x => { prefs('material', x); this.renderCheck(); }), { ariaLabel: t('Material') }), mat[0] === 'resin' ? null : el('div.prop', el('span.prop-label', t('Filling')), range),
      el('dl.info', el('dt', t('Volume')), el('dd', `${num(vol / 1000, vol < 10000 ? 2 : 1)} cm³`), el('dt', t('Weight, about')), grams), el('p.field-hint', t('An estimate without support. Your slicer knows it exactly.'))));
  }
  /** Runs a slow question once per state of the document and draws the answer, if it is still wanted. */
  ask(key, job, done) {
    const snap = this.doc.parts, c = (this.cache ||= {})[key];
    if (c?.snap === snap) { c.p.then(r => r && done(r)); return; }
    const p = new Promise(r => setTimeout(r, 250)).then(() => (this.doc?.parts === snap ? job() : null)).catch(() => null);
    this.cache[key] = { snap, p };
    p.then(r => { if (r && this.doc?.parts === snap) done(r); });
  }
}

/** What a repair did, in words. */
export function repairText(c) {
  const a = [c.holes ? t('{n} holes closed', { n: c.holes }) : '', c.joined ? t('{n} cracks joined', { n: c.joined }) : '', c.turned || c.inverted ? t('{n} faces turned round', { n: (c.turned || 0) + (c.inverted || 0) }) : '', c.double || c.flat ? t('{n} useless faces removed', { n: (c.double || 0) + (c.flat || 0) }) : '', c.crowded || c.twisted ? t('{n} tangled spots separated', { n: (c.crowded || 0) + (c.twisted || 0) }) : '', c.specks ? t('{n} crumbs removed', { n: c.specks }) : '', c.merged ? t('overlapping pieces joined') : ''].filter(Boolean);
  return a.length ? `${t('Repaired')}: ${a.join(', ')}.` : t('Nothing had to be repaired.');
}
export function reportRepair(r) { toast(r.good ? repairText(r.count) : t('Some spots could not be repaired.'), { kind: r.good ? 'success' : 'warn', timeout: 7000 }); }
