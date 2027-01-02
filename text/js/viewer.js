// viewer.js
// The workspace of Text Studio:
//  - CodeEditor: a fast line-numbered editor. A transparent <textarea> on top
//    does all the typing, selection, IME and touch handling the browser is good
//    at; a highlighted copy of the visible lines is drawn underneath it.
//    Without word wrap only the visible lines are rendered, so large files stay
//    fast. Active line, bracket pairs, find matches and occurrences of the
//    selected word are decorations on those lines.
//  - FindBar: inline find / replace with regex, case and whole-word toggles.
//  - MarkdownPreview: live preview in a sandboxed frame (no scripts run).
//  - DiffView: two inputs and a live side-by-side or inline diff with
//    character-level marks, collapsed unchanged lines and change navigation.
//  - Viewer: switches between editor, Markdown split and diff for the tab.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, toast, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { indentText } from './doc.js';
import { marked as loadMarked } from './lib.js';

const PAIRS = { '(': ')', '[': ']', '{': '}' };
const CLOSE = { ')': '(', ']': '[', '}': '{' };
const MAX_WRAP_LINES = 20000;
// A browser lays out a whole text field again for every key. Above this many lines the field therefore
// holds only the lines around the visible ones (see "window" below).
const BIG_LINES = 4000, WINDOW = 300;

let charW = 0, charWFont = '';
function measureChar(font) {
  if (charW && charWFont === font) return charW;
  const s = el('span', { style: { font, position: 'absolute', visibility: 'hidden', whiteSpace: 'pre' } }, 'x'.repeat(200));
  document.body.append(s);
  charW = s.getBoundingClientRect().width / 200 || 8;
  charWFont = font;
  s.remove();
  return charW;
}

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\ud800-\udbff]/g;
function visualCols(line, tab) {
  let cols = line.length;
  if (line.includes('\t')) { cols = 0; for (const c of line) cols += c === '\t' ? tab - (cols % tab) : 1; }
  const w = line.match(WIDE);
  return cols + (w ? w.length : 0);
}

// ─── CodeEditor ───────────────────────────────────────────────────────────────

export class CodeEditor {
  /**
   * opts.get(): { text, language, selection, ... } source of truth accessor
   * opts.field: 'text' | 'diffRightText' — which field of the doc it edits
   */
  constructor({ field = 'text', placeholder = '', label = 'Text editor', onCaret = null, onFocus = null } = {}) {
    this.field = field;
    this.onCaret = onCaret;
    this.onFocusCb = onFocus;
    this.doc = null;
    this.root = el('div.ed', { dataset: { field } });
    this.inner = el('div.ed-inner');
    this.layer = el('div.ed-layer', { 'aria-hidden': 'true' });
    this.ta = el('textarea.ed-ta', { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', 'aria-label': t(label), placeholder: t(placeholder), 'data-gramm': 'false' });
    this.inner.append(this.layer, this.ta);
    this.root.append(this.inner);
    this.find = null;          // { re, matches:[{from,to}], current }
    this.decoCache = null;
    this.rendered = { first: 0, last: -1 };
    this.lastSel = { start: 0, end: 0 };
    this.statesVersion = -1;
    this.bindEvents();
    this.bindWindow();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.root);
  }

  get text() { return this.doc ? this.doc[this.field] : ''; }
  get selKey() { return this.field === 'text' ? 'selection' : 'rightSelection'; }
  get language() { return this.doc?.language || 'plain'; }

  setDoc(doc) {
    this.doc = doc;
    this.statesVersion = -1;
    this.find = this.find ? { ...this.find, matches: null } : null;
    this.win = null;
    if (!doc) { this.ta.value = ''; this.layer.replaceChildren(); return; }
    this.applySettings();
    this.fill();
    const sel = doc[this.selKey] || { start: 0, end: 0 };
    this.setSelection(sel.start, sel.end, false);
    this.root.scrollTop = this.field === 'text' ? doc.scrollTop || 0 : 0;
    this.root.scrollLeft = 0;
    this.render(true);
  }

  /** Called when the doc changed from outside (undo, transforms, settings). */
  sync() {
    if (!this.doc) return;
    this.applySettings();
    if (this.win || this.isBig() || this.ta.value !== this.text) {
      const sel = this.doc[this.selKey];
      this.fill();
      if (sel) this.setSelection(Math.min(sel.start, this.text.length), Math.min(sel.end, this.text.length), false);
    }
    if (this.find) this.find.matches = null;
    this.render(true);
  }

  applySettings() {
    const ed = state.opts.editor;
    const mobile = document.body.classList.contains('mobile');
    const fs = mobile ? Math.max(16, ed.fontSize) : ed.fontSize;
    const lh = Math.round(fs * 1.6);
    const tab = this.doc?.indent?.startsWith('spaces:') ? +this.doc.indent.split(':')[1] : ed.tabSize;
    this.wrap = !!this.doc?.wordWrap && this.doc.lines.length <= MAX_WRAP_LINES;
    this.fs = fs; this.lh = lh; this.tab = tab;
    this.root.style.setProperty('--fs', `${fs}px`);
    this.root.style.setProperty('--lh', `${lh}px`);
    this.root.style.setProperty('--tab', tab);
    this.root.classList.toggle('wrap', this.wrap);
    this.ta.setAttribute('wrap', this.wrap ? 'soft' : 'off');
    this.font = `${fs}px ${getComputedStyle(this.root).getPropertyValue('--mono') || 'monospace'}`;
  }

  // ── window ──
  // Large files: this.win = { a, b, off, end } says which lines [a, b) and which part of the text the
  // field holds. The selection may reach beyond it, so this.vsel keeps the real one and the field shows
  // the part inside; this.shown remembers what was put there, to tell the user's own changes apart.

  isBig() { return !this.wrap && this.lineCount > BIG_LINES; }

  /** Put the text, or the part of it around the visible lines, into the field. */
  fill(first = Math.floor((this.root.scrollTop || 0) / (this.lh || 20)), last = first + 60) {
    const ta = this.ta;
    if (!this.isBig()) {
      this.win = null;
      ta.style.top = '';
      if (ta.value !== this.text) ta.value = this.text;
      return;
    }
    const n = this.lineCount, starts = this.lineStarts();
    const b = Math.min(n, Math.max(first, last) + WINDOW), a = Math.max(0, Math.min(first, b - 1) - WINDOW);
    this.win = { a, b, off: starts[a], end: b < n ? starts[b] - 1 : this.text.length };
    ta.value = this.text.slice(this.win.off, this.win.end);
    ta.style.top = `${a * this.lh}px`;
    this.showSelection();
  }

  /** Move the window when the visible lines come near its edge. */
  moveWindow(first, last) {
    if (!this.win || this.composing) return;
    const { a, b } = this.win, n = this.lineCount, near = 60;
    if ((first - near < a && a > 0) || (last + near > b && b < n)) {
      const { start, end, dir } = this.getSelection();
      this.fill(first, last);
      this.vsel = { start, end, dir };
      this.showSelection();
      if (this.drag) this.drag.own = true;             // the browser's own dragging ended with the old text
    }
  }

  showSelection() {
    if (!this.win || !this.vsel) return;
    const { off, end } = this.win, v = this.vsel, clamp = x => Math.max(off, Math.min(end, x)) - off;
    this.shown = { s: clamp(v.start), e: clamp(v.end) };
    this.ta.setSelectionRange(this.shown.s, this.shown.e, v.dir === 'backward' ? 'backward' : 'forward');
  }

  /** Is the whole selection inside the field, so that the browser can work with it? */
  selectionInside() { const v = this.getSelection(); return !this.win || (v.start >= this.win.off && v.end <= this.win.end); }

  /** The offset under a point of the window, for dragging a selection beyond the field. */
  offsetAtPoint(x, y) {
    const box = this.inner.getBoundingClientRect(), starts = this.lineStarts(), lines = this.lines();
    const i = Math.max(0, Math.min(lines.length - 1, Math.floor((y - box.top - 6) / this.lh)));
    const want = Math.max(0, Math.round((x - box.left - this.gutter - 10) / this.cw));
    let lo = 0, hi = lines[i].length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (visualCols(lines[i].slice(0, mid), this.tab) < want) lo = mid + 1; else hi = mid; }
    return starts[i] + lo;
  }

  bindWindow() {
    const ta = this.ta;
    ta.addEventListener('compositionstart', () => {
      if (!this.selectionInside()) { const { start, end } = this.getSelection(); this.replace(start, end, ''); }
      this.composing = true;
    });
    ta.addEventListener('compositionend', () => { this.composing = false; });
    for (const type of ['copy', 'cut']) ta.addEventListener(type, e => {
      if (!this.win || this.selectionInside()) return;
      const { start, end } = this.getSelection();
      e.preventDefault();
      e.clipboardData.setData('text/plain', this.text.slice(start, end));
      if (type === 'cut') this.replace(start, end, '', { label: 'Cut' });
    });
    const step = () => {
      const d = this.drag;
      if (!d) return;
      const box = this.root.getBoundingClientRect();
      if (d.anchor != null && (d.y < box.top || d.y > box.bottom)) d.own = true;
      if (d.own && d.y < box.top + 12) this.root.scrollTop -= 12 + (box.top + 12 - d.y);
      else if (d.own && d.y > box.bottom - 12) this.root.scrollTop += 12 + (d.y - box.bottom + 12);
      if (d.own) {
        const at = this.offsetAtPoint(d.x, Math.max(box.top, Math.min(box.bottom - 2, d.y)));
        if (at !== d.at) { d.at = at; this.setSelection(d.anchor, at, false); this.updateCaretDecor(); this.onCaret?.(this); }
      }
      d.raf = requestAnimationFrame(step);
    };
    const stop = () => { if (this.drag) cancelAnimationFrame(this.drag.raf); this.drag = null; };
    ta.addEventListener('pointerdown', e => {
      if (!this.win || e.pointerType !== 'mouse' || e.button !== 0) return;
      const d = this.drag = { x: e.clientX, y: e.clientY, own: false };
      // The browser sets the caret right after this event
      setTimeout(() => { const v = this.getSelection(); d.anchor = v.dir === 'backward' ? v.end : v.start; });
      d.raf = requestAnimationFrame(step);
    });
    window.addEventListener('pointermove', e => { if (this.drag) { if (e.buttons & 1) Object.assign(this.drag, { x: e.clientX, y: e.clientY }); else stop(); } });
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  }

