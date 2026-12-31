// viewer.js
// The slide editor: one slide on a stage that zooms to fit, with selection,
// move / resize / rotate handles, smart guides and snapping, marquee selection,
// keyboard nudging, the insert tools, rich text editing in place and the
// speaker-notes panel.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, isMac } from './ui.js';
import { t } from './i18n.js';
import { slideHTML, objectHTML, parasHTML, PX } from './render.js';
import { newText, newShape, bounds, uid } from './doc.js';
import { resolveColor, contrastOn } from './themes.js';
import { mediaUrl } from './media.js';
import { createPlayer, playerOptions } from './player.js';
import { addPlayerStyles, playerLabels } from './presenter.js';

const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3];
const HANDLES = [['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1], ['sw', -1, 1], ['w', -1, 0]];
const isLine = o => o.type === 'shape' && (o.shape === 'line' || o.shape === 'arrow');
const rad = d => d * Math.PI / 180;

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1;
    this.fit = true;
    this.tool = 'select';
    this.editing = null;      // {id, kind:'text'|'table', node}
    this.root.replaceChildren(
      this.scroller = el('div.dv-scroll', { tabindex: 0 },
        this.pad = el('div.dv-pad',
          this.stage = el('div.dv-stage',
            this.slideEl = el('div.dv-slide'),
            this.overlay = el('div.dv-overlay')))),
      this.notesWrap = el('div.dv-notes',
        el('div.dv-notes-head', el('span', t('Speaker notes'))),
        this.notes = el('textarea.dv-notes-input', { placeholder: t('Click to add speaker notes'), spellcheck: true, 'aria-label': t('Speaker notes') })),
    );
    this.root.classList.add('empty');
    this.bind();
    new ResizeObserver(() => { if (this.fit) this.applyZoom(); }).observe(this.scroller);
    on('layout', () => this.fit && this.applyZoom());
  }

  // ─── Document ──────────────────────────────────────────────────────────────

  setDoc(doc) {
    this.stopPreview();
    if (this.editing) this.endEdit();
    this.doc?.removeEventListener('change', this.onChange);
    this.doc?.removeEventListener('selection', this.onSel);
    this.doc?.removeEventListener('slide', this.onSlide);
    this.doc = doc;
    this.root.classList.toggle('empty', !doc);
    if (!doc) { this.slideEl.replaceChildren(); this.overlay.replaceChildren(); return; }
    this.onChange = e => this.onDocChange(e.detail || {});
    this.onSel = () => { this.drawOverlay(); emit('selection'); };
    this.onSlide = () => { if (this.editing) this.endEdit(); this.render(); emit('slide'); emit('selection'); };
    doc.addEventListener('change', this.onChange);
    doc.addEventListener('selection', this.onSel);
    doc.addEventListener('slide', this.onSlide);
    this.fit = true;
    this.render();
    emit('slide');
  }

  onDocChange(detail) {
    if (detail.fromEdit && this.editing) { this.drawOverlay(); emit('selection'); return; }
    if (this.editing && !this.doc.objById(this.editing.id, this.doc.slide)) this.endEdit(false);
    if (this.editing && !detail.fromEdit) {
      // A format change while typing: redraw the text being edited, keep the caret
      const caret = this.saveCaret();
      this.renderEditing();
      this.restoreCaret(caret);
    } else this.render();
    emit('selection');
  }

  get size() { return this.doc?.size || { w: 1280, h: 720 }; }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const editingId = this.editing?.id;
    this.stopPreview();
    this.slideEl.innerHTML = slideHTML(doc.slide, doc, { edit: true });
    const inner = this.slideEl.firstElementChild;
    inner.style.transformOrigin = '0 0';
    if (editingId) {
      const obj = doc.objById(editingId, doc.slide);
      if (obj) this.beginEditDom(obj, this.editing.kind, false); else this.editing = null;
    }
    this.applyZoom();
    this.notes.value = doc.slide.notes || '';
    this.root.classList.toggle('notes-on', !!state.opts.view.notes);
  }

  /** Re-render a few objects after a live drag (no undo step). */
  renderObjects(ids) {
    const doc = this.doc, size = this.size;
    for (const id of ids) {
      const obj = doc.objById(id, doc.slide);
      const node = this.slideEl.querySelector(`.sobj[data-id="${CSS.escape(id)}"]`);
      if (!obj || !node) continue;
      if (this.preview?.id === id) this.stopPreview();
      const tmp = document.createElement('div');
      tmp.innerHTML = objectHTML(obj, doc.theme, size, { edit: true });
      node.replaceWith(tmp.firstElementChild);
    }
    this.drawOverlay();
  }

  /** Play or pause a video on the slide while editing. */
  togglePreview(id) {
    if (this.preview?.id === id) { this.preview.toggle(); return; }
    this.stopPreview();
    const o = this.doc?.objById(id, this.doc.slide);
    const box = this.slideEl.querySelector(`.sobj[data-id="${CSS.escape(id)}"]`);
    if (!o || !box || !o.playable || !mediaUrl(o.media)) return;
    addPlayerStyles();
    this.preview = createPlayer(box, playerOptions(o), mediaUrl(o.media), playerLabels());
    this.preview.id = id;
    box.classList.add('vid-preview');
    this.preview.play();
  }

  stopPreview() { this.preview?.destroy(); this.preview = null; }

  // ─── Zoom ──────────────────────────────────────────────────────────────────

  fitZoom() {
    const { w, h } = this.size;
    const mobile = document.body.classList.contains('mobile');
    const pad = mobile ? 16 : 56;
    const W = this.scroller.clientWidth - pad, H = this.scroller.clientHeight - pad;
    return Math.max(0.05, Math.min(W / w, H / h));
  }

  applyZoom() {
    if (!this.doc) return;
    if (this.fit) this.zoom = this.fitZoom();
    const { w, h } = this.size;
    const z = this.zoom;
    this.stage.style.width = `${w * z}px`;
    this.stage.style.height = `${h * z}px`;
    const inner = this.slideEl.firstElementChild;
    if (inner) inner.style.transform = `scale(${z})`;
    this.drawOverlay();
    emit('zoom');
  }

  zoomTo(z, { fit = false, anchor = null } = {}) {
    if (!this.doc) return;
    const sc = this.scroller;
    const before = anchor ? this.toSlide(anchor.x, anchor.y) : null;
    this.fit = fit;
    if (!fit) this.zoom = Math.max(0.1, Math.min(4, z));
    this.applyZoom();
    if (before && !fit) {
      const r = this.stage.getBoundingClientRect();
      sc.scrollLeft += r.left + before.x * this.size.w * this.zoom - anchor.x;
      sc.scrollTop += r.top + before.y * this.size.h * this.zoom - anchor.y;
    }
  }

  zoomStep(dir) {
    const z = this.zoom;
    const next = dir > 0 ? ZOOMS.find(v => v > z + 0.01) : [...ZOOMS].reverse().find(v => v < z - 0.01);
    this.zoomTo(next ?? z);
  }

  zoomFit() { this.zoomTo(0, { fit: true }); }

  // ─── Coordinates ───────────────────────────────────────────────────────────

  /** Client point → slide fractions. */
  toSlide(cx, cy) {
    const r = this.stage.getBoundingClientRect();
    return { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height };
  }

  /** Is a slide point (fractions) inside an object? tol in design px. */
  hitObj(o, p, tol = 4) {
    const { w: W, h: H } = this.size;
    const px = p.x * W, py = p.y * H;
    if (isLine(o)) {
      const [x1, y1, x2, y2] = lineEnds(o, W, H);
      const L2 = (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1;
      const u = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / L2));
      return Math.hypot(px - (x1 + u * (x2 - x1)), py - (y1 + u * (y2 - y1))) <= Math.max(tol, 8 / this.zoom);
    }
    const cx = (o.x + o.w / 2) * W, cy = (o.y + o.h / 2) * H;
    const a = rad(-(o.rot || 0));
    const dx = px - cx, dy = py - cy;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= o.w * W / 2 + tol && Math.abs(ly) <= o.h * H / 2 + tol;
  }

  hitTest(p) {
    const objs = this.doc.slide.objects;
    // Selected objects win, so a selected object under another can still be dragged
    for (const o of [...objs].reverse()) if (this.doc.selection.includes(o.id) && this.hitObj(o, p)) return o;
    for (const o of [...objs].reverse()) if (this.hitObj(o, p)) return o;
    return null;
  }

  // ─── Overlay: selection, handles, guides ───────────────────────────────────

  drawOverlay(guides = []) {
    const doc = this.doc;
    const ov = this.overlay;
    ov.replaceChildren();
    if (!doc) return;
    const { w: W, h: H } = this.size, z = this.zoom;
    const sel = doc.selected;
    const single = sel.length === 1 ? sel[0] : null;
    for (const o of sel) {
      if (isLine(o)) {
        const [x1, y1, x2, y2] = lineEnds(o, W, H);
        const len = Math.hypot(x2 - x1, y2 - y1) * z;
        const ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
        ov.append(el('div.dv-linesel', { style: { left: `${x1 * z}px`, top: `${y1 * z}px`, width: `${len}px`, transform: `rotate(${ang}deg)` } }));
        if (single && !o.locked) {
          ov.append(el('div.dv-h.dv-end', { dataset: { end: '1' }, style: { left: `${x1 * z}px`, top: `${y1 * z}px` } }));
          ov.append(el('div.dv-h.dv-end', { dataset: { end: '2' }, style: { left: `${x2 * z}px`, top: `${y2 * z}px` } }));
        }
        continue;
      }
      const box = el(`div.dv-sel${this.editing?.id === o.id ? '.editing' : ''}`, { style: {
        left: `${o.x * W * z}px`, top: `${o.y * H * z}px`, width: `${o.w * W * z}px`, height: `${o.h * H * z}px`,
        transform: o.rot ? `rotate(${o.rot}deg)` : null,
      } });
      if (single && this.editing?.id !== o.id) {
        for (const [k] of HANDLES) box.append(el(`div.dv-h.h-${k}`, { dataset: { h: k } }));
        box.append(el('div.dv-rot-line'), el('div.dv-h.dv-rot', { dataset: { h: 'rot' }, 'data-tip': 'Rotate' }));
      }
      ov.append(box);
    }
    if (sel.length > 1) {
      const b = bounds(sel);
      ov.append(el('div.dv-group', { style: { left: `${b.x * W * z}px`, top: `${b.y * H * z}px`, width: `${b.w * W * z}px`, height: `${b.h * H * z}px` } },
        ...['nw', 'ne', 'se', 'sw'].map(k => el(`div.dv-h.h-${k}`, { dataset: { h: k } }))));
    }
    for (const g of guides) {
      ov.append(el(`div.dv-guide.${g.axis}`, { style: g.axis === 'v'
        ? { left: `${g.pos * W * z}px`, top: `${g.from * H * z}px`, height: `${(g.to - g.from) * H * z}px` }
        : { top: `${g.pos * H * z}px`, left: `${g.from * W * z}px`, width: `${(g.to - g.from) * W * z}px` } }));
    }
    if (this.marquee) {
      const m = this.marquee;
      ov.append(el('div.dv-marquee', { style: { left: `${Math.min(m.x1, m.x2) * W * z}px`, top: `${Math.min(m.y1, m.y2) * H * z}px`, width: `${Math.abs(m.x2 - m.x1) * W * z}px`, height: `${Math.abs(m.y2 - m.y1) * H * z}px` } }));
    }
    if (this.sizeTip) ov.append(el('div.dv-sizetip', { style: { left: `${this.sizeTip.x}px`, top: `${this.sizeTip.y}px` } }, this.sizeTip.text));
  }

  // ─── Snapping ──────────────────────────────────────────────────────────────

  /** Snap a moving box (fractions). Returns {dx, dy, guides}. */
  snap(box, ignore, { x = true, y = true } = {}) {
    const v = state.opts.view;
    if (!v.snap && !v.guides) return { dx: 0, dy: 0, guides: [] };
    const { w: W, h: H } = this.size;
    const tx = 6 / this.zoom / W, ty = 6 / this.zoom / H;
    const others = this.doc.slide.objects.filter(o => !ignore.includes(o.id));
    const vx = [0, 0.5, 1], hy = [0, 0.5, 1];
    for (const o of others) { vx.push(o.x, o.x + o.w / 2, o.x + o.w); hy.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const mine = { x: [box.x, box.x + box.w / 2, box.x + box.w], y: [box.y, box.y + box.h / 2, box.y + box.h] };
    let bx = null, by = null;
    if (x) for (const m of mine.x) for (const c of vx) { const d = c - m; if (Math.abs(d) < tx && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, pos: c }; }
    if (y) for (const m of mine.y) for (const c of hy) { const d = c - m; if (Math.abs(d) < ty && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, pos: c }; }
    const guides = [];
    const nb = { x: box.x + (bx?.d || 0), y: box.y + (by?.d || 0), w: box.w, h: box.h };
    if (bx && v.guides) {
      const rel = others.filter(o => [o.x, o.x + o.w / 2, o.x + o.w].some(c => Math.abs(c - bx.pos) < 1e-6));
      const ys = [nb.y, nb.y + nb.h, ...rel.flatMap(o => [o.y, o.y + o.h])];
      guides.push({ axis: 'v', pos: bx.pos, from: rel.length ? Math.min(...ys) : 0, to: rel.length ? Math.max(...ys) : 1 });
    }
    if (by && v.guides) {
      const rel = others.filter(o => [o.y, o.y + o.h / 2, o.y + o.h].some(c => Math.abs(c - by.pos) < 1e-6));
      const xs = [nb.x, nb.x + nb.w, ...rel.flatMap(o => [o.x, o.x + o.w])];
      guides.push({ axis: 'h', pos: by.pos, from: rel.length ? Math.min(...xs) : 0, to: rel.length ? Math.max(...xs) : 1 });
    }
    return v.snap ? { dx: bx?.d || 0, dy: by?.d || 0, guides } : { dx: 0, dy: 0, guides };
  }

  // ─── Pointer input ─────────────────────────────────────────────────────────

  bind() {
    const sc = this.scroller;
    this.pointers = new Map();
    sc.addEventListener('pointerdown', e => this.onDown(e));
    sc.addEventListener('dblclick', e => this.onDbl(e));
    sc.addEventListener('contextmenu', e => {
      if (!this.doc || this.editing) return;
      e.preventDefault();
      const p = this.toSlide(e.clientX, e.clientY);
      const hit = this.hitTest(p);
      if (hit && !this.doc.selection.includes(hit.id)) this.doc.select(this.doc.withGroups([hit.id]));
      if (!hit) this.doc.select([]);
      emit('ctxmenu', { x: e.clientX, y: e.clientY, kind: hit ? 'object' : 'slide' });
    });
    sc.addEventListener('wheel', e => {
      if (!this.doc || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.01), { anchor: { x: e.clientX, y: e.clientY } });
    }, { passive: false });
    sc.addEventListener('keydown', e => this.onKey(e));
    this.notes.addEventListener('input', () => {
      const doc = this.doc;
      if (!doc) return;
      const s = doc.slide, v = this.notes.value;
      doc.change('Edit notes', () => { s.notes = v; }, { merge: `notes-${s.id}`, fromEdit: true });
    });
    // Touch: pinch to zoom
    sc.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); }, true);
    const lift = e => { this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this.pinch = null; };
    sc.addEventListener('pointerup', lift, true);
    sc.addEventListener('pointercancel', lift, true);
    sc.addEventListener('pointermove', e => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size !== 2) return;
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (!this.pinch) { this.pinch = { d, z: this.zoom }; this.cancelDrag?.(); return; }
      this.zoomTo(this.pinch.z * d / this.pinch.d, { anchor: mid });
    }, true);
    sc.addEventListener('touchmove', e => { if (e.touches.length > 1 || this.dragging) e.preventDefault(); }, { passive: false });
  }

  setTool(tool) {
    this.tool = tool;
    this.root.dataset.tool = tool;
    emit('tool', tool);
  }

  onDown(e) {
    const doc = this.doc;
    if (!doc || e.button > 0) return;
    if (this.pinch || this.pointers.size > 1) return;
    if (this.editing) {
      const inEdit = e.target.closest('[contenteditable="true"]');
      if (inEdit) return; // caret placement in the text being edited
      this.endEdit();
    }
    if (e.target.closest('.dv-notes')) return;
    const p = this.toSlide(e.clientX, e.clientY);
    const handle = e.target.closest('.dv-h');
    this.scroller.focus({ preventScroll: true });

    if (this.tool === 'hand' || e.button === 1) return this.panDrag(e);
    if (handle) { e.preventDefault(); return handle.dataset.end ? this.endpointDrag(e, handle.dataset.end) : handle.dataset.h === 'rot' ? this.rotateDrag(e) : doc.selection.length > 1 ? this.scaleDrag(e, handle.dataset.h) : this.resizeDrag(e, handle.dataset.h); }
    if (this.tool !== 'select') { e.preventDefault(); return this.createDrag(e, p); }

    const hit = this.hitTest(p);
    if (!hit) {
      if (e.pointerType === 'touch' && !e.shiftKey) { doc.select([]); return; }
      return this.marqueeDrag(e, p);
    }
    e.preventDefault();
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      const unit = doc.withGroups([hit.id]);
      const ids = doc.selection.includes(hit.id) ? doc.selection.filter(i => !unit.includes(i)) : [...doc.selection, ...unit];
      doc.select(ids);
      return;
    }
    if (!doc.selection.includes(hit.id)) doc.select(doc.withGroups([hit.id]));
    this.moveDrag(e, p, hit);
  }

  /** A drag gesture with a movement threshold. */
  drag(e, { move, up, threshold = 3 }) {
    const sx = e.clientX, sy = e.clientY;
    let started = false;
    const target = this.scroller;
    try { target.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    const mv = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return;
      started = true; this.dragging = true;
      move(ev);
    };
    const fin = ev => {
      if (ev.pointerId !== e.pointerId) return;
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', fin);
      target.removeEventListener('pointercancel', fin);
      this.dragging = false;
      this.cancelDrag = null;
      up(ev, started, ev.type === 'pointercancel');
    };
    this.cancelDrag = () => fin({ pointerId: e.pointerId, type: 'pointercancel', clientX: sx, clientY: sy });
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', fin);
    target.addEventListener('pointercancel', fin);
  }

  panDrag(e) {
    const sc = this.scroller, sl = sc.scrollLeft, st = sc.scrollTop;
    this.root.classList.add('panning');
    this.drag(e, {
      threshold: 0,
      move: ev => { sc.scrollLeft = sl - (ev.clientX - e.clientX); sc.scrollTop = st - (ev.clientY - e.clientY); },
      up: () => this.root.classList.remove('panning'),
    });
  }

  /** Apply live geometry, then on release record one undo step. */
  liveEdit(ids, label, apply, { onUp } = {}) {
    const doc = this.doc, slide = doc.slide;
    const orig = new Map(ids.map(id => [id, structuredClone(doc.objById(id, slide))]));
    return {
      update: fn => { for (const id of ids) { const o = doc.objById(id, slide); Object.assign(o, structuredClone(orig.get(id))); fn(o, orig.get(id)); } this.renderObjects(ids); },
      commit: (started, cancelled) => {
        const finals = new Map(ids.map(id => [id, structuredClone(doc.objById(id, slide))]));
        for (const id of ids) Object.assign(doc.objById(id, slide), orig.get(id));
        this.sizeTip = null;
        if (started && !cancelled) doc.change(label, () => { for (const id of ids) Object.assign(doc.objById(id, slide), finals.get(id)); });
        else if (started) this.render(); // redrawing after a plain click would swallow the double-click
        onUp?.();
        this.drawOverlay();
      },
      orig,
    };
  }

  moveDrag(e, p0, hit) {
    const doc = this.doc;
    const ids = doc.selection.filter(id => !doc.objById(id, doc.slide)?.locked);
    if (!ids.length) return;
    const live = this.liveEdit(ids, 'Move');
    const box0 = bounds([...live.orig.values()]);
    let guides = [];
    this.drag(e, {
      move: ev => {
        const p = this.toSlide(ev.clientX, ev.clientY);
        let dx = p.x - p0.x, dy = p.y - p0.y;
        if (ev.shiftKey) { if (Math.abs(dx * this.size.w) > Math.abs(dy * this.size.h)) dy = 0; else dx = 0; }
        const sn = this.snap({ ...box0, x: box0.x + dx, y: box0.y + dy }, ids);
        dx += sn.dx; dy += sn.dy; guides = sn.guides;
        live.update((o, o0) => { o.x = o0.x + dx; o.y = o0.y + dy; });
        this.drawOverlay(guides);
      },
      up: (ev, started, cancelled) => {
        live.commit(started, cancelled);
        // A click (no drag) on an already selected text object starts editing
        if (!started && !cancelled && e.detail < 2 && hit && doc.selection.length === 1 && this.wasSelected === hit.id && (hit.type === 'text' || (hit.type === 'shape' && !isLine(hit))) && e.pointerType !== 'touch') this.startEdit(hit.id, { at: { x: ev.clientX, y: ev.clientY } });
        this.wasSelected = doc.selection.length === 1 ? doc.selection[0] : null;
      },
    });
  }

  resizeDrag(e, h) {
    const doc = this.doc;
    const o0 = doc.selected[0];
    if (!o0) return;
    const [, hx, hy] = HANDLES.find(x => x[0] === h);
    const live = this.liveEdit([o0.id], 'Resize');
    const { w: W, h: H } = this.size;
    const a = rad(o0.rot || 0);
    const keepRatio = o0.type === 'image' || o0.type === 'video' || o0.type === 'chart';
    let guides = [];
    this.drag(e, {
      threshold: 0,
      move: ev => {
        const d = { x: (ev.clientX - e.clientX) / this.zoom, y: (ev.clientY - e.clientY) / this.zoom };
        // into the object's own (unrotated) axes
        let lx = d.x * Math.cos(-a) - d.y * Math.sin(-a), ly = d.x * Math.sin(-a) + d.y * Math.cos(-a);
        const W0 = o0.w * W, H0 = o0.h * H;
        let nw = Math.max(8, W0 + hx * lx), nh = Math.max(8, H0 + hy * ly);
        if ((keepRatio ? !ev.shiftKey : ev.shiftKey) && hx && hy) {
          const k = Math.max(nw / W0, nh / H0);
          nw = W0 * k; nh = H0 * k;
        }
        if (!hx) nw = W0;
        if (!hy) nh = H0;
        // keep the opposite edge where it is
        const dcx = hx * (nw - W0) / 2, dcy = hy * (nh - H0) / 2;
        const cx = (o0.x + o0.w / 2) * W + dcx * Math.cos(a) - dcy * Math.sin(a);
        const cy = (o0.y + o0.h / 2) * H + dcx * Math.sin(a) + dcy * Math.cos(a);
        let nb = { x: (cx - nw / 2) / W, y: (cy - nh / 2) / H, w: nw / W, h: nh / H };
        if (!o0.rot) {
          // snap the moving edges
          const sn = this.snap({ x: hx < 0 ? nb.x : nb.x + nb.w, y: hy < 0 ? nb.y : nb.y + nb.h, w: 0, h: 0 }, [o0.id], { x: !!hx, y: !!hy });
          if (hx < 0) { nb.x += sn.dx; nb.w -= sn.dx; } else if (hx > 0) nb.w += sn.dx;
          if (hy < 0) { nb.y += sn.dy; nb.h -= sn.dy; } else if (hy > 0) nb.h += sn.dy;
          guides = sn.guides;
        }
        live.update(o => Object.assign(o, nb));
        this.sizeTip = { x: (ev.clientX - this.stage.getBoundingClientRect().left) + 14, y: (ev.clientY - this.stage.getBoundingClientRect().top) + 14, text: `${Math.round(nb.w * W)} × ${Math.round(nb.h * H)}` };
        this.drawOverlay(guides);
      },
      up: (ev, started, cancelled) => live.commit(started, cancelled),
    });
  }

  /** Several objects at once, or a group: they grow and shrink together, with their text. Shift stretches. */
  scaleDrag(e, h) {
    const doc = this.doc;
    const [, hx, hy] = HANDLES.find(x => x[0] === h);
    const live = this.liveEdit([...doc.selection], 'Resize');
    const b = bounds([...live.orig.values()]);
    const ax = hx < 0 ? b.x + b.w : b.x, ay = hy < 0 ? b.y + b.h : b.y;
    this.drag(e, {
      threshold: 0,
      move: ev => {
        const p = this.toSlide(ev.clientX, ev.clientY), q = this.toSlide(e.clientX, e.clientY);
        let kx = b.w ? Math.max(0.05, (b.w + hx * (p.x - q.x)) / b.w) : 1, ky = b.h ? Math.max(0.05, (b.h + hy * (p.y - q.y)) / b.h) : 1;
        const even = !ev.shiftKey;
        if (even) kx = ky = Math.max(kx, ky);
        const size = v => Math.max(4, Math.round(v * kx * 2) / 2);
        live.update((o, o0) => {
          Object.assign(o, { x: ax + (o0.x - ax) * kx, y: ay + (o0.y - ay) * ky, w: o0.w * kx, h: o0.h * ky });
          if (!even) return;
          if (o0.size) o.size = size(o0.size);
          for (const pa of o.paras || []) for (const r of pa.runs) if (r.size) r.size = size(r.size);
        });
      },
      up: (ev, started, cancelled) => live.commit(started, cancelled),
    });
  }

  rotateDrag(e) {
    const doc = this.doc;
    const o0 = doc.selected[0];
    const live = this.liveEdit([o0.id], 'Rotate');
    const r = this.stage.getBoundingClientRect();
    const cx = r.left + (o0.x + o0.w / 2) * r.width, cy = r.top + (o0.y + o0.h / 2) * r.height;
    this.drag(e, {
      threshold: 0,
      move: ev => {
        let ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
        if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
        else for (const s of [0, 90, 180, 270, 360]) if (Math.abs(ang - s) < 4) ang = s;
        ang = ((Math.round(ang) % 360) + 360) % 360;
        live.update(o => { o.rot = ang; });
        this.sizeTip = { x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14, text: `${ang}°` };
        this.drawOverlay();
      },
      up: (ev, started, cancelled) => live.commit(started, cancelled),
    });
  }

  endpointDrag(e, which) {
    const doc = this.doc;
    const o0 = doc.selected[0];
    const live = this.liveEdit([o0.id], 'Resize');
    const { w: W, h: H } = this.size;
    const ends0 = lineEnds(o0, W, H);
    this.drag(e, {
      threshold: 0,
      move: ev => {
        const p = this.toSlide(ev.clientX, ev.clientY);
        let [x1, y1, x2, y2] = ends0;
        let px = p.x * W, py = p.y * H;
        const [ox, oy] = which === '1' ? [x2, y2] : [x1, y1];
        if (ev.shiftKey) {
          // 45° steps
          const ang = Math.round(Math.atan2(py - oy, px - ox) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(px - ox, py - oy);
          px = ox + len * Math.cos(ang); py = oy + len * Math.sin(ang);
        } else {
          const sn = this.snap({ x: px / W, y: py / H, w: 0, h: 0 }, [o0.id]);
          px += sn.dx * W; py += sn.dy * H;
        }
        if (which === '1') { x1 = px; y1 = py; } else { x2 = px; y2 = py; }
        live.update(o => Object.assign(o, lineBox(x1, y1, x2, y2, W, H)));
      },
      up: (ev, started, cancelled) => live.commit(started, cancelled),
    });
  }

  marqueeDrag(e, p0) {
    const doc = this.doc;
    const base = e.shiftKey ? [...doc.selection] : [];
    if (!e.shiftKey) doc.select([]);
    this.drag(e, {
      move: ev => {
        const p = this.toSlide(ev.clientX, ev.clientY);
        this.marquee = { x1: p0.x, y1: p0.y, x2: p.x, y2: p.y };
        const x1 = Math.min(p0.x, p.x), x2 = Math.max(p0.x, p.x), y1 = Math.min(p0.y, p.y), y2 = Math.max(p0.y, p.y);
        const ids = doc.slide.objects.filter(o => o.x < x2 && o.x + o.w > x1 && o.y < y2 && o.y + o.h > y1 && !o.locked).map(o => o.id);
        doc.selection = [...new Set([...base, ...doc.withGroups(ids)])];
        this.drawOverlay();
      },
      up: () => { this.marquee = null; doc.select(doc.selection); },
    });
  }

  /** Insert tools: drag out a box, or click for a default size. */
  createDrag(e, p0) {
    const doc = this.doc, tool = this.tool;
    const { w: W, h: H } = this.size;
    if (tool === 'image' || tool === 'video' || tool === 'table' || tool === 'chart') { emit('insert', { kind: tool, at: p0 }); this.setTool('select'); return; }
    let ghost = null;
    this.drag(e, {
      move: ev => {
        const p = this.toSlide(ev.clientX, ev.clientY);
        let x2 = p.x, y2 = p.y;
        if (ev.shiftKey && !['line', 'arrow'].includes(tool)) {
          const s = Math.max(Math.abs(x2 - p0.x) * W, Math.abs(y2 - p0.y) * H);
          x2 = p0.x + Math.sign(x2 - p0.x || 1) * s / W; y2 = p0.y + Math.sign(y2 - p0.y || 1) * s / H;
        }
        ghost = { x1: p0.x, y1: p0.y, x2, y2 };
        this.marquee = ghost;
        this.drawOverlay();
      },
      up: (ev, started, cancelled) => {
        this.marquee = null;
        if (cancelled) { this.drawOverlay(); return; }
        let obj;
        const g = started && ghost && (Math.abs(ghost.x2 - ghost.x1) * W > 6 || Math.abs(ghost.y2 - ghost.y1) * H > 6) ? ghost : null;
        if (tool === 'line' || tool === 'arrow') {
          const [x1, y1, x2, y2] = g ? [g.x1 * W, g.y1 * H, g.x2 * W, g.y2 * H] : [p0.x * W - 120, p0.y * H, p0.x * W + 120, p0.y * H];
          obj = newShape(tool, lineBox(x1, y1, x2, y2, W, H));
        } else {
          const box = g ? { x: Math.min(g.x1, g.x2), y: Math.min(g.y1, g.y2), w: Math.abs(g.x2 - g.x1), h: Math.abs(g.y2 - g.y1) }
            : tool === 'text' ? { x: p0.x - 0.15, y: p0.y - 0.04, w: 0.3, h: 0.09 } : { x: p0.x - 0.1, y: p0.y - 0.1 * W / H, w: 0.2, h: 0.2 * W / H };
          obj = tool === 'text' ? newText({ ...box, size: 20 }) : newShape(tool, box);
        }
        doc.change(tool === 'text' ? 'Add text box' : 'Add shape', () => doc.addObject(obj));
        doc.select([obj.id]);
        this.setTool('select');
        if (tool === 'text') this.startEdit(obj.id);
      },
    });
  }

  onDbl(e) {
    const doc = this.doc;
    if (!doc || this.editing) return;
    const p = this.toSlide(e.clientX, e.clientY);
    const hit = this.hitTest(p);
    if (!hit) return;
    if (doc.selection.length > 1) doc.select([hit.id]); // reach into a group
    if (hit.role === 'image' || hit.type === 'image') { emit('insert', { kind: 'image', replace: hit.id }); return; }
    if (hit.type === 'video') { this.togglePreview(hit.id); return; }
    if (hit.type === 'chart') { emit('chart-edit', hit.id); return; }
    if (hit.type === 'table') { this.startEdit(hit.id, { at: { x: e.clientX, y: e.clientY } }); return; }
    if (hit.type === 'text' || (hit.type === 'shape' && !isLine(hit))) this.startEdit(hit.id, { at: { x: e.clientX, y: e.clientY } });
  }

  // ─── Keyboard ──────────────────────────────────────────────────────────────

  onKey(e, forwarded = false) {
    const doc = this.doc;
    if (!doc || this.editing || (!forwarded && e.target !== this.scroller)) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const sel = doc.selection;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && sel.length && !mod) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : e.altKey ? 0.5 : 1;
      const [dx, dy] = arrows[e.key];
      doc.change('Nudge', () => doc.patch(sel, o => ({ x: o.x + dx * step / this.size.w, y: o.y + dy * step / this.size.h })), { merge: 'nudge' });
      return;
    }
    if (!sel.length && !mod && ['ArrowDown', 'ArrowRight', 'PageDown', 'ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) {
      e.preventDefault();
      emit('slide-step', ['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key) ? 1 : -1);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); emit('delete-objects'); return; }
    if (e.key === 'Escape') { if (this.tool !== 'select') this.setTool('select'); else doc.select([]); return; }
    if (e.key === 'Tab' && doc.slide.objects.length) {
      e.preventDefault();
      const objs = doc.slide.objects;
      const i = objs.findIndex(o => o.id === sel.at(-1));
      const n = objs[(i + (e.shiftKey ? -1 : 1) + objs.length) % objs.length];
      doc.select([n.id]);
      return;
    }
    const one = sel.length === 1 ? doc.selected[0] : null;
    if (one && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); if (one.type === 'chart') emit('chart-edit', one.id); else if (one.type === 'video') this.togglePreview(one.id); else if (!isLine(one) && one.type !== 'image') this.startEdit(one.id); return; }
    // Typing on a selected text object replaces its text
    if (one && e.key.length === 1 && !mod && !e.altKey && (one.type === 'text' || (one.type === 'shape' && !isLine(one)))) {
      e.preventDefault();
      this.startEdit(one.id, { replace: e.key });
    }
  }

  // ─── Text editing in place ─────────────────────────────────────────────────

  startEdit(id, { at = null, replace = null } = {}) {
    const doc = this.doc;
    const obj = doc.objById(id, doc.slide);
    if (!obj) return;
    if (this.editing) this.endEdit();
    if (!doc.selection.includes(id) || doc.selection.length > 1) doc.select([id]);
    const kind = obj.type === 'table' ? 'table' : 'text';
    if (kind === 'text' && obj.type === 'shape' && !obj.paras) {
      // Shapes get text on first edit (undoable together with the typing)
      doc.change('Edit text', () => { doc.objById(id, doc.slide).paras = [{ runs: [{ t: '' }], align: 'center', bullet: null, level: 0 }]; });
    }
    this.editing = { id, kind };
    this.beginEditDom(doc.objById(id, doc.slide), kind, true, { at, replace });
    this.drawOverlay();
    emit('selection');
    emit('editing', true);
  }

  beginEditDom(obj, kind, focus, { at = null, replace = null } = {}) {
    const node = this.slideEl.querySelector(`.sobj[data-id="${CSS.escape(obj.id)}"]`);
    if (!node) return;
    node.classList.add('is-editing');
    if (kind === 'table') {
      const tds = [...node.querySelectorAll('td')];
      for (const td of tds) {
        td.contentEditable = 'true';
        td.addEventListener('input', () => this.onTableInput(obj.id, td));
        td.addEventListener('keydown', ev => this.onTableKey(ev, td, tds));
      }
      this.editing.node = node;
      if (focus) {
        const target = at ? document.elementFromPoint(at.x, at.y)?.closest('td') : null;
        const td = target && node.contains(target) ? target : tds[0];
        td?.focus();
        // Keyboard entry selects the first cell's text so typing replaces it; a double-click puts the caret at the end
        if (td) { if (target) placeCaret(td, false); else selectAllIn(td); }
      }
      return;
    }
    const body = node.querySelector('.tx-body');
    if (!body) return;
    body.innerHTML = parasHTML(obj, this.doc.theme, { edit: true });
    body.contentEditable = 'true';
    body.spellcheck = true;
    body.style.minHeight = '1em';
    body.style.cursor = 'text';
    body.addEventListener('input', () => this.onTextInput());
    body.addEventListener('keydown', ev => this.onTextKey(ev));
    body.addEventListener('paste', ev => {
      // Paste as plain text: formatting from other apps would not survive the round trip
      ev.preventDefault();
      const text = ev.clipboardData?.getData('text/plain') || '';
      document.execCommand('insertText', false, text);
    });
    this.editing.node = body;
    if (!focus) return;
    body.focus({ preventScroll: true });
    try { document.execCommand('styleWithCSS', false, true); } catch { /* old engines */ }
    if (replace != null) { selectAllIn(body); document.execCommand('insertText', false, replace); return; }
    if (at && document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(at.x, at.y);
      if (r && body.contains(r.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; }
    }
    const empty = !(obj.paras || []).some(p => p.runs.some(r => r.t));
    if (empty) placeCaret(body.querySelector('[data-p]') || body, false); else selectAllIn(body);
  }

  renderEditing() {
    const ed = this.editing;
    if (!ed) return;
    const obj = this.doc.objById(ed.id, this.doc.slide);
    if (!obj) return;
    const node = this.slideEl.querySelector(`.sobj[data-id="${CSS.escape(ed.id)}"]`);
    if (!node) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = objectHTML(obj, this.doc.theme, this.size, { edit: true });
    node.replaceWith(tmp.firstElementChild);
    this.beginEditDom(obj, ed.kind, true);
    this.drawOverlay();
  }

  onTextInput() {
    const ed = this.editing;
    if (!ed || ed.kind !== 'text') return;
    const doc = this.doc;
    const ps = readParas(ed.node);
    const obj = doc.objById(ed.id, doc.slide);
    const countChanged = ps.length !== (obj.paras || []).length;
    doc.change('Edit text', () => { doc.objById(ed.id, doc.slide).paras = ps; }, { merge: `text-${ed.id}`, fromEdit: true });
    // New paragraphs need their bullets drawn
    if (countChanged && ps.some(p => p.bullet)) { const c = this.saveCaret(); this.renderEditing(); this.restoreCaret(c); }
  }

  onTextKey(e) {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.endEdit(); this.scroller.focus({ preventScroll: true }); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      emit('text-indent', e.shiftKey ? -1 : 1);
      return;
    }
    if (mod && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      e.stopPropagation();
      emit('text-style', { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]);
    }
    if (mod && (e.key === 'z' || e.key === 'y' || e.key === 'Z')) {
      // The editor's own undo would desync the document: route to the app
      e.preventDefault();
      e.stopPropagation();
      emit((e.key === 'y' || e.shiftKey) ? 'redo' : 'undo');
    }
  }

  onTableInput(id, td) {
    const doc = this.doc;
    const r = +td.dataset.r, c = +td.dataset.c;
    const v = td.innerText.replace(/\n$/, '');
    doc.change('Edit table', () => { doc.objById(id, doc.slide).rows[r][c] = v; }, { merge: `table-${id}-${r}-${c}`, fromEdit: true });
  }

  onTableKey(e, td, tds) {
    if (e.key === 'Escape') { e.preventDefault(); this.endEdit(); this.scroller.focus({ preventScroll: true }); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const i = tds.indexOf(td) + (e.shiftKey ? -1 : 1);
      const n = tds[(i + tds.length) % tds.length];
      n.focus(); selectAllIn(n);
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const cols = Math.max(...tds.map(x => +x.dataset.c)) + 1;
      const n = tds[tds.indexOf(td) + cols];
      if (n) { n.focus(); placeCaret(n, false); }
    }
  }

  endEdit(rerender = true) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    getSelection()?.removeAllRanges();
    if (rerender) { this.render(); emit('selection'); }
    emit('editing', false);
  }

  /** The caret as (paragraph index, character offset), to survive a redraw. */
  saveCaret() {
    const ed = this.editing;
    const s = getSelection();
    if (!ed || ed.kind !== 'text' || !s.rangeCount || !ed.node.contains(s.anchorNode)) return null;
    const ps = [...ed.node.querySelectorAll('[data-p]')];
    const pos = (node, off) => {
      const p = (node.nodeType === 1 ? node : node.parentElement).closest('[data-p]');
      const pi = ps.indexOf(p);
      if (pi < 0) return null;
      const r = document.createRange();
      r.setStart(p, 0);
      try { r.setEnd(node, off); } catch { return { pi, off: 0 }; }
      const frag = r.cloneContents();
      frag.querySelectorAll('[data-bullet]').forEach(n => n.remove());
      return { pi, off: frag.textContent.replace(/​/g, '').length };
    };
    return { a: pos(s.anchorNode, s.anchorOffset), f: pos(s.focusNode, s.focusOffset) };
  }

  restoreCaret(c) {
    const ed = this.editing;
    if (!c || !ed || !c.a) return;
    const ps = [...ed.node.querySelectorAll('[data-p]')];
    const find = ({ pi, off }) => {
      const p = ps[Math.min(pi, ps.length - 1)];
      if (!p) return null;
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('[data-bullet]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      let n, left = off, last = null;
      while ((n = w.nextNode())) { last = n; const len = n.data.replace(/​/g, '').length; if (left <= len) return [n, left]; left -= len; }
      return last ? [last, last.data.length] : [p, p.childNodes.length];
    };
    const a = find(c.a), f = c.f ? find(c.f) : a;
    if (!a) return;
    const s = getSelection();
    s.removeAllRanges();
    s.setBaseAndExtent(a[0], a[1], f[0], f[1]);
  }

  /** Indices of the paragraphs the text selection touches (all when not editing). */
  selectedParas() {
    const ed = this.editing;
    const obj = ed && this.doc.objById(ed.id, this.doc.slide);
    if (!ed || ed.kind !== 'text' || !obj) return null;
    const s = getSelection();
    if (!s.rangeCount) return null;
    const ps = [...ed.node.querySelectorAll('[data-p]')];
    const range = s.getRangeAt(0);
    const out = ps.map((p, i) => (range.intersectsNode(p) ? i : -1)).filter(i => i >= 0);
    return out.length ? out : null;
  }

  hasTextSelection() {
    const ed = this.editing;
    if (!ed || ed.kind !== 'text') return false;
    const s = getSelection();
    return s.rangeCount > 0 && !s.isCollapsed && ed.node.contains(s.anchorNode);
  }

  // ─── Misc ──────────────────────────────────────────────────────────────────

  focus() { if (!this.editing) this.scroller.focus({ preventScroll: true }); }

  /** Centre of the visible part of the slide, in fractions (for pasting / inserting). */
  visibleCenter() {
    const r = this.scroller.getBoundingClientRect();
    const p = this.toSlide(r.left + r.width / 2, r.top + r.height / 2);
    return { x: Math.max(0.1, Math.min(0.9, p.x)), y: Math.max(0.1, Math.min(0.9, p.y)) };
  }

  setNotesVisible(v) {
    state.opts.view.notes = v;
    saveToolOpts();
    this.root.classList.toggle('notes-on', v);
    if (this.fit) requestAnimationFrame(() => this.applyZoom());
  }
}

// ─── Geometry helpers ─────────────────────────────────────────────────────────

/** Line end points in design px. */
export function lineEnds(o, W, H) {
  let x1 = o.x * W, y1 = o.y * H, x2 = (o.x + o.w) * W, y2 = (o.y + o.h) * H;
  if (o.flipH) [x1, x2] = [x2, x1];
  if (o.flipV) [y1, y2] = [y2, y1];
  return [x1, y1, x2, y2];
}

export function lineBox(x1, y1, x2, y2, W, H) {
  return { x: Math.min(x1, x2) / W, y: Math.min(y1, y2) / H, w: Math.abs(x2 - x1) / W, h: Math.abs(y2 - y1) / H, flipH: x1 > x2, flipV: y1 > y2, rot: 0 };
}

function placeCaret(node, atStart) {
  const r = document.createRange();
  r.selectNodeContents(node);
  r.collapse(atStart);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

function selectAllIn(node) {
  const r = document.createRange();
  r.selectNodeContents(node);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

// ─── Reading edited HTML back into paragraphs ─────────────────────────────────

const hex = c => {
  if (!c) return null;
  if (c.startsWith('#')) return c.length === 4 ? `#${[...c.slice(1)].map(x => x + x).join('')}` : c.toLowerCase();
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  return m ? `#${[m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('')}` : null;
};

/** Paragraphs from a contenteditable text body. */
export function readParas(body) {
  const out = [];
  const blocks = [];
  // Top-level children: paragraph divs, or loose inline content (after select-all + type)
  let loose = null;
  for (const n of [...body.childNodes]) {
    if (n.nodeType === 1 && (n.matches('div, p') || n.dataset?.p)) { loose = null; blocks.push(n); }
    else {
      if (!loose) { loose = document.createElement('div'); blocks.push(loose); }
      loose.appendChild(n.cloneNode(true));
    }
  }
  for (const b of blocks) {
    const base = {
      align: b.style?.textAlign && b.style.textAlign !== 'start' ? b.style.textAlign : 'left',
      bullet: b.dataset?.bulletType || null,
      level: +(b.dataset?.level || 0),
    };
    let runs = [];
    const flush = () => { out.push({ ...base, runs: runs.length ? mergeRuns(runs) : [{ t: '' }] }); runs = []; };
    const walk = (node, st) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { const txt = c.data.replace(/​/g, ''); if (txt) runs.push({ t: txt, ...st }); continue; }
        if (c.nodeType !== 1) continue;
        if (c.dataset?.bullet) continue;
        if (c.tagName === 'BR') { if (c.nextSibling || c.parentNode !== b) { /* soft break → new paragraph */ if (runs.length) flush(); } continue; }
        if (c.matches('div, p') && c !== b) { if (runs.length) flush(); walk(c, st); if (runs.length) flush(); continue; }
        const s = { ...st };
        const tag = c.tagName;
        if (tag === 'B' || tag === 'STRONG') s.b = true;
        if (tag === 'I' || tag === 'EM') s.i = true;
        if (tag === 'U') s.u = true;
        if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') s.s = true;
        if (tag === 'FONT' && c.getAttribute('color')) s.color = hex(c.getAttribute('color'));
        const cs = c.style;
        if (cs) {
          if (cs.fontWeight) s.b = cs.fontWeight === 'bold' || +cs.fontWeight >= 600 ? true : cs.fontWeight === 'normal' || +cs.fontWeight < 600 ? false : s.b;
          if (cs.fontStyle) s.i = cs.fontStyle === 'italic';
          const dec = cs.textDecorationLine || cs.textDecoration;
          if (dec) { if (dec.includes('underline')) s.u = true; if (dec.includes('line-through')) s.s = true; if (dec === 'none') { s.u = false; s.s = false; } }
          if (cs.color) s.color = hex(cs.color);
          if (cs.fontSize && cs.fontSize.endsWith('px')) s.size = Math.round(parseFloat(cs.fontSize) / PX * 2) / 2;
          if (cs.fontFamily) { const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(); if (f) s.font = f; }
        }
        walk(c, s);
      }
    };
    walk(b, {});
    flush();
  }
  if (!out.length) out.push({ runs: [{ t: '' }], align: 'left', bullet: null, level: 0 });
  return out;
}

function mergeRuns(runs) {
  const clean = runs.map(r => {
    const o = { t: r.t };
    for (const k of ['b', 'i', 'u', 's']) if (r[k] === true || (k === 'b' && r[k] === false)) o[k] = r[k];
    for (const k of ['color', 'size', 'font']) if (r[k]) o[k] = r[k];
    return o;
  });
  const out = [];
  for (const r of clean) {
    const last = out.at(-1);
    const same = last && ['b', 'i', 'u', 's', 'color', 'size', 'font'].every(k => last[k] === r[k]);
    if (same) last.t += r.t; else out.push(r);
  }
  return out;
}

void uid; void resolveColor; void contrastOn; void el;
