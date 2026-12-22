// viewer.js
// The three views of a document: proposals, the chart itself, and the table behind it.

import { state, emit, on, setView } from './store.js';
import { el, colorRow, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { render } from './charts.js';
import { toSVG, resetWidths } from './scene.js';
import { live } from './live.js';
import { theme } from './theme.js';
import { MAPS, placesReady } from './geo.js';
import { fontsReady } from './export.js';
import { TableView } from './table.js';
import { kindOf } from './doc.js';

export function draw(doc, spec = null, mini = false) {
  if (spec || mini) return render(doc.p, spec || doc.spec, { lang: LANG, T: t, mini });
  // The panel and the view ask for the same picture; it is drawn once.
  const p = doc.p, key = JSON.stringify(doc.spec), was = doc._scene;
  if (was?.p === p && was.key === key && was.maps === placesReady()) return was.sc;
  const sc = render(p, doc.spec, { lang: LANG, T: t });
  doc._scene = { p, key, maps: placesReady(), sc };
  return sc;
}
export const LOOK_KEYS = ['look', 'palette', 'colors'];

/** Proposals that can really be drawn, each with its small picture. Kept until the table changes. */
export function proposals(doc) {
  const ideas = doc.ideas, look = JSON.stringify(LOOK_KEYS.map(k => doc.spec[k]));
  if (doc._shown?.ideas === ideas && doc._shown.look === look) return doc._shown.list;
  const own = Object.fromEntries(LOOK_KEYS.filter(k => doc.spec[k]).map(k => [k, doc.spec[k]])), list = [];
  for (const i of ideas) {
    const spec = { ...i.spec, ...own }, sc = draw(doc, { ...spec, w: 960, h: 560 }, true), pic = s => toSVG(s, { fluid: true, label: i.spec.title });
    // The best one is shown large, with names and axes.
    if (!sc.empty) list.push({ ...i, svg: pic(sc), ...(list.length ? {} : { large: pic(draw(doc, { ...spec, w: 760, h: 440, title: '', source: '' })) }) });
  }
  doc._shown = { ideas, look, list };
  return list;
}
export function sameIdea(a, b) { return kindOf(a) === kindOf(b) && ['x', 's', 'size', 'start', 'lat'].every(k => (a[k] ?? null) === (b[k] ?? null)) && String(a.y) === String(b.y); }

/** "Month · every month", "Revenue · amount in €": how a column was understood. */
export function describe(c) {
  const map = c.place ? MAPS[c.place.map] : null;
  if (c.role === 'empty') return ['close', t('empty')];
  if (c.type === 'date') return ['date', t({ time: 'dates with time', day: 'dates', week: 'weeks', month: 'months', quarter: 'quarters', year: 'years' }[c.grain] || 'dates')];
  if (c.type === 'number') {
    const unit = c.currency || c.unit;
    if (c.role === 'lat' || c.role === 'lon') return ['pin', t(c.role === 'lat' ? 'latitude' : 'longitude')];
    return ['number', c.role === 'id' ? t('running number') : c.role === 'share' ? t('shares') : unit ? t('amounts in {unit}', { unit }) : t('amounts')];
  }
  if (c.place) return ['pin', c.place.map === 'points' ? t('cities') : t('places: {map}', { map: t(map) })];
  return ['text', c.ordinal ? t('categories in order') : c.role === 'category' ? t('{n} categories', { n: c.distinct }) : c.role === 'label' ? t('names') : t('text')];
}

export class Viewer {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null; this.table = new TableView(actions);
    root.dataset.tool = 'select';
    this.onChange = e => this.update(e.detail || {});
    on('view', () => this.build());
    fontsReady().then(() => { resetWidths(); if (this.doc) this.doc._scene = this.doc._shown = null; this.update({ data: true }); }).catch(() => {});
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    this.build();
  }
  build() {
    document.body.dataset.view = state.view;
    this.closePop();
    this.root.replaceChildren();
    if (!this.doc) return;
    this[`build_${state.view}`]();
    this.root.scrollTop = 0;
  }
  update(d) { if (this.doc) this[`update_${state.view}`](d); }

  // ─── Proposals ─────────────────────────────────────────────────────────────

  build_ideas() {
    this.root.replaceChildren(this.page = el('div.page-ideas'));
    this.update_ideas();
  }
  update_ideas() {
    const { doc } = this, p = doc.p, list = proposals(doc), top = this.root.scrollTop;
    const cols = p.cols.slice(0, 24).map(c => { const [ic, what] = describe(c); return el('button.col-chip', { type: 'button', onclick: () => { setView('data'); this.table.reveal(c.i); } }, el('span', { html: icon(ic, 15) }), el('b', c.name || t('Column {n}', { n: c.i + 1 })), el('span', what)); });
    const more = p.cols.length - cols.length;
    const card = (i, k) => el(`button.idea${k === 0 ? '.first' : ''}`, { type: 'button', dataset: { kind: kindOf(i.spec) }, onclick: () => this.actions.useIdea(i.spec) },
      el('div.idea-pic', { html: i.large || i.svg }), el('div.idea-text', k === 0 ? el('span.best', t('Best match')) : null, el('strong', i.spec.title), el('span', i.why)));
    this.page.replaceChildren(
      el('div.view-head', el('h2', t('What your table can show')), el('p', t('{n} rows were read. This is how the columns were understood; click one to change it.', { n: p.n.toLocaleString(LANG) }))),
      el('div.col-chips', ...cols, more > 0 ? el('span.col-more', t('and {n} more', { n: more })) : null),
      list.length ? el('div.idea-grid', ...list.map(card)) : el('div.empty-note', el('div', { html: icon('table', 30) }), el('p', t('There is nothing to draw yet. Enter some values in the table.')), el('button.btn.primary', { type: 'button', onclick: () => setView('data') }, t('Open the table'))));
    this.root.scrollTop = top;
  }

  // ─── Chart ─────────────────────────────────────────────────────────────────

  build_chart() {
    this.stage = el('div.stage');
    this.notes = el('div.notes');
    this.root.replaceChildren(el('div.page-chart', this.stage, this.notes));
    this.update_chart();
  }
  update_chart() {
    const { doc, stage } = this;
    if (this.editing) return;
    const sc = this.scene = draw(doc);
    this.closePop();
    stage.style.setProperty('--ar', sc.w / sc.h);
    stage.classList.toggle('clear', !!doc.spec.clear);
    stage.innerHTML = toSVG(sc, { live: true, fluid: true, label: doc.spec.title || t('Chart') });
    const svg = stage.querySelector('svg');
    this.live = live(stage, svg);
    if (!sc.empty) {
      if (!doc.spec.title) stage.append(el('button.add-title', { type: 'button', onclick: () => this.editText('title') }, el('span', { html: icon('plus', 14) }), t('Add a title')));
      svg.addEventListener('click', e => {
        const text = e.target.closest('[data-edit]');
        if (text) { this.editText(text.dataset.edit, text); return; }
        const s = e.target.closest('[data-leg]')?.dataset.leg ?? e.target.closest('[data-s]')?.dataset.s;
        if (s !== undefined && sc.colors[s]) this.popColor(s, e);
      });
    }
    this.notes.replaceChildren(...sc.notes.map(n => el('p', el('span', { html: icon('info', 15) }), n)));
    emit('drawn', sc);
  }
  /** Write on the chart: click the title, subtitle, source or axis title. */
  editText(key, node = null) {
    const { doc, stage } = this, box = stage.getBoundingClientRect(), k = box.width / this.scene.w;
    const all = [...stage.querySelectorAll(`[data-edit="${key}"]`)].map(n => n.getBoundingClientRect()), r = all.length ? { left: Math.min(...all.map(q => q.left)), top: Math.min(...all.map(q => q.top)), bottom: Math.max(...all.map(q => q.bottom)) } : { left: box.left + 24 * k, top: box.top + 14 * k, bottom: box.top + 44 * k };
    const size = node ? parseFloat(node.getAttribute('font-size')) * k : 22 * k, axis = key === 'xTitle' || key === 'yTitle';
    this.closePop(); this.live?.hide();
    const old = doc.spec[key] || (axis ? all.length ? node.textContent : '' : '');
    const input = el('textarea.on-chart', { rows: Math.max(1, all.length), maxlength: 400, spellcheck: 'false', 'aria-label': t({ title: 'Title', subtitle: 'Subtitle', source: 'Source', xTitle: 'Title of the horizontal axis', yTitle: 'Title of the vertical axis' }[key]), style: { left: `${r.left - box.left - 7}px`, top: `${r.top - box.top - 5}px`, width: `${axis ? Math.min(260, box.width * 0.5) : box.right - r.left - 14 * k}px`, fontSize: `${Math.max(12, size)}px`, fontWeight: key === 'title' ? 700 : 400 } });
    input.value = old;
    if (axis && r.left - box.left + 260 > box.width) input.style.left = `${box.width - 275}px`;
    this.editing = true;
    const done = keep => {
      if (!this.editing) return;
      this.editing = false; input.remove();
      const v = input.value.replace(/\s*\n\s*/g, ' ').trim();
      if (keep && v !== old) doc.change('Edit text', d => { d.spec[key] = v; }); else this.update_chart();
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
    stage.append(input); input.focus(); input.select();
  }
  /** Colour of one series, right where it is. */
  popColor(name, e) {
    this.closePop(); this.live?.hide();
    const { doc } = this, box = this.root.getBoundingClientRect(), pal = theme(doc.spec).pal, cur = this.scene.colors[name];
    const set = c => doc.change('Change colour', d => { d.spec.colors = { ...d.spec.colors }; if (c) d.spec.colors[name] = c; else delete d.spec.colors[name]; if (!Object.keys(d.spec.colors).length) delete d.spec.colors; }, { merge: true });
    const pop = this.pop = el('div.series-pop', { role: 'dialog', 'aria-label': name }, el('strong', name),
      colorRow(cur, c => { set(c); }, { palette: pal }),
      el('div.row', el('button.btn.sm', { type: 'button', onclick: () => { this.closePop(); doc.change('Highlight', d => { d.spec.focus = d.spec.focus === name ? '' : name; }); } }, t(doc.spec.focus === name ? 'Stop highlighting' : 'Highlight')),
        doc.spec.colors?.[name] ? el('button.btn.sm', { type: 'button', onclick: () => set(null) }, t('Original colour')) : null));
    this.root.parentNode.append(pop);
    pop.style.left = `${Math.max(8, Math.min(e.clientX - box.left, box.width - pop.offsetWidth - 10))}px`;
    pop.style.top = `${Math.max(8, Math.min(e.clientY - box.top + 12, box.height - pop.offsetHeight - 10))}px`;
    pop.querySelector('.sw')?.focus({ preventScroll: true });
    this.away = ev => { if (ev.type === 'keydown' ? ev.key === 'Escape' : !pop.contains(ev.target)) this.closePop(); };
    setTimeout(() => { if (this.pop === pop) { addEventListener('pointerdown', this.away, true); addEventListener('keydown', this.away, true); } });
  }
  closePop() { this.pop?.remove(); this.pop = null; if (this.away) { removeEventListener('pointerdown', this.away, true); removeEventListener('keydown', this.away, true); this.away = null; } }

  // ─── Table ─────────────────────────────────────────────────────────────────

  build_data() {
    const { doc } = this, btn = (ic, label, run, id) => el('button.btn.sm', { type: 'button', onclick: run, dataset: { id } }, el('span', { html: icon(ic, 14) }), t(label));
    const sheets = doc.sheets?.length > 1 ? selectEl(doc.sheets.map((s, i) => [i, s.name]), doc.sheet, v => this.actions.useSheet(+v)) : null;
    if (sheets) { sheets.setAttribute('aria-label', t('Sheet')); for (const o of sheets.options) o.textContent = doc.sheets[o.value].name; }
    this.info = el('span.dt-info');
    this.root.replaceChildren(el('div.page-data',
      el('div.dt-bar', sheets, btn('plus', 'Row', () => this.actions.addRow(), 'add-row'), btn('plus', 'Column', () => this.actions.addColumn(), 'add-col'), btn('transpose', 'Swap rows and columns', () => this.actions.transpose(), 'transpose'), el('div.grow'), this.info),
      this.table.node));
    this.table.setDoc(doc);
    this.update_data({ data: true });
  }
  update_data({ data } = {}) {
    if (data) this.table.refresh();
    const p = this.doc.p, off = p.rows.length - p.n;
    this.info.textContent = [t('{n} rows × {m} columns', { n: p.rows.length.toLocaleString(LANG), m: p.cols.length }), off ? t('{n} left out', { n: off }) : ''].filter(Boolean).join(' · ');
  }
}
