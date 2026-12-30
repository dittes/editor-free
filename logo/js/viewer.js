// viewer.js
// The artboard view: pan and zoom, drawing the scene, and every direct
// manipulation tool (select, move, resize, rotate, draw shapes, pen, text).

import { state, emit, on, select, setTool, prefs } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { uid } from './doc.js';
import { objectSVG, backgroundSVG } from './render.js';
import { box, aabb, corners, unionBounds, hitTest, moveBy, scaleAbout, rotateAbout, refit, normAngle, pathFromAbsolute } from './objects.js';
import { fitText, fitCurved, cssFamily, layoutText } from './text.js';
import { NodeEditor } from './nodes.js';

const CREATE_TOOLS = ['rect', 'circle', 'polygon', 'star', 'line'];
const HANDLE_DIRS = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const SNAP_PX = 6;

const isCoarse = () => matchMedia('(pointer: coarse)').matches;

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1; this.panX = 0; this.panY = 0;
    this.mode = 'fit';
    this.grid = !!prefs('grid');
    this.safe = !!prefs('safe');
    this.drag = null;
    this.pen = null;
    this.hoverId = null;
    this.guides = [];
    this.pointers = new Map();

    this.stage = el('div.stage');
    this.art = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.art.classList.add('art');
    this.art.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    this.helpers = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.helpers.classList.add('art-helpers');
    this.stage.append(this.art, this.helpers);
    this.outside = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.outside.classList.add('outside');
    this.overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.overlay.classList.add('overlay');
    this.editor = el('textarea.inline-text', { spellcheck: false, autocomplete: 'off', 'aria-label': t('Text') });
    this.editor.style.display = 'none';
    root.append(this.stage, this.outside, this.overlay, this.editor);

    root.addEventListener('pointerdown', e => this.onDown(e));
    root.addEventListener('pointermove', e => this.onMove(e));
    root.addEventListener('pointerup', e => this.onUp(e));
    root.addEventListener('pointercancel', e => this.onUp(e, true));
    root.addEventListener('pointerleave', () => { if (!this.drag && this.hoverId) { this.hoverId = null; this.drawOverlay(); } });
    root.addEventListener('dblclick', e => this.onDouble(e));
    root.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    root.addEventListener('contextmenu', e => this.onContext(e));
    this.editor.addEventListener('input', () => this.onEditInput());
    this.editor.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); this.finishEditing(); }
      e.stopPropagation();
    });
    this.editor.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== this.editor) this.finishEditing(); }, 0));

    new ResizeObserver(() => { if (this.mode === 'fit') this.fit(); else this.layout(); }).observe(root);
    on('selection', ids => { if (this.nodes && !(ids.length === 1 && ids[0] === this.nodes.id)) this.endNodes(); this.drawOverlay(); });
    on('tool', tool => {
      root.dataset.tool = tool;
      if (tool !== 'pen' && this.pen) this.finishPen();
      if (tool !== 'select' && tool !== 'hand') this.endNodes();
      this.drawOverlay();
    });
    on('fonts', () => {
      // text created before its font arrived gets measured now
      if (this.doc) for (const o of this.doc.all()) if ((o.type === 'text' || o.type === 'curvedText') && !o.w) refit(o, this.W, this.H);
      this.render();
      this.positionEditor();
    });
    root.dataset.tool = state.tool;
  }

  setDoc(doc) {
    this.finishEditing();
    this.endNodes();
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.pen = null;
    this.onChange = () => { this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.root.classList.toggle('empty', !doc);
    if (doc) { this.mode = 'fit'; this.fit(); this.render(); }
  }

  get W() { return this.doc.artboard.width; }
  get H() { return this.doc.artboard.height; }

  // ─── View transform ─────────────────────────────────────────────────────────

  fit() {
    if (!this.doc) return;
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const m = document.body.classList.contains('mobile') ? 20 : 56;
    this.zoom = Math.max(0.02, Math.min((r.width - 2 * m) / this.W, (r.height - 2 * m) / this.H));
    this.panX = (r.width - this.W * this.zoom) / 2;
    this.panY = (r.height - this.H * this.zoom) / 2;
    this.mode = 'fit';
    this.layout();
  }

  zoomTo(z, cx, cy) {
    if (!this.doc) return;
    const r = this.root.getBoundingClientRect();
    z = Math.max(0.02, Math.min(64, z));
    if (cx === undefined) { cx = r.width / 2; cy = r.height / 2; }
    const ax = (cx - this.panX) / this.zoom, ay = (cy - this.panY) / this.zoom;
    this.zoom = z;
    this.panX = cx - ax * z; this.panY = cy - ay * z;
    this.mode = 'custom';
    this.layout();
  }

  zoomStep(dir) {
    const steps = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
    const z = this.zoom;
    const next = dir > 0 ? steps.find(s => s > z * 1.01) : [...steps].reverse().find(s => s < z / 1.01);
    this.zoomTo(next || z);
  }

  layout() {
    if (!this.doc) return;
    const w = this.W * this.zoom, h = this.H * this.zoom;
    Object.assign(this.stage.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${this.panX}px, ${this.panY}px)` });
    this.stage.style.setProperty('--checker', `${Math.max(6, Math.min(16, 10))}px`);
    const r = this.root.getBoundingClientRect();
    this.outside.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    this.outside.innerHTML = `<path fill-rule="evenodd" d="M0 0H${r.width}V${r.height}H0Z M${this.panX} ${this.panY}h${w}v${h}h${-w}Z"/>`;
    this.overlay.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    this.drawHelpers();
    this.drawOverlay();
    this.positionEditor();
    emit('zoom', this.zoom);
  }

  /** Client point -> artboard px. */
  toArt(clientX, clientY) {
    const r = this.root.getBoundingClientRect();
    return { x: (clientX - r.left - this.panX) / this.zoom, y: (clientY - r.top - this.panY) / this.zoom };
  }

  /** Artboard px -> overlay (root-relative) px. */
  toScreen(x, y) { return [this.panX + x * this.zoom, this.panY + y * this.zoom]; }

  // ─── Drawing ────────────────────────────────────────────────────────────────

  render() {
    const doc = this.doc;
    if (!doc) return;
    const ab = doc.artboard;
    this.art.setAttribute('viewBox', `0 0 ${ab.width} ${ab.height}`);
    const ctx = { W: ab.width, H: ab.height, defs: [], prefix: 'v-', editor: true };
    const content = doc.objects.map(o => objectSVG(o, ctx)).join('');
    const bg = backgroundSVG(ab, ctx);
    this.art.innerHTML = `<defs>${ctx.defs.join('')}</defs>${bg}${content}`;
    this.stage.classList.toggle('transparent', !ab.bgType || ab.bgType === 'transparent');
    // drop selection of objects that no longer exist
    const sel = state.selection.filter(id => doc.find(id));
    if (sel.length !== state.selection.length) select(sel);
    this.nodes?.refresh();
    if (this._lastSize !== `${ab.width}x${ab.height}`) { this._lastSize = `${ab.width}x${ab.height}`; if (this.mode === 'fit') this.fit(); else this.layout(); }
    else { this.drawHelpers(); this.drawOverlay(); }
    if (this.editingId) this.positionEditor();
  }

  drawHelpers() {
    if (!this.doc) return;
    const W = this.W, H = this.H;
    this.helpers.setAttribute('viewBox', `0 0 ${W} ${H}`);
    let s = '';
    if (this.grid) {
      const n = 16, sx = W / n, sy = H / n;
      let d = '';
      for (let i = 1; i < n; i++) if (i !== n / 2) d += `M${i * sx} 0V${H}M0 ${i * sy}H${W}`;
      s += `<path class="grid" d="${d}"/><path class="grid-mid" d="M${W / 2} 0V${H}M0 ${H / 2}H${W}"/>`;
    }
    if (this.safe) {
      const m = Math.min(W, H);
      s += `<rect class="safe" x="${W * 0.1}" y="${H * 0.1}" width="${W * 0.8}" height="${H * 0.8}" rx="${m * 0.02}"/>`;
      s += `<circle class="safe" cx="${W / 2}" cy="${H / 2}" r="${m * 0.4}"/>`;
    }
    this.helpers.innerHTML = s;
  }

  toggleGrid() { this.grid = !this.grid; prefs('grid', this.grid); this.drawHelpers(); }
  toggleSafe() { this.safe = !this.safe; prefs('safe', this.safe); this.drawHelpers(); }

  selectedObjects() {
    if (!this.doc) return [];
    return state.selection.map(id => this.doc.get(id)).filter(Boolean);
  }

  selectionBounds() {
    return unionBounds(this.selectedObjects(), this.W, this.H);
  }

  drawOverlay() {
    const ov = this.overlay;
    if (!this.doc) { ov.innerHTML = ''; return; }
    const W = this.W, H = this.H;
    const S = (x, y) => this.toScreen(x, y);
    const pts = list => list.map(p => S(p[0], p[1]).map(v => v.toFixed(1)).join(',')).join(' ');
    let s = '';
    // hover
    if (this.hoverId && !state.selection.includes(this.hoverId) && !this.drag) {
      const o = this.doc.get(this.hoverId);
      if (o) s += o.type === 'line' ? `<line class="hover" x1="${S(o.x1 * W, 0)[0]}" y1="${S(0, o.y1 * H)[1]}" x2="${S(o.x2 * W, 0)[0]}" y2="${S(0, o.y2 * H)[1]}"/>` : `<polygon class="hover" points="${pts(o.type === 'group' ? rectPts(aabb(o, W, H)) : corners(o, W, H))}"/>`;
    }
    const sel = this.selectedObjects();
    if (this.nodes) {
      ov.innerHTML = this.nodes.svg(S) + this.guideLines(S);
      return;
    }
    const showHandles = ['select'].includes(state.tool) && !this.editingId && !(this.drag && this.drag.kind === 'marquee');
    if (sel.length) {
      // thin outline for each member of a multi-selection
      if (sel.length > 1) for (const o of sel) s += `<polygon class="sel-item" points="${pts(o.type === 'group' ? rectPts(aabb(o, W, H)) : corners(o, W, H))}"/>`;
      const single = sel.length === 1 ? sel[0] : null;
      if (single?.type === 'line') {
        const a = S(single.x1 * W, single.y1 * H), b = S(single.x2 * W, single.y2 * H);
        s += `<line class="sel-box" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
        if (showHandles && !single.locked) s += `<circle class="handle pt" data-h="p1" cx="${a[0]}" cy="${a[1]}" r="${hr()}"/><circle class="handle pt" data-h="p2" cx="${b[0]}" cy="${b[1]}" r="${hr()}"/>`;
      } else {
        const rotated = single && single.type !== 'group' && single.rot;
        const c = rotated ? corners(single, W, H) : rectPts(single && single.type !== 'group' ? box(single, W, H) : unionBounds(sel, W, H));
        s += `<polygon class="sel-box" points="${pts(c)}"/>`;
        const locked = sel.some(o => o.locked);
        if (showHandles && !locked) {
          const sc = c.map(p => S(p[0], p[1]));
          const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const hp = { nw: sc[0], n: mid(sc[0], sc[1]), ne: sc[1], e: mid(sc[1], sc[2]), se: sc[2], s: mid(sc[2], sc[3]), sw: sc[3], w: mid(sc[3], sc[0]) };
          const textOnly = single && (single.type === 'text' || single.type === 'curvedText');
          // rotation handle above the top edge
          const top = hp.n, cx = (sc[0][0] + sc[2][0]) / 2, cy = (sc[0][1] + sc[2][1]) / 2;
          const len = Math.hypot(top[0] - cx, top[1] - cy) || 1;
          const off = isCoarse() ? 34 : 24;
          const rp = [top[0] + ((top[0] - cx) / len) * off, top[1] + ((top[1] - cy) / len) * off];
          s += `<line class="rot-stem" x1="${top[0]}" y1="${top[1]}" x2="${rp[0]}" y2="${rp[1]}"/><circle class="handle rot" data-h="rot" cx="${rp[0]}" cy="${rp[1]}" r="${hr() + 0.5}"/>`;
          for (const [k, p] of Object.entries(hp)) {
            if (textOnly && k.length === 1) continue;
            const small = (Math.abs(sc[2][0] - sc[0][0]) < 24 || Math.abs(sc[2][1] - sc[0][1]) < 24) && k.length === 1;
            if (small) continue;
            const ang = rotated ? single.rot : 0;
            s += `<rect class="handle" data-h="${k}" x="${p[0] - hr()}" y="${p[1] - hr()}" width="${hr() * 2}" height="${hr() * 2}" rx="1.5" style="cursor:${resizeCursor(k, ang)}"/>`;
          }
        }
        if (this.drag && ['move', 'resize', 'rotate'].includes(this.drag.kind)) {
          const b = sel.length === 1 && single.type !== 'group' ? box(single, W, H) : unionBounds(sel, W, H);
          const [lx, ly] = S(b.x + b.w / 2, b.y + b.h);
          const label = this.drag.kind === 'rotate' ? `${Math.round(single?.rot || this.drag.delta || 0)}°` : `${Math.round(b.w)} × ${Math.round(b.h)}`;
          s += `<g class="size-badge" transform="translate(${lx} ${ly + 16})"><rect x="-34" y="-10" width="68" height="20" rx="4"/><text text-anchor="middle" y="4">${label}</text></g>`;
        }
      }
    }
    // smart guides
    s += this.guideLines(S);
    // marquee
    if (this.drag?.kind === 'marquee' && this.drag.rect) {
      const r = this.drag.rect;
      const [x0, y0] = S(r.x, r.y);
      s += `<rect class="marquee" x="${x0}" y="${y0}" width="${r.w * this.zoom}" height="${r.h * this.zoom}"/>`;
    }
    // pen preview
    if (this.pen) s += this.penPreview(S);
    ov.innerHTML = s;
  }

  guideLines(S) {
    return this.guides.map(g => {
      if (g.axis === 'x') { const [x] = S(g.v, 0); return `<line class="guide" x1="${x}" y1="0" x2="${x}" y2="100%"/>`; }
      const [, y] = S(0, g.v);
      return `<line class="guide" x1="0" y1="${y}" x2="100%" y2="${y}"/>`;
    }).join('');
  }

  // ─── Editing the points of a path (js/nodes.js) ─────────────────────────────

  editNodes(id) {
    this.finishEditing();
    if (this.doc?.get(id)?.type !== 'path') return;
    if (state.tool !== 'select') setTool('select');
    this.nodes = null;
    select(id);
    this.nodes = new NodeEditor(this, id);
    this.hoverId = null;
    this.root.classList.add('nodes');
    this.drawOverlay();
    emit('nodes');
  }

  endNodes() {
    if (!this.nodes) return;
    this.nodes = null;
    this.root.classList.remove('nodes');
    this.drawOverlay();
    emit('nodes');
  }

  // ─── Hit testing ────────────────────────────────────────────────────────────

  hitTop(x, y, { includeLocked = false } = {}) {
    const list = this.doc.objects;
    const slack = (isCoarse() ? 10 : 4) / this.zoom;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (o.hidden || (o.locked && !includeLocked)) continue;
      if (hitTest(o, x, y, this.W, this.H, slack)) return o;
    }
    return null;
  }

  hitDeep(group, x, y) {
    const slack = 4 / this.zoom;
    for (let i = group.children.length - 1; i >= 0; i--) {
      const o = group.children[i];
      if (o.hidden || o.locked) continue;
      if (hitTest(o, x, y, this.W, this.H, slack)) return o.type === 'group' ? (this.hitDeep(o, x, y) || o) : o;
    }
    return null;
  }

  handleAt(e) {
    const h = e.target.closest?.('[data-h]');
    return h ? h.dataset.h : null;
  }

  // ─── Pointer input ──────────────────────────────────────────────────────────

  onDown(e) {
    if (!this.doc) return;
    if (e.target === this.editor) return;
    if (this.editingId) { this.finishEditing(); }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) { this.startPinch(); return; }
    if (this.pointers.size > 2) return;
    this.root.focus({ preventScroll: true });
    const p = this.toArt(e.clientX, e.clientY);
    const tool = state.tool;
    const pan = tool === 'hand' || this.spaceDown || e.button === 1;
    if (e.button === 2) return;
    if (pan) { this.beginPan(e); return; }
    this.root.setPointerCapture(e.pointerId);

    if (tool === 'select' && this.nodes) {
      if (this.nodes.down(e, p)) this.drag = { kind: 'nodes' }; else this.beginPan(e);
      return;
    }
    if (tool === 'select') {
      const h = this.handleAt(e);
      if (h) { this.beginTransform(e, h, p); return; }
      // inside the current selection's box: move it (keeps groups/multi-selections together)
      const sel = this.selectedObjects();
      let target = this.hitTop(p.x, p.y);
      const selected = sel.find(o => hitTest(o, p.x, p.y, this.W, this.H, 4 / this.zoom));
      if (selected && !e.shiftKey && !(e.metaKey || e.ctrlKey)) target = selected;
      if (target) {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          const ids = state.selection.includes(target.id) ? state.selection.filter(id => id !== target.id) : [...state.selection, target.id];
          select(ids);
          if (!ids.includes(target.id)) return;
        } else if (!state.selection.includes(target.id)) select(target.id);
        if (this.selectedObjects().some(o => o.locked)) return;
        this.beginMove(e, p);
        return;
      }
      if (e.pointerType === 'touch') { if (!e.shiftKey) select(null); this.beginPan(e); return; }
      if (!e.shiftKey) select(null);
      this.drag = { kind: 'marquee', start: p, base: e.shiftKey ? [...state.selection] : [] };
      return;
    }
    if (CREATE_TOOLS.includes(tool)) { this.drag = { kind: 'create', start: p, tool, before: this.doc.snapshot(), id: null }; return; }
    if (tool === 'text' || tool === 'curvedText') {
      // keep the browser from moving focus back to the viewer after the editor opened
      e.preventDefault();
      try { this.root.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (tool === 'text') this.createText(p); else this.createCurved(p);
      return;
    }
    if (tool === 'pen') { this.penDown(e, p); return; }
  }

  onMove(e) {
    if (!this.doc) return;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch) { this.updatePinch(); return; }
    const p = this.toArt(e.clientX, e.clientY);
    const d = this.drag;
    if (!d) {
      if (state.tool === 'select' && !this.nodes && e.pointerType !== 'touch') {
        const h = this.hitTop(p.x, p.y);
        const id = h?.id || null;
        if (id !== this.hoverId) { this.hoverId = id; this.drawOverlay(); }
      }
      if (this.pen) { this.pen.cursor = p; this.drawOverlay(); }
      return;
    }
    if (d.kind === 'pan') {
      this.panX = d.panX + (e.clientX - d.cx); this.panY = d.panY + (e.clientY - d.cy);
      this.mode = 'custom';
      this.layout();
      return;
    }
    if (d.kind === 'nodes') return this.nodes?.move(e, p);
    if (d.kind === 'marquee') {
      const r = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
      d.rect = r;
      const hits = this.doc.objects.filter(o => !o.hidden && !o.locked && intersects(aabb(o, this.W, this.H), r)).map(o => o.id);
      state.selection = [...new Set([...d.base, ...hits])];
      emit('selection', state.selection);
      return;
    }
    if (d.kind === 'move') return this.updateMove(e, p);
    if (d.kind === 'resize') return this.updateResize(e, p);
    if (d.kind === 'rotate') return this.updateRotate(e, p);
    if (d.kind === 'point') return this.updatePoint(e, p);
    if (d.kind === 'create') return this.updateCreate(e, p);
    if (d.kind === 'pen') { this.penDrag(p); return; }
  }

  onUp(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) this.pinch = null; return; }
    const d = this.drag;
    this.drag = null;
    this.guides = [];
    if (!d) return;
    try { this.root.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (d.kind === 'nodes') { this.nodes?.up(cancelled); return; }
    if (cancelled && d.before) { this.doc.restore(d.before); this.render(); return; }
    if (d.kind === 'marquee') { select(state.selection); this.drawOverlay(); return; }
    if (d.kind === 'pan') return;
    if (d.kind === 'create') return this.endCreate(e, d);
    if (d.kind === 'pen') { this.drawOverlay(); return; }
    if (d.moved) {
      const labels = { move: d.dup ? 'Duplicate' : 'Move', resize: 'Resize', rotate: 'Rotate', point: 'Move point' };
      this.doc.commitFrom(labels[d.kind] || 'Edit', d.before);
    } else if (d.dup) {
      this.doc.restore(d.before); this.render(); select(d.origSel);
    }
    this.drawOverlay();
  }

  beginPan(e) {
    this.drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, panX: this.panX, panY: this.panY };
    this.root.classList.add('panning');
    try { this.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const end = () => { this.root.classList.remove('panning'); removeEventListener('pointerup', end); };
    addEventListener('pointerup', end);
  }

  onWheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const r = this.root.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      this.zoomTo(this.zoom * k, e.clientX - r.left, e.clientY - r.top);
    } else {
      const m = e.deltaMode === 1 ? 16 : 1;
      this.panX -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * m;
      this.panY -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * m;
      this.mode = 'custom';
      this.layout();
    }
  }

  onContext(e) {
    e.preventDefault();
    if (!this.doc) return;
    const p = this.toArt(e.clientX, e.clientY);
    const hit = this.hitTop(p.x, p.y, { includeLocked: true });
    if (hit && !state.selection.includes(hit.id)) select(hit.id);
    if (!hit) select(null);
    emit(hit ? 'objmenu' : 'canvasmenu', { x: e.clientX, y: e.clientY });
  }

  onDouble(e) {
    if (!this.doc) return;
    const p = this.toArt(e.clientX, e.clientY);
    if (state.tool === 'pen') { this.finishPen(); return; }
    if (state.tool !== 'select') return;
    if (this.nodes) { this.nodes.double(p); return; }
    const sel = this.selectedObjects();
    let o = sel.length === 1 ? sel[0] : this.hitTop(p.x, p.y);
    if (!o || !hitTest(o, p.x, p.y, this.W, this.H, 6 / this.zoom)) o = this.hitTop(p.x, p.y);
    if (!o) return;
    if (o.type === 'group') {
      const child = this.hitDeep(o, p.x, p.y);
      if (child) { select(child.id); if (child.type === 'text' || child.type === 'curvedText') this.startEditing(child.id); }
      return;
    }
    if (o.type === 'text' || o.type === 'curvedText') this.startEditing(o.id);
    else if (o.type === 'path' && !o.locked) this.editNodes(o.id);
  }

  // ─── Pinch zoom (two fingers) ───────────────────────────────────────────────

  startPinch() {
    // a second finger cancels whatever the first one started
    if (this.drag?.kind === 'nodes') this.nodes?.up(true);
    if (this.drag?.before) { this.doc.restore(this.drag.before); this.render(); }
    this.drag = null;
    const [a, b] = [...this.pointers.values()];
    const r = this.root.getBoundingClientRect();
    this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.zoom, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, panX: this.panX, panY: this.panY };
  }

  updatePinch() {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    const r = this.root.getBoundingClientRect();
    const p = this.pinch;
    const z = Math.max(0.02, Math.min(64, p.zoom * Math.hypot(a.x - b.x, a.y - b.y) / p.dist));
    const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
    const ax = (p.mx - p.panX) / p.zoom, ay = (p.my - p.panY) / p.zoom;
    this.zoom = z; this.panX = mx - ax * z; this.panY = my - ay * z;
    this.mode = 'custom';
    this.layout();
  }

  // ─── Move with smart guides ─────────────────────────────────────────────────

  beginMove(e, p) {
    const before = this.doc.snapshot();
    const d = { kind: 'move', start: p, before, moved: false, origSel: [...state.selection] };
    if (e.altKey) {
      // Alt-drag duplicates
      const copies = [];
      this.doc.objects = this.doc.objects.flatMap(o => {
        if (!state.selection.includes(o.id)) return [o];
        const c = reId(structuredClone(o));
        copies.push(c.id);
        return [o, c];
      });
      if (copies.length) { select(copies); d.dup = true; d.before = before; }
    }
    d.snap = this.doc.snapshot();
    d.bounds = this.selectionBounds();
    d.targets = this.snapTargets(new Set(state.selection));
    this.drag = d;
  }

  snapTargets(exclude) {
    const W = this.W, H = this.H;
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const o of this.doc.objects) {
      if (exclude.has(o.id) || o.hidden) continue;
      const b = aabb(o, W, H);
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { xs, ys };
  }

  snap(vals, targets, axis) {
    const thr = SNAP_PX / this.zoom;
    let best = null;
    for (const v of vals) for (const tg of targets) {
      const dd = tg - v;
      if (Math.abs(dd) <= thr && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, v: tg };
    }
    if (best) this.guides.push({ axis, v: best.v });
    return best ? best.d : 0;
  }

  updateMove(e, p) {
    const d = this.drag;
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * this.zoom < 3) return;
    d.moved = true;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    this.guides = [];
    if (!e.metaKey && !e.ctrlKey) {
      const b = d.bounds;
      dx += this.snap([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], d.targets.xs, 'x');
      dy += this.snap([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], d.targets.ys, 'y');
    }
    this.doc.restore(d.snap);
    for (const o of this.selectedObjects()) moveBy(o, dx / this.W, dy / this.H);
    this.render();
    emit('objchange');
  }

  // ─── Resize / rotate ────────────────────────────────────────────────────────

  beginTransform(e, h, p) {
    const sel = this.selectedObjects();
    if (!sel.length) return;
    const before = this.doc.snapshot();
    const W = this.W, H = this.H;
    const single = sel.length === 1 ? sel[0] : null;
    if (h === 'p1' || h === 'p2') { this.drag = { kind: 'point', h, before, snap: before, moved: false, targets: this.snapTargets(new Set(state.selection)) }; return; }
    const b = single && single.type !== 'group' ? box(single, W, H) : unionBounds(sel, W, H);
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    if (h === 'rot') {
      this.drag = { kind: 'rotate', before, snap: before, c, a0: Math.atan2(p.y - c.y, p.x - c.x), rot0: single?.type !== 'group' ? (single?.rot || 0) : 0, moved: false };
      return;
    }
    this.drag = { kind: 'resize', h, before, snap: before, b, c, moved: false, rot: single && single.type !== 'group' ? (single.rot || 0) : 0, single: single && single.type !== 'group' ? single.id : null, targets: this.snapTargets(new Set(state.selection)) };
  }

  updateResize(e, p) {
    const d = this.drag;
    d.moved = true;
    this.doc.restore(d.snap);
    this.guides = [];
    const W = this.W, H = this.H;
    const [sx, sy] = HANDLE_DIRS[d.h];
    const b = d.b;
    const fromCenter = e.altKey;
    const sel = this.selectedObjects();
    const single = d.single ? this.doc.get(d.single) : null;
    const isText = single && (single.type === 'text' || single.type === 'curvedText');
    const keep = e.shiftKey || isText || (sel.length > 1 && sx && sy && !e.shiftKey && false);
    const th = (d.rot * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
    // anchor in local coordinates (relative to centre)
    const ax = fromCenter ? 0 : -sx * b.w / 2, ay = fromCenter ? 0 : -sy * b.h / 2;
    const A = { x: d.c.x + ax * cos - ay * sin, y: d.c.y + ax * sin + ay * cos };
    let px = p.x, py = p.y;
    if (!d.rot && !e.metaKey && !e.ctrlKey) {
      if (sx) px += this.snap([px], d.targets.xs, 'x');
      if (sy) py += this.snap([py], d.targets.ys, 'y');
    }
    const vx = (px - A.x) * cos + (py - A.y) * sin, vy = -(px - A.x) * sin + (py - A.y) * cos;
    const k2 = fromCenter ? 2 : 1;
    let w = sx ? Math.max(1, vx * sx * k2) : b.w, h = sy ? Math.max(1, vy * sy * k2) : b.h;
    if (keep) {
      let k;
      if (sx && sy) k = Math.max(w / b.w, h / b.h);
      else k = sx ? w / b.w : h / b.h;
      w = b.w * k; h = b.h * k;
    }
    const kx = w / b.w, ky = h / b.h;
    // new centre
    const ox = fromCenter ? 0 : sx * w / 2, oy = fromCenter ? 0 : sy * h / 2;
    const nc = { x: A.x + ox * cos - oy * sin, y: A.y + ox * sin + oy * cos };
    if (single) {
      if (isText) {
        const k = sx && sy ? Math.max(kx, ky) : sx ? kx : ky;
        single.size *= k;
        if (single.radius) single.radius *= k;
        if (single.type === 'text') fitText(single, W, H); else fitCurved(single, W, H);
        single.x = (nc.x) / W - single.w / 2; single.y = (nc.y) / H - single.h / 2;
      } else {
        single.x = (nc.x - w / 2) / W; single.y = (nc.y - h / 2) / H; single.w = w / W; single.h = h / H;
        if (single.sw && keep) single.sw *= 1; // stroke stays as set
      }
    } else {
      // groups and multi-selections scale every member about the anchor
      const anchorX = fromCenter ? d.c.x : sx < 0 ? b.x + b.w : sx > 0 ? b.x : d.c.x;
      const anchorY = fromCenter ? d.c.y : sy < 0 ? b.y + b.h : sy > 0 ? b.y : d.c.y;
      for (const o of sel) scaleAbout(o, anchorX, anchorY, kx, ky, W, H);
      for (const o of sel) refit(o, W, H);
    }
    this.render();
    emit('objchange');
  }

  updateRotate(e, p) {
    const d = this.drag;
    d.moved = true;
    this.doc.restore(d.snap);
    let delta = ((Math.atan2(p.y - d.c.y, p.x - d.c.x) - d.a0) * 180) / Math.PI;
    const sel = this.selectedObjects();
    const single = sel.length === 1 && sel[0].type !== 'group' ? sel[0] : null;
    if (single) {
      let r = d.rot0 + delta;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      else { const near = Math.round(r / 90) * 90; if (Math.abs(r - near) < 3) r = near; }
      single.rot = normAngle(r);
    } else {
      if (e.shiftKey) delta = Math.round(delta / 15) * 15;
      for (const o of sel) rotateAbout(o, d.c.x, d.c.y, delta, this.W, this.H);
      d.delta = delta;
    }
    this.render();
    emit('objchange');
  }

  updatePoint(e, p) {
    const d = this.drag;
    d.moved = true;
    this.doc.restore(d.snap);
    this.guides = [];
    const o = this.selectedObjects()[0];
    if (!o) return;
    const W = this.W, H = this.H;
    const other = d.h === 'p1' ? { x: o.x2 * W, y: o.y2 * H } : { x: o.x1 * W, y: o.y1 * H };
    let { x, y } = p;
    if (e.shiftKey) {
      const ang = Math.round(Math.atan2(y - other.y, x - other.x) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(x - other.x, y - other.y);
      x = other.x + Math.cos(ang) * len; y = other.y + Math.sin(ang) * len;
    } else if (!e.metaKey && !e.ctrlKey) {
      x += this.snap([x], d.targets.xs, 'x'); y += this.snap([y], d.targets.ys, 'y');
    }
    if (d.h === 'p1') { o.x1 = x / W; o.y1 = y / H; } else { o.x2 = x / W; o.y2 = y / H; }
    this.render();
    emit('objchange');
  }

  // ─── Creating shapes ────────────────────────────────────────────────────────

  newShape(tool) {
    const o = state.opts;
    const base = { id: uid(), type: tool, fill: o.shape.fill, stroke: o.shape.stroke, sw: o.shape.sw };
    if (tool === 'line') return { id: base.id, type: 'line', stroke: o.line.stroke || '#1f2328', sw: o.line.sw, cap: o.line.cap || 'round', fill: null };
    if (tool === 'polygon') base.sides = o.polygon.sides;
    if (tool === 'star') { base.points = o.star.points; base.inner = o.star.inner; }
    return base;
  }

  updateCreate(e, p) {
    const d = this.drag;
    const W = this.W, H = this.H;
    let x0 = d.start.x, y0 = d.start.y, x1 = p.x, y1 = p.y;
    if (!d.id && Math.hypot(x1 - x0, y1 - y0) * this.zoom < 4) return;
    this.doc.restore(d.before);
    this.guides = [];
    const o = this.newShape(d.tool);
    if (d.id) o.id = d.id; else d.id = o.id;
    if (d.tool === 'line') {
      if (e.shiftKey) {
        const ang = Math.round(Math.atan2(y1 - y0, x1 - x0) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(x1 - x0, y1 - y0);
        x1 = x0 + Math.cos(ang) * len; y1 = y0 + Math.sin(ang) * len;
      }
      Object.assign(o, { x1: x0 / W, y1: y0 / H, x2: x1 / W, y2: y1 / H });
    } else {
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey) { x1 += this.snap([x1], [0, W / 2, W], 'x'); y1 += this.snap([y1], [0, H / 2, H], 'y'); }
      let w = x1 - x0, h = y1 - y0;
      if (e.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
      if (e.altKey) { x0 -= w; y0 -= h; w *= 2; h *= 2; }
      Object.assign(o, { x: Math.min(x0, x0 + w) / W, y: Math.min(y0, y0 + h) / H, w: Math.max(1, Math.abs(w)) / W, h: Math.max(1, Math.abs(h)) / H });
    }
    this.doc.objects.push(o);
    state.selection = [o.id];
    this.render();
  }

  endCreate(e, d) {
    const W = this.W, H = this.H;
    if (!d.id) {
      // a click: make a default-sized shape centred there
      this.doc.restore(d.before);
      const o = this.newShape(d.tool);
      const s = Math.min(W, H) * 0.22;
      if (d.tool === 'line') Object.assign(o, { x1: (d.start.x - s / 2) / W, y1: d.start.y / H, x2: (d.start.x + s / 2) / W, y2: d.start.y / H });
      else Object.assign(o, { x: (d.start.x - s / 2) / W, y: (d.start.y - s / 2) / H, w: s / W, h: s / H });
      this.doc.objects.push(o);
      d.id = o.id;
    }
    this.doc.commitFrom(`Add ${({ rect: 'rectangle', circle: 'ellipse', polygon: 'polygon', star: 'star', line: 'line' })[d.tool]}`, d.before);
    select(d.id);
    if (!e.shiftKey && !this.stickyTool) setTool('select');
  }

  createText(p) {
    const W = this.W, H = this.H;
    const opts = state.opts.text;
    const o = { id: uid(), type: 'text', text: '', font: opts.font, size: opts.size, ls: opts.ls || 0, lh: 1.2, align: 'left', fill: opts.fill, x: p.x / W, y: 0, w: 0, h: 0 };
    const before = this.doc.snapshot();
    this.doc.objects.push(o);
    fitText(o, W, H);
    o.y = p.y / H - o.h / 2;
    o.x = p.x / W;
    select(o.id);
    setTool('select');
    this.startEditing(o.id, before, true);
  }

  createCurved(p) {
    const W = this.W, H = this.H;
    const opts = state.opts.curvedText;
    const radius = (Math.min(W, H) * 0.3) / W;
    const o = { id: uid(), type: 'curvedText', text: t('CURVED TEXT'), font: opts.font, size: opts.size, ls: opts.ls ?? 0.12, side: 'top', radius, arc: 0, fill: opts.fill, x: p.x / W, y: p.y / H, w: 0, h: 0 };
    fitCurved(o, W, H);
    const before = this.doc.snapshot();
    this.doc.objects.push(o);
    select(o.id);
    setTool('select');
    // creating and typing the words is one undo step; the placeholder is selected so typing replaces it
    this.startEditing(o.id, before, true);
    this.editor.select();
  }

  // ─── Pen ────────────────────────────────────────────────────────────────────

  penDown(e, p) {
    if (!this.pen) this.pen = { pts: [], cursor: p };
    const pts = this.pen.pts;
    const first = pts[0];
    if (first && pts.length > 1 && Math.hypot(first.x - p.x, first.y - p.y) * this.zoom < 9) {
      this.pen.closed = true;
      this.finishPen();
      return;
    }
    if (e.shiftKey && pts.length) {
      const last = pts.at(-1);
      const ang = Math.round(Math.atan2(p.y - last.y, p.x - last.x) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(p.x - last.x, p.y - last.y);
      p = { x: last.x + Math.cos(ang) * len, y: last.y + Math.sin(ang) * len };
    }
    pts.push({ x: p.x, y: p.y, ix: p.x, iy: p.y, ox: p.x, oy: p.y });
    this.drag = { kind: 'pen' };
    this.drawOverlay();
  }

  penDrag(p) {
    const pt = this.pen?.pts.at(-1);
    if (!pt) return;
    pt.ox = p.x; pt.oy = p.y;
    pt.ix = 2 * pt.x - p.x; pt.iy = 2 * pt.y - p.y;
    this.drawOverlay();
  }

  penCommands(closed) {
    const pts = this.pen.pts;
    const cmds = [{ type: 'M', x: pts[0].x, y: pts[0].y }];
    const seg = (a, b) => {
      const straight = a.ox === a.x && a.oy === a.y && b.ix === b.x && b.iy === b.y;
      cmds.push(straight ? { type: 'L', x: b.x, y: b.y } : { type: 'C', x1: a.ox, y1: a.oy, x2: b.ix, y2: b.iy, x: b.x, y: b.y });
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
    if (closed) { seg(pts.at(-1), pts[0]); cmds.push({ type: 'Z' }); }
    return cmds;
  }

  penPreview(S) {
    const pts = this.pen.pts;
    if (!pts.length) return '';
    const toD = cmds => cmds.map(c => c.type === 'Z' ? 'Z' : c.type === 'C' ? `C${S(c.x1, c.y1)} ${S(c.x2, c.y2)} ${S(c.x, c.y)}` : `${c.type}${S(c.x, c.y)}`).join('');
    let s = `<path class="pen-path" d="${toD(this.penCommands(false))}"/>`;
    const last = pts.at(-1), cur = this.pen.cursor;
    if (cur && !this.drag) s += `<path class="pen-rubber" d="M${S(last.x, last.y)}C${S(last.ox, last.oy)} ${S(cur.x, cur.y)} ${S(cur.x, cur.y)}"/>`;
    for (const [i, pt] of pts.entries()) {
      const [x, y] = S(pt.x, pt.y);
      if (pt.ox !== pt.x || pt.oy !== pt.y) {
        const [ox, oy] = S(pt.ox, pt.oy), [ix, iy] = S(pt.ix, pt.iy);
        s += `<line class="pen-tan" x1="${ix}" y1="${iy}" x2="${ox}" y2="${oy}"/><circle class="pen-ctl" cx="${ox}" cy="${oy}" r="3"/><circle class="pen-ctl" cx="${ix}" cy="${iy}" r="3"/>`;
      }
      s += `<rect class="pen-node${i === 0 && pts.length > 1 ? ' first' : ''}" x="${x - 4}" y="${y - 4}" width="8" height="8"/>`;
    }
    return s;
  }

  finishPen() {
    const pen = this.pen;
    this.pen = null;
    if (!pen || pen.pts.length < 2 || !this.doc) { this.drawOverlay(); return; }
    const cmds = (this.pen = pen, this.penCommands(!!pen.closed));
    this.pen = null;
    const W = this.W, H = this.H;
    const geo = pathFromAbsolute(cmds, W, H);
    const o = pen.closed
      ? { id: uid(), type: 'path', ...geo, fill: state.opts.shape.fill, stroke: null, sw: state.opts.shape.sw }
      : { id: uid(), type: 'path', ...geo, fill: null, stroke: state.opts.line.stroke || '#1f2328', sw: state.opts.line.sw, cap: 'round', join: 'round' };
    this.doc.change('Draw path', () => this.doc.objects.push(o));
    select(o.id);
    this.drawOverlay();
  }

  cancelPen() { this.pen = null; this.drawOverlay(); }

  // ─── Inline text editing ────────────────────────────────────────────────────

  startEditing(id, before, isNew = false) {
    const o = this.doc?.get(id);
    if (!o || (o.type !== 'text' && o.type !== 'curvedText')) return;
    this.finishEditing();
    this.editingId = id;
    this.editBefore = before || this.doc.snapshot();
    this.editIsNew = isNew;
    state.editingId = id;
    const ed = this.editor;
    ed.value = o.text;
    ed.style.display = 'block';
    ed.classList.toggle('curved', o.type === 'curvedText');
    this.positionEditor();
    ed.focus({ preventScroll: true });
    if (!isNew) ed.select();
    // a click that started editing may still move focus once it ends
    const refocus = () => { if (this.editingId === id && document.activeElement !== ed) ed.focus({ preventScroll: true }); };
    requestAnimationFrame(refocus); setTimeout(refocus, 60);
    emit('editing', id);
    this.drawOverlay();
  }

  positionEditor() {
    if (!this.editingId || !this.doc) return;
    const o = this.doc.get(this.editingId);
    if (!o) return;
    const W = this.W, H = this.H, z = this.zoom;
    const ed = this.editor;
    const b = box(o, W, H);
    const [x, y] = this.toScreen(b.x, b.y);
    if (o.type === 'curvedText') {
      const [cx] = this.toScreen(b.x + b.w / 2, 0);
      const [, by] = this.toScreen(0, b.y + b.h);
      const width = 260;
      Object.assign(ed.style, { left: `${cx - width / 2}px`, top: `${by + 10}px`, width: `${width}px`, height: 'auto', fontFamily: `${cssFamily(o.font)}, var(--font)`, fontSize: '16px', letterSpacing: '0', lineHeight: '1.3', textAlign: 'center', transform: 'none' });
      ed.rows = 1;
      return;
    }
    const size = o.size * W * z;
    const lay = layoutText(o, W);
    Object.assign(ed.style, {
      left: `${x}px`, top: `${y}px`, width: `${Math.max(b.w * z + size * 0.6, 20)}px`, height: `${Math.max(b.h * z, size * (o.lh || 1.2))}px`,
      fontFamily: `${cssFamily(o.font)}, var(--font)`, fontSize: `${size}px`, lineHeight: `${(o.lh || 1.2)}`,
      letterSpacing: `${(o.ls || 0) * size}px`, textAlign: o.align || 'left',
      transform: o.rot ? `rotate(${o.rot}deg)` : 'none', transformOrigin: `${b.w * z / 2}px ${b.h * z / 2}px`,
    });
    if (o.align === 'center') ed.style.left = `${x - size * 0.3}px`, ed.style.paddingLeft = `${size * 0.3}px`, ed.style.paddingRight = '0';
    else if (o.align === 'right') ed.style.left = `${x - size * 0.6}px`, ed.style.paddingLeft = `${size * 0.6}px`, ed.style.paddingRight = '0';
    else ed.style.paddingLeft = '0', ed.style.paddingRight = '0';
    void lay;
  }

  onEditInput() {
    const o = this.doc?.get(this.editingId);
    if (!o) return;
    o.text = this.editor.value;
    if (o.type === 'text') fitText(o, this.W, this.H); else fitCurved(o, this.W, this.H);
    this.render();
    emit('objchange');
  }

  finishEditing() {
    if (!this.editingId) return;
    const id = this.editingId;
    this.editingId = null;
    state.editingId = null;
    if (document.activeElement === this.editor) this.root.focus({ preventScroll: true });
    this.editor.style.display = 'none';
    const doc = this.doc;
    const o = doc?.get(id);
    if (doc && o) {
      if (!String(o.text).trim()) {
        const f = doc.find(id);
        f.list.splice(f.index, 1);
        doc.commitFrom(this.editIsNew ? 'Add text' : 'Delete text', this.editBefore);
        select(null);
      } else doc.commitFrom(this.editIsNew ? (o.type === 'curvedText' ? 'Add curved text' : 'Add text') : 'Edit text', this.editBefore);
    }
    emit('editing', null);
    this.drawOverlay();
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────

const hr = () => (isCoarse() ? 9 : 4.5);
const rectPts = b => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
const intersects = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function resizeCursor(k, angle) {
  const base = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }[k];
  const a = (((base + angle) % 180) + 180) % 180;
  const names = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
  return names[Math.round(a / 45) % 4];
}

/** Give an object (and its children) new ids. */
export function reId(o) {
  o.id = uid();
  if (o.children) o.children.forEach(reId);
  return o;
}
