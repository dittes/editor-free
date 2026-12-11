// viewer.js
// The hex grid: a virtualised view that renders only the visible rows, with
// three synced columns (offset, hex bytes, decoded text), direct typing in
// either pane, mouse/touch/keyboard selection and a custom scrollbar that
// shows bookmarks, search hits, differences and edits.

import { state, emit, on, saveToolOpts } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { hex2, decodeCells, encodeText } from './ops.js';

const LEAD = 3;                 // bytes of context before a row (multi-byte text)

export class HexGrid {
  constructor(viewer, { secondary = false } = {}) {
    this.viewer = viewer;
    this.secondary = secondary;
    this.doc = null;
    this.top = 0;               // first visible row
    this.rows = [];
    this.raf = 0;
    this.wheelAcc = 0;

    this.root = el('div.hx', { tabindex: -1 });
    this.head = el('div.hx-head');
    this.body = el('div.hx-body');
    this.track = el('div.hx-track', el('canvas.hx-marks'), el('div.hx-thumb'));
    this.input = el('textarea.hx-input', { autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'aria-label': t('Hex editor input'), rows: 1 });
    this.label = el('div.hx-label');
    this.root.append(this.label, this.head, this.body, this.track, this.input);
    this.bind();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.body);
  }

  get opts() { return state.opts.view; }
  get bpr() { return this.doc?.bytesPerRow || 16; }
  get totalRows() { return this.doc ? Math.floor(this.doc.size / this.bpr) + 1 : 0; }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { this.layoutIfNeeded(); this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.top = 0;
    this.label.textContent = doc && this.viewer.compare ? doc.name : '';
    this.rebuild();
    if (doc) this.ensureVisible(doc.cursor, true);
  }

  // ─── Layout ─────────────────────────────────────────────────────────────────

  metrics() {
    const fs = this.opts.fontSize;
    const probe = el('span', { style: { font: `${fs}px var(--mono)`, position: 'absolute', visibility: 'hidden', whiteSpace: 'pre' } }, '0'.repeat(64));
    this.root.append(probe);
    const cw = probe.getBoundingClientRect().width / 64 || fs * 0.6;
    probe.remove();
    return { cw, rh: Math.round(fs * 1.62) };
  }

  offDigits() {
    const size = this.doc?.size || 0;
    return this.opts.offsetBase === 'dec' ? Math.max(8, String(size).length) : Math.max(8, size.toString(16).length);
  }

  rebuild() {
    const { cw, rh } = this.metrics();
    this.cw = cw; this.rh = rh;
    const s = this.root.style;
    s.setProperty('--cw', `${cw}px`);
    s.setProperty('--rh', `${rh}px`);
    s.setProperty('--fs', `${this.opts.fontSize}px`);
    s.setProperty('--off-ch', this.offDigits());
    this.root.classList.toggle('no-text', !this.opts.showText);
    this.builtFor = `${this.bpr}/${this.opts.group}/${this.offDigits()}/${this.opts.fontSize}/${this.opts.offsetBase}`;
    // Column header
    const n = this.bpr, g = this.opts.group;
    const head = [el('span.hx-off', this.opts.offsetBase === 'dec' ? t('Offset (d)') : t('Offset (h)'))];
    const hx = el('div.hx-hex');
    for (let i = 0; i < n; i++) hx.append(el(`span.b${i && i % g === 0 ? '.g' : ''}`, this.opts.offsetBase === 'dec' ? String(i).padStart(2, '0') : hex2(i, this.opts.upper)));
    head.push(hx, el('div.hx-txt', el('span.hx-txt-label', t('Decoded text'))));
    this.head.replaceChildren(...head);
    this.rows = [];
    this.body.replaceChildren();
    this.layout(true);
  }

  layoutIfNeeded() {
    const key = `${this.bpr}/${this.opts.group}/${this.offDigits()}/${this.opts.fontSize}/${this.opts.offsetBase}`;
    if (key !== this.builtFor) this.rebuild();
  }

  layout(force) {
    if (!this.doc) return;
    const h = this.body.clientHeight;
    const need = Math.max(1, Math.ceil(h / this.rh) + 1);
    if (!force && need === this.rows.length) { this.clampTop(); this.render(); return; }
    const n = this.bpr, g = this.opts.group;
    while (this.rows.length < need) {
      const off = el('span.hx-off');
      const hex = el('div.hx-hex'), txt = el('div.hx-txt');
      const b = [], c = [];
      for (let i = 0; i < n; i++) {
        const be = el(`span.b${i && i % g === 0 ? '.g' : ''}`); be.dataset.i = i; hex.append(be); b.push(be);
        const ce = el('span.c'); ce.dataset.i = i; txt.append(ce); c.push(ce);
      }
      const rowEl = el('div.hx-row', off, hex, txt);
      rowEl.dataset.r = this.rows.length;
      this.body.append(rowEl);
      this.rows.push({ el: rowEl, off, b, c, cls: new Array(n), ccls: new Array(n) });
    }
    while (this.rows.length > need) this.rows.pop().el.remove();
    this.visibleRows = Math.max(1, Math.floor(h / this.rh));
    this.clampTop();
    this.measureCells();
    this.render();
  }

  measureCells() {
    const r = this.rows[0];
    if (!r) return;
    const base = this.body.getBoundingClientRect().left;
    this.hexX = r.b.map(e => { const b = e.getBoundingClientRect(); return [b.left - base, b.right - base]; });
    this.txtX = r.c.map(e => { const b = e.getBoundingClientRect(); return [b.left - base, b.right - base]; });
  }

  clampTop() {
    const max = Math.max(0, this.totalRows - (this.visibleRows || 1));
    this.top = Math.max(0, Math.min(this.top, max));
  }

  // ─── Rendering ──────────────────────────────────────────────────────────────

  render() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  draw() {
    const doc = this.doc;
    if (!doc || !this.rows.length) return;
    const n = this.bpr, size = doc.size, upper = this.opts.upper;
    const start = this.top * n;
    const len = this.rows.length * n;
    const { bytes, mod, missing } = doc.peek(Math.max(0, start - LEAD), len + LEAD * 2);
    const shift = Math.min(LEAD, start);
    if (missing && !this.loading) {
      this.loading = true;
      doc.ensure(Math.max(0, start - LEAD), len + LEAD * 2).then(() => { this.loading = false; this.render(); }, () => { this.loading = false; });
    }
    const sel = doc.sel, cur = doc.cursor, active = this.isActive();
    const hits = rangesIn(doc.searchHits, start, start + len);
    const diffs = doc.diff ? rangesIn(doc.diff.ranges, start, start + len) : [];
    const marks = doc.bookmarks.filter(b => b.end > start && b.start < start + len);
    const dec = this.opts.offsetBase === 'dec', digits = this.offDigits();
    const enc = doc.encoding;
    const curRow = Math.floor(cur / n);
    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r];
      const rowStart = start + r * n;
      const inFile = rowStart <= size && (rowStart < size || rowStart === 0 || cur === size && Math.floor(size / n) === this.top + r);
      row.el.classList.toggle('empty', !inFile);
      row.el.classList.toggle('cur-row', this.top + r === curRow);
      row.off.textContent = inFile ? (dec ? String(rowStart).padStart(digits, '0') : formatHexOffset(rowStart, digits, upper)) : '';
      const avail = Math.max(0, Math.min(n, size - rowStart));
      const lead = shift + r * n;
      const cells = avail ? decodeCells(bytes, lead, avail, enc, rowStart) : [];
      for (let i = 0; i < n; i++) {
        const o = rowStart + i;
        const be = row.b[i], ce = row.c[i];
        let cls = i && i % this.opts.group === 0 ? 'b g' : 'b';
        let ccls = 'c';
        let txtB = '', txtC = '';
        if (i < avail) {
          const v = bytes[lead + i];
          txtB = missing ? '··' : hex2(v, upper);
          txtC = missing ? '·' : cells[i].ch;
          if (v === 0 && !missing) cls += ' x-z';
          if (mod[lead + i]) { cls += ' x-mod'; ccls += ' x-mod'; }
          if (cells[i]?.span > 1) ccls += ' x-wide';
        } else if (o !== size || !inFile) { be.className = cls + ' x-void'; if (be.textContent) be.textContent = ''; ce.className = 'c x-void'; if (ce.textContent) ce.textContent = ''; row.cls[i] = null; continue; }
        if (sel && o >= sel.start && o < sel.end) {
          cls += ' x-sel'; ccls += ' x-sel';
          if (o === sel.start || i === 0) { cls += ' x-sl'; ccls += ' x-sl'; }
          if (o === sel.end - 1 || i === n - 1) { cls += ' x-sr'; ccls += ' x-sr'; }
        }
        if (inRanges(hits, o)) { cls += ' x-hit'; ccls += ' x-hit'; }
        if (inRanges(diffs, o)) { cls += ' x-diff'; ccls += ' x-diff'; }
        let bm = null;
        for (const m of marks) if (o >= m.start && o < m.end) bm = m;
        if (o === cur) {
          const curCls = active ? (doc.pane === 'hex' ? ' x-cur' : ' x-cur2') : ' x-cur2';
          const curClsC = active ? (doc.pane === 'text' ? ' x-cur' : ' x-cur2') : ' x-cur2';
          cls += curCls + (doc.pane === 'hex' && active ? ` x-n${doc.nibble}` : '');
          ccls += curClsC;
          if (o === size) { cls += ' x-eof'; ccls += ' x-eof'; }
        }
        if (bm) { cls += ' x-bm'; ccls += ' x-bm'; }
        if (row.cls[i] !== cls) { be.className = cls; row.cls[i] = cls; }
        if (row.ccls[i] !== ccls) { ce.className = ccls; row.ccls[i] = ccls; }
        if (bm) { be.style.setProperty('--bm', bm.color); ce.style.setProperty('--bm', bm.color); }
        if (be.textContent !== txtB) be.textContent = txtB;
        if (ce.textContent !== txtC) ce.textContent = txtC;
      }
    }
    // Highlight the cursor's column in the header
    const col = cur % n;
    this.head.querySelectorAll('.hx-hex .b').forEach((b, i) => b.classList.toggle('on', i === col));
    this.drawScrollbar();
    this.placeInput();
  }

  /** Width in pixels the grid needs for n bytes per row. */
  widthFor(n) {
    const cw = this.cw || 8, g = this.opts.group;
    const groups = Math.ceil(n / g) - 1;
    return 10 + cw * this.offDigits() + 18 + n * cw * 3 + groups * cw * 0.8 + cw * 2.7 + (this.opts.showText ? n * cw : 0) + 14;
  }

  isActive() { return !this.viewer.compare || this.viewer.focusGrid === this; }

  drawScrollbar() {
    const total = this.totalRows, vis = this.visibleRows || 1;
    const th = this.track.clientHeight;
    const thumb = this.track.lastChild;
    const show = total > vis;
    this.track.classList.toggle('off', !show);
    if (!show) return;
    const h = Math.max(28, th * vis / total);
    const y = (th - h) * (this.top / Math.max(1, total - vis));
    thumb.style.height = `${h}px`;
    thumb.style.transform = `translateY(${y}px)`;
    this.drawMarks();
  }

  /** Overview marks on the scrollbar track (bookmarks, search hits, differences, edits). */
  drawMarks() {
    const doc = this.doc;
    const key = `${doc.size}/${doc.searchHits.length}/${doc.bookmarks.length}/${doc.undoStack.length}/${doc.redoStack.length}/${doc.diff?.ranges.length}/${this.track.clientHeight}`;
    if (key === this.marksKey) return;
    this.marksKey = key;
    const c = this.track.firstChild;
    const dpr = devicePixelRatio || 1;
    const w = this.track.clientWidth, h = this.track.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const size = Math.max(1, doc.size);
    const css = getComputedStyle(this.root);
    const mark = (ranges, color, x, mw) => {
      g.fillStyle = color;
      let last = -1;
      for (const r of ranges) {
        const y = Math.floor((r.start / size) * h);
        if (y === last) continue;
        last = y;
        g.fillRect(x, y, mw, Math.max(2, ((r.end - r.start) / size) * h));
      }
    };
    mark(doc.modifiedRanges, css.getPropertyValue('--hx-mod').trim() || '#e03131', 0, 3);
    if (doc.diff) mark(doc.diff.ranges, css.getPropertyValue('--hx-diff').trim() || '#f76707', w - 4, 4);
    mark(sample(doc.searchHits, 2000), css.getPropertyValue('--hx-hit').trim() || '#f5b400', 3, w - 6);
    for (const b of doc.bookmarks) mark([b], b.color, 0, w);
  }

  placeInput() {
    // Keep the hidden input next to the cursor so IME popups appear in the right place
    const doc = this.doc;
    const r = Math.floor(doc.cursor / this.bpr) - this.top;
    const i = doc.cursor % this.bpr;
    const xs = doc.pane === 'hex' ? this.hexX : this.txtX;
    if (!xs || r < 0 || r >= this.rows.length) return;
    this.input.style.transform = `translate(${xs[i]?.[0] || 0}px, ${this.body.offsetTop + 2 + r * this.rh}px)`;
  }

  // ─── Scrolling ──────────────────────────────────────────────────────────────

  scrollTo(row) {
    const old = this.top;
    this.top = row;
    this.clampTop();
    if (this.top !== old) { this.render(); this.viewer.synced(this); }
  }

  ensureVisible(off, center = false) {
    if (!this.doc) return;
    const row = Math.floor(off / this.bpr);
    const vis = this.visibleRows || 1;
    if (center && (row < this.top || row >= this.top + vis)) this.scrollTo(row - Math.floor(vis / 3));
    else if (row < this.top) this.scrollTo(row);
    else if (row >= this.top + vis) this.scrollTo(row - vis + 1);
  }

  // ─── Input ──────────────────────────────────────────────────────────────────

  bind() {
    // Wheel: smooth row scrolling; Ctrl/⌘+wheel zooms
    this.root.addEventListener('wheel', e => {
      if (!this.doc) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.viewer.zoomStep(e.deltaY < 0 ? 1 : -1); return; }
      const px = e.deltaMode === 1 ? e.deltaY * this.rh : e.deltaMode === 2 ? e.deltaY * this.body.clientHeight : e.deltaY;
      this.wheelAcc += px;
      const rows = Math.trunc(this.wheelAcc / this.rh);
      if (rows) { this.wheelAcc -= rows * this.rh; this.scrollTo(this.top + rows); }
    }, { passive: false });

    // Scrollbar
    const thumb = this.track.lastChild;
    this.track.addEventListener('pointerdown', e => {
      e.preventDefault();
      const tr = this.track.getBoundingClientRect();
      const total = this.totalRows, vis = this.visibleRows || 1;
      const th = tr.height, h = thumb.getBoundingClientRect().height;
      const rowAt = y => Math.round(((y - h / 2) / Math.max(1, th - h)) * (total - vis));
      if (e.target !== thumb) { this.scrollTo(rowAt(e.clientY - tr.top)); }
      const start = e.clientY, startTop = this.top, grab = e.target === thumb;
      this.track.setPointerCapture(e.pointerId);
      this.track.classList.add('drag');
      const mv = ev => {
        if (grab) this.scrollTo(Math.round(startTop + ((ev.clientY - start) / Math.max(1, th - h)) * (total - vis)));
        else this.scrollTo(rowAt(ev.clientY - tr.top));
      };
      const up = () => { this.track.removeEventListener('pointermove', mv); this.track.removeEventListener('pointerup', up); this.track.classList.remove('drag'); };
      this.track.addEventListener('pointermove', mv);
      this.track.addEventListener('pointerup', up);
    });

    // Pointer selection (mouse and pen); touch scrolls, long-press selects
    const pointers = new Map();
    let pinch = null;
    this.body.addEventListener('pointerdown', e => {
      if (!this.doc) return;
      if (e.button === 2) {
        const hit = this.hitTest(e.clientX, e.clientY);
        if (hit && !(this.doc.sel && hit.off >= this.doc.sel.start && hit.off < this.doc.sel.end)) this.setCursor(hit.off, null, { pane: hit.pane });
        return;
      }
      if (e.button !== 0) return;
      this.viewer.focus(this);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.pointerType === 'touch') return this.touchStart(e, pointers, p => (pinch = p));
      e.preventDefault();
      const hit = this.hitTest(e.clientX, e.clientY, true);
      if (!hit) return;
      const doc = this.doc;
      if (e.shiftKey) this.extendTo(hit.off, hit.pane);
      else {
        doc.pane = hit.pane;
        if (e.detail === 2) { this.selectWord(hit.off); }
        else this.setCursor(hit.off, null, { nibble: hit.nibble, pane: hit.pane });
      }
      this.focusInput();
      this.body.setPointerCapture(e.pointerId);
      let auto = 0, lastY = e.clientY, lastX = e.clientX;
      const drag = () => {
        const hit2 = this.hitTest(lastX, lastY, true);
        if (hit2) this.extendTo(hit2.off, doc.pane, true);
      };
      const mv = ev => {
        lastX = ev.clientX; lastY = ev.clientY;
        if (Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 3 && !doc.sel) return;
        drag();
        const r = this.body.getBoundingClientRect();
        cancelAnimationFrame(auto);
        const edge = lastY < r.top ? -1 : lastY > r.bottom ? 1 : 0;
        if (edge) {
          const step = () => { this.scrollTo(this.top + edge * Math.max(1, Math.round(Math.abs(edge > 0 ? lastY - r.bottom : r.top - lastY) / 12))); drag(); auto = requestAnimationFrame(step); };
          auto = requestAnimationFrame(step);
        }
      };
      const up = () => {
        cancelAnimationFrame(auto);
        pointers.delete(e.pointerId);
        this.body.removeEventListener('pointermove', mv);
        this.body.removeEventListener('pointerup', up);
        this.body.removeEventListener('pointercancel', up);
        emit('cursor');
      };
      this.body.addEventListener('pointermove', mv);
      this.body.addEventListener('pointerup', up);
      this.body.addEventListener('pointercancel', up);
    });

    this.body.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!this.doc) return;
      emit('ctxmenu', { x: e.clientX, y: e.clientY });
    });

    // Text and hex digits arrive through the hidden input (keyboard, IME, phones)
    this.input.addEventListener('beforeinput', e => {
      if (e.inputType === 'insertCompositionText') return;
      if (e.inputType?.startsWith('delete')) { e.preventDefault(); this.viewer.deleteKey(e.inputType === 'deleteContentBackward'); }
    });
    this.input.addEventListener('compositionend', () => this.flushInput());
    this.input.addEventListener('input', e => { if (!e.isComposing) this.flushInput(); });
    this.input.addEventListener('focus', () => this.root.classList.add('focused'));
    this.input.addEventListener('blur', () => this.root.classList.remove('focused'));
  }

  focusInput() {
    if (document.activeElement !== this.input) this.input.focus({ preventScroll: true });
  }

  flushInput() {
    const text = this.input.value;
    this.input.value = '';
    if (!text || !this.doc) return;
    this.viewer.typeText(text);
  }

  touchStart(e, pointers, setPinch) {
    // One finger scrolls (with momentum); a long press starts a selection; two fingers zoom
    const doc = this.doc;
    let lastY = e.clientY, vel = 0, lastT = performance.now(), acc = 0;
    let selecting = false, moved = false;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y), fs0 = this.opts.fontSize;
      const pmv = ev => {
        if (!pointers.has(ev.pointerId)) return;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        const [p, q] = [...pointers.values()];
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        this.viewer.setFontSize(Math.round(fs0 * d / d0));
      };
      const pup = ev => { pointers.delete(ev.pointerId); this.body.removeEventListener('pointermove', pmv); this.body.removeEventListener('pointerup', pup); this.body.removeEventListener('pointercancel', pup); };
      this.body.addEventListener('pointermove', pmv);
      this.body.addEventListener('pointerup', pup);
      this.body.addEventListener('pointercancel', pup);
      setPinch(true);
      return;
    }
    const hit0 = this.hitTest(e.clientX, e.clientY, true);
    const long = setTimeout(() => {
      if (moved || !hit0) return;
      selecting = true;
      doc.pane = hit0.pane;
      this.setCursor(hit0.off, { start: hit0.off, end: Math.min(doc.size, hit0.off + 1) }, { pane: hit0.pane, keepAnchor: true });
      doc.anchor = hit0.off;
      navigator.vibrate?.(10);
    }, 450);
    const mv = ev => {
      if (ev.pointerId !== e.pointerId || pointers.size > 1) { clearTimeout(long); return; }
      if (Math.abs(ev.clientY - e.clientY) > 6 || Math.abs(ev.clientX - e.clientX) > 6) { moved = true; clearTimeout(long); }
      if (selecting) {
        const hit = this.hitTest(ev.clientX, ev.clientY, true);
        if (hit) this.extendTo(hit.off, doc.pane, true);
        return;
      }
      const now = performance.now();
      const dy = lastY - ev.clientY;
      vel = dy / Math.max(1, now - lastT);
      lastY = ev.clientY; lastT = now;
      acc += dy;
      const rows = Math.trunc(acc / this.rh);
      if (rows) { acc -= rows * this.rh; this.scrollTo(this.top + rows); }
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      clearTimeout(long);
      pointers.delete(e.pointerId);
      this.body.removeEventListener('pointermove', mv);
      this.body.removeEventListener('pointerup', up);
      this.body.removeEventListener('pointercancel', up);
      if (!moved && !selecting && hit0) {
        doc.pane = hit0.pane;
        this.setCursor(hit0.off, null, { nibble: hit0.nibble, pane: hit0.pane });
        this.focusInput();
      } else if (!selecting && Math.abs(vel) > 0.3) {
        // Momentum
        let v = vel * 16, a2 = 0;
        const step = () => {
          v *= 0.95; a2 += v;
          const rows = Math.trunc(a2 / this.rh);
          if (rows) { a2 -= rows * this.rh; this.scrollTo(this.top + rows); }
          if (Math.abs(v) > 0.5 && !pointers.size) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
      emit('cursor');
    };
    this.body.addEventListener('pointermove', mv);
    this.body.addEventListener('pointerup', up);
    this.body.addEventListener('pointercancel', up);
  }

  /** Offset under a point. With clamp, points outside the grid snap to the nearest byte. */
  hitTest(x, y, clamp = false) {
    if (!this.hexX) return null;
    const r = this.body.getBoundingClientRect();
    const lx = x - r.left;
    let row = Math.floor((y - r.top) / this.rh);
    if (!clamp && (row < 0 || row >= this.rows.length)) return null;
    row = Math.max(0, Math.min(this.rows.length - 1, row));
    const doc = this.doc;
    const txtStart = this.txtX[0][0] - this.cw / 2;
    let pane = lx >= txtStart && this.opts.showText ? 'text' : 'hex';
    if (clamp && doc.pane && this.dragging) pane = doc.pane;
    const xs = pane === 'hex' ? this.hexX : this.txtX;
    let i = xs.findIndex(([a, b]) => lx >= a && lx < b);
    let nibble = 0;
    if (i < 0) {
      if (!clamp && lx < xs[0][0] - this.cw * 2) return null;
      i = lx < xs[0][0] ? 0 : xs.findIndex(([a]) => lx < a);
      if (i < 0) i = this.bpr - 1; else if (i > 0 && lx >= xs[0][0]) i -= 1;
    } else if (pane === 'hex') {
      const [a, b] = xs[i];
      nibble = lx - a > (b - a) / 2 + this.cw * 0.1 ? 1 : 0;
    }
    let off = (this.top + row) * this.bpr + i;
    off = Math.max(0, Math.min(off, doc.size));
    if (off === doc.size) nibble = 0;
    return { off, pane, nibble };
  }

  setCursor(off, sel = null, { nibble = 0, pane, keepAnchor = false } = {}) {
    const doc = this.doc;
    if (pane) doc.pane = pane;
    const anchor = doc.anchor;
    doc.setCursor(off, sel, nibble);
    if (keepAnchor) doc.anchor = anchor;
    this.ensureVisible(doc.cursor);
    this.render();
    this.viewer.synced(this, true);
    emit('cursor');
  }

  /** Extend the selection from the anchor to off (inclusive). */
  extendTo(off, pane, quiet = false) {
    const doc = this.doc;
    const a = doc.anchor;
    const start = Math.min(a, off), end = Math.min(doc.size, Math.max(a, off) + 1);
    doc.pane = pane || doc.pane;
    doc.cursor = Math.min(off, doc.size);
    doc.nibble = 0;
    doc.sel = end > start ? { start, end } : null;
    this.ensureVisible(doc.cursor);
    this.render();
    this.viewer.synced(this, true);
    if (!quiet) emit('cursor'); else emit('cursor-move');
  }

  selectWord(off) {
    // Double-click: select the run of printable characters (text) or the aligned 4-byte word (hex)
    const doc = this.doc;
    const { bytes } = doc.peek(Math.max(0, off - 256), 512);
    const base = Math.max(0, off - 256), i = off - base;
    const isText = b => b >= 0x20 && b < 0x7F;
    if (doc.pane === 'text' && isText(bytes[i])) {
      let a = i, b = i;
      while (a > 0 && isText(bytes[a - 1]) && bytes[a - 1] !== 0x20) a--;
      while (b + 1 < bytes.length && isText(bytes[b + 1]) && bytes[b + 1] !== 0x20) b++;
      doc.anchor = base + a;
      this.setCursor(base + b, { start: base + a, end: base + b + 1 }, { keepAnchor: true });
    } else {
      const g = this.opts.group, s = off - (off % g);
      doc.anchor = s;
      this.setCursor(Math.min(doc.size, s + g) - 1, { start: s, end: Math.min(doc.size, s + g) }, { keepAnchor: true });
    }
  }
}

