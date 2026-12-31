// inspector.js
// Right-hand panel. The captions are always on top, ready to type; below come the settings of
// whatever is selected, or the effects and movement of the whole meme.

import { state, on } from './store.js';
import { el, colorRow, slider, segmented, checkboxEl, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TEXT_STYLES } from './doc.js';
import { FONTS } from './fonts.js';
import { EFFECT_PRESETS, timing } from './render.js';
import { isMoving } from './media.js';

const FX = [['brightness', 'Brightness', -100], ['contrast', 'Contrast', -100], ['saturation', 'Colour', -100], ['warmth', 'Warmth', -100], ['gray', 'Black and white', 0], ['sharpen', 'Sharpen', 0], ['grain', 'Grain', 0], ['pixelate', 'Pixels', 0], ['jpeg', 'Bad JPEG', 0]];
const MOTIONS = [['none', 'None'], ['shake', 'Shake'], ['zoom', 'Slow zoom'], ['bounce', 'Bounce']];
const LOOK = ['font', 'color', 'stroke', 'strokeW', 'upper', 'align', 'valign', 'bg', 'shadow', 'line'];

const sec = (title, ...kids) => el('div.insp-sec', el('h3', t(title)), ...kids);
const prop = (label, ...kids) => el('div.prop', el('span.prop-label', t(label)), ...kids);

