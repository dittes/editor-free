// sidebar.js
// Left panel: brushes with live previews, brush settings, drawing guides and symmetry, reference picture.
// Also the slim size and opacity sliders at the edge of the canvas.

import { state, on, emit, setTool, prefs, setColor, PAINT_TOOLS } from './store.js';
import { el, segmented, selectEl, checkboxEl, slider, pickFiles, toast, promptDialog, showMenu, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { CATEGORIES, listFor, customFor, pickBrush, setBrush, resetBrush, addCustom, removeCustom, sizeFromPos, posFromSize, MAX_SIZE } from './brushes.js';
import { Stroke, previewDoc, tipFromPicture, registerCustomTip } from './engine.js';
import { BLENDS } from './doc.js';
import { makeCanvas, rgbToHex } from './canvas.js';
import { pictureCanvas } from './formats.js';

const TABS = [['brushes', 'brush', 'Brushes'], ['settings', 'sliders', 'Brush settings'], ['guides', 'ruler', 'Guides and symmetry'], ['reference', 'image', 'Reference picture']];
export const TOOL_NAMES = { brush: 'Brush', eraser: 'Eraser', smudge: 'Smudge' };

/** The painting tool whose brush the panels show. */
export const paintTool = () => (PAINT_TOOLS.includes(state.tool) ? state.tool : 'brush');

const previews = new Map();
function drawPreview(b, w, h, color) {
  const key = `${b.id}|${w}|${color}`;
  if (previews.has(key)) return previews.get(key);
  const k = Math.min(3, devicePixelRatio || 1), W = Math.round(w * k), H = Math.round(h * k), c = makeCanvas(W, H);
  const doc = previewDoc(W, H), size = Math.min(b.size, b.cat === 'Texture' ? 30 : 22) * k;
  const brush = { ...b, size: b.engine === 'pixel' ? Math.round(3 * k) : size, engine: b.engine === 'mix' ? 'stamp' : b.engine, smoothing: 0, blend: null, opacity: Math.max(b.opacity, 0.6), scatter: b.scatter ? Math.min(b.scatter, 0.6) : 0 };
  const s = new Stroke(doc, null, brush, { color, seed: 4 });
  const n = 44, m = H * 0.36 + 4;
  for (let i = 0; i <= n; i++) { const u = i / n; s.add({ x: m + (W - 2 * m) * u, y: H / 2 - Math.sin(u * Math.PI * 2) * H * 0.2, p: 0.12 + 0.88 * Math.sin(u * Math.PI) ** 0.8, t: i * 8 }); }
  s.end(); s.flush();
  s.draw(c.getContext('2d'), { x: 0, y: 0, w: W, h: H });
  previews.set(key, c);
  return c;
}

export class Sidebar {
  constructor({ rail, panel, viewer }) {
    Object.assign(this, { rail, panel, viewer, doc: null, panes: {}, tab: prefs('sideTab') || 'brushes' });
    rail.replaceChildren(...TABS.map(([id, ic, label]) => {
      const b = el('button.rail-btn', { 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id));
      return b;
    }));
    for (const [id, , label] of TABS) this.panes[id] = el('div.side-pane', el('div.side-head', el('span', t(label)), el('div.grow')), el(`div.side-view.${id}-view`));
    panel.replaceChildren(...Object.values(this.panes));
    this.view = id => this.panes[id].querySelector('.side-view');
    this.panes.brushes.querySelector('.side-head').append(el('button.icon-btn.sm', { 'data-tip': 'More', 'aria-label': t('More'), 'data-menu-trigger': '', html: icon('more', 16), onclick: e => this.brushMenu(e.currentTarget) }));
    this.buildReference();
    on('brush', d => { if (d.picked) { this.renderBrushes(); this.renderSettings(); } else if (!this.editing) this.renderSettings(); });
    on('tool', () => { if (PAINT_TOOLS.includes(state.tool)) { this.renderBrushes(); this.renderSettings(); } });
    on('theme', () => { previews.clear(); this.renderBrushes(); });
    if (prefs('sidebar') === false) document.body.classList.add('side-collapsed');
    this.show(prefs('sidebar') === false ? null : this.tab, true);
  }

  setDoc(doc) {
    this.doc = doc;
    this.renderBrushes(); this.renderSettings(); this.renderGuides();
  }

  show(tab, initial = false) {
    const collapsed = !tab;
    document.body.classList.toggle('side-collapsed', collapsed);
    if (!initial) prefs('sidebar', !collapsed);
    if (tab) { this.tab = tab; prefs('sideTab', tab); }
    for (const b of this.rail.children) b.classList.toggle('on', !collapsed && b.dataset.tab === this.tab);
    for (const [id, pane] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (!initial) emit('layout');
  }

  // ─── Brushes ──────────────────────────────────────────────────────────────

  renderBrushes() {
    if (!this.doc) return;
    const tool = paintTool(), cur = state.brushes[tool], view = this.view('brushes'), top = view.scrollTop;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
    const card = b => {
      const pic = el('div.br-pic'), node = el('button.br-card', { type: 'button', 'aria-pressed': String(b.id === cur.id), dataset: { brush: b.id }, onclick: () => pickBrush(tool, b.id) }, el('span.br-name', b.custom ? b.name : t(b.name)), pic);
      if (b.custom) node.append(el('span.br-del', { role: 'button', 'data-tip': 'Delete brush', html: icon('trash', 13), onclick: async e => { e.stopPropagation(); if (await confirmDialog('Delete brush', t('Delete the brush "{name}"?', { name: b.name }), { ok: 'Delete', danger: true })) removeCustom(b.id); } }));
      this.queue.push(() => pic.replaceChildren(this.copy(drawPreview(b, 190, 34, color))));
      return node;
    };
    this.queue = [];
    const groups = tool === 'brush' ? CATEGORIES.map(c => [c, listFor(tool).filter(b => b.cat === c)]) : [[null, listFor(tool)]];
    const mine = customFor(tool);
    if (mine.length) groups.push(['My brushes', mine]);
    view.replaceChildren(
      el('div.br-tools', segmented(Object.entries(TOOL_NAMES), tool, v => setTool(v))),
      ...groups.flatMap(([title, list]) => [title ? el('h3.br-h', t(title)) : null, ...list.map(card)]).filter(Boolean));
    view.scrollTop = top;
    const queue = this.queue, run = () => { const end = performance.now() + 10; while (queue.length && performance.now() < end) queue.shift()(); if (queue.length && queue === this.queue) setTimeout(run, 0); };
    run();
  }
  copy(src) { const c = makeCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }

  brushMenu(btn) {
    const r = btn.getBoundingClientRect(), tool = paintTool();
    showMenu([
      { label: 'Save as new brush…', icon: 'plus', action: () => this.saveBrush() },
      { label: 'New brush from picture…', icon: 'image', action: () => this.brushFromPicture() },
      { label: 'Reset this brush', icon: 'undo', action: () => resetBrush(tool) },
    ], r.right, r.bottom + 4, { align: 'right' });
  }

  async saveBrush() {
    const tool = paintTool(), b = state.brushes[tool];
    const name = await promptDialog('Save as new brush', 'Name', t('{name} copy', { name: b.custom ? b.name : t(b.name) }));
    if (name?.trim()) { addCustom(tool, name.trim()); this.show('brushes'); toast(t('Brush saved under "My brushes".'), { kind: 'success' }); }
  }

  async brushFromPicture() {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return null;
    try {
      const tip = tipFromPicture(await pictureCanvas(f)), tipUrl = tip.toDataURL('image/png'), tipId = `t${Date.now().toString(36)}`;
      await registerCustomTip(tipId, tipUrl);
      setTool('brush');
      const b = addCustom('brush', f.name.replace(/\.\w+$/, '').slice(0, 40), { engine: 'stamp', tip: 'custom', tipId, tipUrl, size: 80, spacing: 0.25, opacity: 1, flow: 1, roundness: 1, angle: 0, angleMode: 'fixed', pSize: 0.3, pOpacity: 0, grain: null, wetEdge: 0, blend: null, scatter: 0, sizeJitter: 0, colorJitter: 0, smoothing: 0.1 });
      this.show('brushes');
      toast(t('Brush created. The dark parts of the picture paint, white parts stay empty.'), { kind: 'success', timeout: 5000 });
      return b;
    } catch (err) { console.warn(err); toast(t('This picture could not be read.'), { kind: 'error' }); return null; }
  }

  // ─── Brush settings ───────────────────────────────────────────────────────

  renderSettings() {
    if (!this.doc) return;
    const tool = paintTool(), b = state.brushes[tool], view = this.view('settings'), top = view.scrollTop;
    const set = patch => { this.editing = true; try { setBrush(tool, patch); } finally { this.editing = false; } };
    const pct = v => `${Math.round(v * 100)} %`;
    const S = (label, key, { min = 0, max = 1, step = 0.01, fmt = pct, def = 0 } = {}) => el('div.prop', el('span.prop-label', t(label)), slider(min, max, step, b[key] ?? def, v => set({ [key]: v }), fmt));
    const sec = (title, ...kids) => { const k = kids.filter(Boolean); return k.length ? el('div.insp-sec', el('h3', t(title)), ...k) : null; };
    const stamp = b.engine === 'stamp', mix = b.engine === 'mix', pixel = b.engine === 'pixel';
    const size = slider(0, 1, 0.001, posFromSize(b.size), v => { set({ size: sizeFromPos(v) }); this.viewer.showSize(); }, v => `${sizeFromPos(v)} px`);
    view.replaceChildren(...[
      el('div.br-current', el('strong', b.custom ? b.name : t(b.name)), el('button.link-btn', { onclick: () => resetBrush(tool) }, t('Reset'))),
      sec('Stroke',
        el('div.prop', el('span.prop-label', t('Size')), size),
        S(tool === 'smudge' ? 'Strength' : 'Opacity', 'opacity', { min: 0.01, def: 1 }),
        (stamp || (mix && tool === 'brush')) && S('Flow', 'flow', { min: 0.01, def: 1 }),
        b.tip === 'round' && !pixel && b.engine !== 'ink' && S('Hardness', 'hardness', { def: 0.9 }),
        S('Smoothing', 'smoothing'),
        stamp && S('Spacing', 'spacing', { min: 0.02, max: 2, def: 0.1 }),
        mix && tool === 'brush' && S('Colour mixing', 'mix', { def: 0.3 })),
      sec('Pen pressure',
        S('Pressure changes size', 'pSize'),
        !pixel && b.pSize > 0 && S('Smallest size', 'minSize', { def: 0.05 }),
        (stamp || mix) && S('Pressure changes opacity', 'pOpacity'),
        stamp && S('Tilt widens the stroke', 'tilt'),
        b.engine === 'ink' && tool === 'brush' && S('Tapered ends (mouse and finger)', 'taper', { max: 3, step: 0.1, fmt: v => v.toFixed(1) })),
      stamp && sec('Shape',
        S('Angle', 'angle', { min: -90, max: 90, step: 1, fmt: v => `${v}°` }),
        S('Roundness', 'roundness', { min: 0.05, def: 1 }),
        el('div.prop', el('span.prop-label', t('Direction')), selectEl([['fixed', 'Fixed'], ['follow', 'Follows the stroke'], ['random', 'Random']], b.angleMode || 'fixed', v => set({ angleMode: v }))),
        S('Scatter', 'scatter', { max: 2 }),
        S('Random size', 'sizeJitter'), S('Random opacity', 'opJitter'), tool === 'brush' && S('Random colour', 'colorJitter')),
      stamp && sec('Surface',
        el('div.prop', el('span.prop-label', t('Paper texture')), selectEl([['', 'None'], ['paper', 'Paper'], ['rough', 'Rough paper'], ['canvas', 'Canvas']], b.grain || '', v => { set({ grain: v || null, grainAmt: b.grainAmt ?? 0.8, wetEdge: 0 }); this.renderSettings(); })),
        b.grain && S('Texture strength', 'grainAmt', { def: 0.8 }),
        b.grain && S('Texture size', 'grainScale', { min: 0.5, max: 4, step: 0.1, def: 1 }),
        !b.grain && tool === 'brush' && S('Wet edges', 'wetEdge'),
        tool === 'brush' && el('div.prop', el('span.prop-label', t('Blend mode')), selectEl(BLENDS.map(x => [x[0], x[1]]), b.blend || 'source-over', v => set({ blend: v === 'source-over' ? null : v })))),
      el('div.insp-sec', el('button.btn', { onclick: () => this.saveBrush() }, t('Save as new brush…'))),
    ].filter(Boolean));
    view.scrollTop = top;
  }

  // ─── Guides ───────────────────────────────────────────────────────────────

  renderGuides() {
    const doc = this.doc, view = this.view('guides');
    if (!doc) return;
    const g = doc.guides, set = (patch, again = true) => { Object.assign(g, patch); doc.markTouched(); this.viewer.drawOver(); if (again) this.renderGuides(); emit('guides'); };
    const pick = (list, value, fn) => el('div.pick-grid', { role: 'radiogroup' }, ...list.map(([v, label, ic]) => el('button.pick-card', { type: 'button', role: 'radio', 'aria-checked': String(v === value), dataset: { v }, onclick: () => fn(v) }, el('span', { html: icon(ic, 22) }), el('span', t(label)))));
    const movable = g.symmetry !== 'none' || g.grid.startsWith('persp');
    view.replaceChildren(...[
      el('div.insp-sec', el('h3', t('Symmetry')),
        pick([['none', 'Off', 'close'], ['vertical', 'Left and right', 'symV'], ['horizontal', 'Top and bottom', 'symH'], ['quad', 'Four parts', 'symQ'], ['radial', 'Mandala', 'symR']], g.symmetry, v => set({ symmetry: v })),
        g.symmetry === 'radial' ? el('div.prop', el('span.prop-label', t('Segments')), slider(2, 24, 1, g.segments, v => set({ segments: v }, false))) : null,
        g.symmetry === 'radial' ? checkboxEl('Mirror every segment', g.mirror, v => set({ mirror: v }, false)) : null),
      el('div.insp-sec', el('h3', t('Drawing guide')),
        pick([['none', 'Off', 'close'], ['square', 'Grid', 'grid'], ['iso', 'Isometric', 'iso'], ['persp1', '1-point perspective', 'persp'], ['persp2', '2-point perspective', 'persp2']], g.grid, v => set({ grid: v })),
        g.grid === 'square' || g.grid === 'iso' ? el('div.prop', el('span.prop-label', t('Grid size')), slider(4, Math.max(200, Math.round(Math.max(doc.w, doc.h) / 4)), 1, g.size, v => set({ size: v }, false), v => `${v} px`)) : null,
        g.grid !== 'none' ? checkboxEl('Strokes follow the guide', g.assist, v => set({ assist: v }, false)) : null),
      movable ? el('div.insp-sec', checkboxEl('Move centre and vanishing points on the canvas', !!g.editing, v => { g.editing = v; this.viewer.drawOver(); }),
        el('button.btn.sm', { onclick: () => set({ cx: doc.w / 2, cy: doc.h / 2, vp: [{ x: doc.w / 2, y: doc.h * 0.4 }, { x: doc.w * 1.4, y: doc.h * 0.4 }] }) }, t('Reset positions'))) : null,
      el('p.insp-help', t('Guides are only shown while you draw. They never appear in exported pictures.')),
    ].filter(Boolean));
  }

  // ─── Reference picture ────────────────────────────────────────────────────

  buildReference() {
    const view = this.view('reference'), stage = el('div.ref-stage', { hidden: true }), c = el('canvas.ref-canvas');
    stage.append(c);
    const load = async f => {
      if (!f) return;
      try {
        const pic = await pictureCanvas(f);
        const s = Math.min(1, 1600 / Math.max(pic.width, pic.height));
        c.width = Math.round(pic.width * s); c.height = Math.round(pic.height * s);
        c.getContext('2d', { willReadFrequently: true }).drawImage(pic, 0, 0, c.width, c.height);
        stage.hidden = false; clear.hidden = false; hint.textContent = t('Click the picture to pick up a colour. Scroll to zoom.');
        zoom = 1; stage.style.setProperty('--z', 1);
      } catch { toast(t('This picture could not be read.'), { kind: 'error' }); }
    };
    let zoom = 1;
    const take = e => {
      const r = c.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * c.width), y = Math.floor((e.clientY - r.top) / r.height * c.height);
      if (x < 0 || y < 0 || x >= c.width || y >= c.height) return;
      const d = c.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
      if (d[3]) setColor(rgbToHex(d[0], d[1], d[2]));
    };
    c.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') { c.setPointerCapture(e.pointerId); take(e); } });
    c.addEventListener('pointermove', e => { if (e.buttons && e.pointerType !== 'touch') take(e); });
    c.addEventListener('click', take);
    stage.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(1, Math.min(8, zoom * Math.exp(-e.deltaY * 0.002))); stage.style.setProperty('--z', zoom); }, { passive: false });
    const hint = el('p.insp-help', t('Keep a photo or model sheet beside your drawing. It is not part of the picture.'));
    const clear = el('button.btn.sm', { hidden: true, onclick: () => { stage.hidden = true; clear.hidden = true; } }, t('Remove'));
    view.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); });
    view.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); document.body.classList.remove('dragging-files'); load(e.dataTransfer.files[0]); });
    view.append(el('div.ref-bar', el('button.btn.sm', { onclick: async () => load((await pickFiles({ accept: 'image/*' }))[0]) }, el('span', { html: icon('image', 14) }), t('Choose picture…')), clear), hint, stage);
    this.loadReference = load;
  }
}

