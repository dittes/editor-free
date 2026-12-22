// inspector.js
// Right-hand panel: colour wheel, swatches and palettes, and the layer stack.

import { state, on, prefs, setColor, swapColors } from './store.js';
import { el, selectEl, slider, showMenu, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { BLENDS } from './doc.js';
import { hexToRgb, rgbToHex, rgbToHsv, hsvToRgb, makeCanvas } from './canvas.js';
import { extractPalette } from './pixels.js';

const PALETTES = [
  ['Basics', '#ffffff #d1d5db #6b7280 #1f2937 #000000 #7f1d1d #dc2626 #f97316 #facc15 #65a30d #15803d #0d9488 #0ea5e9 #1d4ed8 #6d28d9 #db2777'],
  ['Skin and hair', '#fff1e6 #fde0c8 #f5c9a4 #e6ac82 #cf8f63 #b0704a #8a5236 #643a28 #432619 #f2a6a0 #c65f5a #f5e0a3 #c99a4b #7a4a24 #3b2417 #1c1310'],
  ['Landscape', '#eaf4fb #bfe0f2 #7fb8dc #3f7fb0 #1f4a70 #f7e7b4 #e8c26a #c78b3a #dbe8a6 #9cbf5a #5f8f3a #33602d #1b3a24 #a58b6f #6f5a48 #3e342c'],
  ['Pastel', '#fff7f0 #ffe3e0 #ffc9d2 #f7b7e2 #dcc2ff #c1ccff #bfe4ff #bff3ee #c9f5cf #e8f8b8 #fff3ad #ffdcae #e8d5c4 #cfd3dc #a9b0c0 #7d8597'],
  ['Comic', '#ffffff #111111 #e4002b #ff6a13 #ffd100 #78be20 #009a44 #00b5e2 #0057b8 #5f259f #e10098 #ffcba4 #c68642 #8d5524 #9ea2a2 #53565a'],
];

export class Inspector {
  constructor(root, viewer, actions) {
    Object.assign(this, { root, viewer, actions, doc: null, thumbs: new WeakMap() });
    this.colorSec = el('div.insp-sec.color-sec');
    this.layerSec = el('div.insp-sec.layer-sec');
    root.replaceChildren(this.colorSec, this.layerSec);
    this.buildColor();
    this.buildLayers();
    on('color', () => this.syncColor());
    on('recentColors', () => this.renderSwatches());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (!e.detail?.guides) this.renderLayers(); };
    doc?.addEventListener('change', this.onChange);
    if (doc) this.renderLayers();
  }

  // ─── Colour ───────────────────────────────────────────────────────────────

  buildColor() {
    const wheel = this.wheel = el('canvas.wheel', { width: 440, height: 440, tabindex: 0, role: 'img', 'aria-label': t('Colour wheel') });
    this.hsv = rgbToHsv(...hexToRgb(state.color));
    let part = null;
    const at = e => {
      const r = wheel.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
      if (!part) { const d = Math.hypot(x, y); part = d > 0.78 && d < 1.06 ? 'hue' : Math.abs(x) < 0.58 && Math.abs(y) < 0.58 ? 'sv' : null; }
      if (part === 'hue') this.hsv[0] = (Math.atan2(y, x) * 180 / Math.PI + 450) % 360;
      if (part === 'sv') { this.hsv[1] = Math.max(0, Math.min(1, (x + 0.53) / 1.06)); this.hsv[2] = Math.max(0, Math.min(1, 1 - (y + 0.53) / 1.06)); }
      if (part) { this.own = true; setColor(rgbToHex(...hsvToRgb(...this.hsv))); this.own = false; this.drawWheel(); }
    };
    wheel.addEventListener('pointerdown', e => { part = null; wheel.setPointerCapture(e.pointerId); at(e); });
    wheel.addEventListener('pointermove', e => { if (part && e.buttons) at(e); });
    this.cur = el('button.cc-main', { 'data-tip': 'Current colour', 'aria-label': t('Current colour') });
    this.sec = el('button.cc-second', { 'data-tip': 'Second colour: click to swap', 'data-key': 'X', 'aria-label': t('Second colour: click to swap'), onclick: swapColors });
    this.hex = el('input.input.hex', { type: 'text', maxlength: 7, spellcheck: 'false', autocomplete: 'off', 'aria-label': t('Hex colour') });
    const commit = () => { let v = this.hex.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{3}$/i.test(v)) v = `#${[...v.slice(1)].map(c => c + c).join('')}`; if (/^#[0-9a-f]{6}$/i.test(v)) setColor(v); else this.hex.value = state.color; };
    this.hex.addEventListener('change', commit);
    this.hex.addEventListener('keydown', e => { if (e.key === 'Enter') { commit(); this.hex.blur(); } });
    this.swatches = el('div.pal');
    this.recent = el('div.pal.recent-colors');
    this.palName = prefs('palette') || 'Basics';
    this.palSel = selectEl([...PALETTES.map(p => [p[0], p[0]]), ['mine', 'My palette']], this.palName, v => { this.palName = v; prefs('palette', v); this.renderSwatches(); });
    this.colorSec.replaceChildren(el('h3', t('Colour')), wheel,
      el('div.cc-row', el('div.cc', this.sec, this.cur), this.hex, el('button.icon-btn', { 'data-tip': 'Pick a colour from the drawing', 'data-key': 'I', 'aria-label': t('Pick a colour from the drawing'), html: icon('eyedropper', 17), onclick: () => this.actions.setTool('picker') })),
      el('div.prop-label', t('Recent colours')), this.recent,
      el('div.pal-head', this.palSel, el('button.icon-btn.sm', { 'data-tip': 'Palette options', 'aria-label': t('Palette options'), 'data-menu-trigger': '', html: icon('more', 16), onclick: e => this.palMenu(e.currentTarget) })), this.swatches);
    this.drawWheel(); this.syncColor(); this.renderSwatches();
  }

  drawWheel() {
    const c = this.wheel, x = c.getContext('2d'), R = c.width / 2, [h, s, v] = this.hsv;
    x.clearRect(0, 0, c.width, c.height);
    const g = x.createConicGradient(-Math.PI / 2, R, R);
    for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `hsl(${i * 30} 100% 50%)`);
    x.lineWidth = R * 0.13; x.strokeStyle = g;
    x.beginPath(); x.arc(R, R, R * 0.92, 0, 7); x.stroke();
    const a = R * 0.47, w = R * 1.06;
    x.fillStyle = `hsl(${h} 100% 50%)`; x.fillRect(a, a, w, w);
    const gs = x.createLinearGradient(a, 0, a + w, 0); gs.addColorStop(0, '#fff'); gs.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gs; x.fillRect(a, a, w, w);
    const gv = x.createLinearGradient(0, a, 0, a + w); gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(1, '#000'); x.fillStyle = gv; x.fillRect(a, a, w, w);
    const ring = (px, py, fill) => { x.beginPath(); x.arc(px, py, R * 0.055, 0, 7); x.fillStyle = fill; x.fill(); x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke(); x.lineWidth = 2; x.strokeStyle = 'rgba(0,0,0,.55)'; x.stroke(); };
    const t0 = (h - 90) * Math.PI / 180;
    ring(R + Math.cos(t0) * R * 0.92, R + Math.sin(t0) * R * 0.92, `hsl(${h} 100% 50%)`);
    ring(a + s * w, a + (1 - v) * w, state.color);
  }

  syncColor() {
    if (!this.own) { const n = rgbToHsv(...hexToRgb(state.color)); if (n[1] === 0 || n[2] === 0) n[0] = this.hsv[0]; if (n[2] === 0) n[1] = this.hsv[1]; this.hsv = n; this.drawWheel(); }
    this.cur.style.background = state.color;
    this.sec.style.background = state.color2;
    if (document.activeElement !== this.hex) this.hex.value = state.color;
    this.colorSec.querySelectorAll('.pal .ps').forEach(n => n.classList.toggle('on', n.dataset.c === state.color));
  }

  renderSwatches() {
    const mine = prefs('myPalette') || [];
    const list = this.palName === 'mine' ? mine : (PALETTES.find(p => p[0] === this.palName) || PALETTES[0])[1].split(' ');
    const sw = c => el(`button.ps${c === state.color ? '.on' : ''}`, { type: 'button', 'aria-label': c, dataset: { c }, style: { background: c }, onclick: () => setColor(c) });
    const cells = list.map(sw);
    if (this.palName === 'mine') {
      cells.forEach((n, i) => n.addEventListener('contextmenu', e => { e.preventDefault(); showMenu([{ label: 'Remove colour', icon: 'trash', action: () => { mine.splice(i, 1); prefs('myPalette', mine); this.renderSwatches(); } }], e.clientX, e.clientY); }));
      cells.push(el('button.ps.add', { type: 'button', 'data-tip': 'Add the current colour', 'aria-label': t('Add the current colour'), html: icon('plus', 12), onclick: () => this.addToPalette([state.color]) }));
    }
    this.swatches.replaceChildren(...cells);
    this.recent.replaceChildren(...(state.recentColors.length ? state.recentColors.map(sw) : [el('span.muted.small', t('Colours you paint with appear here.'))]));
  }

  addToPalette(colors, replace = false) {
    const mine = [...new Set([...(replace ? [] : prefs('myPalette') || []), ...colors])].slice(0, 64);
    prefs('myPalette', mine);
    this.palName = 'mine'; prefs('palette', 'mine'); this.palSel.value = 'mine';
    this.renderSwatches();
  }

  palMenu(btn) {
    const r = btn.getBoundingClientRect();
    showMenu([
      { label: 'Add the current colour to my palette', icon: 'plus', action: () => this.addToPalette([state.color]) },
      { label: 'Make a palette from this drawing', icon: 'palette', disabled: !this.doc, action: () => this.paletteFrom(this.doc.composite) },
      { label: 'Make a palette from a picture…', icon: 'image', action: () => this.actions.palettePicture() },
      '-',
      { label: 'Clear my palette', icon: 'trash', disabled: !(prefs('myPalette') || []).length, action: () => this.addToPalette([], true) },
    ], r.right, r.bottom + 4, { align: 'right' });
  }
  paletteFrom(canvas) {
    const list = extractPalette(canvas, 16);
    if (!list.length) { toast(t('There are no colours to collect yet.'), { kind: 'warn' }); return; }
    this.addToPalette(list, true);
    toast(t('{n} colours collected in "My palette".', { n: list.length }), { kind: 'success' });
  }

  // ─── Layers ───────────────────────────────────────────────────────────────

  buildLayers() {
    const A = this.actions, btn = (ic, tip, key, fn, id) => el('button.icon-btn', { 'data-tip': tip, 'data-key': key, 'aria-label': t(tip), dataset: { id }, html: icon(ic, 17), onclick: fn });
    this.blend = selectEl(BLENDS.map(b => [b[0], b[1]]), 'source-over', v => this.set('Blend mode', l => { l.blend = v; }));
    this.blend.setAttribute('aria-label', t('Blend mode'));
    this.opacity = slider(0, 100, 1, 100, v => this.set('Layer opacity', l => { l.opacity = v / 100; }, true), v => `${v} %`);
    this.opacity.firstChild.setAttribute('aria-label', t('Layer opacity'));
    const tog = (key, ic, tip) => { const b = el('button.tog', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: () => this.set(tip, l => { l[key] = !l[key]; }) }); b.key = key; return b; };
    this.togs = [tog('clip', 'clip', 'Clip to the layer below'), tog('alphaLock', 'alphaLock', 'Lock transparency'), tog('locked', 'lock', 'Lock layer')];
    this.list = el('div.layer-list', { role: 'listbox', 'aria-label': t('Layers') });
    this.bg = el('div.layer-row.bg-row');
    this.count = el('span.muted.small');
    this.layerSec.replaceChildren(
      el('div.layer-head', el('h3', t('Layers')), this.count),
      el('div.layer-ctl', this.blend, el('div.tog-group', ...this.togs)), this.opacity,
      this.list, this.bg,
      el('div.layer-btns', btn('plus', 'New layer', 'Mod+Shift+N', () => A.addLayer(), 'add'), btn('image', 'Picture as new layer…', null, () => A.placePicture(), 'picture'), btn('duplicate', 'Duplicate layer', 'Mod+J', () => A.duplicateLayer(), 'dup'), btn('mergeDown', 'Merge down', 'Mod+Shift+E', () => A.mergeDown(), 'merge'), el('div.grow'), btn('trash', 'Delete layer', null, () => A.deleteLayer(), 'del')));
  }

  set(label, fn, merge = false) { const d = this.doc, l = d?.active; if (l) { this.dragging = merge; d.change(label, () => fn(l), { merge }); this.dragging = false; } }

  renderLayers() {
    const doc = this.doc, l = doc.active;
    if (!l) return;
    this.blend.value = l.blend;
    if (!this.dragging) { const i = this.opacity.firstChild; i.value = Math.round(l.opacity * 100); this.opacity.lastChild.textContent = `${i.value} %`; }
    for (const b of this.togs) { b.setAttribute('aria-pressed', String(l[b.key])); if (b.key === 'clip') b.disabled = doc.layers.indexOf(l) === 0; }
    this.count.textContent = String(doc.layers.length);
    this.layerSec.querySelector('[data-id=merge]').disabled = doc.layers.indexOf(l) === 0;
    this.layerSec.querySelector('[data-id=del]').disabled = doc.layers.length < 2;
    if (!this.renaming) this.list.replaceChildren(...[...doc.layers].reverse().map(x => this.row(x)));
    this.renderBg();
    clearTimeout(this.thumbTimer);
    this.thumbTimer = setTimeout(() => this.renderThumbs(), 160);
  }

  row(l) {
    const doc = this.doc, on_ = l.id === doc.activeId;
    let th = this.thumbs.get(l);
    if (!th) { th = makeCanvas(76, 76); th.className = 'layer-thumb'; th.version = -1; this.thumbs.set(l, th); }
    const mode = l.blend !== 'source-over' ? t(BLENDS.find(b => b[0] === l.blend)?.[1] || '') : '', info = [mode, l.opacity < 1 ? `${Math.round(l.opacity * 100)} %` : ''].filter(Boolean).join(' · ');
    const eye = el('button.icon-btn.xs', { 'data-tip': l.visible ? 'Hide layer' : 'Show layer', 'aria-label': t(l.visible ? 'Hide layer' : 'Show layer'), html: icon(l.visible ? 'eye' : 'eyeOff', 15), onclick: e => { e.stopPropagation(); if (e.altKey) this.actions.solo(l); else doc.change(l.visible ? 'Hide layer' : 'Show layer', () => { l.visible = !l.visible; }); } });
    const name = el('span.layer-name', l.name);
    const node = el(`div.layer-row${on_ ? '.on' : ''}${l.visible ? '' : '.off'}${l.clip ? '.clipped' : ''}`, { role: 'option', 'aria-selected': String(on_), dataset: { layer: l.id } }, eye, l.clip ? el('span.clip-mark', { html: icon('clip', 13) }) : null, th, el('div.layer-text', name, info ? el('span.layer-info', info) : null),
      l.locked ? el('span.layer-flag', { html: icon('lock', 13) }) : null, l.alphaLock ? el('span.layer-flag', { html: icon('alphaLock', 13) }) : null, el('span.layer-grip', { html: icon('drag', 15) }));
    node.addEventListener('dblclick', () => this.rename(l, name));
    node.addEventListener('contextmenu', e => { e.preventDefault(); this.pick(l); this.actions.layerMenu(e.clientX, e.clientY); });
    node.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('button, input')) return;
      const grip = e.target.closest('.layer-grip');
      if (e.pointerType === 'touch' && !grip) { node.addEventListener('click', () => this.pick(l), { once: true }); return; }
      this.drag(e, l, node);
    });
    return node;
  }

  pick(l) { const d = this.doc; if (d.activeId === l.id) return; this.viewer.applyTransform(); d.activeId = l.id; d.emitChange({ select: true }); }

  /** Press and move to reorder; a plain press selects. */
  drag(e, l, node) {
    e.preventDefault();
    const y0 = e.clientY, rows = [...this.list.children], from = rows.indexOf(node), h = node.offsetHeight + 2;
    let to = from, moved = false;
    const mv = ev => {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) < 5) return;
      moved = true;
      node.classList.add('dragging');
      node.style.transform = `translateY(${dy}px)`;
      to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      rows.forEach((r, i) => { if (r !== node) r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : ''; });
    };
    const up = ev => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) { this.pick(l); return; }
      if (to === from || ev.type === 'pointercancel') { this.renderLayers(); return; }
      const d = this.doc, n = d.layers.length;
      this.viewer.applyTransform();
      d.change('Move layer', () => { d.layers.splice(n - 1 - from, 1); d.layers.splice(n - 1 - to, 0, l); d.activeId = l.id; if (d.layers[0].clip) d.layers[0].clip = false; });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  rename(l = this.doc.active, name = this.list.querySelector('.layer-row.on .layer-name')) {
    const input = el('input.input.layer-input', { type: 'text', value: l.name, maxlength: 80 });
    this.renaming = true;
    name.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const end = ok => { if (done) return; done = true; this.renaming = false; const v = input.value.trim(); if (ok && v && v !== l.name) this.doc.change('Rename layer', () => { l.name = v; }); else this.renderLayers(); };
    input.addEventListener('blur', () => end(true));
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
  }

  renderBg() {
    const d = this.doc;
    if (!this.bgInput) {
      this.bgInput = el('input.sw-bg', { type: 'color', 'aria-label': t('Background colour') });
      this.bgInput.addEventListener('input', () => this.doc.change('Background colour', x => { x.bg = this.bgInput.value; }, { merge: true }));
      this.bgEye = el('button.icon-btn.xs', { onclick: () => this.doc.change('Background', x => { x.bg = x.bg ? null : this.lastBg || '#ffffff'; }) });
      this.bgText = el('span.layer-info');
      this.bg.replaceChildren(this.bgEye, this.bgInput, el('div.layer-text', el('span.layer-name', t('Background')), this.bgText));
    }
    if (d.bg) { this.lastBg = d.bg; this.bgInput.value = d.bg; }
    this.bg.classList.toggle('off', !d.bg);
    this.bgEye.innerHTML = icon(d.bg ? 'eye' : 'eyeOff', 15);
    this.bgEye.dataset.tip = d.bg ? 'Make the background transparent' : 'Show the background';
    this.bgText.textContent = d.bg ? d.bg : t('Transparent');
  }

  renderThumbs() {
    const d = this.doc;
    if (!d) return;
    for (const l of d.layers) {
      const th = this.thumbs.get(l);
      if (!th || (th.version === l.version && th.src === l.canvas)) continue;
      th.version = l.version; th.src = l.canvas;
      const x = th.getContext('2d'), s = Math.min(76 / d.w, 76 / d.h);
      x.clearRect(0, 0, 76, 76);
      x.imageSmoothingQuality = 'medium';
      x.drawImage(l.canvas, (76 - d.w * s) / 2, (76 - d.h * s) / 2, d.w * s, d.h * s);
    }
  }
}
