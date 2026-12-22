// viewer.js
// The canvas: draws the meme, plays animations, and handles selecting, moving, resizing,
// rotating, typing on the picture, framing pictures inside panels and drawing by hand.

import { state, emit, on } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { U, uid } from './doc.js';
import { draw, prepare, applyEffects, hasEffects, timing, layoutText, shown, fontCss, pictureBox, visibleAt, forgetLayouts } from './render.js';
import { makeCanvas } from './media.js';

const ZOOMS = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const isMobile = () => document.body.classList.contains('mobile');
const turn = (x, y, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

export class Viewer {
  constructor(root, actions) {
    this.root = root; this.actions = actions;
    this.doc = null; this.zoom = 1; this.mode = 'fit';
    this.time = 0; this.playing = false;
    this.canvas = el('canvas.mm-canvas');
    this.ui = el('div.mm-ui');
    this.stage = el('div.mm-stage', this.canvas, this.ui);
    this.inner = el('div.mm-inner', this.stage);
    root.append(this.inner);
    this.bar = el('div.mm-play', { hidden: true });
    root.parentElement.append(this.bar);
    this.buildPlaybar();
    root.dataset.tool = state.tool;
    on('tool', tool => { root.dataset.tool = tool; this.stopEdit(); if (tool === 'pen') this.doc?.select([]); });
    new ResizeObserver(() => { if (this.mode === 'fit') this.fit(); }).observe(root);
    document.fonts.addEventListener?.('loadingdone', () => { forgetLayouts(); this.refresh(); });
    this.bindPointer();
  }

  get k() { return this.doc ? this.zoom * this.doc.out / U : 1; }      // CSS pixels per unit

  setDoc(doc) {
    this.stopEdit();
    for (const [n, f] of this.bound || []) this.doc?.removeEventListener(n, f);
    this.doc = doc;
    this.time = 0; this.playing = false;
    if (!doc) { this.bar.hidden = true; return; }
    this.bound = [['change', () => this.refresh()], ['live', () => this.refresh()], ['select', () => { if (this.editing && !doc.selection.includes(this.editing.o.id)) this.stopEdit(); this.renderUI(); }]];
    for (const [n, f] of this.bound) doc.addEventListener(n, f);
    this.playing = timing(doc).dur > 0;
    this.mode = 'fit';
    this.fit();
    this.refresh();
  }

  // ─── Drawing ──────────────────────────────────────────────────────────────

  /** The document changed: size, picture and handles. */
  refresh() {
    const doc = this.doc;
    if (!doc) return;
    if (this.lastH !== doc.height || this.lastOut !== doc.out) { this.lastH = doc.height; this.lastOut = doc.out; if (this.mode === 'fit') this.fit(); else this.applyZoom(); }
    const { dur } = timing(doc);
    if (dur && !this.hadTime) this.playing = true;
    this.hadTime = !!dur;
    if (!dur) { this.playing = false; this.time = 0; }
    this.bar.hidden = !dur;
    this.invalidate();
    this.renderUI();
    const id = (this.prepId = (this.prepId || 0) + 1);
    prepare(doc).then(() => { if (id === this.prepId) this.invalidate(); });
  }

  invalidate() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(now => { this.raf = 0; this.paint(now); });
  }

  async paint(now) {
    const doc = this.doc;
    if (!doc) return;
    const { dur, fps } = timing(doc);
    if (this.playing && dur) {
      if (this.clock) this.time = (this.time + now - this.clock) % dur;
      this.clock = now;
      this.updatePlaybar(dur);
    } else this.clock = 0;
    const drawn = !this.playing || !this.lastPaint || now - this.lastPaint >= 1000 / Math.max(10, fps) - 4;
    if (drawn && !this.busy) {
      this.lastPaint = now;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = Math.max(1, Math.min(2400, Math.round(U * this.k * dpr))), h = Math.max(1, Math.round(doc.height * w / U));
      const opts = { time: this.time, placeholders: true, hide: this.editing?.o.id };
      if (hasEffects(doc.effects)) {
        this.busy = true; this.again = false;
        const s = Math.min(1, 1200 / w), off = makeCanvas(w * s, h * s);
        draw(off.getContext('2d'), doc, opts);
        try { await applyEffects(off, doc.effects); } finally { this.busy = false; }
        if (this.doc !== doc) return;
        this.size(w, h);
        this.canvas.getContext('2d').drawImage(off, 0, 0, w, h);
        if (this.again) this.invalidate();
      } else { this.size(w, h); draw(this.canvas.getContext('2d'), doc, opts); }
      emit('painted');
    } else if (this.busy) this.again = true;
    if (this.playing && dur) this.invalidate();
  }
  size(w, h) { if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }

  // ─── Playback ─────────────────────────────────────────────────────────────

  buildPlaybar() {
    this.playBtn = el('button.icon-btn', { 'data-tip': 'Play or pause', 'data-key': 'Space', 'aria-label': t('Play or pause'), onclick: () => this.togglePlay() });
    this.scrub = el('input.slider', { type: 'range', min: 0, max: 1000, step: 1, value: 0, 'aria-label': t('Position') });
    this.scrub.addEventListener('input', () => { this.playing = false; this.time = Math.min(0.9999, this.scrub.value / 1000) * timing(this.doc).dur; this.updatePlaybar(); this.invalidate(); });
    this.timeLabel = el('span.mm-time');
    this.bar.append(this.playBtn, this.scrub, this.timeLabel);
  }
  updatePlaybar(dur = timing(this.doc).dur) {
    const ic = this.playing ? 'pause' : 'play';
    if (this.playIcon !== ic) { this.playIcon = ic; this.playBtn.innerHTML = icon(ic, 18); }
    if (this.playing) this.scrub.value = Math.round(this.time / dur * 1000);
    const s = `${(this.time / 1000).toFixed(1)} / ${(dur / 1000).toFixed(1)} s`;
    if (this.timeLabel.textContent !== s) this.timeLabel.textContent = s;
  }
  togglePlay() { if (!this.doc || !timing(this.doc).dur) return; this.playing = !this.playing; this.clock = 0; this.updatePlaybar(); this.invalidate(); }

  // ─── Handles, empty panels, quick bar ─────────────────────────────────────

  renderUI() {
    const doc = this.doc;
    if (!doc) return;
    const k = this.k, kids = [];
    for (const p of doc.panels) {
      const r = doc.panelRect(p);
      if (!p.asset) {
        const small = Math.min(r.w, r.h) * k < 110;
        kids.push(el(`button.mm-add${small ? '.small' : ''}`, { type: 'button', dataset: { panel: p.id }, style: { left: `${(r.x + r.w / 2) * k}px`, top: `${(r.y + r.h / 2) * k}px` }, 'aria-label': t('Add picture'),
          onclick: () => this.actions.pickPanelPicture(p.id) }, el('span', { html: icon('image', small ? 18 : 24) }), small ? null : el('span', t('Add picture'))));
      }
      if (p.id === doc.panel) kids.push(el('div.mm-panel', { style: this.box(r) }));
    }
    const sel = doc.selected;
    for (const o of sel) {
      const node = el('div.sel.mm-sel', { style: { ...this.box(o), transform: `rotate(${o.rot || 0}deg)` } });
      if (sel.length === 1 && this.editing?.o !== o) {
        const small = Math.min(o.w, o.h) * k < 34;
        for (const h of Object.keys(HANDLES)) if (!small || h === 'se') node.append(el(`div.handle.h-${h}`, { dataset: { h } }));
        node.append(el('div.mm-rot', { dataset: { h: 'rot' }, 'data-tip': 'Turn', html: icon('rotateRight', 13) }));
      }
      kids.push(node);
    }
    for (const g of this.guides || []) kids.push(el('div.mm-guide', { style: g.x !== undefined ? { left: `${g.x * k}px`, top: 0, bottom: 0, width: '1px' } : { top: `${g.y * k}px`, left: 0, right: 0, height: '1px' } }));
    const pop = this.quickbar();
    if (pop) kids.push(pop);
    if (this.editing) kids.push(this.editing.area);
    // Keep the focused text area in place: re-appending it would drop the focus
    const keep = this.editing?.area;
    if (keep && keep.parentNode === this.ui) { [...this.ui.children].forEach(n => { if (n !== keep) n.remove(); }); this.ui.prepend(...kids.filter(n => n !== keep)); this.placeEditor(); } else this.ui.replaceChildren(...kids);
  }
  box(r) { const k = this.k; return { left: `${r.x * k}px`, top: `${r.y * k}px`, width: `${r.w * k}px`, height: `${r.h * k}px` }; }

  quickbar() {
    const doc = this.doc, A = this.actions, o = doc.current, p = doc.currentPanel;
    if (this.dragging || this.editing || (!o && !(p?.asset))) return null;
    const btn = (ic, tip, fn) => el('button.icon-btn.sm', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn });
    const r = o || doc.panelRect(p), k = this.k;
    const items = o ? [
      o.type === 'text' ? btn('editText', 'Edit text', () => this.startEdit(o)) : o.type === 'sticker' || o.type === 'image' ? btn('flipH', 'Mirror', () => A.flip()) : null,
      btn('bringForward', 'Bring forward', () => A.order(1)), btn('sendBackward', 'Send backward', () => A.order(-1)),
      btn('duplicate', 'Duplicate', () => A.duplicate()), btn('trash', 'Delete', () => A.remove())]
      : [btn('swap', 'Replace picture', () => A.pickPanelPicture(p.id)), btn('zoomOut', 'Smaller', () => A.panelZoom(1 / 1.15)), btn('zoomIn', 'Larger', () => A.panelZoom(1.15)), btn('rotateRight', 'Turn', () => A.panelTurn()), btn('flipH', 'Mirror', () => A.flip()), btn('trash', 'Remove picture', () => A.remove())];
    const w = items.filter(Boolean).length * 28 + 10;
    const H = doc.height * k;
    let y = (r.y + r.h) * k + 12;
    if (p) y = (r.y + r.h) * k - 46;
    else if (o.rot) y = (r.y + r.h / 2) * k + Math.hypot(r.w, r.h) / 2 * k + 6;
    if (y + 40 > H + 60) y = Math.max(6, r.y * k - 74);
    const x = Math.max(4, Math.min(U * k - w - 4, (r.x + r.w / 2) * k - w / 2));
    return el('div.sel-pop.mm-quick', { style: { left: `${x}px`, top: `${y}px` }, onpointerdown: e => e.stopPropagation() }, ...items);
  }

  // ─── Typing on the picture ────────────────────────────────────────────────

  startEdit(o, first = null) {
    if (o?.type !== 'text' || this.editing?.o === o) return;
    this.stopEdit();
    if (this.doc.current !== o) this.doc.select(o.id);
    const area = el('textarea.mm-edit', { spellcheck: 'false', 'aria-label': t('Caption') });
    area.value = first ?? o.text;
    this.editing = { o, area, before: this.doc.snapshot() };
    if (first !== null) o.text = first;
    area.addEventListener('input', () => { o.text = area.value; this.doc.live(); emit('typing', o); });
    area.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.stopEdit(); this.root.focus(); } });
    area.addEventListener('blur', () => this.stopEdit());
    area.addEventListener('pointerdown', e => e.stopPropagation());
    this.ui.append(area);
    this.refresh();
    area.focus();
    if (first === null) area.select(); else area.setSelectionRange(area.value.length, area.value.length);
  }
  placeEditor() {
    const { o, area } = this.editing, k = this.k, { size, lines } = layoutText(o, true);
    const lh = size * o.line * k, free = Math.max(0, o.h * k - lines.length * lh);
    Object.assign(area.style, { ...this.box(o), transform: `rotate(${o.rot || 0}deg)`, font: fontCss(o, size * k), lineHeight: `${lh}px`, textAlign: o.align, color: o.color,
      paddingTop: `${o.valign === 'top' ? 0 : o.valign === 'bottom' ? free : free / 2}px`, textTransform: o.upper ? 'uppercase' : 'none', opacity: o.opacity ?? 1,
      paddingLeft: `${(o.bg ? 0.35 : o.strokeW / 2) * size * k}px`, paddingRight: `${(o.bg ? 0.35 : o.strokeW / 2) * size * k - 1}px`,
      webkitTextStroke: o.strokeW ? `${size * k * o.strokeW}px ${o.stroke}` : '', paintOrder: 'stroke fill', caretColor: o.strokeW ? o.color : 'auto', background: o.bg || 'transparent' });
    area.placeholder = shown({ ...o, text: '' }, true);
  }
  stopEdit() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    ed.area.remove();
    this.doc?.commitFrom('Edit text', ed.before);
  }

  // ─── Zoom ─────────────────────────────────────────────────────────────────

  fit() {
    if (!this.doc) return;
    this.mode = 'fit';
    const r = this.root.getBoundingClientRect(), m = isMobile();
    if (r.width < 10) return;
    const availW = Math.max(60, r.width - (m ? 24 : 80)), availH = Math.max(60, r.height - (m ? 70 : 100));
    this.zoom = Math.max(0.03, Math.min(availW / this.doc.out, availH / (this.doc.out * this.doc.height / U), 2));
    this.applyZoom();
  }
  zoomTo(z, anchor) {
    if (!this.doc) return;
    this.mode = 'custom';
    this.zoom = Math.max(0.05, Math.min(8, z));
    const r = this.root.getBoundingClientRect();
    const ax = anchor ? anchor.x - r.left : r.width / 2, ay = anchor ? anchor.y - r.top : r.height / 2;
    const fx = (this.root.scrollLeft + ax) / Math.max(1, this.inner.offsetWidth), fy = (this.root.scrollTop + ay) / Math.max(1, this.inner.offsetHeight);
    this.applyZoom();
    this.root.scrollLeft = fx * this.inner.offsetWidth - ax; this.root.scrollTop = fy * this.inner.offsetHeight - ay;
  }
  zoomStep(dir) {
    const z = this.zoom;
    this.zoomTo(dir > 0 ? ZOOMS.find(v => v > z + 0.001) ?? z * 1.25 : [...ZOOMS].reverse().find(v => v < z - 0.001) ?? z / 1.25);
  }
  applyZoom() {
    const w = this.k * U;
    this.stage.style.width = `${w}px`;
    this.stage.style.height = `${w * this.doc.height / U}px`;
    this.invalidate();
    this.renderUI();
    emit('zoom', this.zoom);
  }

  // ─── Pointer ──────────────────────────────────────────────────────────────

  point(e) { const r = this.stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.k, y: (e.clientY - r.top) / this.k }; }

  hit(x, y) {
    const { dur } = timing(this.doc), slack = 8 / this.k;
    for (const o of [...this.doc.objects].reverse()) {
      if (o.hidden || !visibleAt(o, this.time, dur)) continue;
      const [lx, ly] = turn(x - o.x - o.w / 2, y - o.y - o.h / 2, -(o.rot || 0));
      const pad = o.type === 'pen' ? slack : 0;
      if (Math.abs(lx) > o.w / 2 + pad || Math.abs(ly) > o.h / 2 + pad) continue;
      if (o.type === 'pen' && !this.nearStroke(o, lx + o.w / 2, ly + o.h / 2)) continue;
      return o;
    }
    return null;
  }
  nearStroke(o, x, y) {
    const lim = o.width / 2 + 10 / this.k, P = o.pts.map(([a, b]) => [a * o.w, b * o.h]);
    return P.some(([ax, ay], i) => {
      const [bx, by] = P[i + 1] || [ax, ay], l = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0;
      return Math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay)) <= lim;
    });
  }
  panelAt(x, y) { return this.doc.panels.find(p => { const r = this.doc.panelRect(p); return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; }) || null; }

  bindPointer() {
    const root = this.root, pts = new Map();
    let act = null, pinch = null;

    root.addEventListener('pointerdown', e => {
      if (!this.doc || e.target.closest('.mm-add, .mm-quick, .mm-edit')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        act?.cancel?.(); act = null;
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom };
        return;
      }
      if (e.button === 2) return;
      if (this.editing) this.stopEdit();
      const pt = this.point(e);
      if (state.tool === 'hand' || this.spaceDown || e.button === 1) act = this.panView(e);
      else if (e.button !== 0) return;
      else if (state.tool === 'pen') act = this.drawStroke(pt);
      else act = this.grab(e, pt);
      if (!act) return;
      e.preventDefault();
      root.focus({ preventScroll: true });
      try { root.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    });
    root.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        this.zoomTo(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        return;
      }
      if (!act) return;
      const evs = act.fine && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of evs.length ? evs : [e]) act.move(ev, this.point(ev));
    });
    const end = (e, cancelled) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      const a = act; act = null;
      if (!a) return;
      if (cancelled) a.cancel?.(); else a.up?.(e, this.point(e));
    };
    root.addEventListener('pointerup', e => end(e, false));
    root.addEventListener('pointercancel', e => end(e, true));
    root.addEventListener('dblclick', e => {
      if (!this.doc || state.tool !== 'select' || e.target.closest('.mm-add, .mm-quick, .mm-edit')) return;
      const { x, y } = this.point(e), o = this.hit(x, y);
      if (o?.type === 'text') this.startEdit(o);
      else if (!o) { const p = this.panelAt(x, y); if (p) this.actions.pickPanelPicture(p.id); }
    });
    root.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.0022), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    root.addEventListener('contextmenu', e => {
      if (!this.doc || e.target.closest('.mm-edit')) return;
      e.preventDefault();
      const { x, y } = this.point(e), o = this.hit(x, y);
      if (o) { if (!this.doc.selection.includes(o.id)) this.doc.select(o.id); } else this.doc.select([], this.panelAt(x, y)?.id || null);
      emit('canvasmenu', { x: e.clientX, y: e.clientY });
    });
  }

  panView(e) {
    const root = this.root, s = { x: e.clientX, y: e.clientY, l: root.scrollLeft, t: root.scrollTop };
    root.classList.add('panning');
    const stop = () => root.classList.remove('panning');
    return { move: ev => { root.scrollLeft = s.l - (ev.clientX - s.x); root.scrollTop = s.t - (ev.clientY - s.y); }, up: stop, cancel: stop };
  }

  /** A drag that changes the document: live while moving, one undo step at the end. */
  drag(label, move, done) {
    const doc = this.doc, before = doc.snapshot();
    const finish = () => { this.dragging = false; this.guides = null; };
    return {
      move: (e, pt) => { this.dragging = true; move(e, pt); doc.live(); },
      up: () => { const moved = this.dragging; finish(); done?.(moved); if (moved) doc.commitFrom(label, before); else this.renderUI(); },
      cancel: () => { finish(); doc.load(JSON.parse(before)); doc.touch(); },
    };
  }

  grab(e, pt) {
    const doc = this.doc, h = e.target.closest?.('[data-h]')?.dataset.h;
    if (h && doc.current) return h === 'rot' ? this.rotate(doc.current) : this.resize(doc.current, h, pt);
    const o = this.hit(pt.x, pt.y);
    if (!o) {
      const p = this.panelAt(pt.x, pt.y);
      const was = doc.panel === p?.id && !doc.selection.length;
      doc.select([], p?.id || null);
      if (p?.asset && (was || !isMobile())) return this.frame(p, pt);
      return { move() {}, up() {} };
    }
    const already = doc.selection.includes(o.id) && doc.selection.length === 1;
    if (e.shiftKey) doc.select(doc.selection.includes(o.id) ? doc.selection.filter(i => i !== o.id) : [...doc.selection, o.id]);
    else if (!doc.selection.includes(o.id)) doc.select(o.id);
    const items = doc.selected.map(q => ({ o: q, x: q.x, y: q.y }));
    return this.drag('Move', (ev, q) => {
      let dx = q.x - pt.x, dy = q.y - pt.y;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (!ev.altKey && items.length) [dx, dy] = this.snap(items, dx, dy);
      for (const it of items) { it.o.x = it.x + dx; it.o.y = it.y + dy; }
    }, moved => { if (!moved && already && o.type === 'text' && e.pointerType !== 'mouse') this.startEdit(o); });
  }

  /** Stick to the middle and the edges of the meme and of its panels, and to other objects' middles. */
  snap(items, dx, dy) {
    const doc = this.doc, lim = 7 / this.k, ids = new Set(items.map(i => i.o.id));
    const x0 = Math.min(...items.map(i => i.x)) + dx, x1 = Math.max(...items.map(i => i.x + i.o.w)) + dx, y0 = Math.min(...items.map(i => i.y)) + dy, y1 = Math.max(...items.map(i => i.y + i.o.h)) + dy;
    const X = [0, U / 2, U], Y = [0, doc.height / 2, doc.height, doc.top, doc.top + doc.ph];
    for (const p of doc.panels) { const r = doc.panelRect(p); X.push(r.x + r.w / 2); Y.push(r.y + r.h / 2); }
    for (const o of doc.objects) if (!ids.has(o.id) && !o.hidden) { X.push(o.x + o.w / 2); Y.push(o.y + o.h / 2); }
    const best = (own, lines) => { let b = null; for (const v of own) for (const l of lines) if (Math.abs(l - v) < lim && (!b || Math.abs(l - v) < Math.abs(b.d))) b = { d: l - v, l }; return b; };
    const bx = best([(x0 + x1) / 2, x0, x1], X), by = best([(y0 + y1) / 2, y0, y1], Y);
    this.guides = [bx && { x: bx.l }, by && { y: by.l }].filter(Boolean);
    return [dx + (bx?.d || 0), dy + (by?.d || 0)];
  }

  rotate(o) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    return this.drag('Turn', (e, p) => {
      let a = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90;
      a = ((Math.round(a) + 540) % 360) - 180;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      else for (const s of [0, 90, -90, 180, -180]) if (Math.abs(a - s) < 4) a = s;
      o.rot = a === -180 ? 180 : a;
    });
  }

  resize(o, h, pt) {
    const [sx, sy] = HANDLES[h], s = { x: o.x, y: o.y, w: o.w, h: o.h, max: o.max, width: o.width }, rot = o.rot || 0;
    const corner = sx && sy, free = o.type === 'text' || o.type === 'censor';
    const c0 = [s.x + s.w / 2, s.y + s.h / 2];
    const [ax, ay] = turn(-sx * s.w / 2, -sy * s.h / 2, rot);      // the opposite side stays put
    const fixed = [c0[0] + ax, c0[1] + ay];
    return this.drag('Resize', (e, p) => {
      const [dx, dy] = turn(p.x - pt.x, p.y - pt.y, -rot);
      let w = Math.max(20, s.w + sx * dx), hh = Math.max(20, s.h + sy * dy);
      if (corner && free === e.shiftKey) { const f = Math.max(w / s.w, hh / s.h); w = s.w * f; hh = s.h * f; }
      if (corner && o.type === 'text') o.max = Math.round(Math.max(12, Math.min(600, s.max * Math.max(w / s.w, hh / s.h))));
      if (o.type === 'pen' && corner) o.width = s.width * w / s.w;
      const [cx, cy] = turn(sx * w / 2, sy * hh / 2, rot);
      o.w = w; o.h = hh;
      o.x = fixed[0] + cx - w / 2; o.y = fixed[1] + cy - hh / 2;
    });
  }

  /** Drag a picture inside its panel. */
  frame(p, pt) {
    const doc = this.doc, a = doc.assets.get(p.asset);
    if (!a) return null;
    const b = pictureBox(p, doc.panelRect(p), a), ox = p.ox, oy = p.oy;
    return this.drag('Move picture', (e, q) => {
      const lim = v => Math.max(-1, Math.min(1, v));
      if (b.mx > 0.5) p.ox = lim(ox + (q.x - pt.x) / b.mx);
      if (b.my > 0.5) p.oy = lim(oy + (q.y - pt.y) / b.my);
    });
  }

  drawStroke(pt) {
    const doc = this.doc, pts = [[pt.x, pt.y]], { color, width } = state.pen;
    const before = doc.snapshot();
    const o = { id: uid(), type: 'pen', x: 0, y: 0, w: U, h: doc.height, rot: 0, opacity: 1, color, width, pts: [[pt.x / U, pt.y / doc.height]] };
    doc.objects.push(o);
    doc.live();
    const drop = () => { doc.objects = doc.objects.filter(q => q !== o); };
    return {
      fine: true,
      move: (e, q) => { const l = pts.at(-1); if (Math.hypot(q.x - l[0], q.y - l[1]) < 1.5 / this.k) return; pts.push([q.x, q.y]); o.pts.push([q.x / U, q.y / doc.height]); doc.live(); },
      up: () => {
        // Give the stroke a box of its own
        const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), m = width / 2;
        const x = Math.min(...xs) - m, y = Math.min(...ys) - m, w = Math.max(...xs) + m - x, h = Math.max(...ys) + m - y;
        Object.assign(o, { x, y, w, h, pts: pts.map(q => [+((q[0] - x) / w).toFixed(4), +((q[1] - y) / h).toFixed(4)]) });
        doc.commitFrom('Draw', before);
      },
      cancel: () => { drop(); doc.touch(); },
    };
  }
}
