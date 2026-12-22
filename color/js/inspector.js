// inspector.js
// Right panel: everything about the selected colour.

import { el, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { prefs } from './store.js';
import { parseColor, formatColor, FORMATS, contrast, level, nearestCss, hexToOklch, oklchToHex, hexToRgb, rgbToHex, hslToHex, inkOn, distance } from './color.js';
import { describeText } from './doc.js';
import { liveSlider } from './viewer.js';

const MODES = {
  hsl: { label: 'HSL', parts: [['h', 'Hue', 359, 1, '°'], ['s', 'Saturation', 100, 100, '%'], ['l', 'Lightness', 100, 100, '%']] },
  rgb: { label: 'RGB', parts: [['r', 'Red', 255, 255, ''], ['g', 'Green', 255, 255, ''], ['b', 'Blue', 255, 255, '']] },
  lch: { label: 'OKLCH', parts: [['L', 'Lightness', 100, 100, '%'], ['C', 'Colourfulness', 37, 100, ''], ['H', 'Hue', 359, 1, '°']] },
};

export class Inspector {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null;
    this.mode = MODES[prefs('sliders')] ? prefs('sliders') : 'hsl';
    this.onChange = () => this.update();
    this.build();
  }
  setDoc(doc) {
    for (const ev of ['change', 'select']) { this.doc?.removeEventListener(ev, this.onChange); doc?.addEventListener(ev, this.onChange); }
    this.doc = doc;
    this.update();
  }

  build() {
    this.big = el('div.big');
    this.hex = el('input.input.mono', { type: 'text', id: 'hexIn', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'HEX' });
    this.hex.addEventListener('input', () => { const h = parseColor(this.hex.value); this.hex.classList.toggle('bad', !h); if (h) this.set({ hex: h }); });
    this.hex.addEventListener('blur', () => { this.hex.classList.remove('bad'); this.update(); });
    this.well = el('input.well', { type: 'color', 'aria-label': t('Choose a colour') });
    this.well.addEventListener('input', () => this.set({ hex: this.well.value }));
    this.name = el('input.input', { type: 'text', id: 'nameIn', maxlength: 80, 'aria-label': t('Name') });
    this.name.addEventListener('input', () => { const id = this.doc.current.id, v = this.name.value; this.doc.change('Rename colour', d => { d.colors.find(c => c.id === id).name = v; }, { merge: true }); });
    const act = (ic, label, run) => el('button.btn.sm', { type: 'button', onclick: run }, el('span', { html: icon(ic, 14) }), t(label));
    this.acts = el('div.acts', this.lockBtn = act('lock', 'Lock', () => this.actions.toggleLock()), act('duplicate', 'Duplicate', () => this.actions.duplicate()), this.delBtn = act('trash', 'Remove', () => this.actions.removeColor()));
    this.sliderBox = el('div.cs-sliders');
    this.formats = el('div.formats');
    this.facts = el('div.facts');
    this.similar = el('div.similar');
    const sec = (title, ...c) => el('div.insp-sec', el('h3', t(title)), ...c);
    this.body = el('div', this.big,
      el('div.insp-sec', el('div.seed', this.well, this.hex, window.EyeDropper ? el('button.icon-btn', { type: 'button', 'data-tip': 'Pick a colour from the screen', 'aria-label': t('Pick a colour from the screen'), html: icon('dropper', 18), onclick: async () => { const h = await this.actions.eyedrop(); if (h) this.set({ hex: h }); } }) : null),
        el('label.prop', el('span.prop-label', t('Name')), this.name), this.acts),
      sec('Adjust', el('div', segmented(Object.entries(MODES).map(([k, m]) => [k, m.label]), this.mode, v => { this.mode = v; prefs('sliders', v); this.buildSliders(); this.update(); })), this.sliderBox),
      sec('Values', this.formats), sec('Readability', this.facts), sec('Close relatives', this.similar));
    this.root.replaceChildren(el('div.insp-title', el('span', { html: icon('dropper', 18) }), el('span', t('Colour'))), this.body);
    this.buildSliders();
  }

  buildSliders() {
    this.sliders = MODES[this.mode].parts.map(([k, label, max, , unit]) => { const s = liveSlider(label, 0, max, 1, () => this.fromSliders(k), v => (k === 'C' ? (v / 100).toFixed(2) : `${v}${unit}`), k); s.classList.add('tint'); s.key = k; return s; });
    this.sliderBox.replaceChildren(...this.sliders);
  }
  values() { return Object.fromEntries(this.sliders.map((s, i) => [s.key, +s.querySelector('input').value / MODES[this.mode].parts[i][3]])); }
  toHex(v) { return this.mode === 'hsl' ? hslToHex(v) : this.mode === 'rgb' ? rgbToHex([v.r, v.g, v.b]) : oklchToHex(v); }
  fromSliders(k) {
    const v = this.values();
    if (this.mode === 'hsl') this.set({ [k]: v[k] });
    else { if (this.mode === 'lch') this.lch = { ...v, hex: this.toHex(v) }; this.set({ hex: this.toHex(v) }); }
  }
  set(value) { const c = this.doc?.current; if (c) this.doc.change('Edit colour', d => d.setColor(c.id, value), { merge: true }); }

  update() {
    const c = this.doc?.current;
    this.body.hidden = !c;
    if (!c) return;
    const act = document.activeElement, d = this.doc;
    this.big.style.background = c.hex; this.big.style.color = inkOn(c.hex);
    const plain = describeText(c.hex);
    this.big.replaceChildren(el('strong', d.label(c)), el('span', d.label(c) === plain ? c.hex : plain));
    this.lockBtn.classList.toggle('on', c.locked); this.lockBtn.setAttribute('aria-pressed', String(c.locked));
    this.delBtn.disabled = d.colors.length < 2;
    if (act !== this.hex) this.hex.value = c.hex;
    this.well.value = c.hex.toLowerCase();
    if (act !== this.name) this.name.value = c.name;
    this.name.placeholder = d.label({ ...c, name: '' });
    // Sliders: keep the hue of greys, and show what each slider would do.
    let v;
    if (this.mode === 'hsl') v = { h: c.h, s: c.s, l: c.l };
    else if (this.mode === 'rgb') { const [r, g, b] = hexToRgb(c.hex); v = { r, g, b }; }
    else { v = this.lch?.hex === c.hex ? this.lch : hexToOklch(c.hex); if (v.C < 0.003 && this.lch) v = { ...v, H: this.lch.H }; }
    this.sliders.forEach((s, i) => {
      const [k, , max, f] = MODES[this.mode].parts[i];
      s.set(Math.min(max, Math.round(v[k] * f)));
      const n = k === 'h' || k === 'H' ? 12 : 6;
      s.querySelector('input').style.setProperty('--track', `linear-gradient(90deg, ${Array.from({ length: n + 1 }, (_, j) => this.toHex({ ...v, [k]: j / n * max / f })).join(', ')})`);
    });
    this.formats.replaceChildren(...FORMATS.map(([id, label]) => { const text = formatColor(c.hex, id); return el('button.fmt-row', { type: 'button', dataset: { fmt: id }, 'data-tip': 'Copy', onclick: () => this.actions.copy(text, { quiet: true }) }, el('span', label), el('code', text.replace(/^[a-z]+\(|\)$/g, '')), el('i', { html: icon('copy', 14) })); }),
      (() => { const n = nearestCss(c.hex); return el('button.fmt-row', { type: 'button', dataset: { fmt: 'css' }, 'data-tip': 'Copy', onclick: () => this.actions.copy(n.name, { quiet: true }) }, el('span', 'CSS'), el('code', `${n.exact ? '' : '≈ '}${n.name}`), el('i', { html: icon('copy', 14) })); })());
    const read = (label, ink) => { const r = contrast(c.hex, ink), lv = level(r); return el('div.read', { style: { background: c.hex, color: ink } }, el('b', t(label)), el('span', `${(Math.floor(r * 100) / 100).toFixed(2)} · ${lv === 'fail' ? t('Too low') : lv === 'AA18' ? t('Large text only') : lv}`)); };
    this.facts.replaceChildren(read('White text', '#FFFFFF'), read('Black text', '#000000'));
    const o = hexToOklch(c.hex);
    const rel = [[0.1, 0, 0], [-0.1, 0, 0], [0, 0.05, 0], [0, -0.05, 0], [0, 0, 20], [0, 0, -20]].map(([l, q, h]) => oklchToHex({ L: Math.min(0.99, Math.max(0.05, o.L + l)), C: Math.max(0, o.C + q), H: o.H + h }));
    this.similar.replaceChildren(...rel.filter((h, i) => distance(h, c.hex) > 0.008 && rel.indexOf(h) === i).map(h => el('button.rel', { type: 'button', 'data-tip': 'Use this colour', 'aria-label': h, style: { background: h }, onclick: () => this.set({ hex: h }) })));
  }
}
