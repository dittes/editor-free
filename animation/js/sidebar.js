// sidebar.js
// The panel on the left: add things, choose ready-made movements, start from a template.

import { afterRelease } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { ENTER, LOOP, fits } from './anim.js';
import { SHAPES } from './shapes.js';
import { renderAt, snapshot } from './render.js';
import { textLayer, shapeLayer } from './doc.js';
import { TEMPLATES } from './templates.js';
import { symbols } from './lib.js';
import { ensureFont, ensureFonts } from './text.js';
import * as ops from './ops.js';

export const TEXTS = [
  ['Headline', { font: 'Poppins', bold: true, anim: { in: { id: 'rise', dur: 500 }, out: null, loop: null } }],
  ['Typewriter', { font: 'Space Mono', bold: false, k: 0.75, anim: { in: { id: 'type', dur: 1400 }, out: null, loop: null } }],
  ['Pop letters', { font: 'Bungee', bold: false, k: 0.75, anim: { in: { id: 'lettersPop', dur: 900 }, out: null, loop: null } }],
  ['Wavy', { font: 'Lobster', bold: false, k: 1.2, anim: { in: null, out: null, loop: { id: 'wave', period: 1400, amt: 1 } } }],
  ['Rainbow', { font: 'Righteous', bold: false, k: 1.1, fill: '#ef4444', anim: { in: null, out: null, loop: { id: 'rainbow', period: 2400, amt: 1 } } }],
  ['Label', { font: 'Poppins', bold: true, k: 0.7, fill: '#ffffff', box: { color: '#db2777' }, anim: { in: { id: 'flyLeft', dur: 500 }, out: null, loop: null } }],
  ['Outline', { font: 'Archivo Black', bold: false, fill: '#facc15', stroke: '#111827', strokeK: 0.07, anim: { in: { id: 'drop', dur: 800 }, out: null, loop: null } }],
  ['Neon', { font: 'Righteous', bold: false, k: 1.1, fill: '#f0abfc', glow: '#d946ef', anim: { in: null, out: null, loop: { id: 'glow', period: 1600, amt: 0.6 } } }],
];
const EMOJI = '😀 😂 😍 😎 🥳 😭 😡 🤔 😴 🤯 🥰 😱 👍 👎 👏 🙏 💪 👋 ✌️ 🤝 ❤️ 💔 💯 🔥 ✨ ⭐ 🎉 🎂 🎁 🎈 🏆 🚀 💡 💰 📣 📌 ✅ ❌ ❓ ❗ ⏰ 📅 🎵 🎬 📷 💻 📱 🐶 🐱 🦄 🐝 🌸 🌈 ☀️ ⛄ 🍕 🍔 ☕ 🍺 ⚽ 🏀 🚗 ✈️ 🏠'.split(' ');