// ─── Size and opacity at the canvas edge ──────────────────────────────────────

export class QuickBar {
  constructor(root, viewer) {
    this.root = root;
    this.size = this.make('Brush size', u => { setBrush(paintTool(), { size: sizeFromPos(u) }); viewer.showSize(); }, () => posFromSize(this.b.size), () => `${this.b.size} px`);
    this.opacity = this.make('Opacity', u => setBrush(paintTool(), { opacity: Math.max(0.01, Math.round(u * 100) / 100) }), () => this.b.opacity ?? 1, () => `${Math.round((this.b.opacity ?? 1) * 100)} %`);
    root.replaceChildren(this.size.node, this.opacity.node);
    on('brush', () => this.render());
    on('tool', () => this.render());
    this.render();
  }
  get b() { return state.brushes[paintTool()]; }

  make(label, set, get, text) {
    const thumb = el('div.qs-thumb'), bubble = el('div.qs-bubble'), node = el('div.qs', { role: 'slider', tabindex: 0, 'aria-label': t(label), 'aria-valuemin': 0, 'aria-valuemax': 100, title: t(label) }, el('div.qs-track'), thumb, bubble);
    const at = e => { const r = node.getBoundingClientRect(); set(Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 9) / (r.height - 18)))); };
    node.addEventListener('pointerdown', e => { e.preventDefault(); node.setPointerCapture(e.pointerId); node.classList.add('on'); at(e); });
    node.addEventListener('pointermove', e => { if (node.classList.contains('on')) at(e); });
    for (const n of ['pointerup', 'pointercancel']) node.addEventListener(n, () => node.classList.remove('on'));
    node.addEventListener('keydown', e => { const d = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(Math.max(0, Math.min(1, get() + d))); } });
    return { node, render: () => { const u = get(); node.style.setProperty('--u', u); bubble.textContent = text(); node.setAttribute('aria-valuenow', Math.round(u * 100)); node.setAttribute('aria-valuetext', text()); } };
  }
  render() {
    this.root.hidden = !PAINT_TOOLS.includes(state.tool) && state.tool !== 'shape';
    if (this.b) { this.size.render(); this.opacity.render(); }
  }
}

export { MAX_SIZE };
