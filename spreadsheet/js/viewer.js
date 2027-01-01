// viewer.js
// The grid: a canvas that only draws the visible cells (so large sheets scroll
// smoothly), with a formula bar on top and sheet tabs below. Handles selection,
// keyboard navigation, in-cell editing (with clickable references while typing
// a formula and function suggestions), the fill handle, column/row resizing,
// frozen panes, auto-filter buttons, list/checkbox validation and the charts
// that float over the sheet.

import { state, emit, on } from './store.js';
import { el, showMenu, toast, isMac } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as formulaMod from './formula.js';
import { key, colName, addr, rangeAddr, parseRange, formulaRefs, FUNCTION_NAMES, SIGNATURES, MAX_ROWS, MAX_COLS, FErr, quoteSheet, valueText } from './formula.js';
import { DEFAULT_COL_W, DEFAULT_ROW_H, norm, sortCompare } from './doc.js';
import { render as formatRender } from './format.js';
import { LOC, toLocal, fromLocal, localFn, englishFn, localSignature, typing } from './locale.js';
import * as notes from './notes.js';
import { chartData, renderChart } from './charts.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif';
const REF_COLORS = ['#2563eb', '#dc2626', '#9333ea', '#d97706', '#0891b2', '#db2777', '#65a30d'];
const BASE_FONT_PX = 13;

class Axis {
  constructor(n, def, custom, hidden, z) {
    this.n = n; this.def = def * z;
    const p = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) p[i + 1] = p[i] + (hidden?.[i] ? 0 : (custom[i] ?? def) * z);
    this.p = p;
  }
  pos(i) { return i <= this.n ? this.p[i] : this.p[this.n] + (i - this.n) * this.def; }
  size(i) { return this.pos(i + 1) - this.pos(i); }
  at(x) {
    if (x < 0) return 0;
    if (x >= this.p[this.n]) return this.n + Math.floor((x - this.p[this.n]) / this.def);
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.p[m] <= x) lo = m; else hi = m - 1; }
    return lo;
  }
}