export function styledText(s, style) {
  const { k = 1, strokeK, glow, ...rest } = style, size = Math.round(Math.min(s.w, s.h * 1.6) / 8 * k);
  return { ...rest, size, anim: structuredClone(style.anim), ...(strokeK ? { strokeW: Math.max(1, Math.round(size * strokeK)) } : {}), ...(glow ? { shadow: { x: 0, y: 0, blur: Math.round(size * 0.3), color: glow } } : {}), ...(style.box ? { box: { ...style.box } } : {}) };
}

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    Object.assign(this, { rail, panel, viewer, actions, doc: null, tab: null, way: 'in' });
    const tabs = [['add', 'plus', 'Add'], ['move', 'sparkles', 'Movements'], ['templates', 'template', 'Templates']];
    this.btns = Object.fromEntries(tabs.map(([id, ic, tip]) => [id, el('button.rail-btn', { role: 'tab', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 20), onclick: () => this.show(this.tab === id && !document.body.classList.contains('mobile') ? null : id) })]));
    rail.append(...Object.values(this.btns));
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onDoc);
    this.doc = doc;
    if (!doc) return;
    this.onDoc = () => { const k = `${doc.sel.join()}|${JSON.stringify(doc.active?.anim || null)}`; if (this.tab === 'move' && k !== this.key) { this.key = k; afterRelease(this.panel, () => this.render()); } };
    doc.addEventListener('change', this.onDoc);
    this.show(this.tab || 'add');
  }
  show(tab) {
    if (tab) this.tab = tab;
    document.body.classList.toggle('side-collapsed', !tab);
    for (const [id, b] of Object.entries(this.btns)) { b.classList.toggle('on', id === tab); b.setAttribute('aria-selected', String(id === tab)); }
    if (!tab) this.tab = null;
    this.render();
  }
  render() {
    if (!this.doc || !this.tab) return;
    const [title, body] = { add: () => ['Add', this.addPane()], move: () => ['Movements', this.movePane()], templates: () => ['Templates', this.templatePane()] }[this.tab]();
    const old = this.view?.scrollTop, same = this.last === this.tab;
    this.last = this.tab;
    this.view = el('div.side-view', body);
    this.panel.replaceChildren(el('div.side-pane.on', el('div.side-head', el('span', t(title))), this.view));
    if (same && old) this.view.scrollTop = old;
  }

  // ─── Add ───
  addPane() {
    const { actions } = this, h = (x, ...more) => el('div.sp-h', el('span', t(x)), ...more), close = () => document.body.classList.remove('side-open');
    const big = (ic, label, run) => el('button.quick-btn', { onclick: () => { close(); run(); } }, el('span', { html: icon(ic, 20) }), t(label));
    const texts = el('div.sp-texts', ...TEXTS.map(([name, style]) => el('button.sp-text', { onclick: () => { close(); ops.addText(this.doc, styledText(this.doc.s, style)); } }, this.tile(textLayer, { text: t(name), ...style }), el('span.suite-sr', t(name)))));
    const shapes = el('div.sp-grid', ...Object.entries(SHAPES).map(([id, s]) => el('button.sp-shape', { 'data-tip': s.name, 'aria-label': t(s.name), html: shapeSvg(id), onclick: () => { close(); ops.addShape(this.doc, id); } })));
    const emoji = el('div.sp-grid.emoji', ...EMOJI.map(e => el('button.sp-shape', { onclick: () => { close(); ops.addText(this.doc, { text: e, size: Math.round(Math.min(this.doc.s.w, this.doc.s.h) * 0.35), bold: false, anim: { in: { id: 'pop', dur: 400 }, out: null, loop: null } }); } }, e)));
    const list = el('div.sp-grid'), search = el('input.input', { type: 'search', placeholder: t('Search 850 symbols (in English)'), 'aria-label': t('Search symbols') });
    const find = async () => {
      const all = await symbols().catch(() => []), q = search.value.trim().toLowerCase(), hits = q ? all.filter(s => s.n.includes(q) || s.k.includes(q)) : all.filter((s, i) => i % 23 === 4);
      list.replaceChildren(...hits.slice(0, 60).map(s => el('button.sp-shape', { title: s.n.replace(/-/g, ' '), 'aria-label': s.n, html: `<svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor"><path d="${s.d}"/></svg>`, onclick: () => { close(); const m = Math.min(this.doc.s.w, this.doc.s.h) * 0.4; ops.addShape(this.doc, 'symbol', { d: s.d, w: m, h: m, name: s.n.replace(/-/g, ' ') }); } })), hits.length ? '' : el('div.muted', t('Nothing found')));
    };
    let timer = 0;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(find, 150); });
    void find();
    return el('div.sp-body',
      el('div.quick', big('textT', 'Text', () => { const l = ops.addText(this.doc); this.viewer.editText(l); }), big('image', 'Picture', () => actions.importFile('image')), big('gif', 'GIF or video', () => actions.importFile()), big('brush', 'Draw', () => actions.drawTask())),
      h('Animated text'), texts, h('Shapes'), shapes, h('Emoji'), emoji, h('Symbols'), search, list);
  }

  /** A small picture that moves while the pointer is over it. */
  tile(makeLayer, patch, w = 96, hgt = 52, dur = 2400) {
    const c = el('canvas'), d = Math.min(2, devicePixelRatio || 1), s = { w: 240, h: 240 * hgt / w, dur, fps: 30, bg: null, layers: [] }, { k = 1, strokeK, glow, ...rest } = patch;
    c.width = w * d; c.height = hgt * d; c.style.width = `${w}px`; c.style.height = `${hgt}px`;
    const l = makeLayer(s, { size: 38 * Math.min(1, k), ...rest });
    if (strokeK) l.strokeW = 3;
    if (glow) l.shadow = { x: 0, y: 0, blur: 14, color: glow };
    if (l.type === 'text' && !patch.fill) l.fill = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
    s.layers.push(l);
    const doc = { s, asset: () => null }, x = c.getContext('2d');
    const draw = time => { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.scale(c.width / s.w, c.width / s.w); renderAt(x, doc, time, { k: c.width / s.w }); };
    const still = patch.still ?? 1500;
    draw(still);
    if (l.type === 'text') void ensureFont(l.font).then(() => draw(still));
    let raf = 0;
    const go = () => { const t0 = performance.now(); cancelAnimationFrame(raf); const step = n => { if (!c.isConnected) return; draw((n - t0) % dur); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); };
    const halt = () => { cancelAnimationFrame(raf); draw(still); };
    queueMicrotask(() => { const b = c.closest('button'); if (!b) return; b.addEventListener('pointerenter', go); b.addEventListener('pointerleave', halt); b.addEventListener('focus', go); b.addEventListener('blur', halt); });
    return c;
  }

  // ─── Movements ───
  movePane() {
    const { doc, way } = this, sel = doc.selected, l = sel[0];
    const seg = el('div.segmented.wide', { role: 'radiogroup' }, ...[['in', 'In'], ['loop', 'While visible'], ['out', 'Out']].map(([id, label]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(way === id), onclick: () => { this.way = id; this.render(); } }, t(label))));
    if (!l) return el('div.sp-body', seg, el('p.sp-note', t('Select a layer first, then choose how it moves.')));
    const cur = l.anim[way], defs = way === 'loop' ? LOOP : ENTER;
    const set = id => {
      const keep = l.anim[way];
      ops.each(doc, 'Change movement', q => { q.anim[way] = !id || !fits(defs[id], q) ? null : way === 'loop' ? { id, period: LOOP[id].period, amt: keep?.amt ?? 1 } : { id, dur: Math.min(keep?.dur ?? (/^(type|letters)/.test(id) ? 1000 : 600), q.end - q.start) }; });
      if (id) this.actions.previewLayer(way);
    };
    const tiles = Object.entries(defs).filter(([, d]) => sel.some(q => fits(d, q))).map(([id, d]) => el('button.mv', { 'aria-pressed': String(cur?.id === id), onclick: () => set(cur?.id === id ? null : id) },
      this.tile(d.only === 'text' ? textLayer : shapeLayer2, { ...(d.only === 'text' ? { text: 'Abc', size: 56 } : {}), still: way === 'loop' ? 0 : 1500, anim: { in: way === 'in' ? { id, dur: 900 } : null, out: way === 'out' ? { id, dur: 900 } : null, loop: way === 'loop' ? { id, period: d.period, amt: 1.4 } : null } }, 62, 44, way === 'loop' ? d.period : 1800), el('span', t(d.name))));
    return el('div.sp-body', seg, el('p.sp-note', t({ in: 'How the layer appears', loop: 'Repeats as long as the layer is visible', out: 'How the layer disappears' }[way])),
      el('div.mv-grid', el('button.mv', { 'aria-pressed': String(!cur), onclick: () => set(null) }, el('div.mv-none', { html: icon('close', 18) }), el('span', t('None'))), ...tiles),
      cur ? el('p.sp-note', t('Length and strength are in the panel on the right.')) : null);
  }

  // ─── Templates ───
  templatePane() { return el('div.sp-body', el('p.sp-note', t('Opens as a new animation. Change the text, colours and pictures as you like.')), templateGrid(q => { document.body.classList.remove('side-open'); this.actions.useTemplate(q); })); }
}
const shapeLayer2 = (s, patch) => { const rest = { ...patch }; delete rest.size; return shapeLayer(s, 'rect', { w: 74, h: 74, radius: 16, fill: '#ca8a04', ...rest }); };