  /** Keys that go further than the field reaches. Returns true when the key is dealt with. */
  windowKey(e, mod) {
    if (!this.win || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return false;
    const v = this.getSelection(), back = v.dir === 'backward';
    const anchor = back ? v.end : v.start, focus = back ? v.start : v.end, n = this.lineCount;
    const go = to => {
      e.preventDefault();
      this.doc.breakCoalescing();
      this.setSelection(e.shiftKey ? anchor : to, to);
      this.updateCaretDecor(); this.onCaret?.(this);
      return true;
    };
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); this.setSelection(0, this.text.length, false); this.updateCaretDecor(); this.onCaret?.(this); return true; }
    if (!e.altKey && ((mod && e.key === 'Home') || (isMac && mod && e.key === 'ArrowUp'))) return go(0);
    if (!e.altKey && ((mod && e.key === 'End') || (isMac && mod && e.key === 'ArrowDown'))) return go(this.text.length);
    if (!mod && !e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
      const { line, col } = this.posAt(focus), page = Math.max(1, Math.floor(this.root.clientHeight / this.lh) - 1);
      const to = Math.max(0, Math.min(n - 1, line + (e.key === 'PageUp' ? -page : page)));
      return go(this.lineStarts()[to] + Math.min(col, this.lines()[to].length));
    }
    // Any other key works at the caret: bring the lines around it into the field
    if (!mod && !e.altKey && !(v.start !== v.end && !this.selectionInside() && !/^Arrow|^Home$|^End$/.test(e.key))) {
      const { line } = this.posAt(focus), { a, b } = this.win;
      if ((line - 2 < a && a > 0) || (line + 2 >= b && b < n)) this.reveal(focus);
    }
    return false;
  }

  // ── geometry ──

  get lineCount() { return this.doc ? (this.field === 'text' ? this.doc.lines.length : this.rightLines().length) : 1; }

  rightLines() {
    if (this._rl && this._rlText === this.doc.diffRightText) return this._rl;
    this._rlText = this.doc.diffRightText;
    this._rl = this._rlText.split('\n');
    return this._rl;
  }

  lines() { return this.field === 'text' ? this.doc.lines : this.rightLines(); }

  lineStarts() {
    if (this.field === 'text') return this.doc.lineStarts();
    if (this._rs && this._rsText === this.doc.diffRightText) return this._rs;
    const s = [0]; const tx = this.doc.diffRightText;
    for (let i = tx.indexOf('\n'); i >= 0; i = tx.indexOf('\n', i + 1)) s.push(i + 1);
    this._rs = s; this._rsText = tx;
    return s;
  }

  posAt(offset) {
    const starts = this.lineStarts();
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return { line: lo, col: offset - starts[lo] };
  }

  maxCols() {
    if (this._mcText === this.text) return this._mc;
    const sp = this.field === 'text' && this.doc.lastSplice;
    if (this.win && sp && sp.version === this.doc.version && this._mcVersion === this.doc.beforeSplice) {
      // While typing the width only grows; it is measured again when the file is shown anew
      for (let i = sp.line; i < sp.line + sp.added; i++) this._mc = Math.max(this._mc, visualCols(this.lines()[i], this.tab));
      this._mcText = this.text; this._mcVersion = this.doc.version;
      return this._mc;
    }
    let m = 0;
    for (const l of this.lines()) { if (l.length * 2 < m) continue; const c = visualCols(l, this.tab); if (c > m) m = c; }
    this._mcText = this.text; this._mc = m; this._mcVersion = this.doc.version;
    return m;
  }

  states() {
    const key = `${this.language}|${this.text.length}|${this.doc.version}|${this.field}`;
    if (this._statesKey === key) return this._states;
    const sp = this.field === 'text' && this.doc.lastSplice;
    if (sp && sp.version === this.doc.version && this._statesVersion === this.doc.beforeSplice && this._statesLang === this.language && this.language !== 'csv') {
      this._states = ops.spliceStates(this.language, this.lines(), this._states, sp);
      this._statesKey = key; this._statesVersion = this.doc.version;
      return this._states;
    }
    this._states = ops.lineStates(this.language, this.lines(), this.language === 'csv' ? this.doc.csvDelim : ',');
    this._statesKey = key; this._statesVersion = this.doc.version; this._statesLang = this.language;
    return this._states;
  }

  layout() {
    if (!this.doc || !this.root.isConnected) return;
    this.render(true);
  }

  render(full = false) {
    if (!this.doc) return;
    const lines = this.lines();
    const n = lines.length;
    const lh = this.lh;
    const digits = Math.max(2, String(n).length);
    const cw = measureChar(this.font);
    const gutter = Math.ceil(digits * cw + 22);
    this.root.style.setProperty('--gutter', `${gutter}px`);
    this.gutter = gutter; this.cw = cw;
    const padTop = 6, padBottom = Math.max(60, Math.round(this.root.clientHeight * 0.4));
    if (this.wrap) {
      this.inner.style.width = '';
      this.ta.style.width = '100%';
      // All lines are in the DOM; only those near the viewport are highlighted
      const top = this.root.scrollTop;
      const firstGuess = Math.max(0, Math.floor(top / lh) - 200);
      const lastGuess = Math.min(n - 1, Math.floor((top + this.root.clientHeight) / lh) + 400);
      if (full || this.rendered.first > firstGuess || this.rendered.last < Math.min(lastGuess, n - 1) || this.rendered.n !== n) {
        const hlFrom = full ? firstGuess : Math.max(0, firstGuess - 200), hlTo = lastGuess + 200;
        const states = this.states();
        let h = '';
        for (let i = 0; i < n; i++) h += this.lineHtml(i, lines[i], i >= hlFrom && i <= hlTo ? states[i] : null);
        this.layer.innerHTML = h;
        this.layer.style.paddingTop = `${padTop}px`;
        this.layer.style.paddingBottom = `${padBottom}px`;
        this.rendered = { first: hlFrom, last: hlTo, n, all: true };
      }
      this.ta.style.height = `${this.layer.offsetHeight}px`;
    } else {
      const contentW = gutter + 10 + Math.ceil(this.maxCols() * cw) + 40;
      const w = Math.max(contentW, this.root.clientWidth);
      this.inner.style.width = `${w}px`;
      this.ta.style.width = `${w}px`;
      const total = padTop + n * lh + padBottom;
      this.layer.style.height = `${total}px`;
      const top = this.root.scrollTop;
      const first = Math.max(0, Math.floor((top - padTop) / lh) - 10);
      const last = Math.min(n - 1, Math.ceil((top + this.root.clientHeight) / lh) + 10);
      this.moveWindow(first, last);
      const w0 = this.win;
      this.ta.style.height = `${!w0 ? total : w0.b >= n ? total - w0.a * lh : padTop + (w0.b - w0.a) * lh}px`;
      if (full || first < this.rendered.first || last > this.rendered.last || this.rendered.all) {
        const a = Math.max(0, first - 40), b = Math.min(n - 1, last + 40);
        const states = this.states();
        let h = `<div class="sp" style="height:${padTop + a * lh}px"></div>`;
        for (let i = a; i <= b; i++) h += this.lineHtml(i, lines[i], states[i]);
        this.layer.innerHTML = h;
        this.layer.style.paddingTop = '0';
        this.layer.style.paddingBottom = '0';
        this.rendered = { first: a, last: b, n, all: false };
      }
    }
    this.updateCaretDecor(true);
  }

  lineHtml(i, line, st) {
    const cls = i === this.curLine ? 'ln cur' : 'ln';
    const decos = this.decosFor(i, line);
    let body;
    if (st === null) body = decos.length ? ops.tokensToHtml([{ t: line, c: '' }], decos) : ops.escapeHtml(line);
    else {
      const r = ops.tokenizeLine(this.language, line, st, i, this.language === 'csv' ? this.doc.csvDelim : ',');
      body = ops.tokensToHtml(r.tokens, decos);
    }
    return `<div class="${cls}" data-i="${i}"><span class="no">${i + 1}</span><span class="tx">${body || ''}​</span></div>`;
  }

  patchLine(i) {
    if (i < 0 || i >= this.lineCount) return;
    const node = this.layer.querySelector(`.ln[data-i="${i}"]`);
    if (!node) return;
    const st = this.rendered.all && (i < this.rendered.first || i > this.rendered.last) ? null : this.states()[i];
    const tmp = document.createElement('div');
    tmp.innerHTML = this.lineHtml(i, this.lines()[i], st);
    node.replaceWith(tmp.firstChild);
  }

  // ── decorations ──

  decosFor(i, line) {
    const out = [];
    const starts = this.lineStarts();
    const ls = starts[i], le = ls + line.length;
    if (this.find?.re) {
      const ms = this.findMatches();
      // binary search the first match ending after the line start
      let lo = 0, hi = ms.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ms[mid].to <= ls && !(ms[mid].from === ms[mid].to && ms[mid].from === ls)) lo = mid + 1; else hi = mid; }
      for (let k = lo; k < ms.length && ms[k].from <= le; k++) {
        const m = ms[k];
        const from = Math.max(m.from, ls) - ls, to = Math.min(m.to, le) - ls;
        if (to < from) continue;
        out.push({ from, to: Math.max(to, from), cls: k === this.find.current ? 'fm fm-cur' : 'fm' });
      }
    }
    if (this.occ && line.includes(this.occ.word)) {
      const w = this.occ.word;
      for (let p = line.indexOf(w); p >= 0; p = line.indexOf(w, p + w.length)) {
        const before = line[p - 1], after = line[p + w.length];
        if ((before && /[\p{L}\p{N}_$]/u.test(before)) || (after && /[\p{L}\p{N}_$]/u.test(after))) continue;
        if (ls + p === this.occ.at) continue;
        out.push({ from: p, to: p + w.length, cls: 'occ' });
      }
    }
    if (this.brackets) for (const b of this.brackets) if (b >= ls && b < le) out.push({ from: b - ls, to: b - ls + 1, cls: 'bm' });
    return out;
  }

  findMatches() {
    if (!this.find?.re) return [];
    if (!this.find.matches || this.find.text !== this.text) {
      this.find.matches = ops.findAll(this.text, this.find.re, 50000);
      this.find.text = this.text;
    }
    return this.find.matches;
  }

  setFind(re) {
    this.find = re ? { re, matches: null, current: -1 } : null;
    this.render(true);
    return this.find ? this.findMatches() : [];
  }

  updateCaretDecor(force = false) {
    if (!this.doc) return;
    const { start, end } = this.getSelection();
    const pos = this.posAt(end);
    const oldLine = this.curLine, oldBr = this.brackets || [], oldOcc = this.occ;
    this.curLine = pos.line;
    // matching bracket
    this.brackets = null;
    if (start === end) {
      const tx = this.text;
      let at = -1;
      if (PAIRS[tx[end]] || CLOSE[tx[end]]) at = end;
      else if (PAIRS[tx[end - 1]] || CLOSE[tx[end - 1]]) at = end - 1;
      if (at >= 0) {
        const ch = tx[at];
        const open = PAIRS[ch] ? ch : CLOSE[ch], close = PAIRS[open];
        const dir = PAIRS[ch] ? 1 : -1;
        let depth = 0;
        for (let k = at, steps = 0; k >= 0 && k < tx.length && steps < 200000; k += dir, steps++) {
          if (tx[k] === open) depth += dir; else if (tx[k] === close) depth -= dir;
          if (depth === 0) { this.brackets = [at, k]; break; }
        }
      }
    }
    // other occurrences of a selected word
    this.occ = null;
    if (end > start && end - start <= 80) {
      const w = this.text.slice(start, end);
      if (/^[\p{L}\p{N}_$-]+$/u.test(w)) this.occ = { word: w, at: start };
    }
    if (force) return this.setCurClass(oldLine);
    const touched = new Set([oldLine, this.curLine]);
    for (const b of [...oldBr, ...(this.brackets || [])]) touched.add(this.posAt(b).line);
    if ((oldOcc?.word !== this.occ?.word) && (oldOcc || this.occ)) { this.render(true); return; }
    for (const i of touched) if (i !== undefined) this.patchLine(i);
  }

  setCurClass() {
    this.layer.querySelectorAll('.ln.cur').forEach(n => { if (+n.dataset.i !== this.curLine) n.classList.remove('cur'); });
    this.layer.querySelector(`.ln[data-i="${this.curLine}"]`)?.classList.add('cur');
  }

  // ── selection ──

  getSelection() {
    const s = this.ta.selectionStart, e = this.ta.selectionEnd, dir = this.ta.selectionDirection;
    if (!this.win) return { start: s, end: e, dir };
    const v = this.vsel || { start: 0, end: 0 }, { off, end } = this.win;
    if (this.shown && s === this.shown.s && e === this.shown.e) return { dir: 'forward', ...v };
    // The user changed it. When they made a selection longer that began outside the field, it still begins there.
    const anchor = v.dir === 'backward' ? v.end : v.start, edge = anchor < off ? 0 : anchor > end ? end - off : -1;
    const back = dir === 'backward', from = back ? e : s, to = (back ? s : e) + off;
    this.vsel = s !== e && edge >= 0 && from === edge
      ? { start: Math.min(anchor, to), end: Math.max(anchor, to), dir: to < anchor ? 'backward' : 'forward' }
      : { start: s + off, end: e + off, dir };
    this.shown = { s, e };
    return { ...this.vsel };
  }

  setSelection(start, end = start, reveal = true) {
    if (this.win) { this.vsel = { start: Math.min(start, end), end: Math.max(start, end), dir: start > end ? 'backward' : 'forward' }; this.showSelection(); }
    else this.ta.setSelectionRange(Math.min(start, end), Math.max(start, end), start > end ? 'backward' : 'forward');
    this.lastSel = { start: Math.min(start, end), end: Math.max(start, end) };
    if (this.doc) this.doc[this.selKey] = { ...this.lastSel };
    if (reveal) this.reveal(end);
  }

  focus() { this.ta.focus({ preventScroll: true }); }

  /** Scroll so that the offset is visible (centered when far away). */
  reveal(offset, { center = false } = {}) {
    if (!this.doc) return;
    const { line, col } = this.posAt(offset);
    let y;
    if (this.wrap) {
      const node = this.layer.querySelector(`.ln[data-i="${line}"]`);
      y = node ? node.offsetTop : line * this.lh;
      const tx = this.lines()[line] || '';
      // rough position inside a wrapped line
      const perRow = Math.max(10, Math.floor((this.root.clientWidth - this.gutter - 24) / this.cw));
      y += Math.floor(visualCols(tx.slice(0, col), this.tab) / perRow) * this.lh;
    } else y = 6 + line * this.lh;
    const h = this.root.clientHeight;
    const top = this.root.scrollTop;
    if (center && (y < top || y + this.lh > top + h)) this.root.scrollTop = Math.max(0, y - h / 2);
    else if (y < top + 4) this.root.scrollTop = Math.max(0, y - 8);
    else if (y + this.lh > top + h - 8) this.root.scrollTop = y + this.lh - h + 16;
    if (!this.wrap) {
      const x = this.gutter + 10 + visualCols((this.lines()[line] || '').slice(0, col), this.tab) * this.cw;
      const left = this.root.scrollLeft, w = this.root.clientWidth;
      if (x < left + this.gutter + 10) this.root.scrollLeft = Math.max(0, x - this.gutter - 40);
      else if (x > left + w - 30) this.root.scrollLeft = x - w + 60;
    }
    this.render();
  }

  // ── editing ──

  /** Replace [start, end) with text as one undoable step. */
  replace(start, end, insert, { label = 'Typing', selStart, selEnd, coalesce = null } = {}) {
    const doc = this.doc;
    const before = this.getSelection();
    const newText = this.text.slice(0, start) + insert + this.text.slice(end);
    const s = selStart ?? start + insert.length, e = selEnd ?? s;
    const field = this.field;
    doc.change(label, d => { d[field] = newText; }, { coalesce, selBefore: { start: before.start, end: before.end }, reason: 'local', splice: this.win && field === 'text' ? { start, end, insert } : null });
    if (this.win || this.isBig()) { const at = this.posAt(s).line; const a = Math.floor(this.root.scrollTop / this.lh); this.fill(Math.abs(at - a) < 400 ? a : at); } else this.ta.value = newText;
    this.setSelection(s, e);
    doc[this.selKey] = { start: Math.min(s, e), end: Math.max(s, e) };
    this.afterLocalEdit();
  }

  afterLocalEdit() {
    if (this.find) this.find.matches = null;
    this.render(true);
    this.reveal(this.getSelection().end);
    this.onCaret?.(this);
  }

  bindEvents() {
    const ta = this.ta;
    let lastInputType = '';
    ta.addEventListener('beforeinput', e => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
        emit(e.inputType === 'historyUndo' ? 'cmd:undo' : 'cmd:redo');
      }
      const sel = this.getSelection();
      this.selBeforeInput = { start: sel.start, end: sel.end };
      // The browser only knows the part in the field: a longer selection is replaced here
      if (this.win && !this.selectionInside() && e.cancelable && !/^history/.test(e.inputType)) {
        e.preventDefault();
        const del = e.inputType.startsWith('delete');
        if (del && sel.start === sel.end) { if (/Forward/.test(e.inputType)) sel.end = Math.min(this.text.length, sel.end + 1); else sel.start = Math.max(0, sel.start - 1); }
        const text = del ? '' : (e.data ?? e.dataTransfer?.getData('text/plain') ?? (/^insert(LineBreak|Paragraph)$/.test(e.inputType) ? '\n' : ''));
        this.doc.breakCoalescing();
        this.replace(sel.start, sel.end, text.replace(/\r\n?/g, '\n'), { label: del ? 'Delete' : e.inputType === 'insertFromPaste' ? 'Paste' : 'Typing' });
      }
    });
    ta.addEventListener('input', e => {
      if (!this.doc) return;
      const type = e.inputType || 'insertText';
      let label = 'Typing', coalesce = 'type';
      if (type === 'insertFromPaste') { label = 'Paste'; coalesce = null; }
      else if (type === 'deleteByCut') { label = 'Cut'; coalesce = null; }
      else if (type === 'insertFromDrop' || type === 'deleteByDrag') { label = 'Move text'; coalesce = null; }
      else if (type.startsWith('delete')) { coalesce = 'delete'; label = 'Delete'; }
      if (type === 'insertLineBreak' || (lastInputType && lastInputType !== type && coalesce)) this.doc.breakCoalescing();
      lastInputType = type;
      const field = this.field;
      let value = ta.value, sel = { start: ta.selectionStart, end: ta.selectionEnd }, splice = null;
      if (this.win) {
        const { off, end } = this.win, was = this.text.slice(off, end);
        let p = 0, q = 0;
        const max = Math.min(was.length, value.length);
        while (p < max && was.charCodeAt(p) === value.charCodeAt(p)) p++;
        while (q < max - p && was.charCodeAt(was.length - 1 - q) === value.charCodeAt(value.length - 1 - q)) q++;
        splice = { start: off + p, end: off + was.length - q, insert: value.slice(p, value.length - q) };
        this.win.end = off + value.length;
        value = this.text.slice(0, off) + value + this.text.slice(end);
        this.shown = { s: sel.start, e: sel.end };
        sel = { start: sel.start + off, end: sel.end + off };
        this.vsel = { ...sel, dir: 'forward' };
      }
      const wasEmpty = this.text === '';
      this.doc.change(label, d => { d[field] = value; }, { coalesce, selection: null, selBefore: this.selBeforeInput || this.lastSel, reason: 'local', splice: field === 'text' ? splice : null });
      this.doc[this.selKey] = sel;
      this.lastSel = sel;
      if (this.win) this.win.b = this.win.end >= this.text.length ? this.lineCount : this.posAt(this.win.end).line + 1;
      else if (this.isBig() && !e.isComposing) { this.fill(this.posAt(sel.end).line); this.setSelection(sel.start, sel.end, false); }
      if (field === 'text' && wasEmpty && type === 'insertFromPaste') emit('pasted-into-empty', this.doc);
      this.afterLocalEdit();
    });
    ta.addEventListener('keydown', e => this.onKey(e));
    const selChanged = () => {
      if (document.activeElement !== ta || !this.doc) return;
      const { start, end } = this.getSelection(), s = { start, end };
      if (s.start === this.lastSel.start && s.end === this.lastSel.end) return;
      if (Math.abs(s.end - this.lastSel.end) > 1 || s.start !== s.end) this.doc.breakCoalescing();
      this.lastSel = s;
      this.doc[this.selKey] = s;
      this.updateCaretDecor();
      this.onCaret?.(this);
    };
    document.addEventListener('selectionchange', selChanged);
    ta.addEventListener('select', selChanged);
    ta.addEventListener('focus', () => { this.root.classList.add('focused'); this.onFocusCb?.(this); });
    ta.addEventListener('blur', () => this.root.classList.remove('focused'));
    let raf = 0;
    this.root.addEventListener('scroll', () => {
      if (this.field === 'text' && this.doc) this.doc.scrollTop = this.root.scrollTop;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { this.render(); emit('editor-scroll', this); });
    });
    // A textarea that has grown wider than its box scrolls itself; keep it still
    ta.addEventListener('scroll', () => { if (ta.scrollTop || ta.scrollLeft) { ta.scrollTop = 0; ta.scrollLeft = 0; } });
  }

  onKey(e) {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (this.doc && this.windowKey(e, mod)) return;
    const ta = this.ta;
    const { start, end } = this.getSelection();
    const unit = indentText(this.doc?.indent || 'spaces:2');
    if (e.key === 'Tab' && !mod && !e.altKey) {
      if (!this.doc) return;
      e.preventDefault();
      if (start === end && !e.shiftKey) { this.doc.breakCoalescing(); this.replace(start, end, unit === '\t' ? '\t' : ' '.repeat(unit.length - (this.posAt(start).col % unit.length)), { label: 'Indent', coalesce: 'type' }); return; }
      this.indentLines(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'Enter' && !mod && !e.altKey && !e.isComposing) {
      if (!this.doc) return;
      e.preventDefault();
      const { line, col } = this.posAt(start);
      const tx = this.lines()[line] || '';
      const before = tx.slice(0, col);
      let ind = /^[\t ]*/.exec(tx)[0];
      if (ind.length > col) ind = ind.slice(0, col);
      const lastCh = before.trimEnd().slice(-1);
      const nextCh = this.text[end];
      let extra = '';
      if ('{[('.includes(lastCh) && lastCh || (this.language === 'python' && lastCh === ':') || (this.language === 'yaml' && lastCh === ':')) extra = this.language === 'yaml' ? '  ' : unit;
      // Markdown lists continue on the next line
      let bullet = '';
      if (this.language === 'markdown') {
        const m = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/.exec(tx);
        if (m) {
          if (tx.trim() === m[0].trim()) { this.replace(this.lineStarts()[line], end, '', { label: 'Typing' }); return; }
          bullet = m[3] ? `${+m[3] + 1}${m[4]}${m[5]}` : `${m[2]}${m[5]}`;
          if (m[6]) bullet += '[ ] ';
        }
      }
      this.doc.breakCoalescing();
      if (extra && PAIRS[lastCh] === nextCh) {
        const ins = `\n${ind}${extra}\n${ind}`;
        this.replace(start, end, ins, { label: 'Typing', selStart: start + 1 + ind.length + extra.length });
      } else this.replace(start, end, `\n${ind}${extra}${bullet}`, { label: 'Typing', coalesce: 'type' });
      return;
    }
    if (mod && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); this.toggleComment(); return; }
    if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (e.shiftKey) this.duplicateLines(e.key === 'ArrowDown' ? 1 : -1); else this.moveLines(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (mod && e.shiftKey && (e.key === 'K' || e.key === 'k')) { e.preventDefault(); this.deleteLines(); return; }
    if (mod && !e.shiftKey && (e.key === ']' || e.key === '[')) { e.preventDefault(); this.indentLines(e.key === ']' ? 1 : -1); return; }
    // Typing a bracket or quote with a selection wraps the selection
    if (!mod && !e.altKey && start !== end && ['(', '[', '{', '"', "'", '`', '*', '_'].includes(e.key) && !e.isComposing) {
      const close = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`', '*': '*', '_': '_' }[e.key];
      if ((e.key === '*' || e.key === '_') && this.language !== 'markdown') return;
      e.preventDefault();
      const inner = this.text.slice(start, end);
      this.replace(start, end, e.key + inner + close, { label: 'Typing', selStart: start + 1, selEnd: end + 1 });
      return;
    }
    if (e.key === 'Escape') emit('editor-escape', this);
    void ta;
  }

  selectedLineRange() {
    const starts = this.lineStarts();
    const { start, end } = this.getSelection();
    const a = this.posAt(start).line;
    let b = this.posAt(end).line;
    if (end > start && end === starts[b] && b > a) b--;
    const from = starts[a];
    const to = b + 1 < starts.length ? starts[b + 1] - 1 : this.text.length;
    return { a, b, from, to, lines: this.text.slice(from, to).split('\n') };
  }

  indentLines(dir) {
    const r = this.selectedLineRange();
    const unit = indentText(this.doc.indent);
    const { start, end } = this.getSelection();
    let firstDelta = 0, total = 0;
    const out = r.lines.map((l, k) => {
      let nl;
      if (dir > 0) nl = l.length || r.lines.length === 1 ? unit + l : l;
      else {
        const m = unit === '\t' ? /^(\t| {1,4})/.exec(l) : new RegExp(`^ {1,${unit.length}}|^\\t`).exec(l);
        nl = m ? l.slice(m[0].length) : l;
      }
      const d = nl.length - l.length;
      if (k === 0) firstDelta = d;
      total += d;
      return nl;
    });
    const s = Math.max(r.from, start + firstDelta), e = Math.max(s, end + total);
    this.replace(r.from, r.to, out.join('\n'), { label: dir > 0 ? 'Indent' : 'Outdent', selStart: start === end ? Math.max(r.from, start + firstDelta) : s, selEnd: start === end ? Math.max(r.from, start + firstDelta) : e });
  }

  toggleComment() {
    const lc = { javascript: '//', typescript: '//', json: '//', c: '//', cpp: '//', csharp: '//', java: '//', go: '//', rust: '//', php: '//', kotlin: '//', swift: '//', python: '#', shell: '#', ruby: '#', r: '#', yaml: '#', ini: ';', dockerfile: '#', sql: '--', lua: '--' }[this.language];
    const block = { html: ['<!--', '-->'], xml: ['<!--', '-->'], markdown: ['<!--', '-->'], css: ['/*', '*/'] }[this.language];
    if (!lc && !block) { toast(t('This language has no comments.')); return; }
    const r = this.selectedLineRange();
    const { start, end } = this.getSelection();
    let out;
    if (lc) {
      const nonBlank = r.lines.filter(l => l.trim());
      const all = nonBlank.length && nonBlank.every(l => l.trimStart().startsWith(lc));
      const minInd = Math.min(...nonBlank.map(l => /^\s*/.exec(l)[0].length));
      out = r.lines.map(l => {
        if (!l.trim()) return l;
        if (all) return l.replace(new RegExp(`^(\\s*)${lc.replace(/[/*]/g, '\\$&')} ?`), '$1');
        return `${l.slice(0, minInd)}${lc} ${l.slice(minInd)}`;
      });
    } else {
      const joined = r.lines.join('\n');
      const m = new RegExp(`^(\\s*)${block[0].replace(/[*]/g, '\\*')}\\s?([\\s\\S]*?)\\s?${block[1].replace(/[*]/g, '\\*')}(\\s*)$`).exec(joined);
      out = m ? [`${m[1]}${m[2]}${m[3]}`] : [`${/^\s*/.exec(joined)[0]}${block[0]} ${joined.trimStart()} ${block[1]}`];
    }
    const nt = out.join('\n');
    const delta = nt.length - (r.to - r.from);
    this.replace(r.from, r.to, nt, { label: 'Toggle comment', selStart: start === end ? Math.max(r.from, start + (out[0].length - r.lines[0].length)) : r.from, selEnd: start === end ? Math.max(r.from, start + (out[0].length - r.lines[0].length)) : end + delta });
  }

  moveLines(dir) {
    const r = this.selectedLineRange();
    const lines = this.lines();
    if ((dir < 0 && r.a === 0) || (dir > 0 && r.b >= lines.length - 1)) return;
    const { start, end } = this.getSelection();
    const starts = this.lineStarts();
    if (dir < 0) {
      const prevStart = starts[r.a - 1];
      const prev = lines[r.a - 1];
      const block = this.text.slice(r.from, r.to);
      this.replace(prevStart, r.to, `${block}\n${prev}`, { label: 'Move lines', selStart: start - prev.length - 1, selEnd: end - prev.length - 1 });
    } else {
      const next = lines[r.b + 1];
      const nextEnd = r.b + 2 < starts.length ? starts[r.b + 2] - 1 : this.text.length;
      const block = this.text.slice(r.from, r.to);
      this.replace(r.from, nextEnd, `${next}\n${block}`, { label: 'Move lines', selStart: start + next.length + 1, selEnd: end + next.length + 1 });
    }
  }

  duplicateLines(dir = 1) {
    const r = this.selectedLineRange();
    const { start, end } = this.getSelection();
    const block = this.text.slice(r.from, r.to);
    const shift = dir > 0 ? block.length + 1 : 0;
    this.replace(r.to, r.to, `\n${block}`, { label: 'Duplicate lines', selStart: start + shift, selEnd: end + shift });
  }

  deleteLines() {
    const r = this.selectedLineRange();
    const from = r.from > 0 && r.to >= this.text.length ? r.from - 1 : r.from;
    const to = r.to < this.text.length ? r.to + 1 : r.to;
    this.replace(from, to, '', { label: 'Delete lines', selStart: Math.min(from, this.text.length - (to - from)) });
  }

  destroy() { this.ro.disconnect(); }
}

// ─── Find / Replace bar ───────────────────────────────────────────────────────

export class FindBar {
  constructor(viewer) {
    this.viewer = viewer;
    const o = state.opts.find;
    this.input = el('input.input.fb-in', { type: 'text', placeholder: t('Find'), 'aria-label': t('Find'), spellcheck: false });
    this.rep = el('input.input.fb-in', { type: 'text', placeholder: t('Replace'), 'aria-label': t('Replace'), spellcheck: false });
    this.count = el('span.fb-count');
    const tog = (key, label, txt, tipKey) => {
      const b = el('button.fb-tog', { type: 'button', 'data-tip': label, 'data-key': tipKey || null, 'aria-pressed': String(!!o[key]), 'aria-label': t(label) }, txt);
      b.addEventListener('click', () => { o[key] = !o[key]; b.setAttribute('aria-pressed', String(o[key])); saveToolOpts(); this.update(); this.input.focus(); });
      return b;
    };
    this.togs = { caseSensitive: tog('caseSensitive', 'Match case', 'Aa', 'Alt+C'), wholeWord: tog('wholeWord', 'Whole word', 'W̲', 'Alt+W'), regex: tog('regex', 'Regular expression', '.*', 'Alt+R') };
    this.replaceRow = el('div.fb-row.fb-rep', this.rep,
      el('button.btn.sm', { onclick: () => this.replaceOne() }, t('Replace')),
      el('button.btn.sm', { onclick: () => this.replaceAllMatches() }, t('Replace all')));
    this.toggleRep = el('button.icon-btn.sm.fb-expand', { 'data-tip': 'Toggle replace', 'data-key': 'Mod+H', html: icon('chevronRight', 14), onclick: () => this.open(!this.root.classList.contains('with-replace')) });
    this.err = el('div.fb-err');
    this.root = el('div.findbar', { role: 'search' },
      this.toggleRep,
      el('div.fb-rows',
        el('div.fb-row', el('div.fb-field', this.input, el('div.fb-togs', ...Object.values(this.togs))), this.count,
          el('button.icon-btn.sm', { 'data-tip': 'Previous match', 'data-key': 'Shift+Enter', html: icon('chevronUp', 16), onclick: () => this.step(-1) }),
          el('button.icon-btn.sm', { 'data-tip': 'Next match', 'data-key': 'Enter', html: icon('chevronDown', 16), onclick: () => this.step(1) }),
          el('button.icon-btn.sm', { 'data-tip': 'Find in all open files', html: icon('search', 16), onclick: () => emit('find-all', this.input.value) }),
          el('button.icon-btn.sm', { 'data-tip': 'Close', 'data-key': 'Escape', html: icon('close', 16), onclick: () => this.close() })),
        this.replaceRow, this.err));
    let timer = 0;
    this.input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.update(true), this.editor?.text.length > 500000 ? 250 : 40); });
    const keys = (e, isRep) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); if (isRep) { if (mod(e) && e.altKey) this.replaceAllMatches(); else this.replaceOne(); } else this.step(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      if (e.altKey && !mod(e)) {
        const k = { c: 'caseSensitive', w: 'wholeWord', r: 'regex' }[e.code?.replace('Key', '').toLowerCase()];
        if (k) { e.preventDefault(); this.togs[k].click(); }
      }
      if (mod(e) && (e.key === 'h' || e.key === 'H')) { e.preventDefault(); this.open(true); }
      if (mod(e) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); this.input.select(); }
      if (mod(e) && (e.key === 'z' || e.key === 'y')) { e.stopPropagation(); }
    };
    const mod = e => (isMac ? e.metaKey : e.ctrlKey);
    this.input.addEventListener('keydown', e => keys(e, false));
    this.rep.addEventListener('keydown', e => keys(e, true));
  }

  get editor() { return this.viewer.activeEditor(); }
  get isOpen() { return this.root.classList.contains('open'); }

  open(withReplace = false, { regex } = {}) {
    this.root.classList.add('open');
    this.root.classList.toggle('with-replace', withReplace);
    this.toggleRep.innerHTML = icon(withReplace ? 'chevronDown' : 'chevronRight', 14);
    if (regex !== undefined) { state.opts.find.regex = regex; this.togs.regex.setAttribute('aria-pressed', String(regex)); }
    const ed = this.editor;
    if (ed) {
      const { start, end } = ed.getSelection();
      const sel = ed.text.slice(start, end);
      if (sel && !sel.includes('\n') && sel.length < 200) this.input.value = state.opts.find.regex ? sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : sel;
    }
    this.input.focus(); this.input.select();
    this.update(false);
    emit('layout');
  }

  close() {
    this.root.classList.remove('open');
    this.editor?.setFind(null);
    this.editor?.focus();
    emit('layout');
  }

  regex() {
    const o = state.opts.find;
    this.err.textContent = '';
    this.input.classList.remove('bad');
    try { return ops.buildRegex(this.input.value, { regex: o.regex, caseSensitive: o.caseSensitive, wholeWord: o.wholeWord }); }
    catch (err) { this.err.textContent = t('Invalid regular expression: {msg}', { msg: err.message.replace(/^Invalid regular expression: /, '') }); this.input.classList.add('bad'); return null; }
  }

  update(jump = false) {
    const ed = this.editor;
    if (!ed || !this.isOpen) return;
    const re = this.regex();
    const ms = ed.setFind(re);
    if (!re || !ms.length) {
      this.count.textContent = this.input.value ? t('No results') : '';
      this.count.classList.toggle('none', !!this.input.value);
      return;
    }
    this.count.classList.remove('none');
    const caret = ed.getSelection().start;
    let k = ms.findIndex(m => m.from >= caret);
    if (k < 0) k = 0;
    ed.find.current = k;
    this.showCount(ms);
    if (jump) this.goto(k, false);
    else ed.render(true);
  }

  showCount(ms) {
    const ed = this.editor;
    const n = ms.length >= 50000 ? '50000+' : ms.length.toLocaleString();
    this.count.textContent = t('{i} of {n}', { i: (ed.find.current + 1).toLocaleString(), n });
  }

  goto(k, selectIt = true) {
    const ed = this.editor;
    const ms = ed.findMatches();
    if (!ms.length) return;
    k = ((k % ms.length) + ms.length) % ms.length;
    ed.find.current = k;
    const m = ms[k];
    if (selectIt) { ed.setSelection(m.from, m.to, false); }
    ed.reveal(m.from, { center: true });
    ed.render(true);
    this.showCount(ms);
  }

  step(dir) {
    const ed = this.editor;
    if (!ed?.find?.re) { this.update(); }
    if (!ed?.find?.re) return;
    const ms = ed.findMatches();
    if (!ms.length) return;
    const sel = ed.getSelection();
    let k;
    if (dir > 0) { k = ms.findIndex(m => m.from >= sel.end && !(m.from === sel.start && m.to === sel.end)); if (k < 0) k = 0; if (ms[k].from === sel.start && ms[k].to === sel.end) k++; }
    else { k = -1; for (let i = ms.length - 1; i >= 0; i--) if (ms[i].to <= sel.start && !(ms[i].from === sel.start)) { k = i; break; } if (k < 0) k = ms.length - 1; }
    this.goto(k);
  }

  replaceOne() {
    const ed = this.editor;
    if (!ed) return;
    const re = this.regex();
    if (!re) return;
    const ms = ed.setFind(re);
    if (!ms.length) return;
    const sel = ed.getSelection();
    let k = ms.findIndex(m => m.from === sel.start && m.to === sel.end);
    if (k < 0) { k = ms.findIndex(m => m.from >= sel.start); this.goto(k < 0 ? 0 : k); return; }
    const m = ms[k];
    const rep = ops.expandReplacement(m.groups, this.rep.value, state.opts.find.regex);
    ed.replace(m.from, m.to, rep, { label: 'Replace' });
    ed.find.matches = null;
    const after = ed.findMatches();
    const next = after.findIndex(x => x.from >= m.from + rep.length);
    if (after.length) this.goto(next < 0 ? 0 : next); else this.update();
  }

  replaceAllMatches() {
    const ed = this.editor;
    if (!ed) return;
    const re = this.regex();
    if (!re) return;
    const r = ops.replaceAll(ed.text, re, this.rep.value, state.opts.find.regex);
    if (!r.count) { toast(t('No results')); return; }
    const field = ed.field;
    ed.doc.change('Replace all', d => { d[field] = r.text; }, { selection: { start: 0, end: 0 } });
    toast(r.count === 1 ? t('Replaced 1 match.') : t('Replaced {n} matches.', { n: r.count.toLocaleString() }), { kind: 'success' });
    this.update();
  }
}

// ─── Markdown preview ─────────────────────────────────────────────────────────

const PREVIEW_EXTRA_CSS = `body{padding:24px 28px 80vh} @media (max-width:760px){body{padding:16px 16px 60vh;font-size:16px}} :target{scroll-margin-top:12px}`;

export async function renderMarkdown(text) {
  const marked = await loadMarked();
  const used = new Map();
  let html = marked.parse(text, { async: false });
  // ids for headings, for in-page links
  html = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (all, n, inner) => `<h${n} id="${ops.slugify(inner, used)}">${inner}</h${n}>`);
  return html;
}

export class MarkdownPreview {
  constructor() {
    this.frame = el('iframe.md-frame', { sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', title: t('Preview'), 'aria-label': t('Preview') });
    this.root = el('div.md-preview', this.frame);
    this.ready = false;
    this.pending = 0;
    this.lastHtml = null;
  }

  async update(text, dark) {
    const id = ++this.pending;
    let html;
    try { html = await renderMarkdown(text); } catch (err) { html = `<p style="color:#c00">${ops.escapeHtml(err.message)}</p>`; }
    if (id !== this.pending) return;
    const doc = this.frame.contentDocument;
    const themeCss = dark ? 'body{color:#e6edf3;background:#17171a} pre,th{background:#202024} h1,h2,th,td,hr{border-color:#333} a{color:#38bdf8} blockquote{color:#9198a1;border-color:#3d444d}' : 'a{color:#0369a1}';
    if (!this.ready || !doc?.body || this.dark !== dark) {
      const src = `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>${ops.MARKDOWN_CSS}${PREVIEW_EXTRA_CSS}${themeCss}</style></head><body>${html}</body></html>`;
      await new Promise(res => { this.frame.onload = res; this.frame.srcdoc = src; });
      this.ready = true; this.dark = dark;
    } else if (html !== this.lastHtml) {
      const y = doc.scrollingElement?.scrollTop || 0;
      doc.body.innerHTML = html;
      if (doc.scrollingElement) doc.scrollingElement.scrollTop = y;
    }
    this.lastHtml = html;
    // in-page links scroll inside the frame
    this.frame.contentDocument?.querySelectorAll('a[href^="#"]').forEach(a => { a.target = '_self'; });
  }

  get html() { return this.lastHtml || ''; }

  /** Scroll the preview so that it shows about the same place as the source line. */
  syncTo(line, text) {
    const doc = this.frame.contentDocument;
    if (!doc?.body) return;
    const se = doc.scrollingElement;
    const heads = [...doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    const srcHeads = ops.outline('markdown', text).map(h => h.line);
    const anchors = [{ src: 0, y: 0 }];
    for (let i = 0; i < Math.min(heads.length, srcHeads.length); i++) anchors.push({ src: srcHeads[i], y: heads[i].offsetTop - 12 });
    const total = text.split('\n').length;
    anchors.push({ src: total, y: Math.max(0, doc.body.scrollHeight - this.frame.clientHeight * 1.8) });
    anchors.sort((a, b) => a.src - b.src);
    let k = 0;
    while (k < anchors.length - 2 && anchors[k + 1].src <= line) k++;
    const a = anchors[k], b = anchors[k + 1] || a;
    const f = b.src > a.src ? (line - a.src) / (b.src - a.src) : 0;
    se.scrollTop = a.y + (b.y - a.y) * Math.max(0, Math.min(1, f));
  }
}

// ─── Diff view ────────────────────────────────────────────────────────────────

const FOLD_CONTEXT = 3;

export class DiffView {
  constructor(viewer) {
    this.viewer = viewer;
    this.left = new CodeEditor({ field: 'text', placeholder: 'Paste or type the original text here', label: 'Original text', onCaret: ed => viewer.caret(ed), onFocus: ed => { viewer.focused = ed; } });
    this.right = new CodeEditor({ field: 'diffRightText', placeholder: 'Paste or type the changed text here', label: 'Changed text', onCaret: ed => viewer.caret(ed), onFocus: ed => { viewer.focused = ed; } });
    this.result = el('div.dv-result', { tabindex: 0, 'aria-label': t('Differences') });
    this.stats = el('div.dv-stats');
    this.expanded = new Set();
    this.current = -1;
    const inputHead = (title, side) => el('div.dv-in-head',
      el('span.dv-in-title', t(title)), el('div.grow'),
      el('button.icon-btn.sm', { 'data-tip': 'Open a file into this side', html: icon('open', 15), onclick: () => emit('diff-open', side) }),
      el('button.icon-btn.sm', { 'data-tip': 'Paste from the clipboard', html: icon('paste', 15), onclick: () => this.pasteInto(side) }),
      el('button.icon-btn.sm', { 'data-tip': 'Clear', html: icon('trash', 15), onclick: () => this.clear(side) }));
    this.inputs = el('div.dv-inputs',
      el('div.dv-in', inputHead('Original', 'left'), this.left.root),
      el('div.dv-in', inputHead('Changed', 'right'), this.right.root));
    this.splitter = el('div.dv-split', { title: t('Drag to resize') });
    this.tabs = el('div.dv-mtabs.m-only');
    this.bar = el('div.dv-bar');
    this.root = el('div.diffview', this.tabs, this.inputs, this.splitter, this.bar, this.result);
    this.buildBar();
    this.buildTabs();
    let timer = 0;
    this.schedule = () => { clearTimeout(timer); timer = setTimeout(() => this.compute(), 160); };
    this.bindSplitter();
    this.result.addEventListener('click', e => {
      const fold = e.target.closest('.dv-fold');
      if (fold) { this.expanded.add(+fold.dataset.k); this.renderResult(); return; }
      const row = e.target.closest('.dv-row');
      if (!row) return;
      const side = e.target.closest('.dv-b') ? 'b' : e.target.closest('.dv-a') ? 'a' : (row.dataset.a !== undefined ? 'a' : 'b');
      const ln = side === 'a' ? row.dataset.a : row.dataset.b;
      if (ln === undefined || ln === '') return;
      const ed = side === 'a' ? this.left : this.right;
      if (document.body.classList.contains('mobile')) return;
      const off = ed.lineStarts()[+ln] ?? 0;
      ed.setSelection(off, off, false);
      ed.reveal(off, { center: true });
      ed.focus();
    });
  }

  get opts() { return this.doc.diffOptions; }

  buildBar() {
    const o = () => this.doc?.diffOptions || {};
    const mk = (label, key, ic) => {
      const b = el('button.chip', { type: 'button', 'aria-pressed': 'false', dataset: { key } }, ic ? el('span', { html: icon(ic, 14) }) : null, t(label));
      b.addEventListener('click', () => { const d = this.doc; if (!d) return; d.diffOptions = { ...d.diffOptions, [key]: !d.diffOptions[key] }; state.opts.diff[key === 'inline' ? 'layout' : key] = key === 'inline' ? (d.diffOptions.inline ? 'inline' : 'split') : d.diffOptions[key]; saveToolOpts(); this.syncBar(); this.compute(); });
      return b;
    };
    this.layoutSeg = el('div.segmented.dv-layout', { role: 'radiogroup' },
      ...[['split', 'Side by side', 'columns'], ['inline', 'Inline', 'rows']].map(([v, label, ic]) => {
        const b = el('button', { type: 'button', role: 'radio', dataset: { v }, 'data-tip': label }, el('span', { html: icon(ic, 15) }), el('span.seg-l', t(label)));
        b.addEventListener('click', () => { const d = this.doc; if (!d) return; d.diffOptions = { ...d.diffOptions, inline: v === 'inline' }; state.opts.diff.layout = v; saveToolOpts(); this.syncBar(); this.renderResult(); });
        return b;
      }));
    this.chips = { ignoreWhitespace: mk('Ignore whitespace', 'ignoreWhitespace'), hideUnchanged: mk('Hide unchanged lines', 'hideUnchanged') };
    this.navPrev = el('button.icon-btn.sm', { 'data-tip': 'Previous change', 'data-key': 'Shift+F7', html: icon('chevronUp', 16), onclick: () => this.nav(-1) });
    this.navNext = el('button.icon-btn.sm', { 'data-tip': 'Next change', 'data-key': 'F7', html: icon('chevronDown', 16), onclick: () => this.nav(1) });
    this.inputsBtn = el('button.icon-btn.sm.d-only', { 'data-tip': 'Show or hide the input texts', html: icon('panelTop', 16), onclick: () => { state.opts.diff.inputs = !state.opts.diff.inputs; saveToolOpts(); this.syncBar(); emit('layout'); } });
    this.bar.append(this.layoutSeg, this.chips.ignoreWhitespace, this.chips.hideUnchanged, el('div.grow'), this.stats,
      el('div.dv-nav', this.navPrev, this.navNext),
      el('button.icon-btn.sm', { 'data-tip': 'Swap sides', html: icon('swap', 16), onclick: () => this.swap() }),
      this.inputsBtn);
    void o;
  }

  buildTabs() {
    this.mtab = 'result';
    const tabs = [['left', 'Original'], ['right', 'Changed'], ['result', 'Differences']];
    this.tabs.replaceChildren(...tabs.map(([id, label]) => {
      const b = el('button.dv-mtab', { type: 'button', dataset: { tab: id } }, t(label));
      b.addEventListener('click', () => this.showTab(id));
      return b;
    }));
  }

  showTab(id, focus = true) {
    this.mtab = id;
    if (this.doc) this.doc.mtab = id;
    this.root.dataset.mtab = id;
    this.tabs.querySelectorAll('.dv-mtab').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    if (id === 'left') { this.left.layout(); if (focus) this.left.focus(); }
    if (id === 'right') { this.right.layout(); if (focus) this.right.focus(); }
    if (id === 'result') this.renderResult();
  }

  syncBar() {
    const d = this.doc;
    if (!d) return;
    const inline = d.diffOptions.inline || document.body.classList.contains('mobile');
    this.layoutSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String((b.dataset.v === 'inline') === inline)));
    for (const [k, b] of Object.entries(this.chips)) b.setAttribute('aria-pressed', String(!!d.diffOptions[k]));
    this.root.classList.toggle('no-inputs', !state.opts.diff.inputs);
    this.inputsBtn.classList.toggle('on', state.opts.diff.inputs);
  }

  setDoc(doc) {
    this.doc = doc;
    this.expanded.clear();
    this.current = -1;
    this.left.setDoc(doc);
    this.right.setDoc(doc);
    if (!doc) return;
    this.syncBar();
    if (document.body.classList.contains('mobile')) this.showTab(doc.mtab || (doc.diffRightText && doc.text ? 'result' : (doc.text ? 'right' : 'left')), false);
    this.compute();
  }

  sync() { this.left.sync(); this.right.sync(); this.schedule(); }

  bindSplitter() {
    this.splitter.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.splitter.setPointerCapture(e.pointerId);
      const r = this.root.getBoundingClientRect();
      const mv = ev => { const f = Math.max(0.15, Math.min(0.8, (ev.clientY - r.top) / r.height)); this.root.style.setProperty('--dv-in', `${Math.round(f * 100)}%`); };
      const up = () => { this.splitter.removeEventListener('pointermove', mv); this.splitter.removeEventListener('pointerup', up); this.left.layout(); this.right.layout(); };
      this.splitter.addEventListener('pointermove', mv);
      this.splitter.addEventListener('pointerup', up);
    });
  }

  async pasteInto(side) {
    try {
      const text = await navigator.clipboard.readText();
      const field = side === 'left' ? 'text' : 'diffRightText';
      this.doc.change('Paste', d => { d[field] = text.replace(/\r\n?/g, '\n'); });
    } catch { toast(t('The browser did not allow reading the clipboard. Press {key} to paste instead.', { key: keyLabel('Mod+V') }), { kind: 'warn', timeout: 5000 }); (side === 'left' ? this.left : this.right).focus(); }
  }

  clear(side) {
    const field = side === 'left' ? 'text' : 'diffRightText';
    this.doc.change('Clear', d => { d[field] = ''; });
  }

  swap() {
    this.doc.change('Swap sides', d => { [d.text, d.diffRightText] = [d.diffRightText, d.text]; });
  }

  compute() {
    const d = this.doc;
    if (!d || d.viewMode !== 'diff') return;
    const t0 = performance.now();
    this.diff = ops.diffTexts(d.text, d.diffRightText, { ignoreWhitespace: d.diffOptions.ignoreWhitespace });
    this.ms = performance.now() - t0;
    this.blocks = [];
    this.diff.rows.forEach((r, i) => { if (r.type !== 'eq' && r.type !== 'ws' && (i === 0 || this.diff.rows[i - 1].type === 'eq' || this.diff.rows[i - 1].type === 'ws')) this.blocks.push(i); });
    this.statesA = ops.lineStates(d.language, d.text.split('\n'));
    this.statesB = ops.lineStates(d.language, d.diffRightText.split('\n'));
    if (this.current >= this.blocks.length) this.current = this.blocks.length - 1;
    this.renderStats();
    this.renderResult();
    emit('diff-stats', this.diff.stats);
  }

  renderStats() {
    const s = this.diff.stats;
    if (!this.doc.text && !this.doc.diffRightText) { this.stats.replaceChildren(); return; }
    if (this.diff.identical) { this.stats.replaceChildren(el('span.dv-same', { html: icon('check', 14) }), t('The texts are identical')); return; }
    this.stats.replaceChildren(
      el('span.dv-st.add', { 'data-tip': 'Lines added' }, `+${s.added + s.changed}`),
      el('span.dv-st.del', { 'data-tip': 'Lines removed' }, `−${s.removed + s.changed}`),
      el('span.dv-st.blocks', this.blocks.length === 1 ? t('1 change') : t('{n} changes', { n: this.blocks.length.toLocaleString() })));
  }

  code(text, lang, st, marks, side) {
    const decos = (marks || []).map(([from, to]) => ({ from, to, cls: side === 'a' ? 'cd-del' : 'cd-ins' }));
    if (text === undefined || text === null) return '';
    if (text.length > 5000) return ops.tokensToHtml([{ t: text, c: '' }], decos);
    const r = ops.tokenizeLine(lang, text, st || '', 1);
    return ops.tokensToHtml(r.tokens, decos) || '';
  }

  renderResult() {
    const d = this.doc;
    if (!d || !this.diff) return;
    const mobile = document.body.classList.contains('mobile');
    const inline = d.diffOptions.inline || mobile;
    this.result.classList.toggle('inline', inline);
    this.result.classList.toggle('split', !inline);
    if (!d.text && !d.diffRightText) {
      this.result.replaceChildren(el('div.dv-empty', el('div', { html: icon('compare', 40) }), el('p', t('Paste or type two texts to compare them. The differences appear here as you type.'))));
      return;
    }
    if (this.diff.identical) {
      this.result.replaceChildren(el('div.dv-empty', el('div.ok', { html: icon('check', 40) }), el('p', t('No differences. Both texts are exactly the same.'))));
      return;
    }
    const lang = d.language;
    const rows = this.diff.rows;
    const hide = d.diffOptions.hideUnchanged;
    let h = '';
    const MAX = 6000;
    let shown = 0;
    const blockAt = new Map(this.blocks.map((r, k) => [r, k]));
    const emitRow = (r, idx) => {
      const k = blockAt.get(idx);
      const blockAttr = k !== undefined ? ` data-block="${k}"` : '';
      const aNo = r.a !== null && r.a !== undefined ? r.a + 1 : '', bNo = r.b !== null && r.b !== undefined ? r.b + 1 : '';
      const aHtml = r.aText !== undefined ? this.code(r.aText, lang, this.statesA[r.a], r.aMarks, 'a') : '';
      const bHtml = r.bText !== undefined ? this.code(r.bText, lang, this.statesB[r.b], r.bMarks, 'b') : '';
      if (inline) {
        if (r.type === 'eq' || r.type === 'ws') h += `<div class="dv-row eq"${blockAttr} data-a="${r.a}" data-b="${r.b}"><span class="dv-n">${aNo}</span><span class="dv-n">${bNo}</span><span class="dv-s"> </span><span class="dv-t">${aHtml}​</span></div>`;
        if (r.type === 'del' || r.type === 'mod') h += `<div class="dv-row del"${blockAttr} data-a="${r.a}"><span class="dv-n">${aNo}</span><span class="dv-n"></span><span class="dv-s">−</span><span class="dv-t">${aHtml}​</span></div>`;
        if (r.type === 'ins' || r.type === 'mod') h += `<div class="dv-row ins"${r.type === 'ins' ? blockAttr : ''} data-b="${r.b}"><span class="dv-n"></span><span class="dv-n">${bNo}</span><span class="dv-s">+</span><span class="dv-t">${bHtml}​</span></div>`;
      } else {
        const aCls = r.type === 'del' || r.type === 'mod' ? 'del' : r.type === 'ins' ? 'empty' : 'eq';
        const bCls = r.type === 'ins' || r.type === 'mod' ? 'ins' : r.type === 'del' ? 'empty' : 'eq';
        h += `<div class="dv-row ${r.type}"${blockAttr} data-a="${r.a ?? ''}" data-b="${r.b ?? ''}"><span class="dv-n">${aNo}</span><span class="dv-a ${aCls}">${aHtml}​</span><span class="dv-n">${bNo}</span><span class="dv-b ${bCls}">${bHtml}​</span></div>`;
      }
      shown++;
    };
    for (let i = 0; i < rows.length && shown < MAX; i++) {
      const r = rows[i];
      if (hide && (r.type === 'eq' || r.type === 'ws')) {
        let j = i; while (j < rows.length && (rows[j].type === 'eq' || rows[j].type === 'ws')) j++;
        const runLen = j - i;
        const headKeep = i === 0 ? 0 : FOLD_CONTEXT, tailKeep = j === rows.length ? 0 : FOLD_CONTEXT;
        if (runLen > headKeep + tailKeep + 1 && !this.expanded.has(i)) {
          for (let k = i; k < i + headKeep; k++) emitRow(rows[k], k);
          const hidden = runLen - headKeep - tailKeep;
          h += `<div class="dv-fold" data-k="${i}" role="button" tabindex="0">${icon('unfold', 14)}<span>${hidden === 1 ? t('1 unchanged line') : t('{n} unchanged lines', { n: hidden.toLocaleString() })}</span></div>`;
          for (let k = j - tailKeep; k < j; k++) emitRow(rows[k], k);
          i = j - 1;
          continue;
        }
      }
      emitRow(r, i);
    }
    if (shown >= MAX) h += `<div class="dv-more">${ops.escapeHtml(t('Only the first {n} lines are shown. Turn on “Hide unchanged lines” or export the patch to see all differences.', { n: MAX.toLocaleString() }))}</div>`;
    const y = this.result.scrollTop;
    this.result.innerHTML = h;
    this.result.scrollTop = y;
    this.markCurrent();
  }

  markCurrent() {
    this.result.querySelectorAll('.dv-row.cur-block').forEach(n => n.classList.remove('cur-block'));
    if (this.current < 0) return;
    const first = this.result.querySelector(`.dv-row[data-block="${this.current}"]`);
    if (!first) return;
    for (let n = first; n && n.classList.contains('dv-row') && !n.classList.contains('eq') && !(n !== first && n.dataset.block !== undefined && n.dataset.block !== String(this.current)); n = n.nextElementSibling) n.classList.add('cur-block');
  }

  nav(dir) {
    if (!this.blocks?.length) return;
    if (document.body.classList.contains('mobile') && this.mtab !== 'result') this.showTab('result');
    this.current = this.current < 0 ? (dir > 0 ? 0 : this.blocks.length - 1) : (this.current + dir + this.blocks.length) % this.blocks.length;
    let row = this.result.querySelector(`.dv-row[data-block="${this.current}"]`);
    if (!row && this.doc.diffOptions.hideUnchanged) { this.renderResult(); row = this.result.querySelector(`.dv-row[data-block="${this.current}"]`); }
    this.markCurrent();
    if (row) this.result.scrollTop = row.offsetTop - this.result.clientHeight / 3;
    emit('status', t('Change {i} of {n}', { i: this.current + 1, n: this.blocks.length }));
  }

  /** The unified patch of the two texts. */
  patch() {
    const d = this.doc;
    const base = d.name.replace(/\.[^.]+$/, '');
    const ext = d.name.includes('.') ? d.name.slice(d.name.lastIndexOf('.')) : '';
    return ops.unifiedDiff(d.text, d.diffRightText, { nameA: `a/${base}${ext}`, nameB: `b/${base}${ext}`, ignoreWhitespace: false });
  }

  layout() { this.left.layout(); this.right.layout(); this.syncBar(); if (this.diff) this.renderResult(); }
}

// ─── Viewer: switches modes for the active document ──────────────────────────

export class Viewer {
  constructor(root) {
    this.root = root;
    this.editor = new CodeEditor({ field: 'text', label: 'Text editor', onCaret: ed => this.caret(ed), onFocus: ed => { this.focused = ed; } });
    this.findBar = new FindBar(this);
    this.preview = new MarkdownPreview();
    this.diff = new DiffView(this);
    this.mdTabs = el('div.md-mtabs',
      ...[['source', 'Editor'], ['preview', 'Preview']].map(([id, label]) => el('button.dv-mtab', { type: 'button', dataset: { tab: id }, onclick: () => this.showMdTab(id) }, t(label))));
    this.hint = el('div.ed-hint');
    this.editorPane = el('div.ed-pane', this.editor.root, this.hint);
    this.mdSplit = el('div.md-split', { title: t('Drag to resize') });
    this.main = el('div.vw-main', this.mdTabs, this.editorPane, this.mdSplit, this.preview.root);
    this.root.append(this.findBar.root, this.main, this.diff.root);
    this.focused = this.editor;
    this.mdTab = 'source';
    let timer = 0;
    this.schedulePreview = () => { clearTimeout(timer); timer = setTimeout(() => this.updatePreview(), 120); };
    this.bindMdSplitter();
    on('editor-scroll', ed => { if (ed === this.editor && this.doc?.viewMode === 'markdownSplit') this.syncPreview(); });
    on('editor-escape', () => { if (this.findBar.isOpen) this.findBar.close(); });
    on('layout', () => requestAnimationFrame(() => this.layout()));
  }

  activeEditor() {
    if (this.doc?.viewMode === 'diff') return this.focused === this.diff.right ? this.diff.right : this.diff.left;
    return this.editor;
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc?.removeEventListener('view', this.onView);
    this.doc = doc;
    this.root.classList.toggle('empty', !doc);
    if (!doc) { this.editor.setDoc(null); this.diff.setDoc(null); return; }
    this.onChange = e => this.docChanged(e.detail);
    this.onView = () => this.applyMode();
    doc.addEventListener('change', this.onChange);
    doc.addEventListener('view', this.onView);
    this.focused = this.editor;
    this.applyMode(true);
    if (this.findBar.isOpen) this.findBar.update();
  }

  applyMode(first = false) {
    const doc = this.doc;
    if (!doc) return;
    const mode = doc.viewMode;
    this.root.dataset.mode = mode;
    if (mode === 'diff') {
      this.diff.setDoc(doc);
      this.focused = this.diff.left;
    } else {
      this.editor.setDoc(doc);
      this.focused = this.editor;
      if (mode === 'markdownSplit') { this.showMdTab(this.mdTab); this.updatePreview(); }
    }
    this.updateHint();
    if (first) requestAnimationFrame(() => { const a = document.activeElement; if (!a || a === document.body || this.root.contains(a) && !this.findBar.root.contains(a)) this.activeEditor().focus(); });
    emit('mode', mode);
  }

  docChanged({ reason }) {
    const doc = this.doc;
    if (doc.viewMode === 'diff') {
      if (reason === 'local') this.diff.schedule(); else this.diff.sync();
    } else {
      if (reason !== 'local') this.editor.sync();
      if (doc.viewMode === 'markdownSplit') this.schedulePreview();
    }
    this.updateHint();
    if (this.findBar.isOpen && reason !== 'local') this.findBar.update();
    else if (this.findBar.isOpen) { const ed = this.activeEditor(); if (ed.find?.re) { const ms = ed.findMatches(); if (ms.length) this.findBar.showCount(ms); else this.findBar.update(); } }
  }

  updateHint() {
    const doc = this.doc;
    const show = doc && doc.viewMode !== 'diff' && !doc.text && doc.hint;
    this.hint.replaceChildren();
    this.hint.classList.toggle('show', !!show);
    if (!show) return;
    this.hint.append(el('div.eh-icon', { html: icon(doc.hint.icon || 'fileText', 34) }), el('div.eh-title', t(doc.hint.title)), doc.hint.text ? el('div.eh-text', t(doc.hint.text)) : '',
      el('div.eh-btns',
        el('button.btn', { onclick: () => emit('hint-paste') }, el('span', { html: icon('paste', 16) }), t('Paste')),
        el('button.btn', { onclick: () => emit('hint-open') }, el('span', { html: icon('open', 16) }), t('Open a file…'))));
  }

  async updatePreview() {
    if (this.doc?.viewMode !== 'markdownSplit') return;
    await this.preview.update(this.doc.text, document.documentElement.dataset.theme === 'dark');
    this.syncPreview();
  }

  syncPreview() {
    const ed = this.editor;
    if (!ed.doc) return;
    const line = Math.floor(Math.max(0, ed.root.scrollTop - 6) / ed.lh);
    this.preview.syncTo(ed.wrap ? this.wrapLineAt(ed.root.scrollTop) : line, this.doc.text);
  }

  wrapLineAt(y) {
    const nodes = this.editor.layer.children;
    let lo = 0, hi = nodes.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid].offsetTop <= y) lo = mid; else hi = mid - 1; }
    return +(nodes[lo]?.dataset.i || 0);
  }

  showMdTab(id) {
    this.mdTab = id;
    this.main.dataset.mtab = id;
    this.mdTabs.querySelectorAll('.dv-mtab').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    if (id === 'source') this.editor.layout(); else this.updatePreview();
  }

  bindMdSplitter() {
    this.mdSplit.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.mdSplit.setPointerCapture(e.pointerId);
      const r = this.main.getBoundingClientRect();
      this.preview.frame.style.pointerEvents = 'none';
      const mv = ev => { const f = Math.max(0.2, Math.min(0.8, (ev.clientX - r.left) / r.width)); this.main.style.setProperty('--md-w', `${Math.round(f * 1000) / 10}%`); };
      const up = () => { this.mdSplit.removeEventListener('pointermove', mv); this.mdSplit.removeEventListener('pointerup', up); this.preview.frame.style.pointerEvents = ''; this.editor.layout(); };
      this.mdSplit.addEventListener('pointermove', mv);
      this.mdSplit.addEventListener('pointerup', up);
    });
  }

  caret(ed) { emit('caret', ed); }

  layout() {
    if (!this.doc) return;
    if (this.doc.viewMode === 'diff') this.diff.layout();
    else this.editor.layout();
  }

  /** Re-apply editor settings (font size, wrap, theme) to every editor. */
  refreshSettings() {
    for (const ed of [this.editor, this.diff.left, this.diff.right]) { if (ed.doc) { ed.applySettings(); ed.render(true); } }
    if (this.doc?.viewMode === 'markdownSplit') { this.preview.ready = false; this.updatePreview(); }
  }

  goToLine(line, col = 0) {
    const ed = this.activeEditor();
    if (!ed.doc) return;
    const starts = ed.lineStarts();
    const l = Math.max(0, Math.min(starts.length - 1, line));
    const lineText = ed.lines()[l] || '';
    const off = starts[l] + Math.min(col, lineText.length);
    ed.focus();
    ed.setSelection(off, off, false);
    ed.reveal(off, { center: true });
    ed.updateCaretDecor();
    emit('caret', ed);
  }

  selectRange(from, to) {
    const ed = this.activeEditor();
    ed.focus();
    ed.setSelection(from, to, false);
    ed.reveal(from, { center: true });
    ed.updateCaretDecor();
    emit('caret', ed);
  }
}
