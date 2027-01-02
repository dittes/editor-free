// viewer.js
// The canvas: looking at a page, selecting, moving, resizing and turning objects, typing and cropping.

import { state, on, emit, prefs, setTool } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { drawPage, matrix, inverse, apply, bounds, hits, corners } from './render.js';
import { MM, scale as scaleObject } from './doc.js';
import { makeId } from './id.js';
import { fitBox } from './text.js';
import { cssName, load } from './fonts.js';
import { first } from './paint.js';

const SNAP = 6, MIN = 4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const touchy = matchMedia('(pointer: coarse)');

export class Viewer {
  constructor(root, actions) {
    this.root = root; this.actions = actions; this.doc = null;
    this.zoom = 1; this.x = 0; this.y = 0; this.mode = 'fit';
    this.canvas = el('canvas.ds-canvas', { 'aria-hidden': 'true' });
    this.ui = el('div.ds-ui');
    this.bar = el('div.sel-pop.ds-quick', { hidden: true, onpointerdown: e => e.stopPropagation() });
    root.replaceChildren(this.canvas, this.ui, this.bar);
    this.pointers = new Map(); this.editing = null; this.cropping = null; this.drag = null; this.hover = null;
    new ResizeObserver(() => this.resize()).observe(root);
    on('fonts', () => this.redraw()); on('tool', () => { root.dataset.tool = state.tool; this.stopEdit(); this.stopCrop(); this.redraw(); });
    this.listen();
  }

  setDoc(doc) {
    this.stopEdit(); this.stopCrop();
    for (const [n, f] of this.hooks || []) this.doc?.removeEventListener(n, f);
    this.doc = doc; this.hover = null;
    this.hooks = [['change', () => { if (this.cropping && !doc.get(this.cropping)) this.cropping = null; this.resizeCheck(); this.redraw(); }], ['live', () => this.redraw()], ['select', () => { if (this.cropping && doc.selection[0] !== this.cropping) this.stopCrop(); this.redraw(); }], ['page', () => { this.stopEdit(); this.stopCrop(); this.redraw(); }]];
    for (const [n, f] of this.hooks) doc?.addEventListener(n, f);
    this.size = doc ? `${doc.w}x${doc.h}` : null;
    if (doc) { this.resize(); this.fit(); }
    this.redraw();
  }
  resizeCheck() { const s = `${this.doc.w}x${this.doc.h}`; if (this.size && this.size !== s) this.fit(); this.size = s; }

  // ─── Camera ───────────────────────────────────────────────────────────────

  resize() {
    const r = this.root.getBoundingClientRect(), d = window.devicePixelRatio || 1, W = Math.round(r.width), H = Math.round(r.height);
    if (!W || !H || (this.W === W && this.H === H && this.dpr === d)) return;
    const dx = this.W ? (W - this.W) / 2 : 0, dy = this.H ? (H - this.H) / 2 : 0;
    Object.assign(this, { W, H, dpr: d });
    this.canvas.width = Math.round(W * d); this.canvas.height = Math.round(H * d);
    if (this.mode === 'fit') this.fit(); else { this.x += dx; this.y += dy; }
    this.paint();
  }
  fit() {
    if (!this.doc || !this.W) return;
    this.mode = 'fit';
    const side = this.W < 600 ? 16 : 44, top = this.W < 600 ? 18 : 50;
    this.zoom = clamp(Math.min((this.W - 2 * side) / this.doc.w, (this.H - 2 * top) / this.doc.h), 0.02, 8);
    this.x = (this.W - this.doc.w * this.zoom) / 2; this.y = (this.H - this.doc.h * this.zoom) / 2;
    this.moved();
  }
  zoomTo(z, cx = this.W / 2, cy = this.H / 2) {
    z = clamp(z, 0.02, 16);
    this.x = cx - (cx - this.x) * z / this.zoom; this.y = cy - (cy - this.y) * z / this.zoom; this.zoom = z; this.mode = 'custom';
    this.keepNear(); this.moved();
  }
  zoomStep(dir) { const s = [0.05, 0.1, 0.17, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16]; this.zoomTo(dir > 0 ? s.find(v => v > this.zoom * 1.02) || 16 : [...s].reverse().find(v => v < this.zoom * 0.98) || 0.02); }
  pan(dx, dy) { this.x += dx; this.y += dy; this.mode = 'custom'; this.keepNear(); this.moved(); }
  keepNear() { const m = 60, w = this.doc.w * this.zoom, h = this.doc.h * this.zoom; this.x = clamp(this.x, m - w, this.W - m); this.y = clamp(this.y, m - h, this.H - m); }
  moved() { emit('zoom', this.zoom); this.redraw(); }

