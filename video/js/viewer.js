// viewer.js
// The main area: the preview stage on top (with direct-manipulation handles
// for moving, scaling, rotating and cropping clips and for typing text right
// on the video), the transport bar, and the timeline below.

import { state, emit, on, select, isSelected, toggleSelected, setTool, prefs } from './store.js';
import { el, isMac } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { clipEnd, timecode, isVisual } from './doc.js';
import { Player } from './player.js';
import { Timeline } from './timeline.js';
import { placed, centreOf, hasPath, pathLine, newPath, simplify } from './path.js';
import { textBox, layoutText, FONTS } from './render.js';

export class Viewer {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    this.doc = null;
    this.canvas = el('canvas.vs-canvas');
    this.overlay = el('div.vs-overlay');
    this.stage = el('div.vs-stage', this.canvas, this.overlay);
    this.notice = el('div.vs-notice', { hidden: true });
    this.preview = el('div.vs-preview', this.stage, el('div.vs-guides', el('div.g-v'), el('div.g-h')), this.notice);
    this.transport = el('div.vs-transport');
    this.hsplit = el('div.vs-hsplit', { 'aria-hidden': 'true' });
    this.tlRoot = el('div.tl');
    root.replaceChildren(this.preview, this.transport, this.hsplit, this.tlRoot);
    this.player = new Player(this.canvas);
    this.timeline = new Timeline(this.tlRoot, { player: this.player, actions });
    this.buildTransport();
    this.bindStage();
    this.bindSplit();
    new ResizeObserver(() => this.layout()).observe(this.preview);
    on('time', () => { this.updateTime(); this.drawOverlay(); this.updateNotice(); });
    on('selection', () => this.drawOverlay());
    on('tool', () => { root.dataset.tool = state.tool; this.drawOverlay(); this.updateNotice(); });
    on('playstate', p => { this.playBtn.innerHTML = icon(p ? 'pause' : 'play', 20); this.playBtn.dataset.tip = p ? 'Pause' : 'Play'; this.drawOverlay(); });
    on('frame', () => { if (!this.player.playing) this.drawOverlay(); });
    root.dataset.tool = state.tool;
  }

  setDoc(doc) {
    this.finishEditing();
    this.doc = doc;
    this.player.setDoc(doc);
    this.timeline.setDoc(doc);
    this.layout();
  }

  refresh() {
    this.layout();
    this.timeline.render();
    this.player.render();
    this.drawOverlay();
    this.updateTime();
    this.updateNotice();
  }

  /** A line above the picture: how to draw a path, or why the picture is black. */
  updateNotice() {
    const doc = this.doc, c = state.tool === 'path' && this.selectedVisual();
    const hidden = new Set(doc?.tracks.filter(tr => tr.hidden).map(tr => tr.id));
    const bad = !c && doc?.clipsAt(this.player.time).filter(x => x.kind === 'video' && !hidden.has(x.trackId)).map(x => doc.source(x.sourceId)).find(s => s && (s.playable === false || s.decodable === false));
    const key = c ? `path ${hasPath(c)}` : bad ? `convert ${bad.id}` : '';
    if (key === this.noticeKey) return;
    this.noticeKey = key;
    this.notice.hidden = !key;
    if (c) this.notice.replaceChildren(el('span', t(hasPath(c) ? 'Click to add a point, or draw on. Drag a point to move it, double-click it to remove it.' : 'Click where the clip should go, or draw the way.')),
      el('button.btn.sm.primary', { dataset: { act: 'path-done' }, onclick: () => setTool('select') }, t('Done')));
    else if (bad) this.notice.replaceChildren(el('span', t('This browser cannot show this video. Convert it once, then you can edit and export it.')),
      el('button.btn.sm.primary', { dataset: { act: 'convert' }, onclick: () => this.actions.convertSource(bad.id) }, t('Convert')));
  }

  // ─── Layout ────────────────────────────────────────────────────────────────

  layout() {
    const doc = this.doc;
    if (!doc) return;
    const r = this.preview.getBoundingClientRect();
    const pad = document.body.classList.contains('mobile') ? 8 : 18;
    const aw = Math.max(40, r.width - pad * 2), ah = Math.max(40, r.height - pad * 2);
    const a = doc.settings.width / doc.settings.height;
    let w = aw, h = aw / a;
    if (h > ah) { h = ah; w = ah * a; }
    w = Math.floor(w); h = Math.floor(h);
    this.stage.style.width = `${w}px`;
    this.stage.style.height = `${h}px`;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const scale = Math.min(1, doc.settings.width / (w * dpr));
    this.player.resize(Math.round(w * dpr * scale), Math.round(h * dpr * scale));
    this.sw = w; this.sh = h;
    this.drawOverlay();
  }

  bindSplit() {
    const saved = prefs('tlHeight');
    if (saved) this.root.style.setProperty('--tl-h', `${saved}px`);
    this.hsplit.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.hsplit.setPointerCapture(e.pointerId);
      const start = this.tlRoot.getBoundingClientRect().height, sy = e.clientY;
      const total = this.root.getBoundingClientRect().height;
      const mv = ev => {
        const h = Math.max(120, Math.min(total - 160, start - (ev.clientY - sy)));
        this.root.style.setProperty('--tl-h', `${h}px`);
      };
      const up = () => {
        this.hsplit.removeEventListener('pointermove', mv);
        this.hsplit.removeEventListener('pointerup', up);
        prefs('tlHeight', this.tlRoot.getBoundingClientRect().height);
        this.timeline.render();
      };
      this.hsplit.addEventListener('pointermove', mv);
      this.hsplit.addEventListener('pointerup', up);
    });
  }

  // ─── Transport ─────────────────────────────────────────────────────────────

  buildTransport() {
    const b = (ic, tip, fn, key, id) => el('button.icon-btn.tp-btn', { 'data-tip': tip, 'data-key': key || null, html: icon(ic, 18), onclick: fn, dataset: { id: id || '' } });
    this.playBtn = el('button.icon-btn.tp-play', { 'data-tip': 'Play', 'data-key': 'Space', html: icon('play', 20), onclick: () => this.player.toggle() });
    this.timeEl = el('span.tp-time', { id: 'tpTime' });
    this.loopBtn = b('loop', 'Loop playback', () => { this.player.loop = !this.player.loop; this.loopBtn.classList.toggle('on', this.player.loop); }, null, 'loop');
    this.transport.replaceChildren(
      el('div.tp-side', this.timeEl),
      el('div.tp-center',
        b('skipStart', 'Go to start', () => this.player.seek(0), 'Home', 'start'),
        b('stepBack', 'Previous frame', () => this.player.step(-1), '←', 'prev'),
        this.playBtn,
        b('stepFwd', 'Next frame', () => this.player.step(1), '→', 'next'),
        b('skipEnd', 'Go to end', () => this.player.seek(this.doc?.duration || 0), 'End', 'end')),
      el('div.tp-side.right', this.loopBtn,
        b('snapshot', 'Save frame as image', () => this.actions.saveFrame(), null, 'frame'),
        b('fullscreen', 'Full-screen preview', () => this.preview.requestFullscreen?.(), null, 'fs')),
    );
  }

  updateTime() {
    if (!this.doc) return;
    const fps = this.doc.settings.fps;
    this.timeEl.replaceChildren(el('b', timecode(this.player.time, fps, { frames: true })), el('span', ` / ${timecode(this.doc.duration, fps, { frames: true })}`));
  }

  // ─── Stage interaction ─────────────────────────────────────────────────────

  /** Frame-pixel → stage-pixel factor. */
  get k() { return this.sw / this.doc.settings.width; }

  /** Box of a visual clip in stage pixels (unrotated) and its rotation, where it is at the playhead. */
  boxOf(c) {
    const { width: W, height: H } = this.doc.settings;
    c = placed(c, this.player.time, W / H);
    if (c.kind === 'text') {
      const b = textBox(this.canvas.getContext('2d'), c, W, H);
      return { x: b.x * this.k, y: b.y * this.k, w: b.w * this.k, h: b.h * this.k, rot: c.transform.rotation || 0 };
    }
    const tr = c.transform;
    return { x: tr.x * this.sw, y: tr.y * this.sh, w: tr.w * this.sw, h: tr.h * this.sh, rot: tr.rotation || 0 };
  }

  hitTest(px, py) {
    const doc = this.doc;
    const hidden = new Set(doc.tracks.filter(tr => tr.hidden || tr.locked).map(tr => tr.id));
    const list = doc.clipsAt(this.player.time).filter(c => isVisual(c) && !hidden.has(c.trackId)).reverse();
    for (const c of list) {
      const b = this.boxOf(c);
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const a = -b.rot * Math.PI / 180;
      const dx = px - cx, dy = py - cy;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return c;
    }
    return null;
  }

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** The selected clips that the preview shows now. */
  selectedVisuals() {
    const t = this.player.time;
    return state.selected.map(id => this.doc?.clip(id)).filter(c => c && isVisual(c) && t >= c.timelineStart - 1e-4 && t < clipEnd(c) - 1e-4);
  }
  selectedVisual() { return state.selected.length === 1 ? this.selectedVisuals()[0] || null : null; }

  /** The colour of the selected clip's own picture (before any effect) at a point of the stage. */
  pickColor(p) {
    const c = this.selectedVisual(), frame = c && this.player.frameFor(c, 0);
    if (!frame) return;
    const img = frame.img || frame, w = frame.w || img.width, h = frame.h || img.height, b = this.boxOf(c), a = -b.rot * Math.PI / 180;
    const dx = p.x - b.x - b.w / 2, dy = p.y - b.y - b.h / 2;
    let u = (dx * Math.cos(a) - dy * Math.sin(a)) / b.w + 0.5, v = (dx * Math.sin(a) + dy * Math.cos(a)) / b.h + 0.5;
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    if (c.transform.flipH) u = 1 - u;
    if (c.transform.flipV) v = 1 - v;
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'), r = Math.max(2, Math.round(w / 160));
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, Math.max(0, (c.crop.x + u * c.crop.w) * w - r), Math.max(0, (c.crop.y + v * c.crop.h) * h - r), r * 2, r * 2, 0, 0, 1, 1);
    this.actions.pickedColor(c, g.getImageData(0, 0, 1, 1).data);
  }

  bindStage() {
    this.preview.addEventListener('pointerdown', e => {
      if (!this.doc || e.button !== 0) return;
      if (e.target.closest('.vs-handle, .vs-text-edit, .vs-dot, .vs-notice')) return;
      const p = this.local(e);
      if (state.tool === 'text') {
        e.preventDefault();
        this.actions.addText({ x: Math.max(0.05, Math.min(0.95, p.x / this.sw)), y: Math.max(0.05, Math.min(0.95, p.y / this.sh)), edit: true });
        setTool('select');
        return;
      }
      if (state.tool === 'pick') { e.preventDefault(); this.pickColor(p); return; }
      if (state.tool === 'path') { e.preventDefault(); this.drawPath(e); return; }
      const more = e.shiftKey || (isMac ? e.metaKey : e.ctrlKey);
      if (!more && e.target.closest('.vs-box')) return;
      const hit = this.hitTest(p.x, p.y);
      if (!hit) { if (!more) select(null); return; }
      if (this.doc.track(hit.trackId)?.locked) return;
      if (more) { e.preventDefault(); toggleSelected(hit.id); return; }
      if (!isSelected(hit.id)) select(hit.id);
      this.drag(e, hit, 'move');
    });
    this.preview.addEventListener('dblclick', e => {
      if (!this.doc || state.tool === 'path' || e.target.closest('.vs-dot, .vs-notice')) return;
      const p = this.local(e);
      const hit = this.hitTest(p.x, p.y);
      if (hit?.kind === 'text') this.startEditing(hit.id);
      else if (hit?.slot) this.actions.chooseMedia(hit.id);
      else if (!hit) this.player.toggle();
    });
    this.preview.addEventListener('contextmenu', e => {
      const p = this.local(e);
      const hit = this.hitTest(p.x, p.y);
      if (!hit) return;
      e.preventDefault();
      if (!isSelected(hit.id)) select(hit.id);
      emit('clipmenu', { x: e.clientX, y: e.clientY, id: hit.id });
    });
  }

  /** Move, scale, rotate or crop a clip with the pointer. All selected clips move together. */
  drag(e, c, mode) {
    e.preventDefault();
    e.stopPropagation();
    const doc = this.doc;
    const before = doc.snapshot();
    const start = this.local(e);
    const tr0 = structuredClone(c.transform);
    const crop0 = c.crop ? { ...c.crop } : null;
    const size0 = c.style?.size;
    const box0 = this.boxOf(c);
    const W = this.sw, H = this.sh;
    // Where its path has taken the clip by now: it snaps and turns as it is seen
    const now = placed(c, this.player.time, W / H).transform, ox = now.x - tr0.x, oy = now.y - tr0.y, turned = (now.rotation || 0) - (tr0.rotation || 0);
    const others = mode !== 'move' ? [] : state.selected.map(id => doc.clip(id)).filter(o => o && o !== c && isVisual(o) && !doc.track(o.trackId).locked).map(o => ({ o, x: o.transform.x, y: o.transform.y }));
    let moved = false;
    const guides = this.preview.querySelector('.vs-guides');
    const mv = ev => {
      const p = this.local(ev);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      const tr = c.transform;
      if (mode === 'move') {
        let gx = false, gy = false;
        if (c.kind === 'text') {
          let x = tr0.x + dx / W, y = tr0.y + dy / H;
          if (Math.abs(x + ox - 0.5) * W < 6 && !ev.altKey) { x = 0.5 - ox; gx = true; }
          if (Math.abs(y + oy - 0.5) * H < 6 && !ev.altKey) { y = 0.5 - oy; gy = true; }
          tr.x = x; tr.y = y;
        } else {
          let x = tr0.x + dx / W, y = tr0.y + dy / H;
          const snapAxis = (v, size, total, off) => {
            for (const target of [0, (1 - size) / 2, 1 - size]) if (Math.abs(v + off - target) * total < 7) return [target - off, target === (1 - size) / 2];
            return [v, false];
          };
          if (!ev.altKey) { [x, gx] = snapAxis(x, now.w, W, ox); [y, gy] = snapAxis(y, now.h, H, oy); }
          tr.x = x; tr.y = y;
          c.fit = 'custom';
        }
        for (const g of others) { g.o.transform.x = g.x + tr.x - tr0.x; g.o.transform.y = g.y + tr.y - tr0.y; if (g.o.kind !== 'text') g.o.fit = 'custom'; }
        guides.classList.toggle('gx', gx);
        guides.classList.toggle('gy', gy);
      } else if (mode === 'rotate') {
        const cx = box0.x + box0.w / 2, cy = box0.y + box0.h / 2;
        let ang = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90;
        if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
        else for (const s of [0, 90, 180, -90, 270]) if (Math.abs(ang - s) < 4) ang = s;
        tr.rotation = Math.round((((ang - turned) % 360 + 540) % 360 - 180) * 10) / 10;
        if (c.kind !== 'text') c.fit = 'custom';
      } else if (mode.startsWith('crop-')) {
        this.dragCrop(c, mode.slice(5), dx / W, dy / H, tr0, crop0);
      } else {
        // Scale from a handle. Corners keep proportions; text side handles change the wrap width.
        const hx = mode.includes('e') ? 1 : mode.includes('w') ? -1 : 0;
        const hy = mode.includes('s') ? 1 : mode.includes('n') ? -1 : 0;
        if (c.kind === 'text') {
          if (hy === 0) {
            tr.w = Math.max(0.05, tr0.w + (2 * hx * dx) / W);
          } else {
            const d0 = Math.hypot(box0.w / 2, box0.h / 2);
            const cx = box0.x + box0.w / 2, cy = box0.y + box0.h / 2;
            const f = Math.max(0.1, Math.hypot(p.x - cx, p.y - cy) / d0);
            c.style.size = Math.max(0.01, Math.min(0.5, size0 * f));
            tr.w = Math.max(0.05, Math.min(3, tr0.w * f));
          }
        } else {
          const ax = hx > 0 ? tr0.x : hx < 0 ? tr0.x + tr0.w : tr0.x + tr0.w / 2;
          const ay = hy > 0 ? tr0.y : hy < 0 ? tr0.y + tr0.h : tr0.y + tr0.h / 2;
          const fx = hx ? (tr0.w + hx * dx / W) / tr0.w : null;
          const fy = hy ? (tr0.h + hy * dy / H) / tr0.h : null;
          const f = Math.max(0.02, fx !== null && fy !== null ? Math.max(fx, fy) : (fx ?? fy));
          tr.w = tr0.w * f; tr.h = tr0.h * f;
          tr.x = hx > 0 ? ax : hx < 0 ? ax - tr.w : ax - tr.w / 2;
          tr.y = hy > 0 ? ay : hy < 0 ? ay - tr.h : ay - tr.h / 2;
          c.fit = 'custom';
        }
      }
      this.player.render();
      this.drawOverlay();
      emit('clipedit', c.id);
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      guides.classList.remove('gx', 'gy');
      if (!moved) { if (mode === 'move' && state.selected.length > 1) select(c.id); return; }
      doc.commitFrom(mode === 'move' ? 'Move' : mode === 'rotate' ? 'Rotate' : mode.startsWith('crop') ? 'Crop' : 'Resize', before);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  /** Crop by dragging an edge: the picture stays put, the visible window shrinks or grows. */
  dragCrop(c, h, du, dv, tr0, crop0) {
    const tr = c.transform, cr = c.crop;
    const fullW = tr0.w / crop0.w, fullH = tr0.h / crop0.h;   // size of the uncropped picture in frame fractions
    const fullX = tr0.x - crop0.x * fullW, fullY = tr0.y - crop0.y * fullH;
    let x0 = tr0.x, y0 = tr0.y, x1 = tr0.x + tr0.w, y1 = tr0.y + tr0.h;
    if (h.includes('w')) x0 = Math.min(x1 - 0.02, Math.max(fullX, x0 + du));
    if (h.includes('e')) x1 = Math.max(x0 + 0.02, Math.min(fullX + fullW, x1 + du));
    if (h.includes('n')) y0 = Math.min(y1 - 0.02, Math.max(fullY, y0 + dv));
    if (h.includes('s')) y1 = Math.max(y0 + 0.02, Math.min(fullY + fullH, y1 + dv));
    // A fixed crop ratio (from the inspector) keeps its shape
    const ratio = c.cropRatio && this.doc ? c.cropRatio : null;
    if (ratio) {
      const fa = this.doc.settings.width / this.doc.settings.height;
      const wantH = (x1 - x0) * fa / ratio;
      if (h.includes('n')) y0 = y1 - wantH; else y1 = y0 + wantH;
    }
    Object.assign(tr, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    Object.assign(cr, { x: (x0 - fullX) / fullW, y: (y0 - fullY) / fullH, w: (x1 - x0) / fullW, h: (y1 - y0) / fullH });
    c.fit = 'custom';
  }

  // ─── Overlay (selection box and handles) ───────────────────────────────────

  drawOverlay() {
    if (!this.doc || this.editing) return;
    const many = this.player.playing || state.selected.length < 2 ? [] : this.selectedVisuals();
    if (many.length) {      // several clips: their outlines, which move together
      this.overlay.replaceChildren(...many.map(m => {
        const b = this.boxOf(m), box = el('div.vs-box', { style: { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, transform: b.rot ? `rotate(${b.rot}deg)` : null } });
        box.addEventListener('pointerdown', e => { if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !this.doc.track(m.trackId).locked) this.drag(e, m, 'move'); });
        return box;
      }));
      return;
    }
    const c = this.player.playing ? null : this.selectedVisual();
    if (!c) { this.overlay.replaceChildren(); return; }
    const b = this.boxOf(c);
    const crop = state.tool === 'crop' && c.kind !== 'text';
    const nodes = [];
    if (crop) {
      // Dashed outline of the whole (uncropped) picture
      const tr = placed(c, this.player.time, this.sw / this.sh).transform, cr = c.crop;
      const fw = tr.w / cr.w * this.sw, fh = tr.h / cr.h * this.sh;
      nodes.push(el('div.vs-full', { style: { left: `${b.x - cr.x * fw}px`, top: `${b.y - cr.y * fh}px`, width: `${fw}px`, height: `${fh}px` } }));
    }
    const handles = c.kind === 'text' ? ['nw', 'ne', 'se', 'sw', 'e', 'w'] : crop ? ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] : ['nw', 'ne', 'se', 'sw'];
    const box = el(`div.vs-box${crop ? '.crop' : ''}${c.kind === 'text' ? '.text' : ''}`, {
      style: { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, transform: b.rot ? `rotate(${b.rot}deg)` : null },
    });
    box.addEventListener('pointerdown', e => {
      if (e.target !== box || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
      this.drag(e, c, 'move');
    });
    box.addEventListener('dblclick', e => { if (c.kind === 'text') { e.stopPropagation(); this.startEditing(c.id); } });
    for (const h of handles) {
      const n = el(`div.vs-handle.h-${h}`, { dataset: { h } });
      n.addEventListener('pointerdown', e => this.drag(e, c, crop ? `crop-${h}` : h));
      box.append(n);
    }
    if (!crop) {
      const rot = el('div.vs-handle.vs-rot', { 'data-tip': 'Rotate (Shift: 15° steps)' });
      rot.addEventListener('pointerdown', e => this.drag(e, c, 'rotate'));
      box.append(el('div.vs-rot-stem'), rot);
    }
    nodes.push(box);
    if (hasPath(c) && !crop) nodes.push(...this.pathNodes(c));
    const at = document.activeElement?.closest?.('.vs-dot')?.dataset.i;      // the keyboard stays on its point
    this.overlay.replaceChildren(...nodes);
    if (at !== undefined) this.overlay.querySelector(`.vs-dot[data-i="${at}"]`)?.focus({ preventScroll: true });
  }

  // ─── Movement along a path ─────────────────────────────────────────────────

  /** The line of a clip's path, its points, and small points between them that make new ones. */
  pathNodes(c) {
    const W = this.sw, H = this.sh, a = W / H, [cx, cy] = centreOf(c), { path } = c, n = path.pts.length, X = x => (cx + x) * W, Y = y => (cy + y) * H;
    const line = pathLine(path, a), pos = line.map(q => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(' ');
    const nodes = [el('div.vs-path', { html: `<svg width="${W}" height="${H}" aria-hidden="true"><polyline class="under" points="${pos}"/><polyline points="${pos}"/></svg>` })];
    const same = Math.hypot(path.pts[0][0] - path.pts[n - 1][0], path.pts[0][1] - path.pts[n - 1][1]) < 1e-3;
    for (let i = 0; i < n - 1; i++) {
      const part = line.filter(q => q[2] === i), m = line.length === n ? [(path.pts[i][0] + path.pts[i + 1][0]) / 2, (path.pts[i][1] + path.pts[i + 1][1]) / 2] : part[Math.floor(part.length / 2)];
      const mid = el('div.vs-dot.mid', { style: { left: `${X(m[0])}px`, top: `${Y(m[1])}px` } });
      mid.addEventListener('pointerdown', e => this.dragPoint(e, c, i + 1, [m[0], m[1]]));
      nodes.push(mid);
    }
    path.pts.forEach((p, i) => {
      if (same && i === n - 1) return;           // a closed line: first and last point are one
      // Points outside the picture stay reachable at its edge
      const x = Math.max(4, Math.min(W - 4, X(p[0]))), y = Math.max(4, Math.min(H - 4, Y(p[1])));
      const dot = el(`button.vs-dot${i ? i === n - 1 ? '.last' : '' : '.first'}`, { dataset: { i }, 'aria-label': t('Point {i} of {n}', { i: i + 1, n }), style: { left: `${x}px`, top: `${y}px` } });
      dot.addEventListener('pointerdown', e => this.dragPoint(e, c, i));
      dot.addEventListener('dblclick', e => { e.stopPropagation(); this.actions.removePathPoint(c, i); });
      dot.addEventListener('keydown', e => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], s = e.shiftKey ? 0.05 : 0.01;
        if (d) this.doc.change('Path', () => this.setPoint(c, i, [p[0] + d[0] * s, p[1] + d[1] * s]));
        else if (e.key === 'Delete' || e.key === 'Backspace') this.actions.removePathPoint(c, i);
        else return;
        e.preventDefault(); e.stopPropagation();
      });
      nodes.push(dot);
    });
    return nodes;
  }

  /** Move a point; on a closed line the first and the last one are the same. */
  setPoint(c, i, p) {
    const pts = c.path.pts, n = pts.length, closed = n > 2 && Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 1e-3;
    pts[i] = p;
    if (closed && (i === 0 || i === n - 1)) pts[i ? 0 : n - 1] = [...p];
  }

  /** Drag point i of a path. With `fresh` a new point is put there first, once the pointer moves. */
  dragPoint(e, c, i, fresh = null) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (!fresh) e.currentTarget.focus({ preventScroll: true });
    const doc = this.doc, before = doc.snapshot(), s = this.local(e), p0 = fresh || [...c.path.pts[i]], [cx, cy] = centreOf(c), guides = this.preview.querySelector('.vs-guides');
    let moved = false;
    const mv = ev => {
      const p = this.local(ev), dx = p.x - s.x, dy = p.y - s.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved && fresh) c.path.pts.splice(i, 0, [...fresh]);
      moved = true;
      let x = p0[0] + dx / this.sw, y = p0[1] + dy / this.sh;
      const gx = !ev.altKey && Math.abs(cx + x - 0.5) * this.sw < 6, gy = !ev.altKey && Math.abs(cy + y - 0.5) * this.sh < 6;
      if (gx) x = 0.5 - cx;
      if (gy) y = 0.5 - cy;
      guides.classList.toggle('gx', gx); guides.classList.toggle('gy', gy);
      this.setPoint(c, i, [x, y]);
      this.player.render(); this.drawOverlay();
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      guides.classList.remove('gx', 'gy');
      if (moved) doc.commitFrom('Path', before);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /** The path tool: a click adds a point, a drawn line becomes a path or goes on with the one there is. */
  drawPath(e) {
    const c = this.selectedVisual(), doc = this.doc;
    if (!c) return;
    const a = this.sw / this.sh, [cx, cy] = centreOf(c), at = ev => { const p = this.local(ev); return [p.x / this.sw - cx, p.y / this.sh - cy]; };
    const first = at(e), b = this.boxOf(c), p = this.local(e), inside = p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    const line = [first], ink = el('div.vs-path');
    let drawn = false;
    const mv = ev => {
      const q = at(ev), l = line.at(-1);
      if (!drawn && Math.hypot((q[0] - first[0]) * this.sw, (q[1] - first[1]) * this.sh) < 6) return;
      drawn = true;
      if (Math.hypot((q[0] - l[0]) * this.sw, (q[1] - l[1]) * this.sh) < 2) return;
      line.push(q);
      ink.innerHTML = `<svg width="${this.sw}" height="${this.sh}"><polyline points="${line.map(v => `${(v[0] + cx) * this.sw},${(v[1] + cy) * this.sh}`).join(' ')}"/></svg>`;
      if (!ink.isConnected) this.overlay.append(ink);
    };
    const up = ev => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      ink.remove();
      if (ev.type === 'pointercancel' || !doc.clip(c.id)) return;
      let pts = drawn ? simplify(line, a) : [first];
      // A line that begins on the clip starts where the clip is, not where the pointer happened to be on it
      if (!hasPath(c) && drawn && inside) pts = pts.map(q => [q[0] - first[0], q[1] - first[1]]);
      else if (!hasPath(c)) pts.unshift([0, 0]);
      doc.change('Path', () => { if (hasPath(c)) c.path.pts.push(...pts); else c.path = newPath(pts); });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  // ─── Typing text on the stage ──────────────────────────────────────────────

  startEditing(id) {
    const doc = this.doc;
    const c = doc?.clip(id);
    if (!c || c.kind !== 'text') return;
    this.finishEditing();
    this.player.pause();
    if (this.player.time < c.timelineStart || this.player.time >= clipEnd(c)) this.player.seek(c.timelineStart);
    select(c.id);
    const before = doc.snapshot();
    const { width: W, height: H } = doc.settings;
    const L = layoutText(this.canvas.getContext('2d'), c, W, H);
    const st = c.style;
    const ta = el('textarea.vs-text-edit', { spellcheck: false, 'aria-label': t('Text') });
    ta.value = c.text;
    const place = () => {
      const b = this.boxOf(c);
      const L2 = layoutText(this.canvas.getContext('2d'), c, W, H);
      Object.assign(ta.style, {
        left: `${b.x}px`, top: `${b.y + L2.pad * this.k}px`, width: `${b.w}px`, height: `${Math.max(L2.lineH, L2.height) * this.k + 4}px`,
        font: `${st.italic ? 'italic ' : ''}${st.bold ? 700 : 400} ${L2.px * this.k}px/${L2.lineH * this.k}px ${FONTS[st.font] || FONTS.sans}`,
        color: st.look ? '#fff' : st.color, textAlign: st.align || 'center', transform: c.transform.rotation ? `rotate(${c.transform.rotation}deg)` : '',
        background: st.look ? 'rgba(20, 21, 25, .82)' : st.bg ? hexA(st.bg, 0.6) : 'transparent',
      });
    };
    void L;
    this.editing = { id, before, ta };
    this.player.skipId = id;
    this.overlay.replaceChildren(ta);
    place();
    ta.addEventListener('input', () => { c.text = ta.value; place(); this.player.render(); emit('clipedit', c.id); });
    ta.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); ta.blur(); }
      e.stopPropagation();
    });
    ta.addEventListener('blur', () => this.finishEditing());
    state.editingId = id;
    requestAnimationFrame(() => { ta.focus(); ta.select(); });
    this.player.render();
  }

  finishEditing() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    state.editingId = null;
    this.player.skipId = null;
    const c = this.doc?.clip(ed.id);
    if (c && c.text.trim() === '') this.doc.removeClip(c);
    this.doc?.commitFrom('Edit text', ed.before);
    this.overlay.replaceChildren();
    this.player.render();
    this.drawOverlay();
  }
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 'transparent';
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
