// viewer.js
// The canvas view: pan, zoom and rotate, pen, mouse and finger input, and every tool that works
// directly on the picture. One canvas shows the drawing, a second one the cursor, guides and handles.

import { state, emit, on, setTool, setColor, rememberColor, PAINT_TOOLS } from './store.js';
import { el, toast } from './ui.js';
import { t } from './i18n.js';
import { makeCanvas, blit, clipped, union, intersect, readPixels, rgbToHex, cropCanvas } from './canvas.js';
import { makeStroke, Stroke } from './engine.js';
import { floodMask, growMask, maskToCanvas } from './pixels.js';
import { recognise, shapePoints } from './shapes.js';

const DPR = () => Math.min(3, window.devicePixelRatio || 1);
const MIN_ZOOM = 0.02, MAX_ZOOM = 64;
const TAU = Math.PI * 2;

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.canvas = el('canvas.dv-canvas');
    this.over = el('canvas.dv-over');
    root.append(this.canvas, this.over);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.octx = this.over.getContext('2d');
    this.touches = new Map();
    this.hover = null;          // last pointer position in CSS px
    this.act = null;            // the drag in progress
    this.xf = null;             // the transform in progress
    this.dirty = null;          // screen repaint: null | 'all' | doc rect
    this.ants = 0;
    this.checker = this.makeChecker();
    this.bind();
    new ResizeObserver(() => this.resize()).observe(root);
    on('tool', ({ tool, prev }) => { if (prev === 'transform' && this.xf) this.applyTransform(); this.updateCursor(); this.drawOver(); void tool; });
    on('brush', () => this.drawOver());
    setInterval(() => { if (this.doc?.selection && !this.xf && !document.hidden) { this.ants = (this.ants + 1) % 8; this.drawOver(); } }, 120);
  }

  // ─── Document and view ────────────────────────────────────────────────────

  setDoc(doc) {
    this.cancel();
    if (this.xf) this.cancelTransform();
    this.doc?.removeEventListener('paint', this.onPaint);
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (!doc) return;
    this.onPaint = e => this.repaint(e.detail);
    this.onChange = e => { if (e.detail?.resized) this.fit(); this.drawOver(); };
    doc.addEventListener('paint', this.onPaint);
    doc.addEventListener('change', this.onChange);
    this.resize();
    if (!doc.view) this.fit(); else this.viewChanged();
    this.updateCursor();
  }

  get view() { return this.doc?.view || { z: 1, rot: 0, flip: 1, x: 0, y: 0, fit: true }; }
  get zoom() { return this.view.z; }
  get size() { return { w: this.root.clientWidth, h: this.root.clientHeight }; }

  resize() {
    const { w, h } = this.size, d = DPR();
    if (!w || !h) return;
    const W = Math.round(w * d), H = Math.round(h * d);
    if (this.canvas.width !== W || this.canvas.height !== H) for (const c of [this.canvas, this.over]) { c.width = W; c.height = H; }
    if (this.doc?.view?.fit) this.fit(); else this.repaint();
    this.drawOver();
  }

  /** Document to screen (CSS px). */
  matrix() {
    const v = this.view, { w, h } = this.size;
    return new DOMMatrix().translateSelf(w / 2 + v.x, h / 2 + v.y).rotateSelf(v.rot * 180 / Math.PI).scaleSelf(v.z * v.flip, v.z).translateSelf(-this.doc.w / 2, -this.doc.h / 2);
  }
  toScreen(p, m = this.matrix()) { return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f }; }
  toDoc(x, y) { const m = this.inv ||= this.matrix().invertSelf(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }; }
  local(e) { const r = this.rect ||= this.root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  setView(patch) {
    if (!this.doc) return;
    this.doc.view = { ...this.view, fit: false, ...patch };
    this.viewChanged();
  }
  viewChanged() { this.inv = null; this.rect = null; this.repaint(); this.drawOver(); emit('zoom'); }

  fit() {
    if (!this.doc) return;
    const { w, h } = this.size, v = this.view, c = Math.abs(Math.cos(v.rot)), s = Math.abs(Math.sin(v.rot));
    const bw = this.doc.w * c + this.doc.h * s, bh = this.doc.w * s + this.doc.h * c;
    const mobile = document.body.classList.contains('mobile'), pad = mobile ? 16 : 40, left = mobile ? 0 : 44;   // room for the size and opacity bars
    this.doc.view = { ...v, z: Math.max(MIN_ZOOM, Math.min(8, (w - pad - left) / bw, (h - pad) / bh)), x: left / 2, y: 0, fit: true };
    this.viewChanged();
  }

  /** Zoom and turn around a screen point. */
  zoomAt(factor, sx, sy, turn = 0) {
    const v = this.view, { w, h } = this.size, z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z * factor)), f = z / v.z;
    const dx = v.x + w / 2 - sx, dy = v.y + h / 2 - sy, c = Math.cos(turn), s = Math.sin(turn);
    this.setView({ z, rot: v.rot + turn, x: sx - w / 2 + (dx * c - dy * s) * f, y: sy - h / 2 + (dx * s + dy * c) * f });
  }
  zoomTo(z) { const { w, h } = this.size; this.zoomAt(z / this.zoom, w / 2, h / 2); }
  zoomStep(d) {
    const steps = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
    const z = this.zoom, next = d > 0 ? steps.find(s => s > z * 1.01) : steps.findLast(s => s < z * 0.99);
    if (next) this.zoomTo(next);
  }
  rotateView(deg) { const { w, h } = this.size; this.zoomAt(1, w / 2, h / 2, deg * Math.PI / 180); }
  resetRotation() { this.rotateView(-this.view.rot * 180 / Math.PI); }
  flipView() { const v = this.view; this.setView({ flip: -v.flip, rot: -v.rot, x: -v.x }); }

  // ─── Painting the screen ──────────────────────────────────────────────────

  makeChecker() {
    const c = makeCanvas(16, 16), x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 16, 16);
    x.fillStyle = '#e4e4e9'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    return this.ctx.createPattern(c, 'repeat');
  }

  repaint(rect = null) {
    this.dirty = rect && this.dirty !== 'all' ? union(this.dirty, rect) : 'all';
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  paint() {
    const doc = this.doc, d = this.dirty;
    this.dirty = null;
    if (!doc || !d || !this.canvas.width) return;
    const ctx = this.ctx, k = DPR(), m = new DOMMatrix().scaleSelf(k, k).multiplySelf(this.matrix());
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (d !== 'all') {   // only the part of the screen that shows the changed pixels
      const pts = [[d.x, d.y], [d.x + d.w, d.y], [d.x, d.y + d.h], [d.x + d.w, d.y + d.h]].map(([x, y]) => this.toScreen({ x, y }, m));
      const x0 = Math.floor(Math.min(...pts.map(p => p.x))) - 2, y0 = Math.floor(Math.min(...pts.map(p => p.y))) - 2;
      ctx.beginPath();
      ctx.rect(x0, y0, Math.ceil(Math.max(...pts.map(p => p.x))) + 2 - x0, Math.ceil(Math.max(...pts.map(p => p.y))) + 2 - y0);
      ctx.clip();
    }
    ctx.fillStyle = this.back ||= getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#e3e3e8';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(m);
    const edge = 1 / this.zoom;
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.fillRect(-edge, -edge, doc.w + 2 * edge, doc.h + 2 * edge);
    if (!doc.bg) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, doc.w, doc.h); ctx.clip();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = this.checker;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = this.zoom * k < 3;
    ctx.imageSmoothingQuality = this.zoom * k < 1 ? 'high' : 'low';
    ctx.drawImage(doc.composite, 0, 0);
    ctx.restore();
  }

  themeChanged() { this.back = null; this.repaint(); this.drawOver(); }

  drawOver() {
    if (this.oraf) return;
    this.oraf = requestAnimationFrame(() => { this.oraf = 0; this.paintOver(); });
  }

  paintOver() {
    const ctx = this.octx, doc = this.doc, k = DPR();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.over.width, this.over.height);
    if (!doc) return;
    const m = this.matrix(), M = new DOMMatrix().scaleSelf(k, k).multiplySelf(m), px = 1 / this.zoom;
    ctx.save();
    ctx.setTransform(M);
    this.paintGuides(ctx, px);
    if (doc.selection && !this.xf) this.dashed(ctx, doc.selection.path, px);
    if (this.preview) this.dashed(ctx, this.preview, px);
    ctx.restore();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (this.xf) this.paintHandles(ctx, m);
    if (doc.guides.editing) this.paintGuideHandles(ctx, m);
    if (this.gradLine) { const a = this.toScreen(this.gradLine[0], m), b = this.toScreen(this.gradLine[1], m); this.twoTone(ctx, () => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }); this.knob(ctx, a); this.knob(ctx, b); }
    this.paintCursor(ctx);
  }

  dashed(ctx, path, px) {
    ctx.lineWidth = 1.2 * px;
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.stroke(path);
    ctx.setLineDash([4 * px, 4 * px]);
    ctx.lineDashOffset = -this.ants * px;
    ctx.strokeStyle = '#111';
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  twoTone(ctx, path, w = 1) {
    path(); ctx.lineWidth = w + 1.6; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
    ctx.lineWidth = w; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.stroke();
  }

  knob(ctx, p, r = 5.5) {
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = this.accent ||= getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); ctx.stroke();
  }

  paintGuides(ctx, px) {
    const doc = this.doc, g = doc.guides, { w, h } = doc;
    if (g.grid !== 'none') {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.lineWidth = px;
      ctx.strokeStyle = 'rgba(56,140,220,.42)';
      ctx.beginPath();
      if (g.grid === 'square' || g.grid === 'iso') {
        let s = g.size;
        while (s * this.zoom < 5) s *= 2;
        if (g.grid === 'square') {
          for (let x = s; x < w; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
          for (let y = s; y < h; y += s) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
        } else {
          const dx = s * Math.cos(Math.PI / 6), slope = Math.tan(Math.PI / 6);
          for (let x = dx; x < w; x += dx) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
          for (let y = -Math.ceil(w * slope / s) * s; y < h + w * slope; y += s) { ctx.moveTo(0, y); ctx.lineTo(w, y + w * slope); ctx.moveTo(0, y); ctx.lineTo(w, y - w * slope); }
        }
      } else {
        const R = (w + h) * 4;
        for (const v of g.vp.slice(0, g.grid === 'persp1' ? 1 : 2)) for (let i = 0; i < 48; i++) { const a = i * TAU / 48; ctx.moveTo(v.x, v.y); ctx.lineTo(v.x + Math.cos(a) * R, v.y + Math.sin(a) * R); }
      }
      ctx.stroke();
      if (g.grid.startsWith('persp')) { ctx.strokeStyle = 'rgba(220,60,60,.6)'; ctx.beginPath(); const a = g.vp[0], b = g.grid === 'persp2' ? g.vp[1] : { x: a.x + 1, y: a.y }, s = (b.y - a.y) / (b.x - a.x || 1); ctx.moveTo(0, a.y - a.x * s); ctx.lineTo(w, a.y + (w - a.x) * s); ctx.stroke(); }
      ctx.restore();
    }
    if (g.symmetry !== 'none') {
      const R = (w + h) * 2;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.lineWidth = 1.4 * px;
      ctx.setLineDash([7 * px, 5 * px]);
      ctx.strokeStyle = 'rgba(219,39,119,.75)';
      ctx.beginPath();
      if (g.symmetry === 'vertical' || g.symmetry === 'quad') { ctx.moveTo(g.cx, 0); ctx.lineTo(g.cx, h); }
      if (g.symmetry === 'horizontal' || g.symmetry === 'quad') { ctx.moveTo(0, g.cy); ctx.lineTo(w, g.cy); }
      if (g.symmetry === 'radial') { const n = g.segments * (g.mirror ? 2 : 1); for (let i = 0; i < n; i++) { const a = i * TAU / n - Math.PI / 2; ctx.moveTo(g.cx, g.cy); ctx.lineTo(g.cx + Math.cos(a) * R, g.cy + Math.sin(a) * R); } }
      ctx.stroke();
      ctx.restore();
    }
  }

  guideKnobs() {
    const g = this.doc.guides, out = [];
    if (g.symmetry !== 'none') out.push({ get: () => ({ x: g.cx, y: g.cy }), set: p => { g.cx = p.x; g.cy = p.y; } });
    if (g.grid.startsWith('persp')) for (const v of g.vp.slice(0, g.grid === 'persp1' ? 1 : 2)) out.push({ get: () => v, set: p => { v.x = p.x; v.y = p.y; } });
    return out;
  }
  paintGuideHandles(ctx, m) { for (const k of this.guideKnobs()) this.knob(ctx, this.toScreen(k.get(), m), 8); }

  paintCursor(ctx) {
    const h = this.hover;
    if (this.pick) {
      const { x, y } = this.pick;
      ctx.lineWidth = 14; ctx.strokeStyle = this.pick.color; ctx.beginPath(); ctx.arc(x, y, 34, Math.PI, TAU); ctx.stroke();
      ctx.strokeStyle = state.color; ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,.95)';
      for (const r of [26, 42]) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); }
      this.twoTone(ctx, () => { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); });
      return;
    }
    const tool = this.tempTool || state.tool, b = state.brushes[tool];
    let at = h;
    if (this.sizeHint) { const { w, h: H } = this.size; at = { x: w / 2, y: H / 2 }; }
    if (!at || !b || this.xf || (this.hoverTouch && !this.sizeHint)) return;
    const r = Math.max(0.5, b.size / 2 * this.zoom);
    if (b.engine === 'pixel' && this.zoom >= 3) {
      const p = this.toDoc(at.x, at.y), s = Math.round(b.size), o = Math.floor(s / 2), m = this.matrix();
      const c = [[0, 0], [s, 0], [s, s], [0, s]].map(([i, j]) => this.toScreen({ x: Math.floor(p.x) - o + i, y: Math.floor(p.y) - o + j }, m));
      this.twoTone(ctx, () => { ctx.beginPath(); c.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); });
      return;
    }
    if (r > 2.5) this.twoTone(ctx, () => { ctx.beginPath(); if ((b.roundness || 1) < 1) ctx.ellipse(at.x, at.y, r, Math.max(1, r * b.roundness), ((b.angle || 0) * Math.PI / 180) * this.view.flip + this.view.rot, 0, TAU); else ctx.arc(at.x, at.y, r, 0, TAU); }, 0.9);
    if (r < 7 || this.sizeHint) this.twoTone(ctx, () => { ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = Math.max(4, r + 2); ctx.moveTo(at.x + dx * q, at.y + dy * q); ctx.lineTo(at.x + dx * (q + 4), at.y + dy * (q + 4)); } }, 0.9);
  }

  showSize() { this.sizeHint = true; this.drawOver(); clearTimeout(this.sizeTimer); this.sizeTimer = setTimeout(() => { this.sizeHint = false; this.drawOver(); }, 700); }

  updateCursor() {
    const tool = this.tempTool || state.tool;
    this.root.style.cursor = this.panning ? 'grabbing' : this.spaceDown || tool === 'hand' ? 'grab' : PAINT_TOOLS.includes(tool) ? 'none' : tool === 'transform' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  }

  // ─── Input ────────────────────────────────────────────────────────────────

  bind() {
    const r = this.root;
    r.addEventListener('pointerdown', e => this.down(e));
    r.addEventListener('pointermove', e => this.move(e));
    r.addEventListener('pointerup', e => this.up(e));
    r.addEventListener('pointercancel', e => this.up(e, true));
    r.addEventListener('pointerleave', () => { if (!this.act) { this.hover = null; this.drawOver(); } });
    r.addEventListener('wheel', e => this.wheel(e), { passive: false });
    r.addEventListener('contextmenu', e => { e.preventDefault(); if (this.lastType === 'mouse' && this.doc && !this.act) emit('canvasmenu', { x: e.clientX, y: e.clientY }); });
    r.addEventListener('dblclick', () => { if (this.xf) this.applyTransform({ leave: true }); });
    // Safari's own page zoom gesture must not take over
    for (const n of ['gesturestart', 'gesturechange']) r.addEventListener(n, e => e.preventDefault());
    r.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  }

  wheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    this.rect = null;
    const { x, y } = this.local(e), k = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 300 : 1;
    if (e.ctrlKey || e.metaKey || e.altKey) this.zoomAt(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * k)) * 0.008), x, y);
    else { const v = this.view, sx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, sy = e.shiftKey && !e.deltaX ? 0 : e.deltaY; this.setView({ x: v.x - sx * k, y: v.y - sy * k }); }
  }

  fingerDraws() { const f = state.pen.finger; return f === 'draw' || (f === 'auto' && !state.penSeen); }

  down(e) {
    if (!this.doc) return;
    this.rect = null;
    this.lastType = e.pointerType;
    this.hoverTouch = e.pointerType === 'touch';
    if (e.pointerType === 'pen' && !state.penSeen) { state.penSeen = true; emit('pen'); }
    try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    this.root.focus({ preventScroll: true });
    const p = this.local(e);
    this.hover = p;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, p);
      if (this.pinch) { this.pinch.fingers = Math.max(this.pinch.fingers, this.touches.size); this.startPinch(true); return; }
      if (this.touches.size > 1) {
        // A second finger turns the first one's stroke into a gesture, unless it is already a real stroke
        if (this.act && !this.act.pan && this.act.travel > 24 && performance.now() - this.act.t0 > 350) return;
        this.cancel();
        this.startPinch();
        return;
      }
    }
    if (this.act) return;
    const erasing = e.button === 5 || (e.buttons & 32);
    if (e.button === 2 && e.pointerType === 'mouse') return;
    const wantsPan = e.button === 1 || this.spaceDown || state.tool === 'hand' || (e.pointerType === 'touch' && !this.fingerDraws());
    let tool = state.tool;
    const knob = this.doc.guides.editing && !wantsPan && this.guideKnobs().find(k => { const q = this.toScreen(k.get()); return Math.hypot(q.x - p.x, q.y - p.y) < (this.hoverTouch ? 26 : 13); });
    if (knob) { this.begin(e, { move: q => { knob.set(this.toDoc(q.x, q.y)); this.drawOver(); }, up: () => this.doc.markTouched(), cancel: () => {} }); return; }
    if (wantsPan) { this.startPan(e, p); return; }
    if (erasing) tool = 'eraser';
    else if ((e.altKey || (e.button === 2 && e.pointerType === 'pen')) && ['brush', 'eraser', 'smudge', 'fill', 'gradient', 'shape'].includes(tool)) tool = 'picker';
    this.tempTool = tool !== state.tool ? tool : null;
    const start = { brush: 'startStroke', eraser: 'startStroke', smudge: 'startStroke', fill: 'fillAt', gradient: 'startGradient', shape: 'startShape', text: 'textAt', picker: 'startPick', select: 'startSelect', transform: 'startTransformDrag' }[tool];
    const act = start && this[start](e, p, tool);
    if (act) this.begin(e, act);
    else this.tempTool = null;
    this.drawOver();
  }

  begin(e, act) {
    this.act = Object.assign(act, { id: e.pointerId, t0: performance.now(), travel: 0, last: this.local(e) });
  }

  move(e) {
    if (!this.doc) return;
    const p = this.local(e);
    if (e.pointerType === 'touch') {
      if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, p);
      if (this.pinch) { this.movePinch(); return; }
    }
    this.lastType = e.pointerType;
    this.hover = p;
    this.hoverTouch = e.pointerType === 'touch';
    const a = this.act;
    if (a && a.id === e.pointerId) {
      const list = e.getCoalescedEvents?.() || [];
      for (const q of list.length ? list : [e]) {
        const s = this.local(q);
        a.travel += Math.hypot(s.x - a.last.x, s.y - a.last.y);
        a.last = s;
        if (a.each) a.each(q, s);
      }
      a.move?.(p, e);
    } else if (this.xf) this.root.style.cursor = this.handleAt(p)?.cursor || 'default';
    this.drawOver();
  }

  up(e, cancelled = false) {
    this.touches.delete(e.pointerId);
    if (this.pinch) { if (!this.touches.size) this.endPinch(); else this.startPinch(true); return; }
    const a = this.act;
    if (!a || a.id !== e.pointerId) return;
    this.act = null;
    if (cancelled) a.cancel?.(); else a.up?.(this.local(e), e);
    this.tempTool = null;
    if (e.pointerType === 'touch') this.hover = null;
    this.updateCursor();
    this.drawOver();
  }

  cancel() {
    const a = this.act;
    this.act = null; this.tempTool = null;
    a?.cancel?.();
    this.pick = null; this.preview = null; this.gradLine = null;
    this.updateCursor();
    this.drawOver();
  }

  get busy() { return !!this.act || !!this.pinch || !!this.xf; }

  startPan(e, p) {
    const v = this.view;
    this.panning = true;
    this.updateCursor();
    this.begin(e, { pan: true, move: q => this.setView({ x: v.x + q.x - p.x, y: v.y + q.y - p.y }), up: () => { this.panning = false; }, cancel: () => { this.panning = false; } });
  }

  // Two fingers pan, zoom and turn. A quick two-finger tap undoes, three fingers redo.
  pinchState() {
    const [a, b] = [...this.touches.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x) } : { x: a.x, y: a.y, d: 1, a: 0 };
  }
  startPinch(again = false) {
    const s = this.pinchState(), n = this.touches.size;
    if (again) { this.pinch.prev = s; this.pinch.n = n; return; }
    this.pinch = { prev: s, n, fingers: n, t0: performance.now(), travel: 0, turned: 0 };
  }
  movePinch() {
    const s = this.pinchState(), g = this.pinch, p = g.prev;
    if (this.touches.size !== g.n) { this.startPinch(true); return; }
    let turn = Math.atan2(Math.sin(s.a - p.a), Math.cos(s.a - p.a));
    g.travel += Math.hypot(s.x - p.x, s.y - p.y) + Math.abs(s.d - p.d);
    g.prev = s;
    if (g.travel < 8) return;
    g.turned += turn;
    if (!g.turning) { if (Math.abs(g.turned) > 0.14) g.turning = true; turn = 0; }     // a small wobble doesn't turn the canvas
    const v = this.view;
    this.doc.view = { ...v, x: v.x + s.x - p.x, y: v.y + s.y - p.y };
    this.zoomAt(s.d / p.d, s.x, s.y, turn);
  }
  endPinch() {
    const g = this.pinch;
    this.pinch = null;
    const v = this.view, near = Math.round(v.rot / (Math.PI / 2)) * Math.PI / 2;
    if (g.turning && Math.abs(v.rot - near) < 0.06) this.rotateView((near - v.rot) * 180 / Math.PI);
    if (g.travel < 14 && performance.now() - g.t0 < 350) emit(g.fingers >= 3 ? 'redo' : 'undo');
  }

  // ─── Painting ─────────────────────────────────────────────────────────────

  /** The active layer if it can be changed, otherwise a message. */
  paintable() {
    const l = this.doc.active;
    if (!l) return null;
    if (l.locked) { toast(t('This layer is locked.'), { kind: 'warn', action: { label: t('Unlock'), run: () => this.doc.change('Unlock layer', () => { l.locked = false; }) } }); return null; }
    if (!l.visible) { toast(t('This layer is hidden.'), { kind: 'warn', action: { label: t('Show'), run: () => this.doc.change('Show layer', () => { l.visible = true; }) } }); return null; }
    return l;
  }

  pressure(e, s, act) {
    if (e.pointerType === 'pen') return Math.pow(Math.max(0.01, e.pressure || 0.01), state.pen.gamma);
    if (!state.pen.simulate) return 0.75;
    // Without a pen, slow is heavy and fast is light
    const dt = Math.max(1, e.timeStamp - (act.pt ?? e.timeStamp - 8)), v = act.ps ? Math.hypot(s.x - act.ps.x, s.y - act.ps.y) / dt : 0;
    act.ps = s; act.pt = e.timeStamp;
    act.v = act.v === undefined ? 0.4 : act.v + (v - act.v) * 0.18;
    return Math.max(0.32, Math.min(0.95, 0.95 - act.v * 0.24));
  }

  tilt(e) {
    if (e.pointerType !== 'pen') return 0;
    if (e.tiltX || e.tiltY) return Math.min(1, Math.hypot(e.tiltX, e.tiltY) / 65);
    return e.altitudeAngle !== undefined && e.altitudeAngle > 0 ? Math.max(0, Math.min(1, 1 - e.altitudeAngle / 1.2)) : 0;
  }

  setLive(stroke, layer) { this.doc.live = stroke?.live ? { layer, draw: (ctx, r) => stroke.draw(ctx, r) } : null; }

  startStroke(e, p, tool) {
    const doc = this.doc, layer = this.paintable();
    if (!layer) return null;
    if (tool === 'eraser' && layer.alphaLock) { toast(t('Transparency is locked on this layer, so nothing can be erased.'), { kind: 'warn' }); return null; }
    const brush = state.brushes[tool], pen = e.pointerType === 'pen';
    const stroke = makeStroke(doc, layer, brush, { color: state.color, erase: tool === 'eraser', smudge: tool === 'smudge', simulated: !pen && state.pen.simulate, seed: (Date.now() & 0xffffff) + 1 });
    this.setLive(stroke, layer);
    const act = { stroke, layer };
    const point = (q, s) => ({ ...this.toDoc(s.x, s.y), p: this.pressure(q, s, act), tilt: this.tilt(q), t: q.timeStamp });
    const first = point(e, p);
    if (e.shiftKey && this.lastEnd && this.lastEnd.doc === doc) { stroke.noTaper = true; stroke.add({ ...this.lastEnd.p, p: first.p, t: first.t - 40 }); }   // Shift+click: straight line from the last stroke
    stroke.add(first);
    const assist = doc.guides.assist && doc.guides.grid !== 'none' ? { a: first, dir: null } : null;
    const show = () => { const r = stroke.flush(); if (r) doc.invalidate(r); };
    show();
    let queued = 0, shaped = null, last = first;
    const later = () => { queued ||= requestAnimationFrame(() => { queued = 0; if (this.act === act) show(); }); };
    const canShape = state.pen.quickShape && tool === 'brush' && brush.engine !== 'pixel' && stroke.live;
    const hold = () => {
      if (this.act !== act || act.travel < 30) return;
      const s = recognise(stroke.raw);
      if (!s) return;
      shaped = s;
      this.drawPoints(stroke, s.points, Math.max(0.5, stroke.raw.reduce((q, r) => q + r.p, 0) / stroke.raw.length));
      show();
      navigator.vibrate?.(8);
      emit('status', t({ line: 'Straightened to a line', ellipse: 'Snapped to an ellipse', triangle: 'Snapped to a triangle', rect: 'Snapped to a rectangle', polyline: 'Straightened the corners' }[s.kind]));
    };
    let still = p;
    act.each = (q, s) => {
      if (shaped) {
        if (shaped.kind === 'line') { shaped.points[1] = this.toDoc(s.x, s.y); this.drawPoints(stroke, shapePoints('line', shaped.points[0], shaped.points[1], { shift: q.shiftKey }), 0.7); }
        return;
      }
      let pt = point(q, s);
      if (assist) {
        const dx = pt.x - assist.a.x, dy = pt.y - assist.a.y;
        if (!assist.dir) { if (Math.hypot(dx, dy) * this.zoom < 9) return; assist.dir = this.assistDir(assist.a, dx, dy); }
        const u = dx * assist.dir.x + dy * assist.dir.y;
        pt = { ...pt, x: assist.a.x + assist.dir.x * u, y: assist.a.y + assist.dir.y * u };
      }
      last = pt;
      stroke.add(pt);
      if (canShape && !assist && Math.hypot(s.x - still.x, s.y - still.y) > 5) { still = s; clearTimeout(act.timer); act.timer = setTimeout(hold, 650); }
    };
    act.move = later;
    act.up = () => {
      clearTimeout(act.timer);
      const r = shaped ? stroke.flush() : stroke.finish();
      if (r) doc.invalidate(r);
      this.lastEnd = { doc, p: { x: last.x, y: last.y } };
      this.commitStroke(stroke, layer, { brush: 'Brush stroke', eraser: 'Erase', smudge: 'Smudge' }[tool]);
      if (tool === 'brush') rememberColor(state.color);
    };
    act.cancel = () => { clearTimeout(act.timer); this.dropStroke(stroke); };
    return act;
  }

  assistDir(a, dx, dy) {
    const g = this.doc.guides, ang = d => ({ x: Math.cos(d * Math.PI / 180), y: Math.sin(d * Math.PI / 180) });
    const to = v => { const l = Math.hypot(v.x - a.x, v.y - a.y) || 1; return { x: (v.x - a.x) / l, y: (v.y - a.y) / l }; };
    const dirs = { square: [ang(0), ang(90)], iso: [ang(30), ang(90), ang(150)], persp1: [ang(0), ang(90), to(g.vp[0])], persp2: [ang(90), to(g.vp[0]), to(g.vp[1])] }[g.grid];
    return dirs.reduce((best, d) => (Math.abs(d.x * dx + d.y * dy) > Math.abs(best.x * dx + best.y * dy) ? d : best));
  }

  /** Replace what a stroke has drawn with an exact outline. */
  drawPoints(stroke, points, p = 0.8) {
    stroke.reset();
    stroke.ended = true;
    stroke.noTaper = true;
    stroke.polyline(points, p);
  }

  commitStroke(stroke, layer, label) {
    const doc = this.doc, r = stroke.area();
    doc.live = null;
    if (r) {
      if (stroke.live) doc.pixels(label, layer, r, (ctx, q) => stroke.draw(ctx, q));
      else doc.recordPixels(label, layer, r, stroke.before);
      if (stroke.prevBounds) doc.invalidate(stroke.prevBounds);
    }
    stroke.dispose();
  }

  dropStroke(stroke) {
    const doc = this.doc, r = union(stroke.area(), stroke.prevBounds);
    doc.live = null;
    if (!stroke.live) stroke.revert();
    stroke.dispose();
    if (r) doc.invalidate(r);
  }

  // ─── Shapes, gradient, fill, text ─────────────────────────────────────────

  startShape(e, p) {
    const doc = this.doc, layer = this.paintable();
    if (!layer) return null;
    const { kind, mode } = state.opts.shape, a = this.toDoc(p.x, p.y);
    const own = state.brushes.brush, brush = own.engine === 'mix' ? { ...own, engine: 'stamp' } : own;
    const stroke = new Stroke(doc, layer, brush, { color: state.color });
    stroke.noTaper = true;
    this.setLive(stroke, layer);
    const draw = (q, ev) => {
      const pts = shapePoints(kind, a, this.toDoc(q.x, q.y), { shift: ev.shiftKey, alt: ev.altKey });
      stroke.reset();
      stroke.ended = true;
      if (kind !== 'line' && mode === 'filled') {
        const path = new Path2D(), xs = pts.map(o => o.x), ys = pts.map(o => o.y);
        pts.forEach((o, i) => (i ? path.lineTo(o.x, o.y) : path.moveTo(o.x, o.y)));
        path.closePath();
        const x = Math.min(...xs), y = Math.min(...ys);
        stroke.fillShape(path, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
      } else stroke.polyline(pts, 1);
      const r = stroke.flush();
      if (r) doc.invalidate(r);
    };
    return { move: draw, up: (q, ev) => { if (this.lastTravel(p, q) < 2) { this.dropStroke(stroke); return; } draw(q, ev); this.commitStroke(stroke, layer, 'Shape'); rememberColor(state.color); }, cancel: () => this.dropStroke(stroke) };
  }
  lastTravel(p, q) { return Math.hypot(q.x - p.x, q.y - p.y); }

  startGradient(e, p) {
    const doc = this.doc, layer = this.paintable();
    if (!layer) return null;
    const { kind, to } = state.opts.gradient, a = this.toDoc(p.x, p.y);
    let b = a;
    const area = doc.selection?.bounds || doc.full;
    const draw = (ctx, r) => {
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return;
      const tmp = doc.scratch('tmp'), x = tmp.getContext('2d');
      const g = kind === 'radial' ? x.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y)) : x.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, state.color);
      g.addColorStop(1, to === 'transparent' ? `${state.color}00` : state.color2);
      clipped(x, r, () => { x.clearRect(r.x, r.y, r.w, r.h); x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h); if (doc.selection) { x.globalCompositeOperation = 'destination-in'; blit(x, doc.selection.mask, r); } });
      ctx.globalCompositeOperation = layer.alphaLock ? 'source-atop' : 'source-over';
      blit(ctx, tmp, r);
      ctx.globalCompositeOperation = 'source-over';
    };
    doc.live = { layer, draw };
    this.gradLine = [a, a];
    const finish = () => { doc.live = null; this.gradLine = null; doc.invalidate(area); };
    return {
      move: (q, ev) => { b = this.toDoc(q.x, q.y); if (ev.shiftKey) b = shapePoints('line', a, b, { shift: true })[1]; this.gradLine = [a, b]; doc.invalidate(area); },
      up: () => { finish(); if (Math.hypot(b.x - a.x, b.y - a.y) * this.zoom > 3) { doc.pixels('Gradient', layer, area, draw); rememberColor(state.color); } },
      cancel: finish,
    };
  }

  fillAt(e, p) {
    const doc = this.doc, layer = this.paintable();
    if (!layer) return null;
    const q = this.toDoc(p.x, p.y), x = Math.floor(q.x), y = Math.floor(q.y);
    if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return null;
    const o = state.opts.fill, img = readPixels(o.allLayers ? doc.composite : layer.canvas, doc.full);
    const mask = maskToCanvas(growMask(floodMask(img, x, y, o.tolerance, o.contiguous !== false), doc.w, doc.h, o.grow || 0), doc.w, doc.h);
    const mx = mask.getContext('2d');
    mx.globalCompositeOperation = 'source-in';
    mx.fillStyle = state.color;
    mx.fillRect(0, 0, doc.w, doc.h);
    if (doc.selection) { mx.globalCompositeOperation = 'destination-in'; mx.drawImage(doc.selection.mask, 0, 0); }
    const box = this.maskBounds(mask);
    if (!box) return null;
    doc.pixels('Fill', layer, box, (ctx, r) => { ctx.globalCompositeOperation = layer.alphaLock ? 'source-atop' : 'source-over'; blit(ctx, mask, r); });
    rememberColor(state.color);
    return null;
  }

  maskBounds(c) { return this.doc.contentBounds({ canvas: c }); }

  textAt(e, p) { emit('textat', this.toDoc(p.x, p.y)); return null; }

  // ─── Eyedropper ───────────────────────────────────────────────────────────

  startPick(e, p) {
    const read = q => {
      const d = this.toDoc(q.x, q.y), x = Math.floor(d.x), y = Math.floor(d.y);
      if (x < 0 || y < 0 || x >= this.doc.w || y >= this.doc.h) { this.pick = null; return; }
      const c = readPixels(this.doc.composite, { x, y, w: 1, h: 1 }).data;
      this.pick = c[3] ? { ...q, color: rgbToHex(c[0], c[1], c[2]) } : null;
    };
    read(p);
    return { move: read, up: () => { if (this.pick) { setColor(this.pick.color); rememberColor(this.pick.color); } this.pick = null; }, cancel: () => { this.pick = null; } };
  }

  // ─── Selection ────────────────────────────────────────────────────────────

  /** mode: new | add | sub | cross. drawMask(ctx) paints the new area in black. */
  select(label, mode, drawMask) {
    const doc = this.doc, old = doc.selection, m = makeCanvas(doc.w, doc.h), x = m.getContext('2d');
    if (mode === 'new' || !old) { if (mode === 'sub' || mode === 'cross') return; drawMask(x); }
    else {
      x.drawImage(old.mask, 0, 0);
      x.globalCompositeOperation = { add: 'source-over', sub: 'destination-out', cross: 'destination-in' }[mode];
      const part = makeCanvas(doc.w, doc.h);
      drawMask(part.getContext('2d'));
      x.drawImage(part, 0, 0);
    }
    const sel = doc.selectionFrom(m);
    if (!sel && !old) return;
    doc.change(label, () => { doc.selection = sel; });
  }

  startSelect(e, p) {
    const doc = this.doc, o = state.opts.select, mode = e.shiftKey ? 'add' : e.altKey ? 'sub' : o.mode, a = this.toDoc(p.x, p.y);
    if (o.kind === 'wand') {
      const x = Math.floor(a.x), y = Math.floor(a.y);
      if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) { if (doc.selection) this.deselect(); return null; }
      const img = readPixels(state.opts.fill.allLayers ? doc.composite : doc.active.canvas, doc.full);
      const m = maskToCanvas(floodMask(img, x, y, o.tolerance), doc.w, doc.h);
      this.select('Magic wand', mode, c => c.drawImage(m, 0, 0));
      return null;
    }
    const pts = [a];
    const path = (q, ev) => {
      const s = new Path2D(), b = this.toDoc(q.x, q.y);
      if (o.kind === 'lasso') { pts.forEach((r, i) => (i ? s.lineTo(r.x, r.y) : s.moveTo(r.x, r.y))); s.closePath(); return s; }
      const square = ev?.shiftKey && !e.shiftKey, c = shapePoints(o.kind, a, b, { shift: square });
      if (o.kind === 'rect') c.forEach(r => { r.x = Math.round(r.x); r.y = Math.round(r.y); });
      c.forEach((r, i) => (i ? s.lineTo(r.x, r.y) : s.moveTo(r.x, r.y)));
      s.closePath();
      return s;
    };
    return {
      each: (ev, s) => { if (o.kind === 'lasso') pts.push(this.toDoc(s.x, s.y)); },
      move: (q, ev) => { this.preview = path(q, ev); },
      up: (q, ev) => {
        this.preview = null;
        if (Math.hypot(q.x - p.x, q.y - p.y) < 3 && pts.length < 6) { if (mode === 'new' && doc.selection) this.deselect(); return; }
        const s = path(q, ev);
        this.select({ rect: 'Rectangle selection', ellipse: 'Ellipse selection', lasso: 'Lasso selection' }[o.kind], mode, c => c.fill(s));
      },
      cancel: () => { this.preview = null; },
    };
  }

  deselect() { const d = this.doc; if (d?.selection) d.change('Deselect', () => { d.selection = null; }); }
  selectAll() { this.select('Select all', 'new', c => c.fillRect(0, 0, this.doc.w, this.doc.h)); }
  invertSelection() {
    const old = this.doc.selection;
    if (!old) { this.selectAll(); return; }
    this.select('Invert selection', 'new', c => { c.fillRect(0, 0, this.doc.w, this.doc.h); c.globalCompositeOperation = 'destination-out'; c.drawImage(old.mask, 0, 0); });
  }
  selectLayerContent() { const l = this.doc.active; if (l) this.select('Select layer content', 'new', c => c.drawImage(l.canvas, 0, 0)); }

  /** The selected part of the active layer (or all of it) as its own canvas. */
  cutout(layer = this.doc.active) {
    const doc = this.doc, sel = doc.selection, box = doc.contentBounds(layer, sel?.bounds || null);
    if (!box) return null;
    const c = cropCanvas(layer.canvas, box), x = c.getContext('2d');
    if (sel) { x.globalCompositeOperation = 'destination-in'; x.drawImage(sel.mask, -box.x, -box.y); }
    return { canvas: c, box };
  }

  // ─── Transform ────────────────────────────────────────────────────────────

  /** Start moving the selected pixels, or a new picture on its own layer (opts.canvas). */
  startTransform(opts = {}) {
    if (this.xf) return true;
    const doc = this.doc, layer = doc && this.paintable();
    if (!layer) return false;
    const sel = opts.canvas ? null : doc.selection;
    const cut = opts.canvas ? { canvas: opts.canvas, box: opts.box } : this.cutout(layer);
    if (!cut) { toast(t(sel ? 'There is nothing on this layer inside the selection.' : 'This layer is empty.'), { kind: 'warn' }); return false; }
    const { box } = cut;
    this.xf = { layer, sel, src: cut.canvas, sw: cut.canvas.width, sh: cut.canvas.height, cx: box.x + box.w / 2, cy: box.y + box.h / 2, sx: box.w / cut.canvas.width, sy: box.h / cut.canvas.height, rot: 0, origin: opts.canvas ? null : box, label: opts.label || 'Transform', added: !!opts.canvas, prevActive: opts.prevActive || null };
    this.xf.start = JSON.stringify(this.xfParams());
    doc.live = { layer, draw: (ctx, r) => this.drawTransform(ctx, r) };
    this.touchTransform();
    emit('transform');
    return true;
  }

  xfParams() { const { cx, cy, sx, sy, rot } = this.xf; return { cx, cy, sx, sy, rot }; }
  xfMatrix(x = this.xf) { return new DOMMatrix().translateSelf(x.cx, x.cy).rotateSelf(x.rot * 180 / Math.PI).scaleSelf(x.sx, x.sy).translateSelf(-x.sw / 2, -x.sh / 2); }
  xfCorners() { const m = this.xfMatrix(), { sw, sh } = this.xf; return [[0, 0], [sw, 0], [sw, sh], [0, sh]].map(([x, y]) => this.toScreen({ x, y }, m)); }
  xfBounds() { const c = this.xfCorners(), x = Math.min(...c.map(p => p.x)), y = Math.min(...c.map(p => p.y)); return { x: x - 2, y: y - 2, w: Math.max(...c.map(p => p.x)) - x + 4, h: Math.max(...c.map(p => p.y)) - y + 4 }; }

  drawTransform(ctx, r) {
    const x = this.xf;
    if (x.origin) {
      const o = intersect(x.origin, r);
      if (o) { if (x.sel) { ctx.globalCompositeOperation = 'destination-out'; blit(ctx, x.sel.mask, o); ctx.globalCompositeOperation = 'source-over'; } else ctx.clearRect(o.x, o.y, o.w, o.h); }
    }
    ctx.save();
    ctx.setTransform(this.xfMatrix());
    const exact = Math.abs(x.sx) === 1 && Math.abs(x.sy) === 1 && x.rot === 0;
    ctx.imageSmoothingEnabled = !exact && !(state.brushes.brush.engine === 'pixel' && this.doc.w <= 512);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.xfSource(), 0, 0, x.sw, x.sh);
    ctx.restore();
  }

  /** For strong reductions use a half-size copy, so nothing gets jagged. */
  xfSource() {
    const x = this.xf, s = Math.max(Math.abs(x.sx), Math.abs(x.sy));
    let lv = 0;
    while (s * (1 << (lv + 1)) <= 1 && lv < 6) lv++;
    x.mips ||= [x.src];
    while (x.mips.length <= lv) { const p = x.mips.at(-1), c = makeCanvas(p.width / 2, p.height / 2), k = c.getContext('2d'); k.imageSmoothingQuality = 'high'; k.drawImage(p, 0, 0, c.width, c.height); x.mips.push(c); }
    return x.mips[lv];
  }

  touchTransform() {
    const x = this.xf, b = this.xfBounds();
    this.doc.invalidate(union(union(b, x.shown), x.origin));
    x.shown = b;
    this.drawOver();
    emit('xfchange');
  }
  setTransform(patch) { if (!this.xf) return; Object.assign(this.xf, patch); this.touchTransform(); }
  flipTransform(axis) { const x = this.xf; if (x) this.setTransform(axis === 'x' ? { sx: -x.sx, rot: -x.rot } : { sy: -x.sy, rot: -x.rot }); }

  handles() {
    const c = this.xfCorners().map(p => this.toScreen(p)), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const mx = mid(c[0], c[2]), top = mid(c[0], c[1]), l = Math.hypot(top.x - mx.x, top.y - mx.y) || 1;
    const up = l < 1 ? { x: 0, y: -1 } : { x: (top.x - mx.x) / l, y: (top.y - mx.y) / l };
    const list = [];
    [[0, -1, -1], [1, 1, -1], [2, 1, 1], [3, -1, 1]].forEach(([i, u, v]) => list.push({ ...c[i], u, v }));
    [[0, 1, 0, -1], [1, 2, 1, 0], [2, 3, 0, 1], [3, 0, -1, 0]].forEach(([i, j, u, v]) => list.push({ ...mid(c[i], c[j]), u, v }));
    const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
    for (const h of list) { const a = Math.atan2(h.y - mx.y, h.x - mx.x); h.cursor = cursors[((Math.round(a / (Math.PI / 4)) % 4) + 4) % 4]; }
    list.push({ x: top.x + up.x * 28, y: top.y + up.y * 28, rotate: true, cursor: 'grab' });
    return { list, corners: c, top };
  }

  paintHandles(ctx) {
    const { list, corners, top } = this.handles();
    this.twoTone(ctx, () => { ctx.beginPath(); corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); });
    this.twoTone(ctx, () => { ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(list.at(-1).x, list.at(-1).y); });
    for (const h of list) this.knob(ctx, h, this.lastType === 'touch' ? 9 : 5.5);
  }

  handleAt(p) {
    const reach = this.hoverTouch ? 24 : 11, { list, corners } = this.handles();
    const hit = list.find(h => Math.hypot(h.x - p.x, h.y - p.y) < reach);
    if (hit) return hit;
    const path = new Path2D();
    corners.forEach((c, i) => (i ? path.lineTo(c.x, c.y) : path.moveTo(c.x, c.y)));
    path.closePath();
    this.octx.save(); this.octx.setTransform(1, 0, 0, 1, 0, 0);
    const inside = this.octx.isPointInPath(path, p.x, p.y);
    this.octx.restore();
    return inside ? { move: true, cursor: 'move' } : null;
  }

  startTransformDrag(e, p) {
    if (!this.xf && !this.startTransform()) return null;
    const x = this.xf, old = this.xfParams(), a = this.toDoc(p.x, p.y), h = this.handleAt(p) || { rotate: true };
    const back = () => { if (this.xf) this.setTransform(old); };
    if (h.move) return { move: (q, ev) => { const b = this.toDoc(q.x, q.y); let dx = b.x - a.x, dy = b.y - a.y; if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } this.setTransform({ cx: old.cx + Math.round(dx), cy: old.cy + Math.round(dy) }); }, cancel: back };
    if (h.rotate) {
      const a0 = Math.atan2(a.y - old.cy, a.x - old.cx);
      return { move: (q, ev) => { const b = this.toDoc(q.x, q.y); let r = old.rot + Math.atan2(b.y - old.cy, b.x - old.cx) - a0; const st = Math.PI / 12, near = Math.round(r / (Math.PI / 2)) * Math.PI / 2; if (ev.shiftKey) r = Math.round(r / st) * st; else if (Math.abs(r - near) < 0.025) r = near; this.setTransform({ rot: r }); }, cancel: back };
    }
    const c = Math.cos(old.rot), s = Math.sin(old.rot), hw = old.sx * x.sw / 2, hh = old.sy * x.sh / 2;
    return {
      move: (q, ev) => {
        const b = this.toDoc(q.x, q.y), centre = ev.altKey;
        // Pointer in the frame of the box, measured from the opposite side (or the centre)
        const ox = centre ? 0 : -h.u * hw, oy = centre ? 0 : -h.v * hh, dx = b.x - old.cx, dy = b.y - old.cy;
        const lx = dx * c + dy * s - ox, ly = -dx * s + dy * c - oy, k = centre ? 1 : 2;
        let fx = h.u ? lx / (h.u * hw * k) : 1, fy = h.v ? ly / (h.v * hh * k) : 1;
        if (h.u && h.v && !ev.shiftKey) { const f = Math.abs(fx) > Math.abs(fy) ? fx : fy; fx = Math.sign(fx || 1) * Math.abs(f); fy = Math.sign(fy || 1) * Math.abs(f); }
        const min = v => (Math.abs(v) < 0.002 ? 0.002 : v);
        fx = min(fx); fy = min(fy);
        const mx = ox - ox * fx, my = oy - oy * fy;
        this.setTransform({ sx: old.sx * fx, sy: old.sy * fy, cx: old.cx + mx * c - my * s, cy: old.cy + mx * s + my * c });
      },
      cancel: back,
    };
  }

  applyTransform({ leave = false } = {}) {
    const x = this.xf, doc = this.doc;
    if (!x) return;
    const changed = x.added || JSON.stringify(this.xfParams()) !== x.start;
    doc.live = null;
    if (changed) {
      const area = union(this.xfBounds(), x.origin);
      let sel = null;
      if (x.sel) {
        const part = cropCanvas(x.sel.mask, x.origin), m = makeCanvas(doc.w, doc.h), c = m.getContext('2d');
        c.setTransform(this.xfMatrix());
        c.drawImage(part, 0, 0, x.sw, x.sh);
        sel = doc.selectionFrom(m);
      }
      const paint = (ctx, r) => this.drawTransform(ctx, r);
      if (!doc.pixels(x.label, x.layer, area, paint, { also: x.sel ? d => { d.selection = sel; } : x.added ? () => {} : null })) doc.invalidate();
      if (x.added) { const b = doc.undoStack.at(-1).before; b.layers = b.layers.filter(q => q.l !== x.layer); b.activeId = x.prevActive; }   // one step: new layer and picture
    } else doc.invalidate(union(this.xfBounds(), x.origin));
    this.xf = null;
    this.updateCursor();
    this.drawOver();
    emit('transform');
    if (leave && state.tool === 'transform') setTool('brush');
  }

  cancelTransform({ leave = false } = {}) {
    const x = this.xf, doc = this.doc;
    if (!x) return;
    const area = union(union(this.xfBounds(), x.shown), x.origin);
    doc.live = null;
    this.xf = null;
    doc.invalidate(area);
    this.drawOver();
    emit('transform');
    if (x.added) {   // the picture that was being placed goes away with its layer
      doc.layers = doc.layers.filter(l => l !== x.layer);
      doc.activeId = doc.layers.some(l => l.id === x.prevActive) ? x.prevActive : doc.layers.at(-1).id;
      doc.emitChange({ structure: true });
    }
    if (leave && state.tool === 'transform') setTool('brush');
  }

  nudge(dx, dy) { const x = this.xf; if (x) this.setTransform({ cx: x.cx + dx, cy: x.cy + dy }); }
}