function shapeSvg(id) { const s = SHAPES[id], line = s.open; return `<svg viewBox="-14 -14 28 28" width="26" height="26" fill="${line ? 'none' : 'currentColor'}" ${line ? 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' : ''}><path d="${s.d(id === 'arrowRight' ? 24 : 22, line ? (id === 'circle' ? 18 : 8) : 20, id === 'rect' ? 2 : 0)}"/></svg>`; }

const stills = new Map();
/** Cards with a still of each template; they play while the pointer is over them. */
export function templateGrid(use) {
  return el('div.tp-grid', ...TEMPLATES.map(q => {
    const pic = el(`div.tp-pic${q.clear ? '.clear' : ''}`), b = el('button.tp', { dataset: { template: q.id }, onclick: () => use(q) }, pic, el('span.tp-name', t(q.name)), el('span.tp-size', q.size));
    let raf = 0, doc = null, over = false;
    const load = async () => { doc ||= q.build(); await ensureFonts(doc); return doc; }, big = 220;
    // Always the same canvas: a picture that is replaced while the button is pressed swallows the click
    const c = pic.appendChild(document.createElement('canvas'));
    const show = s => { if (c.width !== s.width || c.height !== s.height) { c.width = s.width; c.height = s.height; } const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(s, 0, 0); };
    const still = async () => { if (!stills.has(q.id)) { const d = await load(); stills.set(q.id, snapshot(d, d.s.dur * 0.55, Math.min(1, big / Math.max(d.s.w, d.s.h)))); } if (!over) show(stills.get(q.id)); };
    void still();
    const go = async () => { over = true; const d = await load(), t0 = performance.now(), k = Math.min(1, big / Math.max(d.s.w, d.s.h)); if (!over) return; cancelAnimationFrame(raf); const step = n => { if (!b.isConnected) return; show(snapshot(d, Math.max(0, n - t0) % d.s.dur, k)); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); };
    const halt = () => { over = false; cancelAnimationFrame(raf); raf = 0; void still(); };
    b.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') void go(); }); b.addEventListener('pointerleave', halt);
    return b;
  }));
}