// ─── Viewer: one grid, or two side by side when comparing ─────────────────────

export class Viewer {
  constructor(root) {
    this.root = root;
    this.main = new HexGrid(this);
    this.peer = null;
    this.compare = null;            // { a: HexDoc, b: HexDoc }
    this.focusGrid = this.main;
    root.append(this.main.root);
    this.mode = 'custom';
    on('viewopts', () => { for (const g of this.grids()) g.rebuild(); });
  }

  grids() { return this.peer ? [this.main, this.peer] : [this.main]; }
  get doc() { return this.focusGrid.doc; }
  get zoom() { return state.opts.view.fontSize / 13; }

  setDoc(doc) {
    this.endCompare(true);
    this.main.setDoc(doc);
    this.focusGrid = this.main;
  }

  startCompare(a, b) {
    this.compare = { a, b };
    if (!this.peer) { this.peer = new HexGrid(this, { secondary: true }); this.root.append(this.peer.root); }
    this.root.classList.add('comparing');
    // Pick the widest row that fits both panes side by side
    this.savedBpr = [a.bytesPerRow, b.bytesPerRow];
    const avail = this.root.clientWidth / 2;
    let n = a.bytesPerRow;
    while (n > 4 && this.main.widthFor(n) > avail) n = n > 16 ? 16 : n / 2;
    a.bytesPerRow = b.bytesPerRow = n;
    this.main.setDoc(a);
    this.peer.setDoc(b);
    this.focusGrid = this.main;
    this.main.render(); this.peer.render();
  }

