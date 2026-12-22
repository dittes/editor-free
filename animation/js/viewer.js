// viewer.js
// The canvas: shows the animation, plays it, and lets the user select, move, scale, turn and draw.

import { state, on, emit, setBrush, DRAW_TOOLS } from './store.js';
import { el, toast } from './ui.js';
import { t } from './i18n.js';
import { valueAt, putKey } from './anim.js';
import { renderAt, poseAt, toLayer, isOn, makeCanvas, frameAt, sizeOf } from './render.js';
import { uid } from './doc.js';

const RAD = Math.PI / 180;
const isRight = e => e.button === 2 || (e.button === 0 && e.ctrlKey && /Mac/.test(navigator.platform));

/** Change an animatable property at the playhead: into a keyframe when it has keyframes or recording is on. */
export function setProp(l, prop, v, time, record = state.record) {
  const rel = Math.max(0, Math.min(l.end - l.start, time - l.start)), k = l.keys[prop];
  if (k?.length) putKey(l, prop, rel, v);
  else if (record) { const old = structuredClone(l[prop]); if (rel > 1) putKey(l, prop, 0, old); putKey(l, prop, rel, v); } else l[prop] = v;
}
/** Current value at the playhead. */
export const getProp = (l, prop, time) => valueAt(l, prop, time - l.start);

