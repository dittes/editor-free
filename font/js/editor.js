// editor.js
// The glyph editor: one canvas with metrics lines, outline, nodes and handles, plus the
// drawing tools (pen, brush, rectangle, ellipse). Units are font units with y up.

import { state, options, on, emit, setTool } from './store.js';
import { el, showMenu } from './ui.js';
import { t } from './i18n.js';
import { fitCanvas, cssVar } from './grid.js';
import { trace, bounds, nearest, insertNode, node, cloneContours, transform, around, rectContour, ellipseContour, strokeToContours, smoothStroke, paintStroke, isHole, area, reverse } from './outline.js';

const key = (c, n) => `${c}:${n}`;
const parse = k => k.split(':').map(Number);
const MARK = /\p{M}/u;

export class GlyphEditor {
  constructor(root, actions) {
    this.actions = actions;
    this.canvas = el('canvas.ed-canvas');
    this.hint = el('div.ed-hint', { hidden: true });
    this.root = el('div.ed', { tabindex: 0, role: 'application', 'aria-label': t('Glyph editor') }, this.canvas, this.hint);
    root.append(this.root);
    this.view = { s: 0.5, ox: 100, oy: 500, mode: 'fit' };
    this.sel = new Set(); this.comp = -1; this.hover = null; this.guides = [];
    this.pointers = new Map(); this.drag = null; this.pen = null;
    this.touched = false;            // drawn on since the glyph was opened (for automatic spacing)
    const r = this.root;
    r.addEventListener('pointerdown', e => this.down(e));
    r.addEventListener('pointermove', e => this.move(e));
    r.addEventListener('pointerup', e => this.up(e));
    r.addEventListener('pointercancel', e => { this.pointers.delete(e.pointerId); this.cancel(); });
    r.addEventListener('pointerleave', () => { this.hover = null; this.mouse = null; this.draw(); });
    r.addEventListener('dblclick', e => this.dbl(e));
    r.addEventListener('wheel', e => this.wheel(e), { passive: false });
    r.addEventListener('contextmenu', e => { e.preventDefault(); if (this.long) return; this.pickAt(e); showMenu(this.actions.nodeMenu(), e.clientX, e.clientY); });
    new ResizeObserver(() => { if (this.view.mode === 'fit') this.fit(); else this.draw(); }).observe(r);
    on('theme', () => this.draw());
    on('options', () => this.draw());
    on('tool', () => { this.finishPen(); this.guides = []; this.root.dataset.tool = state.tool; this.showHint(); this.draw(); });
    this.root.dataset.tool = state.tool;
  }

  get doc() { return state.active; }
  get g() { return this.doc && state.glyph !== null ? this.doc.byId(state.glyph) : null; }
  get contours() { return this.g ? this.doc.outline(this.g).contours : []; }

  open() {
    this.sel.clear(); this.comp = -1; this.pen = null; this.touched = false; this.guides = [];
    if (this.view.mode === 'fit') this.fit(); else this.draw();
    this.showHint();
    emit('nodes');
  }
  showHint() {
    const g = this.g;
    const text = !g || state.mode !== 'edit' ? '' : state.tool === 'pen' ? t('Click for corners, drag for curves. Click the first point to close the shape.')
      : state.tool === 'brush' ? t('Draw the letter with your mouse, finger or pen.')
      : this.doc.isEmpty(g) && state.tool === 'select' && !g.unicodes.some(u => /\p{Z}|\p{Cf}/u.test(String.fromCodePoint(u))) ? t('This glyph is empty. Pick the pen, the brush or a shape to draw it.') : '';
    this.hint.textContent = text; this.hint.hidden = !text;
  }
  /** Forget selected nodes that no longer exist (after undo or an operation). */
  sync() {
    const cs = this.contours;
    for (const k of [...this.sel]) { const [c, n] = parse(k); if (!cs[c]?.n[n]) this.sel.delete(k); }
    if (this.g && !this.doc.outline(this.g).comps[this.comp]) this.comp = -1;
    if (this.pen && !cs[this.pen.c]?.open) this.pen = null;
    this.showHint(); this.draw();
    emit('nodes');
  }

  // ─── View ──────────────────────────────────────────────────────────────────

