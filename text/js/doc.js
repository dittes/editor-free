// doc.js
// The document model of Text Studio. Each tab is a TextDoc: the text (always
// with \n line endings inside the app), its file name and language, and the
// file format it is saved in (line endings, encoding), plus view settings
// (indentation, word wrap, view mode) and the second text of a comparison.
//
// Every edit goes through doc.change(label, fn). It snapshots the text and
// the format settings, so undo and redo are exact; strings are immutable, so
// a snapshot costs almost nothing. Typing is coalesced into one undo step per
// burst of typing, and each step remembers the selection before and after.

import { languageForName, csvDelimiter } from './ops.js';

export const uid = (p = 'd') => p + Math.random().toString(36).slice(2, 9);

let versionCounter = 0;

const SNAP_KEYS = ['text', 'diffRightText', 'eol', 'encoding', 'indent', 'language'];

export class TextDoc extends EventTarget {
  constructor({ name = 'Untitled.txt', text = '', language, eol = '\n', encoding = 'utf-8', indent, wordWrap, viewMode = 'editor', mixedEol = false } = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.text = text;
    this.language = language || languageForName(name);
    this.eol = eol;
    this.encoding = encoding;
    this.indent = indent || detectIndent(text);
    this.wordWrap = wordWrap ?? ['markdown', 'plain'].includes(this.language);
    this.viewMode = viewMode;                       // 'editor' | 'markdownSplit' | 'diff'
    this.diffRightText = '';
    this.diffOptions = { ignoreWhitespace: false, hideUnchanged: false, inline: false };
    this.mixedEol = mixedEol;
    this.selection = { start: 0, end: 0 };          // not part of undo, but restored by it
    this.rightSelection = { start: 0, end: 0 };
    this.scrollTop = 0;
    this.fileHandle = null;
    this.recentId = null;
    this.untitled = false;
    this.undoStack = [];
    this.redoStack = [];
    this.version = ++versionCounter;
    this.savedVersion = this.version;
    this._lines = null;
    this._linesVersion = -1;
  }

  get dirty() { return this.version !== this.savedVersion; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get undoLabel() { return this.undoStack[this.undoStack.length - 1]?.label; }
  get redoLabel() { return this.redoStack[this.redoStack.length - 1]?.label; }

  /** The lines of the text (cached per version). */
  get lines() {
    if (this._linesVersion !== this.version || !this._lines) { this._lines = this.text.split('\n'); this._linesVersion = this.version; }
    return this._lines;
  }

  get csvDelim() { return csvDelimiter(this.name, this.text); }

  snapshot() {
    const s = {};
    for (const k of SNAP_KEYS) s[k] = this[k];
    s.version = this.version;
    return s;
  }

  restore(s) {
    for (const k of SNAP_KEYS) this[k] = s[k];
    this.version = s.version;
  }

  static same(a, b) { return SNAP_KEYS.every(k => a[k] === b[k]); }

  /**
   * Make an undoable change. fn(doc) edits the doc's fields directly.
   * opts.coalesce: a key; consecutive changes with the same key within a
   * short time become one undo step (used for typing).
   * opts.selection: the selection after the change.
   * opts.splice: { start, end, insert } when fn replaced just that part of the text. The lists of
   * lines are then patched instead of built again, which keeps typing fast in large files.
   * Returns fn's result, or undefined when nothing changed.
   */
  change(label, fn, { coalesce = null, selection = null, selBefore = null, reason = 'edit', splice = null } = {}) {
    const before = this.snapshot();
    const sel0 = selBefore || { ...this.selection };
    const res = fn(this);
    if (TextDoc.same(before, this.snapshot())) return undefined;
    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    const merge = coalesce && top && top.coalesce === coalesce && now - top.time < 1500 && !this._breakCoalesce;
    const fresh = splice && this._lines && this._linesVersion === this.version && this.lineStarts();
    this.beforeSplice = this.version;
    this.version = ++versionCounter;
    if (fresh) this.spliceLines(splice);
    if (merge) { top.time = now; top.after = selection || { ...this.selection }; }
    else {
      this.undoStack.push({ label, before, sel: sel0, after: selection, coalesce, time: now });
      if (this.undoStack.length > 500) this.undoStack.shift();
    }
    this._breakCoalesce = false;
    this.redoStack = [];
    if (selection) this.selection = selection;
    this.emitChange(reason, label);
    return res === undefined ? true : res;
  }

  /** The next typed character starts a new undo step. */
  breakCoalescing() { this._breakCoalesce = true; }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    const now = this.snapshot();
    this.redoStack.push({ label: step.label, before: now, sel: step.after || { ...this.selection }, after: step.sel });
    this.restore(step.before);
    this.selection = step.sel || { start: 0, end: 0 };
    this._breakCoalesce = true;
    this.emitChange('undo', step.label);
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    const now = this.snapshot();
    this.undoStack.push({ label: step.label, before: now, sel: step.after, after: step.sel, time: 0 });
    this.restore(step.before);
    this.selection = step.sel || this.selection;
    this._breakCoalesce = true;
    this.emitChange('redo', step.label);
    return step.label;
  }