export class Viewer {
  constructor(root) {
    this.root = root;
    this.canvas = el('canvas.av-canvas'); this.over = el('canvas.av-over');
    this.dt = el('div.av-edit'); this.edit = null;
    root.append(this.canvas, this.over, this.dt);
    this.ctx = this.canvas.getContext('2d'); this.ox = this.over.getContext('2d');
    this.view = { z: 1, x: 0, y: 0, fit: true };
    this.doc = null; this.act = null; this.pointers = new Map(); this.space = false; this.hover = null; this.preview = null; this.live = null;
    new ResizeObserver(() => this.resize()).observe(root);
    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.move(e));
    root.addEventListener('pointerup', e => this.up(e));
    root.addEventListener('pointercancel', e => { this.pointers.delete(e.pointerId); this.cancelAct(); });
    root.addEventListener('pointerleave', () => { if (!this.act) { this.hover = null; this.cursorAt = null; this.drawOver(); } });
    root.addEventListener('dblclick', e => { const l = this.hit(this.toDoc(e)); if (l?.type === 'text' && state.tool === 'select') this.editText(l); });
    root.addEventListener('contextmenu', e => { e.preventDefault(); if (!this.doc || this.edit) return; const l = this.hit(this.toDoc(e)); if (l && !this.doc.sel.includes(l.id)) this.doc.select(l.id); emit('canvasmenu', { x: e.clientX, y: e.clientY, layer: l }); });
    root.addEventListener('wheel', e => this.wheel(e), { passive: false });
    on('tool', () => { this.stopEdit(); this.cursor(); this.drawOver(); });
    on('brush', () => this.drawOver());
    on('fonts', () => this.draw());
    this.cursor();
  }

  setDoc(doc) {
    this.stop(); this.stopEdit();
    if (this.doc) { this.doc.removeEventListener('change', this.onDoc); this.doc.removeEventListener('time', this.onTime); this.doc.view = { ...this.view }; }
    this.doc = doc; this.act = null; this.live = null; this.preview = null;
    if (!doc) return;
    this.onDoc = e => { if (this.edit && !doc.layer(this.edit.id)) this.stopEdit(); if (e.detail?.select) this.drawOver(); else this.draw(); };
    this.onTime = () => this.draw();
    doc.addEventListener('change', this.onDoc); doc.addEventListener('time', this.onTime);
    this.view = doc.view || { z: 1, x: 0, y: 0, fit: true };
    this.resize();
  }

  // ─── View ───
  resize() {
    const r = this.root.getBoundingClientRect(), d = devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height; this.dpr = d;
    for (const c of [this.canvas, this.over]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
    if (this.view.fit) this.fit(); else this.draw();
  }
  fit() {
    if (!this.doc) return;
    const { w, h } = this.doc.s, pad = this.w < 500 ? 24 : 56, z = Math.min((this.w - pad) / w, (this.h - pad) / h, w * h < 90000 ? 4 : 2);
    this.view = { z: Math.max(0.02, z), fit: true };
    this.center();
  }
  center() { const { w, h } = this.doc.s; this.view.x = (this.w - w * this.view.z) / 2; this.view.y = (this.h - h * this.view.z) / 2; this.draw(); emit('zoom'); }
  zoomTo(z, at = { x: this.w / 2, y: this.h / 2 }) {
    if (!this.doc) return;
    const v = this.view, n = Math.max(0.05, Math.min(32, z)), k = n / v.z;
    this.view = { z: n, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k, fit: false };
    this.placeEdit(); this.draw(); emit('zoom');
  }
  zoomStep(d) { this.zoomTo(this.view.z * (d > 0 ? 1.25 : 0.8)); }
  wheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const r = this.root.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) this.zoomTo(this.view.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.005)), { x: e.clientX - r.left, y: e.clientY - r.top });
    else { this.view.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; if (!e.shiftKey || e.deltaX) this.view.y -= e.deltaY; this.view.fit = false; this.placeEdit(); this.draw(); }
  }
  toDoc(e) { const r = this.root.getBoundingClientRect(); return { x: (e.clientX - r.left - this.view.x) / this.view.z, y: (e.clientY - r.top - this.view.y) / this.view.z }; }
  toScreen(p) { return { x: p.x * this.view.z + this.view.x, y: p.y * this.view.z + this.view.y }; }

  // ─── Drawing ───
  draw() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.drawNow(); }); }
  drawNow() {
    const { ctx, doc, view: v, dpr: d } = this;
    if (!doc || !this.w) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { w, h, bg } = doc.s, x = Math.round(v.x * d), y = Math.round(v.y * d), W = Math.round(w * v.z * d), H = Math.round(h * v.z * d);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = 16 * d; ctx.shadowOffsetY = 3 * d; ctx.fillStyle = bg || '#fff'; ctx.fillRect(x, y, W, H);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, W, H); ctx.clip();
    if (!bg) { ctx.fillStyle = this.checker(); ctx.fillRect(x, y, W, H); }
    const k = v.z * d;
    ctx.setTransform(k, 0, 0, k, x, y);
    if (v.z >= 6) ctx.imageSmoothingEnabled = false;
    renderAt(ctx, doc, doc.t, { k, under: state.playing ? null : l => { if (l === doc.strip) this.onion(ctx); }, live: this.live, hide: this.edit ? new Set([this.edit.id]) : null });
    ctx.restore();
    this.drawOver();
  }
  checker() {
    const dark = document.documentElement.dataset.theme === 'dark';
    if (this.check?.dark !== dark) { const c = makeCanvas(16, 16), x = c.getContext('2d'); x.fillStyle = dark ? '#3a3a42' : '#fff'; x.fillRect(0, 0, 16, 16); x.fillStyle = dark ? '#2e2e35' : '#e6e6ec'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); this.check = { dark, p: this.ctx.createPattern(c, 'repeat') }; }
    return this.check.p;
  }
  /** While drawing: the frames before (red) and after (blue) shine through. */
  onion(ctx) {
    const { doc } = this, l = doc.strip;
    if (!l || !state.onion || !DRAW_TOOLS.includes(state.tool) || !isOn(l, doc.t, doc.s.dur)) return;
    const i = frameAt(l, doc.t - l.start);
    for (const [off, color, a] of [[-2, '#e03131', 0.14], [-1, '#e03131', 0.3], [1, '#1c7ed6', 0.22]]) {
      const f = l.frames[i + off], src = f?.asset && doc.asset(f.asset);
      if (!src) continue;
      const c = makeCanvas(src.width, src.height), x = c.getContext('2d');
      x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.75; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
      ctx.save(); toLayer(ctx, poseAt(doc.s, l, doc.t)); ctx.globalAlpha = a; ctx.drawImage(c, -l.w / 2, -l.h / 2, l.w, l.h); ctx.restore();
    }
  }

  /** Corners of a layer on the screen: nw ne se sw, and its middle. */
  frameOf(l, bare = false) {
    const pose = poseAt(this.doc.s, l, this.doc.t);
    if (bare) pose.m = { ...pose.m, dx: 0, dy: 0, s: 1, sx: 1, sy: 1, rot: 0, foot: false, top: false };
    const c = this.probe ||= makeCanvas(1, 1).getContext('2d');
    c.setTransform(this.view.z, 0, 0, this.view.z, this.view.x, this.view.y);
    toLayer(c, pose);
    const m = c.getTransform(), at = (x, y) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }), w = pose.w / 2, h = pose.h / 2;
    return { pts: [at(-w, -h), at(w, -h), at(w, h), at(-w, h)], mid: at(0, 0), pose, m };
  }
  get accent() { return this._accent ||= getComputedStyle(document.documentElement).getPropertyValue('--sel-line').trim() || '#2563eb'; }
  set accent(v) { this._accent = v; }

  handles(l) {
    const f = this.frameOf(l, true), [a, b, c, d] = f.pts, mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), top = mid(a, b), len = Math.hypot(top.x - f.mid.x, top.y - f.mid.y) || 1;
    const out = { nw: a, ne: b, se: c, sw: d };
    const wide = Math.hypot(b.x - a.x, b.y - a.y), high = Math.hypot(d.x - a.x, d.y - a.y);
    if (high > 34) { out.e = mid(b, c); out.w = mid(a, d); } if (wide > 34) { out.n = top; out.s = mid(c, d); }
    out.rot = { x: top.x + (top.x - f.mid.x) / len * 24, y: top.y + (top.y - f.mid.y) / len * 24 };
    if (high < 6) out.rot = { x: f.mid.x, y: f.mid.y - 24 };
    return { list: out, f, top };
  }

  drawOver() {
    const { ox: x, doc, dpr: d } = this;
    if (!x || !this.w) return;
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, this.w, this.h);
    if (!doc || state.playing) return;
    const line = pts => { x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.closePath(); };
    x.strokeStyle = this.accent; x.lineWidth = 1.5;
    const drawing = DRAW_TOOLS.includes(state.tool);
    if (!drawing && !this.edit) {
      if (this.hover && !doc.sel.includes(this.hover) && doc.layer(this.hover)) { x.globalAlpha = 0.6; line(this.frameOf(doc.layer(this.hover)).pts); x.stroke(); x.globalAlpha = 1; }
      for (const l of doc.selected) {
        if (!isOn(l, doc.t, doc.s.dur)) continue;
        this.path(l, x);
        const { list, f, top } = this.handles(l);
        x.strokeStyle = this.accent; x.lineWidth = 1.5;
        line(f.pts); x.stroke();
        if (doc.sel.length > 1 || l.locked || state.tool !== 'select') continue;
        x.beginPath(); x.moveTo(top.x, top.y); x.lineTo(list.rot.x, list.rot.y); x.stroke();
        for (const [k, p] of Object.entries(list)) { x.beginPath(); if (k === 'rot') x.arc(p.x, p.y, 5.5, 0, 7); else x.roundRect(p.x - 4.5, p.y - 4.5, 9, 9, 2); x.fillStyle = '#fff'; x.fill(); x.stroke(); }
      }
    }
    if (this.guides) { x.strokeStyle = '#e11d8f'; x.lineWidth = 1; for (const g of this.guides) { x.beginPath(); if (g.x != null) { const p = this.toScreen({ x: g.x, y: 0 }), q = this.toScreen({ x: g.x, y: doc.s.h }); x.moveTo(p.x, p.y - 10); x.lineTo(q.x, q.y + 10); } else { const p = this.toScreen({ x: 0, y: g.y }), q = this.toScreen({ x: doc.s.w, y: g.y }); x.moveTo(p.x - 10, p.y); x.lineTo(q.x + 10, q.y); } x.stroke(); } }
    if (this.act?.kind === 'box') { const a = this.act; x.fillStyle = 'rgba(37,99,235,.1)'; x.strokeStyle = this.accent; const r = [Math.min(a.sx, a.cx), Math.min(a.sy, a.cy), Math.abs(a.cx - a.sx), Math.abs(a.cy - a.sy)]; x.fillRect(...r); x.strokeRect(...r); }
    if (drawing && this.cursorAt && state.tool !== 'fill') { const r = Math.max(1.5, state.brush.size * this.view.z / 2); x.beginPath(); x.arc(this.cursorAt.x, this.cursorAt.y, r, 0, 7); x.strokeStyle = '#fff'; x.lineWidth = 2.4; x.stroke(); x.strokeStyle = '#222'; x.lineWidth = 1; x.stroke(); }
  }
  /** The way a layer travels, with a dot per keyframe. */
  path(l, x) {
    const k = l.keys.pos;
    if (!k || k.length < 2) return;
    x.save(); x.strokeStyle = this.accent; x.setLineDash([4, 4]); x.lineWidth = 1.2; x.beginPath();
    const a = k[0].t, b = k.at(-1).t;
    for (let i = 0; i <= 60; i++) { const v = valueAt(l, 'pos', a + (b - a) * i / 60), p = this.toScreen({ x: v[0], y: v[1] }); if (i) x.lineTo(p.x, p.y); else x.moveTo(p.x, p.y); }
    x.stroke(); x.setLineDash([]);
    for (const q of k) { const p = this.toScreen({ x: q.v[0], y: q.v[1] }); x.beginPath(); x.arc(p.x, p.y, 3.5, 0, 7); x.fillStyle = Math.abs(l.start + q.t - this.doc.t) < 1 ? this.accent : '#fff'; x.fill(); x.stroke(); }
    x.restore();
  }

  // ─── Playing ───
  play(from = null) {
    const { doc } = this;
    if (!doc || state.playing) return;
    this.stopEdit();
    state.playing = true; this.home = doc.t;
    if (from != null) doc.t = from; else if (doc.t >= doc.s.dur - 1) doc.t = 0;
    let t0 = performance.now() - doc.t;
    const tick = now => {
      if (!state.playing || this.doc !== doc) return;
      let q = now - t0;
      if (q >= doc.s.dur) { if (state.once) { doc.seek(doc.s.dur); this.stop(); return; } t0 = now - (q % doc.s.dur); q = now - t0; }
      const step = 1000 / doc.s.fps;
      const at = doc.smooth ? Math.floor(q / step + 1e-6) * step : q;     // show the same frames as the export
      if (doc.t !== at) { doc.t = at; doc.dispatchEvent(new CustomEvent('time')); }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    emit('play');
  }
  stop() { if (!state.playing) return; state.playing = false; cancelAnimationFrame(this.raf); emit('play'); this.draw(); }
  toggle() { if (state.playing) this.stop(); else this.play(); }
  get busy() { return !!this.act || state.playing || !!this.edit; }

  // ─── Pointer ───
  hit(p) {
    const { doc } = this, c = this.probe ||= makeCanvas(1, 1).getContext('2d'), slack = 5 / this.view.z;
    for (const l of [...doc.s.layers].reverse()) {
      if (l.locked || !isOn(l, doc.t, doc.s.dur)) continue;
      const pose = poseAt(doc.s, l, doc.t);
      if (pose.opacity * pose.m.op < 0.02) { if (!doc.sel.includes(l.id)) continue; }
      c.setTransform(1, 0, 0, 1, 0, 0); toLayer(c, pose);
      const m = c.getTransform().invertSelf(), x = m.a * p.x + m.c * p.y + m.e, y = m.b * p.x + m.d * p.y + m.f;
      const sx = slack / Math.max(0.05, Math.abs(pose.scale[0])), sy = slack / Math.max(0.05, Math.abs(pose.scale[1]));
      if (Math.abs(x) > pose.w / 2 + sx || Math.abs(y) > pose.h / 2 + sy) continue;
      if (l.type === 'frames' && l.frames.length && l.name && pose.w >= doc.s.w - 1) {       // see-through parts of a full-size drawing let clicks pass
        const f = l.frames[frameAt(l, doc.t - l.start)], src = f?.asset && doc.asset(f.asset);
        if (!doc.sel.includes(l.id) && (!src || !this.opaque(src, (x / pose.w + 0.5) * src.width, (y / pose.h + 0.5) * src.height))) continue;
      }
      return l;
    }
    return null;
  }
  opaque(src, x, y) { const c = this.dot ||= makeCanvas(1, 1).getContext('2d', { willReadFrequently: true }); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 1, 1); c.drawImage(src, -Math.floor(x), -Math.floor(y)); return c.getImageData(0, 0, 1, 1).data[3] > 8; }
  handleAt(e) {
    const l = this.doc?.active;
    if (!l || l.locked || state.tool !== 'select' || !isOn(l, this.doc.t, this.doc.s.dur)) return null;
    const r = this.root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, reach = e.pointerType === 'touch' ? 20 : 9, { list } = this.handles(l);
    for (const k of ['rot', 'se', 'nw', 'ne', 'sw', 'e', 'w', 'n', 's']) if (list[k] && Math.hypot(list[k].x - x, list[k].y - y) <= reach) return k;
    return null;
  }
  cursor(e) {
    let c = 'default';
    if (this.space || state.tool === 'hand') c = this.act?.kind === 'pan' ? 'grabbing' : 'grab';
    else if (state.tool === 'fill') c = 'crosshair'; else if (DRAW_TOOLS.includes(state.tool)) c = 'none';
    else if (e && this.doc) {
      const h = this.handleAt(e);
      if (h === 'rot') c = 'grab';
      else if (h) { const a = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }[h] + getProp(this.doc.active, 'rot', this.doc.t); c = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][Math.round(((a % 180) + 180) % 180 / 45) % 4]; }
      else if (this.hover) c = 'move';
    }
    this.root.style.cursor = c;
  }

  down(e) {
    if (!this.doc) return;
    if (this.edit) { if (this.dt.contains(e.target)) return; this.stopEdit(); }
    if (isRight(e)) return;
    this.root.focus({ preventScroll: true });
    this.root.setPointerCapture(e.pointerId);
    const r = this.root.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    this.pointers.set(e.pointerId, { x: sx, y: sy });
    if (this.pointers.size === 2) { this.cancelAct(); const [a, b] = [...this.pointers.values()]; this.act = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), v: { ...this.view }, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; return; }
    if (this.act) return;
    if (state.playing) this.stop();
    if (e.button === 1 || this.space || state.tool === 'hand') { this.act = { kind: 'pan', sx, sy, v: { ...this.view } }; this.cursor(); return; }
    const p = this.toDoc(e), { doc } = this;
    if (DRAW_TOOLS.includes(state.tool)) { if (e.altKey) this.pickColor(p); else this.startStroke(e, p); return; }
    const h = this.handleAt(e);
    if (h) {
      const l = doc.active;
      doc.begin();
      this.act = { kind: h === 'rot' ? 'rotate' : 'scale', h, l: l.id, p, pos: [...getProp(l, 'pos', doc.t)], rot: getProp(l, 'rot', doc.t), scale: [...getProp(l, 'scale', doc.t)], size: sizeOf(l), font: l.size, w: l.w, h0: l.h, stroke: l.strokeW, pad: l.box?.pad };
      return;
    }
    const l = this.hit(p);
    if (!l) { if (!e.shiftKey) doc.select([]); this.act = { kind: 'box', sx, sy, cx: sx, cy: sy, base: [...doc.sel] }; return; }
    if (e.shiftKey) { doc.select(doc.sel.includes(l.id) ? doc.sel.filter(i => i !== l.id) : [...doc.sel, l.id]); return; }
    const was = doc.sel.includes(l.id);
    if (!was) doc.select(l.id);
    this.act = { kind: 'move', p, moved: false, alt: e.altKey, only: was ? l.id : null, from: doc.selected.filter(q => !q.locked).map(q => ({ id: q.id, pos: [...getProp(q, 'pos', doc.t)] })) };
  }

  move(e) {
    if (!this.doc) return;
    const r = this.root.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, a = this.act, { doc } = this;
    this.cursorAt = { x: sx, y: sy };
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: sx, y: sy });
    const p = this.toDoc(e);
    if (!a) {
      const l = state.tool === 'select' && !state.playing && e.pointerType !== 'touch' ? this.hit(p) : null;
      if ((l?.id || null) !== this.hover) { this.hover = l?.id || null; this.drawOver(); }
      else if (DRAW_TOOLS.includes(state.tool)) this.drawOver();
      this.cursor(e);
      return;
    }
    if (a.kind === 'pinch') {
      const [q, w] = [...this.pointers.values()];
      if (!w) return;
      const d = Math.hypot(q.x - w.x, q.y - w.y), m = { x: (q.x + w.x) / 2, y: (q.y + w.y) / 2 }, z = Math.max(0.05, Math.min(32, a.v.z * d / a.d)), k = z / a.v.z;
      this.view = { z, x: m.x - (a.m.x - a.v.x) * k, y: m.y - (a.m.y - a.v.y) * k, fit: false };
      this.draw(); emit('zoom');
    } else if (a.kind === 'pan') { this.view = { ...a.v, x: a.v.x + sx - a.sx, y: a.v.y + sy - a.sy, fit: false }; this.draw(); }
    else if (a.kind === 'box') {
      a.cx = sx; a.cy = sy;
      const q = [Math.min(a.sx, sx), Math.min(a.sy, sy), Math.max(a.sx, sx), Math.max(a.sy, sy)];
      if (q[2] - q[0] > 3 || q[3] - q[1] > 3) { const ids = doc.s.layers.filter(l => !l.locked && isOn(l, doc.t, doc.s.dur)).filter(l => { const f = this.frameOf(l).pts, x = f.map(i => i.x), y = f.map(i => i.y); return Math.min(...x) < q[2] && Math.max(...x) > q[0] && Math.min(...y) < q[3] && Math.max(...y) > q[1]; }).map(l => l.id); doc.select([...(e.shiftKey ? a.base : []), ...ids]); }
      this.drawOver();
    } else if (a.kind === 'stroke') { for (const c of e.getCoalescedEvents?.() || [e]) this.addPoint(c); this.paintStroke(); }
    else this.drag(a, p, e);
  }

  drag(a, p, e) {
    const { doc } = this;
    if (a.kind === 'move') {
      let dx = p.x - a.p.x, dy = p.y - a.p.y;
      if (!a.moved && Math.hypot(dx, dy) * this.view.z < 3) return;
      if (!a.moved) {
        a.moved = true; doc.begin();
        if (a.alt) { const made = a.from.map(f => { const l = doc.layer(f.id), c = structuredClone(l); c.id = uid('l'); doc.s.layers.splice(doc.s.layers.indexOf(l) + 1, 0, c); return { ...f, id: c.id }; }); a.from = made; doc.sel = made.map(f => f.id); }
      }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      this.guides = null;
      if (state.snap && !e.ctrlKey && !e.metaKey && a.from.length) [dx, dy] = this.snapMove(a, dx, dy);
      for (const f of a.from) { const l = doc.layer(f.id); if (l) setProp(l, 'pos', [round(f.pos[0] + dx), round(f.pos[1] + dy)], doc.t); }
    } else if (a.kind === 'rotate') {
      const l = doc.layer(a.l), g = q => Math.atan2(q.y - a.pos[1], q.x - a.pos[0]) / RAD;
      let v = a.rot + g(p) - g(a.p);
      while (v - a.rot > 180) v -= 360; while (v - a.rot < -180) v += 360;
      if (a.last != null) { while (v - a.last > 180) v -= 360; while (v - a.last < -180) v += 360; }
      a.last = v;
      if (e.shiftKey) v = Math.round(v / 15) * 15; else for (const s of [0, 90, 180, 270, -90, -180, -270, 360, -360]) if (Math.abs(v - s) < 2.5) v = s;
      setProp(l, 'rot', Math.round(v * 10) / 10, doc.t);
    } else if (a.kind === 'scale') this.scale(a, p, e);
    doc.changed({ live: true });
  }

  scale(a, p, e) {
    const { doc } = this, l = doc.layer(a.l), c = Math.cos(-a.rot * RAD), s = Math.sin(-a.rot * RAD), turn = (x, y) => [x * c - y * s, x * s + y * c];
    const w = a.size.w * a.scale[0], h = a.size.h * a.scale[1], hx = a.h.includes('e') ? 1 : a.h.includes('w') ? -1 : 0, hy = a.h.includes('s') ? 1 : a.h.includes('n') ? -1 : 0;
    const [dx, dy] = turn(p.x - a.p.x, p.y - a.p.y), mid = e.altKey ? 2 : 1;
    let kx = hx ? 1 + dx * hx * mid / (w || 1) : 1, ky = hy ? 1 + dy * hy * mid / (h || 1) : 1;
    const corner = hx && hy, free = l.type === 'shape' && !['symbol', 'star', 'heart', 'sparkle', 'burst'].includes(l.shape);
    if (corner && !(free && e.shiftKey)) { const k = Math.abs(kx - 1) * Math.abs(w) > Math.abs(ky - 1) * Math.abs(h) ? kx : ky; kx = ky = k; }
    const min = 4 / Math.max(1, Math.abs(w)), minY = 4 / Math.max(1, Math.abs(h));
    kx = Math.max(min, kx); ky = Math.max(minY, ky);
    const keyed = l.keys.scale?.length || state.record;
    if (keyed || l.type === 'frames' || (l.type === 'text' && !corner)) setProp(l, 'scale', [a.scale[0] * kx, a.scale[1] * ky].map(v => Math.round(v * 1000) / 1000), doc.t);
    else if (l.type === 'text') { l.size = Math.max(4, Math.round(a.font * kx * 10) / 10); const k = l.size / a.font; kx = ky = k; if (a.stroke) l.strokeW = Math.round(a.stroke * k * 10) / 10; if (a.pad != null) l.box.pad = a.pad * k; }
    else { l.w = Math.round(a.w * kx * 10) / 10; if (!(l.type === 'shape' && l.shape === 'line')) l.h = Math.round(a.h0 * ky * 10) / 10; }
    if (!e.altKey) { const ox = hx * w * (kx - 1) / 2, oy = hy * h * (ky - 1) / 2, ic = Math.cos(a.rot * RAD), is = Math.sin(a.rot * RAD); setProp(l, 'pos', [round(a.pos[0] + ox * ic - oy * is), round(a.pos[1] + ox * is + oy * ic)], doc.t, state.record && !!l.keys.pos?.length); }
    else setProp(l, 'pos', a.pos, doc.t, false);
  }

  snapMove(a, dx, dy) {
    const { doc } = this, l = doc.layer(a.from[0].id), reach = 6 / this.view.z, pose = poseAt(doc.s, l, doc.t), rad = pose.rot * RAD;
    const w = Math.abs(pose.w * pose.scale[0]), h = Math.abs(pose.h * pose.scale[1]), hw = (Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))) / 2, hh = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2;
    const xs = [0, doc.s.w / 2, doc.s.w], ys = [0, doc.s.h / 2, doc.s.h];
    for (const o of doc.s.layers) if (!doc.sel.includes(o.id) && isOn(o, doc.t, doc.s.dur) && o.type !== 'frames') { const q = poseAt(doc.s, o, doc.t), ow = Math.abs(q.w * q.scale[0]) / 2, oh = Math.abs(q.h * q.scale[1]) / 2; xs.push(q.pos[0], q.pos[0] - ow, q.pos[0] + ow); ys.push(q.pos[1], q.pos[1] - oh, q.pos[1] + oh); }
    const best = (at, half, list) => { let b = null; for (const s of list) for (const o of [0, -half, half]) { const d = s - (at + o); if (Math.abs(d) < reach && (!b || Math.abs(d) < Math.abs(b.d) - 0.01)) b = { d, s }; } return b; };
    const gx = best(a.from[0].pos[0] + dx, hw, xs), gy = best(a.from[0].pos[1] + dy, hh, ys);
    this.guides = [...(gx ? [{ x: gx.s }] : []), ...(gy ? [{ y: gy.s }] : [])];
    return [dx + (gx?.d || 0), dy + (gy?.d || 0)];
  }

  up(e) {
    this.pointers.delete(e.pointerId);
    const a = this.act;
    if (!a || !this.doc) return;
    if (a.kind === 'pinch') { if (!this.pointers.size) this.act = null; return; }
    this.act = null; this.guides = null;
    if (a.kind === 'move') { if (a.moved) this.doc.commit(a.alt ? 'Duplicate' : 'Move'); else if (a.only && this.doc.sel.length > 1) this.doc.select(a.only); }
    else if (a.kind === 'rotate') this.doc.commit('Rotate'); else if (a.kind === 'scale') this.doc.commit('Resize');
    else if (a.kind === 'stroke') this.endStroke(a);
    this.cursor(e); this.draw();
  }
  cancelAct() { const a = this.act; this.act = null; this.guides = null; this.live = null; if (a && this.doc?.edit) this.doc.cancel(); this.draw(); }

  // ─── Drawing frame by frame ───
  /** The frames layer to draw on; makes one when there is none. */
  drawLayer() {
    const { doc } = this;
    let l = doc.strip;
    if (l && !l.locked && isOn(l, doc.t, doc.s.dur)) return l;
    if (l?.locked) { toast(t('This layer is locked.'), { kind: 'warn' }); return null; }
    if (l) { doc.seek(Math.max(l.start, Math.min(l.end - 1, doc.t))); return l; }
    emit('newdrawing');
    l = doc.strip;
    return l;
  }
  local(l, p) { const c = this.probe ||= makeCanvas(1, 1).getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); toLayer(c, poseAt(this.doc.s, l, this.doc.t)); const m = c.getTransform().invertSelf(); return [m.a * p.x + m.c * p.y + m.e + l.w / 2, m.b * p.x + m.d * p.y + m.f + l.h / 2]; }
  startStroke(e, p) {
    const l = this.drawLayer();
    if (!l) return;
    const { doc } = this, f = l.frames[frameAt(l, doc.t - l.start)], src = f.asset && doc.asset(f.asset);
    const W = src?.width || Math.round(l.w), H = src?.height || Math.round(l.h), base = makeCanvas(W, H);
    if (src) base.getContext('2d').drawImage(src, 0, 0);
    if (state.tool === 'fill') { const [x, y] = this.local(l, p); if (flood(base, x * W / l.w, y * H / l.h, state.brush.color)) this.storeFrame(l, f, base, 'Fill'); return; }
    this.act = { kind: 'stroke', l, f, base, pts: [], k: W / l.w, tool: e.pointerType === 'pen' && e.button === 5 ? 'eraser' : state.tool, pen: e.pointerType === 'pen' };
    this.live = { layer: l.id, frame: f.id, canvas: makeCanvas(W, H) };
    this.addPoint(e); this.paintStroke();
  }
  addPoint(e) {
    const a = this.act, [x, y] = this.local(a.l, this.toDoc(e)), last = a.pts.at(-1), q = 1 - Math.min(0.85, state.brush.smooth * 0.8);
    const pr = a.pen ? Math.max(0.12, e.pressure) * 1.4 : 1;
    if (last) { const nx = last.x + (x * a.k - last.x) * q, ny = last.y + (y * a.k - last.y) * q; if (Math.hypot(nx - last.x, ny - last.y) < 0.4) return; a.pts.push({ x: nx, y: ny, p: last.p + (pr - last.p) * 0.4 }); }
    else a.pts.push({ x: x * a.k, y: y * a.k, p: pr });
    a.tip = { x: x * a.k, y: y * a.k, p: pr };
  }
  paintStroke() {
    const a = this.act, c = this.live.canvas, x = c.getContext('2d');
    x.globalCompositeOperation = 'copy'; x.drawImage(a.base, 0, 0);
    x.globalCompositeOperation = a.tool === 'eraser' ? 'destination-out' : 'source-over';
    x.strokeStyle = x.fillStyle = state.brush.color; x.lineCap = x.lineJoin = 'round';
    const size = state.brush.size * a.k, pts = a.pts.length > 1 ? [...a.pts, a.tip] : a.pts;
    if (pts.length === 1) { x.beginPath(); x.arc(pts[0].x, pts[0].y, size * pts[0].p / 2, 0, 7); x.fill(); }
    else if (!a.pen) { x.lineWidth = size; x.beginPath(); x.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length - 1; i++) x.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2); x.lineTo(pts.at(-1).x, pts.at(-1).y); x.stroke(); }
    else for (let i = 1; i < pts.length; i++) { x.lineWidth = Math.max(0.5, size * (pts[i].p + pts[i - 1].p) / 2); x.beginPath(); const m = (u, v) => [(u.x + v.x) / 2, (u.y + v.y) / 2]; if (i === 1) x.moveTo(pts[0].x, pts[0].y); else x.moveTo(...m(pts[i - 2], pts[i - 1])); x.quadraticCurveTo(pts[i - 1].x, pts[i - 1].y, ...(i === pts.length - 1 ? [pts[i].x, pts[i].y] : m(pts[i - 1], pts[i]))); x.stroke(); }
    this.draw();
  }
  endStroke(a) { const c = this.live.canvas; this.live = null; this.storeFrame(a.l, a.f, c, a.tool === 'eraser' ? 'Erase' : 'Draw'); }
  storeFrame(l, f, canvas, label) {
    const { doc } = this;
    doc.change(label, s => { const q = s.layers.find(x => x.id === l.id)?.frames.find(x => x.id === f.id); if (q) q.asset = doc.addAsset(canvas); });
  }

  // ─── Typing on the canvas ───
  editText(l) {
    if (l.locked || l.type !== 'text') return;
    this.stop(); this.stopEdit();
    const { doc } = this;
    if (!isOn(l, doc.t, doc.s.dur)) doc.seek(l.start);
    doc.select(l.id); doc.begin();
    const box = el('textarea.av-text', { spellcheck: false, rows: 1, 'aria-label': t('Text') });
    box.value = l.text;
    this.edit = { id: l.id, box };
    this.dt.replaceChildren(box);
    box.addEventListener('input', () => { const q = doc.layer(l.id); if (!q) return; q.text = box.value || ' '; this.placeEdit(); doc.changed({ live: true, text: true }); });
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.stopEdit(); this.root.focus(); } });
    box.addEventListener('pointerdown', e => e.stopPropagation());
    this.placeEdit();
    box.focus(); box.select();
    this.draw();
  }
  placeEdit() {
    const l = this.edit && this.doc.layer(this.edit.id);
    if (!l) return;
    const { box } = this.edit, f = this.frameOf(l, true), z = this.view.z, pad = l.box ? l.box.pad ?? l.size * 0.35 : 0;
    const w = f.pose.w, h = f.pose.h;
    Object.assign(box.style, {
      width: `${w + l.size}px`, height: `${h}px`, padding: `${pad * 0.6}px ${pad + l.size / 2}px`, transform: `translate(${f.mid.x}px, ${f.mid.y}px) rotate(${f.pose.rot}deg) scale(${z * f.pose.scale[0]}, ${z * f.pose.scale[1]}) translate(-50%, -50%)`,
      font: `${l.italic ? 'italic ' : ''}${l.bold ? 700 : 400} ${l.size}px/${l.lh} ${l.font.includes(',') ? l.font : `"${l.font}", sans-serif`}`, color: getProp(l, 'fill', this.doc.t), textAlign: l.align, letterSpacing: `${l.spacing / 100}em`, background: l.box ? l.box.color : 'transparent', borderRadius: `${l.box?.radius ?? 0}px`, caretColor: getProp(l, 'fill', this.doc.t),
    });
  }
  stopEdit() {
    const e = this.edit;
    if (!e) return;
    this.edit = null; this.dt.replaceChildren();
    const l = this.doc.layer(e.id);
    if (l && !l.text.trim()) this.doc.s.layers.splice(this.doc.s.layers.indexOf(l), 1);
    this.doc.commit('Edit text');
    this.draw();
  }
  pickColor(p) { const c = makeCanvas(1, 1), x = c.getContext('2d'); x.translate(-Math.floor(p.x), -Math.floor(p.y)); renderAt(x, this.doc, this.doc.t); const d = x.getImageData(0, 0, 1, 1).data; if (d[3]) setBrush({ color: `#${[d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('')}` }); }
}