/** A sign of an Excel icon set: an arrow from down (red) to up (green), or a light. */
function drawIcon(g, x, y, r, { at, arrow, gray }) {
  g.save();
  g.translate(x, y);
  g.fillStyle = gray ? '#64748b' : mix2(at);
  g.beginPath();
  if (arrow) {
    g.rotate((1 - at) * Math.PI);                     // up, sideways, down
    for (const [px, py] of [[0, r], [r, 0], [r * 0.4, 0], [r * 0.4, -r], [-r * 0.4, -r], [-r * 0.4, 0], [-r, 0]]) g.lineTo(px, -py);
    g.closePath();
  } else g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
const mix2 = at => (at < 0.34 ? '#dc2626' : at < 0.67 ? '#eab308' : '#16a34a');

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1;
    this.editing = null;      // {r, c, mode: 'enter'|'edit', sheetId, original}
    this.extraRows = 0; this.extraCols = 0;
    this.selChart = null;
    this.dpr = devicePixelRatio || 1;
    this.formulaMod = formulaMod;
    this.mobile = () => document.body.classList.contains('mobile');
    this.build();
    on('layout', () => this.resize());
    addEventListener('resize', () => this.resize());
    new ResizeObserver(() => this.resize()).observe(this.body);
  }

  // ─── DOM ───────────────────────────────────────────────────────────────────

  build() {
    this.nameBox = el('input.fb-name', { type: 'text', spellcheck: false, 'aria-label': t('Name box'), 'data-tip': 'Cell address or range name' });
    this.fbInput = el('textarea.fb-input', { rows: 1, spellcheck: false, 'aria-label': t('Formula bar'), wrap: 'off' });
    this.fbCancel = el('button.icon-btn.sm.fb-btn', { 'data-tip': 'Cancel', html: icon('close', 15), onclick: () => this.cancelEdit() });
    this.fbOk = el('button.icon-btn.sm.fb-btn', { 'data-tip': 'Enter', html: icon('check', 15), onclick: () => this.commitEdit(0, 0) });
    this.fxBtn = el('button.icon-btn.sm.fb-fx', { 'data-tip': 'Insert function', html: icon('fx', 17), onclick: () => emit('insert-function') });
    this.fbExpand = el('button.icon-btn.sm.fb-btn', { 'data-tip': 'Expand formula bar', html: icon('chevronDown', 14), onclick: () => { this.fbar.classList.toggle('tall'); this.fbExpand.innerHTML = icon(this.fbar.classList.contains('tall') ? 'chevronUp' : 'chevronDown', 14); } });
    this.fbar = el('div.fbar', this.nameBox, el('div.fb-sep'), this.fbCancel, this.fbOk, this.fxBtn, this.fbInput, this.fbExpand);

    this.spacer = el('div.sv-spacer');
    this.scroller = el('div.sv-scroll', { tabindex: -1 }, this.spacer);
    this.canvas = el('canvas.sv-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.editor = el('textarea.sv-editor', { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': t('Cell editor'), wrap: 'off' });
    this.suggest = el('div.sv-suggest', { hidden: true });
    this.hint = el('div.sv-hint', { hidden: true });
    this.chartLayer = el('div.sv-charts');
    this.overlay = el('div.sv-overlay', this.chartLayer, this.editor, this.suggest, this.hint);
    this.body = el('div.sv-body', this.scroller, this.canvas, this.overlay);
    this.tabs = el('div.sb-tabs', { role: 'tablist' });
    this.sheetbar = el('div.sheetbar',
      el('button.icon-btn.sm', { 'data-tip': 'Add sheet', html: icon('plus', 16), onclick: () => emit('sheet-add') }),
      el('button.icon-btn.sm', { 'data-tip': 'All sheets', 'data-menu-trigger': '', html: icon('menu', 16), onclick: e => this.sheetListMenu(e.currentTarget) }),
      this.tabs);
    this.empty = el('div.sv-empty');
    this.root.replaceChildren(this.fbar, this.body, this.sheetbar);

    this.scroller.addEventListener('scroll', () => { this.maybeGrow(); this.requestRender(); this.positionEditor(); });
    this.scroller.addEventListener('pointerdown', e => this.onPointerDown(e));
    this.scroller.addEventListener('pointermove', e => this.onHover(e));
    this.scroller.addEventListener('dblclick', e => this.onDblClick(e));
    this.scroller.addEventListener('contextmenu', e => this.onContextMenu(e));
    this.scroller.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomTo(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
    this.initTouchZoom();

    this.editor.addEventListener('keydown', e => this.onKey(e));
    this.editor.addEventListener('input', () => this.onEditorInput());
    // The browser's own undo would replay old text in the hidden editor; the workbook has its own undo.
    this.editor.addEventListener('beforeinput', e => { if (!this.editing && (e.inputType === 'historyUndo' || e.inputType === 'historyRedo')) e.preventDefault(); });
    this.editor.addEventListener('compositionstart', () => { if (!this.editing) this.startEdit('enter', '', { keep: true }); });
    this.editor.addEventListener('copy', e => this.onCopy(e, false));
    this.editor.addEventListener('cut', e => this.onCopy(e, true));
    this.editor.addEventListener('paste', e => this.onPaste(e));
    this.editor.addEventListener('blur', () => setTimeout(() => this.hideSuggest(), 150));

    this.fbInput.addEventListener('focus', () => { if (!this.doc) return; if (!this.editing && this.lockedAt()) { this.focusGrid(); return; } if (!this.editing) this.startEdit('edit', this.doc.editText(this.doc.activeCell.r, this.doc.activeCell.c), { fromBar: true }); });
    this.fbInput.addEventListener('input', () => { if (!this.editing) return; this.editor.value = this.fbInput.value; this.afterTextChange(); });
    this.fbInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); this.commitEdit(e.shiftKey ? -1 : 1, 0); this.focusGrid(); }
      else if (e.key === 'Tab') { e.preventDefault(); this.commitEdit(0, e.shiftKey ? -1 : 1); this.focusGrid(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.cancelEdit(); this.focusGrid(); }
      else if (e.key === 'Enter' && e.altKey) { e.preventDefault(); insertAtCaret(this.fbInput, '\n'); this.editor.value = this.fbInput.value; }
    });
    this.fbInput.addEventListener('click', () => this.afterTextChange());
    this.nameBox.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.gotoName(this.nameBox.value); this.focusGrid(); }
      if (e.key === 'Escape') { e.preventDefault(); this.updateNameBox(); this.focusGrid(); }
    });
    this.nameBox.addEventListener('focus', () => this.nameBox.select());
  }

  setDoc(doc) {
    if (this.editing) this.cancelEdit();
    this.doc?.removeEventListener('change', this.onDocChange);
    this.doc = doc;
    this.selChart = null;
    this.chartCache = new Map();
    this.root.classList.toggle('empty', !doc);
    if (!doc) { this.chartLayer.replaceChildren(); this.tabs.replaceChildren(); return; }
    this.onDocChange = e => {
      if (e.detail?.undo || e.detail?.redo || e.detail?.structural) this.chartCache.clear();
      this.axesKey = null;
      this.renderTabs();
      this.requestRender();
      this.renderCharts(true);
      this.updateFormulaBar();
      emit('selection');
    };
    doc.addEventListener('change', this.onDocChange);
    this.restoreView();
    this.renderTabs();
    this.resize();
    this.updateFormulaBar();
    emit('selection');
  }

  get sheet() { return this.doc?.sheet; }

  // ─── Geometry ──────────────────────────────────────────────────────────────

  get headW() { return Math.round((this.rowsN >= 9999 ? 54 : 46) * Math.min(1.4, Math.max(0.8, this.zoom))); }
  get headH() { return Math.round(24 * Math.min(1.3, Math.max(0.85, this.zoom))); }

  axes() {
    const s = this.sheet;
    const used = this.doc.usedRange(s);
    const rowsN = Math.min(MAX_ROWS, Math.max(200, used.r2 + 60, s.frozen.rows + 50) + this.extraRows);
    const colsN = Math.min(MAX_COLS, Math.max(26, used.c2 + 12, s.frozen.cols + 12) + this.extraCols);
    const k = `${this.doc.id}|${s.id}|${this.doc.version}|${rowsN}|${colsN}|${this.zoom}|${JSON.stringify(s.colWidths)}|${JSON.stringify(s.rowHeights)}|${JSON.stringify(s.hiddenRows)}|${JSON.stringify(s.hiddenCols)}|${s._filtered ? Object.keys(s._filtered).join(',') : ''}`;
    if (k !== this.axesKey) {
      this.axesKey = k;
      this.rowsN = rowsN; this.colsN = colsN;
      this.cols = new Axis(colsN, DEFAULT_COL_W, s.colWidths, s.hiddenCols, this.zoom);
      this.rows = new Axis(rowsN, DEFAULT_ROW_H, s.rowHeights, { ...s.hiddenRows, ...(s._filtered || {}) }, this.zoom);
      this.spacer.style.width = `${this.headW + this.cols.pos(colsN)}px`;
      this.spacer.style.height = `${this.headH + this.rows.pos(rowsN)}px`;
    }
    return { cols: this.cols, rows: this.rows };
  }

  maybeGrow() {
    if (!this.doc) return;
    const sc = this.scroller;
    if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 400 && this.rowsN < MAX_ROWS) { this.extraRows += 500; this.axesKey = null; }
    if (sc.scrollLeft + sc.clientWidth > sc.scrollWidth - 300 && this.colsN < MAX_COLS) { this.extraCols += 20; this.axesKey = null; }
  }

  frozenSize() {
    const s = this.sheet;
    return { fr: s.frozen.rows || 0, fc: s.frozen.cols || 0, fw: this.cols.pos(s.frozen.cols || 0), fh: this.rows.pos(s.frozen.rows || 0) };
  }

  /** Screen rectangle (relative to the grid body) of a cell, or of a merged block. */
  cellRect(r, c, { merged = true } = {}) {
    this.axes();
    let r1 = r, c1 = c, r2 = r, c2 = c;
    if (merged) { const m = this.doc.mergeAt(r, c); if (m) ({ r1, c1, r2, c2 } = m); }
    const x1 = this.screenX(c1), x2 = this.screenX(c2 + 1), y1 = this.screenY(r1), y2 = this.screenY(r2 + 1);
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  screenX(c) { const { fc, fw } = this.frozenSize(); return c < fc || (c === fc && fc) ? this.headW + this.cols.pos(c) : this.headW + fw + this.cols.pos(c) - this.cols.pos(fc) - this.scroller.scrollLeft; }
  screenY(r) { const { fr, fh } = this.frozenSize(); return r < fr || (r === fr && fr) ? this.headH + this.rows.pos(r) : this.headH + fh + this.rows.pos(r) - this.rows.pos(fr) - this.scroller.scrollTop; }

  /** Which cell (or header) is under a point relative to the grid body. */
  hit(X, Y) {
    this.axes();
    const { fr, fc, fw, fh } = this.frozenSize();
    const hw = this.headW, hh = this.headH;
    const col = X < hw ? -1 : X < hw + fw ? this.cols.at(X - hw) : this.cols.at(X - hw - fw + this.cols.pos(fc) + this.scroller.scrollLeft);
    const row = Y < hh ? -1 : Y < hh + fh ? this.rows.at(Y - hh) : this.rows.at(Y - hh - fh + this.rows.pos(fr) + this.scroller.scrollTop);
    return { r: Math.min(row, MAX_ROWS - 1), c: Math.min(col, MAX_COLS - 1) };
  }

  localXY(e) { const b = this.body.getBoundingClientRect(); return { X: e.clientX - b.left, Y: e.clientY - b.top }; }

  // ─── Rendering ─────────────────────────────────────────────────────────────

  resize() {
    if (!this.doc) return;
    const w = this.scroller.clientWidth, h = this.scroller.clientHeight;
    this.dpr = devicePixelRatio || 1;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.overlay.style.width = `${w}px`;
    this.overlay.style.height = `${h}px`;
    this.render();
  }

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }

  render() {
    if (!this.doc) return;
    this.axes();
    const g = this.ctx, dpr = this.dpr;
    const W = this.canvas.width / dpr, H = this.canvas.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = document.documentElement.dataset.theme === 'dark';
    this.colors = {
      bg: '#ffffff', grid: '#e2e3e8', text: '#1c1c21',
      head: dark ? '#26262b' : '#f4f4f6', headText: dark ? '#a6a6b2' : '#5d5d68', headLine: dark ? '#3a3a43' : '#d9d9df',
      headSel: dark ? 'rgba(34,197,94,.22)' : 'rgba(22,163,74,.14)', headSelText: dark ? '#86efac' : '#15803d',
      accent: '#16a34a', sel: 'rgba(22,163,74,.10)', frozen: dark ? '#4a4a55' : '#b8b8c2',
    };
    g.fillStyle = this.colors.bg;
    g.fillRect(0, 0, W, H);
    const s = this.sheet;
    const { fr, fc, fw, fh } = this.frozenSize();
    const hw = this.headW, hh = this.headH;
    const sx = this.scroller.scrollLeft, sy = this.scroller.scrollTop;
    this.cfPrep = this.prepareCF(s);
    // Four panes: frozen corner, frozen rows, frozen columns, the scrolling body
    const visCols = (fromC, x0, x1, scroll) => {
      const out = [];
      const c0 = scroll ? this.cols.at(this.cols.pos(fc) + sx) : 0;
      for (let c = scroll ? Math.max(fc, c0) : fromC; c < this.colsN + 50; c++) {
        if (!scroll && c >= fc) break;
        const x = scroll ? hw + fw + this.cols.pos(c) - this.cols.pos(fc) - sx : hw + this.cols.pos(c);
        if (x > x1) break;
        const w = this.cols.size(c);
        if (x + w >= x0) out.push({ c, x, w });
      }
      return out;
    };
    const visRows = (y0, y1, scroll) => {
      const out = [];
      const r0 = scroll ? this.rows.at(this.rows.pos(fr) + sy) : 0;
      for (let r = scroll ? Math.max(fr, r0) : 0; r < this.rowsN + 200; r++) {
        if (!scroll && r >= fr) break;
        const y = scroll ? hh + fh + this.rows.pos(r) - this.rows.pos(fr) - sy : hh + this.rows.pos(r);
        if (y > y1) break;
        const h = this.rows.size(r);
        if (y + h >= y0) out.push({ r, y, h });
      }
      return out;
    };
    const colsF = visCols(0, hw, hw + fw, false), colsS = visCols(fc, hw + fw, W, true);
    const rowsF = visRows(hh, hh + fh, false), rowsS = visRows(hh + fh, H, true);
    const panes = [
      [rowsS, colsS, hw + fw, hh + fh, W, H],
      [rowsS, colsF, hw, hh + fh, hw + fw, H],
      [rowsF, colsS, hw + fw, hh, W, hh + fh],
      [rowsF, colsF, hw, hh, hw + fw, hh + fh],
    ];
    for (const [rows, cols, x0, y0, x1, y1] of panes) {
      if (!rows.length || !cols.length || x1 <= x0 || y1 <= y0) continue;
      g.save();
      g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
      this.drawCells(g, rows, cols, s);
      this.drawSelection(g, rows, cols);
      g.restore();
    }
    this.drawHeaders(g, W, H, [...colsF, ...colsS], [...rowsF, ...rowsS]);
    if (fr || fc) {
      g.strokeStyle = this.colors.frozen; g.lineWidth = 1.5;
      g.beginPath();
      if (fr) { g.moveTo(0, hh + fh + 0.5); g.lineTo(W, hh + fh + 0.5); }
      if (fc) { g.moveTo(hw + fw + 0.5, 0); g.lineTo(hw + fw + 0.5, H); }
      g.stroke();
    }
    this.vis = { colsF, colsS, rowsF, rowsS };
    notes.reposition(this);
    this.renderCharts(false);
    this.positionEditor();
  }

  drawCells(g, rows, cols, s) {
    const doc = this.doc, c = this.colors, z = this.zoom;
    const showGrid = s.showGrid !== false && state.opts.view.gridlines;
    const merges = s.merges.filter(m => m.r1 <= rows.at(-1).r && m.r2 >= rows[0].r && m.c1 <= cols.at(-1).c && m.c2 >= cols[0].c);
    const inMerge = (r, cc) => merges.find(m => r >= m.r1 && r <= m.r2 && cc >= m.c1 && cc <= m.c2);
    const x0 = cols[0].x, x1 = cols.at(-1).x + cols.at(-1).w, y0 = rows[0].y, y1 = rows.at(-1).y + rows.at(-1).h;
    // Grid lines
    if (showGrid) {
      g.strokeStyle = c.grid; g.lineWidth = 1;
      g.beginPath();
      for (const { x, w } of cols) { if (w) { g.moveTo(Math.round(x + w) - 0.5, y0); g.lineTo(Math.round(x + w) - 0.5, y1); } }
      for (const { y, h } of rows) { if (h) { g.moveTo(x0, Math.round(y + h) - 0.5); g.lineTo(x1, Math.round(y + h) - 0.5); } }
      g.stroke();
    }
    const cfFor = (r, cc, cell) => this.cfStyle(r, cc, cell);
    const texts = [], marks = [];
    // Fills (and overflow bookkeeping)
    for (const { r, y, h } of rows) {
      if (!h) continue;
      for (const { c: cc, x, w } of cols) {
        if (!w || inMerge(r, cc)) continue;
        const cell = s.cells.get(key(r, cc));
        const cf = cell || this.cfPrep.length ? cfFor(r, cc, cell) : null;
        const fill = cf?.fill || cell?.style?.fill;
        if (fill) { g.fillStyle = fill; g.fillRect(Math.round(x) - 1, Math.round(y) - 1, Math.round(x + w) - Math.round(x) + 0.5, Math.round(y + h) - Math.round(y) + 0.5); }
        if (cf?.bar) { g.fillStyle = cf.bar.color; g.globalAlpha = 0.35; g.fillRect(x + 2, y + 3, Math.max(0, (w - 4) * cf.bar.frac), h - 6); g.globalAlpha = 1; }
        if (cf?.icon) drawIcon(g, x + 11 * this.zoom, y + h / 2, 5 * this.zoom, cf.icon);
        if (cell && !cf?.icon?.only && (cell.raw != null || cell.formula != null)) texts.push({ r, cc, x, y, w, h, cell, cf });
        if (cell?.note) marks.push([x + w, y]);
      }
    }
    // Merged blocks: background covers inner grid lines
    for (const m of merges) {
      const rc = this.cellRect(m.r1, m.c1);
      const cell = s.cells.get(key(m.r1, m.c1));
      const cf = cfFor(m.r1, m.c1, cell);
      g.fillStyle = cf?.fill || cell?.style?.fill || c.bg;
      g.fillRect(rc.x - 0.5, rc.y - 0.5, rc.w - 0.5, rc.h - 0.5);
      if (cell && (cell.raw != null || cell.formula != null)) texts.push({ r: m.r1, cc: m.c1, x: rc.x, y: rc.y, w: rc.w, h: rc.h, cell, cf, merged: true });
      if (cell?.note) marks.push([rc.x + rc.w, rc.y]);
    }
    // Text that starts left of the view but overflows into it
    const firstC = cols[0].c;
    if (firstC > 0) {
      for (const { r, y, h } of rows) {
        for (let cc = firstC - 1; cc >= Math.max(0, firstC - 12); cc--) {
          const cell = s.cells.get(key(r, cc));
          if (!cell) continue;
          if ((cell.raw != null || cell.formula != null) && typeof cell.value === 'string' && !cell.style?.wrap && (cell.style?.align || 'left') === 'left' && !inMerge(r, cc)) {
            const x = this.screenX(cc);
            texts.push({ r, cc, x, y, w: this.cols.size(cc), h, cell, cf: cfFor(r, cc, cell) });
          }
          break;
        }
      }
    }
    // Borders
    for (const { r, y, h } of rows) for (const { c: cc, x, w } of cols) {
      const cell = s.cells.get(key(r, cc));
      const b = cell?.style?.border;
      if (!b) continue;
      const m = inMerge(r, cc);
      const rc = m ? this.cellRect(r, cc) : { x, y, w, h };
      if (m && (m.r1 !== r || m.c1 !== cc)) continue;
      const line = (bd, ax, ay, bx, by) => { if (!bd) return; g.strokeStyle = bd.c || '#000'; g.lineWidth = (bd.w || 1) * Math.max(1, z * 0.9); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); };
      const X1 = Math.round(rc.x) - 0.5, Y1 = Math.round(rc.y) - 0.5, X2 = Math.round(rc.x + rc.w) - 0.5, Y2 = Math.round(rc.y + rc.h) - 0.5;
      line(b.t, X1, Y1, X2, Y1); line(b.b, X1, Y2, X2, Y2); line(b.l, X1, Y1, X1, Y2); line(b.r, X2, Y1, X2, Y2);
    }
    // Text
    const showF = state.opts.view.formulas;
    const vmap = new Map(s.validations.flatMap(v => [v]).map(v => [v.id, v]));
    void vmap;
    for (const t of texts) this.drawText(g, t, s, showF, inMerge);
    // Cells with a note have a small corner
    g.fillStyle = '#f59e0b';
    for (const [x, y] of marks) { const k = 7 * Math.min(1.4, z); g.beginPath(); g.moveTo(x - k - 1, y); g.lineTo(x - 1, y); g.lineTo(x - 1, y + k); g.fill(); }
  }

  drawText(g, { r, cc, x, y, w, h, cell, cf, merged }, s, showF, inMerge) {
    const st = cell.style || {};
    const z = this.zoom;
    const val = this.validationAt(r, cc);
    if (val?.type === 'checkbox') {
      const sz = Math.min(15 * z, h - 6), bx = x + (w - sz) / 2, by = y + (h - sz) / 2;
      const on = cell.value === true || String(cell.value).toUpperCase() === 'TRUE';
      g.lineWidth = 1.4; g.strokeStyle = on ? '#16a34a' : '#8b8b96'; g.fillStyle = on ? '#16a34a' : '#ffffff';
      roundRect(g, bx, by, sz, sz, 3 * z); g.fill(); g.stroke();
      if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2 * z; g.beginPath(); g.moveTo(bx + sz * 0.25, by + sz * 0.52); g.lineTo(bx + sz * 0.43, by + sz * 0.7); g.lineTo(bx + sz * 0.76, by + sz * 0.32); g.stroke(); }
      return;
    }
    let text, color;
    if (showF && cell.formula != null) { text = `=${toLocal(cell.formula)}`; }
    else { const d = formatRender(cell.value, cell.fmt); text = d.text; color = d.color; }
    if (text === '' || text == null) return;
    const px = (st.size ? st.size * 4 / 3 : BASE_FONT_PX) * z;
    g.font = `${st.i ? 'italic ' : ''}${cf?.b || st.b ? '600 ' : ''}${px}px ${FONT}`;
    g.fillStyle = color || cf?.color || st.color || (linkOf(cell) ? '#1d4ed8' : null) || (cell.value instanceof FErr ? '#b42318' : this.colors.text);
    const isNum = typeof cell.value === 'number' && !(showF && cell.formula != null);
    const isBoolErr = typeof cell.value === 'boolean' || cell.value instanceof FErr;
    const align = st.align || (isNum ? 'right' : isBoolErr ? 'center' : 'left');
    const pad = 4 * z;
    let lines;
    if (st.wrap) lines = wrapLines(g, text, w - pad * 2);
    else lines = String(text).split('\n').slice(0, 1);
    let clipX = x, clipW = w;
    if (!st.wrap && !merged && lines.length === 1) {
      const tw = g.measureText(lines[0]).width;
      if (tw > w - pad * 2) {
        if (isNum) { const hashW = g.measureText('#').width; lines = ['#'.repeat(Math.max(1, Math.floor((w - pad * 2) / hashW)))]; }
        else if (align === 'left') {
          // Overflow into empty neighbours on the right
          let ext = w, k = cc + 1;
          while (ext - pad * 2 < tw && k < cc + 30) {
            const n = s.cells.get(key(r, k));
            if ((n && (n.raw != null || n.formula != null)) || inMerge(r, k)) break;
            ext += this.cols.size(k); k++;
          }
          clipW = ext;
        } else if (align === 'right') {
          let ext = w, k = cc - 1;
          while (ext - pad * 2 < tw && k >= 0 && k > cc - 30) {
            const n = s.cells.get(key(r, k));
            if ((n && (n.raw != null || n.formula != null)) || inMerge(r, k)) break;
            ext += this.cols.size(k); k--;
          }
          clipX = x + w - ext; clipW = ext;
        }
      }
    }
    if (val?.type === 'list' && r === this.doc.activeCell.r && cc === this.doc.activeCell.c) clipW -= 16 * z;
    g.save();
    g.beginPath(); g.rect(clipX, y, clipW - 1, h - 1); g.clip();
    const lh = px * 1.25;
    const blockH = lines.length * lh;
    const va = st.valign || 'bottom';
    let ty = va === 'top' ? y + pad + px * 0.85 : va === 'middle' ? y + (h - blockH) / 2 + px * 0.92 : y + h - pad - (lines.length - 1) * lh - px * 0.2;
    g.textBaseline = 'alphabetic';
    for (const line of lines) {
      const tw = g.measureText(line).width;
      const tx = align === 'right' ? x + w - pad - tw : align === 'center' ? x + (w - tw) / 2 : x + pad + (st.indent || 0) * 10 * z;
      g.fillText(line, tx, ty);
      if (st.u || st.s || linkOf(cell)) {
        g.fillRect(tx, !st.s || st.u ? ty + px * 0.12 : ty - px * 0.3, tw, Math.max(1, px * 0.07));
      }
      ty += lh;
    }
    g.restore();
  }

  drawSelection(g, rows, cols) {
    const doc = this.doc, sel = doc.selection, a = doc.activeCell;
    const c = this.colors;
    // Formula references while editing
    if (this.editRefs?.length) {
      this.editRefs.forEach((ref, i) => {
        if (ref.sheet && ref.sheet.toLowerCase() !== this.sheet.name.toLowerCase()) return;
        const r2 = Math.min(ref.r2, this.rowsN), c2 = Math.min(ref.c2, this.colsN);
        const x1 = this.screenX(ref.c1), y1 = this.screenY(ref.r1), x2 = this.screenX(c2 + 1), y2 = this.screenY(r2 + 1);
        const col = REF_COLORS[i % REF_COLORS.length];
        g.fillStyle = `${col}14`; g.fillRect(x1, y1, x2 - x1, y2 - y1);
        g.strokeStyle = col; g.lineWidth = 1.5; g.setLineDash([]); g.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
      });
    }
    if (this.editing && this.editing.sheetId !== this.sheet.id) return;
    const r2 = Math.min(sel.r2, this.rowsN + 200), c2 = Math.min(sel.c2, this.colsN + 50);
    const x1 = this.screenX(sel.c1), y1 = this.screenY(sel.r1), x2 = this.screenX(c2 + 1), y2 = this.screenY(r2 + 1);
    const multi = sel.r1 !== sel.r2 || sel.c1 !== sel.c2;
    const ar = this.cellRect(a.r, a.c);
    if (multi) {
      g.fillStyle = c.sel;
      g.beginPath(); g.rect(x1, y1, x2 - x1, y2 - y1); g.rect(ar.x + ar.w, ar.y, -ar.w, ar.h); g.fill('evenodd');
    }
    // Copy marquee
    const cb = state.clipboard;
    if (cb && cb.docId === doc.id && cb.sheetId === this.sheet.id) {
      const rg = cb.range;
      const X1 = this.screenX(rg.c1), Y1 = this.screenY(rg.r1), X2 = this.screenX(rg.c2 + 1), Y2 = this.screenY(rg.r2 + 1);
      g.strokeStyle = c.accent; g.lineWidth = 1.5; g.setLineDash([5, 3]); g.strokeRect(X1 + 1, Y1 + 1, X2 - X1 - 2, Y2 - Y1 - 2); g.setLineDash([]);
    }
    if (this.fillDrag) {
      const f = this.fillDrag.dest;
      const X1 = this.screenX(f.c1), Y1 = this.screenY(f.r1), X2 = this.screenX(f.c2 + 1), Y2 = this.screenY(f.r2 + 1);
      g.strokeStyle = '#6b7280'; g.lineWidth = 1; g.setLineDash([4, 3]); g.strokeRect(X1 + 0.5, Y1 + 0.5, X2 - X1 - 1, Y2 - Y1 - 1); g.setLineDash([]);
    }
    g.strokeStyle = c.accent;
    g.lineWidth = 2;
    g.strokeRect(Math.round(x1) - 0.5, Math.round(y1) - 0.5, Math.round(x2 - x1), Math.round(y2 - y1));
    if (multi) { g.lineWidth = 1; g.strokeRect(Math.round(ar.x) + 0.5, Math.round(ar.y) + 0.5, ar.w - 2, ar.h - 2); }
    // Fill handle
    if (!this.editing && !this.mobile()) {
      g.fillStyle = c.accent;
      const hs = 7;
      g.fillRect(Math.round(x2) - hs / 2 - 0.5, Math.round(y2) - hs / 2 - 0.5, hs, hs);
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(Math.round(x2) - hs / 2 - 1, Math.round(y2) - hs / 2 - 1, hs + 1, hs + 1);
    }
    // List validation arrow
    const v = this.validationAt(a.r, a.c);
    if (v?.type === 'list' && !this.editing) {
      const bx = ar.x + ar.w - 17 * this.zoom, by = ar.y + 2, bw = 15 * this.zoom, bh = ar.h - 5;
      g.fillStyle = '#f1f5f2'; g.strokeStyle = '#c7ccd1'; g.lineWidth = 1;
      roundRect(g, bx, by, bw, bh, 3); g.fill(); g.stroke();
      g.fillStyle = '#4b5563';
      const cx = bx + bw / 2, cy = by + bh / 2;
      g.beginPath(); g.moveTo(cx - 3.5, cy - 1.5); g.lineTo(cx + 3.5, cy - 1.5); g.lineTo(cx, cy + 2.5); g.closePath(); g.fill();
      this.listArrow = { x: bx, y: by, w: bw, h: bh, r: a.r, c: a.c };
    } else this.listArrow = null;
  }

  drawHeaders(g, W, H, cols, rows) {
    const c = this.colors, z = this.zoom, s = this.sheet, sel = this.doc.selection;
    const hw = this.headW, hh = this.headH;
    g.fillStyle = c.head;
    g.fillRect(0, 0, W, hh);
    g.fillRect(0, 0, hw, H);
    g.font = `${Math.round(11.5 * Math.min(1.3, Math.max(0.85, z)))}px ${FONT}`;
    g.textBaseline = 'middle';
    const fullRows = sel.c1 === 0 && sel.c2 >= MAX_COLS - 1, fullCols = sel.r1 === 0 && sel.r2 >= MAX_ROWS - 1;
    const f = s.filter;
    for (const { c: cc, x, w } of cols) {
      if (!w) continue;
      const on = cc >= sel.c1 && cc <= sel.c2;
      if (on) { g.fillStyle = c.headSel; g.fillRect(x, 0, w, hh); if (fullCols) { g.fillStyle = c.accent; g.fillRect(x, hh - 2, w, 2); } }
      g.fillStyle = on ? c.headSelText : c.headText;
      const name = colName(cc);
      g.fillText(name, x + (w - g.measureText(name).width) / 2, hh / 2 + 0.5);
      g.fillStyle = c.headLine; g.fillRect(Math.round(x + w) - 1, 0, 1, hh);
    }
    for (const { r, y, h } of rows) {
      if (!h) continue;
      const on = r >= sel.r1 && r <= sel.r2;
      if (on) { g.fillStyle = c.headSel; g.fillRect(0, y, hw, h); if (fullRows) { g.fillStyle = c.accent; g.fillRect(hw - 2, y, 2, h); } }
      g.fillStyle = on ? c.headSelText : c.headText;
      const name = String(r + 1);
      g.fillText(name, (hw - g.measureText(name).width) / 2, y + h / 2 + 0.5);
      g.fillStyle = c.headLine; g.fillRect(0, Math.round(y + h) - 1, hw, 1);
    }
    g.fillStyle = c.headLine;
    g.fillRect(0, hh - 1, W, 1);
    g.fillRect(hw - 1, 0, 1, H);
    // Corner (select all)
    g.fillStyle = c.head; g.fillRect(0, 0, hw - 1, hh - 1);
    g.fillStyle = c.headText; g.globalAlpha = 0.5;
    g.beginPath(); g.moveTo(hw - 5, hh - 5); g.lineTo(hw - 5, hh - 14); g.lineTo(hw - 14, hh - 5); g.closePath(); g.fill(); g.globalAlpha = 1;
    // Filter buttons sit in the header row of the filter range
    this.filterBtns = [];
    if (f) {
      for (let cc = f.c1; cc <= f.c2; cc++) {
        const rc = this.cellRect(f.r1, cc, { merged: false });
        if (rc.w < 8 || rc.y < hh - 2 || rc.y > H || rc.x + rc.w < hw || rc.x > W) continue;
        const sz = Math.min(18 * z, rc.h - 4), bx = rc.x + rc.w - sz - 3, by = rc.y + (rc.h - sz) / 2;
        const active = f.cols?.[cc] && (f.cols[cc].hidden?.length || f.cols[cc].cond || f.cols[cc].xl);
        const sorted = f.sort?.c === cc;
        g.fillStyle = active ? '#16a34a' : '#ffffff'; g.strokeStyle = active ? '#15803d' : '#c4c8ce'; g.lineWidth = 1;
        roundRect(g, bx, by, sz, sz, 3); g.fill(); g.stroke();
        g.fillStyle = active ? '#ffffff' : '#4b5563';
        const cx = bx + sz / 2, cy = by + sz / 2;
        if (active) { g.beginPath(); g.moveTo(cx - 4.5, cy - 3.5); g.lineTo(cx + 4.5, cy - 3.5); g.lineTo(cx + 1, cy + 0.5); g.lineTo(cx + 1, cy + 4); g.lineTo(cx - 1, cy + 4.5); g.lineTo(cx - 1, cy + 0.5); g.closePath(); g.fill(); }
        else if (sorted) { g.font = `${10 * z}px ${FONT}`; g.fillText(f.sort.desc ? '↓' : '↑', cx - 3, cy + 0.5); }
        else { g.beginPath(); g.moveTo(cx - 3.5, cy - 1.5); g.lineTo(cx + 3.5, cy - 1.5); g.lineTo(cx, cy + 2.5); g.closePath(); g.fill(); }
        this.filterBtns.push({ x: bx, y: by, w: sz, h: sz, c: cc });
      }
    }
  }

  // ─── Conditional formatting ────────────────────────────────────────────────

  prepareCF(s) {
    const k = `${this.doc.version}|${s.id}|${s.conditionalRules.length}`;
    if (this.cfKey === k) return this.cfList;
    this.cfKey = k;
    const doc = this.doc;
    this.cfList = s.conditionalRules.map(rule => {
      const rg = rule.range;
      const nums = [], counts = new Map();
      const r2 = Math.min(rg.r2, rg.r1 + 20000), c2 = Math.min(rg.c2, rg.c1 + 200);
      for (let r = rg.r1; r <= r2; r++) for (let c = rg.c1; c <= c2; c++) {
        const v = s.cells.get(key(r, c))?.value;
        if (typeof v === 'number') nums.push(v);
        if (rule.type === 'dup' || rule.type === 'unique') { if (v !== null && v !== undefined && v !== '') { const kk = String(v).toLowerCase(); counts.set(kk, (counts.get(kk) || 0) + 1); } }
      }
      const prep = { rule, min: nums.length ? nums.reduce((x, y) => Math.min(x, y)) : 0, max: nums.length ? nums.reduce((x, y) => Math.max(x, y)) : 0, avg: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0, counts };
      if (rule.type === 'top' || rule.type === 'bottom') {
        const sorted = [...nums].sort((a, b) => (rule.type === 'top' ? b - a : a - b));
        prep.threshold = sorted[Math.min(sorted.length, Math.max(1, +rule.a || 10)) - 1];
      }
      void doc;
      if (rule.type === 'icons') {
        const sorted = rule.levels.some(l => l.t === 'percentile') ? [...nums].sort((a, b) => a - b) : null;
        prep.steps = rule.levels.map(l => (l.t === 'percent' ? prep.min + (prep.max - prep.min) * l.v / 100 : l.t === 'percentile' ? sorted[Math.round((sorted.length - 1) * l.v / 100)] : l.t === 'num' ? +l.v : l.t === 'min' ? prep.min : l.t === 'max' ? prep.max : NaN));
      }
      return prep;
    });
    return this.cfList;
  }

  cfStyle(r, c, cell) {
    if (!this.cfPrep?.length) return null;
    let out = null;
    const v = cell?.value ?? null;
    for (const p of this.cfPrep) {
      const { rule } = p, rg = rule.range;
      if (r < rg.r1 || r > rg.r2 || c < rg.c1 || c > rg.c2) continue;
      let hit = false;
      const num = typeof v === 'number' ? v : null;
      const txt = v == null ? '' : v instanceof FErr ? v.code : String(typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v);
      const a = rule.a, b = rule.b;
      const cmpNum = x => (x === '' || x == null ? NaN : +x);
      switch (rule.type) {
        case 'gt': hit = num !== null && num > cmpNum(a); break;
        case 'lt': hit = num !== null && num < cmpNum(a); break;
        case 'between': hit = num !== null && num >= Math.min(cmpNum(a), cmpNum(b)) && num <= Math.max(cmpNum(a), cmpNum(b)); break;
        case 'eq': hit = isNaN(cmpNum(a)) || num === null ? txt.toLowerCase() === String(a ?? '').toLowerCase() : num === cmpNum(a); break;
        case 'neq': hit = isNaN(cmpNum(a)) || num === null ? txt.toLowerCase() !== String(a ?? '').toLowerCase() : num !== cmpNum(a); break;
        case 'contains': hit = !!a && txt.toLowerCase().includes(String(a).toLowerCase()); break;
        case 'empty': hit = txt === ''; break;
        case 'notEmpty': hit = txt !== ''; break;
        case 'top': hit = num !== null && num >= p.threshold; break;
        case 'bottom': hit = num !== null && num <= p.threshold; break;
        case 'aboveAvg': hit = num !== null && num > p.avg; break;
        case 'belowAvg': hit = num !== null && num < p.avg; break;
        case 'dup': hit = txt !== '' && (p.counts.get(txt.toLowerCase()) || 0) > 1; break;
        case 'unique': hit = txt !== '' && p.counts.get(txt.toLowerCase()) === 1; break;
        case 'formula': {
          if (!a) break;
          const f = String(a).replace(/^=/, '');
          const { shiftFormula } = this.formulaMod;
          const res = this.doc.engine.evaluate(shiftFormula(f, r - rg.r1, c - rg.c1), this.sheet, r, c);
          hit = res === true || (typeof res === 'number' && res !== 0);
          break;
        }
        case 'scale': {
          if (num === null) break;
          const t = p.max === p.min ? 0.5 : (num - p.min) / (p.max - p.min);
          out = { ...(out || {}), fill: rule.colors?.length > 2 ? (t < 0.5 ? mix(rule.colors[0], rule.colors[1], t * 2) : mix(rule.colors[1], rule.colors[2], t * 2 - 1)) : mix(rule.colors?.[0] || '#f8696b', rule.colors?.[1] || '#63be7b', t) };
          continue;
        }
        case 'icons': {
          if (num === null || p.steps.some(isNaN)) break;
          const n = p.steps.length;
          let i = 0;
          for (let k = 1; k < n; k++) if (rule.levels[k].gt ? num > p.steps[k] : num >= p.steps[k]) i = k;
          out = { ...(out || {}), icon: { at: (rule.reverse ? n - 1 - i : i) / (n - 1), arrow: /Arrow|Triangle/.test(rule.set), gray: /Gray/.test(rule.set), only: rule.only } };
          continue;
        }
        case 'bars': {
          if (num === null) break;
          const lo = Math.min(0, p.min), t = p.max === lo ? 0 : (num - lo) / (p.max - lo);
          out = { ...(out || {}), bar: { frac: Math.max(0, Math.min(1, t)), color: rule.colors?.[0] || '#16a34a' } };
          continue;
        }
      }
      if (hit) out = { ...(out || {}), ...rule.style };
    }
    return out;
  }

  validationAt(r, c, sheet = this.sheet) {
    for (const v of sheet.validations) { const g = v.range; if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return v; }
    return null;
  }

  /** Where a list takes its items from: an address or a name. */
  listRange(v) {
    if (!v.source) return null;
    const name = this.doc.names[v.source.toUpperCase()];
    if (name) { const sheet = this.doc.sheetByName(name.sheet); return sheet ? { sheet, rg: name } : null; }
    let sheet = this.sheet, ref = v.source;
    const bang = ref.lastIndexOf('!');
    if (bang > 0) { sheet = this.doc.sheetByName(ref.slice(0, bang).replace(/^'|'$/g, '')) || sheet; ref = ref.slice(bang + 1); }
    const rg = parseRange(ref.replace(/\$/g, ''));
    return rg ? { sheet, rg } : null;
  }

  /** Allowed values of a list validation (from its list or a source range). */
  listValues(v) {
    if (v.list?.length) return v.list;
    const { sheet, rg } = this.listRange(v) || {};
    if (!rg) return [];
    const out = [];
    for (let r = rg.r1; r <= Math.min(rg.r2, rg.r1 + 500); r++) for (let c = rg.c1; c <= Math.min(rg.c2, rg.c1 + 20); c++) {
      const d = this.doc.display(r, c, sheet).text;
      if (d !== '' && !out.includes(d)) out.push(d);
    }
    return out;
  }

  // ─── Charts layer ──────────────────────────────────────────────────────────

  renderCharts(content) {
    if (!this.doc) return;
    const s = this.sheet;
    const keep = new Set();
    const { fw, fh, fc, fr } = this.frozenSize();
    for (const ch of s.charts) {
      keep.add(ch.id);
      let node = this.chartLayer.querySelector(`[data-id="${ch.id}"]`);
      if (!node) {
        node = el('div.sv-chart', { dataset: { id: ch.id }, tabindex: -1 }, el('div.sv-chart-svg'), ...['nw', 'ne', 'sw', 'se'].map(h => el(`div.ch-handle.h-${h}`, { dataset: { h } })));
        this.chartLayer.append(node);
        this.bindChart(node);
        content = true;
      }
      const z = this.zoom;
      const x = this.headW + fw + ch.x * z - this.cols.pos(fc) - this.scroller.scrollLeft;
      const y = this.headH + fh + ch.y * z - this.rows.pos(fr) - this.scroller.scrollTop;
      node.style.transform = `translate(${x}px, ${y}px)`;
      node.style.width = `${ch.w * z}px`;
      node.style.height = `${ch.h * z}px`;
      node.classList.toggle('on', this.selChart === ch.id);
      if (content || node.dataset.v !== String(this.doc.version)) {
        node.dataset.v = String(this.doc.version);
        const data = chartData(this.doc, { ...ch, sheetId: s.id });
        const svg = renderChart(data, { ...ch, w: ch.w, h: ch.h });
        const box = node.firstChild;
        if (box._svg !== svg) { box.innerHTML = svg; box._svg = svg; const el2 = box.firstChild; if (el2) { el2.setAttribute('width', '100%'); el2.setAttribute('height', '100%'); } }
      }
    }
    for (const n of [...this.chartLayer.children]) if (!keep.has(n.dataset.id)) n.remove();
    // Clip charts to the scrolling area so they don't cover the headers
    this.chartLayer.style.clipPath = `inset(${this.headH}px 0 0 ${this.headW}px)`;
  }

  bindChart(node) {
    node.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const id = node.dataset.id;
      this.selectChart(id);
      const ch = this.sheet.charts.find(c => c.id === id);
      if (!ch) return;
      const h = e.target.dataset.h;
      const start = { x: e.clientX, y: e.clientY, ...ch };
      const doc = this.doc;
      let moved = false;
      node.setPointerCapture(e.pointerId);
      const mv = ev => {
        const dx = (ev.clientX - start.x) / this.zoom, dy = (ev.clientY - start.y) / this.zoom;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        if (!h) { ch.x = Math.max(0, Math.round(startX + dx)); ch.y = Math.max(0, Math.round(startY + dy)); }
        else {
          let { x, y, w, hh } = { x: startX, y: startY, w: startW, hh: startH };
          if (h.includes('e')) w = Math.max(160, startW + dx);
          if (h.includes('s')) hh = Math.max(110, startH + dy);
          if (h.includes('w')) { w = Math.max(160, startW - dx); x = startX + startW - w; }
          if (h.includes('n')) { hh = Math.max(110, startH - dy); y = startY + startH - hh; }
          Object.assign(ch, { x: Math.round(Math.max(0, x)), y: Math.round(Math.max(0, y)), w: Math.round(w), h: Math.round(hh) });
        }
        this.renderCharts(!!h);
      };
      const startX = ch.x, startY = ch.y, startW = ch.w, startH = ch.h;
      const up = () => {
        node.removeEventListener('pointermove', mv);
        node.removeEventListener('pointerup', up);
        node.removeEventListener('pointercancel', up);
        if (moved) {
          const after = { x: ch.x, y: ch.y, w: ch.w, h: ch.h };
          // Record as one undo step
          Object.assign(ch, { x: startX, y: startY, w: startW, h: startH });
          doc.change(h ? 'Resize chart' : 'Move chart', () => { const c2 = this.sheet.charts.find(c => c.id === id); Object.assign(c2, after); });
        }
      };
      node.addEventListener('pointermove', mv);
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
    });
    node.addEventListener('dblclick', e => { e.stopPropagation(); emit('chart-edit', node.dataset.id); });
    node.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); this.selectChart(node.dataset.id); emit('ctxmenu', { x: e.clientX, y: e.clientY, kind: 'chart', id: node.dataset.id }); });
    node.addEventListener('keydown', e => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); emit('chart-delete', node.dataset.id); }
      if (e.key === 'Escape') { this.selectChart(null); this.focusGrid(); }
    });
  }

  selectChart(id) {
    this.selChart = id;
    for (const n of this.chartLayer.children) n.classList.toggle('on', n.dataset.id === id);
    if (id) this.chartLayer.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true });
    emit('chart-select', id);
  }

  // ─── Sheet tabs ────────────────────────────────────────────────────────────

  renderTabs() {
    const doc = this.doc;
    if (!doc) return;
    this.tabs.replaceChildren(...doc.sheets.map((s, i) => {
      const tab = el(`button.sheet-tab${s.id === doc.activeSheetId ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(s.id === doc.activeSheetId), dataset: { id: s.id }, draggable: true, style: s.tabColor ? { '--tab': s.tabColor } : null },
        el('span', s.name));
      if (s.tabColor) tab.classList.add('colored');
      tab.addEventListener('click', () => this.showSheet(s.id));
      tab.addEventListener('dblclick', () => this.renameTab(tab, s));
      tab.addEventListener('contextmenu', e => { e.preventDefault(); this.showSheet(s.id); emit('ctxmenu', { x: e.clientX, y: e.clientY, kind: 'sheet', id: s.id }); });
      tab.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-sheet', s.id); e.dataTransfer.effectAllowed = 'move'; });
      tab.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-sheet')) { e.preventDefault(); tab.classList.add('drop'); } });
      tab.addEventListener('dragleave', () => tab.classList.remove('drop'));
      tab.addEventListener('drop', e => {
        e.preventDefault(); tab.classList.remove('drop');
        const id = e.dataTransfer.getData('text/x-sheet');
        const src = doc.sheetById(id);
        if (src && src !== s) doc.change('Move sheet', () => doc.moveSheet(src, i));
      });
      return tab;
    }));
    this.tabs.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  renameTab(tab, s) {
    const input = el('input.sheet-rename', { value: s.name, maxlength: 31 });
    tab.replaceChildren(input);
    input.focus(); input.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      const name = input.value.trim().replace(/[\\/?*[\]:]/g, '');
      if (ok && name && name !== s.name) {
        if (this.doc.sheetByName(name)) toast(t('A sheet named "{name}" already exists.', { name }), { kind: 'warn' });
        else this.doc.change('Rename sheet', () => this.doc.renameSheet(s, name));
      }
      this.renderTabs();
      this.focusGrid();
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  }

  sheetListMenu(btn) {
    const r = btn.getBoundingClientRect();
    const items = this.doc.sheets.map(s => ({ label: s.name, raw: true, checked: s.id === this.doc.activeSheetId, action: () => this.showSheet(s.id) }));
    showMenu(items, r.left, r.top - 8 - items.length * 30);
  }

  showSheet(id) {
    const doc = this.doc;
    if (!doc || id === doc.activeSheetId) return;
    if (this.editing && !this.isFormulaEdit()) this.commitEdit(0, 0);
    this.saveView();
    doc.activeSheetId = id;
    this.selChart = null;
    this.axesKey = null;
    this.extraRows = 0; this.extraCols = 0;
    this.restoreView();
    this.renderTabs();
    this.resize();
    this.renderCharts(true);
    this.updateFormulaBar();
    emit('sheet');
    emit('selection');
  }

  saveView() {
    const d = this.doc;
    d.views[d.activeSheetId] = { sel: { ...d.selection }, a: { ...d.activeCell }, sx: this.scroller.scrollLeft, sy: this.scroller.scrollTop };
  }
  restoreView() {
    const d = this.doc, v = d.views[d.activeSheetId];
    if (v) { d.selection = { ...v.sel }; d.activeCell = { ...v.a }; }
    else if (!this.editing || this.editing.sheetId === d.activeSheetId) { d.selection = { r1: 0, c1: 0, r2: 0, c2: 0 }; d.activeCell = { r: 0, c: 0 }; }
    this.axesKey = null;
    this.axes();
    this.scroller.scrollLeft = v?.sx || 0;
    this.scroller.scrollTop = v?.sy || 0;
  }

  // ─── Selection ─────────────────────────────────────────────────────────────

  select(rg, active = { r: rg.r1, c: rg.c1 }, { scroll = true, ext } = {}) {
    const d = this.doc;
    const n = norm(rg);
    d.selection = n.r1 === n.r2 && n.c1 === n.c2 ? (d.mergeAt(n.r1, n.c1) || n) : d.expandToMerges(n);
    d.activeCell = { r: active.r, c: active.c };
    const m = d.mergeAt(active.r, active.c);
    if (m) d.activeCell = { r: m.r1, c: m.c1 };
    this.ext = ext || { r: rg.r2, c: rg.c2 };
    if (scroll) this.scrollToCell(ext?.r ?? active.r, ext?.c ?? active.c);
    if (this.selChart) this.selectChart(null);
    this.requestRender();
    this.updateFormulaBar();
    emit('selection');
  }
  selectCell(r, c) { this.select({ r1: r, c1: c, r2: r, c2: c }); }

  scrollToCell(r, c) {
    this.axes();
    const sc = this.scroller;
    const { fr, fc, fw, fh } = this.frozenSize();
    const viewW = sc.clientWidth - this.headW - fw, viewH = sc.clientHeight - this.headH - fh;
    if (c >= fc && c < MAX_COLS) {
      const x = this.cols.pos(c) - this.cols.pos(fc), w = this.cols.size(c);
      if (x < sc.scrollLeft) sc.scrollLeft = x;
      else if (x + w > sc.scrollLeft + viewW) sc.scrollLeft = x + w - viewW + 2;
    }
    if (r >= fr && r < MAX_ROWS) {
      const y = this.rows.pos(r) - this.rows.pos(fr), h = this.rows.size(r);
      if (y < sc.scrollTop) sc.scrollTop = y;
      else if (y + h > sc.scrollTop + viewH) sc.scrollTop = y + h - viewH + 2;
    }
  }

  updateNameBox() {
    if (!this.doc) return;
    const s = this.doc.selection, a = this.doc.activeCell;
    const m = this.doc.mergeAt(a.r, a.c);
    const single = s.r1 === s.r2 && s.c1 === s.c2 || (m && m.r1 === s.r1 && m.c1 === s.c1 && m.r2 === s.r2 && m.c2 === s.c2);
    if (document.activeElement !== this.nameBox) this.nameBox.value = single ? addr(a.r, a.c) : rangeAddr(s);
  }

  updateFormulaBar() {
    if (!this.doc) return;
    this.updateNameBox();
    if (!this.editing) {
      const a = this.doc.activeCell;
      this.fbInput.value = this.doc.editText(a.r, a.c);
    }
    this.fbar.classList.toggle('editing', !!this.editing);
  }

  gotoName(text) {
    const d = this.doc;
    const s = text.trim();
    if (!s) return;
    let sheet = d.sheet, ref = s;
    const bang = s.lastIndexOf('!');
    if (bang > 0) { const sh = d.sheetByName(s.slice(0, bang).replace(/^'|'$/g, '')); if (sh) { sheet = sh; ref = s.slice(bang + 1); } }
    let rg = parseRange(ref.replace(/\$/g, ''));
    if (!rg) {
      const n = d.names[s.toUpperCase()];
      if (n) { sheet = d.sheetByName(n.sheet) || sheet; rg = { r1: n.r1, c1: n.c1, r2: n.r2, c2: n.c2 }; }
    }
    if (!rg) {
      // Unknown name with a selection: define it
      if (/^[A-Za-z_][\w.]*$/.test(s)) { emit('define-name', { name: s, range: { ...d.selection } }); return; }
      toast(t('"{ref}" is not a cell, range or name.', { ref: s }), { kind: 'warn' });
      this.updateNameBox();
      return;
    }
    if (sheet.id !== d.activeSheetId) this.showSheet(sheet.id);
    this.select(rg);
  }

  /** Text or a web address a formula or a person put behind a cell. */
  linkAt(r, c) { return linkOf(this.doc?.getCell(r, c)); }

  // ─── Pointer ───────────────────────────────────────────────────────────────

  onHover(e) {
    if (!this.doc || e.buttons) return;
    const { X, Y } = this.localXY(e);
    this.scroller.style.cursor = this.cursorAt(X, Y);
    notes.hover(this, this.hit(X, Y));
  }

  cursorAt(X, Y) {
    const hw = this.headW, hh = this.headH;
    if (Y < hh && X > hw && this.edgeCol(X) !== null) return 'col-resize';
    if (X < hw && Y > hh && this.edgeRow(Y) !== null) return 'row-resize';
    if (this.filterBtns?.some(b => X >= b.x && X <= b.x + b.w && Y >= b.y && Y <= b.y + b.h)) return 'default';
    if (this.overFillHandle(X, Y)) return 'crosshair';
    if (Y < hh || X < hw) return 'default';
    return 'cell';
  }

  edgeCol(X) {
    const { c } = this.hit(X, this.headH + 1);
    for (const cc of [c, c - 1]) { if (cc < 0) continue; const x = this.screenX(cc + 1); if (Math.abs(X - x) <= 4 && this.cols.size(cc) >= 0) return cc; }
    return null;
  }
  edgeRow(Y) {
    const { r } = this.hit(this.headW + 1, Y);
    for (const rr of [r, r - 1]) { if (rr < 0) continue; const y = this.screenY(rr + 1); if (Math.abs(Y - y) <= 3) return rr; }
    return null;
  }
  overFillHandle(X, Y) {
    if (this.editing || this.mobile()) return false;
    const s = this.doc.selection;
    const x = this.screenX(Math.min(s.c2, this.colsN) + 1), y = this.screenY(Math.min(s.r2, this.rowsN) + 1);
    return Math.abs(X - x) <= 5 && Math.abs(Y - y) <= 5;
  }

  onPointerDown(e) {
    if (!this.doc) return;
    if (e.target !== this.scroller && e.target !== this.spacer) return;
    const { X, Y } = this.localXY(e);
    // Clicks on the scrollbars
    if (X > this.scroller.clientWidth || Y > this.scroller.clientHeight) return;
    if (e.button === 2) { const h = this.hit(X, Y); if (!this.inSel(h.r, h.c)) this.pointSelect(h, X, Y, e); return; }
    if (e.button !== 0) return;
    if (this.selChart) this.selectChart(null);
    const touch = e.pointerType === 'touch';
    const hw = this.headW, hh = this.headH;
    // Filter buttons
    const fb = this.filterBtns?.find(b => X >= b.x && X <= b.x + b.w && Y >= b.y && Y <= b.y + b.h);
    if (fb) { e.preventDefault(); const br = this.body.getBoundingClientRect(); emit('filtermenu', { c: fb.c, x: br.left + fb.x, y: br.top + fb.y + fb.h + 2 }); return; }
    // List arrow
    const la = this.listArrow;
    if (la && X >= la.x && X <= la.x + la.w && Y >= la.y && Y <= la.y + la.h) { e.preventDefault(); this.openList(la.r, la.c); return; }
    // Resizing columns and rows
    if (!touch && Y < hh && X > hw) { const c = this.edgeCol(X); if (c !== null) return this.dragResize(e, 'col', c); }
    if (!touch && X < hw && Y > hh) { const r = this.edgeRow(Y); if (r !== null) return this.dragResize(e, 'row', r); }
    if (this.overFillHandle(X, Y)) return this.dragFill(e);
    const h = this.hit(X, Y);
    // Formula point mode: clicking a cell while typing a formula inserts its address
    if (this.editing && this.isFormulaEdit() && this.canInsertRef() && h.r >= 0 && h.c >= 0) { e.preventDefault(); return this.pointRef(e, h); }
    if (this.editing) this.commitEdit(0, 0, { keepFocus: true });
    if (touch) return this.touchSelect(e, h, X, Y);
    e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && h.r >= 0 && h.c >= 0 && this.linkAt(h.r, h.c)) { emit('open-link', this.linkAt(h.r, h.c)); return; }
    this.pointSelect(h, X, Y, e);
    this.scroller.setPointerCapture(e.pointerId);
    const anchor = { ...this.doc.activeCell };
    const kind = h.r < 0 && h.c < 0 ? 'all' : h.r < 0 ? 'col' : h.c < 0 ? 'row' : 'cell';
    let auto = 0;
    const mv = ev => {
      const p = this.localXY(ev);
      const k = this.hit(Math.max(hw + 1, p.X), Math.max(hh + 1, p.Y));
      if (kind === 'col') this.select({ r1: 0, c1: anchor.c, r2: MAX_ROWS - 1, c2: k.c }, { r: this.firstVisibleRow(), c: anchor.c }, { scroll: false, ext: { r: MAX_ROWS - 1, c: k.c } });
      else if (kind === 'row') this.select({ r1: anchor.r, c1: 0, r2: k.r, c2: MAX_COLS - 1 }, { r: anchor.r, c: 0 }, { scroll: false, ext: { r: k.r, c: MAX_COLS - 1 } });
      else if (kind === 'cell') {
        this.select({ r1: anchor.r, c1: anchor.c, r2: k.r, c2: k.c }, anchor, { scroll: false, ext: k });
        this.checkValidationClick = null;
      }
      // Auto-scroll at the edges
      const W = this.scroller.clientWidth, H = this.scroller.clientHeight;
      cancelAnimationFrame(auto);
      if (p.X > W - 20 || p.Y > H - 20 || p.X < hw || p.Y < hh) {
        auto = requestAnimationFrame(() => {
          if (p.X > W - 20) this.scroller.scrollLeft += 24; else if (p.X < hw) this.scroller.scrollLeft -= 24;
          if (p.Y > H - 20) this.scroller.scrollTop += 24; else if (p.Y < hh) this.scroller.scrollTop -= 24;
          mv(ev);
        });
      }
    };
    const up = ev => {
      cancelAnimationFrame(auto);
      this.scroller.removeEventListener('pointermove', mv);
      this.scroller.removeEventListener('pointerup', up);
      this.scroller.removeEventListener('pointercancel', up);
      if (state.painter) emit('paint-format');
      // A click on a checkbox cell toggles it
      if (kind === 'cell') {
        const p = this.localXY(ev);
        const k = this.hit(p.X, p.Y);
        const v = this.validationAt(k.r, k.c);
        if (v?.type === 'checkbox' && k.r === h.r && k.c === h.c && !ev.shiftKey) this.toggleCheckbox(k.r, k.c, p.X, p.Y);
      }
    };
    this.scroller.addEventListener('pointermove', mv);
    this.scroller.addEventListener('pointerup', up);
    this.scroller.addEventListener('pointercancel', up);
    this.focusGrid();
  }

  firstVisibleRow() { return 0; }
  inSel(r, c) { const s = this.doc.selection; return r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2; }

  pointSelect(h, X, Y, e) {
    const d = this.doc;
    if (h.r < 0 && h.c < 0) { this.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, { r: 0, c: 0 }, { scroll: false }); return; }
    if (h.r < 0) {
      if (e.shiftKey) { const a = d.activeCell; this.select({ r1: 0, c1: a.c, r2: MAX_ROWS - 1, c2: h.c }, a, { scroll: false, ext: { r: MAX_ROWS - 1, c: h.c } }); }
      else this.select({ r1: 0, c1: h.c, r2: MAX_ROWS - 1, c2: h.c }, { r: 0, c: h.c }, { scroll: false });
      return;
    }
    if (h.c < 0) {
      if (e.shiftKey) { const a = d.activeCell; this.select({ r1: a.r, c1: 0, r2: h.r, c2: MAX_COLS - 1 }, a, { scroll: false, ext: { r: h.r, c: MAX_COLS - 1 } }); }
      else this.select({ r1: h.r, c1: 0, r2: h.r, c2: MAX_COLS - 1 }, { r: h.r, c: 0 }, { scroll: false });
      return;
    }
    if (e.shiftKey) { const a = d.activeCell; this.select({ r1: a.r, c1: a.c, r2: h.r, c2: h.c }, a, { scroll: false, ext: h }); return; }
    this.select({ r1: h.r, c1: h.c, r2: h.r, c2: h.c }, h, { scroll: false });
  }

  touchSelect(e, h, X, Y) {
    // Fingers scroll the grid; a tap selects; a long press then drag selects a range
    const start = { x: e.clientX, y: e.clientY, time: Date.now() };
    let mode = 'tap';
    const timer = setTimeout(() => {
      if (mode !== 'tap') return;
      mode = 'range';
      this.scroller.style.touchAction = 'none';
      this.pointSelect(h, X, Y, e);
      navigator.vibrate?.(10);
    }, 450);
    const mv = ev => {
      if (mode === 'tap' && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) { mode = 'scroll'; clearTimeout(timer); }
      if (mode === 'range') {
        const p = this.localXY(ev);
        const k = this.hit(p.X, p.Y);
        if (k.r >= 0 && k.c >= 0 && h.r >= 0 && h.c >= 0) this.select({ r1: h.r, c1: h.c, r2: k.r, c2: k.c }, h, { scroll: false, ext: k });
      }
    };
    const up = ev => {
      clearTimeout(timer);
      this.scroller.style.touchAction = '';
      this.scroller.removeEventListener('pointermove', mv);
      this.scroller.removeEventListener('pointerup', up);
      this.scroller.removeEventListener('pointercancel', up);
      if (mode !== 'tap' || ev.type === 'pointercancel') return;
      const a = this.doc.activeCell;
      const again = h.r === a.r && h.c === a.c && Date.now() - (this.lastTap || 0) < 1200;
      this.pointSelect(h, X, Y, e);
      this.lastTap = Date.now();
      const v = h.r >= 0 && h.c >= 0 ? this.validationAt(h.r, h.c) : null;
      if (v?.type === 'checkbox') this.toggleCheckbox(h.r, h.c);
      else if (v?.type === 'list') this.openList(h.r, h.c);
      else if (again && h.r >= 0 && h.c >= 0) this.startEdit('edit', this.doc.editText(h.r, h.c));
    };
    this.scroller.addEventListener('pointermove', mv);
    this.scroller.addEventListener('pointerup', up);
    this.scroller.addEventListener('pointercancel', up);
  }

  toggleCheckbox(r, c, X, Y) {
    if (X !== undefined) {
      const rc = this.cellRect(r, c);
      const sz = Math.min(15 * this.zoom, rc.h - 6) + 8;
      if (Math.abs(X - (rc.x + rc.w / 2)) > sz || Math.abs(Y - (rc.y + rc.h / 2)) > sz) return;
    }
    const d = this.doc;
    const cur = d.value(r, c);
    const on = cur === true || String(cur).toUpperCase() === 'TRUE';
    d.change('Toggle checkbox', () => d.setValue(r, c, !on));
  }

  openList(r, c) {
    const v = this.validationAt(r, c);
    if (!v) return;
    const vals = this.listValues(v);
    const rc = this.cellRect(r, c);
    const br = this.body.getBoundingClientRect();
    const cur = this.doc.display(r, c).text;
    const items = vals.map(x => ({ label: x, raw: true, checked: x === cur, action: () => this.doc.change('Pick from list', () => this.doc.input(r, c, x)) }));
    if (!items.length) items.push({ label: t('The list is empty'), disabled: true });
    else items.push('-', { label: 'Clear', icon: 'clear', action: () => this.doc.change('Clear', () => this.doc.setValue(r, c, null)) });
    showMenu(items, br.left + rc.x, br.top + rc.y + rc.h + 2, { minWidth: Math.max(140, rc.w) });
  }

  dragResize(e, axis, idx) {
    e.preventDefault();
    const doc = this.doc, s = this.sheet;
    const start = axis === 'col' ? e.clientX : e.clientY;
    const size0 = (axis === 'col' ? s.colWidths[idx] ?? DEFAULT_COL_W : s.rowHeights[idx] ?? DEFAULT_ROW_H);
    // When several whole columns/rows are selected and the edge belongs to one of them, resize them all
    const sel = doc.selection;
    const multi = axis === 'col' ? (sel.r1 === 0 && sel.r2 >= MAX_ROWS - 1 && idx >= sel.c1 && idx <= sel.c2 ? [sel.c1, sel.c2] : null)
      : (sel.c1 === 0 && sel.c2 >= MAX_COLS - 1 && idx >= sel.r1 && idx <= sel.r2 ? [sel.r1, sel.r2] : null);
    this.scroller.setPointerCapture(e.pointerId);
    let size = size0;
    const tip = el('div.sv-sizetip');
    this.overlay.append(tip);
    const mv = ev => {
      size = Math.max(0, Math.round(size0 + ((axis === 'col' ? ev.clientX : ev.clientY) - start) / this.zoom));
      const map = axis === 'col' ? s.colWidths : s.rowHeights;
      map[idx] = size;
      this.axesKey = null;
      this.requestRender();
      const p = this.localXY(ev);
      tip.textContent = axis === 'col' ? t('Width: {n} px', { n: size }) : t('Height: {n} px', { n: size });
      tip.style.transform = `translate(${p.X + 12}px, ${p.Y + 12}px)`;
    };
    const up = () => {
      tip.remove();
      this.scroller.removeEventListener('pointermove', mv);
      this.scroller.removeEventListener('pointerup', up);
      const map = axis === 'col' ? s.colWidths : s.rowHeights;
      map[idx] = size0;
      if (size0 === size) { this.axesKey = null; this.requestRender(); return; }
      doc.change(axis === 'col' ? 'Column width' : 'Row height', () => {
        const [a, b] = multi || [idx, idx];
        for (let i = a; i <= b; i++) {
          if (size === 0) { if (axis === 'col') s.hiddenCols[i] = true; else s.hiddenRows[i] = true; map[i] = size0; }
          else map[i] = size;
        }
      });
    };
    this.scroller.addEventListener('pointermove', mv);
    this.scroller.addEventListener('pointerup', up);
  }

  dragFill(e) {
    e.preventDefault();
    const doc = this.doc;
    const src = { ...doc.selection };
    this.scroller.setPointerCapture(e.pointerId);
    this.fillDrag = { src, dest: src };
    const mv = ev => {
      const p = this.localXY(ev);
      const k = this.hit(Math.max(this.headW + 1, p.X), Math.max(this.headH + 1, p.Y));
      const dr = k.r > src.r2 ? k.r - src.r2 : k.r < src.r1 ? k.r - src.r1 : 0;
      const dc = k.c > src.c2 ? k.c - src.c2 : k.c < src.c1 ? k.c - src.c1 : 0;
      let dest = { ...src };
      if (Math.abs(dr) * this.rows.def >= Math.abs(dc) * this.cols.def) { if (dr > 0) dest.r2 = k.r; else if (dr < 0) dest.r1 = k.r; }
      else { if (dc > 0) dest.c2 = k.c; else if (dc < 0) dest.c1 = k.c; }
      this.fillDrag.dest = dest;
      this.requestRender();
      if (p.Y > this.scroller.clientHeight - 20) this.scroller.scrollTop += 20;
      if (p.X > this.scroller.clientWidth - 20) this.scroller.scrollLeft += 20;
    };
    const up = () => {
      this.scroller.removeEventListener('pointermove', mv);
      this.scroller.removeEventListener('pointerup', up);
      const dest = this.fillDrag.dest;
      this.fillDrag = null;
      if (dest.r1 === src.r1 && dest.r2 === src.r2 && dest.c1 === src.c1 && dest.c2 === src.c2) { this.requestRender(); return; }
      if (dest.r1 >= src.r1 && dest.r2 <= src.r2 && dest.c1 >= src.c1 && dest.c2 <= src.c2) return;
      doc.change('Fill', () => doc.fill(src, dest));
      this.select(dest, doc.activeCell, { scroll: false });
    };
    this.scroller.addEventListener('pointermove', mv);
    this.scroller.addEventListener('pointerup', up);
  }

  onDblClick(e) {
    if (!this.doc) return;
    const { X, Y } = this.localXY(e);
    if (Y < this.headH && X > this.headW) { const c = this.edgeCol(X); if (c !== null) { emit('autofit', { axis: 'col', index: c }); return; } }
    if (X < this.headW && Y > this.headH) { const r = this.edgeRow(Y); if (r !== null) { emit('autofit', { axis: 'row', index: r }); return; } }
    if (this.overFillHandle(X, Y)) { emit('fill-down-auto'); return; }
    const h = this.hit(X, Y);
    if (h.r < 0 || h.c < 0) return;
    const v = this.validationAt(h.r, h.c);
    if (v?.type === 'checkbox') return;
    this.selectCell(h.r, h.c);
    if (this.doc.pivotAt(h.r, h.c)) { emit('pivot-open', { r: h.r, c: h.c }); return; }
    this.startEdit('edit', this.doc.editText(h.r, h.c));
  }

  onContextMenu(e) {
    e.preventDefault();
    if (!this.doc) return;
    const { X, Y } = this.localXY(e);
    const h = this.hit(X, Y);
    if (!this.inSel(Math.max(0, h.r), Math.max(0, h.c)) || (h.r < 0) !== (this.doc.selection.r1 === 0 && this.doc.selection.r2 >= MAX_ROWS - 1)) {
      this.pointSelect(h, X, Y, { shiftKey: false });
    }
    emit('ctxmenu', { x: e.clientX, y: e.clientY, kind: h.r < 0 && h.c >= 0 ? 'col' : h.c < 0 && h.r >= 0 ? 'row' : 'cell', r: h.r, c: h.c });
  }

  initTouchZoom() {
    const pts = new Map();
    let pinch = null;
    this.scroller.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom }; } }, true);
    this.scroller.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); this.zoomTo(pinch.z * d / pinch.d, { quiet: true }); }
    }, true);
    const end = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    this.scroller.addEventListener('pointerup', end, true);
    this.scroller.addEventListener('pointercancel', end, true);
    // Two fingers zoom, one finger scrolls
    this.scroller.addEventListener('touchmove', e => { if (e.touches.length === 2) e.preventDefault(); }, { passive: false });
  }

  // ─── Zoom ──────────────────────────────────────────────────────────────────

  zoomTo(z, { quiet = false } = {}) {
    z = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100));
    if (z === this.zoom) return;
    const sc = this.scroller;
    const fx = sc.scrollLeft / this.zoom, fy = sc.scrollTop / this.zoom;
    this.zoom = z;
    this.axesKey = null;
    this.axes();
    sc.scrollLeft = fx * z; sc.scrollTop = fy * z;
    this.render();
    this.renderCharts(true);
    if (!quiet || true) emit('zoom', z);
  }
  zoomStep(dir) {
    const steps = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
    const i = steps.findIndex(s => s >= this.zoom - 0.001);
    const next = dir > 0 ? steps.find(s => s > this.zoom + 0.001) : [...steps].reverse().find(s => s < this.zoom - 0.001);
    void i;
    if (next) this.zoomTo(next);
  }

  // ─── Keyboard ──────────────────────────────────────────────────────────────

  focusGrid() {
    if (!this.doc) return;
    // On phones the keyboard only opens when you choose to edit
    if (this.mobile() && !this.editing) { this.editor.blur(); this.scroller.focus({ preventScroll: true }); return; }
    if (document.activeElement !== this.editor) this.editor.focus({ preventScroll: true });
  }
  refocus() { this.focusGrid(); }

  onKey(e) {
    const doc = this.doc;
    if (!doc) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const ed = this.editing;
    // Function suggestions
    if (ed && !this.suggest.hidden) {
      const items = [...this.suggest.children];
      const cur = items.findIndex(n => n.classList.contains('on'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((x, i) => x.classList.toggle('on', i === n)); items[n]?.scrollIntoView({ block: 'nearest' }); return; }
      if ((e.key === 'Tab' || e.key === 'Enter') && cur >= 0) { e.preventDefault(); this.acceptSuggestion(items[cur].dataset.fn); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.hideSuggest(); return; }
    }
    if (ed) {
      if (e.key === 'Enter' && (e.altKey || (isMac && e.ctrlKey))) { e.preventDefault(); insertAtCaret(this.editor, '\n'); this.onEditorInput(); return; }
      if (e.key === 'Enter') { e.preventDefault(); this.commitEdit(e.shiftKey ? -1 : 1, 0, { all: mod }); return; }
      if (e.key === 'Tab') { e.preventDefault(); this.commitEdit(0, e.shiftKey ? -1 : 1); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.cancelEdit(); return; }
      if (e.key === 'F2' && !e.shiftKey) { e.preventDefault(); ed.mode = ed.mode === 'edit' ? 'enter' : 'edit'; emit('status', ed.mode === 'edit' ? t('Edit mode: arrow keys move the cursor') : t('Enter mode: arrow keys finish the entry')); return; }
      if (e.key === 'F4' && this.isFormulaEdit()) { e.preventDefault(); this.cycleAbsolute(); return; }
      if (ed.mode === 'enter' && /^Arrow/.test(e.key)) {
        if (this.isFormulaEdit() && this.canInsertRef(true)) { e.preventDefault(); this.arrowRef(e); return; }
        e.preventDefault();
        const [dr, dc] = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        this.commitEdit(dr, dc);
        return;
      }
      e.stopPropagation();
      return;
    }
    // Not editing: navigation and starting an edit
    if (mod && ['z', 'y', 's', 'o', 'p', 'f', 'h', 'n', 'b', 'i', 'u', 'k', '1', 'd', 'r', ';', '=', '-', '0', 'g', 'a', 'Home', 'End'].includes(e.key.length === 1 ? e.key.toLowerCase() : e.key) && !/^Arrow/.test(e.key)) {
      if (e.key.toLowerCase() === 'a') { e.preventDefault(); this.selectAllSmart(); return; }
      if (e.key === 'Home') { e.preventDefault(); this.selectCell(doc.sheet.frozen.rows, doc.sheet.frozen.cols); return; }
      if (e.key === 'End') { e.preventDefault(); const u = doc.usedRange(); this.selectCell(u.r2, u.c2); return; }
      return; // app.js handles the rest
    }
    if (e.key === 'F2' && !e.shiftKey) { e.preventDefault(); const a = doc.activeCell; this.startEdit('edit', doc.editText(a.r, a.c)); return; }
    if (e.key === 'Escape') { if (state.clipboard) { state.clipboard = null; this.requestRender(); } emit('escape'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (this.selChart) { emit('chart-delete', this.selChart); return; }
      doc.change('Clear contents', () => doc.clear(doc.selection, 'content'));
      if (e.key === 'Backspace' && !doc.pivotAt(doc.activeCell.r, doc.activeCell.c) && doc.selection.r1 === doc.selection.r2 && doc.selection.c1 === doc.selection.c2) this.startEdit('enter', '');
      return;
    }
    if (e.key === ' ' && (e.shiftKey || e.ctrlKey) && !e.metaKey) {
      e.preventDefault();
      const a = doc.activeCell;
      if (e.ctrlKey) this.select({ r1: 0, c1: doc.selection.c1, r2: MAX_ROWS - 1, c2: doc.selection.c2 }, a, { scroll: false });
      else this.select({ r1: doc.selection.r1, c1: 0, r2: doc.selection.r2, c2: MAX_COLS - 1 }, a, { scroll: false });
      return;
    }
    if (e.key === ' ' && !mod) {
      const a = doc.activeCell, v = this.validationAt(a.r, a.c);
      if (v?.type === 'checkbox') { e.preventDefault(); this.toggleCheckbox(a.r, a.c); return; }
    }
    if (e.altKey && e.key === 'ArrowDown') { const a = doc.activeCell; if (this.validationAt(a.r, a.c)?.type === 'list') { e.preventDefault(); this.openList(a.r, a.c); return; } }
    if (this.navigate(e, mod)) { e.preventDefault(); return; }
    if (e.key.length === 1 && !mod && !e.altKey && doc.pivotAt(doc.activeCell.r, doc.activeCell.c)) { e.preventDefault(); this.lockedAt(); return; }
    if (e.key.length === 1 && !mod && !e.altKey || (e.key.length === 1 && e.altKey && isMac)) {
      // Typing replaces the cell; the character goes into the editor naturally
      this.startEdit('enter', '', { keep: true });
    }
  }

  selectAllSmart() {
    const d = this.doc, a = d.activeCell;
    const region = this.currentRegion(a.r, a.c);
    const s = d.selection;
    if (region && !(s.r1 === region.r1 && s.c1 === region.c1 && s.r2 === region.r2 && s.c2 === region.c2) && (region.r1 !== region.r2 || region.c1 !== region.c2)) this.select(region, a, { scroll: false });
    else this.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, a, { scroll: false });
  }

  /** The block of filled cells around (r, c), like Ctrl+A / Ctrl+* in Excel. */
  currentRegion(r, c) {
    const s = this.sheet;
    const has = (rr, cc) => { const x = s.cells.get(key(rr, cc)); return !!x && (x.raw != null || x.formula != null); };
    let rg = { r1: r, c1: c, r2: r, c2: c };
    if (!has(r, c)) {
      let found = false;
      for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if (has(r + dr, c + dc)) found = true;
      if (!found) return null;
    }
    for (let grew = true; grew;) {
      grew = false;
      const rowHas = rr => { for (let cc = Math.max(0, rg.c1 - 1); cc <= rg.c2 + 1; cc++) if (has(rr, cc)) return true; return false; };
      const colHas = cc => { for (let rr = Math.max(0, rg.r1 - 1); rr <= rg.r2 + 1; rr++) if (has(rr, cc)) return true; return false; };
      while (rg.r1 > 0 && rowHas(rg.r1 - 1)) { rg.r1--; grew = true; }
      while (rowHas(rg.r2 + 1)) { rg.r2++; grew = true; }
      while (rg.c1 > 0 && colHas(rg.c1 - 1)) { rg.c1--; grew = true; }
      while (colHas(rg.c2 + 1)) { rg.c2++; grew = true; }
    }
    return rg;
  }

  navigate(e, mod) {
    const doc = this.doc;
    const a = doc.activeCell, sel = doc.selection;
    const multi = sel.r1 !== sel.r2 || sel.c1 !== sel.c2;
    const page = Math.max(1, Math.floor((this.scroller.clientHeight - this.headH) / (DEFAULT_ROW_H * this.zoom)) - 1);
    let dr = 0, dc = 0;
    switch (e.key) {
      case 'ArrowDown': dr = 1; break;
      case 'ArrowUp': dr = -1; break;
      case 'ArrowRight': dc = 1; break;
      case 'ArrowLeft': dc = -1; break;
      case 'PageDown': dr = page; break;
      case 'PageUp': dr = -page; break;
      case 'Home': if (e.shiftKey) { this.select({ r1: a.r, c1: 0, r2: a.r, c2: a.c }, a); } else this.selectCell(a.r, 0); return true;
      case 'End': { const u = doc.usedRange(); this.selectCell(a.r, u.c2); return true; }
      case 'Enter': case 'Tab': {
        const back = e.shiftKey;
        const isTab = e.key === 'Tab';
        if (multi) { this.moveInSelection(isTab ? 0 : back ? -1 : 1, isTab ? (back ? -1 : 1) : 0); return true; }
        if (isTab) { if (this.tabStart == null) this.tabStart = a.c; this.selectCell(a.r, Math.max(0, a.c + (back ? -1 : 1))); this.tabStart ??= a.c; return true; }
        const col = this.tabStart != null && !back ? this.tabStart : a.c;
        this.tabStart = null;
        this.selectCell(Math.max(0, a.r + (back ? -1 : 1)), col);
        return true;
      }
      default: return false;
    }
    if (e.key !== 'Tab') this.tabStart = null;
    if (e.shiftKey) {
      const ext = this.ext && this.inSelCorner() ? this.ext : { r: sel.r1 === a.r ? sel.r2 : sel.r1, c: sel.c1 === a.c ? sel.c2 : sel.c1 };
      let r = ext.r, c = ext.c;
      if (mod) { [r, c] = this.jump(r, c, Math.sign(dr), Math.sign(dc)); } else { r = this.stepRow(r, dr); c = this.stepCol(c, dc); }
      r = Math.max(0, Math.min(MAX_ROWS - 1, r)); c = Math.max(0, Math.min(MAX_COLS - 1, c));
      this.select({ r1: a.r, c1: a.c, r2: r, c2: c }, a, { ext: { r, c } });
      return true;
    }
    let r = a.r, c = a.c;
    const m = doc.mergeAt(r, c);
    if (mod && (dr || dc) && Math.abs(dr) <= 1) [r, c] = this.jump(r, c, dr, dc);
    else {
      if (m) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; }
      r = this.stepRow(r, dr); c = this.stepCol(c, dc);
    }
    r = Math.max(0, Math.min(MAX_ROWS - 1, r)); c = Math.max(0, Math.min(MAX_COLS - 1, c));
    this.selectCell(r, c);
    return true;
  }
  inSelCorner() { const s = this.doc.selection, x = this.ext; return x && (x.r === s.r1 || x.r === s.r2) && (x.c === s.c1 || x.c === s.c2); }

  stepRow(r, d) { if (!d) return r; const s = Math.sign(d); let n = Math.abs(d); while (n > 0) { r += s; if (r < 0) return 0; if (!this.doc.isRowHidden(r)) n--; } return r; }
  stepCol(c, d) { if (!d) return c; const s = Math.sign(d); let n = Math.abs(d); while (n > 0) { c += s; if (c < 0) return 0; if (!this.doc.isColHidden(c)) n--; } return c; }

  /** Ctrl+arrow: to the edge of the current block of data. */
  jump(r, c, dr, dc) {
    const s = this.sheet;
    const has = (rr, cc) => { const x = s.cells.get(key(rr, cc)); return !!x && (x.raw != null || x.formula != null); };
    const used = this.doc.usedRange();
    const limR = dr > 0 ? Math.max(used.r2 + 1, r + 1) : 0, limC = dc > 0 ? Math.max(used.c2 + 1, c + 1) : 0;
    const next = (rr, cc) => [rr + dr, cc + dc];
    let [nr, nc] = next(r, c);
    const out = (rr, cc) => rr < 0 || cc < 0 || (dr > 0 && rr > limR) || (dc > 0 && cc > limC);
    if (out(nr, nc)) return [Math.max(0, Math.min(r + dr, MAX_ROWS - 1)), Math.max(0, Math.min(c + dc, MAX_COLS - 1))];
    if (has(r, c) && has(nr, nc)) {
      while (!out(nr + dr, nc + dc) && has(nr + dr, nc + dc)) { nr += dr; nc += dc; }
      return [nr, nc];
    }
    while (!out(nr, nc) && !has(nr, nc)) { nr += dr; nc += dc; }
    if (out(nr, nc)) return [dr > 0 ? Math.min(MAX_ROWS - 1, Math.max(r, used.r2)) : dr < 0 ? 0 : r, dc > 0 ? Math.min(MAX_COLS - 1, Math.max(c, used.c2)) : dc < 0 ? 0 : c];
    return [nr, nc];
  }

  moveInSelection(dr, dc) {
    const d = this.doc, s = d.selection, a = { ...d.activeCell };
    if (dc) { a.c += dc; if (a.c > s.c2) { a.c = s.c1; a.r = a.r + 1 > s.r2 ? s.r1 : a.r + 1; } if (a.c < s.c1) { a.c = s.c2; a.r = a.r - 1 < s.r1 ? s.r2 : a.r - 1; } }
    else { a.r += dr; if (a.r > s.r2) { a.r = s.r1; a.c = a.c + 1 > s.c2 ? s.c1 : a.c + 1; } if (a.r < s.r1) { a.r = s.r2; a.c = a.c - 1 < s.c1 ? s.c2 : a.c - 1; } }
    d.activeCell = a;
    this.scrollToCell(a.r, a.c);
    this.requestRender();
    this.updateFormulaBar();
    emit('selection');
  }

  // ─── Editing ───────────────────────────────────────────────────────────────

  /** Cells of a pivot table are calculated: say so instead of starting an edit. */
  lockedAt() {
    const a = this.doc.activeCell;
    if (!this.doc.pivotAt(a.r, a.c)) return false;
    // A character typed into the hidden editor must not stay there
    setTimeout(() => { if (!this.editing) this.editor.value = ''; });
    emit('pivot-locked');
    return true;
  }

  startEdit(mode, text, { keep = false, fromBar = false } = {}) {
    const doc = this.doc;
    if (!doc || this.lockedAt()) return;
    const a = doc.activeCell;
    this.scrollToCell(a.r, a.c);
    this.editing = { r: a.r, c: a.c, mode, sheetId: doc.activeSheetId, original: doc.editText(a.r, a.c) };
    if (!keep) this.editor.value = text;
    this.root.classList.add('is-editing');
    this.positionEditor();
    this.editor.classList.add('on');
    if (!fromBar) {
      this.editor.focus({ preventScroll: true });
      if (!keep) { const n = this.editor.value.length; this.editor.setSelectionRange(n, n); }
    }
    this.fbInput.value = this.editor.value;
    this.fbar.classList.add('editing');
    this.afterTextChange();
    this.requestRender();
    emit('edit-state', true);
  }

  isFormulaEdit() { return !!this.editing && (this.editor.value.startsWith('=') || this.editor.value.startsWith('+')); }

  activeInput() { return document.activeElement === this.fbInput ? this.fbInput : this.editor; }

  /** Could a reference be inserted at the caret? (after an operator, "(" or ",") */
  canInsertRef(viaKeys = false) {
    const inp = this.activeInput();
    const text = inp.value, pos = inp.selectionStart;
    if (this.pointing && this.pointing.end === pos) return true;
    const before = text.slice(0, pos).replace(/\s+$/, '');
    if (viaKeys && inp.selectionStart !== text.length) return false;
    // "0," in =A1*0,5 is a number, not the next argument
    if (LOC.dec === ',' && /(^|[^\p{L}\d])\d+,$/u.test(before)) return false;
    return /[=(,;+\-*/^&<>:]$/.test(before);
  }

  pointRef(e, h) {
    const inp = this.activeInput();
    const doc = this.doc;
    const start = this.pointing?.start ?? inp.selectionStart;
    const sheetPrefix = this.editing.sheetId !== doc.activeSheetId ? `${quoteSheet(doc.sheet.name)}!` : '';
    const put = rg => {
      const ref = sheetPrefix + rangeAddr(rg);
      const v = inp.value;
      const end = this.pointing?.end ?? inp.selectionEnd;
      inp.value = v.slice(0, start) + ref + v.slice(end);
      this.pointing = { start, end: start + ref.length };
      inp.setSelectionRange(start + ref.length, start + ref.length);
      if (inp === this.editor) this.fbInput.value = inp.value; else this.editor.value = inp.value;
      this.afterTextChange(true);
    };
    put({ r1: h.r, c1: h.c, r2: h.r, c2: h.c });
    this.scroller.setPointerCapture(e.pointerId);
    const mv = ev => {
      const p = this.localXY(ev);
      const k = this.hit(p.X, p.Y);
      if (k.r >= 0 && k.c >= 0) put(norm({ r1: h.r, c1: h.c, r2: k.r, c2: k.c }));
    };
    const up = () => {
      this.scroller.removeEventListener('pointermove', mv);
      this.scroller.removeEventListener('pointerup', up);
      inp.focus({ preventScroll: true });
    };
    this.scroller.addEventListener('pointermove', mv);
    this.scroller.addEventListener('pointerup', up);
  }

  arrowRef(e) {
    const ed = this.editing;
    const [dr, dc] = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    const cur = this.pointCursor || { r: ed.r, c: ed.c };
    const n = { r: Math.max(0, cur.r + dr), c: Math.max(0, cur.c + dc) };
    if (e.shiftKey && this.pointAnchor) { this.pointCursor = n; this.insertPointRef(norm({ r1: this.pointAnchor.r, c1: this.pointAnchor.c, r2: n.r, c2: n.c })); }
    else { this.pointCursor = n; this.pointAnchor = n; this.insertPointRef({ r1: n.r, c1: n.c, r2: n.r, c2: n.c }); }
    this.scrollToCell(n.r, n.c);
  }
  insertPointRef(rg) {
    const inp = this.editor;
    const start = this.pointing?.start ?? inp.selectionStart;
    const end = this.pointing?.end ?? inp.selectionEnd;
    const ref = rangeAddr(rg);
    inp.value = inp.value.slice(0, start) + ref + inp.value.slice(end);
    this.pointing = { start, end: start + ref.length };
    inp.setSelectionRange(start + ref.length, start + ref.length);
    this.fbInput.value = inp.value;
    this.afterTextChange(true);
  }

  cycleAbsolute() {
    const inp = this.activeInput();
    const v = inp.value, pos = inp.selectionStart;
    const refs = formulaRefs(v.slice(1)).map(r => ({ ...r, s: r.s + 1, e: r.e + 1 }));
    const r = refs.find(x => pos >= x.s && pos <= x.e) || refs.filter(x => x.e <= pos).at(-1);
    if (!r) return;
    const text = v.slice(r.s, r.e);
    const cycle = part => {
      const m = /^(\$?)([A-Z]+)(\$?)(\d+)$/i.exec(part);
      if (!m) return part;
      const state = (m[1] ? 2 : 0) + (m[3] ? 1 : 0); // 0 A1, 3 $A$1, 1 A$1, 2 $A1
      const next = { 0: [1, 1], 3: [0, 1], 1: [1, 0], 2: [0, 0] }[state];
      return `${next[0] ? '$' : ''}${m[2]}${next[1] ? '$' : ''}${m[4]}`;
    };
    const bang = text.lastIndexOf('!');
    const prefix = bang >= 0 ? text.slice(0, bang + 1) : '';
    const body = (bang >= 0 ? text.slice(bang + 1) : text).split(':').map(cycle).join(':');
    inp.value = v.slice(0, r.s) + prefix + body + v.slice(r.e);
    const np = r.s + prefix.length + body.length;
    inp.setSelectionRange(np, np);
    if (inp === this.editor) this.fbInput.value = inp.value; else this.editor.value = inp.value;
    this.afterTextChange(true);
  }

  onEditorInput() {
    if (!this.editing) {
      if (!this.editor.value) return;
      this.startEdit('enter', this.editor.value, { keep: true }); return;
    }
    this.fbInput.value = this.editor.value;
    this.pointing = null; this.pointCursor = null; this.pointAnchor = null;
    this.afterTextChange();
  }

  afterTextChange(keepPointing = false) {
    if (!keepPointing) { this.pointing = null; }
    const v = this.editor.value;
    this.editRefs = v.startsWith('=') ? formulaRefs(v.slice(1)) : null;
    this.positionEditor();
    this.updateSuggest();
    this.requestRender();
  }

  positionEditor() {
    if (!this.doc) return;
    const ed = this.editing;
    const a = ed && ed.sheetId === this.doc.activeSheetId ? ed : this.doc.activeCell;
    const rc = this.cellRect(a.r, a.c);
    const st = this.doc.getCell(a.r, a.c)?.style || {};
    const z = this.zoom;
    const e = this.editor;
    if (!ed || ed.sheetId !== this.doc.activeSheetId) {
      // Hidden, but at the cell so the IME and screen readers know where we are
      e.style.transform = `translate(${Math.max(0, rc.x)}px, ${Math.max(0, rc.y)}px)`;
      e.style.width = '4px'; e.style.height = '4px';
      return;
    }
    const px = (st.size ? st.size * 4 / 3 : BASE_FONT_PX) * z;
    e.style.font = `${st.i ? 'italic ' : ''}${st.b ? '600 ' : ''}${px}px ${FONT}`;
    e.style.color = st.color || '#1c1c21';
    e.style.background = st.fill || '#ffffff';
    e.style.textAlign = st.align && !this.isFormulaEdit() ? st.align : 'left';
    // Grow to fit the text
    const meas = this.measure || (this.measure = document.createElement('canvas').getContext('2d'));
    meas.font = e.style.font;
    const lines = e.value.split('\n');
    const tw = Math.max(...lines.map(l => meas.measureText(l).width)) + 14 * z;
    const W = this.scroller.clientWidth;
    const w = Math.max(rc.w + 1, Math.min(W - rc.x - 4, tw));
    const h = Math.max(rc.h + 1, lines.length * px * 1.25 + 8 * z);
    e.style.transform = `translate(${rc.x - 1}px, ${rc.y - 1}px)`;
    e.style.width = `${w}px`;
    e.style.height = `${h}px`;
    e.style.lineHeight = `${px * 1.25}px`;
    e.style.padding = `${Math.max(1, (rc.h - px * 1.25) / 2 - 1)}px ${4 * z}px 0`;
    this.suggest.style.transform = `translate(${rc.x - 1}px, ${rc.y + h + 2}px)`;
    this.hint.style.transform = `translate(${rc.x - 1}px, ${rc.y + h + 2}px)`;
  }

  updateSuggest() {
    const inp = this.activeInput();
    const v = inp.value, pos = inp.selectionStart ?? v.length;
    if (!v.startsWith('=')) { this.hideSuggest(); this.hint.hidden = true; return; }
    const before = v.slice(0, pos);
    const m = /(?:^=|[=(,;+\-*/^&<>\s])([\p{L}][\p{L}\d.]*)$/u.exec(before);
    if (m && m[1].length >= 1 && !/^\$?[A-Za-z]{1,3}\$?\d+$/.test(m[1])) {
      const pre = m[1].toUpperCase();
      const starts = LOCAL_NAMES.filter(([f]) => f.startsWith(pre));
      // SUM finds SUMME in German too, and Swiss or old keyboards may lack Ä or É
      const list = (starts.length ? starts : LOCAL_NAMES.filter(([f, en]) => en.startsWith(pre) || plain(f).startsWith(plain(pre)))).slice(0, 8).map(x => x[0]);
      if (list.length && !(list.length === 1 && list[0] === pre)) {
        this.suggest.replaceChildren(...list.map((f, i) => el(`div.sg-item${i === 0 ? '.on' : ''}`, { dataset: { fn: f }, onpointerdown: ev => { ev.preventDefault(); this.acceptSuggestion(f); } }, el('b', f), signature(f) ? el('span', signature(f).replace(/^[^(]+/, '')) : null)));
        this.suggest.hidden = false;
        this.suggestPrefix = m[1];
        this.hint.hidden = true;
        return;
      }
    }
    this.hideSuggest();
    // Signature hint for the function the caret is in
    let depth = 0, fn = null;
    for (let i = before.length - 1; i >= 0; i--) {
      const ch = before[i];
      if (ch === ')') depth++;
      else if (ch === '(') { if (depth === 0) { const mm = /(\p{L}[\p{L}\d.]*)$/u.exec(before.slice(0, i)); fn = mm?.[1]?.toUpperCase(); break; } depth--; }
    }
    if (fn && signature(fn)) { this.hint.textContent = signature(fn); this.hint.hidden = false; }
    else this.hint.hidden = true;
  }
  hideSuggest() { this.suggest.hidden = true; }
  acceptSuggestion(fn) {
    const inp = this.activeInput();
    const pos = inp.selectionStart;
    const start = pos - (this.suggestPrefix?.length || 0);
    inp.value = `${inp.value.slice(0, start)}${fn}(${inp.value.slice(pos)}`;
    const np = start + fn.length + 1;
    inp.setSelectionRange(np, np);
    if (inp === this.editor) this.fbInput.value = inp.value; else this.editor.value = inp.value;
    this.hideSuggest();
    this.afterTextChange();
  }

  /** Write the edited text into the cell and move by (dr, dc). all = fill the whole selection (Ctrl+Enter). */
  commitEdit(dr = 1, dc = 0, { all = false, keepFocus = false } = {}) {
    const ed = this.editing;
    if (!ed) return;
    const doc = this.doc;
    let text = this.editor.value;
    if (text.startsWith('=')) text = autoClose(text);
    if (text.startsWith('+') && /^\+[\d(A-Za-z]/.test(text) && !/^\+[\d.,\s]+$/.test(text)) text = `=${text.slice(1)}`;
    const sheet = doc.sheetById(ed.sheetId) || doc.sheet;
    // Validation
    const v = this.validationAt(ed.r, ed.c, sheet);
    if (v && text !== '' && !this.validInput(v, text)) {
      toast(v.type === 'list' ? t('Pick a value from the list.') : t('The value must be between {a} and {b}.', { a: v.min === '' ? '−∞' : v.min, b: v.max === '' ? '∞' : v.max }), { kind: 'warn' });
      return;
    }
    this.endEdit();
    const changed = text !== ed.original;
    if (all && (doc.selection.r1 !== doc.selection.r2 || doc.selection.c1 !== doc.selection.c2)) {
      const sel = { ...doc.selection };
      doc.change('Fill selection', () => { for (let r = sel.r1; r <= sel.r2; r++) for (let c = sel.c1; c <= sel.c2; c++) { if (text.startsWith('=')) { doc.input(r, c, text, sheet); } else doc.input(r, c, text, sheet); } });
      if (text.startsWith('=')) doc.change('Fill selection', () => { const f = fromLocal(text.slice(1)); for (let r = sel.r1; r <= sel.r2; r++) for (let c = sel.c1; c <= sel.c2; c++) doc.enter(r, c, `=${this.formulaMod.shiftFormula(f, r - ed.r, c - ed.c)}`, sheet); });
    } else if (changed) {
      doc.change('Typing', () => doc.input(ed.r, ed.c, text, sheet));
    }
    if (doc.activeSheetId !== ed.sheetId) this.showSheet(ed.sheetId);
    if (dr || dc) {
      const sel = doc.selection;
      if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) this.moveInSelection(dr, dc);
      else {
        const m = doc.mergeAt(ed.r, ed.c);
        let r = ed.r, c = ed.c;
        if (m && dr > 0) r = m.r2;
        if (m && dc > 0) c = m.c2;
        if (dc && this.tabStart == null) this.tabStart = ed.c;
        if (dr && this.tabStart != null) { c = this.tabStart; this.tabStart = null; }
        this.selectCell(Math.max(0, this.stepRow(r, dr)), Math.max(0, this.stepCol(c, dc)));
      }
    } else this.updateFormulaBar();
    if (!keepFocus) this.focusGrid();
  }

  typedNumber(text) { const v = this.formulaMod.parseInput(text, typing()).value; return typeof v === 'number' ? v : null; }

  validInput(v, text) {
    if (v.xl?.soft) return true;   // the file only gives a hint
    if (v.type === 'list') {
      if (!v.list?.length && !this.listRange(v)) return true;   // a formula picks the list: not for us to judge
      const vals = this.listValues(v).map(x => x.toLowerCase());
      return text.startsWith('=') || vals.includes(text.toLowerCase());
    }
    if (v.type === 'number') {
      if (text.startsWith('=')) return true;
      const n = this.typedNumber(text);
      if (n === null) return false;
      if (v.min !== '' && v.min != null && n < +v.min) return false;
      if (v.max !== '' && v.max != null && n > +v.max) return false;
    }
    return true;
  }

  cancelEdit() {
    if (!this.editing) return;
    this.endEdit();
    this.updateFormulaBar();
    this.focusGrid();
  }

  endEdit() {
    this.editing = null;
    this.editRefs = null;
    this.pointing = null; this.pointCursor = null; this.pointAnchor = null;
    this.editor.value = '';
    this.editor.classList.remove('on');
    this.root.classList.remove('is-editing');
    this.fbar.classList.remove('editing');
    this.hideSuggest();
    this.hint.hidden = true;
    this.positionEditor();
    this.requestRender();
    emit('edit-state', false);
  }

  // ─── Clipboard ─────────────────────────────────────────────────────────────

  onCopy(e, cut) {
    if (this.editing) return;
    e.preventDefault();
    emit('copy', { cut, clipboardData: e.clipboardData });
  }
  onPaste(e) {
    if (this.editing) return;
    e.preventDefault();
    emit('paste', { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') });
  }

  // ─── Helpers for others ────────────────────────────────────────────────────

  /** Best width for a column (double-click on its edge). */
  fitWidth(c, sheet = this.sheet) {
    const meas = this.measure || (this.measure = document.createElement('canvas').getContext('2d'));
    let w = 30;
    for (const [k, cell] of sheet.cells) {
      const i = k.indexOf(':');
      if (+k.slice(i + 1) !== c) continue;
      if (cell.raw == null && cell.formula == null) continue;
      const st = cell.style || {};
      meas.font = `${st.i ? 'italic ' : ''}${st.b ? '600 ' : ''}${st.size ? st.size * 4 / 3 : BASE_FONT_PX}px ${FONT}`;
      const r = +k.slice(0, i);
      if (this.doc.mergeAt(r, c, sheet)) continue;
      const text = formatRender(cell.value, cell.fmt).text;
      const tw = Math.max(...String(text).split('\n').map(l => meas.measureText(l).width)) + 14 + (sheet.filter && r === sheet.filter.r1 ? 20 : 0);
      if (tw > w) w = tw;
    }
    return Math.min(600, Math.ceil(w));
  }
  fitHeight(r, sheet = this.sheet) {
    const meas = this.measure || (this.measure = document.createElement('canvas').getContext('2d'));
    let h = DEFAULT_ROW_H;
    for (const [k, cell] of sheet.cells) {
      const i = k.indexOf(':');
      if (+k.slice(0, i) !== r) continue;
      const st = cell.style || {};
      const px = st.size ? st.size * 4 / 3 : BASE_FONT_PX;
      let lines = String(formatRender(cell.value, cell.fmt).text).split('\n').length;
      if (st.wrap) { meas.font = `${st.b ? '600 ' : ''}${px}px ${FONT}`; const c = +k.slice(i + 1); lines = wrapLines(meas, formatRender(cell.value, cell.fmt).text, (sheet.colWidths[c] ?? DEFAULT_COL_W) - 8).length; }
      h = Math.max(h, Math.ceil(lines * px * 1.25 + 9));
    }
    return Math.min(400, h);
  }
}

// ─── Small helpers ────────────────────────────────────────────────────────────

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function wrapLines(g, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (g.measureText(test.trimEnd()).width > maxW && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = test;
      // Very long words break anywhere
      while (g.measureText(line).width > maxW && line.length > 1) {
        let k = line.length - 1;
        while (k > 1 && g.measureText(line.slice(0, k)).width > maxW) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

function mix(a, b, t) {
  const p = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const A = p(a), B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}

function insertAtCaret(inp, text) {
  const s = inp.selectionStart, e = inp.selectionEnd;
  inp.value = inp.value.slice(0, s) + text + inp.value.slice(e);
  inp.setSelectionRange(s + text.length, s + text.length);
}

/** Adds missing closing brackets and quotes, as Excel does on Enter. */
/** The address behind a cell: set by hand, from =HYPERLINK(), or a web address typed as text. */
function linkOf(cell) {
  if (!cell) return null;
  if (cell.link) return cell.link;
  if (cell.formula && /^HYPERLINK\(\s*"/i.test(cell.formula)) return /^HYPERLINK\(\s*"([^"]+)"/i.exec(cell.formula)?.[1] || null;
  return cell.formula == null && typeof cell.value === 'string' && /^(https?:\/\/|mailto:)\S+$/i.test(cell.value) ? cell.value : null;
}

const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '');
let LOCAL_NAMES = [];
/** Function names in the language in use, sorted: [shown, English]. */
export function refreshNames() { LOCAL_NAMES = FUNCTION_NAMES.map(n => [localFn(n), n]).sort((a, b) => a[0].localeCompare(b[0])); }
refreshNames();
const signature = f => localSignature(SIGNATURES[englishFn(f)]);

function autoClose(text) {
  let depth = 0, q = false;
  for (const ch of text) { if (ch === '"') q = !q; else if (!q && ch === '(') depth++; else if (!q && ch === ')') depth--; }
  return text + (q ? '"' : '') + ')'.repeat(Math.max(0, depth));
}

export { sortCompare, valueText };
