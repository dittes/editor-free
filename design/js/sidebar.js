// sidebar.js
// Left panel: templates, elements, text, pictures, colours and fonts, layers.

import { on, prefs } from './store.js';
import { el, pickFiles } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { gallery } from './gallery.js';
import { ARTWORKS, ART_GROUPS, SCENES, artOf } from './art.js';
import { SHAPES } from './shapes.js';
import { shapeIcon, artThumb, lazy } from './library.js';
import { icons } from './lib.js';
import { PALETTES, PAIRS } from './palettes.js';
import { cssName, load } from './fonts.js';
import { first } from './paint.js';

const TABS = [['templates', 'template', 'Templates'], ['elements', 'shapes', 'Elements'], ['text', 'textT', 'Text'], ['pictures', 'images', 'Pictures'], ['design', 'palette', 'Colours and fonts'], ['layers', 'layers', 'Layers']];
const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const H = s => el('div.ds-h', t(s));
export const DRAG = 'application/x-design-item';
const draggable = (node, item) => { node.draggable = true; node.addEventListener('dragstart', e => { e.dataTransfer.setData(DRAG, JSON.stringify(item)); e.dataTransfer.effectAllowed = 'copy'; }); return node; };

export function objectName(o) {
  if (o.name) return o.name;
  if (o.type === 'text') return o.text.replace(/\s+/g, ' ').trim() || t('Empty text');
  if (o.type === 'art') return t(artOf(o.art)?.name || ARTWORKS.find(a => a.id === o.art)?.name || 'Drawing');
  if (o.type === 'shape') return o.shape === 'path' ? t('Symbol') : t(SHAPES[o.shape]?.[0] || 'Shape');
  return t({ line: 'Line', image: 'Picture', qr: 'QR code', calendar: 'Calendar' }[o.type]);
}