const round = v => Math.round(v * 10) / 10;

/** Fill an area of similar colour, a little under its outline so no gap stays. */
function flood(c, px, py, color) {
  const w = c.width, h = c.height, X = Math.floor(px), Y = Math.floor(py);
  if (X < 0 || Y < 0 || X >= w || Y >= h) return false;
  const ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, w, h), d = img.data, o = (Y * w + X) * 4, from = [d[o], d[o + 1], d[o + 2], d[o + 3]];
  const n = parseInt(color.slice(1), 16), to = [n >> 16, (n >> 8) & 255, n & 255], seen = new Uint8Array(w * h), stack = [Y * w + X];
  const same = i => { const q = i * 4; if (!from[3]) return d[q + 3] < 110; return Math.abs(d[q] - from[0]) + Math.abs(d[q + 1] - from[1]) + Math.abs(d[q + 2] - from[2]) + Math.abs(d[q + 3] - from[3]) < 90; };
  while (stack.length) {
    let i = stack.pop();
    if (seen[i] || !same(i)) continue;
    const row = Math.floor(i / w) * w;
    while (i > row && !seen[i - 1] && same(i - 1)) i--;
    for (let up = false, dn = false; i < row + w && !seen[i] && same(i); i++) {
      seen[i] = 1;
      if (i >= w) { const q = !seen[i - w] && same(i - w); if (q && !up) stack.push(i - w); up = q; }
      if (i + w < w * h) { const q = !seen[i + w] && same(i + w); if (q && !dn) stack.push(i + w); dn = q; }
    }
  }
  const area = makeCanvas(w, h), ax = area.getContext('2d'), a = ax.createImageData(w, h);
  for (let i = 0; i < seen.length; i++) if (seen[i]) { a.data[i * 4] = to[0]; a.data[i * 4 + 1] = to[1]; a.data[i * 4 + 2] = to[2]; a.data[i * 4 + 3] = 255; }
  ax.putImageData(a, 0, 0);
  if (from[3]) { ctx.drawImage(area, 0, 0); return true; }
  ctx.globalCompositeOperation = 'destination-over';
  for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.drawImage(area, x, y);
  ctx.globalCompositeOperation = 'source-over';
  return true;
}