export class Inspector {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null; this.busy = false;
    this.head = el('div.insp-title', el('span', { html: icon('textT', 16) }), el('span', t('Captions')), el('div.grow'), el('button.btn.sm', { type: 'button', id: 'addCaption', onclick: () => actions.addText() }, el('span', { html: icon('plus', 14) }), t('Add')));
    this.body = el('div.insp-scroll');
    on('tool', () => this.render());
    on('typing', o => { const a = this.body.querySelector(`textarea[data-id="${o.id}"]`); if (a && a !== document.activeElement) a.value = o.text; });
  }

  setDoc(doc) {
    for (const n of ['change', 'select']) this.doc?.removeEventListener(n, this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); };
    for (const n of ['change', 'select']) doc?.addEventListener(n, this.onChange);
    if (doc) this.root.replaceChildren(this.head, this.body); else this.root.replaceChildren();
    this.render();
  }

  /** live = part of a drag or of typing: one undo step, and this panel is not rebuilt. */
  set(label, fn, live = false) { this.busy = live; try { this.doc.change(label, fn, { merge: live }); } finally { this.busy = false; } }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const focus = this.body.contains(document.activeElement) ? document.activeElement.dataset?.id : null, scroll = this.body.scrollTop;
    const caret = focus ? document.activeElement.selectionStart : 0;
    const o = doc.current, p = doc.currentPanel;
    const parts = [this.captions()];
    if (state.tool === 'pen') parts.push(this.penTool());
    else if (o) parts.push(...this.object(o));
    else if (doc.selected.length > 1) parts.push(sec('Selection', el('p.mm-note', t('{n} objects selected', { n: doc.selected.length }))));
    else { if (p) parts.push(this.panel(p)); parts.push(this.effects(), this.motion()); }
    this.body.replaceChildren(...parts.filter(Boolean));
    this.body.scrollTop = scroll;
    if (focus) { const a = this.body.querySelector(`textarea[data-id="${focus}"]`); a?.focus({ preventScroll: true }); a?.setSelectionRange(caret, caret); }
  }

  captions() {
    const doc = this.doc, texts = doc.objects.filter(o => o.type === 'text' && o.style !== 'emoji');
    if (!texts.length) return el('p.insp-help', t('No captions yet. Add one, or double-click the picture to change it.'));
    return el('div.mm-caps', ...texts.map(o => {
      const a = el(`textarea.input${doc.selection.includes(o.id) ? '.on' : ''}`, { rows: Math.min(4, Math.max(1, (o.text || o.ph || '').split('\n').length, Math.ceil((o.text || o.ph || '').length / 34))), placeholder: o.ph || t('Your text'), 'aria-label': t('Caption'), dataset: { id: o.id }, spellcheck: 'false' });
      a.value = o.text;
      a.addEventListener('focus', () => { if (!doc.selection.includes(o.id)) doc.select(o.id); });
      a.addEventListener('input', () => {
        this.set('Edit text', d => { const q = d.get(o.id); if (q) q.text = a.value; }, true);
        a.style.height = 'auto'; a.style.height = `${Math.min(140, a.scrollHeight + 2)}px`;
      });
      return a;
    }));
  }

  object(o) {
    const id = o.id, S = (label, fn, live) => this.set(label, d => { const q = d.get(id); if (q) fn(q); }, live);
    const { dur } = timing(this.doc), out = [];
    if (o.type === 'text' && o.style !== 'emoji') {
      out.push(sec('Style', el('div.mm-styles', ...Object.entries(TEXT_STYLES).map(([key, s]) => el('button.mm-style', { type: 'button', 'aria-pressed': String(o.style === key), dataset: { style: key }, onclick: () => S('Caption style', q => { Object.assign(q, Object.fromEntries(LOOK.map(k => [k, s[k]])), { style: key }); }) },
        el('span', { style: { fontFamily: FONTS.find(f => f[0] === s.font)[2].stack, fontWeight: s.font === 'Inter' ? 800 : 400, color: s.color, background: s.bg || (s.color === '#ffffff' || s.color === '#ffe14d' ? '#8b8b99' : '#ffffff'), textTransform: s.upper ? 'uppercase' : 'none', webkitTextStroke: s.strokeW ? `2.5px ${s.stroke}` : '', paintOrder: 'stroke fill' } }, t(s.name)))))),
      sec('Text',
        prop('Font', selectEl(FONTS.map(([f, name]) => [f, name]), o.font, v => S('Font', q => { q.font = v; }))),
        prop('Largest size', slider(12, 300, 1, Math.min(300, o.max), v => S('Text size', q => { q.max = v; }, true), v => String(v))),
        prop('Curve', slider(-100, 100, 1, Math.round(o.curve || 0), v => S('Curve', q => { q.curve = Math.abs(v) < 4 ? 0 : v; }, true), v => (v > 0 ? `+${v}` : String(v)))),
        el('div.row.wrap', segmented([['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight']], o.align, v => S('Alignment', q => { q.align = v; })),
          segmented([['top', 'Top', 'alignT'], ['middle', 'Middle', 'alignCV'], ['bottom', 'Bottom', 'alignB']], o.valign, v => S('Alignment', q => { q.valign = v; }))),
        el('div.row.wrap', checkboxEl('CAPITALS', o.upper, v => S('Capitals', q => { q.upper = v; })), checkboxEl('Shadow', o.shadow, v => S('Shadow', q => { q.shadow = v; })))),
      sec('Colours',
        prop('Text', colorRow(o.color, v => S('Text colour', q => { q.color = v; }, true))),
        prop('Outline', slider(0, 30, 1, Math.round(o.strokeW * 100), v => S('Outline', q => { q.strokeW = v / 100; }, true), v => `${v} %`), colorRow(o.stroke, v => S('Outline colour', q => { q.stroke = v; if (!q.strokeW) q.strokeW = 0.12; }, true))),
        prop('Highlight', colorRow(o.bg, v => S('Highlight', q => { q.bg = v; }, v !== null), { allowNone: true }))));
    } else if (o.type === 'censor') {
      out.push(sec('Hide something', segmented([['pixelate', 'Pixelate'], ['blur', 'Blur'], ['bar', 'Bar']], o.mode, v => S('Censor', q => { q.mode = v; })),
        o.mode === 'bar' ? prop('Colour', colorRow(o.color || '#000000', v => S('Colour', q => { q.color = v; }, true))) : prop('Strength', slider(0, 100, 1, o.amount, v => S('Strength', q => { q.amount = v; }, true), v => `${v} %`)),
        o.mode === 'bar' ? null : checkboxEl('Oval', !!o.round, v => S('Oval', q => { q.round = v; })),
        el('p.insp-note', t('The hidden part is really gone in exported pictures. A saved .meme file still contains the original picture.'))));
    } else if (o.type === 'pen') {
      out.push(sec('Drawing', prop('Colour', colorRow(o.color, v => S('Colour', q => { q.color = v; }, true))), prop('Thickness', slider(2, 80, 1, Math.round(o.width), v => S('Thickness', q => { q.width = v; }, true), v => String(v)))));
    } else out.push(sec(o.type === 'image' ? 'Picture' : 'Sticker', el('div.row.wrap', el('button.btn.sm', { type: 'button', onclick: () => this.actions.flip() }, el('span', { html: icon('flipH', 14) }), t('Mirror')),
      o.type === 'image' ? el('button.btn.sm', { type: 'button', onclick: () => this.actions.imageToBackground() }, t('Use as background')) : null)));
    if (o.type !== 'censor') out.push(sec('Opacity', slider(5, 100, 1, Math.round((o.opacity ?? 1) * 100), v => S('Opacity', q => { q.opacity = v / 100; }, true), v => `${v} %`)));
    if (dur) {
      const sTime = v => `${(v / 100 * dur / 1000).toFixed(1)} s`;
      out.push(sec('When it shows', prop('From', slider(0, 95, 1, Math.round((o.from ?? 0) * 100), v => S('Time', q => { q.from = Math.min(v / 100, (q.to ?? 1) - 0.05); }, true), sTime)),
        prop('Until', slider(5, 100, 1, Math.round((o.to ?? 1) * 100), v => S('Time', q => { q.to = Math.max(v / 100, (q.from ?? 0) + 0.05); }, true), sTime))));
    }
    return out;
  }

  penTool() {
    const p = state.pen;
    return sec('Pen', prop('Colour', colorRow(p.color, v => { p.color = v; })), prop('Thickness', slider(2, 80, 1, p.width, v => { p.width = v; }, v => String(v))), el('p.insp-note', t('Draw on the picture. Press V or Escape when you are done.')));
  }

  panel(p) {
    const S = (label, fn, live) => this.set(label, d => { const q = d.panels.find(x => x.id === p.id); if (q) fn(q); }, live), a = this.doc.assets.get(p.asset);
    return sec('Picture',
      el('div.row.wrap', el('button.btn.sm', { type: 'button', onclick: () => this.actions.pickPanelPicture(p.id) }, el('span', { html: icon('image', 14) }), t(a ? 'Replace…' : 'Add picture…')),
        a ? el('button.btn.sm', { type: 'button', onclick: () => this.actions.panelTurn() }, el('span', { html: icon('rotateRight', 14) }), t('Turn')) : null,
        a ? el('button.btn.sm', { type: 'button', onclick: () => this.actions.flip() }, el('span', { html: icon('flipH', 14) }), t('Mirror')) : null),
      a ? segmented([['cover', 'Fill the panel'], ['contain', 'Show all']], p.fit, v => S('Fit', q => { q.fit = v; q.ox = q.oy = 0; })) : null,
      a ? prop('Size', slider(20, 400, 1, Math.round(p.zoom * 100), v => S('Picture size', q => { q.zoom = v / 100; }, true), v => `${v} %`)) : null,
      a?.kind === 'video' ? el('p.insp-note', t('Clip of {s} seconds at {f} pictures per second.', { s: (a.dur / 1000).toFixed(1), f: Math.round(a.frames.length / a.dur * 1000) })) : null,
      prop('Background', colorRow(p.color, v => S('Background colour', q => { q.color = v; }, true))));
  }

  effects() {
    const fx = this.doc.effects, apply = vals => this.set('Effect', d => { for (const k of Object.keys(d.effects)) d.effects[k] = vals[k] || 0; });
    const isOn = vals => Object.keys(fx).every(k => fx[k] === (vals[k] || 0));
    return sec('Effects', el('div.chips', ...EFFECT_PRESETS.map(([id, name, vals]) => el('button.chip', { type: 'button', 'aria-pressed': String(isOn(vals)), dataset: { fx: id }, onclick: () => apply(vals) }, t(name)))),
      el('details.adv', { open: this.fxOpen, ontoggle: e => { this.fxOpen = e.target.open; } }, el('summary', t('Fine-tune')), el('div.stack', ...FX.map(([k, label, min]) => prop(label, slider(min, 100, 1, fx[k], v => this.set(label, d => { d.effects[k] = v; }, true), v => String(v)))))));
  }

  motion() {
    const m = this.doc.motion, moving = [...this.doc.assets.values()].some(isMoving);
    return sec('Movement', el('div.chips', ...MOTIONS.map(([id, name]) => el('button.chip', { type: 'button', 'aria-pressed': String(m.kind === id), dataset: { motion: id }, onclick: () => this.set('Movement', d => { d.motion.kind = id; }) }, t(name)))),
      m.kind !== 'none' ? prop('Strength', slider(5, 100, 1, m.amount, v => this.set('Strength', d => { d.motion.amount = v; }, true), v => `${v} %`)) : null,
      moving || m.kind !== 'none' ? null : el('p.insp-note', t('Moves the picture and lets you export a GIF.')));
  }
}
