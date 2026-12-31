// sidebar.js
// Left panel: Templates, Stickers, Layout (panels, size, caption bars) and Layers.

import { on, prefs } from './store.js';
import { el, colorRow, slider, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { MemeDoc } from './doc.js';
import { TEMPLATES, CATEGORIES, LAYOUTS, buildTemplate } from './templates.js';
import { STICKER_GROUPS, sticker } from './art.js';
import { prepare, draw, shown } from './render.js';
import { makeCanvas } from './media.js';
import * as library from './library.js';

const TABS = [['templates', 'template', 'Templates'], ['stickers', 'smile', 'Stickers'], ['layout', 'grid', 'Layout'], ['layers', 'layers', 'Layers']];
const EMOJI = ['😂', '🤣', '😭', '😎', '🤔', '😳', '🙄', '😬', '😱', '🥲', '😴', '🤡', '💀', '👀', '🫠', '🤯', '😤', '🥺', '🤓', '🤦', '🤷', '👍', '👎', '👏', '🙏', '💪', '🔥', '💯', '✨', '💥', '❤️', '💔', '🎉', '🚀', '☕', '🍕', '🐸', '🗿'];

export const STICKER_NAMES = {
  shades: 'Pixel sunglasses', sunglasses: 'Sunglasses', laser: 'Laser eyes', hearteyes: 'Heart eyes', googly: 'Googly eyes', tears: 'Tears', sweat: 'Sweat drop', anger: 'Anger mark', blush: 'Blush', clown: 'Clown nose', moustache: 'Moustache', mouthopen: 'Open mouth',
  crown: 'Crown', partyhat: 'Party hat', santa: 'Santa hat', chef: 'Chef hat', halo: 'Halo', horns: 'Horns', chain: 'Gold chain',
  arrow: 'Arrow', curvedarrow: 'Curved arrow', circle: 'Red circle', cross: 'Cross', tick: 'Tick', question: 'Question marks', exclaim: 'Exclamation mark', up: 'Going up', down: 'Going down',
  speech: 'Speech bubble', thought: 'Thought bubble', shout: 'Shout bubble', boom: 'Explosion', fire: 'Fire', heart: 'Heart', sparkle: 'Sparkles', speed: 'Speed lines', zzz: 'Zzz', confetti: 'Confetti',
  cat: 'Cat', catside: 'Side-eye cat', raccoon: 'Raccoon', capybara: 'Capybara', duck: 'Duck', penguin: 'Penguin', potato: 'Potato', goose: 'Goose', hamster: 'Hamster', toast: 'Toast', skull: 'Skull', scruff: 'Scruffy cat',
};
const RATIOS = [['1:1', 1], ['4:5', 1.25], ['3:4', 4 / 3], ['4:3', 0.75], ['16:9', 9 / 16], ['9:16', 16 / 9]];

export function objectName(o) {
  if (o.type === 'text') return shown(o).replace(/\s+/g, ' ').trim() || t('Empty caption');
  if (o.type === 'sticker') return t(STICKER_NAMES[o.ref] || 'Sticker');
  return t({ image: 'Picture', censor: { bar: 'Censor bar', blur: 'Blur' }[o.mode] || 'Pixelate', pen: 'Drawing' }[o.type]);
}

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.actions = actions; this.panel = panel;
    this.doc = null;
    this.tab = prefs('sideTab') || 'templates';
    this.cat = 'all';
    this.panes = {}; this.views = {};
    this.railButtons = TABS.map(([id, ic, label]) => el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20),
      onclick: () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id) }));
    rail.replaceChildren(...this.railButtons);
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label))), this.views[id] = el(`div.side-view.mm-${id}`));
    panel.replaceChildren(...Object.values(this.panes));
    this.buildStickers();
    this.renderTemplates();
    on('templates', () => this.renderTemplates());
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    for (const n of ['change', 'select']) this.doc?.removeEventListener(n, this.onChange);
    this.doc = doc;
    this.onChange = () => this.renderTab();
    for (const n of ['change', 'select']) doc?.addEventListener(n, this.onChange);
    this.renderTab();
  }
  renderTab() { if (!this.doc || this.busy) return; if (this.tab === 'layout') this.renderLayout(); if (this.tab === 'layers') this.renderLayers(); }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.railButtons) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    this.renderTab();
    if (!initial) window.dispatchEvent(new Event('resize'));
  }

  // ─── Templates ────────────────────────────────────────────────────────────

  async renderTemplates() {
    const mine = await library.templates.list(), view = this.views.templates;
    if (this.cat === 'mine' && !mine.length) this.cat = 'all';
    const cats = [...CATEGORIES, ...(mine.length ? [['mine', 'My templates']] : [])];
    const chips = el('div.mm-chips', ...cats.map(([id, label]) => el('button.chip', { type: 'button', 'aria-pressed': String(id === this.cat), dataset: { cat: id }, onclick: () => { this.cat = id; this.renderTemplates(); } }, t(label))));
    const own = this.cat === 'mine' || this.cat === 'all' ? mine.map(m => el('button.mm-tpl', { type: 'button', title: m.name, onclick: () => this.actions.useOwnTemplate(m), oncontextmenu: e => { e.preventDefault(); showMenu([{ label: 'Delete template', icon: 'trash', action: () => this.actions.removeTemplate(m) }], e.clientX, e.clientY); } },
      el('img', { src: m.thumb, alt: '' }), el('span', m.name),
      el('span.mm-tpl-x', { role: 'button', 'aria-label': t('Delete template'), 'data-tip': 'Delete template', html: icon('close', 12), onclick: e => { e.stopPropagation(); this.actions.removeTemplate(m); } }))) : [];
    const list = this.cat === 'mine' ? [] : TEMPLATES.filter(x => this.cat === 'all' || x.cat === this.cat);
    const cards = list.map(x => {
      const img = el('img', { alt: '', loading: 'lazy', width: 200, height: Math.round(200 * ((x.top || 0) + x.ph + (x.bottom || 0)) / 1000) });
      whenSeen(img, () => templateThumb(x.id).then(src => { img.src = src; }));
      return el('button.mm-tpl', { type: 'button', dataset: { tpl: x.id }, onclick: () => this.actions.useTemplate(x.id) }, img, el('span', t(x.name)));
    });
    const scroll = view.scrollTop;
    view.replaceChildren(chips, el('div.mm-tpl-grid', ...own, ...cards), el('p.mm-note', t('All drawings were made for Meme Studio. You can use them freely, also commercially.')));
    view.scrollTop = scroll;
  }

  // ─── Stickers ─────────────────────────────────────────────────────────────

  buildStickers() {
    const grid = (title, cls, items) => [el('div.mm-h', t(title)), el(`div.${cls}`, ...items)];
    this.views.stickers.replaceChildren(
      el('div.mm-top', el('button.btn.block', { type: 'button', onclick: () => this.actions.addPictureFile() }, el('span', { html: icon('image', 15) }), t('Add your own picture…'))),
      ...STICKER_GROUPS.flatMap(([title, ids]) => grid(title, 'mm-st-grid', ids.map(id => el('button.mm-st', { type: 'button', dataset: { sticker: id }, 'data-tip': STICKER_NAMES[id], 'aria-label': t(STICKER_NAMES[id]), onclick: () => this.actions.addSticker(id) },
        el('img', { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sticker(id))}`, alt: '' }))))),
      ...grid('Emoji', 'mm-em-grid', EMOJI.map(ch => el('button.mm-em', { type: 'button', 'aria-label': ch, onclick: () => this.actions.addEmoji(ch) }, ch))));
  }

  // ─── Layout ───────────────────────────────────────────────────────────────

  set(label, fn, live = false) { this.busy = live; try { this.doc.change(label, fn, { merge: live }); } finally { this.busy = false; } }

  renderLayout() {
    const doc = this.doc, view = this.views.layout, A = this.actions;
    const sec = (title, ...kids) => el('div.insp-sec', el('h3', t(title)), ...kids);
    const prop = (label, ...kids) => el('div.prop', el('span.prop-label', t(label)), ...kids);
    const same = L => L.length === doc.panels.length && L.every((r, i) => ['x', 'y', 'w', 'h'].every((k, j) => Math.abs(doc.panels[i][k] - r[j]) < 0.001));
    const bar = side => {
      const label = side === 'top' ? 'White space above' : 'White space below';
      return prop(label, slider(0, 500, 10, doc[side], v => this.set(label, d => d.setBar(side, v), true), v => String(v)));
    };
    const scroll = view.scrollTop;
    view.replaceChildren(
      sec('Panels', el('div.mm-layouts', { role: 'radiogroup' }, ...LAYOUTS.map(([id, name, L]) => el('button.mm-lay', { type: 'button', role: 'radio', 'aria-checked': String(same(L)), 'data-tip': name, 'aria-label': t(name), dataset: { layout: id }, onclick: () => A.setLayout(L),
        html: `<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">${L.map(([x, y, w, h]) => `<rect x="${2 + x * 30 + 1}" y="${2 + y * 30 + 1}" width="${w * 30 - 2}" height="${h * 30 - 2}" rx="1.5" fill="currentColor"/>`).join('')}</svg>` })))),
      sec('Shape of the picture area', el('div.chips', ...RATIOS.map(([name, f]) => el('button.chip', { type: 'button', 'aria-pressed': String(Math.abs(doc.ph / 1000 - f) < 0.005), onclick: () => this.set('Shape', d => d.setPictureHeight(f * 1000)) }, name)),
        el('button.chip', { type: 'button', onclick: () => A.fitToPicture() }, t('Like the picture'))),
        prop('Height', slider(20, 250, 1, Math.round(doc.ph / 10), v => this.set('Height', d => d.setPictureHeight(v * 10), true), v => `${v} %`))),
      sec('Caption bars', bar('top'), bar('bottom'), prop('Bar colour', colorRow(doc.barColor, c => this.set('Bar colour', d => { d.barColor = c; }, true)))),
      doc.panels.length > 1 ? sec('Lines between panels', prop('Width', slider(0, 60, 1, doc.gap, v => this.set('Line width', d => { d.gap = v; }, true), v => String(v))), prop('Colour', colorRow(doc.lineColor, c => this.set('Line colour', d => { d.lineColor = c; }, true)))) : null,
      sec('Corners', prop('Rounding', slider(0, 200, 2, doc.radius, v => this.set('Rounding', d => { d.radius = v; }, true), v => String(v)))));
    view.scrollTop = scroll;
  }

  // ─── Layers ───────────────────────────────────────────────────────────────

  renderLayers() {
    const doc = this.doc, A = this.actions, ICON = { text: 'textT', sticker: 'smile', image: 'image', censor: 'blur', pen: 'pen' };
    const act = (ic, tip, fn) => el('button.icon-btn.xs', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 14), onclick: e => { e.stopPropagation(); fn(); } });
    const rows = [...doc.objects].reverse().map(o => el(`div.mm-layer${doc.selection.includes(o.id) ? '.on' : ''}${o.hidden ? '.off' : ''}`, { role: 'button', tabindex: 0,
      onclick: e => doc.select(e.shiftKey ? [...new Set([...doc.selection, o.id])] : o.id), onkeydown: e => { if (e.key === 'Enter') doc.select(o.id); } },
      el('span', { html: icon(ICON[o.type], 15) }), el('span.mm-layer-name', objectName(o)),
      act('chevronUp', 'Bring forward', () => { doc.select(o.id); A.order(1); }), act('chevronDown', 'Send backward', () => { doc.select(o.id); A.order(-1); }),
      act(o.hidden ? 'eyeOff' : 'eye', o.hidden ? 'Show' : 'Hide', () => doc.change(o.hidden ? 'Show' : 'Hide', () => { o.hidden = !o.hidden; })),
      act('trash', 'Delete', () => { doc.select(o.id); A.remove(); })));
    const panels = doc.panels.map((p, i) => el(`div.mm-layer${doc.panel === p.id ? '.on' : ''}`, { role: 'button', tabindex: 0, onclick: () => doc.select([], p.id), onkeydown: e => { if (e.key === 'Enter') doc.select([], p.id); } },
      el('span', { html: icon('image', 15) }), el('span.mm-layer-name', doc.panels.length > 1 ? t('Panel {n}', { n: i + 1 }) : t('Picture'))));
    this.views.layers.replaceChildren(...(rows.length ? rows : [el('p.mm-note', t('Captions, stickers and drawings appear here.'))]), el('div.mm-h', t('Background')), ...panels);
  }
}

// ─── Template pictures ────────────────────────────────────────────────────────

/** Calls fn once the element is on screen or close below: drawing every template at the start keeps a phone busy for a second. */
const waiting = new WeakMap(), seen = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting) { seen.unobserve(target); waiting.get(target)?.(); }
}, { rootMargin: '400px 0px' });
const whenSeen = (node, fn) => { waiting.set(node, fn); seen.observe(node); };

const thumbs = new Map();
let queue = Promise.resolve();
export function templateThumb(id, width = 300) {
  if (!thumbs.has(id)) {
    thumbs.set(id, queue = queue.catch(() => {}).then(async () => {
      await new Promise(r => setTimeout(r));   // taps in between are answered
      const { data, assets } = await buildTemplate(id), doc = new MemeDoc('', data);
      for (const a of assets) doc.assets.set(a.id, a);
      const tint = ['#fbcfe8', '#bfdbfe', '#fde68a', '#bbf7d0', '#ddd6fe', '#fed7aa', '#a5f3fc', '#fecaca', '#d9f99d'];
      doc.panels.forEach((p, i) => { if (!p.asset) p.color = tint[i % tint.length]; });
      for (const o of doc.objects) if (o.type === 'text') o.text ||= o.ph;
      await prepare(doc);
      const c = makeCanvas(width, doc.height * width / 1000);
      draw(c.getContext('2d'), doc);
      return c.toDataURL('image/jpeg', 0.82);
    }));
  }
  return thumbs.get(id);
}