  X(x) { return this.view.ox + x * this.view.s; }
  Y(y) { return this.view.oy - y * this.view.s; }
  U(px, py) { return [(px - this.view.ox) / this.view.s, (this.view.oy - py) / this.view.s]; }
  pos(e) { const r = this.rect ||= this.root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  fit() {
    const w = this.root.clientWidth, h = this.root.clientHeight, g = this.g;
    if (!w || !g) return;
    const m = this.doc.metrics, b = this.doc.box(g);
    let x0 = Math.min(0, b?.x0 ?? 0), x1 = Math.max(g.width, b?.x1 ?? 0, m.upm * 0.3), y0 = Math.min(m.descender, b?.y0 ?? 0), y1 = Math.max(m.ascender, b?.y1 ?? 0);
    if (!g.width) { x0 = Math.min(x0, -m.upm * 0.35); x1 = Math.max(x1, m.upm * 0.35); }
    const s = Math.min((w - 110) / (x1 - x0), (h - 60) / (y1 - y0));
    this.view = { s, ox: w / 2 - (x0 + x1) / 2 * s, oy: h / 2 + (y0 + y1) / 2 * s, mode: 'fit' };
    this.draw(); emit('zoom');
  }
  zoomTo(s, px = this.root.clientWidth / 2, py = this.root.clientHeight / 2) {
    s = Math.max(0.02, Math.min(24, s));
    const [x, y] = this.U(px, py);
    this.view = { s, ox: px - x * s, oy: py + y * s, mode: 'custom' };
    this.draw(); emit('zoom');
  }
  zoomStep(dir) { this.zoomTo(this.view.s * (dir > 0 ? 1.25 : 0.8)); }
  wheel(e) {
    e.preventDefault();
    const [px, py] = this.pos(e);
    if (e.ctrlKey || e.metaKey) this.zoomTo(this.view.s * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.004)), px, py);
    else { const k = e.deltaMode ? 20 : 1; this.view = { ...this.view, ox: this.view.ox - (e.shiftKey ? e.deltaY : e.deltaX) * k, oy: this.view.oy - (e.shiftKey ? 0 : e.deltaY) * k, mode: 'custom' }; this.draw(); }
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  paint() {
    const w = this.root.clientWidth, h = this.root.clientHeight, g = this.g;
    this.rect = null;
    if (!w || !h || !g) return;
    const ctx = fitCanvas(this.canvas, w, h), { doc } = this, m = doc.metrics, { s } = this.view;
    const C = { bg: cssVar('--ed-paper'), line: cssVar('--ed-line'), base: cssVar('--ed-base'), text: cssVar('--text-3'), ink: cssVar('--ed-ink'), fill: cssVar('--ed-fill'), acc: cssVar('--accent'), node: cssVar('--ed-node'), handle: cssVar('--ed-handle'), smooth: cssVar('--ed-smooth'), ghost: cssVar('--ed-ghost'), guide: cssVar('--ed-guide') };
    const font = getComputedStyle(document.body).fontFamily, px = v => Math.round(v) + 0.5;
    // paper between the side bearings
    ctx.fillStyle = C.bg; ctx.fillRect(this.X(0), 0, g.width * s, h);
    if (s > 6) {                                      // unit grid when zoomed in
      ctx.beginPath(); ctx.strokeStyle = C.line; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
      const [ux0, uy1] = this.U(0, 0), [ux1, uy0] = this.U(w, h);
      for (let x = Math.ceil(ux0); x < ux1; x++) { ctx.moveTo(px(this.X(x)), 0); ctx.lineTo(px(this.X(x)), h); }
      for (let y = Math.ceil(uy0); y < uy1; y++) { ctx.moveTo(0, px(this.Y(y))); ctx.lineTo(w, px(this.Y(y))); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1; ctx.font = `10.5px ${font}`; ctx.textBaseline = 'bottom';
    let lastY = Infinity;
    for (const [label, y] of [['Descender', m.descender], ['Baseline', 0], ['x-height', m.xHeight], ['Cap height', m.capHeight], ['Ascender', m.ascender]]) {
      const Y = px(this.Y(y));
      ctx.strokeStyle = y === 0 ? C.base : C.line; ctx.beginPath(); ctx.moveTo(0, Y); ctx.lineTo(w, Y); ctx.stroke();
      if (Math.abs(lastY - Y) > 11) { ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.fillText(t(label), 8, Y - 2); ctx.textAlign = 'right'; ctx.fillText(String(y), w - 8, Y - 2); lastY = Y; }
    }
    ctx.textAlign = 'left';
    for (const x of [0, g.width]) { ctx.strokeStyle = C.base; ctx.beginPath(); ctx.moveTo(px(this.X(x)), 0); ctx.lineTo(px(this.X(x)), h); ctx.stroke(); }
    // width handle
    ctx.fillStyle = C.base; ctx.beginPath(); ctx.moveTo(this.X(g.width), h - 16); ctx.lineTo(this.X(g.width) + 7, h - 6); ctx.lineTo(this.X(g.width) - 7, h - 6); ctx.fill();

    // letter from an installed font as a drawing template
    const u = g.unicodes[0];
    if (options.template.on && u !== undefined && u > 32 && !doc.source && (doc.isEmpty(g) || state.tool === 'pen' || state.tool === 'brush')) {
      const face = { sans: 'Arial, Helvetica, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'Menlo, Consolas, "Courier New", monospace', cursive: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive' }[options.template.font], ch = String.fromCodePoint(u);
      ctx.font = `100px ${face}`; const cap = ctx.measureText('H').actualBoundingBoxAscent || 72, size = m.capHeight * s * 100 / cap;
      ctx.font = `${size}px ${face}`; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = C.ghost;
      const tw = ctx.measureText(ch).width;
      ctx.fillText(MARK.test(ch) ? ` ${ch}` : ch, this.X(g.width / 2) - tw / 2, this.Y(0));
    }

    const o = doc.outline(g), toView = () => { ctx.translate(this.view.ox, this.view.oy); ctx.scale(s, -s); };
    if (o.comps.length) {
      o.comps.forEach((c, i) => { const d = doc.byId(c.id); if (!d) return; ctx.save(); toView(); ctx.transform(...c.m); ctx.fillStyle = i === this.comp ? C.acc : C.ink; ctx.globalAlpha = i === this.comp ? 0.55 : 0.4; ctx.fill(doc.path(d).path); ctx.restore(); });
    }
    const showNodes = !['hand', 'brush'].includes(state.tool);
    if (o.contours.length) {
      ctx.save(); toView();
      ctx.fillStyle = showNodes && options.fill ? C.fill : C.ink;
      if (options.fill || !showNodes) ctx.fill(trace(new Path2D(), o.contours));
      ctx.restore();
      if (showNodes) {
        ctx.save(); toView(); ctx.lineWidth = 1.4 / s; ctx.strokeStyle = C.ink; ctx.stroke(trace(new Path2D(), o.contours, { closeOpen: false })); ctx.restore();
      }
    }
    if (showNodes) this.paintNodes(ctx, o.contours, C);
    // what is being drawn right now
    const d = this.drag;
    if (d?.kind === 'brush') { ctx.save(); toView(); ctx.fillStyle = C.acc; ctx.globalAlpha = 0.75; paintStroke(ctx, d.pts, options.brush); ctx.restore(); }
    if (d?.kind === 'shape' && d.shape) { ctx.save(); toView(); ctx.fillStyle = C.fill; ctx.strokeStyle = C.acc; ctx.lineWidth = 1.4 / s; const p = trace(new Path2D(), [d.shape]); ctx.fill(p); ctx.stroke(p); ctx.restore(); const b = bounds([d.shape]); this.tag(ctx, `${Math.round(b.x1 - b.x0)} × ${Math.round(b.y1 - b.y0)}`, this.X(b.x1) + 8, this.Y(b.y0) + 14, C); }
    if (this.pen && state.tool === 'pen' && this.mouse && !d) {
      const a = o.contours[this.pen.c]?.n.at(-1);
      if (a) { const [x, y] = this.mouse; ctx.save(); toView(); ctx.strokeStyle = C.acc; ctx.globalAlpha = 0.6; ctx.lineWidth = 1 / s; ctx.beginPath(); ctx.moveTo(a.x, a.y); a.ox === null ? ctx.lineTo(x, y) : ctx.bezierCurveTo(a.ox, a.oy, x, y, x, y); ctx.stroke(); ctx.restore(); }
    }
    if (state.tool === 'brush' && this.mouse && !d) { ctx.strokeStyle = C.acc; ctx.lineWidth = 1; ctx.beginPath(); const r = options.brush.width * s / 2, [x, y] = this.mouse; if (options.brush.nib === 'flat') ctx.ellipse(this.X(x), this.Y(y), r, Math.max(1, r / 5), -options.brush.angle * Math.PI / 180, 0, 7); else ctx.arc(this.X(x), this.Y(y), r, 0, 7); ctx.stroke(); }
    if (d?.kind === 'marquee') { ctx.fillStyle = cssVar('--accent-soft'); ctx.strokeStyle = C.acc; ctx.lineWidth = 1; const [a, b, c, e] = [Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)]; ctx.fillRect(a, b, c, e); ctx.strokeRect(px(a), px(b), c, e); }
    ctx.strokeStyle = C.guide; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    for (const q of this.guides) { ctx.beginPath(); if (q.x !== undefined) { ctx.moveTo(px(this.X(q.x)), 0); ctx.lineTo(px(this.X(q.x)), h); } else { ctx.moveTo(0, px(this.Y(q.y))); ctx.lineTo(w, px(this.Y(q.y))); } ctx.stroke(); }
    ctx.setLineDash([]);
    if (d?.kind === 'width') this.tag(ctx, `${t('Width')} ${Math.round(g.width)}`, this.X(g.width) + 10, h - 30, C);
  }
  tag(ctx, text, x, y, C) { ctx.font = `11px ${getComputedStyle(document.body).fontFamily}`; const w = ctx.measureText(text).width + 12; x = Math.min(x, this.root.clientWidth - w - 4); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.roundRect(x, y - 12, w, 18, 4); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic'; ctx.fillText(text, x + 6, y + 1); }

  paintNodes(ctx, contours, C) {
    const n = contours.reduce((a, c) => a + c.n.length, 0), small = n > 400 && this.view.s < 0.6;
    const box = this.scaleBox();
    contours.forEach((c, ci) => {
      if (state.tool !== 'pen' && c.n.length > 1 && !small) {          // direction arrow at the start point
        const a = c.n[0], b = c.n[1], tx = a.ox ?? b.x, ty = a.oy ?? b.y, ang = Math.atan2(-(ty - a.y), tx - a.x), x = this.X(a.x), y = this.Y(a.y);
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = C.handle; ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(9, -4.5); ctx.lineTo(9, 4.5); ctx.fill(); ctx.restore();
      }
      c.n.forEach((p, ni) => {
        const on_ = this.sel.has(key(ci, ni)), near = on_ || this.sel.has(key(ci, (ni + 1) % c.n.length)) || this.sel.has(key(ci, (ni + c.n.length - 1) % c.n.length)) || (this.pen?.c === ci && ni === c.n.length - 1);
        const x = this.X(p.x), y = this.Y(p.y);
        if (near && !box) for (const [hx, hy] of [[p.ix, p.iy], [p.ox, p.oy]]) {
          if (hx === null) continue;
          ctx.strokeStyle = C.handle; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(this.X(hx), this.Y(hy)); ctx.stroke();
          ctx.fillStyle = C.bg; ctx.strokeStyle = C.handle; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(this.X(hx), this.Y(hy), 3.6, 0, 7); ctx.fill(); ctx.stroke();
        }
        if (small && !on_) return;
        ctx.lineWidth = 1.6; ctx.strokeStyle = on_ ? C.acc : p.s ? C.smooth : C.node; ctx.fillStyle = on_ ? C.acc : C.bg;
        ctx.beginPath(); if (p.s) ctx.arc(x, y, 4.4, 0, 7); else ctx.rect(x - 4, y - 4, 8, 8);
        ctx.fill(); ctx.stroke();
      });
    });
    if (box) {
      const [x0, y0, x1, y1] = [this.X(box.x0) - 10, this.Y(box.y1) - 10, this.X(box.x1) + 10, this.Y(box.y0) + 10];
      ctx.strokeStyle = C.acc; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
      ctx.fillStyle = C.bg; ctx.lineWidth = 1.5;
      for (const [x, y] of this.boxHandles(box)) { ctx.beginPath(); ctx.rect(x - 4, y - 4, 8, 8); ctx.fill(); ctx.stroke(); }
    }
  }
  /** Bounding box for scaling, shown when at least one whole contour is selected. */
  scaleBox() {
    if (state.tool !== 'select' || this.sel.size < 2) return null;
    const cs = this.contours, whole = new Set();
    for (const k of this.sel) { const c = parse(k)[0]; if (whole.has(c)) continue; if (cs[c].n.every((_, n) => this.sel.has(key(c, n)))) whole.add(c); else return null; }
    const b = bounds([...whole].map(i => cs[i]));
    return b && b.x1 - b.x0 + b.y1 - b.y0 > 0 ? b : null;
  }
  boxHandles(b) { const x0 = this.X(b.x0) - 10, y0 = this.Y(b.y1) - 10, x1 = this.X(b.x1) + 10, y1 = this.Y(b.y0) + 10, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2; return [[x0, y0, 0, 1], [xm, y0, .5, 1], [x1, y0, 1, 1], [x1, ym, 1, .5], [x1, y1, 1, 0], [xm, y1, .5, 0], [x0, y1, 0, 0], [x0, ym, 0, .5]]; }

  // ─── Hit testing ───────────────────────────────────────────────────────────

  find(px, py, touch = false) {
    const cs = this.contours, r = touch ? 16 : 8;
    const box = this.scaleBox();
    if (box) for (const [x, y, fx, fy] of this.boxHandles(box)) if (Math.hypot(px - x, py - y) < r) return { kind: 'scale', fx, fy, box };
    let best = null, bd = r;
    const test = (x, y, hit, bonus = 0) => { const d = Math.hypot(this.X(x) - px, this.Y(y) - py) - bonus; if (d < bd) { bd = d; best = hit; } };
    cs.forEach((c, ci) => c.n.forEach((p, ni) => test(p.x, p.y, { kind: 'node', c: ci, n: ni }, 1)));
    if (!box) cs.forEach((c, ci) => c.n.forEach((p, ni) => {
      const L = c.n.length;
      if (!this.sel.has(key(ci, ni)) && !this.sel.has(key(ci, (ni + 1) % L)) && !this.sel.has(key(ci, (ni + L - 1) % L)) && !(this.pen?.c === ci && ni === L - 1)) return;
      if (p.ix !== null) test(p.ix, p.iy, { kind: 'handle', c: ci, n: ni, side: 'i' });
      if (p.ox !== null) test(p.ox, p.oy, { kind: 'handle', c: ci, n: ni, side: 'o' });
    }));
    if (best) return best;
    const [x, y] = this.U(px, py);
    let seg = null;
    cs.forEach((c, ci) => { const q = nearest(c, x, y); if (q.d * this.view.s < (touch ? 12 : 6) && (!seg || q.d < seg.d)) seg = { kind: 'segment', c: ci, ...q }; });
    if (seg) return seg;
    const comps = this.g ? this.doc.outline(this.g).comps : [], ctx = this.canvas.getContext('2d');
    for (let i = comps.length - 1; i >= 0; i--) { const d = this.doc.byId(comps[i].id); if (!d) continue; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const p = new Path2D(); p.addPath(this.doc.path(d).path, new DOMMatrix(comps[i].m)); const ok = ctx.isPointInPath(p, x, y); ctx.restore(); if (ok) return { kind: 'comp', i }; }
    if (Math.abs(px - this.X(this.g?.width || 0)) < (touch ? 14 : 5) && (touch ? py > this.root.clientHeight - 40 : true)) return { kind: 'width' };
    if (cs.length) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const ok = ctx.isPointInPath(trace(new Path2D(), cs), x, y); ctx.restore(); if (ok) { let c = -1, a = Infinity; cs.forEach((k, i) => { const v = Math.abs(area(k)); if (v < a) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); if (ctx.isPointInPath(trace(new Path2D(), [k]), x, y)) { c = i; a = v; } ctx.restore(); } }); return { kind: 'inside', c }; } }
    return null;
  }
  pickAt(e) {
    const h = this.find(...this.pos(e));
    if (h?.kind === 'node' && !this.sel.has(key(h.c, h.n))) { this.sel = new Set([key(h.c, h.n)]); emit('nodes'); }
    this.context = h; this.draw();
  }

  /** Snap a point to whole units, metrics lines and other nodes. */
  snap(x, y, skip = this.sel) {
    this.guides = [];
    if (!options.snap) return [Math.round(x), Math.round(y)];
    const r = 6 / this.view.s, m = this.doc.metrics;
    let gx = null, gy = null, dx = r, dy = r;
    const tx = v => { const d = Math.abs(v - x); if (d < dx) { dx = d; gx = v; } }, ty = v => { const d = Math.abs(v - y); if (d < dy) { dy = d; gy = v; } };
    for (const v of [0, m.xHeight, m.capHeight, m.ascender, m.descender]) ty(v);
    tx(0); tx(this.g.width);
    this.contours.forEach((c, ci) => c.n.forEach((p, ni) => { if (!skip.has(key(ci, ni))) { tx(p.x); ty(p.y); } }));
    if (gx !== null) this.guides.push({ x: gx }); if (gy !== null) this.guides.push({ y: gy });
    return [gx !== null ? Math.round(gx) : Math.round(x), gy !== null ? Math.round(gy) : Math.round(y)];
  }

  // ─── Pointer ───────────────────────────────────────────────────────────────

  down(e) {
    if (!this.g) return;
    this.root.focus({ preventScroll: true });
    const [px, py] = this.pos(e);
    this.pointers.set(e.pointerId, [px, py]);
    if (this.pointers.size === 2) { this.cancel(); const [a, b] = [...this.pointers.values()]; this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: this.view.s, u: this.U((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) }; return; }
    if (this.pointers.size > 2) return;
    if (e.button === 1 || this.space || (state.tool === 'hand' && e.button === 0)) { e.preventDefault(); this.capture(e); this.drag = { kind: 'pan', px, py, v: { ...this.view } }; this.root.classList.add('panning'); return; }
    if (e.button !== 0) return;
    this.capture(e);
    const [x, y] = this.U(px, py), touch = e.pointerType === 'touch';
    const before = this.doc.snapshot();
    if (state.tool === 'brush') { this.drag = { kind: 'brush', before, pts: [this.sample(e, x, y)], raw: [this.sample(e, x, y)] }; this.draw(); return; }
    if (state.tool === 'rect' || state.tool === 'ellipse') { const p = this.snap(x, y, new Set()); this.drag = { kind: 'shape', before, p, shape: null }; return; }
    if (state.tool === 'pen') { this.penDown(x, y, px, py, before, touch, e); return; }
    if (state.tool !== 'select') return;
    const h = this.find(px, py, touch);
    this.comp = h?.kind === 'comp' ? h.i : -1;
    if (h?.kind === 'node') {
      const k = key(h.c, h.n);
      if (e.shiftKey) { this.sel.has(k) ? this.sel.delete(k) : this.sel.add(k); } else if (!this.sel.has(k)) this.sel = new Set([k]);
      const p = this.contours[h.c].n[h.n];
      this.drag = { kind: 'nodes', before, x, y, at: [p.x, p.y], cs: this.contours };
    } else if (h?.kind === 'handle') this.drag = { kind: 'handle', before, ...h, kindOf: h.side, cs: this.contours };
    else if (h?.kind === 'scale') this.drag = { kind: 'scale', before, ...h, kind2: 'scale', cs: this.contours };
    else if (h?.kind === 'width') this.drag = { kind: 'width', before, w: this.g.width, x };
    else if (h?.kind === 'comp') { this.sel.clear(); this.drag = { kind: 'comp', before, i: h.i, x, y, comps: this.doc.outline(this.g).comps }; }
    else if ((h?.kind === 'segment' || h?.kind === 'inside') && h.c >= 0) {
      const c = this.contours[h.c];
      let keys = c.n.map((_, i) => key(h.c, i));
      if (h.kind === 'segment' && !keys.every(k => this.sel.has(k))) keys = [key(h.c, h.seg), key(h.c, (h.seg + 1) % c.n.length)];
      if (e.shiftKey) keys.forEach(k => this.sel.add(k)); else if (!keys.every(k => this.sel.has(k))) this.sel = new Set(keys);
      const p = c.n[0];
      this.drag = { kind: 'nodes', before, x, y, at: [p.x, p.y], cs: this.contours, soft: true };
    } else { if (!e.shiftKey) this.sel.clear(); this.drag = { kind: 'marquee', x0: px, y0: py, x1: px, y1: py, keep: new Set(this.sel) }; }
    this.draw(); emit('nodes');
  }
  capture(e) { try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic events */ } }
  sample(e, x, y) { const b = options.brush, p = e.pointerType === 'pen' && b.pressure && e.pressure ? 0.25 + e.pressure * 1.3 : 1; return { x, y, w: b.width * p }; }

  move(e) {
    const [px, py] = this.pos(e), [x, y] = this.U(px, py), d = this.drag;
    this.mouse = e.pointerType === 'touch' ? null : [x, y];
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [px, py]);
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()], cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, s = Math.max(0.02, Math.min(24, this.pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / this.pinch.d));
      this.view = { s, ox: cx - this.pinch.u[0] * s, oy: cy + this.pinch.u[1] * s, mode: 'custom' }; this.draw(); emit('zoom'); return;
    }
    if (!d) {
      if (state.tool === 'select') { const h = this.find(px, py); this.root.style.cursor = !h ? '' : h.kind === 'width' ? 'ew-resize' : h.kind === 'scale' ? (h.fx === .5 ? 'ns-resize' : h.fy === .5 ? 'ew-resize' : h.fx === h.fy ? 'nesw-resize' : 'nwse-resize') : 'move'; }
      else this.root.style.cursor = '';
      if (state.tool === 'pen' || state.tool === 'brush') this.draw();
      return;
    }
    const { doc } = this;
    if (d.kind === 'pan') { this.view = { ...d.v, ox: d.v.ox + px - d.px, oy: d.v.oy + py - d.py, mode: 'custom' }; this.draw(); return; }
    if (d.kind === 'marquee') {
      d.x1 = px; d.y1 = py;
      const [a, b, c, f] = [Math.min(d.x0, px), Math.max(d.x0, px), Math.min(d.y0, py), Math.max(d.y0, py)];
      this.sel = new Set(d.keep);
      this.contours.forEach((k, ci) => k.n.forEach((p, ni) => { const X = this.X(p.x), Y = this.Y(p.y); if (X >= a && X <= b && Y >= c && Y <= f) this.sel.add(key(ci, ni)); }));
      this.draw(); return;
    }
    if (d.kind === 'brush') {
      for (const ev of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const [ex, ey] = this.U(...this.pos(ev)); d.raw.push(this.sample(ev, ex, ey)); }
      d.pts = d.raw; this.draw(); return;
    }
    if (d.kind === 'shape') {
      let [ax, ay] = d.p, [bx, by] = this.snap(x, y, new Set());
      if (e.shiftKey) { const k = Math.max(Math.abs(bx - ax), Math.abs(by - ay)); bx = ax + Math.sign(bx - ax || 1) * k; by = ay + Math.sign(by - ay || 1) * k; }
      if (e.altKey) { ax = 2 * ax - bx; ay = 2 * ay - by; }
      d.shape = state.tool === 'rect' ? rectContour(ax, ay, bx, by, options.radius) : ellipseContour(ax, ay, bx, by);
      this.draw(); return;
    }
    d.moved ||= Math.hypot(px - (d.p0?.[0] ?? (d.p0 = [px, py])[0]), py - d.p0[1]) > 2;
    if (d.kind === 'pen') { this.penDrag(x, y, e); return; }
    if (d.kind === 'width') { const [v] = this.snap(d.w + x - d.x, 0); doc.setGlyph(state.glyph, { width: Math.max(0, v) }); this.guides = this.guides.filter(q => q.x); doc.emitChange({ live: true }); return; }
    if (d.kind === 'comp') { if (!d.moved) return; let dx = x - d.x, dy = y - d.y; if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; doc.setGlyph(state.glyph, { comps: d.comps.map((c, i) => (i === d.i ? { ...c, m: [...c.m.slice(0, 4), Math.round(c.m[4] + dx), Math.round(c.m[5] + dy)] } : c)), src: null }); doc.emitChange({ live: true }); return; }
    if (!d.moved) return;
    const cs = cloneContours(d.cs);
    if (d.kind === 'nodes') {
      let dx = x - d.x, dy = y - d.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const [sx, sy] = this.snap(d.at[0] + dx, d.at[1] + dy);
      if (e.shiftKey) { if (!dy) dx = sx - d.at[0]; else dy = sy - d.at[1]; } else { dx = sx - d.at[0]; dy = sy - d.at[1]; }
      for (const k of this.sel) { const [c, n] = parse(k), p = cs[c].n[n]; p.x += dx; p.y += dy; if (p.ix !== null) { p.ix += dx; p.iy += dy; } if (p.ox !== null) { p.ox += dx; p.oy += dy; } }
    } else if (d.kind === 'handle') {
      const p = cs[d.c].n[d.n], s = d.side, o = s === 'i' ? 'o' : 'i';
      let [hx, hy] = [x, y];
      if (e.shiftKey) { const a = Math.round(Math.atan2(y - p.y, x - p.x) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(x - p.x, y - p.y); hx = p.x + Math.cos(a) * L; hy = p.y + Math.sin(a) * L; }
      else if (options.snap) { if (Math.abs(hx - p.x) * this.view.s < 5) hx = p.x; if (Math.abs(hy - p.y) * this.view.s < 5) hy = p.y; }
      p[`${s}x`] = Math.round(hx); p[`${s}y`] = Math.round(hy);
      if (e.altKey) p.s = false;
      if (p.s && p[`${o}x`] !== null) { const L = Math.hypot(p[`${o}x`] - p.x, p[`${o}y`] - p.y), a = Math.atan2(p.y - hy, p.x - hx); p[`${o}x`] = p.x + Math.cos(a) * L; p[`${o}y`] = p.y + Math.sin(a) * L; }
    } else if (d.kind === 'scale') {
      const { box: b, fx, fy } = d, ax = b.x0 + (b.x1 - b.x0) * (1 - fx), ay = b.y0 + (b.y1 - b.y0) * (1 - fy), pad = 10 / this.view.s;
      const [tx, ty] = this.snap(x - (fx === 1 ? pad : fx === 0 ? -pad : 0), y - (fy === 1 ? pad : fy === 0 ? -pad : 0));
      let sx = fx === .5 ? 1 : (tx - ax) / ((fx ? b.x1 : b.x0) - ax || 1), sy = fy === .5 ? 1 : (ty - ay) / ((fy ? b.y1 : b.y0) - ay || 1);
      if (fx !== .5 && fy !== .5 && !e.shiftKey) sx = sy = Math.abs(sx) > Math.abs(sy) ? sx : sy;     // corners keep the proportions
      this.applyMatrix(cs, around([sx || 0.01, 0, 0, sy || 0.01, 0, 0], ax, ay));
    }
    doc.setGlyph(state.glyph, { contours: cs, src: null }); this.touched = true;
    doc.emitChange({ live: true });
  }
  applyMatrix(cs, m, round = true) {
    for (const c of new Set([...this.sel].map(k => parse(k)[0]))) {
      const moved = transform([cs[c]], m)[0];
      cs[c].n = cs[c].n.map((p, n) => (this.sel.has(key(c, n)) ? moved.n[n] : p));
      if (round) for (const p of cs[c].n) for (const k of ['x', 'y', 'ix', 'iy', 'ox', 'oy']) if (p[k] !== null) p[k] = Math.round(p[k]);
    }
  }

  up(e) {
    this.pointers.delete(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) { this.pinch = null; if (this.pointers.size) { const id = this.pointers.keys().next().value; this.pointers.delete(id); } } return; }
    const d = this.drag;
    this.drag = null; this.guides = [];
    this.root.classList.remove('panning');
    if (!d) return;
    const { doc } = this;
    if (d.kind === 'brush') { this.addStroke(d); return; }
    if (d.kind === 'shape') {
      const b = d.shape && bounds([d.shape]);
      if (b && b.x1 - b.x0 > 2 && b.y1 - b.y0 > 2) { this.addContours(d.before, state.tool === 'rect' ? 'Draw rectangle' : 'Draw ellipse', [d.shape]); setTool('select'); } else this.draw();
      return;
    }
    if (d.before) {
      const label = { nodes: 'Move points', handle: 'Adjust curve', scale: 'Scale', width: 'Change width', comp: 'Move component', pen: 'Draw path' }[d.kind];
      if (d.kind === 'pen' && d.closing) this.orient(d.closing.c);
      if (d.soft && !d.moved && !e.shiftKey) { /* a plain click on a line keeps its two points selected */ }
      doc.commitFrom(label, d.before);
    }
    this.draw(); emit('nodes');
  }
  cancel() {
    const d = this.drag;
    this.drag = null; this.guides = [];
    if (d?.before && d.kind !== 'brush' && d.kind !== 'shape') { this.doc.restore(d.before); this.doc.emitChange({ live: true }); }
    this.draw();
  }
  dbl(e) {
    if (state.tool !== 'select') return;
    const h = this.find(...this.pos(e));
    if (h?.kind === 'node') this.actions.setNodeType(this.contours[h.c].n[h.n].s ? 'corner' : 'smooth');
    else if (h?.kind === 'segment') this.addPoint(h);
    else if (h?.kind === 'comp') this.actions.openGlyph(this.doc.outline(this.g).comps[h.i].id);
    else if (h?.kind === 'inside') { this.sel = new Set(this.contours[h.c].n.map((_, i) => key(h.c, i))); this.draw(); emit('nodes'); }
  }
  addPoint(h) {
    this.edit('Add point', cs => { const n = insertNode(cs[h.c], h.seg, h.t); this.sel = new Set([key(h.c, n)]); });
  }

  // ─── Pen ───────────────────────────────────────────────────────────────────

  penDown(x, y, px, py, before, touch, e) {
    const r = touch ? 18 : 9, cs = cloneContours(this.contours), near = p => Math.hypot(this.X(p.x) - px, this.Y(p.y) - py) < r;
    let cur = this.pen && cs[this.pen.c];
    if (!cur) {                                          // continue an open path from one of its ends
      const i = cs.findIndex(c => c.open && (near(c.n[0]) || near(c.n.at(-1))));
      if (i >= 0) { if (near(cs[i].n[0]) && !near(cs[i].n.at(-1))) cs[i] = reverse(cs[i]); this.pen = { c: i }; this.doc.setGlyph(state.glyph, { contours: cs, src: null }); this.drag = { kind: 'pen', before, n: cs[i].n.length - 1, resume: true }; this.doc.emitChange({ live: true }); return; }
    }
    this.touched = true;
    if (cur && cur.n.length > 1 && near(cur.n[0])) {
      delete cur.open;
      this.drag = { kind: 'pen', before, n: 0, closing: this.pen, c: this.pen.c };
      this.sel = new Set([key(this.pen.c, 0)]);
      this.pen = null;
    } else {
      let [sx, sy] = this.snap(x, y, new Set());
      if (cur && e.shiftKey) { const a = cur.n.at(-1); if (Math.abs(x - a.x) > Math.abs(y - a.y)) sy = Math.round(a.y); else sx = Math.round(a.x); }
      if (!cur) { cur = { n: [], open: true }; cs.push(cur); this.pen = { c: cs.length - 1 }; }
      cur.n.push(node(sx, sy));
      this.sel = new Set([key(this.pen.c, cur.n.length - 1)]);
      this.drag = { kind: 'pen', before, n: cur.n.length - 1, c: this.pen.c };
    }
    this.doc.setGlyph(state.glyph, { contours: cs, src: null });
    this.doc.emitChange({ live: true });
  }
  penDrag(x, y, e) {
    const d = this.drag;
    if (!d.moved) return;
    const cs = cloneContours(this.contours), p = cs[d.c ?? this.pen.c].n[d.n];
    let [hx, hy] = [Math.round(x), Math.round(y)];
    if (e.shiftKey) { const a = Math.round(Math.atan2(y - p.y, x - p.x) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(x - p.x, y - p.y); hx = Math.round(p.x + Math.cos(a) * L); hy = Math.round(p.y + Math.sin(a) * L); }
    p.ox = hx; p.oy = hy;
    if (!d.resume && !e.altKey) { p.ix = 2 * p.x - hx; p.iy = 2 * p.y - hy; p.s = true; }
    if (d.closing) { p.ix = 2 * p.x - hx; p.iy = 2 * p.y - hy; }
    this.doc.setGlyph(state.glyph, { contours: cs, src: null });
    this.doc.emitChange({ live: true });
  }
  finishPen() { if (this.pen) { this.pen = null; this.draw(); } }

  // ─── Adding shapes ─────────────────────────────────────────────────────────

  /** Turn a new contour so that it fills, or cuts a hole when it lies inside another one. */
  orient(ci) {
    const cs = cloneContours(this.contours);
    if (!cs[ci] || cs[ci].n.length < 2) return;
    const outer = isHole(cs, ci) !== this.doc.outerCW;        // true: should run clockwise
    if ((area(cs[ci]) < 0) !== outer) cs[ci] = reverse(cs[ci]);
    this.doc.setGlyph(state.glyph, { contours: cs, src: null });
    this.sel.clear();
  }
  addContours(before, label, list) {
    const { doc } = this;
    this.touched = true;
    const at = this.contours.length;
    doc.editOutline(state.glyph, o => { o.contours.push(...list); });
    if (list.length === 1) this.orient(at);
    this.sel = new Set(list.flatMap((c, i) => c.n.map((_, n) => key(at + i, n))));
    doc.commitFrom(label, before);
    emit('nodes');
  }
  addStroke(d) {
    const pts = smoothStroke(d.raw, options.brush.smooth);
    let cs = strokeToContours(pts.length ? pts : d.raw, options.brush);
    if (!this.doc.outerCW) cs = cs.map(reverse);
    if (!cs.length) { this.draw(); return; }
    this.addContours(d.before, 'Brush stroke', cs);
    this.sel.clear(); this.draw(); emit('nodes');
  }

  // ─── Operations on the selection (used by the inspector and menus) ─────────

  /** Undoable outline edit: fn(contours) may change them in place or return new ones. */
  edit(label, fn, opts) {
    this.doc.change(label, d => d.editOutline(state.glyph, o => { const r = fn(o.contours, o); if (Array.isArray(r)) o.contours = r; }), opts);
    this.touched = true;
  }
  nodes() { const cs = this.contours; return [...this.sel].map(k => { const [c, n] = parse(k); return { c, n, p: cs[c]?.n[n] }; }).filter(x => x.p); }
  /** Indices of contours with a selected node; all contours when nothing is selected. */
  picked() { const s = new Set([...this.sel].map(k => parse(k)[0])); return s.size ? [...s].sort((a, b) => a - b) : this.contours.map((_, i) => i); }
  selectAll() { this.sel = new Set(this.contours.flatMap((c, ci) => c.n.map((_, n) => key(ci, n)))); this.draw(); emit('nodes'); }
  selectNone() { this.sel.clear(); this.comp = -1; this.draw(); emit('nodes'); }

  nudge(dx, dy) {
    if (this.comp >= 0) { const i = this.comp; this.doc.change('Move component', d => d.editOutline(state.glyph, o => { o.comps[i].m[4] += dx; o.comps[i].m[5] += dy; }), { merge: true }); return true; }
    if (!this.sel.size) return false;
    this.edit('Move points', cs => this.applyMatrix(cs, [1, 0, 0, 1, dx, dy], false), { merge: true });
    return true;
  }
  /** Apply a matrix around the centre of the selection, or of the whole glyph. */
  transformSel(label, m) {
    const all = !this.sel.size;
    if (all && this.comp >= 0) return;
    if (all) this.sel = new Set(this.contours.flatMap((c, ci) => c.n.map((_, n) => key(ci, n))));
    if (!this.sel.size) return;
    const pts = this.nodes(), whole = [...new Set(pts.map(p => p.c))].filter(c => this.contours[c].n.every((_, n) => this.sel.has(key(c, n))));
    const b = whole.length ? bounds(whole.map(c => this.contours[c])) : { x0: Math.min(...pts.map(p => p.p.x)), x1: Math.max(...pts.map(p => p.p.x)), y0: Math.min(...pts.map(p => p.p.y)), y1: Math.max(...pts.map(p => p.p.y)) };
    const flips = m[0] * m[3] - m[1] * m[2] < 0;
    this.edit(label, cs => { this.applyMatrix(cs, around(m, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)); if (flips) for (const c of whole) cs[c] = reverse(cs[c]); });
    if (all || flips) this.sel.clear();
    this.sync();
  }
  setType(type) {
    if (!this.sel.size) return;
    this.edit(type === 'corner' ? 'Make corner' : 'Make smooth', cs => {
      for (const k of this.sel) {
        const [c, n] = parse(k), L = cs[c].n.length, p = cs[c].n[n], a = cs[c].n[(n + L - 1) % L], b = cs[c].n[(n + 1) % L];
        if (type === 'corner') { p.s = false; continue; }
        if (type === 'line') { p.s = false; p.ix = p.iy = p.ox = p.oy = null; continue; }
        const dir = p.ix !== null && p.ox !== null ? Math.atan2(p.oy - p.iy, p.ox - p.ix) : p.ox !== null ? Math.atan2(p.oy - p.y, p.ox - p.x) : p.ix !== null ? Math.atan2(p.y - p.iy, p.x - p.ix) : Math.atan2(b.y - a.y, b.x - a.x);
        const la = p.ix !== null ? Math.hypot(p.ix - p.x, p.iy - p.y) : Math.hypot(a.x - p.x, a.y - p.y) / 3, lb = p.ox !== null ? Math.hypot(p.ox - p.x, p.oy - p.y) : Math.hypot(b.x - p.x, b.y - p.y) / 3;
        p.ix = Math.round(p.x - Math.cos(dir) * la); p.iy = Math.round(p.y - Math.sin(dir) * la); p.ox = Math.round(p.x + Math.cos(dir) * lb); p.oy = Math.round(p.y + Math.sin(dir) * lb); p.s = true;
      }
    });
  }
  setPoint(axis, v) {
    const pts = this.nodes(); if (!pts.length) return;
    this.edit('Move points', cs => { for (const { c, n } of pts) { const p = cs[c].n[n], d = v - p[axis]; p[axis] = v; if (p[`i${axis}`] !== null) p[`i${axis}`] += d; if (p[`o${axis}`] !== null) p[`o${axis}`] += d; } });
  }
  deleteSel() {
    if (this.comp >= 0) { const i = this.comp; this.comp = -1; this.doc.change('Delete component', d => d.editOutline(state.glyph, o => { o.comps.splice(i, 1); })); return; }
    if (!this.sel.size) return;
    this.edit('Delete points', cs => cs.map((c, ci) => {
      const n = c.n.filter((_, i) => !this.sel.has(key(ci, i)));
      return { ...c, n };
    }).filter(c => c.n.length > (c.open ? 0 : 1)));
    this.sel.clear(); this.pen = null; this.sync();
  }
  /** Close or open the selected paths. */
  toggleClosed() { const ids = this.picked(); this.edit('Open or close path', cs => { for (const i of ids) if (cs[i].open) delete cs[i].open; else cs[i].open = true; }); }
}
