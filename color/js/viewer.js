// viewer.js
// The six views of a palette (wheel, picture, shades, contrast, gradient, preview) and the
// strip of swatches below them.

import { state, emit, on } from './store.js';
import { el, segmented, selectEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { RULES, STEPS, hexToHsl, hslToRgb, hueToAngle, angleToHue, clamp, contrast, level, fixContrast, inkOn, scale, simulate, distance, hexToOklch, oklchToHex, mix } from './color.js';
import { MAX_COLORS, MAX_RULE } from './doc.js';
import { extract, coverage, sampleAt, MOODS } from './extract.js';
import { gradientCSS } from './formats.js';
import { PICTURES } from './samples.js';

/** A labelled slider that can be updated from outside while it is not being dragged. */
export function liveSlider(label, min, max, step, onChange, fmt = v => v, id = '') {
  const out = el('output.cs-val'), input = el('input.slider', { type: 'range', min, max, step, 'aria-label': t(label), dataset: { id } });
  const paint = v => { out.textContent = fmt(v); input.style.setProperty('--p', `${(v - min) / (max - min) * 100}%`); };
  input.addEventListener('input', () => { paint(+input.value); onChange(+input.value); });
  const node = el('div.cs-slider', el('span.cs-slabel', t(label)), out, input);
  node.set = v => { if (document.activeElement !== input || +input.value !== v) input.value = v; paint(v); };
  return node;
}

export class Viewer {
  constructor(root, strip, actions) {
    this.root = root; this.strip = strip; this.actions = actions; this.doc = null;
    root.dataset.tool = 'select';
    this.fg = '#FFFFFF'; this.bg = null; this.vision = 'none';
    this.mood = 'balanced'; this.size = 5;
    this.dark = false; this.turn = 0;
    this.onChange = () => this.update();
    this.onSelect = () => this.update(true);
    on('view', () => this.build());
    new ResizeObserver(() => { if (state.view === 'wheel') this.drawWheel(); if (state.view === 'image') this.placeImage(); }).observe(root);
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc?.removeEventListener('select', this.onSelect);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    doc?.addEventListener('select', this.onSelect);
    this.pair = null;
    this.build();
  }

  build() {
    document.body.dataset.view = state.view;
    if (!this.doc) { this.root.replaceChildren(); this.strip.replaceChildren(); return; }
    this.builtImage = null;
    this[`build_${state.view}`]();
    this.root.scrollTop = 0;
    this.update();
  }

  update(selectOnly = false) {
    if (!this.doc) return;
    if (state.view === 'image' && this.builtImage !== (this.doc.image?.id || 'none')) { this.build_image(); }
    this[`update_${state.view}`](selectOnly);
    if (state.view !== 'wheel') this.renderStrip();
  }

  // ─── Swatches (cards beside the wheel, strip below the other views) ─────────

  swatch(c, i, cls) {
    const doc = this.doc, ink = inkOn(c.hex);
    const tool = (ic, tip, run, on_) => el(`button.icon-btn.xs${on_ ? '.on' : ''}`, { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 14), onclick: e => { e.stopPropagation(); run(); } });
    const n = el(`div.${cls}${c.id === doc.selected ? '.on' : ''}`, { style: { background: c.hex, color: ink }, tabindex: 0, role: 'button', 'aria-pressed': String(c.id === doc.selected), 'aria-label': `${doc.label(c)} ${c.hex}`, draggable: true, dataset: { id: c.id, hex: c.hex } },
      el('div.sw-text', el('strong.sw-name', doc.label(c)), el('span.sw-hsl', `${Math.round(c.h) % 360}° · ${Math.round(c.s * 100)}% · ${Math.round(c.l * 100)}%`)),
      el('button.sw-hex', { type: 'button', 'data-tip': 'Copy', onclick: e => { e.stopPropagation(); doc.select(c.id); this.actions.copy(c.hex); } }, c.hex),
      el('div.sw-tools', tool(c.locked ? 'lock' : 'unlock', c.locked ? 'Unlock' : 'Keep when mixing new colours', () => this.actions.toggleLock(c.id), c.locked),
        doc.colors.length > 1 ? tool('close', 'Remove colour', () => this.actions.removeColor(c.id)) : null));
    n.addEventListener('click', () => doc.select(c.id));
    n.addEventListener('keydown', e => { if (e.target === n && e.key === 'Enter') { e.preventDefault(); doc.select(c.id); this.actions.copy(c.hex); } });
    n.addEventListener('contextmenu', e => { e.preventDefault(); doc.select(c.id); emit('colormenu', { x: e.clientX, y: e.clientY, id: c.id }); });
    n.addEventListener('dragstart', e => { this.dragId = c.id; e.dataTransfer.setData('text/plain', c.hex); e.dataTransfer.effectAllowed = 'copyMove'; });
    n.addEventListener('dragover', e => { if (this.dragId && this.dragId !== c.id) { e.preventDefault(); n.classList.add('drop'); } });
    n.addEventListener('dragleave', () => n.classList.remove('drop'));
    n.addEventListener('drop', e => {
      if (!this.dragId) return;
      e.preventDefault(); e.stopPropagation();
      const id = this.dragId; this.dragId = null;
      doc.change('Move colour', d => d.move(id, i));
    });
    n.addEventListener('dragend', () => { this.dragId = null; });
    return n;
  }

  renderSwatches(box, cls) {
    const focus = box.contains(document.activeElement) ? document.activeElement.closest('[data-id]')?.dataset.id : null;
    const add = this.doc.colors.length < MAX_COLORS ? el(`button.${cls}.sw-add`, { type: 'button', 'data-tip': 'Add colour', 'aria-label': t('Add colour'), html: icon('plus', 18), onclick: () => this.actions.addColor() }) : null;
    box.replaceChildren(...this.doc.colors.map((c, i) => this.swatch(c, i, cls)), ...(add ? [add] : []));
    if (focus) box.querySelector(`[data-id="${focus}"]`)?.focus({ preventScroll: true });
  }
  renderStrip() { this.strip.dataset.n = this.doc.colors.length > 10 ? 'many' : 'few'; this.renderSwatches(this.strip, 'strip-sw'); }

  // ─── Wheel ──────────────────────────────────────────────────────────────────

  build_wheel() {
    this.canvas = el('canvas.wheel-disc');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '-112 -112 224 224');
    this.svg.setAttribute('class', 'wheel-lines');
    this.handles = el('div.wheel-handles');
    this.wheelBox = el('div.wheel', this.canvas, this.svg, this.handles);
    this.cards = el('div.wheel-cards');
    const hsl = (k, f) => v => this.doc.change('Adjust base colour', d => d.setColor((d.rule === 'custom' ? d.current : d.base).id, { [k]: v / f }), { merge: true });
    this.ruleSel = selectEl([...Object.entries(RULES).map(([k, r]) => [k, r.label]), ['custom', 'Free (each colour on its own)']], 'custom', v => this.actions.setRule(v));
    this.ruleSel.id = 'ruleSel';
    this.sl = {
      h: liveSlider('Base hue', 0, 359, 1, hsl('h', 1), v => `${Math.round(v)}°`, 'h'),
      s: liveSlider('Saturation', 0, 100, 1, hsl('s', 100), v => `${Math.round(v)}%`, 's'),
      l: liveSlider('Lightness', 0, 100, 1, hsl('l', 100), v => `${Math.round(v)}%`, 'l'),
      n: liveSlider('Number of colours', 2, MAX_RULE, 1, v => this.doc.change('Number of colours', d => d.derive(v), { merge: true }), v => v, 'n'),
      a: liveSlider('Angle', 10, 60, 1, v => this.doc.change('Angle', d => { d.spread = v; d.derive(); }, { merge: true }), v => `${v}°`, 'a'),
    };
    this.wheelSeg = el('div.cs-seg-box');
    this.root.replaceChildren(el('div.cs-pad', el('div.wheel-view',
      el('div.wheel-top', el('div.wheel-wrap', this.wheelBox), this.cards),
      el('div.wheel-ctl',
        el('label.field.cs-rule', el('span.cs-slabel', t('Harmony')), this.ruleSel), this.sl.h, this.sl.s, this.sl.l, this.sl.n, this.sl.a,
        el('div.field', el('span.cs-slabel', t('Colour wheel')), this.wheelSeg)))));
    this.wheelBox.addEventListener('pointerdown', e => this.wheelDown(e));
    this.handles.addEventListener('keydown', e => {
      const id = e.target.dataset?.id, dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 0.01], ArrowDown: [0, -0.01] }[e.key];
      if (!id || !dir) return;
      e.preventDefault(); e.stopPropagation();
      const c = this.doc.colors.find(x => x.id === id), k = e.shiftKey ? 10 : 1;
      this.doc.change('Turn the wheel', d => d.moveOnWheel(id, hueToAngle(c.h, d.wheel) + dir[0] * k, clamp(c.s + dir[1] * k)), { merge: true });
    });
    this.discKey = '';
  }

  update_wheel() {
    const d = this.doc, b = d.rule === 'custom' ? d.current : d.base;
    this.ruleSel.value = d.rule;
    this.sl.h.firstChild.textContent = t(d.rule === 'custom' ? 'Hue' : 'Base hue');
    this.sl.h.set(Math.round(b.h) % 360); this.sl.s.set(Math.round(b.s * 100)); this.sl.l.set(Math.round(b.l * 100));
    this.sl.n.hidden = d.rule === 'custom'; this.sl.a.hidden = !RULES[d.rule]?.spread;
    this.sl.n.set(d.colors.length); this.sl.a.set(d.spread);
    if (this.wheelSeg.dataset.v !== d.wheel) {
      this.wheelSeg.dataset.v = d.wheel;
      this.wheelSeg.replaceChildren(segmented([['rgb', 'Screen (RGB)'], ['ryb', 'Paint (RYB)']], d.wheel, v => this.doc.change('Colour wheel', x => { x.wheel = v; x.derive(); })));
    }
    this.drawWheel();
    this.renderSwatches(this.cards, 'card-sw');
    this.cards.classList.toggle('dense', d.colors.length > 5);
  }

  drawWheel() {
    if (!this.doc || !this.wheelBox?.isConnected) return;
    const d = this.doc, b = d.rule === 'custom' ? d.current : d.base, size = Math.round(this.wheelBox.clientWidth) || 360;
    // Very light or dark bases keep a readable wheel.
    const l = clamp(Math.round(b.l * 50) / 50, 0.3, 0.74), key = `${size}|${l}|${d.wheel}`;
    if (key !== this.discKey) {
      this.discKey = key;
      this.canvas.width = this.canvas.height = size;
      const g = this.canvas.getContext('2d'), im = g.createImageData(size, size), R = size / 2;
      const hues = Array.from({ length: 721 }, (_, i) => hslToRgb({ h: angleToHue(i / 2, d.wheel), s: 1, l }));
      for (let y = 0, o = 0; y < size; y++) {
        for (let x = 0; x < size; x++, o += 4) {
          const dx = x + 0.5 - R, dy = y + 0.5 - R, r = Math.min(1, Math.hypot(dx, dy) / R);
          const rgb = hues[Math.round(((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360) * 2)];
          for (let k = 0; k < 3; k++) im.data[o + k] = (l + (rgb[k] - l) * r) * 255;
          im.data[o + 3] = 255;
        }
      }
      g.putImageData(im, 0, 0);
    }
    const pos = c => { const a = hueToAngle(c.h, d.wheel) * Math.PI / 180; return [Math.sin(a) * c.s * 100, -Math.cos(a) * c.s * 100]; };
    const pts = d.colors.map(pos), P = p => p.map(v => v.toFixed(2)).join(' ');
    let s = '<circle r="33.3" class="ring"/><circle r="66.6" class="ring"/><path class="tick" d="M0-104V-109M0 104V109M-104 0H-109M104 0H109"/>';
    s += pts.map(p => `<path class="spoke" d="M0 0L${P(p)}"/>`).join('');
    if (d.rule !== 'custom' && d.rule !== 'mono') {
      const n = RULES[d.rule].offsets(d.spread).length;
      const main = d.colors.map((c, i) => [c, pts[i]]).filter(([c]) => c.slot < n).sort((a, b2) => hueToAngle(a[0].h, d.wheel) - hueToAngle(b2[0].h, d.wheel)).map(x => x[1]);
      const open = d.rule === 'analogous';
      if (open) { const a0 = hueToAngle(d.base.h, d.wheel); const rel = p => { let a = (Math.atan2(p[0], -p[1]) * 180 / Math.PI - a0 + 540) % 360; return a; }; main.sort((a, b2) => rel(a) - rel(b2)); }
      s += ['shape under', 'shape'].map(cls => `<path class="${cls}" d="M${main.map(P).join('L')}${open || main.length < 3 ? '' : 'Z'}"/>`).join('');
    }
    this.svg.innerHTML = `${s}<circle r="1.6" class="hub"/>`;
    const old = new Map([...this.handles.children].map(n => [n.dataset.id, n]));
    this.handles.replaceChildren(...[...d.colors].reverse().map(c => {
      const n = old.get(c.id) || el('button.wheel-h', { type: 'button', dataset: { id: c.id } }), p = pos(c);
      n.style.left = `${50 + p[0] / 2}%`; n.style.top = `${50 + p[1] / 2}%`; n.style.background = c.hex;
      n.className = `wheel-h${d.rule !== 'custom' && c.slot === 0 ? ' base' : ''}${c.id === d.selected ? ' on' : ''}`;
      n.style.color = inkOn(c.hex);
      n.setAttribute('aria-label', `${d.label(c)} ${c.hex}`);
      return n;
    }));
    if (this.dragHandle) this.handles.querySelector(`[data-id="${this.dragHandle}"]`)?.focus({ preventScroll: true });
  }

  wheelDown(e) {
    if (e.button) return;
    const d = this.doc, r = this.wheelBox.getBoundingClientRect();
    const at = ev => { const x = (ev.clientX - r.left) / r.width * 2 - 1, y = (ev.clientY - r.top) / r.height * 2 - 1; return [Math.atan2(x, -y) * 180 / Math.PI, Math.hypot(x, y)]; };
    let id = e.target.closest('.wheel-h')?.dataset.id;
    const [a0, r0] = at(e);
    if (!id && r0 > 1.03) return;
    e.preventDefault();
    if (!id) { id = d.rule === 'custom' ? d.current.id : d.base.id; d.change('Turn the wheel', x => x.moveOnWheel(id, a0, clamp(r0)), { merge: true }); }
    d.select(id);
    this.dragHandle = id;
    // Listen on the window: the handles are re-ordered while dragging.
    const mv = ev => { const [a, q] = at(ev); d.change('Turn the wheel', x => x.moveOnWheel(id, a, clamp(q)), { merge: true }); };
    const up = () => { this.dragHandle = null; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  // ─── Picture ────────────────────────────────────────────────────────────────

  build_image() {
    const img = this.doc.image;
    this.builtImage = img?.id || 'none';
    if (!img) {
      this.stage = null;
      this.root.replaceChildren(el('div.cs-pad', el('div.img-empty',
        el('button.start-drop', { type: 'button', onclick: () => this.actions.openPicture() }, el('div', { html: icon('image', 34) }),
          el('div.sd-title', t('Drop a picture here')), el('div.sd-sub', t('or click to choose one, or paste it with the keyboard'))),
        el('div.start-h', t('Try an example picture')),
        el('div.pic-grid', ...PICTURES.map(([id, name]) => el('button.pic', { type: 'button', dataset: { pic: id }, onclick: () => this.actions.openSamplePicture(id) }, el('img', { src: `samples/${id}.svg`, alt: '' }), el('span', t(name))))))));
      return;
    }
    const pic = el('img', { src: img.dataUrl, alt: img.name, draggable: false });
    this.marks = el('div.img-marks');
    this.loupe = el('div.loupe', { hidden: true }, el('canvas', { width: 99, height: 99 }), el('span'));
    this.stage = el('div.img-stage', pic, this.marks);
    this.cover = el('div.img-cover');
    this.countSl = liveSlider('Number of colours', 2, 12, 1, v => { this.count = v; this.reextract(); }, v => v, 'count');
    this.count ??= clamp(this.doc.colors.filter(c => c.x != null).length || 5, 2, 12);
    this.countSl.set(this.count);
    const mood = selectEl(MOODS, this.mood, v => { this.mood = v; this.reextract(); });
    mood.id = 'moodSel';
    this.root.replaceChildren(el('div.img-view',
      el('div.img-bar', this.countSl, el('label.field', el('span.cs-slabel', t('Mood')), mood),
        el('div.field', el('span.cs-slabel', t('Sample size')), segmented([[1, '1 px'], [5, '5 px'], [11, '11 px']], this.size, v => { this.size = v; this.resample(); })),
        el('button.btn', { type: 'button', onclick: () => this.actions.openPicture() }, el('span', { html: icon('image', 16) }), t('Other picture…'))),
      el('div.img-area', this.stage), this.cover, this.loupe,
      el('p.img-hint', t('Drag a ring to another spot, or click the picture to add a colour.'))));
    this.stage.addEventListener('pointerdown', e => this.imgDown(e));
    this.stage.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !this.imgDrag) this.showLoupe(e); });
    this.stage.addEventListener('pointerleave', () => { if (!this.imgDrag) this.loupe.hidden = true; });
    this.placeImage();
  }

  placeImage() {
    const area = this.stage?.parentElement, img = this.doc?.image;
    if (!img || !area?.isConnected) return;
    const k = Math.min(area.clientWidth / img.w, area.clientHeight / img.h, Math.max(1, 520 / Math.max(img.w, img.h)));
    this.stage.style.width = `${img.w * k}px`; this.stage.style.height = `${img.h * k}px`;
  }

  update_image() {
    const d = this.doc, img = d.image;
    if (!img) return;
    this.marks.replaceChildren(...d.colors.map((c, i) => (c.x == null ? null : el(`button.mark${c.id === d.selected ? '.on' : ''}`, { type: 'button', dataset: { id: c.id }, 'aria-label': `${d.label(c)} ${c.hex}`, style: { left: `${c.x * 100}%`, top: `${c.y * 100}%`, background: c.hex, color: inkOn(c.hex) } }, String(i + 1)))).filter(Boolean));
    const share = coverage(img, d.hexes);
    this.cover.replaceChildren(...d.colors.map((c, i) => el('div', { style: { flexGrow: Math.max(0.004, share[i]), background: c.hex, color: inkOn(c.hex) }, title: `${c.hex} · ${(share[i] * 100).toFixed(1)}%` }, share[i] > 0.055 ? `${Math.round(share[i] * 100)}%` : '')));
  }

  /** Take a fresh palette from the picture; locked colours stay. */
  reextract(label = 'Colours from the picture', merge = true) {
    const d = this.doc, img = d.image;
    if (!img) return;
    const keep = d.colors.filter(c => c.locked);
    const found = extract(img, clamp(this.count + keep.length, 2, 24), this.mood, this.size).filter(f => keep.every(c => distance(c.hex, f.hex) > 0.03));
    if (!found.length && !keep.length) return;      // a palette is never empty
    d.change(label, x => {
      x.detach();
      x.replace(found.slice(0, Math.max(0, this.count - keep.length)));
      x.colors = [...keep, ...x.colors];
      if (!x.colors.some(c => c.id === x.selected)) x.selected = x.colors[0]?.id || null;
    }, { merge });
  }

  resample() {
    this.doc.change('Sample size', d => { for (const c of d.colors) if (c.x != null) Object.assign(c, this.sampled(c.x, c.y)); });
  }
  sampled(x, y) { const hex = sampleAt(this.doc.image, x, y, this.size); return { hex, ...hexToHsl(hex), x, y }; }

  imgDown(e) {
    if (e.button) return;
    const d = this.doc, r = this.stage.getBoundingClientRect();
    const at = ev => [clamp((ev.clientX - r.left) / r.width, 0, 0.99999), clamp((ev.clientY - r.top) / r.height, 0, 0.99999)];
    let id = e.target.closest('.mark')?.dataset.id;
    e.preventDefault();
    if (!id) {
      const [x, y] = at(e), s = this.sampled(x, y);
      const c = d.change('Add colour', p => p.add(s.hex, { x, y }));
      if (!c) { toast(t('A palette holds up to {n} colours.', { n: MAX_COLORS }), { kind: 'warn' }); return; }
      id = c.id;
    }
    d.select(id);
    this.imgDrag = true;
    this.showLoupe(e);
    const mv = ev => { const [x, y] = at(ev); d.change('Move sample', p => { const c = p.colors.find(q => q.id === id); if (c) Object.assign(c, this.sampled(x, y)); }, { merge: true }); this.showLoupe(ev); };
    const up = () => { this.imgDrag = false; this.loupe.hidden = true; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  showLoupe(e) {
    const img = this.doc.image, r = this.stage.getBoundingClientRect(), v = this.root.getBoundingClientRect();
    const x = clamp((e.clientX - r.left) / r.width, 0, 0.99999), y = clamp((e.clientY - r.top) / r.height, 0, 0.99999);
    const [cv, label] = this.loupe.children, g = cv.getContext('2d'), px = Math.floor(x * img.w), py = Math.floor(y * img.h);
    if (!img.canvas) { img.canvas = Object.assign(document.createElement('canvas'), { width: img.w, height: img.h }); img.canvas.getContext('2d').putImageData(img.pixels, 0, 0); }
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 99, 99);
    g.drawImage(img.canvas, px - 5, py - 5, 11, 11, 0, 0, 99, 99);
    const b = this.size * 9, o = (99 - b) / 2;
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeRect(o, o, b, b); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.strokeRect(o, o, b, b);
    label.textContent = sampleAt(img, x, y, this.size);
    this.loupe.hidden = false;
    let lx = e.clientX - v.left + 22, ly = e.clientY - v.top - 150;
    if (lx + 116 > v.width) lx = e.clientX - v.left - 134;
    if (ly < 4) ly = e.clientY - v.top + 24;
    this.loupe.style.transform = `translate(${lx + this.root.scrollLeft}px, ${ly + this.root.scrollTop}px)`;
  }

  // ─── Shades ─────────────────────────────────────────────────────────────────

  build_shades() {
    this.rows = el('div.shades');
    this.root.replaceChildren(el('div.cs-pad', el('div.cs-head', el('h2', t('Shades')), el('p', t('Eleven steps from very light to very dark for every colour. The ring marks your colour. Click a step to copy it.'))), this.rows));
  }
  update_shades(selectOnly) {
    if (selectOnly) { for (const n of this.rows.children) n.classList.toggle('on', n.dataset.id === this.doc.selected); return; }
    this.rows.replaceChildren(...this.doc.colors.map(c => {
      const s = scale(c.hex);
      return el(`div.shade-row${c.id === this.doc.selected ? '.on' : ''}`, { dataset: { id: c.id } },
        el('div.shade-name', el('strong', this.doc.label(c)), el('span', c.hex)),
        el('div.shade-steps', ...s.colors.map((hex, i) => el(`button.shade${i === s.at ? '.at' : ''}`, { type: 'button', style: { background: hex, color: inkOn(hex) }, 'aria-label': `${STEPS[i]} ${hex}`,
          onclick: () => { this.doc.select(c.id); this.actions.copy(hex, { add: i !== s.at }); } }, el('b', String(STEPS[i])), el('span', hex.slice(1))))));
    }));
  }

  // ─── Contrast ───────────────────────────────────────────────────────────────

  build_contrast() {
    this.pairBox = el('div.pair');
    this.matrix = el('div.matrix-wrap');
    this.cvd = el('div.cvd');
    this.root.replaceChildren(el('div.cs-pad',
      el('div.cs-head', el('h2', t('Contrast')), el('p', t('Checks whether text is readable, following the web accessibility rules (WCAG 2).'))), this.pairBox,
      el('div.cs-head', el('h2', t('All combinations')), el('p', t('Rows are text colours, columns are backgrounds. Click a field to see it above.'))), this.matrix,
      el('div.cs-head', el('h2', t('Colour vision')), el('p', t('How the palette looks to people who see colours differently.'))), this.cvd));
  }

  update_contrast(selectOnly) {
    const d = this.doc, key = v => (v === '#FFFFFF' || v === '#000000' ? v : null);
    const hexOf = k => key(k) || d.colors.find(c => c.id === k)?.hex;
    if (!this.pair || !hexOf(this.pair[0]) || !hexOf(this.pair[1])) {
      let best = [d.colors[0].id, '#FFFFFF', 0];
      for (const a of d.colors) for (const b of d.colors) { const r = contrast(a.hex, b.hex); if (r > best[2]) best = [a.id, b.id, r]; }
      this.pair = best[2] >= 4.5 ? best.slice(0, 2) : [inkOn(d.colors[0].hex) === '#FFFFFF' ? '#FFFFFF' : '#000000', d.colors[0].id];
    }
    if (selectOnly && this.matrix.firstChild) return;
    const [fk, bk] = this.pair, fg = hexOf(fk), bg = hexOf(bk), r = contrast(fg, bg), fmt = v => (Math.floor(v * 100) / 100).toFixed(2);
    const options = [...d.colors.map((c, i) => [c.id, `${i + 1}. ${d.label(c)} · ${c.hex}`]), ['#FFFFFF', t('White')], ['#000000', t('Black')]];
    const pick = (label, k, i) => el('label.field', el('span.cs-slabel', t(label)), (() => {
      const s = el('select.input', { dataset: { role: i ? 'bg' : 'fg' } }, options.map(([v, l]) => el('option', { value: v, selected: v === k }, l)));
      s.addEventListener('change', () => { this.pair[i] = s.value; this.update_contrast(); });
      return s;
    })());
    const verdict = (label, ok, note) => el(`div.verdict.${ok ? 'ok' : 'bad'}`, el('span', { html: icon(ok ? 'check' : 'close', 16) }), el('div', el('strong', t(label)), el('span', note)));
    const target = 4.5, movable = key(fk) ? (key(bk) ? null : 1) : 0;
    const fixed = r < target && movable != null ? fixContrast(movable ? bg : fg, movable ? fg : bg, target) : null;
    this.pairBox.replaceChildren(
      el('div.pair-show', { style: { background: bg, color: fg } }, el('div.pair-big', t('Large headline')), el('p', t('This is how normal text reads in these two colours. Short lines and good contrast make it easy on the eyes.')), el('span.pair-btn', { style: { background: fg, color: bg } }, t('Button'))),
      el('div.pair-side', el('div.row.pair-picks', pick('Text', fk, 0),
        el('button.icon-btn', { type: 'button', 'data-tip': 'Swap', 'aria-label': t('Swap'), html: icon('swap', 18), onclick: () => { this.pair.reverse(); this.update_contrast(); } }), pick('Background', bk, 1)),
      el('div.ratio', el('strong', `${fmt(r)} : 1`), el('span', t(r >= 7 ? 'Excellent' : r >= 4.5 ? 'Good' : r >= 3 ? 'Large text only' : 'Too low'))),
      verdict('Normal text', r >= 4.5, `AA 4.5 ${r >= 7 ? '· AAA 7' : ''}`), verdict('Large text (from 24 px)', r >= 3, `AA 3 ${r >= 4.5 ? '· AAA 4.5' : ''}`), verdict('Icons and borders', r >= 3, 'AA 3'),
      fixed ? el('button.btn.fix', { type: 'button', onclick: () => d.change('Fix contrast', x => x.setColor(movable ? bk : fk, { hex: fixed })) }, el('i.dot', { style: { background: fixed } }), t('Change to {hex} to pass', { hex: fixed })) : null));
    const cols = [...d.colors.map(c => [c.id, c.hex]), ['#FFFFFF', '#FFFFFF'], ['#000000', '#000000']];
    this.matrix.replaceChildren(el('table.matrix', el('thead', el('tr', el('th'), ...cols.map(([, h]) => el('th', el('i.dot', { style: { background: h } }), h.slice(1))))),
      el('tbody', ...cols.map(([a, ah]) => el('tr', el('th', el('i.dot', { style: { background: ah } }), ah.slice(1)), ...cols.map(([b, bh]) => {
        if (a === b) return el('td.same');
        const v = contrast(ah, bh), lv = level(v);
        return el('td', el(`button.${lv === 'fail' ? 'low' : 'pass'}${a === fk && b === bk ? '.on' : ''}`, { type: 'button', style: { background: bh, color: ah }, 'aria-label': `${ah} / ${bh}: ${fmt(v)}`, onclick: () => { this.pair = [a, b]; this.update_contrast(); this.root.scrollTo({ top: 0, behavior: 'smooth' }); } }, el('b', fmt(v)), el('span', lv === 'fail' ? '–' : lv === 'AA18' ? 'AA 24 px' : lv)));
      }))))));
    const kinds = [['none', 'Full colour vision'], ['protan', 'Red-blind (protanopia)'], ['deutan', 'Green-blind (deuteranopia)'], ['tritan', 'Blue-blind (tritanopia)'], ['achroma', 'No colour (achromatopsia)']];
    this.cvd.replaceChildren(...kinds.map(([k, label]) => {
      const sim = d.colors.map(c => simulate(c.hex, k)), clash = [];
      sim.forEach((a, i) => sim.forEach((b, j) => { if (j > i && distance(a, b) < 0.045 && distance(d.colors[i].hex, d.colors[j].hex) >= 0.045) clash.push(`${i + 1} + ${j + 1}`); }));
      return el('div.cvd-row', el('div.cvd-label', el('strong', t(label)), clash.length ? el('span.warn', el('i', { html: icon('warn', 14) }), t('Hard to tell apart: {list}', { list: clash.slice(0, 4).join(', ') + (clash.length > 4 ? ' …' : '') })) : k === 'none' ? null : el('span', t('All colours stay distinct'))),
        el('div.cvd-sw', ...sim.map((h, i) => el('div', { style: { background: h, color: inkOn(h) } }, String(i + 1)))));
    }));
  }

  // ─── Gradient ───────────────────────────────────────────────────────────────

  build_gradient() {
    const set = (label, fn) => v => this.doc.change(label, d => { d.gradient = { ...d.gradient, ...fn(v) }; }, { merge: true });
    this.gShow = el('div.grad-show');
    this.gAngle = liveSlider('Angle', 0, 360, 5, set('Gradient angle', v => ({ angle: v })), v => `${v}°`, 'gangle');
    this.gType = el('div'); this.gSmooth = el('input', { type: 'checkbox' });
    this.gSmooth.addEventListener('change', () => set('Smooth gradient', v => ({ smooth: v }))(this.gSmooth.checked));
    this.gSet = set;
    this.gCode = el('code.grad-code');
    this.root.replaceChildren(el('div.cs-pad.grad', this.gShow, el('div.grad-ctl', el('div.field', el('span.cs-slabel', t('Type')), this.gType), this.gAngle,
      el('label.check', this.gSmooth, el('span', t('Smooth blending without grey middle')))),
    el('div.grad-out', this.gCode, el('button.btn', { type: 'button', onclick: () => this.actions.copy(`background: ${gradientCSS(this.doc.gradient, this.doc.hexes)};`, { quiet: true }) }, el('span', { html: icon('copy', 15) }), t('Copy CSS')),
      el('button.btn', { type: 'button', onclick: () => this.actions.gradientImage() }, el('span', { html: icon('image', 15) }), t('Save as picture…')))));
  }
  update_gradient() {
    const g = this.doc.gradient, css = gradientCSS(g, this.doc.hexes);
    this.gShow.style.background = css;
    this.gType.replaceChildren(segmented([['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']], g.type, this.gSet('Gradient type', v => ({ type: v }))));
    this.gAngle.set(g.angle); this.gAngle.classList.toggle('off', g.type === 'radial');
    this.gSmooth.checked = g.smooth;
    this.gCode.textContent = `background: ${css};`;
  }

  // ─── Preview ────────────────────────────────────────────────────────────────

  /** Who plays which part in the examples: background, text, main and accent colours. */
  roles() {
    const hexes = this.doc.hexes, by = hexes.map(h => ({ h, ...hexToOklch(h) }));
    const dark = this.dark, sorted = [...by].sort((a, b) => b.L - a.L);
    const edge = dark ? sorted.at(-1) : sorted[0], tint = [...by].sort((a, b) => b.C - a.C)[0];
    const bg = dark ? (edge.L < 0.3 ? edge.h : oklchToHex({ L: 0.19, C: Math.min(tint.C, 0.025), H: tint.H })) : (edge.L > 0.93 && edge.C < 0.05 ? edge.h : oklchToHex({ L: 0.975, C: Math.min(tint.C, 0.012), H: tint.H }));
    const far = dark ? sorted[0] : sorted.at(-1);
    const text = contrast(far.h, bg) >= 8 ? far.h : oklchToHex({ L: dark ? 0.95 : 0.24, C: Math.min(tint.C, 0.03), H: tint.H });
    let rest = by.filter(c => c.h !== bg && c.h !== text && contrast(c.h, bg) > 1.35).sort((a, b) => b.C - a.C).map(c => c.h);
    if (!rest.length) rest = [tint.h];
    const at = i => rest[(i + this.turn) % rest.length];
    return { bg, text, a: at(0), b: at(1), c: at(2), d: at(3), card: mix(bg, dark ? '#FFFFFF' : text, dark ? 0.07 : 0.04), line: mix(bg, text, 0.16), soft: mix(text, bg, 0.3) };
  }

  build_preview() {
    this.pvSeg = el('div', segmented([['light', 'Light'], ['dark', 'Dark']], this.dark ? 'dark' : 'light', v => { this.dark = v === 'dark'; this.update_preview(); }));
    this.pv = el('div.pv');
    this.root.replaceChildren(el('div.cs-pad', el('div.cs-head.row', el('div.grow', el('h2', t('Preview')), el('p', t('Your palette on typical designs.'))), this.pvSeg,
      el('button.btn', { type: 'button', id: 'pvTurn', onclick: () => { this.turn++; this.update_preview(); } }, el('span', { html: icon('rotateRight', 15) }), t('Swap roles'))), this.pv));
  }
  update_preview(selectOnly) {
    if (selectOnly === true && this.pv.firstChild) return;
    const r = this.roles(), v = {};
    for (const [k, h] of Object.entries(r)) { v[`--p-${k}`] = h; v[`--p-on-${k}`] = inkOn(h); }
    for (const [k, x] of Object.entries(v)) this.pv.style.setProperty(k, x);
    if (this.pv.firstChild) { this.fillChart(r); return; }
    const x = (s, ...c) => el(s, ...c), T = t;
    this.pv.replaceChildren(
      x('section.pv-site', x('header', x('i.pv-logo'), x('b', 'Lumen'), x('span', T('Products')), x('span', T('Prices')), x('span', T('About us')), x('em', T('Sign in'))),
        x('div.pv-hero', x('div', x('h3', T('Bring your ideas to light')), x('p', T('Lamps made by hand from paper, wood and a little patience.')), x('div.row', x('span.pv-btn', T('Shop now')), x('span.pv-ghost', T('Learn more')))), x('div.pv-art', x('i'), x('i'), x('i'))),
        x('div.pv-tiles', ...['a', 'b', 'c'].map(k => x(`div.t-${k}`, x('i'), x('b', T({ a: 'Paper', b: 'Wood', c: 'Glass' }[k])), x('span', T('from {price}', { price: { a: '39 €', b: '89 €', c: '120 €' }[k] })))))),
      x('section.pv-phone', x('div.pv-screen', x('small', T('Good morning')), x('h4', T('Today')), x('div.pv-ring', x('b', '72%')), ...[['a', 'Walk'], ['b', 'Water the plants'], ['c', 'Call grandma']].map(([k, s]) => x(`div.pv-task.t-${k}`, x('i'), x('span', T(s)))), x('div.pv-nav', x('i.on'), x('i'), x('i'), x('i')))),
      x('section.pv-poster', x('i.p1'), x('i.p2'), x('i.p3'), x('div', x('small', T('Open air')), x('h3', T('Summer festival')), x('span', '12 – 14 · 07'))),
      x('section.pv-chart', x('b', T('Visitors')), x('div.pv-bars'), x('div.pv-legend')),
      x('section.pv-cardb', x('div.front', x('i.pv-logo'), x('b', 'Lumen')), x('div.back', x('b', 'Alex Morgan'), x('span', T('Design')), x('small', 'alex@example.com'))),
      x('section.pv-pattern'));
    this.fillChart(r);
  }
  fillChart(r) {
    const hs = [[42, 30, 18], [55, 38, 22], [48, 44, 30], [70, 40, 35], [82, 56, 38], [76, 62, 50]];
    this.pv.querySelector('.pv-bars').replaceChildren(...hs.map(g => el('div', ...g.map((h, i) => el('i', { style: { height: `${h}%`, background: [r.a, r.b, r.c][i] } })))));
    this.pv.querySelector('.pv-legend').replaceChildren(...['2024', '2025', '2026'].map((y, i) => el('span', el('i', { style: { background: [r.a, r.b, r.c][i] } }), y)));
    const cs = this.doc.hexes, shapes = ['', '.r1', '.r2', '.r3', '.r4', '.round'];
    this.pv.querySelector('.pv-pattern').replaceChildren(...Array.from({ length: 48 }, (_, i) => el(`i${shapes[(i * 7 + (i >> 3) * 3) % 6]}`, { style: { background: cs[(i * 5 + (i >> 2)) % cs.length] } })));
  }
}
