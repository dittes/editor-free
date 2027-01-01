// inspector.js
// Right-hand panel: the settings of what is selected, or of the page.

import { state, on, prefs } from './store.js';
import { el, slider, segmented, checkboxEl, selectEl, showMenu, pickFiles, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { FAMILIES, GROUPS, WEIGHTS, family, ownFonts, cssName, load, addOwn } from './fonts.js';
import { SHAPES } from './shapes.js';
import { cssPaint, first, mix, linear } from './paint.js';
import { MM } from './doc.js';
import { sizeText, fromUnits, toUnits } from './formats.js';
import { NEUTRAL } from './pictures.js';
import { artOf } from './art.js';
import { monthName } from './calendar.js';
import { shapeIcon } from './library.js';

const named = (label, node) => { node.setAttribute('aria-label', t(label)); return node; };
const sec = (title, ...kids) => el('div.insp-sec', title ? el('h3', t(title)) : null, ...kids);
const prop = (label, ...kids) => el('div.prop', el('span.prop-label', t(label)), ...kids);
const NAMES = { text: 'Text', shape: 'Shape', line: 'Line', image: 'Picture', art: 'Drawing', qr: 'QR code', calendar: 'Calendar' };
const pct = v => `${v} %`, deg = v => `${v}°`;
const BASE = ['#000000', '#ffffff', '#6b7280', '#e63946', '#f97316', '#ffd60a', '#2a9d5c', '#0ea5e9', '#4f46e5', '#db2777'];

export class Inspector {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null; this.busy = false;
    this.head = el('div.insp-title'); this.body = el('div.insp-scroll');
    on('fonts', () => this.names());
  }
  setDoc(doc) {
    for (const n of ['change', 'select', 'page']) this.doc?.removeEventListener(n, this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); };
    for (const n of ['change', 'select', 'page']) doc?.addEventListener(n, this.onChange);
    this.root.replaceChildren(...(doc ? [this.head, this.body] : []));
    this.render();
  }
  /** live = part of a drag: one undo step, and this panel is not rebuilt. */
  set(label, fn, live = false) { this.busy = live; try { this.doc.change(label, fn, { merge: live }); } finally { this.busy = false; } }

  render() {
    const d = this.doc;
    if (!d) return;
    const sel = d.selected, one = sel.length === 1 ? sel[0] : null, types = new Set(sel.map(o => o.type)), type = types.size === 1 ? sel[0].type : null, scroll = this.key === d.selection.join() ? this.body.scrollTop : 0;
    this.key = d.selection.join();
    this.head.replaceChildren(...[el('span', { html: icon({ text: 'textT', shape: 'shapes', line: 'line', image: 'image', art: 'flower', qr: 'qr', calendar: 'calendar' }[type] || (sel.length ? 'group' : 'file'), 16) }), el('span', sel.length > 1 ? t('{n} objects selected', { n: sel.length }) : t(one ? NAMES[one.type] : 'Page')), el('div.grow'),
      sel.length ? el('button.icon-btn.sm', { type: 'button', 'data-tip': sel.every(o => o.lock) ? 'Unlock' : 'Lock', 'aria-label': t(sel.every(o => o.lock) ? 'Unlock' : 'Lock'), html: icon(sel.every(o => o.lock) ? 'lock' : 'unlock', 15), onclick: () => this.actions.lock(!sel.every(o => o.lock)) }) : null].filter(Boolean));
    const S = (label, fn, live) => this.set(label, x => { for (const o of x.selected) fn(o); }, live);
    const parts = [];
    if (!sel.length) parts.push(...this.page());
    else {
      if (type === 'text') parts.push(...this.text(sel[0], S));
      if (type === 'shape') parts.push(...this.shape(sel[0], S));
      if (type === 'line') parts.push(...this.line(sel[0], S));
      if (one?.type === 'image') parts.push(...this.image(one, S));
      if (one?.type === 'art') parts.push(this.cols(one, S));
      if (one?.type === 'qr') parts.push(...this.qr(one, S));
      if (one?.type === 'calendar') parts.push(...this.calendar(one, S));
      parts.push(this.arrange(sel), this.look(sel[0], S, type), this.place(sel, one));
    }
    this.body.replaceChildren(...parts.filter(Boolean));
    this.body.scrollTop = scroll;
  }

  /** Colour or gradient. value null = none. */
  paint(value, onChange, { none = false, gradient = true } = {}) {
    const d = this.doc, grad = value && typeof value === 'object', list = [...new Set([...d.palette, ...d.colors().slice(0, 10), ...BASE].map(c => c.toLowerCase()))].slice(0, 18), wrap = el('div.ds-paint');
    const swatch = (c, on_, run) => el(`button.sw${on_ ? '.on' : ''}`, { type: 'button', dataset: { v: c }, style: { '--c': c }, 'aria-label': c, onclick: run });
    const well = (c, run) => { const i = el('input.sw-custom', { type: 'color', value: c, 'data-tip': 'Custom colour', 'aria-label': t('Custom colour') }); i.addEventListener('input', () => run(i.value, true)); i.addEventListener('change', () => this.render()); return i; };
    const row = el('div.swatches', none ? el(`button.sw.none${value ? '' : '.on'}`, { type: 'button', 'data-tip': 'No colour', 'aria-label': t('No colour'), onclick: () => onChange(null) }) : null, ...list.map(c => swatch(c, value === c, () => onChange(c))), well(first(value) || '#000000', onChange));
    wrap.append(row);
    if (gradient) {
      const base = first(value) || '#4f46e5';
      if (!grad) wrap.append(el('button.link-btn.ds-small', { type: 'button', onclick: () => onChange(linear(90, base, mix(base, d.palette.find(c => c.toLowerCase() !== base) || '#ffffff', 0.75))) }, t('Use a gradient')));
      else {
        const put = (i, c, live) => onChange({ ...value, s: value.s.map((q, k) => (k === i ? [q[0], c + q[1].slice(7)] : q)) }, live);
        wrap.append(el('div.row.wrap.ds-grad', ...value.s.map((q, i) => well(q[1].slice(0, 7), (c, live) => put(i, c, live))), el('div.ds-gradbar', { style: { background: cssPaint(value) } }),
          el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Swap the colours', 'aria-label': t('Swap the colours'), html: icon('swap', 14), onclick: () => onChange({ ...value, s: value.s.map((q, i) => [q[0], value.s[value.s.length - 1 - i][1]]) }) })),
        segmented([['linear', 'Straight'], ['radial', 'Round']], value.t, v => onChange({ ...value, t: v })),
        value.t === 'linear' ? slider(0, 360, 5, Math.round(((value.a % 360) + 360) % 360), v => onChange({ ...value, a: v }, true), deg) : null);
      }
    }
    return wrap;
  }

  text(o, S) {
    const f = family(o.font), cuts = f.styles.filter(s => !s.it), hasIt = f.styles.some(s => s.it), d = this.doc, pt = d.print ? 96 / 72 : 1;
    const size = el('input.input.ds-num', { type: 'number', min: 1, max: 2000, step: 'any', value: +(o.size / pt).toFixed(1), 'aria-label': t('Text size') });
    size.addEventListener('change', () => { const v = +size.value; if (v > 0) S('Text size', q => { q.size = v * pt; }); });
    const step = k => S('Text size', q => { q.size = Math.max(1, Math.round(q.size / pt * k) || 1) * pt; });
    const tog = (ic, tip, on_, run) => el('button.ds-tog', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), 'aria-pressed': String(!!on_), html: icon(ic, 16), onclick: run });
    return [
      sec('', this.fontButton(o, S),
        el('div.row', cuts.length > 1 ? named('Weight', selectEl(cuts.map(s => [s.wt, WEIGHTS[s.wt]]), cuts.reduce((b, s) => (Math.abs(s.wt - o.wt) < Math.abs(b.wt - o.wt) ? s : b)).wt, v => S('Weight', q => { q.wt = +v; }))) : null,
          el('div.ds-size', el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Smaller'), onclick: () => step(0.9) }, '−'), size, el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Larger'), onclick: () => step(1.1) }, '+'))),
        el('div.row.wrap', segmented([['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight']], o.align, v => S('Alignment', q => { q.align = v; })),
          el('div.ds-togs', hasIt ? tog('italic', 'Italic', o.it, () => S('Italic', q => { q.it = !o.it; })) : null, tog('underline', 'Underline', o.line === 'under', () => S('Underline', q => { q.line = o.line === 'under' ? null : 'under'; })), tog('strike', 'Strike through', o.line === 'strike', () => S('Strike through', q => { q.line = o.line === 'strike' ? null : 'strike'; })),
            el('button.ds-tog', { type: 'button', 'data-tip': 'Capitals', 'aria-label': t('Capitals'), 'aria-pressed': String(!!o.upper), onclick: () => S('Capitals', q => { q.upper = !o.upper; }) }, 'AA'))),
        prop('List', selectEl([['', 'None'], ['dot', 'Dots'], ['dash', 'Dashes'], ['check', 'Check marks'], ['num', 'Numbers']], o.list || '', v => S('List', q => { q.list = v || null; })))),
      sec('Colour', this.paint(o.fill, (v, live) => S('Text colour', q => { q.fill = v; }, live))),
      sec('Spacing and curve',
        prop('Line height', slider(70, 250, 1, Math.round((o.lh || 1.2) * 100), v => S('Line height', q => { q.lh = v / 100; }, true), pct)),
        prop('Letter spacing', slider(-10, 60, 1, Math.round((o.ls || 0) * 100), v => S('Letter spacing', q => { q.ls = v / 100; }, true), v => String(v))),
        prop('Curve', slider(-100, 100, 1, o.curve || 0, v => S('Curve', q => { q.curve = Math.abs(v) < 4 ? 0 : v; }, true), v => String(v)))),
      sec('Outline', prop('Thickness', slider(0, 20, 0.5, Math.round((o.sw || 0) / o.size * 1000) / 10, v => S('Outline', q => { q.sw = q.size * v / 100; if (v && !q.stroke) q.stroke = '#000000'; }, true), pct)), this.paint(o.stroke, (v, live) => S('Outline colour', q => { q.stroke = v; if (v && !q.sw) q.sw = q.size * 0.05; }, live), { none: true, gradient: false })),
      sec('Highlight', this.paint(o.bg, (v, live) => S('Highlight', q => { q.bg = v; if (v && q.pad === undefined) { q.pad = 0.25; q.br = 0.1; } }, live), { none: true, gradient: false }), o.bg ? prop('Round corners', slider(0, 100, 1, Math.round((o.br || 0) * 100), v => S('Round corners', q => { q.br = v / 100; }, true), pct)) : null),
    ];
  }

  fontButton(o, S) {
    load(o.font, o.wt, o.it).catch(() => {});
    return el('button.ds-font', { type: 'button', 'data-menu-trigger': '', 'aria-label': t('Font'), onclick: e => this.fontList(e.currentTarget, o, S) }, el('span', { style: { fontFamily: `"${cssName(o.font, o.wt, o.it)}"` } }, o.font), el('span', { html: icon('chevronDown', 12) }));
  }
  /** All fonts, each name written in itself. */
  fontList(at, o, S) {
    document.querySelector('.ds-fonts')?.remove();
    const r = at.getBoundingClientRect(), q = el('input.input', { type: 'search', placeholder: t('Search fonts'), 'aria-label': t('Search fonts') }), list = el('div.ds-fonts-list', { role: 'listbox' }), pop = el('div.ds-fonts', el('div.ds-fonts-top', q), list, el('button.btn.sm.block', { type: 'button', onclick: async () => { close(); const [f] = await pickFiles({ accept: '.ttf,.otf,.woff' }); if (f) this.ownFont(f, n => S('Font', x => { x.font = n; })); } }, t('Add your own font…')));
    const close = () => { pop.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', key, true); }, out = e => { if (!pop.contains(e.target)) close(); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); at.focus(); } };
    const see = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { see.unobserve(e.target); const n = e.target.dataset.font, wt = family(n).styles[0].wt; load(n, wt).then(() => { e.target.style.fontFamily = `"${cssName(n, wt)}"`; }).catch(() => {}); } }, { root: list, rootMargin: '150px' });
    const fill = () => {
      const s = q.value.trim().toLowerCase(), groups = [...(ownFonts().length ? [['own', 'Your fonts']] : []), ...GROUPS];
      list.replaceChildren(...groups.flatMap(([g, name]) => { const L = [...ownFonts(), ...FAMILIES].filter(f => f.group === g && (!s || f.name.toLowerCase().includes(s))); return L.length ? [el('div.ds-h', t(name)), ...L.map(f => el(`button.ds-fontrow${f.name === o.font ? '.on' : ''}`, { type: 'button', role: 'option', 'aria-selected': String(f.name === o.font), dataset: { font: f.name }, onclick: () => { close(); S('Font', x => { x.font = f.name; const w = f.styles.reduce((b, c) => (Math.abs(c.wt - x.wt) < Math.abs(b.wt - x.wt) ? c : b)).wt; x.wt = w; }); } }, f.name))] : []; }));
      list.querySelectorAll('[data-font]').forEach(n => see.observe(n));
    };
    q.addEventListener('input', fill);
    document.body.append(pop);
    const h = Math.min(460, innerHeight - 24);
    Object.assign(pop.style, { height: `${h}px`, width: `${Math.max(240, r.width)}px`, left: `${Math.max(8, Math.min(innerWidth - Math.max(240, r.width) - 8, r.left))}px`, top: `${Math.max(12, Math.min(innerHeight - h - 12, r.bottom + 4))}px` });
    fill();
    list.querySelector('.on')?.scrollIntoView({ block: 'center' });
    if (!document.body.classList.contains('mobile')) q.focus();
    setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', key, true); });
  }
  async ownFont(file, use) {
    try { const n = await addOwn(new Uint8Array(await file.arrayBuffer())); use?.(n); toast(t('The font "{name}" is ready. It is saved with your design.', { name: n }), { kind: 'success' }); return n; }
    catch (err) { console.info('font', err); toast(t('"{name}" is not a font this browser can read.', { name: file.name }), { kind: 'error' }); }
  }
  names() { for (const n of this.body.querySelectorAll('.ds-font > span:first-child')) n.style.fontFamily = n.style.fontFamily; }

  stroke(o, S, max = 20) {
    const u = this.doc.print ? MM : 1, lim = this.doc.print ? 5 : 60;
    return [prop('Thickness', slider(0, lim, this.doc.print ? 0.1 : 1, +((o.sw || 0) / u).toFixed(1), v => S('Border', q => { q.sw = v * u; if (v && !q.stroke) q.stroke = '#000000'; }, true), v => `${v} ${this.doc.print ? 'mm' : 'px'}`)),
      o.sw ? segmented([['', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']], o.dash || '', v => S('Border', q => { q.dash = v || null; })) : null];
  }
  round(o, S) { return (o.shape || 'rect') === 'rect' || o.shape === 'speech' ? prop('Round corners', slider(0, 100, 1, Math.round((o.r || 0) / (Math.min(o.w, o.h) / 2) * 100), v => S('Round corners', q => { q.r = Math.min(q.w, q.h) / 2 * v / 100; }, true), pct)) : null; }
  shape(o, S) {
    return [sec('Colour', this.paint(o.fill, (v, live) => S('Colour', q => { q.fill = v; if (!v && !q.stroke) { q.stroke = '#000000'; q.sw = q.sw || 2; } }, live), { none: true })),
      o.shape !== 'path' ? sec('Form', this.forms(o, S), this.round(o, S)) : null,
      sec('Border', ...this.stroke(o, S), o.sw ? this.paint(o.stroke, (v, live) => S('Border colour', q => { q.stroke = v; }, live), { gradient: false }) : null)];
  }
  forms(o, S) { return el('div.ds-forms', ...Object.keys(SHAPES).map(id => el(`button.ds-form${(o.shape || 'rect') === id ? '.on' : ''}`, { type: 'button', 'data-tip': SHAPES[id][0], 'aria-label': t(SHAPES[id][0]), html: shapeIcon(id, 20), onclick: () => S('Form', q => { q.shape = id; delete q.r; }) }))); }
  line(o, S) {
    const ends = [['', 'None'], ['arrow', 'Arrow'], ['dot', 'Dot'], ['bar', 'Bar']];
    return [sec('Colour', this.paint(o.stroke, (v, live) => S('Colour', q => { q.stroke = v; }, live), { gradient: false })), sec('Line', ...this.stroke(o, S), checkboxEl('Wavy', !!o.wavy, v => S('Wavy', q => { q.wavy = v; })),
      el('div.row', prop('Start', selectEl(ends, o.e1 || '', v => S('Line end', q => { q.e1 = v || null; }))), prop('End', selectEl(ends, o.e2 || '', v => S('Line end', q => { q.e2 = v || null; })))))];
  }
  image(o, S) {
    const A = this.actions, adj = { ...NEUTRAL, ...o.adj }, set = (k, v) => S('Adjust picture', q => { q.adj = { ...NEUTRAL, ...q.adj, [k]: v }; if (!q.adj.duo && Object.keys(NEUTRAL).every(n => !q.adj[n])) delete q.adj; }, true);
    const looks = [['None', null], ['Black and white', { s: -100 }], ['Warm', { t: 35, s: 10 }], ['Cool', { t: -35 }], ['Bright', { b: 15, c: 10, s: 15 }], ['Faded', { c: -30, s: -25, b: 10 }], ['Strong', { c: 35, s: 25 }], ['Two colours', { duo: [darkest(this.doc), lightest(this.doc)] }]];
    return [sec('', el('div.row.wrap', el('button.btn.sm', { type: 'button', onclick: () => A.replacePicture(o.id) }, el('span', { html: icon('image', 14) }), t(o.art ? 'Use your picture…' : 'Replace…')), el('button.btn.sm', { type: 'button', onclick: () => A.crop() }, el('span', { html: icon('crop', 14) }), t('Crop')), el('button.btn.sm', { type: 'button', onclick: () => A.fill() }, t('Fill the page'))), o.art ? el('p.insp-note', t('This is a sample picture. Put your own photo in its place, or keep it: you can use it freely.')) : null),
      o.art ? this.cols(o, S) : null,
      o.art ? null : sec('Look', el('div.chips', ...looks.map(([n, v]) => el('button.chip', { type: 'button', 'aria-pressed': String(JSON.stringify(v ? { ...NEUTRAL, ...v } : null) === JSON.stringify(o.adj ? { ...NEUTRAL, ...o.adj } : null)), onclick: () => S('Look', q => { if (v) q.adj = { ...NEUTRAL, ...v }; else delete q.adj; }) }, t(n)))),
        el('details.adv', { open: this.adv, ontoggle: e => { this.adv = e.target.open; } }, el('summary', t('Fine-tune')), el('div.stack', ...[['b', 'Brightness', -100], ['c', 'Contrast', -100], ['s', 'Saturation', -100], ['t', 'Warmth', -100], ['blur', 'Blur', 0]].map(([k, n, min]) => prop(n, slider(min, 100, 1, adj[k] || 0, v => set(k, v), v => String(v))))))),
      sec('Frame', this.forms(o, S), this.round(o, S), ...this.stroke(o, S), o.sw ? this.paint(o.stroke, (v, live) => S('Border colour', q => { q.stroke = v; }, live), { gradient: false }) : null),
      sec('Colour over the picture', this.paint(o.tint?.c || null, (v, live) => S('Colour over the picture', q => { if (v) q.tint = { c: v, o: q.tint?.o ?? 0.4 }; else delete q.tint; }, live), { none: true }), o.tint ? slider(5, 100, 1, Math.round(o.tint.o * 100), v => S('Colour over the picture', q => { q.tint = { ...q.tint, o: v / 100 }; }, true), pct) : null)];
  }
  cols(o, S) {
    const A = artOf(o.art), cols = (o.cols || A.cols).slice();
    return sec('Colours', el('div.ds-cols', ...cols.map((c, i) => { const w = el('input.ds-well', { type: 'color', value: c, 'aria-label': t('Colour {n}', { n: i + 1 }) }); w.addEventListener('input', () => S('Colours', q => { q.cols = (q.cols || A.cols).slice(); q.cols[i] = w.value; }, true)); return w; })),
      el('div.row.wrap', el('button.link-btn.ds-small', { type: 'button', onclick: () => S('Colours', q => { q.cols = A.cols.slice(); }) }, t('Original colours')), this.doc.palette.length ? el('button.link-btn.ds-small', { type: 'button', onclick: () => S('Colours', q => { const p = this.doc.palette; q.cols = A.cols.map((_, i) => p[i % p.length]); }) }, t('Colours of the design')) : null));
  }
  qr(o, S) {
    const a = el('textarea.input', { rows: 3, 'aria-label': t('Web address or text'), placeholder: 'https://' }); a.value = o.data;
    a.addEventListener('input', () => S('QR code', q => { q.data = a.value.trim() || ' '; }, true));
    return [sec('Web address or text', a, el('p.insp-note', t('Test the code with your phone before you print it. Dark on light works best.'))), sec('Colour', this.paint(o.fill, (v, live) => S('Colour', q => { q.fill = v; }, live), { gradient: false }), prop('Background', this.paint(o.bg, (v, live) => S('Background', q => { q.bg = v; }, live), { none: true, gradient: false })), checkboxEl('Dots instead of squares', !!o.dots, v => S('QR code', q => { q.dots = v; })))];
  }
  calendar(o, S) {
    const y = el('input.input.ds-num', { type: 'number', min: 1900, max: 2200, value: o.year, 'aria-label': t('Year') }); y.addEventListener('change', () => S('Year', q => { q.year = Math.max(1900, Math.min(2200, Math.round(+y.value) || q.year)); }));
    const well = (i, n) => { const w = el('input.ds-well', { type: 'color', value: o.cols[i], 'aria-label': t(n) }); w.addEventListener('input', () => S('Colours', q => { q.cols = q.cols.slice(); q.cols[i] = w.value; }, true)); return w; };
    return [sec('', el('div.row', named('Month', selectEl(Array.from({ length: 12 }, (_, m) => [m, monthName(2024, m)]), o.month, v => S('Month', q => { q.month = +v; }))), y), checkboxEl('Week starts on Sunday', !!o.sunday, v => S('Calendar', q => { q.sunday = v; })), checkboxEl('Name of the month', o.head !== false, v => S('Calendar', q => { q.head = v; })), checkboxEl('Boxes to write in', !!o.grid, v => S('Calendar', q => { q.grid = v; })), this.fontButton({ ...o, it: false }, S)), sec('Colours', el('div.ds-cols', well(0, 'Numbers'), well(1, 'Name and Sundays'), well(2, 'Lines')))];
  }

  arrange(sel) {
    const A = this.actions, b = (ic, tip, run) => el('button.icon-btn.sm', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: run }), many = sel.length > 1;
    return sec(many ? 'Align with each other' : 'Align on the page', el('div.ds-align', b('alignL', 'Left', () => A.align('l')), b('alignCH', 'Centre', () => A.align('ch')), b('alignR', 'Right', () => A.align('r')), b('alignT', 'Top', () => A.align('t')), b('alignCV', 'Middle', () => A.align('cv')), b('alignB', 'Bottom', () => A.align('b')), sel.length > 2 ? b('distH', 'Same gaps across', () => A.align('dh')) : null, sel.length > 2 ? b('distV', 'Same gaps down', () => A.align('dv')) : null),
      el('div.ds-align', b('bringFront', 'Bring to front', () => A.order(2)), b('bringForward', 'Bring forward', () => A.order(1)), b('sendBackward', 'Send backward', () => A.order(-1)), b('sendBack', 'Send to back', () => A.order(-2)), b('flipH', 'Mirror', () => A.flip('fx')), b('flipV', 'Turn upside down', () => A.flip('fy'))));
  }
  look(o, S, type) {
    const u = this.doc.print ? MM * 0.25 : 1, sh = o.shadow;
    return sec('Opacity and shadow', slider(0, 100, 1, Math.round((o.op ?? 1) * 100), v => S('Opacity', q => { q.op = v / 100; }, true), pct),
      checkboxEl('Shadow', !!sh, v => S('Shadow', q => { const k = Math.max(4, Math.min(q.size || q.h, q.h) * 0.06); if (v) q.shadow = { x: 0, y: k * 0.5, b: k * 1.6, c: '#000000', o: 0.3 }; else delete q.shadow; })),
      sh ? prop('Softness', slider(0, 100, 1, Math.round(sh.b / u), v => S('Shadow', q => { q.shadow = { ...q.shadow, b: v * u }; }, true))) : null,
      sh ? prop('Distance', slider(0, 60, 1, Math.round(sh.y / u), v => S('Shadow', q => { q.shadow = { ...q.shadow, y: v * u, x: 0 }; }, true))) : null,
      sh ? prop('Strength', slider(5, 100, 1, Math.round(sh.o * 100), v => S('Shadow', q => { q.shadow = { ...q.shadow, o: v / 100 }; }, true), pct)) : null);
  }
  place(sel, one) {
    if (!one) return null;
    const d = this.doc, F = v => +fromUnits(v, d.unit).toFixed(d.print ? 1 : 0), fld = (k, label) => { const i = el('input.input', { type: 'number', step: 'any', value: k === 'rot' ? one.rot || 0 : F(one[k]), 'aria-label': t(label), disabled: !!one.lock || (k === 'h' && one.type !== 'shape' && one.type !== 'image' && one.type !== 'calendar') || (k === 'w' && !!one.curve) }); i.addEventListener('change', () => { const v = +i.value; if (!Number.isFinite(v) || ((k === 'w' || k === 'h') && v <= 0)) return; this.set('Size and place', x => { const o = x.get(one.id); if (k === 'rot') o.rot = v; else if (k === 'w' && (o.type === 'art' || o.type === 'qr')) { const f = toUnits(v, d.unit) / o.w; o.w *= f; o.h *= f; } else o[k] = toUnits(v, d.unit); }); }); return el('label.ds-xy', el('span', t(label)), i); };
    return el('details.adv.insp-sec', { open: prefs('place') === true, ontoggle: e => prefs('place', e.target.open) }, el('summary', t('Size and place')), el('div.ds-place', fld('x', 'Left'), fld('y', 'Top'), fld('w', 'Width'), fld('h', 'Height'), fld('rot', 'Angle')));
  }

  page() {
    const d = this.doc, A = this.actions, P = (v, live) => this.set('Background', x => { x.page.bg = v; }, live);
    return [el('p.insp-help', t('Click something on the page to change it. Click it again to type or to crop.')),
      sec('Background', this.paint(d.page.bg, P, { none: true }), d.pages.length > 1 ? el('button.link-btn.ds-small', { type: 'button', onclick: () => this.set('Background', x => { const bg = x.page.bg; for (const p of x.pages) p.bg = structuredClone(bg); }) }, t('Use on all pages')) : null),
      sec('Size', el('div.ds-sizeline', sizeText(d.w, d.h, d.unit)), el('button.btn.sm', { type: 'button', onclick: () => A.resize() }, el('span', { html: icon('resize', 14) }), t('Change the size…'))),
      sec('Colours and fonts', el('p.insp-note', t('Change all colours or both fonts with one click under Design on the left.')), el('button.btn.sm', { type: 'button', onclick: () => A.tab('design') }, el('span', { html: icon('palette', 14) }), t('Colours and fonts'))),
      sec('Finished?', el('button.btn.primary.sm', { type: 'button', onclick: () => A.export() }, t('Export…')))];
  }
}
const byLum = (d, k) => { const L = d.palette.length ? d.palette : ['#1b1b3a', '#fff4e6'], v = c => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.6 + parseInt(c.slice(5, 7), 16) * 0.1; return [...L].sort((a, b) => k * (v(a) - v(b)))[0]; };
const darkest = d => byLum(d, 1), lightest = d => byLum(d, -1);
