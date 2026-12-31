// viewer.js
// The photo on a zoomable, pannable canvas over a transparency checkerboard,
// with direct manipulation: select / move / resize overlays, draw new ones,
// edit text in place, the interactive crop box and the before/after slider.
//
// Zoom is measured in output pixels: 100 % shows the exported image 1:1.

import { state, emit, on, setTool, select } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { uid, mapRectRotate } from './doc.js';
import { renderDoc, newCanvas, strokePath, toOriginalPixels } from './ops.js';
import { bounds, move, resizeTo, hitTest, drawObjects, makeMapping, layoutText, fontStack, panPicture } from './objects.js';

const ZOOMS = [0.05, 0.08, 0.1, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16];
const MAX_SIDE = 8192;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const ASPECTS = [
  ['free', 'Free'], ['orig', 'Original'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['4:3', '4:3'], ['16:9', '16:9'], ['9:16', '9:16'],
];

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1;
    this.ox = 0; this.oy = 0;
    this.mode = 'fit';
    this.cropDraft = null;
    this.comparePos = 0.5;
    this.spaceDown = false;
    this.editing = null;
    this.marks = [];            // painted areas of the retouch tool, in original pixels
    this.base = { key: '', canvas: document.createElement('canvas') };

    this.stage = el('div.stage');
    this.before = el('canvas.photo.before');
    this.canvas = el('canvas.photo.after');
    this.ui = el('div.ui');
    this.stage.append(this.before, this.canvas, this.ui);
    this.brush = el('div.brush-cur');
    root.append(this.stage, this.brush);
    root.addEventListener('pointerleave', () => this.moveBrush(null));

    this.bindPointer();
    root.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    root.addEventListener('contextmenu', e => this.onContext(e));
    root.addEventListener('dblclick', e => this.onDblClick(e));
    new ResizeObserver(() => { if (this.doc && this.mode === 'fit') this.fit(); else this.layout(); }).observe(root);

    on('selection', () => this.drawUi());
    on('tool', tool => this.onTool(tool));
  }

  // ─── Document ───────────────────────────────────────────────────────────────

  setDoc(doc) {
    this.finishEditing();
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.cropDraft = null;
    this.marks = [];
    this.base.key = '';
    if (!doc) { this.stage.hidden = true; return; }
    this.stage.hidden = false;
    this.onChange = e => {
      if (state.tool === 'crop' && e.detail?.reason !== 'live' && e.detail?.reason !== 'crop-rotate') this.cropDraft = { ...doc.crop };
      if (state.selection && !doc.findObject(state.selection.objId)) select(null);
      const before = this.frameKey;
      this.render();
      if (this.frameKey !== before && this.mode === 'fit') this.fit();
      else this.layout();
    };
    doc.addEventListener('change', this.onChange);
    if (state.tool === 'crop') this.cropDraft = { ...doc.crop };
    this.fit();
  }

  /** The visible region in oriented pixels and its size in output pixels. */
  frame() {
    const d = this.doc;
    const { W, H } = d.oriented;
    const region = this.cropDraft ? { x: 0, y: 0, w: W, h: H } : d.cropPx();
    return { region, w: region.w * d.scale.x, h: region.h * d.scale.y, W, H, sx: d.scale.x, sy: d.scale.y };
  }

  get frameKey() { if (!this.doc) return ''; const f = this.frame(); return `${Math.round(f.w)}x${Math.round(f.h)}`; }

  // ─── Zoom & pan ─────────────────────────────────────────────────────────────

  fit() {
    if (!this.doc) return;
    const f = this.frame();
    const pad = document.body.classList.contains('mobile') ? 16 : 48;
    // On phones the crop bar floats over the bottom of the viewer: keep the photo above it
    const bar = this.bottomInset();
    const vw = Math.max(40, this.root.clientWidth - pad * 2), vh = Math.max(40, this.root.clientHeight - pad * 2 - bar);
    this.zoom = Math.min(vw / f.w, vh / f.h, 1);
    if (this.zoom * Math.max(f.w, f.h) < 40) this.zoom = 40 / Math.max(f.w, f.h);
    this.mode = 'fit';
    this.center();
    this.layout();
    this.render();
    emit('zoom', this.zoom);
  }

  /** Fit, unless the user has zoomed in on purpose. */
  applyFit() { if (this.mode === 'fit') this.fit(); else this.layout(); }

  center() {
    const f = this.frame();
    this.ox = (this.root.clientWidth - f.w * this.zoom) / 2;
    this.oy = (this.root.clientHeight - this.bottomInset() - f.h * this.zoom) / 2;
  }

  /** Height covered by the phone crop bar at the bottom of the viewer. */
  bottomInset() {
    if (!document.body.classList.contains('mobile') || state.tool !== 'crop') return 0;
    const h = document.getElementById('cropBar')?.offsetHeight || 0;
    return h ? h + 16 : 0;
  }

  zoomTo(z, cx, cy) {
    if (!this.doc) return;
    z = Math.max(0.02, Math.min(32, z));
    if (cx === undefined) { cx = this.root.clientWidth / 2; cy = this.root.clientHeight / 2; }
    const k = z / this.zoom;
    this.ox = cx - (cx - this.ox) * k;
    this.oy = cy - (cy - this.oy) * k;
    this.zoom = z;
    this.mode = 'custom';
    this.clampPan();
    this.layout();
    this.scheduleRender();
    emit('zoom', z);
  }

  zoomStep(dir, cx, cy) {
    const z = this.zoom;
    const next = dir > 0 ? ZOOMS.find(v => v > z * 1.01) : [...ZOOMS].reverse().find(v => v < z * 0.99);
    this.zoomTo(next ?? z, cx, cy);
  }

  /** Keep at least part of the photo on screen. */
  clampPan() {
    const f = this.frame();
    const w = f.w * this.zoom, h = f.h * this.zoom, vw = this.root.clientWidth, vh = this.root.clientHeight;
    const m = 60;
    this.ox = Math.min(vw - m, Math.max(m - w, this.ox));
    this.oy = Math.min(vh - m, Math.max(m - h, this.oy));
  }

  panBy(dx, dy) { this.ox += dx; this.oy += dy; this.mode = 'custom'; this.clampPan(); this.layout(); }

  layout() {
    if (!this.doc) return;
    const f = this.frame();
    const w = f.w * this.zoom, h = f.h * this.zoom;
    this.stage.style.transform = `translate(${Math.round(this.ox)}px, ${Math.round(this.oy)}px)`;
    this.stage.style.width = `${w}px`;
    this.stage.style.height = `${h}px`;
    this.root.classList.toggle('pixelated', this.zoom * devicePixelRatio > 2.5);
    this.drawUi();
  }

  // ─── Rendering ──────────────────────────────────────────────────────────────

  targetSize() {
    const f = this.frame();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    let k = Math.min(1, this.zoom * dpr);
    const side = Math.max(f.w, f.h) * k;
    if (side > MAX_SIDE) k *= MAX_SIDE / side;
    return { w: Math.max(1, Math.round(f.w * k)), h: Math.max(1, Math.round(f.h * k)) };
  }

  scheduleRender() {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => {
      const s = this.targetSize();
      if (Math.abs(s.w - this.canvas.width) > 2) this.render();
    }, 140);
  }

  render() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  /** Draw now. The adjusted photo is cached, so moving overlays only redraws overlays. */
  paint() {
    const doc = this.doc;
    if (!doc) return;
    const { w, h } = this.targetSize();
    const full = !!this.cropDraft;
    const d = doc;
    const key = JSON.stringify([w, h, full, d.crop, d.rotation, d.flipH, d.flipV, d.straighten, d.scale, d.adjustments, d.bitmap?.width, d.patches, d.cutout, d.backdrop]);
    if (this.base.key !== key) {
      renderDoc(doc, { width: w, height: h, region: full ? 'full' : 'crop', overlays: false, canvas: this.base.canvas });
      this.base.key = key;
    }
    const c = this.canvas;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    const f = this.frame();
    if (state.tool === 'refine' && doc.cutout) {
      // While refining, the removed parts stay faintly visible so they can be painted back
      ctx.globalAlpha = 0.3;
      ctx.drawImage(renderDoc(doc, { width: w, height: h, raw: true, overlays: false }), 0, 0);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(this.base.canvas, 0, 0);
    drawObjects(ctx, doc, makeMapping(doc, f.region, w, h), { skip: this.editing?.id, noWatermark: full, placeholders: true });
    if (this.marks.length) this.paintMarks(ctx, w, h, f.region);
    if (state.compare && !full) {
      renderDoc(doc, { width: w, height: h, adjust: false, overlays: !!doc.template, raw: !doc.template, canvas: this.before });
    }
    this.root.classList.toggle('comparing', !!state.compare && !full);
    this.drawUi();
    emit('rendered');
  }

  /** The areas painted with the retouch tool, as one translucent red layer. */
  paintMarks(ctx, w, h, region) {
    const layer = newCanvas(w, h), lc = layer.getContext('2d');
    toOriginalPixels(lc, this.doc, region, w, h);
    for (const s of this.marks) strokePath(lc, s, 1, '#e03131');
    ctx.globalAlpha = 0.5;
    ctx.drawImage(layer, 0, 0);
    ctx.globalAlpha = 1;
  }

  clearMarks() { this.marks = []; this.render(); emit('marks'); }

  // ─── Coordinates ────────────────────────────────────────────────────────────

  /** Client point → fractions of the oriented image. */
  local(cx, cy) {
    const f = this.frame();
    const r = this.root.getBoundingClientRect();
    const x = (cx - r.left - this.ox) / this.zoom / f.sx + f.region.x;
    const y = (cy - r.top - this.oy) / this.zoom / f.sy + f.region.y;
    return { u: x / f.W, v: y / f.H };
  }

  /** Fractions of the oriented image → CSS pixels inside the stage. */
  toStage(u, v) {
    const f = this.frame();
    return [(u * f.W - f.region.x) * f.sx * this.zoom, (v * f.H - f.region.y) * f.sy * this.zoom];
  }

  /** Screen pixels per oriented pixel. */
  get ppx() { return this.zoom * this.frame().sx; }

  // ─── UI layer: selection, handles, crop box, compare slider ─────────────────

  drawUi() {
    const doc = this.doc;
    if (!doc) return;
    const nodes = [];
    if (this.cropDraft) nodes.push(this.cropUi());
    else {
      const found = state.selection && doc.findObject(state.selection.objId);
      if (found && !found.obj.hidden && found.obj.type !== 'watermark') nodes.push(this.selectionUi(found.obj));
      if (found?.obj.type === 'watermark') nodes.push(el('div.wm-sel'));
      if (doc.guide && !state.compare) nodes.push(this.guideUi());
      if (state.compare) nodes.push(this.compareUi());
    }
    if (this.draft) nodes.push(this.draft.node);
    if (this.editing) nodes.push(this.editing.node);
    this.ui.replaceChildren(...nodes);
    this.canvas.style.clipPath = state.compare && !this.cropDraft ? `inset(0 0 0 ${this.comparePos * 100}%)` : '';
  }

  boxStyle(b) {
    const [x0, y0] = this.toStage(Math.min(b.x, b.x + b.w), Math.min(b.y, b.y + b.h));
    const [x1, y1] = this.toStage(Math.max(b.x, b.x + b.w), Math.max(b.y, b.y + b.h));
    return { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` };
  }

  selectionUi(o) {
    if (this.editing?.id === o.id) return null;
    if (o.type === 'arrow') {
      const wrap = el('div.sel-pts');
      for (const [k, u, v] of [['p1', o.x1, o.y1], ['p2', o.x2, o.y2]]) {
        const [x, y] = this.toStage(u, v);
        wrap.append(el('div.handle.pt', { dataset: { h: k }, style: { left: `${x}px`, top: `${y}px` } }));
      }
      return wrap;
    }
    const b = bounds(o, this.doc);
    const box = el('div.sel', { style: { ...this.boxStyle(b), transform: o.angle && o.type === 'image' ? `rotate(${o.angle}deg)` : '' } });
    if (isFixedFrame(this.doc, o)) return box;
    const list = o.type === 'text' ? ['nw', 'e', 'se', 'w', 'ne', 'sw'] : HANDLES;
    for (const h of list) box.append(el(`div.handle.h-${h}`, { dataset: { h } }));
    return box;
  }

  /** Passport photo: ovals for the smallest and largest allowed head, chin and crown lines. */
  guideUi() {
    const g = this.doc.guide, wrap = el('div.guide');
    if (!g.max) return wrap;
    const [x0, y0] = this.toStage(0, 0), [x1, y1] = this.toStage(1, 1);
    const w = x1 - x0, h = y1 - y0;
    const oval = (size, cls) => el(`div.guide-oval${cls}`, { style: { left: `${x0 + w / 2 - size * h * 0.37}px`, top: `${y0 + (g.top + (g.max - size) / 2) * h}px`, width: `${size * h * 0.74}px`, height: `${size * h}px` } });
    const line = (v, label) => el('div.guide-line', { style: { left: `${x0}px`, width: `${w}px`, top: `${y0 + v * h}px` } }, el('span', t(label)));
    wrap.append(oval(g.max, ''), oval(g.min, '.min'), line(g.top, 'Crown'), line(g.top + g.max, 'Chin'), el('div.guide-mid', { style: { left: `${x0 + w / 2}px`, top: `${y0}px`, height: `${h}px` } }));
    return wrap;
  }

  cropUi() {
    const d = this.cropDraft;
    const box = el('div.crop-box', { style: this.boxStyle(d) },
      el('div.crop-grid', el('i'), el('i'), el('i'), el('i')),
      ...HANDLES.map(h => el(`div.crop-h.h-${h}`, { dataset: { h } })));
    const { W, H } = this.doc.oriented;
    const s = this.doc.scale;
    box.append(el('div.crop-size', `${Math.round(d.w * W * s.x)} × ${Math.round(d.h * H * s.y)}`));
    return box;
  }

  compareUi() {
    const x = this.comparePos * 100;
    return el('div.compare-ui',
      el('div.cmp-label.left', t('Before')), el('div.cmp-label.right', t('After')),
      el('div.cmp-line', { style: { left: `${x}%` } }, el('div.cmp-knob', { dataset: { cmp: '1' } })));
  }

  // ─── Tools ──────────────────────────────────────────────────────────────────

  onTool(tool) {
    this.finishEditing();
    this.root.dataset.tool = tool;
    this.moveBrush(null);
    if (tool !== 'erase' && this.marks.length) this.marks = [];
    if (tool === 'erase' || tool === 'refine') select(null);
    this.render();
    const wasCrop = !!this.cropDraft;
    if (tool === 'crop' && this.doc) {
      select(null);
      this.cropDraft = { ...this.doc.crop };
      this.base.key = '';
      this.fit();
    } else if (wasCrop) {
      this.cropDraft = null;
      this.base.key = '';
      this.fit();
    }
    this.drawUi();
  }

  /** Aspect ratio (width / height, in output pixels) for the crop tool, or null for free. */
  aspect() {
    const a = state.cropAspect;
    if (!a || a === 'free') return null;
    if (a === 'orig') { const { W, H } = this.doc.oriented; return W / H; }
    const [x, y] = a.split(':').map(Number);
    return x / y;
  }

  /** Make the crop draft match the chosen aspect, keeping its centre, as large as fits. */
  setCropAspect(a) {
    state.cropAspect = a;
    if (!this.cropDraft) return;
    const r = this.aspect();
    if (r) {
      const { W, H } = this.doc.oriented;
      const d = this.cropDraft;
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      let wPx = d.w * W, hPx = d.h * H;
      if (wPx / hPx > r) wPx = hPx * r; else hPx = wPx / r;
      // grow to the largest box of that ratio that fits the image around the centre
      const maxW = Math.min(cx, 1 - cx) * 2 * W, maxH = Math.min(cy, 1 - cy) * 2 * H;
      const k = Math.min(maxW / wPx, maxH / hPx);
      if (k > 1) { wPx *= k; hPx *= k; }
      this.cropDraft = { x: cx - wPx / W / 2, y: cy - hPx / H / 2, w: wPx / W, h: hPx / H };
    }
    this.drawUi();
    emit('cropdraft');
  }

  cropApply() {
    const doc = this.doc, d = this.cropDraft;
    if (!doc || !d) return;
    const r = { x: clamp01(d.x), y: clamp01(d.y), w: Math.min(d.w, 1 - clamp01(d.x)), h: Math.min(d.h, 1 - clamp01(d.y)) };
    const same = ['x', 'y', 'w', 'h'].every(k => Math.abs(r[k] - doc.crop[k]) < 1e-6);
    if (!same) doc.change('Crop', () => { doc.crop = r; });
    setTool('select');
  }

  /** Portrait instead of landscape and the other way round. */
  turnAspect() {
    const a = state.cropAspect;
    if (/^\d+:\d+$/.test(a)) { this.setCropAspect(a.split(':').reverse().join(':')); return; }
    if (!this.cropDraft) return;
    const { W, H } = this.doc.oriented, d = this.cropDraft, cx = d.x + d.w / 2, cy = d.y + d.h / 2;
    let w = d.h * H, h = d.w * W;
    const k = Math.min(1, Math.min(cx, 1 - cx) * 2 * W / w, Math.min(cy, 1 - cy) * 2 * H / h);
    w *= k; h *= k;
    if (a === 'orig') state.cropAspect = 'free';
    this.cropDraft = { x: cx - w / W / 2, y: cy - h / H / 2, w: w / W, h: h / H };
    this.drawUi();
    emit('cropdraft');
  }

  cropCancel() { setTool('select'); }

  cropReset() {
    if (!this.cropDraft) return;
    this.cropDraft = { x: 0, y: 0, w: 1, h: 1 };
    if (this.aspect()) this.setCropAspect(state.cropAspect);
    this.drawUi();
    emit('cropdraft');
  }

  /** Rotate the crop draft along with the photo while the crop tool is open. */
  rotateDraft(dir) { if (this.cropDraft) this.cropDraft = mapRectRotate(this.cropDraft, dir); }
  flipDraft(horizontal) {
    if (!this.cropDraft) return;
    const d = this.cropDraft;
    this.cropDraft = horizontal ? { ...d, x: 1 - d.x - d.w } : { ...d, y: 1 - d.y - d.h };
  }

  // ─── Text editing in place ──────────────────────────────────────────────────

  startEditing(id, before = null, isNew = false) {
    const doc = this.doc;
    const found = doc.findObject(id);
    if (!found || found.obj.type !== 'text') return;
    this.finishEditing();
    const o = found.obj;
    const unitPx = doc.unit * this.ppx;
    const size = o.size * unitPx;
    const pad = o.bg ? o.size * 0.35 * unitPx : 0;
    const [x, y] = this.toStage(o.x, o.y);
    const node = el('div.text-edit', {
      contenteditable: 'plaintext-only', spellcheck: 'false',
      style: {
        left: `${x}px`, top: `${y}px`, padding: `${pad}px`,
        width: o.w > 0 ? `${o.w * doc.oriented.W * this.ppx}px` : null,
        minWidth: `${size * 1.5}px`,
        font: `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${size}px/${o.lh || 1.22} ${fontStack(o.font)}`,
        color: o.color, textAlign: o.align || 'left',
        background: o.bg || 'transparent', borderRadius: `${size * 0.28}px`,
        textShadow: o.outline ? outlineShadow(o.outline, Math.max(1, size * 0.055)) : (o.shadow ? '0 1px 6px rgba(0,0,0,.55)' : 'none'),
        whiteSpace: o.w > 0 ? 'pre-wrap' : 'pre',
      },
    });
    node.textContent = o.text;
    node.addEventListener('input', () => {
      o.text = node.innerText.replace(/\n$/, '');
      o.h = bounds(o, doc).h;
    });
    node.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); this.finishEditing(); }
      e.stopPropagation();
    });
    node.addEventListener('blur', () => setTimeout(() => { if (this.editing?.node === node) this.finishEditing(); }, 0));
    node.addEventListener('pointerdown', e => e.stopPropagation());
    this.editing = { id, node, before: before || doc.snapshot(), isNew };
    state.editingId = id;
    select('img', id);
    this.render();
    this.drawUi();
    requestAnimationFrame(() => {
      node.focus();
      const range = document.createRange();
      range.selectNodeContents(node);
      if (!isNew) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    });
    emit('editing', true);
  }

  finishEditing() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    state.editingId = null;
    const doc = this.doc;
    const found = doc?.findObject(ed.id);
    if (found) {
      const o = found.obj;
      o.text = (o.text || '').replace(/\s+$/, '');
      if (!o.text.trim()) {
        doc.objects.splice(found.index, 1);
        if (!ed.isNew) doc.commitFrom('Delete text', ed.before); else doc.emitChange();
        select(null);
      } else {
        o.h = bounds(o, doc).h;
        doc.commitFrom(ed.isNew ? 'Add text' : 'Edit text', ed.before);
      }
    }
    this.render();
    this.drawUi();
    emit('editing', false);
  }

  // ─── Pointer handling ───────────────────────────────────────────────────────

  bindPointer() {
    const pointers = new Map();
    let pinch = null;
    const root = this.root;

    root.addEventListener('pointerdown', e => {
      if (!this.doc || e.target.closest('.text-edit')) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // A second finger: cancel what the first one started and pinch-zoom instead
        this.cancelDrag();
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, zoom: this.zoom };
        return;
      }
      if (pointers.size > 2) return;
      if (e.button === 2) return;
      root.focus({ preventScroll: true });
      this.onDown(e);
    });
    root.addEventListener('pointermove', e => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const r = root.getBoundingClientRect();
        this.panBy(mx - pinch.mx, my - pinch.my);
        this.zoomTo(pinch.zoom * d / pinch.d, mx - r.left, my - r.top);
        pinch.mx = mx; pinch.my = my;
        return;
      }
      if (this.drag) this.moveBrush(e);
      this.drag?.move(e);
      if (!this.drag) this.hover(e);
    });
    const end = e => {
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; return; }
      if (this.drag) { const d = this.drag; this.drag = null; d.up?.(e); }
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); pinch = null; this.cancelDrag(); });
  }

  cancelDrag() {
    const d = this.drag;
    this.drag = null;
    d?.cancel?.();
    if (this.draft) { this.draft = null; this.drawUi(); }
  }

  capture(e) { try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ } }

  /** The round brush outline that follows the pointer. */
  moveBrush(e) {
    const on_ = e && e.pointerType !== 'touch' && this.doc && (state.tool === 'erase' || state.tool === 'refine') && !e.target.closest?.('.task-bar');
    this.brush.classList.toggle('show', !!on_);
    if (!on_) return;
    const r = this.root.getBoundingClientRect(), d = Math.max(4, state.opts.brush.size * this.doc.unit * this.ppx);
    Object.assign(this.brush.style, { width: `${d}px`, height: `${d}px`, transform: `translate(${e.clientX - r.left - d / 2}px, ${e.clientY - r.top - d / 2}px)` });
  }

  hover(e) {
    this.moveBrush(e);
    if (state.tool !== 'select' || !this.doc || e.pointerType === 'touch') return;
    const p = this.local(e.clientX, e.clientY);
    const hit = !e.target.closest('.handle') && hitTest(this.doc, p.u, p.v, 5 / (this.ppx * this.doc.oriented.W));
    this.root.classList.toggle('over-obj', !!hit);
  }

  onDown(e) {
    const tool = state.tool;
    const doc = this.doc;
    this.capture(e);

    // Before/after divider
    if (e.target.closest('[data-cmp]') || (state.compare && e.target.closest('.cmp-line'))) return this.dragCompare(e);

    // Pan: hand tool, middle button or Space
    if (tool === 'hand' || e.button === 1 || this.spaceDown) return this.dragPan(e);

    if (tool === 'crop') return this.dragCrop(e);

    const p = this.local(e.clientX, e.clientY);
    if (tool === 'erase' || tool === 'refine') return this.dragBrush(p);
    const handle = e.target.closest('.handle');
    if (handle && state.selection) return this.dragHandle(e, handle.dataset.h);

    const tol = (e.pointerType === 'touch' ? 14 : 5) / (this.ppx * doc.oriented.W);
    if (tool === 'select') {
      const hit = hitTest(doc, p.u, p.v, tol);
      if (hit) {
        select('img', hit.id);
        return hit.type === 'image' && hit.slot ? this.dragPicture(e, hit) : this.dragMove(e, hit);
      }
      select(null);
      return this.dragPan(e);
    }
    if (tool === 'text') {
      const hit = hitTest(doc, p.u, p.v, tol);
      if (hit?.type === 'text') { select('img', hit.id); return this.startEditing(hit.id); }
      return this.createText(p);
    }
    if (['rect', 'ellipse', 'arrow', 'pen', 'redact'].includes(tool) || tool === 'shape') return this.dragCreate(e, p);
  }

  onDblClick(e) {
    if (!this.doc || state.tool !== 'select' && state.tool !== 'text') return;
    if (state.tool === 'crop') return;
    const p = this.local(e.clientX, e.clientY);
    const hit = hitTest(this.doc, p.u, p.v, 5 / (this.ppx * this.doc.oriented.W));
    if (hit?.type === 'text') this.startEditing(hit.id);
    if (hit?.type === 'image' && hit.asset && !hit.copy) emit('choosephoto', hit.id);
  }

  onContext(e) {
    e.preventDefault();
    if (!this.doc) return;
    if (state.tool === 'crop') return;
    const p = this.local(e.clientX, e.clientY);
    const hit = hitTest(this.doc, p.u, p.v, 6 / (this.ppx * this.doc.oriented.W));
    if (hit) { select('img', hit.id); emit('objmenu', { x: e.clientX, y: e.clientY }); }
    else { select(null); emit('imagemenu', { x: e.clientX, y: e.clientY }); }
  }

  onWheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const r = this.root.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0035));
      this.zoomTo(this.zoom * factor, e.clientX - r.left, e.clientY - r.top);
    } else {
      const k = e.deltaMode ? 30 : 1;
      this.panBy(-(e.shiftKey ? e.deltaY : e.deltaX) * k, -(e.shiftKey ? 0 : e.deltaY) * k);
    }
  }

  // Drag helpers

  dragPan(e) {
    let lx = e.clientX, ly = e.clientY;
    this.root.classList.add('panning');
    this.drag = {
      move: ev => { this.panBy(ev.clientX - lx, ev.clientY - ly); lx = ev.clientX; ly = ev.clientY; },
      up: () => this.root.classList.remove('panning'),
      cancel: () => this.root.classList.remove('panning'),
    };
  }

  dragCompare() {
    this.drag = {
      move: ev => {
        const r = this.canvas.getBoundingClientRect();
        this.comparePos = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        this.drawUi();
      },
    };
  }

  dragMove(e, o) {
    const doc = this.doc;
    const before = doc.snapshot();
    const start = this.local(e.clientX, e.clientY);
    let moved = false;
    const snapshot = structuredClone(o);
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY);
        let du = p.u - start.u, dv = p.v - start.v;
        if (!moved && Math.hypot(du * doc.oriented.W * this.ppx, dv * doc.oriented.H * this.ppx) < 3) return;
        moved = true;
        if (ev.shiftKey) { if (Math.abs(du * doc.oriented.W) > Math.abs(dv * doc.oriented.H)) dv = 0; else du = 0; }
        Object.assign(o, structuredClone(snapshot));
        move(o, du, dv);
        doc.live();
      },
      up: () => { if (moved) doc.commitFrom('Move', before); },
      cancel: () => { Object.assign(o, snapshot); doc.live(); },
    };
  }

  /** A template frame stays where it is: dragging moves the picture inside it. A click on an empty one asks for a photo. */
  dragPicture(e, o) {
    const doc = this.doc;
    const before = doc.snapshot(), start = this.local(e.clientX, e.clientY), snap = structuredClone(o);
    let moved = false;
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY), du = p.u - start.u, dv = p.v - start.v;
        if (!moved && Math.hypot(du * doc.oriented.W, dv * doc.oriented.H) * this.ppx < 3) return;
        moved = true;
        Object.assign(o, structuredClone(snap));
        panPicture(o, doc, du, dv);
        doc.live();
      },
      up: () => { if (moved) doc.commitFrom('Move photo in frame', before); else if (!o.asset) emit('choosephoto', o.id); },
      cancel: () => { Object.assign(o, snap); doc.live(); },
    };
  }

  /** Paint with the retouch or cutout brush. Strokes are stored in original pixels. */
  dragBrush(p0) {
    const doc = this.doc, tool = state.tool, b = state.opts.brush;
    if (tool === 'refine' && !doc.cutout) return;
    const before = doc.snapshot();
    const stroke = { mode: tool === 'refine' ? b.mode : 'mark', size: b.size * doc.unit, points: [doc.toNatural(p0.u, p0.v)] };
    const list = tool === 'refine' ? doc.cutout.strokes : this.marks;
    list.push(stroke);
    doc.live();
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY), q = doc.toNatural(p.u, p.v), last = stroke.points.at(-1);
        if (Math.hypot(q[0] - last[0], q[1] - last[1]) * this.ppx < 2) return;
        stroke.points.push(q);
        doc.live();
      },
      up: () => { if (tool === 'refine') doc.commitFrom('Refine cutout', before); else emit('marks'); },
      cancel: () => { const i = list.indexOf(stroke); if (i >= 0) list.splice(i, 1); doc.live(); },
    };
  }

  dragHandle(e, h) {
    const doc = this.doc;
    const found = doc.findObject(state.selection.objId);
    if (!found) return;
    const o = found.obj;
    const before = doc.snapshot();
    const snap = structuredClone(o);
    const ob = bounds(snap, doc);
    const { W, H } = doc.oriented;
    // Tilted pictures are resized in their own direction, around their old centre
    const tilt = o.type === 'image' ? (o.angle || 0) * Math.PI / 180 : 0;
    const turn = (u, v, cu, cv, a) => { const x = (u - cu) * W, y = (v - cv) * H; return [cu + (x * Math.cos(a) - y * Math.sin(a)) / W, cv + (x * Math.sin(a) + y * Math.cos(a)) / H]; };
    const mu = ob.x + ob.w / 2, mv = ob.y + ob.h / 2;
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY);
        if (tilt) [p.u, p.v] = turn(p.u, p.v, mu, mv, -tilt);
        Object.assign(o, structuredClone(snap));
        if (h === 'p1' || h === 'p2') {
          let u = p.u, v = p.v;
          const [ax, ay] = h === 'p1' ? [o.x2, o.y2] : [o.x1, o.y1];
          if (ev.shiftKey) [u, v] = snap45(ax, ay, u, v, W, H);
          if (h === 'p1') { o.x1 = u; o.y1 = v; } else { o.x2 = u; o.y2 = v; }
        } else {
          let x0 = ob.x, y0 = ob.y, x1 = ob.x + ob.w, y1 = ob.y + ob.h;
          if (h.includes('w')) x0 = Math.min(p.u, x1 - 1e-3);
          if (h.includes('e')) x1 = Math.max(p.u, x0 + 1e-3);
          if (h.includes('n')) y0 = Math.min(p.v, y1 - 1e-3);
          if (h.includes('s')) y1 = Math.max(p.v, y0 + 1e-3);
          const corner = h.length === 2;
          const keep = (corner && (ev.shiftKey || o.type === 'text' || o.type === 'pen' || (o.type === 'image' && !o.slot)));
          if (keep && ob.w && ob.h) {
            const r = (ob.w * W) / (ob.h * H);
            let wPx = (x1 - x0) * W, hPx = (y1 - y0) * H;
            if (wPx / hPx > r) hPx = wPx / r; else wPx = hPx * r;
            if (h.includes('w')) x0 = x1 - wPx / W; else x1 = x0 + wPx / W;
            if (h.includes('n')) y0 = y1 - hPx / H; else y1 = y0 + hPx / H;
          }
          if (o.type === 'text' && !corner) {
            // Side handles change the wrapping width only
            o.x = x0; o.w = Math.max(0.01, x1 - x0); o.h = bounds(o, doc).h;
          } else resizeTo(o, ob, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, doc);
          if (o.type === 'image') delete o.cell;
          if (tilt) { const [cu, cv] = turn(o.x + o.w / 2, o.y + o.h / 2, mu, mv, tilt); o.x = cu - o.w / 2; o.y = cv - o.h / 2; }
        }
        doc.live();
      },
      up: () => doc.commitFrom('Resize', before),
      cancel: () => { Object.assign(o, snap); doc.live(); },
    };
  }

  createText(p) {
    const doc = this.doc;
    const before = doc.snapshot();
    const opts = state.opts.text;
    const o = { id: uid(), type: 'text', text: '', x: p.u, y: p.v, w: 0, h: 0, ...opts, opacity: 1 };
    // Start with the click point on the first line's middle
    o.y -= (o.size * doc.unit * 0.6) / doc.oriented.H;
    doc.objects.push(o);
    this.startEditing(o.id, before, true);
  }

  dragCreate(e, p0) {
    const doc = this.doc;
    const tool = state.tool === 'shape' ? state.sub.shape : state.tool;
    const { W, H } = doc.oriented;
    const before = doc.snapshot();
    let o;
    if (tool === 'pen') o = { id: uid(), type: 'pen', points: [[p0.u, p0.v]], ...state.opts.pen };
    else if (tool === 'arrow') o = { id: uid(), type: 'arrow', x1: p0.u, y1: p0.v, x2: p0.u, y2: p0.v, ...state.opts.arrow };
    else if (tool === 'redact') o = { id: uid(), type: state.opts.redact.mode, x: p0.u, y: p0.v, w: 0, h: 0, strength: state.opts.redact.strength };
    else o = { id: uid(), type: tool, x: p0.u, y: p0.v, w: 0, h: 0, ...state.opts[tool] };
    doc.objects.push(o);
    let moved = false;
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY);
        if (!moved && Math.hypot((p.u - p0.u) * W, (p.v - p0.v) * H) * this.ppx < 3) return;
        moved = true;
        if (o.type === 'pen') {
          const last = o.points[o.points.length - 1];
          if (Math.hypot((p.u - last[0]) * W, (p.v - last[1]) * H) * this.ppx >= 1.5) o.points.push([p.u, p.v]);
        } else if (o.type === 'arrow') {
          [o.x2, o.y2] = ev.shiftKey ? snap45(p0.u, p0.v, p.u, p.v, W, H) : [p.u, p.v];
        } else {
          let w = p.u - p0.u, h = p.v - p0.v;
          if (ev.shiftKey) { const s = Math.max(Math.abs(w * W), Math.abs(h * H)); w = Math.sign(w || 1) * s / W; h = Math.sign(h || 1) * s / H; }
          o.x = Math.min(p0.u, p0.u + w); o.y = Math.min(p0.v, p0.v + h); o.w = Math.abs(w); o.h = Math.abs(h);
        }
        doc.live();
      },
      up: () => {
        const tiny = o.type === 'pen' ? false : o.type === 'arrow' ? Math.hypot((o.x2 - o.x1) * W, (o.y2 - o.y1) * H) * this.ppx < 4 : (o.w * W * this.ppx < 4 || o.h * H * this.ppx < 4);
        if (!moved && o.type !== 'pen' || tiny) {
          // A click without a drag: make a sensible default size there
          if (o.type === 'arrow') { o.x2 = o.x1 + 0.18 * doc.unit / W; o.y2 = o.y1 - 0.1 * doc.unit / H; [o.x1, o.x2] = [o.x2 - 0.18 * doc.unit / W, o.x1]; }
          else if (o.type !== 'pen') { const s = 0.18 * doc.unit; o.w = s / W; o.h = (o.type.startsWith('redact') ? s * 0.6 : s * 0.7) / H; o.x = p0.u - o.w / 2; o.y = p0.v - o.h / 2; }
        }
        const labels = { pen: 'Draw', arrow: 'Add arrow', rect: 'Add rectangle', ellipse: 'Add ellipse', redactBlur: 'Add blur', redactPixelate: 'Add pixelation' };
        doc.commitFrom(labels[o.type] || 'Add', before);
        select('img', o.id);
      },
      cancel: () => { doc.objects.splice(doc.objects.indexOf(o), 1); doc.live(); },
    };
  }

  dragCrop(e) {
    const doc = this.doc;
    const { W, H } = doc.oriented;
    const p0 = this.local(e.clientX, e.clientY);
    const h = e.target.closest('.crop-h')?.dataset.h || (e.target.closest('.crop-box') ? 'move' : 'new');
    const start = { ...this.cropDraft };
    const r = this.aspect();
    this.drag = {
      move: ev => {
        const p = this.local(ev.clientX, ev.clientY);
        let { x, y, w, h: hh } = start;
        if (h === 'move') {
          x = Math.max(0, Math.min(1 - w, x + p.u - p0.u));
          y = Math.max(0, Math.min(1 - hh, y + p.v - p0.v));
        } else {
          let x0 = x, y0 = y, x1 = x + w, y1 = y + hh;
          const cu = clamp01(p.u), cv = clamp01(p.v);
          if (h === 'new') { x0 = Math.min(p0.u, cu); x1 = Math.max(p0.u, cu); y0 = Math.min(p0.v, cv); y1 = Math.max(p0.v, cv); }
          else {
            if (h.includes('w')) x0 = Math.min(cu, x1 - 0.005);
            if (h.includes('e')) x1 = Math.max(cu, x0 + 0.005);
            if (h.includes('n')) y0 = Math.min(cv, y1 - 0.005);
            if (h.includes('s')) y1 = Math.max(cv, y0 + 0.005);
          }
          if (r) {
            let wPx = (x1 - x0) * W, hPx = (y1 - y0) * H;
            const side = h === 'n' || h === 's' ? 'v' : h === 'e' || h === 'w' ? 'h' : (wPx / hPx > r ? 'h' : 'v');
            if (side === 'h') hPx = wPx / r; else wPx = hPx * r;
            const ax = h.includes('w') || (h === 'new' && p.u < p0.u) ? 'r' : 'l';
            const ay = h.includes('n') || (h === 'new' && p.v < p0.v) ? 'b' : 't';
            // Keep inside the image
            const maxW = ax === 'l' ? (1 - x0) * W : x1 * W, maxH = ay === 't' ? (1 - y0) * H : y1 * H;
            const k = Math.min(1, maxW / wPx, maxH / hPx);
            wPx *= k; hPx *= k;
            if (h === 'n' || h === 's') { const cx = (x0 + x1) / 2; x0 = cx - wPx / W / 2; x1 = cx + wPx / W / 2; }
            if (h === 'e' || h === 'w') { const cy = (y0 + y1) / 2; y0 = cy - hPx / H / 2; y1 = cy + hPx / H / 2; }
            if (ax === 'l') x1 = x0 + wPx / W; else x0 = x1 - wPx / W;
            if (ay === 't') y1 = y0 + hPx / H; else y0 = y1 - hPx / H;
            if (x0 < 0) { x1 -= x0; x0 = 0; } if (x1 > 1) { x0 -= x1 - 1; x1 = 1; }
            if (y0 < 0) { y1 -= y0; y0 = 0; } if (y1 > 1) { y0 -= y1 - 1; y1 = 1; }
          }
          x = x0; y = y0; w = x1 - x0; hh = y1 - y0;
        }
        this.cropDraft = { x, y, w, h: hh };
        this.drawUi();
        emit('cropdraft');
      },
      up: () => {
        const d = this.cropDraft;
        if (d.w * W < 2 || d.h * H < 2) this.cropDraft = start;
        this.drawUi();
        emit('cropdraft');
      },
      cancel: () => { this.cropDraft = start; this.drawUi(); },
    };
  }
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function snap45(ax, ay, u, v, W, H) {
  const dx = (u - ax) * W, dy = (v - ay) * H;
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return [ax + Math.cos(a) * len / W, ay + Math.sin(a) * len / H];
}

function outlineShadow(color, w) {
  const s = [];
  for (let a = 0; a < 16; a++) s.push(`${(Math.cos(a / 8 * Math.PI) * w).toFixed(1)}px ${(Math.sin(a / 8 * Math.PI) * w).toFixed(1)}px 0 ${color}`);
  return s.join(',');
}

/** A small rendered copy of a document (thumbnails, recent files, filter previews). */
export function renderThumb(doc, maxSide, opts = {}) {
  const s = doc.outputSize;
  const k = Math.min(1, maxSide / Math.max(s.w, s.h));
  return renderDoc(doc, { width: s.w * k, height: s.h * k, ...opts, canvas: opts.canvas || document.createElement('canvas') });
}

export { layoutText };

/** The frame of a passport photo has a fixed size: it is outlined but has no handles. */
function isFixedFrame(doc, o) { return !!doc.guide && o.type === 'image' && o.slot; }