  /** Page coordinates of a pointer event. */
  point(e) { const r = this.root.getBoundingClientRect(); return { x: (e.clientX - r.left - this.x) / this.zoom, y: (e.clientY - r.top - this.y) / this.zoom }; }
  middle() { return { x: clamp((this.W / 2 - this.x) / this.zoom, 0, this.doc.w), y: clamp((this.H / 2 - this.y) / this.zoom, 0, this.doc.h) }; }

  // ─── Drawing ──────────────────────────────────────────────────────────────

  redraw() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.paint(); }); }
  paint() {
    const c = this.canvas.getContext('2d'), d = this.doc, k = this.dpr || 1;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!d) { this.ui.replaceChildren(); this.bar.hidden = true; return; }
    c.setTransform(k, 0, 0, k, 0, 0);
    const w = d.w * this.zoom, h = d.h * this.zoom;
    c.save(); c.shadowColor = 'rgba(0,0,0,.22)'; c.shadowBlur = 14 * k; c.shadowOffsetY = 2 * k; c.fillStyle = '#ffffff'; c.fillRect(this.x, this.y, w, h); c.restore();
    c.save(); c.beginPath(); c.rect(this.x, this.y, w, h); c.clip();
    if (!d.page.bg) this.checker(c, w, h);
    c.setTransform(k * this.zoom, 0, 0, k * this.zoom, k * this.x, k * this.y);
    drawPage(c, d, d.page, { skip: this.editing?.id });
    c.restore();
    if (d.print && prefs('safety')) { const m = 3 * MM * this.zoom; c.setLineDash([5, 4]); c.strokeStyle = '#e11d48'; c.lineWidth = 1; c.strokeRect(this.x + m, this.y + m, w - 2 * m, h - 2 * m); c.setLineDash([]); }
    this.handles();
    this.placeEditor();
  }
  checker(c, w, h) { const s = 10; c.fillStyle = '#e3e3e8'; for (let y = 0; y < h; y += s) for (let x = (y / s) % 2 ? s : 0; x < w; x += 2 * s) c.fillRect(this.x + x, this.y + y, s, s); }

  /** Frame, grips and quick bar around the selection. */
  handles() {
    const d = this.doc, out = [], sel = d.selected, z = this.zoom, busy = this.drag?.moved;
    let showBar = false;
    const box = (o, cls, ...kids) => el(`div.ds-box${cls}`, { style: { left: `${this.x + o.x * z}px`, top: `${this.y + o.y * z}px`, width: `${o.w * z}px`, height: `${o.h * z}px`, transform: o.rot ? `rotate(${o.rot}deg)` : '' } }, ...kids);
    if (this.hover && !d.selection.includes(this.hover) && !this.drag) { const o = d.get(this.hover); if (o) out.push(box(o, '.hover')); }
    for (const g of this.guides || []) out.push(el('div.ds-guide', { style: g.v !== undefined ? { left: `${this.x + g.v * z}px`, top: 0, bottom: 0, width: '1px' } : { top: `${this.y + g.h * z}px`, left: 0, right: 0, height: '1px' } }));
    if (sel.length && !this.editing) {
      const one = sel.length === 1 ? sel[0] : null, b = one || bounds(sel), locked = sel.some(o => o.lock), w = b.w * z, h = b.h * z;
      const grip = (id, x, y, cls = '') => el(`div.grip.ds-grip${cls}`, { dataset: { grip: id }, style: { left: `${x * 100}%`, top: `${y * 100}%`, cursor: this.cursor(id, b.rot || 0) } });
      const grips = [];
      if (!locked && !this.cropping) {
        if (one?.type === 'line') grips.push(grip('a', 0, 0.5), grip('b', 1, 0.5));
        else {
          const tiny = Math.min(w, h) < 26, sides = one && ['shape', 'image', 'calendar'].includes(one.type) ? 'nesw' : one?.type === 'text' && !one.curve ? 'ew' : '';
          for (const [id, x, y] of [['nw', 0, 0], ['ne', 1, 0], ['se', 1, 1], ['sw', 0, 1]]) if (!tiny || id === 'se') grips.push(grip(id, x, y));
          for (const s of sides) if ((/[ns]/.test(s) ? w : h) > 30 || (one.type === 'text' && s === 'e')) grips.push(grip(s, { w: 0, e: 1 }[s] ?? 0.5, { n: 0, s: 1 }[s] ?? 0.5, `.side-${s}`));
        }
        grips.push(el('div.ds-rot', { dataset: { grip: 'rot' }, html: icon('rotateRight', 13) }));
      }
      if (!one) for (const o of sel) out.push(box(o, '.part'));
      out.push(box(b, `.sel${locked ? '.locked' : ''}${this.cropping ? '.crop' : ''}`, ...grips));
      showBar = !busy && !this.marquee;
    }
    if (this.marquee) out.push(box(this.marquee, '.marquee'));
    if (busy && this.drag.note) out.push(el('div.ds-note', { style: { left: `${this.drag.nx + 16}px`, top: `${this.drag.ny + 16}px` } }, this.drag.note));
    this.ui.replaceChildren(...out);
    this.bar.hidden = !showBar;
    if (showBar) this.quickbar(sel, sel.length === 1 ? sel[0] : null);
  }
  cursor(id, rot) {
    if (id === 'a' || id === 'b') return 'move';
    const a = ({ n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }[id] + rot + 360) % 180;
    return ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][Math.round(a / 45) % 4];
  }
  quickbar(sel, one) {
    const b = (ic, tip, run, label) => el(`button.icon-btn${label ? '.lab' : ''}`, { type: 'button', 'data-tip': label ? null : tip, 'aria-label': t(tip), onclick: run, html: icon(ic, 16) + (label ? `<span>${t(label)}</span>` : '') });
    const key = `${this.cropping}|${document.body.classList.contains('mobile')}|${sel.map(o => [o.id, o.grp, o.lock, o.art]).join()}`;
    if (this.bar.dataset.key !== key) { this.bar.dataset.key = key; this.bar.replaceChildren(...this.barItems(sel, one, b)); }
    const q = bounds(sel), z = this.zoom, wide = this.bar.offsetWidth || 210, x = clamp(this.x + (q.x + q.w / 2) * z, wide / 2 + 6, this.W - wide / 2 - 6);
    let y = this.y + q.y * z - 50;
    if (y < 6) y = this.y + (q.y + q.h) * z + (this.cropping ? 12 : 44);
    if (y > this.H - 44) y = clamp(this.y + q.y * z + 10, 8, this.H - 48);
    Object.assign(this.bar.style, { left: `${x}px`, top: `${y}px` });
  }
  barItems(sel, one, b) {
    const A = this.actions;
    const items = [];
    if (this.cropping) {
      const r = el('input.slider', { type: 'range', min: 100, max: 500, value: Math.round((one.zoom || 1) * 100), 'aria-label': t('Zoom') });
      r.addEventListener('input', () => { const o = this.doc.get(this.cropping); if (o) { o.zoom = r.value / 100; this.redraw(); } });
      items.push(el('span.ds-q-note', t('Drag the picture')), r, b('check', 'Done', () => this.stopCrop(), 'Done'));
    } else if (sel.every(o => o.lock)) items.push(b('unlock', 'Unlock', () => A.lock(false), 'Unlock'));
    else {
      if (one?.type === 'text') items.push(b('editText', 'Edit text', () => this.startEdit(one), 'Edit'));
      if (one?.type === 'image') items.push(b('image', 'Replace picture', () => A.replacePicture(one.id), one.art ? 'Your picture' : 'Replace'), b('crop', 'Crop', () => this.startCrop(one)));
      if (sel.length > 1) items.push(sel.every(o => o.grp && o.grp === sel[0].grp) ? b('ungroup', 'Ungroup', () => A.ungroup()) : b('group', 'Group', () => A.group()));
      items.push(b('palette', 'Properties', () => emit('wantprops')), b('duplicate', 'Duplicate', () => A.duplicate()), b('trash', 'Delete', () => A.remove()), b('more', 'More', e => { const r = e.currentTarget.getBoundingClientRect(); emit('canvasmenu', { x: r.left, y: r.bottom + 4 }); }));
      if (!document.body.classList.contains('mobile')) items.splice(items.length - 4, 1);
    }
    return items;
  }

  // ─── Pointer ──────────────────────────────────────────────────────────────

  /** The topmost object under a point; locked ones only when nothing else is there. */
  pick(p) {
    const slack = (touchy.matches ? 9 : 4) / this.zoom, L = this.doc.objects.filter(o => !o.hidden && hits(o, p.x, p.y, slack, this.doc)).reverse();
    return L.find(o => !o.lock) || L[0] || null;
  }

  listen() {
    const R = this.root;
    R.addEventListener('pointerdown', e => this.down(e));
    R.addEventListener('pointermove', e => this.move(e));
    for (const n of ['pointerup', 'pointercancel']) R.addEventListener(n, e => this.up(e, n === 'pointercancel'));
    R.addEventListener('pointerleave', () => { if (this.hover && !this.drag) { this.hover = null; this.redraw(); } });
    R.addEventListener('wheel', e => {
      if (!this.doc) return;
      e.preventDefault();
      const r = R.getBoundingClientRect();
      if (this.cropping) { const o = this.doc.get(this.cropping); o.zoom = clamp((o.zoom || 1) * Math.exp(-e.deltaY * 0.002), 1, 5); this.bar.querySelector('input').value = o.zoom * 100; this.redraw(); return; }
      if (e.ctrlKey || e.metaKey) this.zoomTo(this.zoom * Math.exp(-clamp(e.deltaY, -60, 60) * 0.008), e.clientX - r.left, e.clientY - r.top);
      else { const k = e.deltaMode ? 24 : 1; this.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k); }
    }, { passive: false });
    R.addEventListener('dblclick', e => {
      if (!this.doc || state.tool !== 'select' || e.target.closest('.ds-quick, .ds-edit, [data-grip]')) return;
      const o = this.pick(this.point(e));
      if (!o || o.lock) return;
      if (o.type === 'text') this.startEdit(o);
      else if (o.type === 'image') { this.doc.select(o.id, { deep: true }); if (o.art) this.actions.replacePicture(o.id); else this.startCrop(o); }
      else if (o.grp) this.doc.select(o.id, { deep: true });
    });
    R.addEventListener('contextmenu', e => {
      if (!this.doc || e.target.closest('.ds-edit')) return;
      e.preventDefault();
      const o = this.pick(this.point(e));
      if (!o) this.doc.select([]); else if (!this.doc.selection.includes(o.id)) this.doc.select(o.id);
      emit('canvasmenu', { x: e.clientX, y: e.clientY });
    });
  }

  down(e) {
    if (!this.doc || e.target.closest('.ds-quick, .ds-edit')) return;
    const d = this.doc, r = this.root.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, p = this.point(e);
    this.pointers.set(e.pointerId, { x: sx, y: sy });
    if (this.editing) this.stopEdit();
    try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    if (this.pointers.size === 2) { this.cancel(); const [a, b] = [...this.pointers.values()]; this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: this.zoom }; return; }
    if (this.pointers.size > 1) return;
    this.root.focus({ preventScroll: true });
    const base = { sx, sy, p, before: d.snapshot(), moved: false, touch: e.pointerType === 'touch' };
    if (state.tool === 'hand' || this.spaceDown || e.button === 1) { this.drag = { ...base, kind: 'pan', lx: sx, ly: sy }; this.root.classList.add('panning'); return; }
    if (e.button !== 0) return;
    const grip = e.target.closest?.('[data-grip]')?.dataset.grip;
    if (grip) { this.drag = { ...base, kind: grip === 'rot' ? 'rotate' : d.current?.type === 'line' ? 'end' : 'size', grip, start: structuredClone(d.selected), box: d.current ? null : bounds(d.selected) }; return; }
    if (this.cropping) {
      const o = d.get(this.cropping);
      if (o && hits(o, p.x, p.y, 0, d)) { this.drag = { ...base, kind: 'crop', o, ox: o.ox || 0, oy: o.oy || 0 }; return; }
      this.stopCrop();
    }
    const o = this.pick(p), was = o && d.selection.includes(o.id);
    if (!o || (o.lock && !was && base.touch)) {
      if (base.touch) this.drag = { ...base, kind: 'pan', lx: sx, ly: sy, tap: o ? () => d.select(o.id) : () => d.select([]) };
      else { if (!e.shiftKey) d.select([]); this.drag = { ...base, kind: 'marquee', keep: e.shiftKey ? [...d.selection] : [] }; }
      return;
    }
    if (e.shiftKey) { const ids = o.grp ? d.objects.filter(q => q.grp === o.grp).map(q => q.id) : [o.id]; d.select(was ? d.selection.filter(i => !ids.includes(i)) : [...d.selection, o.id], { deep: was }); return; }
    // A finger that starts on something not selected pans when it moves, and selects when it taps
    if (base.touch && !was) { this.drag = { ...base, kind: 'pan', lx: sx, ly: sy, tap: () => d.select(o.id) }; return; }
    if (!was) d.select(o.id);
    this.drag = { ...base, kind: 'move', o, was, start: structuredClone(d.selected), copy: e.altKey, still: d.selected.some(q => q.lock) };
  }

  move(e) {
    if (!this.doc) return;
    const r = this.root.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: sx, y: sy });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.x += mx - this.pinch.x; this.y += my - this.pinch.y; this.pinch.x = mx; this.pinch.y = my;
      this.zoomTo(this.pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / (this.pinch.d || 1), mx, my);
      return;
    }
    const g = this.drag;
    if (!g) {
      if (e.pointerType === 'mouse' && state.tool === 'select' && !e.target.closest('.ds-quick')) { const o = this.cropping ? null : this.pick(this.point(e)), id = o?.id || null; if (id !== this.hover) { this.hover = id; this.root.classList.toggle('over', !!o && !o.lock); this.redraw(); } }
      return;
    }
    if (!g.moved && Math.hypot(sx - g.sx, sy - g.sy) < (g.touch ? 7 : 3)) return;
    const first_ = !g.moved;
    g.moved = true; g.nx = sx; g.ny = sy;
    const p = this.point(e), dx = p.x - g.p.x, dy = p.y - g.p.y, d = this.doc;
    if (g.kind === 'pan') { this.pan(sx - g.lx, sy - g.ly); g.lx = sx; g.ly = sy; return; }
    if (g.kind === 'marquee') {
      const b = this.marquee = { x: Math.min(p.x, g.p.x), y: Math.min(p.y, g.p.y), w: Math.abs(dx), h: Math.abs(dy) };
      const ids = d.objects.filter(o => { if (o.lock || o.hidden) return false; const q = bounds([o]); return q.x < b.x + b.w && q.x + q.w > b.x && q.y < b.y + b.h && q.y + q.h > b.y && !(q.x < b.x && q.y < b.y && q.x + q.w > b.x + b.w && q.y + q.h > b.y + b.h); }).map(o => o.id);
      d.select([...g.keep, ...ids]);
      return;
    }
    if (g.kind === 'move') {
      if (g.still) return;
      if (first_ && g.copy) { const gr = new Map(), copies = g.start.map(o => ({ ...structuredClone(o), id: makeId(), ...(o.grp ? { grp: gr.get(o.grp) || gr.set(o.grp, makeId('g')).get(o.grp) } : {}) })); d.objects.push(...copies); g.start = structuredClone(copies); d.select(copies.map(o => o.id)); }
      this.moveTo(g, e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy], e.ctrlKey || e.metaKey);
    } else if (g.kind === 'rotate') this.turn(g, p, e.shiftKey);
    else if (g.kind === 'size') this.size_(g, p, e);
    else if (g.kind === 'end') this.lineEnd(g, p, e.shiftKey);
    else if (g.kind === 'crop') this.cropTo(g, dx, dy);
    d.live();
  }

  up(e, cancelled) {
    this.pointers.delete(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) this.pinch = null; return; }
    const g = this.drag;
    if (!g) return;
    this.drag = null; this.guides = null; this.marquee = null;
    this.root.classList.remove('panning');
    const d = this.doc;
    if (g.kind === 'pan') { if (!g.moved && !cancelled) g.tap?.(); this.redraw(); return; }
    if (g.kind === 'crop') { this.redraw(); return; }
    if (g.moved) { const label = { move: g.copy ? 'Duplicate' : 'Move', rotate: 'Turn', size: 'Size', end: 'Move line' }[g.kind]; if (label) { d.fit(); d.commitFrom(label, g.before); } } else if (g.kind === 'move' && g.was && !cancelled) {
      // A second click goes deeper: into the group, or into the text
      if (d.selection.length > 1 && g.o.grp) d.select(g.o.id, { deep: true });
      else if (g.o.type === 'text' && !g.o.lock && e.button === 0) { this.startEdit(g.o, e); return; }
    }
    this.redraw();
  }
  /** Takes back a drag that turned into a pinch. */
  cancel() {
    const g = this.drag;
    if (g?.moved && !['pan', 'marquee', 'crop'].includes(g.kind)) { this.doc.load(JSON.parse(g.before)); this.doc.touch({}); }
    this.drag = null; this.guides = null; this.marquee = null; this.redraw();
  }

  moveTo(g, [dx, dy], free) {
    const d = this.doc, b = bounds(g.start);
    this.guides = [];
    if (!free) { const s = this.snap({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, new Set(g.start.map(o => o.id))); dx += s.dx; dy += s.dy; this.guides = s.guides; }
    for (const o of g.start) { const q = d.get(o.id); if (q) { q.x = o.x + dx; q.y = o.y + dy; } }
  }
  /** Lines of the page and of other objects that a box comes close to. */
  lines(skip) {
    if (this.lineCache?.g === this.drag) return this.lineCache;
    const d = this.doc, v = [0, d.w / 2, d.w], h = [0, d.h / 2, d.h];
    for (const o of d.objects) { if (skip.has(o.id) || o.hidden) continue; const b = bounds([o]); if (b.w >= d.w * 0.98 && b.h >= d.h * 0.98) continue; v.push(b.x, b.x + b.w / 2, b.x + b.w); h.push(b.y, b.y + b.h / 2, b.y + b.h); }
    return this.lineCache = { g: this.drag, v, h };
  }
  snap(b, skip) {
    const L = this.lines(skip), lim = SNAP / this.zoom, best = (list, pts) => { let r = null; for (const a of list) for (const q of pts) { const e = a - q; if (Math.abs(e) < lim && (!r || Math.abs(e) < Math.abs(r.e) - 1e-6)) r = { e, a }; } return r; };
    const x = best(L.v, [b.x, b.x + b.w / 2, b.x + b.w]), y = best(L.h, [b.y, b.y + b.h / 2, b.y + b.h]);
    return { dx: x?.e || 0, dy: y?.e || 0, guides: [...(x ? [{ v: x.a }] : []), ...(y ? [{ h: y.a }] : [])] };
  }

  turn(g, p, step) {
    const b = g.box || { ...g.start[0] }, cx = b.x + b.w / 2, cy = b.y + b.h / 2, a0 = Math.atan2(g.p.y - cy, g.p.x - cx), a = Math.atan2(p.y - cy, p.x - cx);
    let da = (a - a0) * 180 / Math.PI;
    const r0 = g.box ? 0 : g.start[0].rot || 0;
    let r = r0 + da;
    if (step) r = Math.round(r / 15) * 15; else { const n = Math.round(r / 45) * 45; if (Math.abs(r - n) < 3) r = n; }
    da = r - r0;
    const c = Math.cos(da * Math.PI / 180), s = Math.sin(da * Math.PI / 180);
    for (const o of g.start) { const q = this.doc.get(o.id), ox = o.x + o.w / 2 - cx, oy = o.y + o.h / 2 - cy; q.rot = norm((o.rot || 0) + da); q.x = cx + ox * c - oy * s - o.w / 2; q.y = cy + ox * s + oy * c - o.h / 2; }
    g.note = `${Math.round(norm(r))}°`;
  }

  size_(g, p, e) {
    const d = this.doc, id = g.grip, E = id.includes('e'), W = id.includes('w'), N = id.includes('n'), S = id.includes('s'), corner = id.length === 2;
    if (g.box) {
      const b = g.box, ax = W ? b.x + b.w : b.x, ay = N ? b.y + b.h : b.y, k = Math.max(0.02, Math.max((p.x - ax) * (W ? -1 : 1) / b.w, (p.y - ay) * (N ? -1 : 1) / b.h));
      for (const o of g.start) { const q = Object.assign(d.get(o.id), structuredClone(o)); scaleObject(q, k, ax, ay); }
      return;
    }
    const o = g.start[0], q = d.get(o.id), m = inverse(matrix({ ...o, fx: false, fy: false }));
    let [lx, ly] = apply(m, p.x, p.y); const [gx, gy] = apply(m, g.p.x, g.p.y);
    lx += (E ? o.w : W ? 0 : gx) - gx; ly += (S ? o.h : N ? 0 : gy) - gy;
    let w = E ? lx : W ? o.w - lx : o.w, h = S ? ly : N ? o.h - ly : o.h;
    this.guides = [];
    if (!o.rot && !(e.ctrlKey || e.metaKey)) {      // edges catch on the same lines as when moving
      const L = this.lines(new Set([o.id])), lim = SNAP / this.zoom, near = (list, v) => list.reduce((b, a) => (Math.abs(a - v) < Math.abs((b ?? Infinity) - v) ? a : b), null);
      if (E || W) { const v = E ? o.x + w : o.x + o.w - w, a = near(L.v, v); if (Math.abs(a - v) < lim) { w = E ? a - o.x : o.x + o.w - a; this.guides.push({ v: a }); } }
      if ((N || S) && !this.guides.length) { const v = S ? o.y + h : o.y + o.h - h, a = near(L.h, v); if (Math.abs(a - v) < lim) { h = S ? a - o.y : o.y + o.h - a; this.guides.push({ h: a }); } }
    }
    w = Math.max(MIN / this.zoom, w); h = Math.max(MIN / this.zoom, h);
    const free = ['shape', 'image', 'calendar'].includes(o.type);
    Object.assign(q, structuredClone(o));
    if (corner && !(e.shiftKey && free)) {
      const snapped = this.guides[0], k = snapped ? (snapped.v !== undefined ? w / o.w : h / o.h) : Math.max(w / o.w, h / o.h);
      scaleObject(q, k, 0, 0); w = q.w; h = q.h;
    } else { q.w = w; if (o.type !== 'text') q.h = h; }
    if (o.type === 'text') { fitBox(q); w = q.w; h = q.h; }
    // The opposite side or corner stays where it is
    const hx = W ? 1 : E ? 0 : 0.5, hy = N ? 1 : S ? 0 : o.type === 'text' ? ({ middle: 0.5, bottom: 1 }[o.va] || 0) : 0.5, a = apply(matrix({ ...o, fx: false, fy: false }), hx * o.w, hy * o.h);
    q.x = 0; q.y = 0;
    const b = apply(matrix({ ...q, fx: false, fy: false }), hx * w, hy * h);
    q.x = a[0] - b[0]; q.y = a[1] - b[1];
    g.note = d.print ? `${(w / MM).toFixed(1)} × ${(h / MM).toFixed(1)} mm` : `${Math.round(w)} × ${Math.round(h)}`;
  }

  lineEnd(g, p, step) {
    const o = g.start[0], q = this.doc.get(o.id), m = matrix(o), fix = apply(m, g.grip === 'a' ? o.w : 0, o.h / 2);
    let x = p.x, y = p.y;
    this.guides = [];
    if (step) { const a = Math.round(Math.atan2(y - fix[1], x - fix[0]) / (Math.PI / 12)) * Math.PI / 12, l = Math.hypot(x - fix[0], y - fix[1]); x = fix[0] + Math.cos(a) * l; y = fix[1] + Math.sin(a) * l; }
    else { const lim = SNAP / this.zoom; if (Math.abs(y - fix[1]) < lim) y = fix[1]; if (Math.abs(x - fix[0]) < lim) x = fix[0]; }
    const [x1, y1, x2, y2] = g.grip === 'a' ? [x, y, ...fix] : [...fix, x, y], len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
    q.w = len; q.rot = norm(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI); q.x = (x1 + x2) / 2 - len / 2; q.y = (y1 + y2) / 2 - q.h / 2; q.fx = q.fy = false;
  }

  // ─── Crop ─────────────────────────────────────────────────────────────────

  startCrop(o) { if (o?.type !== 'image') return; this.stopEdit(); this.doc.select(o.id, { deep: true }); this.cropping = o.id; this.cropBefore = this.doc.snapshot(); this.redraw(); }
  cropTo(g, dx, dy) {
    const o = g.o, a = this.actions.pictureSize(o), s = Math.max(o.w / a.w, o.h / a.h) * (o.zoom || 1), ex = a.w * s - o.w, ey = a.h * s - o.h, r = -(o.rot || 0) * Math.PI / 180;
    let lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
    if (o.fx) lx = -lx; if (o.fy) ly = -ly;
    o.ox = ex > 0.5 ? clamp(g.ox + lx / (ex / 2), -1, 1) : 0; o.oy = ey > 0.5 ? clamp(g.oy + ly / (ey / 2), -1, 1) : 0;
  }
  stopCrop() { if (!this.cropping) return; this.cropping = null; this.doc.commitFrom('Crop', this.cropBefore); this.redraw(); }

  // ─── Typing ───────────────────────────────────────────────────────────────

  startEdit(o, at = null) {
    if (!o || o.type !== 'text' || o.lock) return;
    this.stopEdit(); this.stopCrop();
    this.doc.select(o.id, { deep: true });
    const before = this.doc.snapshot(), area = el('textarea.ds-edit', { spellcheck: 'false', 'aria-label': t('Text'), rows: 1 });
    area.value = o.text;
    this.editing = { id: o.id, area, before };
    load(o.font, o.wt, o.it).catch(() => {});
    area.addEventListener('input', () => { const q = this.doc.get(o.id); if (!q) return; q.text = area.value; fitBox(q); this.doc.live(); emit('typing', q); });
    area.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.stopEdit(); this.root.focus({ preventScroll: true }); } });
    area.addEventListener('blur', () => setTimeout(() => { if (this.editing?.area === area && document.activeElement !== area && document.hasFocus()) this.stopEdit(); }, 120));
    this.root.append(area);
    this.placeEditor(); this.paint();
    area.focus({ preventScroll: true });
    if (at) { const c = caretAt(area, at); if (c !== null) area.setSelectionRange(c, c); else area.select(); } else area.select();
  }
  placeEditor() {
    const E = this.editing, o = E && this.doc?.get(E.id);
    if (!E) return;
    if (!o) { this.editing = null; E.area.remove(); return; }
    const z = this.zoom, straight = o.curve ? { ...o, w: Math.max(o.w, 200 / z) } : o, ink = first(o.fill) || first(o.stroke) || '#000000', pad = o.size * 0.3 * z;      // room for letters that are taller than their line
    Object.assign(E.area.style, {
      left: `${this.x + straight.x * z}px`, top: `${this.y + o.y * z}px`, marginTop: `${-pad}px`, paddingTop: `${pad}px`, paddingBottom: `${pad}px`, width: `${straight.w * z + 1}px`, height: `${Math.max(o.h, o.size * (o.lh || 1.2)) * z + 2 * pad}px`, transform: o.rot ? `rotate(${o.rot}deg)` : '',
      fontFamily: `"${cssName(o.font, o.wt, o.it)}", system-ui`, fontSize: `${o.size * z}px`, lineHeight: `${(o.lh || 1.2) * o.size * z}px`, letterSpacing: `${(o.ls || 0) * o.size * z}px`, textAlign: o.align, textTransform: o.upper ? 'uppercase' : 'none',
      color: ink, caretColor: ink, paddingLeft: o.list ? `${o.size * 1.15 * z}px` : 0, background: o.bg ? first(o.bg) : 'transparent',
    });
    E.area.scrollTop = 0;
  }
  stopEdit() {
    const E = this.editing;
    if (!E) return;
    this.editing = null; E.area.remove();
    const d = this.doc, o = d.get(E.id);
    if (o && !o.text.trim()) { d.page.objects = d.objects.filter(q => q.id !== o.id); d.select([]); }
    d.fit(); d.commitFrom('Edit text', E.before); this.redraw();
  }
}

const norm = a => { a = ((a % 360) + 360) % 360; return Math.round((a > 180 ? a - 360 : a) * 10) / 10; };
function caretAt(area, e) { const p = document.caretPositionFromPoint?.(e.clientX, e.clientY); return p && (p.offsetNode === area) ? p.offset : null; }
export { corners };