  endCompare(quiet) {
    if (!this.peer) return;
    if (this.savedBpr && this.compare) { [this.compare.a.bytesPerRow, this.compare.b.bytesPerRow] = this.savedBpr; this.savedBpr = null; }
    this.peer.setDoc(null);
    this.peer.root.remove();
    this.peer = null;
    this.compare = null;
    this.root.classList.remove('comparing');
    this.main.label.textContent = '';
    if (!quiet) { this.main.rebuild(); emit('compare', null); }
  }

  focus(grid) {
    if (this.focusGrid === grid) return;
    this.focusGrid = grid;
    for (const g of this.grids()) g.render();
    emit('focusdoc', grid.doc);
  }

  /** Keep the other grid at the same position while comparing. */
  synced(from, cursorToo = false) {
    if (!this.peer) return;
    const other = from === this.main ? this.peer : this.main;
    if (!other.doc) return;
    if (other.top !== from.top) { other.top = from.top; other.clampTop(); }
    if (cursorToo) { other.doc.setCursor(Math.min(from.doc.cursor, other.doc.size), null); other.doc.pane = from.doc.pane; }
    other.render();
  }

  render() { for (const g of this.grids()) g.render(); }
  refocus() { this.focusGrid.focusInput(); }

  setCursor(off, sel, opts) { this.focusGrid.setCursor(off, sel, opts); }
  ensureVisible(off, center) { this.focusGrid.ensureVisible(off, center); }