  emitChange(reason, label) {
    this.dispatchEvent(new CustomEvent('change', { detail: { reason, label } }));
  }

  /** View settings are not undo steps but still notify the views. */
  setView(patch) {
    Object.assign(this, patch);
    this.dispatchEvent(new CustomEvent('view', { detail: patch }));
  }

  markSaved() {
    this.savedVersion = this.version;
    this.untitled = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  /** Offsets of the start of each line (for line/column ↔ offset). */
  lineStarts() {
    if (this._starts && this._startsVersion === this.version) return this._starts;
    const starts = [0];
    const t = this.text;
    for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) starts.push(i + 1);
    this._starts = starts; this._startsVersion = this.version;
    return starts;
  }

  /** Bring the cached lines and line starts up to date after one replacement. */
  spliceLines({ start, end, insert }) {
    const starts = this._starts, lines = this._lines;
    this._startsVersion = this.version;                 // still the old ones: that is what posAt needs here
    const a = this.posAt(start).line, b = this.posAt(end).line;
    const shift = insert.length - (end - start), removed = b - a + 1;
    const fresh = (lines[a].slice(0, start - starts[a]) + insert + lines[b].slice(end - starts[b])).split('\n');
    const add = fresh.length - removed;
    if (add === 0) for (let i = 0; i < removed; i++) lines[a + i] = fresh[i];
    else this._lines = lines.slice(0, a).concat(fresh, lines.slice(b + 1));
    const next = add === 0 ? starts : new Array(starts.length + add);
    if (next !== starts) for (let i = 0; i <= a; i++) next[i] = starts[i];
    if (add > 0) for (let i = starts.length - 1; i > b; i--) next[i + add] = starts[i] + shift;
    else for (let i = b + 1; i < starts.length; i++) next[i + add] = starts[i] + shift;
    for (let i = 1, at = starts[a]; i < fresh.length; i++) { at += fresh[i - 1].length + 1; next[a + i] = at; }
    this._starts = next;
    this._linesVersion = this._startsVersion = this.version;
    this.lastSplice = { version: this.version, line: a, removed, added: fresh.length };
  }

  /** { line, col } (0-based) of a text offset. */
  posAt(offset) {
    const starts = this.lineStarts();
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return { line: lo, col: offset - starts[lo] };
  }

  offsetAt(line, col = 0) {
    const starts = this.lineStarts();
    const l = Math.max(0, Math.min(starts.length - 1, line));
    const end = l + 1 < starts.length ? starts[l + 1] - 1 : this.text.length;
    return Math.min(end, starts[l] + Math.max(0, col));
  }

  /** The selection extended to whole lines: { start, end, lines: [...] }. */
  lineRange(sel = this.selection) {
    const starts = this.lineStarts();
    let { start, end } = sel;
    if (start > end) [start, end] = [end, start];
    const a = this.posAt(start).line;
    let b = this.posAt(end).line;
    if (end > start && end === starts[b] && b > a) b--;     // selection ends at a line start
    const from = starts[a];
    const to = b + 1 < starts.length ? starts[b + 1] - 1 : this.text.length;
    return { start: from, end: to, first: a, last: b, lines: this.text.slice(from, to).split('\n') };
  }

  destroy() { this.undoStack = []; this.redoStack = []; }
}

/** Guess the indentation of a text: tabs, 2 or 4 spaces. */
export function detectIndent(text) {
  const lines = text.slice(0, 200000).split('\n');
  let tabs = 0, two = 0, four = 0, prev = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    if (l[0] === '\t') { tabs++; continue; }
    const n = /^ */.exec(l)[0].length;
    const d = Math.abs(n - prev);
    if (d === 2) two++; else if (d === 4) four++;
    prev = n;
  }
  if (tabs > two + four) return 'tabs';
  if (two > four) return 'spaces:2';
  if (four > 0) return 'spaces:4';
  return 'spaces:2';
}

export const indentText = indent => (indent === 'tabs' ? '\t' : ' '.repeat(+indent.split(':')[1] || 2));
export const indentLabel = indent => (indent === 'tabs' ? 'Tabs' : `Spaces: ${indent.split(':')[1]}`);