// Text styles to start from: [name, family, weight, size as a part of the page width, more]
const STYLES = [
  ['Heading', 'Poppins', 800, 0.1, {}], ['Subheading', 'Poppins', 600, 0.05, {}], ['Body text', 'Inter', 400, 0.03, { lh: 1.4 }],
];
const EFFECTS = [
  ['Sale', 'Anton', 400, 0.18, { upper: true, fill: '#e63946' }], ['Hello!', 'Pacifico', 400, 0.14, { fill: '#db2777' }], ['Thank you', 'Great Vibes', 400, 0.14, { fill: '#8a6d3b' }], ['New', 'Archivo Black', 400, 0.1, { fill: '#111111', bg: '#ffd60a', pad: 0.3, br: 0.1 }],
  ['Party', 'Shrikhand', 400, 0.14, { fill: '#ffffff', stroke: '#5f3dc4', swk: 0.06 }], ['Neon', 'Righteous', 400, 0.13, { fill: '#39e6d0', glow: '#00c2b2' }], ['Happy birthday', 'Baloo 2', 800, 0.09, { curve: 30, fill: '#f97316' }], ['Elegant', 'Cinzel', 400, 0.08, { ls: 0.2, upper: true, fill: '#1d2d50' }],
  ['Note to self', 'Space Mono', 400, 0.05, { fill: '#1c1c21', bg: '#e5e7eb', pad: 0.4, br: 0.3 }], ['Gold', 'Playfair Display', 900, 0.13, { fill: { t: 'linear', a: 90, s: [[0, '#f6e27a'], [0.5, '#cb9b51'], [1, '#8a5a19']] } }], ['One\nTwo\nThree', 'Nunito', 700, 0.045, { list: 'check', align: 'left', lh: 1.5 }], ['Comic', 'Bungee', 400, 0.11, { fill: '#ffd60a', stroke: '#111111', swk: 0.05 }],
];

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.actions = actions; this.doc = null; this.tab = prefs('sideTab') || 'templates'; this.panes = {}; this.views = {};
    this.railButtons = TABS.map(([id, ic, label]) => el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20), onclick: () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id) }));
    rail.replaceChildren(...this.railButtons);
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.ds-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    on('pictures', () => this.renderPictures());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }
  setDoc(doc) {
    for (const n of ['change', 'select', 'page']) this.doc?.removeEventListener(n, this.onChange);
    this.doc = doc;
    this.onChange = e => { if (this.tab === 'layers') this.renderLayers(); if (this.tab === 'design' && e.type === 'change' && !this.held) this.renderDesign(); if (this.tab === 'pictures' && e.type === 'change') this.renderUploads(); };
    for (const n of ['change', 'select', 'page']) doc?.addEventListener(n, this.onChange);
    if (doc) this.fill();
  }
  show(tab, initial = false) {
    document.body.classList.toggle('side-collapsed', !tab);
    if (!initial) prefs('sidebar', !!tab);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.railButtons) b.classList.toggle('on', !!tab && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (this.doc) this.fill();
  }
  /** Panels are made when they are first looked at. */
  fill() {
    const v = this.views[this.tab];
    if (this.tab === 'templates' && !this.gallery) { this.gallery = gallery({ root: v, actions: this.actions, size: 260 }); v.append(this.gallery.node); }
    if (this.tab === 'elements' && !v.firstChild) this.buildElements();
    if (this.tab === 'text' && !v.firstChild) this.buildText();
    if (this.tab === 'pictures') this.renderPictures();
    if (this.tab === 'design') this.renderDesign();
    if (this.tab === 'layers') this.renderLayers();
  }

  // ─── Elements ─────────────────────────────────────────────────────────────

  buildElements() {
    const v = this.views.elements, A = this.actions, q = el('input.input', { type: 'search', placeholder: t('Search drawings and symbols'), 'aria-label': t('Search drawings and symbols') }), out = el('div.ds-el'), see = lazy(v, img => artThumb(img.dataset.art));
    const art = a => draggable(el('button.ds-art', { type: 'button', 'data-tip': a.name, 'aria-label': t(a.name), dataset: { art: a.id }, onclick: () => A.addArt(a.id) }, see(el('img', { alt: '', dataset: { art: a.id } }))), { art: a.id });
    const shape = id => draggable(el('button.ds-shape', { type: 'button', 'data-tip': SHAPES[id][0], 'aria-label': t(SHAPES[id][0]), dataset: { shape: id }, html: shapeIcon(id, 30), onclick: () => A.addShape(id) }), { shape: id });
    const ln = (name, o) => el('button.ds-shape', { type: 'button', 'data-tip': name, 'aria-label': t(name), onclick: () => A.addLine(o), html: `<svg width="34" height="20" viewBox="0 0 34 20" fill="none" stroke="currentColor" stroke-width="2.4" ${o.dash === 'dash' ? 'stroke-dasharray="6 4"' : o.dash === 'dot' ? 'stroke-dasharray=".1 5" stroke-linecap="round"' : ''}><path d="${o.wavy ? 'M2 10q4-7 8 0t8 0 8 0 6-4' : `M2 10H${o.e2 ? 28 : 32}`}"/>${o.e2 === 'arrow' ? '<path d="M25 5l8 5-8 5z" fill="currentColor" stroke="none"/>' : ''}${o.e1 === 'dot' ? '<circle cx="4" cy="10" r="3" fill="currentColor" stroke="none"/><circle cx="30" cy="10" r="3" fill="currentColor" stroke="none"/>' : ''}</svg>` });
    let n = 0;
    const draw = async () => {
      const my = ++n, s = plain(q.value.trim());
      if (!s) {
        out.replaceChildren(
          H('Useful'), el('div.ds-tools', ...[['qr', 'QR code', () => A.addQr()], ['calendar', 'Calendar', () => A.addCalendar()]].map(([ic, name, run]) => el('button.btn.sm', { type: 'button', onclick: run }, el('span', { html: icon(ic, 15) }), t(name)))),
          H('Shapes'), el('div.ds-shapes', ...Object.keys(SHAPES).map(shape)),
          H('Lines'), el('div.ds-shapes', ln('Line', {}), ln('Dashed line', { dash: 'dash' }), ln('Dotted line', { dash: 'dot' }), ln('Arrow', { e2: 'arrow' }), ln('Line with dots', { e1: 'dot', e2: 'dot' }), ln('Wavy line', { wavy: true })),
          ...ART_GROUPS.flatMap(([g, name]) => [H(name), el('div.ds-arts', ...ARTWORKS.filter(a => a.group === g).map(art))]),
          H('Symbols'), el('p.insp-note', t('Search above for one of {n} symbols, such as phone, heart or car.', { n: 880 })), el('div.ds-shapes', { id: 'dsSymbols' }));
        this.symbols(out.querySelector('#dsSymbols'), '', my, () => n);
        return;
      }
      const arts = ARTWORKS.filter(a => plain(`${a.name} ${t(a.name)} ${a.words}`).includes(s)), shapes = Object.keys(SHAPES).filter(id => plain(`${SHAPES[id][0]} ${t(SHAPES[id][0])}`).includes(s)), sym = el('div.ds-shapes');
      out.replaceChildren(...(arts.length ? [H('Drawings'), el('div.ds-arts', ...arts.map(art))] : []), ...(shapes.length ? [H('Shapes'), el('div.ds-shapes', ...shapes.map(shape))] : []), H('Symbols'), sym);
      const found = await this.symbols(sym, s, my, () => n);
      if (my === n && !found) sym.replaceWith(el('p.insp-note', t(arts.length || shapes.length ? 'No symbol with this name.' : 'Nothing found. The symbols have English names.')));
    };
    let wait = 0;
    q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(draw, 150); });
    v.replaceChildren(el('div.ds-top', q), out);
    draw();
  }
  async symbols(box, s, my, now) {
    const all = await icons();
    if (my !== now()) return 0;
    const POP = ['phone', 'envelope', 'map-pin', 'globe', 'clock', 'calendar', 'heart', 'star', 'check-circle', 'instagram-logo', 'facebook-logo', 'whatsapp-logo', 'youtube-logo', 'tiktok-logo', 'linkedin-logo', 'shopping-cart', 'tag', 'gift', 'house', 'car', 'coffee', 'fork-knife', 'music-note', 'camera', 'arrow-right', 'thumbs-up', 'smiley', 'lightbulb', 'wifi-high', 'currency-eur'];
    const list = s ? all.filter(i => i.n.includes(s) || plain(String(i.k || '')).includes(s)).sort((a, b) => b.n.startsWith(s) - a.n.startsWith(s)).slice(0, 90) : POP.map(n => all.find(i => i.n === n)).filter(Boolean);
    box.replaceChildren(...list.map(i => draggable(el('button.ds-shape', { type: 'button', 'data-tip': i.n.replace(/-/g, ' '), 'aria-label': i.n.replace(/-/g, ' '), onclick: () => this.actions.addSymbol(i), html: `<svg width="28" height="28" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="${i.d}"/></svg>` }), { symbol: i.n })));
    return list.length;
  }

  // ─── Text ─────────────────────────────────────────────────────────────────

  buildText() {
    const A = this.actions, face = (n, f, wt) => { load(f, wt).then(() => { n.style.fontFamily = `"${cssName(f, wt)}"`; }).catch(() => {}); return n; };
    const big = ([name, f, wt, k, o], i) => el('button.ds-textbtn', { type: 'button', dataset: { style: name }, onclick: () => A.addText({ text: t(name), font: f, wt, k, ...o }) }, face(el('span', { style: { fontSize: `${[24, 17, 13][i]}px` } }, t(name)), f, wt));
    const fx = ([name, f, wt, k, o]) => el('button.ds-fx', { type: 'button', 'aria-label': t(name), onclick: () => A.addText({ text: t(name), font: f, wt, k, align: 'center', ...o }) }, face(el('span', { style: { color: typeof o.fill === 'string' ? o.fill : first(o.fill || '#333333'), background: o.bg || '', textTransform: o.upper ? 'uppercase' : '', letterSpacing: o.ls ? `${o.ls}em` : '', webkitTextStroke: o.stroke ? `2px ${o.stroke}` : '', paintOrder: 'stroke fill', textShadow: o.glow ? `0 0 8px ${o.glow}` : '', ...(typeof o.fill === 'object' ? { backgroundImage: 'linear-gradient(#e7cf6a,#8a5a19)', webkitBackgroundClip: 'text', color: 'transparent' } : {}), ...(o.list ? { fontSize: '12px', lineHeight: 1.35, whiteSpace: 'pre', textAlign: 'left' } : {}) } }, o.list ? t(name).split('\n').map(x => `✓ ${x}`).join('\n') : t(name)), f, wt));
    const pair = ([a, b]) => el('button.ds-pair', { type: 'button', onclick: () => A.addPair(a, b) }, face(el('strong', a), a, 700), face(el('span', b), b, 400));
    this.views.text.replaceChildren(el('div.ds-texts', ...STYLES.map(big)), el('div.ds-pad', el('button.btn.sm', { type: 'button', onclick: () => A.ownFont() }, el('span', { html: icon('plus', 14) }), t('Add your own font…'))), H('Ready-made styles'), el('div.ds-fxs', ...EFFECTS.map(fx)), H('Heading with text'), el('div.ds-pairs', ...PAIRS.slice(1, 15).map(pair)));
  }

  // ─── Pictures ─────────────────────────────────────────────────────────────

  renderPictures() {
    const v = this.views.pictures, A = this.actions;
    if (!v.firstChild) {
      const see = lazy(v, img => artThumb(img.dataset.art, 240));
      this.uploads = el('div.ds-pics');
      v.append(el('div.ds-pad', el('button.btn.primary.block', { type: 'button', onclick: async () => { for (const f of await pickFiles({ accept: 'image/*', multiple: true })) await A.addPicture(f); } }, el('span', { html: icon('plus', 15) }), t('Add your pictures…')), el('p.insp-note', t('Or drag them onto the page. They stay on this computer.'))),
        this.upHead = H('In this design'), this.uploads, H('Sample pictures'), el('p.insp-note.ds-pad0', t('Drawn for Design Studio. Use them freely, also for your business.')),
        el('div.ds-pics', ...Object.entries(SCENES).map(([id, s]) => draggable(el('button.ds-pic', { type: 'button', 'data-tip': s[0] ?? s.name, 'aria-label': t(s[0] ?? s.name), dataset: { scene: id }, onclick: () => A.useScene(id) }, see(el('img', { alt: '', dataset: { art: id } }))), { scene: id }))));
    }
    this.renderUploads();
  }
  renderUploads() {
    const d = this.doc, list = d ? [...d.assets.values()] : [], key = list.map(a => a.id).join();
    if (!this.uploads || this.upKey === `${d?.id}|${key}`) return;
    this.upKey = `${d?.id}|${key}`;
    this.upHead.hidden = !list.length;
    this.uploads.replaceChildren(...list.map(a => { const k = 240 / Math.max(a.w, a.h), c = el('canvas', { width: Math.max(1, Math.round(a.w * k)), height: Math.max(1, Math.round(a.h * k)) }); c.getContext('2d').drawImage(a.screen, 0, 0, c.width, c.height); return draggable(el('button.ds-pic', { type: 'button', title: a.name, 'aria-label': a.name, onclick: () => this.actions.useAsset(a.id) }, c), { asset: a.id }); }));
  }

  // ─── Colours and fonts ────────────────────────────────────────────────────

  renderDesign() {
    const d = this.doc, A = this.actions, v = this.views.design, top = v.scrollTop, cols = d.colors().slice(0, 12);
    const face = (n, f, wt) => { load(f, wt).then(() => { n.style.fontFamily = `"${cssName(f, wt)}"`; }).catch(() => {}); return n; };
    const well = c => { const i = el('input.ds-well', { type: 'color', value: c, 'aria-label': t('Change {c} everywhere', { c }) }); let now = c; i.addEventListener('input', () => { this.held = true; const from = now; now = i.value; d.change('Colours', x => x.recolor({ [from.toLowerCase()]: now }), { merge: true }); }); i.addEventListener('change', () => { this.held = false; this.renderDesign(); }); return i; };
    const pair = d.pair || [];
    v.replaceChildren(H('Colours in this design'), el('p.insp-note.ds-pad0', t('Click a colour to change it on every page.')), el('div.ds-cols.ds-padx', ...cols.map(well)), el('div.ds-padx', el('button.btn.sm', { type: 'button', onclick: () => A.shuffle() }, el('span', { html: icon('sparkle', 14) }), t('Mix the colours'))),
      H('Colour sets'), el('div.ds-pals', ...PALETTES.map(([name, list]) => el('button.ds-pal', { type: 'button', 'data-tip': name, 'aria-label': t(name), onclick: () => A.palette(list) }, ...list.map(c => el('i', { style: { background: c } }))))),
      H('Fonts for the whole design'), el('div.ds-pairs', ...PAIRS.map(([a, b]) => el(`button.ds-pair${pair[0] === a && pair[1] === b ? '.on' : ''}`, { type: 'button', onclick: () => A.fontPair(a, b) }, face(el('strong', a), a, 700), face(el('span', b), b, 400)))));
    v.scrollTop = top;
  }

  // ─── Layers ───────────────────────────────────────────────────────────────

  renderLayers() {
    const d = this.doc, v = this.views.layers, A = this.actions;
    if (!d) return;
    const list = [...d.objects].reverse();
    if (!list.length) { v.replaceChildren(el('p.insp-help', t('This page is empty.'))); return; }
    const top = v.scrollTop;
    v.replaceChildren(...list.map(o => {
      const btn = (ic, tip, run, on_) => el(`button.icon-btn.sm${on_ ? '.keep' : ''}`, { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 14), onclick: e => { e.stopPropagation(); run(); } });
      const row = el(`div.ds-layer${d.selection.includes(o.id) ? '.on' : ''}${o.hidden ? '.off' : ''}`, { tabindex: 0, role: 'button', draggable: true, dataset: { id: o.id }, onclick: e => d.select(e.shiftKey || e.ctrlKey || e.metaKey ? [...d.selection, o.id] : o.id, { deep: true }), onkeydown: e => { if (e.key === 'Enter') d.select(o.id, { deep: true }); } },
        el('span', { html: icon({ text: 'textT', line: 'line', image: 'image', art: 'flower', qr: 'qr', calendar: 'calendar' }[o.type] || 'shapes', 15) }), el('span.ds-layer-name', objectName(o)), o.grp ? el('span.ds-ingroup', { html: icon('group', 12) }) : null,
        btn(o.lock ? 'lock' : 'unlock', o.lock ? 'Unlock' : 'Lock', () => d.change(o.lock ? 'Unlock' : 'Lock', x => { const q = x.get(o.id); if (q.lock) delete q.lock; else q.lock = true; }), o.lock), btn(o.hidden ? 'eyeOff' : 'eye', o.hidden ? 'Show' : 'Hide', () => d.change(o.hidden ? 'Show' : 'Hide', x => { const q = x.get(o.id); if (q.hidden) delete q.hidden; else q.hidden = true; }), o.hidden));
      row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-layer', o.id); e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-layer')) { e.preventDefault(); e.stopPropagation(); row.classList.toggle('drop-b', e.offsetY > row.offsetHeight / 2); row.classList.toggle('drop-a', e.offsetY <= row.offsetHeight / 2); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop-a', 'drop-b'));
      row.addEventListener('drop', e => { const id = e.dataTransfer.getData('text/x-layer'); if (!id || id === o.id) { this.renderLayers(); return; } e.preventDefault(); e.stopPropagation(); A.layerTo(id, o.id, row.classList.contains('drop-a')); });
      return row;
    }));
    v.scrollTop = top;
  }
}