  /** Select a range and scroll it into view. */
  reveal(start, end) {
    const g = this.focusGrid;
    const doc = g.doc;
    doc.anchor = start;
    g.ensureVisible(start, true);   // centre first, so setCursor's own minimal scroll has nothing left to do
    g.setCursor(start, end > start ? { start, end } : null, { keepAnchor: true });
    g.render();
  }

  setFontSize(fs) {
    fs = Math.max(8, Math.min(32, fs));
    if (fs === state.opts.view.fontSize) return;
    state.opts.view.fontSize = fs;
    saveToolOpts();
    for (const g of this.grids()) g.rebuild();
    emit('zoom');
  }
  zoomStep(dir) { this.setFontSize(state.opts.view.fontSize + dir * (state.opts.view.fontSize >= 16 ? 2 : 1)); }
  zoomTo(z) { this.setFontSize(Math.round(13 * z)); }
  applyFit() { for (const g of this.grids()) g.layout(); }

  // ─── Editing ────────────────────────────────────────────────────────────────

  /** Typed characters: hex digits in the hex pane, encoded text in the text pane. */
  typeText(text) {
    const doc = this.doc;
    if (!doc) return;
    if (doc.readOnly) { emit('status', t('This file is read-only while comparing.')); return; }
    if (doc.pane === 'hex') {
      for (const ch of text) {
        const d = parseInt(ch, 16);
        if (Number.isNaN(d) || !/[0-9a-f]/i.test(ch)) { emit('status', t('Type 0–9 or A–F in the hex column.')); continue; }
        this.typeNibble(d);
      }
    } else {
      const bytes = encodeText(text, doc.encoding);
      this.writeBytes(bytes, 'Typing');
    }
  }

