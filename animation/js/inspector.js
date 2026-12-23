// inspector.js
// The panel on the right: properties of the selected layer, the drawing tools or the whole animation.

import { state, on, setBrush, afterRelease, DRAW_TOOLS } from './store.js';
import { el, selectEl, slider, colorRow, checkboxEl, PALETTE } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { EASINGS, ENTER, LOOP, fits } from './anim.js';
import { SHAPES } from './shapes.js';
import { FONTS, SYSTEM_FONTS, ensureFont } from './text.js';
import { totalOf } from './render.js';
import { getProp, setProp } from './viewer.js';
import * as ops from './ops.js';

const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['lighten', 'Lighten'], ['darken', 'Darken'], ['difference', 'Difference']];
export const BASE = ['#1f2937', '#ffffff', '#ef4444', '#f59e0b', '#facc15', '#22c55e', '#2563eb', '#a855f7', '#ec4899'];
const r1 = v => Math.round(v * 10) / 10;

export class Inspector {
  constructor(root, viewer, actions) {
    Object.assign(this, { root, viewer, actions, doc: null });
    on('tool', () => this.render()); on('brush', () => this.syncBrush());
  }
  setDoc(doc) {
    if (this.doc) { this.doc.removeEventListener('change', this.onDoc); this.doc.removeEventListener('time', this.onTime); }
    this.doc = doc;
    if (!doc) { this.root.replaceChildren(); return; }
    this.onDoc = e => { if (e.detail?.live) { this.sync(); return; } this.later(); };
    this.onTime = () => { if (!state.playing) this.sync(); };
    doc.addEventListener('change', this.onDoc); doc.addEventListener('time', this.onTime);
    this.render();
  }
  later() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; afterRelease(this.root, () => this.refresh()); }); }
  refresh() { if (this.root.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox' && this.sig === this.signature()) this.sync(); else this.render(); }
  signature() { const d = this.doc, l = d?.active; return `${d?.sel.join()}|${state.tool}|${l ? [l.shape, !!l.box, !!l.shadow, !!l.fill2, !!l.strokeW, l.fill === null, l.locked, l.anim.in?.id, l.anim.out?.id, l.anim.loop?.id, Object.keys(l.keys).filter(k => l.keys[k].length), JSON.stringify(d.key)].join() : ''}`; }
  /** Update numbers without rebuilding the panel, so sliders and fields keep the focus. */
  sync() { for (const f of this.watch || []) f(); }

  render() {
    const { doc } = this;
    if (!doc) return;
    this.watch = []; this.sig = this.signature();
    const top = this.root.scrollTop, l = doc.active;
    const parts = DRAW_TOOLS.includes(state.tool) ? this.brushPane() : l ? this.layerPane(l) : doc.sel.length > 1 ? this.manyPane() : this.docPane();
    this.root.replaceChildren(...parts.flat().filter(Boolean));
    this.root.scrollTop = top;
    this.sync();
  }

  // ─── Pieces ───
  head(ic, title, ...right) { return el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span.grow.insp-name', title), ...right); }
  sec(title, ...rows) { return el('div.insp-sec', title ? el('h3', t(title)) : null, ...rows.flat()); }
  prop(label, ...c) { return el('div.prop', el('span.prop-label', t(label)), ...c); }
  num(label, get, set, { unit = '', step = 1, min = -1e5, max = 1e5 } = {}) {
    const i = el('input.input', { type: 'number', step, 'aria-label': t(label) });
    const put = () => { const v = parseFloat(i.value); if (Number.isFinite(v)) set(Math.min(max, Math.max(min, v))); };
    i.addEventListener('change', put);
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { put(); i.blur(); } });
    this.watch.push(() => { if (document.activeElement !== i) i.value = r1(get()); });
    return el('label.nf', el('span', t(label)), i, unit ? el('em', unit) : null);
  }
  slide(label, min, max, step, get, set, fmt = v => v) {
    const s = slider(min, max, step, get(), v => set(v), fmt), [i, out] = s.children;
    this.watch.push(() => { const v = get(); if (document.activeElement !== i || +i.value !== v) { i.value = v; out.textContent = fmt(+(+v).toFixed(3)); } });
    return this.prop(label, s);
  }
  color(get, set, opts = {}) { const row = colorRow(get(), set, { palette: BASE, ...opts }); this.watch.push(() => { const v = get(); row.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(v))); const c = row.querySelector('.sw-custom'); if (v && document.activeElement !== c) c.value = v; }); return row; }
  btn(ic, tip, run, on_ = false) { return el(`button.icon-btn.sm${on_ ? '.on' : ''}`, { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: run }); }

  /** Change a field of the active layer. */
  put(label, patch, merge = null) { const id = this.doc.active?.id; this.doc.change(label, s => { const q = s.layers.find(x => x.id === id); if (q) typeof patch === 'function' ? patch(q) : Object.assign(q, patch); }, { merge: merge && `${id}.${merge}` }); }
  animate(prop, v, label) { const id = this.doc.active?.id, time = this.doc.t; this.doc.change(label, s => { const q = s.layers.find(x => x.id === id); if (q) setProp(q, prop, v, time); }, { merge: `${id}.${prop}` }); }
  /** The diamond that sets or removes a keyframe at the playhead. */
  diamond(l, prop) {
    const b = el('button.kf', { type: 'button', onclick: () => this.actions.toggleKey(this.doc.active, prop) });
    this.watch.push(() => { const q = this.doc.active; if (!q) return; const k = q.keys[prop] || [], here = k.some(x => Math.abs(q.start + x.t - this.doc.t) < 1); b.innerHTML = icon(here ? 'diamondFill' : 'diamond', 14); b.classList.toggle('has', k.length > 0); b.classList.toggle('here', here); const tip = here ? 'Remove keyframe' : k.length ? 'Add keyframe here' : 'Animate this with keyframes'; b.dataset.tip = tip; b.setAttribute('aria-label', t(tip)); });
    return b;
  }

  // ─── Whole animation ───
  docPane() {
    const { doc, actions } = this, { s } = doc;
    const loop = selectEl([[0, 'Forever'], [1, 'Once'], [2, '2 times'], [3, '3 times'], [5, '5 times'], ...([0, 1, 2, 3, 5].includes(s.loop) ? [] : [[s.loop, `${s.loop} ×`]])], s.loop, v => doc.change('Change loop', q => { q.loop = +v; }));
    const speedy = doc.strip && s.layers.length === 1;
    return [this.head('film', t('Animation')),
      this.sec('Size', el('span', `${s.w} × ${s.h} px`), el('div.row', el('button.btn.sm', { onclick: actions.sizeTool }, t('Change…')), el('button.btn.sm', { onclick: actions.cropTool }, t('Crop…')))),
      this.sec('Time', el('div.geo', this.num('Length', () => doc.s.dur / 1000, v => ops.setDuration(doc, v * 1000), { unit: 's', step: 0.1, min: 0.05, max: 3600 }), doc.smooth || !speedy ? this.num('Pictures per second', () => doc.s.fps, v => doc.change('Frame rate', q => { q.fps = Math.round(v); }), { step: 1, min: 1, max: 60 }) : null),
        el('div.row', el('button.btn.sm', { onclick: () => ops.setDuration(doc, doc.s.dur / 1.25, true) }, t('Faster')), el('button.btn.sm', { onclick: () => ops.setDuration(doc, doc.s.dur * 1.25, true) }, t('Slower'))),
        this.prop('Repeat', loop)),
      this.sec('Background', this.color(() => doc.s.bg, v => doc.change('Background', q => { q.bg = v; }, { merge: 'bg' }), { allowNone: true, palette: ['#ffffff', ...BASE.filter(c => c !== '#ffffff')] }), s.bg ? null : el('p.insp-note', t('Transparent. Good for stickers, emoji and web pages.'))),
      this.sec('Export', el('button.btn.primary.block', { onclick: () => actions.exportTool() }, el('span', { html: icon('exportFile', 16) }), t('Export…')), el('div.row.three', ...[['gif', 'GIF'], ['mp4', 'MP4'], ['sticker', 'Sticker']].map(([id, label]) => el('button.btn.sm', { onclick: () => actions.exportTool(id) }, t(label))))),
    ];
  }

  manyPane() {
    const { doc, actions } = this;
    return [this.head('layers', t('{n} layers', { n: doc.sel.length }), this.btn('duplicate', 'Duplicate', () => ops.duplicate(doc)), this.btn('trash', 'Delete', () => ops.remove(doc))),
      this.sec('Align', this.alignRow()),
      this.sec('Movements', el('button.btn.block', { onclick: () => actions.showPanel('move') }, t('Choose movements…')), el('button.btn.block', { onclick: actions.stagger }, t('Start one after the other…')))];
  }
  alignRow() { return el('div.row.al-row', ...[['left', 'alignL', 'Align left'], ['center', 'alignCH', 'Centre horizontally'], ['right', 'alignR', 'Align right'], ['top', 'alignT', 'Align top'], ['middle', 'alignCV', 'Centre vertically'], ['bottom', 'alignB', 'Align bottom']].map(([k, ic, tip]) => this.btn(ic, tip, () => ops.align(this.doc, k)))); }

  // ─── Layer ───
  layerPane(l) {
    const { doc, actions } = this, lay = () => doc.active || l, val = p => getProp(lay(), p, doc.t);
    const head = this.head({ text: 'textT', shape: 'shapes', image: 'image', frames: 'film' }[l.type], ops.layerName(l), this.btn(l.locked ? 'lock' : 'unlock', l.locked ? 'Unlock' : 'Lock', () => this.put('Lock or unlock', q => { q.locked = !q.locked; }), l.locked), this.btn('duplicate', 'Duplicate', () => ops.duplicate(doc)), this.btn('trash', 'Delete', () => ops.remove(doc)));
    if (l.locked) return [head, el('p.insp-help', t('This layer is locked.'))];
    const own = { text: () => this.textSec(l, lay, val), shape: () => this.shapeSec(l, lay, val), image: () => this.imageSec(l, lay), frames: () => this.framesSec(l, lay) }[l.type]();
    const pct = v => `${Math.round(v * 100)} %`;
    const line = (prop, ...c) => el('div.kf-row', el('div.grow', ...c), this.diamond(l, prop));
    const move = this.sec('Position and look', this.alignRow(),
      line('pos', el('div.geo', this.num('X', () => val('pos')[0], v => this.animate('pos', [v, val('pos')[1]], 'Move')), this.num('Y', () => val('pos')[1], v => this.animate('pos', [val('pos')[0], v], 'Move')))),
      line('scale', el('div.geo', this.num('Width', () => val('scale')[0] * 100, v => { const s = val('scale'), k = s[0] ? v / 100 / s[0] : 1; this.animate('scale', this.free ? [v / 100, s[1]] : [v / 100, s[1] * k], 'Resize'); }, { unit: '%' }), this.num('Height', () => val('scale')[1] * 100, v => { const s = val('scale'), k = s[1] ? v / 100 / s[1] : 1; this.animate('scale', this.free ? [s[0], v / 100] : [s[0] * k, v / 100], 'Resize'); }, { unit: '%' }))),
      checkboxEl('Keep proportions', !this.free, v => { this.free = !v; }),
      line('rot', this.num('Rotation', () => val('rot'), v => this.animate('rot', v, 'Rotate'), { unit: '°' })),
      line('opacity', this.slide('Opacity', 0, 1, 0.01, () => val('opacity'), v => this.animate('opacity', v, 'Opacity'), pct)),
      line('blur', this.slide('Blur', 0, Math.round(Math.max(20, doc.s.h / 12)), 1, () => val('blur') || 0, v => this.animate('blur', v, 'Blur'))));
    return [head, own, this.moveSec(l, lay), move, this.keySec(l), this.moreSec(l, lay)];
  }

  moveSec(l, lay) {
    const { actions } = this, rows = [];
    const one = (way, label, defs) => {
      const cur = l.anim[way], list = [['', 'None'], ...Object.entries(defs).filter(([, d]) => fits(d, l)).map(([id, d]) => [id, d.name])];
      const pick = selectEl(list, cur?.id || '', id => { this.put('Change movement', q => { const len = q.end - q.start; q.anim[way] = !id ? null : way === 'loop' ? { id, period: LOOP[id].period, amt: q.anim.loop?.amt ?? 1 } : { id, dur: Math.min(q.anim[way]?.dur ?? (/^(type|letters)/.test(id) ? 1000 : 600), len) }; }); if (id) actions.previewLayer(way); });
      pick.setAttribute('aria-label', t(label));
      rows.push(el('div.mv-row', el('span', t(label)), pick));
      if (!cur) return;
      const sec = v => `${+(v / 1000).toFixed(2)} s`, len = Math.max(200, l.end - l.start);
      if (way === 'loop') rows.push(this.slide('One round', 100, Math.max(6000, len), 50, () => lay().anim.loop?.period || 0, v => this.put('Change movement', q => { q.anim.loop.period = v; }, 'loopP'), sec), /^(spin|turn|blink|rainbow)$/.test(cur.id) ? null : this.slide('Strength', 0.2, 3, 0.1, () => lay().anim.loop?.amt ?? 1, v => this.put('Change movement', q => { q.anim.loop.amt = v; }, 'loopA'), v => `${Math.round(v * 100)} %`));
      else rows.push(this.slide('Takes', 50, len, 50, () => lay().anim[way]?.dur || 0, v => this.put('Change movement', q => { q.anim[way].dur = v; }, `dur${way}`), sec));
    };
    one('in', 'In', ENTER); one('loop', 'While visible', LOOP); one('out', 'Out', ENTER);
    return this.sec('Movement', ...rows.filter(Boolean), el('div.row', el('button.btn.sm.block', { onclick: () => actions.previewLayer('all') }, el('span', { html: icon('play', 14) }), t('Preview')), el('button.btn.sm.block', { onclick: () => actions.showPanel('move') }, t('Show all…'))));
  }

  keySec(l) {
    const { doc, actions } = this, k = doc.key?.layer === l.id && l.keys[doc.key.prop]?.find(x => Math.abs(x.t - doc.key.t) < 1), any = Object.values(l.keys).some(x => x.length);
    if (!any) return null;
    const { prop } = doc.key || {}, last = k && l.keys[prop].at(-1) === k;
    return this.sec('Keyframes', k ? [this.prop('Way to the next keyframe', last ? el('p.insp-note', t('This is the last keyframe.')) : selectEl(EASINGS, k.e, v => this.put('Change easing', q => { q.keys[prop].find(x => Math.abs(x.t - doc.key.t) < 1).e = v; }))),
      el('div.row', el('button.btn.sm', { onclick: actions.deleteKey }, t('Delete keyframe')))] : el('p.insp-note', t('Click a diamond in the timeline to change how the movement speeds up or slows down.')),
    l.keys.pos?.length > 2 ? checkboxEl('Curved path', !!l.curve, v => this.put('Curved path', { curve: v })) : null,
    el('button.btn.sm', { onclick: () => actions.clearKeys(l) }, t('Remove all keyframes')));
  }

  fillSec(l, val) {
    const lay = () => this.doc.active || l;
    return [el('div.kf-row', el('div.grow', this.prop('Colour', this.color(() => (lay().fill === null ? null : val('fill')), v => (v ? this.animate('fill', v, 'Colour') : this.put('Colour', q => { q.fill = null; q.keys.fill = []; if (!q.strokeW) q.strokeW = 6; })), { allowNone: l.type === 'shape' && !SHAPES[l.shape]?.open }))), l.fill === null ? null : this.diamond(l, 'fill')),
      l.fill !== null && !SHAPES[l.shape]?.open ? checkboxEl('Gradient', !!l.fill2, v => this.put('Gradient', { fill2: v ? '#db2777' : null, angle: l.angle ?? 90 })) : null,
      l.fill2 ? this.color(() => lay().fill2, v => this.put('Gradient', { fill2: v }, 'fill2')) : null,
      l.fill2 ? this.slide('Angle', 0, 360, 5, () => lay().angle ?? 90, v => this.put('Gradient', { angle: v }, 'angle'), v => `${v}°`) : null];
  }
  strokeSec(l, lay, max) { return [this.slide('Outline', 0, max, max > 40 ? 1 : 0.5, () => lay().strokeW || 0, v => this.put('Outline', { strokeW: v }, 'strokeW')), l.strokeW ? this.color(() => lay().stroke, v => this.put('Outline', { stroke: v }, 'stroke')) : null]; }

  textSec(l, lay, val) {
    const area = el('textarea.input', { rows: 2, 'aria-label': t('Text') });
    area.value = l.text;
    area.addEventListener('input', () => this.put('Edit text', { text: area.value || ' ' }, 'text'));
    this.watch.push(() => { if (document.activeElement !== area) area.value = lay().text; });
    const fonts = selectEl([...FONTS.map(f => [f[0], f[0]]), ...SYSTEM_FONTS], l.font, v => { void ensureFont(v); this.put('Font', { font: v }); });
    fonts.setAttribute('aria-label', t('Font'));
    const tog = (ic, tip, key) => { const b = el('button.tog', { 'data-tip': tip, 'aria-label': t(tip), 'aria-pressed': String(!!l[key]), html: icon(ic, 16), onclick: () => this.put(tip, q => { q[key] = !q[key]; }) }); return b; };
    const al = ['left', 'center', 'right'].map((k, i) => el('button.tog', { 'data-tip': ['Align left', 'Centre', 'Align right'][i], 'aria-label': t(['Align left', 'Centre', 'Align right'][i]), 'aria-pressed': String(l.align === k), html: icon(['alignLeft', 'alignCenter', 'alignRight'][i], 16), onclick: () => this.put('Alignment', { align: k }) }));
    return this.sec('Text', area, fonts, el('div.row', this.num('Size', () => lay().size, v => this.put('Text size', { size: v }, 'size'), { min: 2, max: 4000 }), el('div.tog-group', tog('bold', 'Bold', 'bold'), tog('italic', 'Italic', 'italic')), el('div.tog-group', ...al)),
      ...this.fillSec(l, val), ...this.strokeSec(l, lay, Math.max(8, Math.round(l.size / 4))),
      checkboxEl('Box behind the text', !!l.box, v => this.put('Box', { box: v ? { color: '#facc15' } : null })), l.box ? this.color(() => lay().box?.color, v => this.put('Box', q => { q.box.color = v; }, 'box')) : null, l.box ? this.slide('Rounded corners', 0, Math.round(l.size), 1, () => lay().box?.radius ?? lay().size * 0.25, v => this.put('Box', q => { q.box.radius = v; }, 'boxR')) : null,
      this.slide('Letter spacing', -10, 60, 1, () => lay().spacing, v => this.put('Letter spacing', { spacing: v }, 'spacing')), this.slide('Line height', 0.7, 2.2, 0.05, () => lay().lh, v => this.put('Line height', { lh: v }, 'lh')));
  }
  shapeSec(l, lay, val) {
    const line = SHAPES[l.shape]?.open;
    return this.sec(l.shape === 'symbol' ? 'Symbol' : 'Shape', l.shape === 'symbol' ? null : selectEl(Object.entries(SHAPES).filter(([, s]) => !!s.open === !!line).map(([id, s]) => [id, s.name]), l.shape, v => this.put('Change shape', { shape: v })),
      el('div.geo', this.num('W', () => lay().w, v => this.put('Resize', { w: v }), { min: 1 }), l.shape === 'line' ? null : this.num('H', () => lay().h, v => this.put('Resize', { h: v }), { min: 1 })), ...this.fillSec(l, val),
      ...(line ? [this.slide('Thickness', 1, Math.max(40, Math.round(this.doc.s.h / 10)), 1, () => lay().strokeW, v => this.put('Outline', { strokeW: v }, 'strokeW'))] : this.strokeSec(l, lay, Math.max(20, Math.round(Math.min(l.w, l.h) / 5)))),
      l.shape === 'rect' ? this.slide('Rounded corners', 0, Math.round(Math.min(l.w, l.h) / 2), 1, () => lay().radius || 0, v => this.put('Rounded corners', { radius: v }, 'radius')) : null,
      el('div.kf-row', el('div.grow', this.slide('Draw line', 0, 1, 0.01, () => val('draw') ?? 1, v => this.animate('draw', v, 'Draw line'), v => `${Math.round(v * 100)} %`)), this.diamond(l, 'draw')));
  }
  imageSec(l, lay) { return this.sec('Picture', el('div.geo', this.num('W', () => lay().w, v => this.put('Resize', q => { if (!this.free) q.h *= v / q.w; q.w = v; }), { min: 1 }), this.num('H', () => lay().h, v => this.put('Resize', q => { if (!this.free) q.w *= v / q.h; q.h = v; }), { min: 1 })), this.slide('Rounded corners', 0, Math.round(Math.min(l.w, l.h) / 2), 1, () => lay().radius || 0, v => this.put('Rounded corners', { radius: v }, 'radius')), el('button.btn.sm', { onclick: this.actions.replacePicture }, t('Replace picture…'))); }
  framesSec(l, lay) {
    return this.sec('Frames', el('div.row', el('span.grow', { 'data-n': l.frames.length }, t('{n} frames, {s} s', { n: l.frames.length, s: +(totalOf(l) / 1000).toFixed(2) })), el('button.btn.sm', { onclick: () => this.actions.showFrames() }, t('Edit frames'))),
      el('div.row', el('button.btn.sm', { onclick: () => { ops.choose(this.doc, []); ops.speed(this.doc, 1.25); } }, t('Faster')), el('button.btn.sm', { onclick: () => { ops.choose(this.doc, []); ops.speed(this.doc, 0.8); } }, t('Slower')), el('button.btn.sm', { onclick: () => { ops.choose(this.doc, []); ops.reverseFrames(this.doc); } }, t('Reverse'))),
      checkboxEl('Repeat while visible', !l.once, v => this.put('Change loop', { once: !v })), checkboxEl('Sharp pixels', !!l.pixel, v => this.put('Sharp pixels', { pixel: v })), this.slide('Rounded corners', 0, Math.round(Math.min(l.w, l.h) / 2), 1, () => lay().radius || 0, v => this.put('Rounded corners', { radius: v }, 'radius')));
  }
  moreSec(l, lay) {
    const { doc } = this, blend = selectEl(BLENDS, l.blend, v => this.put('Blend mode', { blend: v }));
    return this.sec('More', checkboxEl('Shadow', !!l.shadow, v => this.put('Shadow', { shadow: v ? { x: 0, y: Math.round(doc.s.h / 80), blur: Math.round(doc.s.h / 40), color: '#000000' } : null })),
      l.shadow ? [this.color(() => lay().shadow?.color, v => this.put('Shadow', q => { q.shadow.color = v; }, 'shC')), this.slide('Softness', 0, Math.round(doc.s.h / 8), 1, () => lay().shadow?.blur ?? 0, v => this.put('Shadow', q => { q.shadow.blur = v; }, 'shB')), this.slide('Distance', 0, Math.round(doc.s.h / 10), 1, () => lay().shadow?.y ?? 0, v => this.put('Shadow', q => { q.shadow.y = v; q.shadow.x = v ? Math.round(v / 2) : 0; }, 'shY'))] : null,
      this.prop('Blend mode', blend),
      el('div.geo', this.num('From', () => lay().start / 1000, v => this.put('Trim layer', q => { const to = Math.min(q.end - 20, Math.max(0, v * 1000)), by = to - q.start; q.start = to; for (const k of Object.values(q.keys)) for (const f of k) f.t -= by; }), { unit: 's', step: 0.1, min: 0 }), this.num('To', () => lay().end / 1000, v => this.put('Trim layer', q => { q.end = Math.max(q.start + 20, Math.min(doc.s.dur, v * 1000)); }), { unit: 's', step: 0.1, min: 0 })));
  }

  // ─── Drawing ───
  brushPane() {
    const b = state.brush;
    this.bcol = colorRow(b.color, v => setBrush({ color: v }), { palette: [...new Set([...BASE, ...PALETTE])] });
    const size = slider(1, 120, 1, b.size, v => setBrush({ size: v }), v => `${v} px`), smooth = slider(0, 1, 0.05, b.smooth, v => setBrush({ smooth: v }), v => `${Math.round(v * 100)} %`);
    return [this.head({ brush: 'brush', eraser: 'eraser', fill: 'fill' }[state.tool], t({ brush: 'Brush', eraser: 'Eraser', fill: 'Fill area' }[state.tool])),
      this.sec(null, state.tool === 'eraser' ? null : this.prop('Colour', this.bcol), state.tool === 'fill' ? null : [this.prop('Size', size), this.prop('Smoothing', smooth)]),
      this.sec('Frames', el('div.quick', ...[['framePlus', 'New empty frame', () => this.actions.frameAdd()], ['duplicate', 'Duplicate frame', () => this.actions.frameAdd(true)]].map(([ic, label, run]) => el('button.quick-btn', { onclick: run }, el('span', { html: icon(ic, 20) }), t(label)))), el('p.insp-note', t('Draw, add a frame, then draw the next picture. The frames before and after shine through in red and blue.')), el('button.btn.block', { onclick: () => this.actions.setTool('select') }, t('Finish drawing')))];
  }
  syncBrush() { if (DRAW_TOOLS.includes(state.tool) && this.bcol?.isConnected) { this.bcol.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === state.brush.color)); this.bcol.querySelector('.sw-custom').value = state.brush.color; } }
}