  typeNibble(d) {
    const doc = this.doc, g = this.focusGrid;
    doc.change('Typing', () => {
      if (doc.sel) {
        const s = doc.sel.start;
        if (doc.mode === 'insert') doc.remove(s, doc.sel.end - s);
        doc.setCursor(s);
      }
      const off = doc.cursor;
      const size = doc.size;
      if (doc.nibble === 0) {
        if (doc.mode === 'insert' || off >= size) doc.insert(off, new Uint8Array([d << 4]));
        else { const b = doc.peek(off, 1).bytes[0]; doc.overwrite(off, new Uint8Array([(d << 4) | (b & 0x0F)])); }
        doc.nibble = 1;
      } else {
        const b = doc.peek(off, 1).bytes[0];
        doc.overwrite(off, new Uint8Array([(b & 0xF0) | d]));
        doc.cursor = off + 1; doc.nibble = 0;
      }
      doc.sel = null; doc.anchor = doc.cursor;
    }, { merge: 'type' });
    g.ensureVisible(doc.cursor);
    emit('cursor');
  }

  /** Overwrite or insert bytes at the cursor (or in place of the selection). */
  writeBytes(bytes, label = 'Paste') {
    const doc = this.doc;
    if (!doc || !bytes.length) return;
    doc.change(label, () => {
      let off = doc.cursor;
      if (doc.sel) {
        off = doc.sel.start;
        if (doc.mode === 'insert' || label === 'Paste') doc.splice(off, doc.sel.end - off, bytes);
        else doc.overwrite(off, bytes);
      } else if (doc.mode === 'insert') doc.insert(off, bytes);
      else doc.overwrite(off, bytes);
      doc.cursor = Math.min(doc.size, off + bytes.length); doc.nibble = 0; doc.sel = null; doc.anchor = doc.cursor;
    }, { merge: label === 'Typing' ? 'type' : null });
    this.focusGrid.ensureVisible(doc.cursor);
    emit('cursor');
  }

  deleteKey(backward) {
    const doc = this.doc;
    if (!doc || doc.readOnly) return;
    if (doc.sel) {
      const { start, end } = doc.sel;
      doc.change('Delete', () => { doc.remove(start, end - start); doc.setCursor(start); });
    } else if (backward) {
      if (doc.cursor === 0) return;
      const at = doc.nibble ? doc.cursor : doc.cursor - 1;
      doc.change('Delete', () => { doc.remove(at, 1); doc.setCursor(at); }, { merge: 'delete' });
    } else {
      if (doc.cursor >= doc.size) return;
      const at = doc.cursor;
      doc.change('Delete', () => { doc.remove(at, 1); doc.setCursor(at); }, { merge: 'delete' });
    }
    this.focusGrid.ensureVisible(doc.cursor);
    emit('cursor');
  }

  /** Keyboard navigation. Returns true when handled. */
  navigate(e, mod) {
    const doc = this.doc, g = this.focusGrid;
    if (!doc) return false;
    const n = doc.bytesPerRow, size = doc.size;
    let off = doc.cursor, nib = 0;
    const page = Math.max(1, (g.visibleRows || 1) - 1) * n;
    switch (e.key) {
      case 'ArrowLeft':
        if (doc.pane === 'hex' && !e.shiftKey && !doc.sel && doc.nibble === 1) { nib = 0; }
        else off -= 1;
        break;
      case 'ArrowRight':
        off += 1;
        break;
      case 'ArrowUp': off -= n; break;
      case 'ArrowDown': off += n; break;
      case 'PageUp': off -= page; g.scrollTo(g.top - (g.visibleRows - 1)); break;
      case 'PageDown': off += page; g.scrollTo(g.top + (g.visibleRows - 1)); break;
      case 'Home': off = mod ? 0 : off - (off % n); break;
      case 'End': off = mod ? size : Math.min(size, off - (off % n) + n - 1); break;
      default: return false;
    }
    e.preventDefault();
    if (off < 0) off = e.key === 'ArrowUp' || e.key === 'PageUp' ? off + Math.ceil(-off / n) * n : 0;
    if (off > size) off = e.key === 'ArrowDown' || e.key === 'PageDown' ? (size - off >= -n ? size : off - Math.ceil((off - size) / n) * n) : size;
    off = Math.max(0, Math.min(size, off));
    if (e.shiftKey) {
      // Extend: the selection covers anchor..cursor (the cursor byte included)
      if (!doc.sel) doc.anchor = doc.cursor;
      g.extendTo(Math.min(off, Math.max(0, size - 1)), doc.pane);
      doc.cursor = off;
      g.render();
      return true;
    }
    g.setCursor(off, null, { nibble: nib });
    return true;
  }

  togglePane() {
    const doc = this.doc;
    if (!doc || !state.opts.view.showText) return;
    doc.pane = doc.pane === 'hex' ? 'text' : 'hex';
    doc.nibble = 0;
    this.render();
    emit('cursor');
  }
}

function formatHexOffset(n, digits, upper) {
  const s = n.toString(16).padStart(digits, '0');
  return upper ? s.toUpperCase() : s;
}

/** Ranges overlapping [a, b) from a sorted list of {start, end}. */
function rangesIn(list, a, b) {
  if (!list?.length) return [];
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].end <= a) lo = m + 1; else hi = m; }
  const out = [];
  for (let i = lo; i < list.length && list[i].start < b; i++) out.push(list[i]);
  return out;
}
const inRanges = (list, o) => { for (const r of list) if (o >= r.start && o < r.end) return true; return false; };
function sample(list, max) {
  if (list.length <= max) return list;
  const step = list.length / max, out = [];
  for (let i = 0; i < list.length; i += step) out.push(list[Math.floor(i)]);
  return out;
}
