// editor.js
// Typing and editing. The browser only draws the cursor and the selection; every change to the
// text is made here, so the result is the same in all browsers and always fits the document model.
// Positions are { p, o }: a paragraph and an offset that counts characters and atoms (see model.js).

import { emit } from './store.js';
import { View } from './view.js';
import { key, parse } from './ox.js';
import { rpOf, ppOf } from './props.js';
import { resolve, findStyle, isHeading } from './styles.js';
import { addList, restartList, kindOf, isBullet, levelOf } from './lists.js';
import { isRun, isAtom, isFiller, lenOf, fromHtml, toHtml, hydrate, renderPara, renderAtom, renderImage, newPara, newRun, newAtom, tidy, textLen, paraOf, pointOf, splitAt, childrenIn, childrenHtml, paraText, placeOf } from './model.js';
import * as T from './tables.js';
import { copyData, pasteBlocks } from './clip.js';
import { newSection, usesLetter } from './doc.js';

const LISTS = [[/^[*•-]$/, 'bullet'], [/^1\.$/, 'decimal'], [/^1\)$/, 'paren'], [/^a\.$/i, 'letterAuto'], [/^\[\]$/, 'box']];
const URL_END = /(?:^|\s)((?:https?:\/\/|www\.)[^\s]+[^\s.,;:!?)\]'"»“”]|[\w.+-]+@[\w-]+\.[\w.-]*\w)$/i;
const words = new Intl.Segmenter(undefined, { granularity: 'word' }), chars = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const cont = p => (p.parentElement.className === 'colpart' ? p.parentElement.parentElement : p.parentElement);
const isText = p => p?.localName === 'p';

export class Editor extends View {
  constructor(host) {
    super(host);
    this.author = '';
    this.pend = null;       // formatting chosen for the next typed character
    this.image = null;
    this.waiting = null;    // typed text not yet stored: { view, label }
    this.flow.contentEditable = 'true'; this.flow.spellcheck = true; this.flow.setAttribute('aria-label', host.getAttribute('aria-label') || 'Document');
    this.flow.setAttribute('role', 'textbox'); this.flow.setAttribute('aria-multiline', 'true');
    const s = this.stage;
    s.addEventListener('beforeinput', e => this.beforeInput(e));
    s.addEventListener('input', () => this.afterInput());
    s.addEventListener('keydown', e => this.keyDown(e));
    s.addEventListener('compositionstart', () => this.startCompose());
    s.addEventListener('compositionend', () => this.endCompose());
    for (const k of ['copy', 'cut']) s.addEventListener(k, e => this.copy(e, k === 'cut'));
    s.addEventListener('paste', e => this.paste(e));
    s.addEventListener('pointerdown', e => this.pointerDown(e));
    s.addEventListener('click', e => this.click(e));
    s.addEventListener('dblclick', e => this.dblClick(e));
    s.addEventListener('pointermove', e => this.hoverTable(e));
    s.addEventListener('dragstart', () => { this.flush(); this.drag = this.selection(); this.dragImage = this.image; });
    s.addEventListener('dragover', e => { if (this.drag || e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/plain')) e.preventDefault(); });
    s.addEventListener('drop', e => this.drop(e));
    s.addEventListener('dragend', () => { this.drag = null; this.dragImage = null; });
    document.addEventListener('selectionchange', () => this.selectionMoved());
    // Back from a dialog: the browser would put the cursor at the start of the text
    s.addEventListener('focusout', e => { this.blurSel = this.stage.contains(e.relatedTarget) ? null : this.lastSel; });
    s.addEventListener('focusin', () => { const v = this.blurSel; this.blurSel = null; if (this.moving || this.pointing || !v?.a.p.isConnected || !v.b.p.isConnected || this.image) return; const back = () => { if (!this.pointing && v.a.p.isConnected && this.stage.contains(document.activeElement)) this.select(v.a, v.b, { focus: false }); }; back(); queueMicrotask(back); });
    s.addEventListener('pointerdown', () => { this.pointing = true; }, true);
    addEventListener('pointerup', () => { setTimeout(() => { this.pointing = false; }); }, true);
    addEventListener('pointercancel', () => { this.pointing = false; }, true);
    s.addEventListener('focusout', () => setTimeout(() => { if (this.doc && !this.stage.contains(document.activeElement)) this.flush(); }));
  }

  get editable() { return !!this.doc; }
  focus() { const v = this.lastSel; if (v?.a.p.isConnected) this.select(v.a, v.b); else if (this.doc) { const p = this.allParas()[0]; if (p) this.select({ p, o: 0 }); } }

  // ─── Selection ─────────────────────────────────────────────────────────────

  /** Current selection { a, b, collapsed, root } in document order; keeps working while a dialog has the focus. */
  selection() {
    const s = getSelection();
    if (s.rangeCount && this.rootOf(s.focusNode)) {
      const r = s.getRangeAt(0), a = this.near(r.startContainer, r.startOffset), b = r.collapsed ? a : this.near(r.endContainer, r.endOffset);
      if (a && b) return (this.lastSel = { a, b, collapsed: a.p === b.p && a.o === b.o, root: this.rootOf(a.p) });
    }
    const l = this.lastSel;
    if (l && l.a.p.isConnected && l.b.p.isConnected) return { ...l, a: { p: l.a.p, o: Math.min(l.a.o, textLen(l.a.p)) }, b: { p: l.b.p, o: Math.min(l.b.o, textLen(l.b.p)) } };
    const p = this.allParas()[0];
    return p ? { a: { p, o: 0 }, b: { p, o: 0 }, collapsed: true, root: this.flow } : null;
  }
  selectionMoved() {
    if (!this.doc) return;
    const s = getSelection(), root = s.rangeCount && this.rootOf(s.focusNode);
    if (!root) return;
    if (!this.keep) { this.pend = null; if (this.image && !this.keepImage) this.pickImage(null); }
    cancelAnimationFrame(this.selFrame);
    this.selFrame = requestAnimationFrame(() => { if (!this.doc) return; T.markCells(this); emit('selection', this.info()); });
  }
  /** All paragraphs the selection touches. */
  paras(sel = this.selection()) {
    if (!sel) return [];
    const cells = T.selectedCells(this, sel);
    if (cells) return cells.flatMap(td => this.allParas(td));
    if (sel.a.p === sel.b.p) return [sel.a.p];
    const all = this.allParas(sel.root), i = all.indexOf(sel.a.p), k = all.indexOf(sel.b.p);
    const list = all.slice(i, k + 1);
    if (list.length > 1 && sel.b.o === 0) list.pop(); // a selection that ends before the first letter
    return list;
  }
  /** [paragraph, from, to] for each paragraph of the selection. */
  spans(sel = this.selection()) {
    const cells = T.selectedCells(this, sel);
    return this.paras(sel).map(p => [p, !cells && p === sel.a.p ? sel.a.o : 0, !cells && p === sel.b.p ? sel.b.o : textLen(p)]);
  }
  selectAll() { const sel = this.selection(), ps = this.allParas(sel.root); this.select({ p: ps[0], o: 0 }, { p: ps.at(-1), o: textLen(ps.at(-1)) }); }

  // ─── Changing the document ─────────────────────────────────────────────────

  /** Every edit goes through here. fn changes the page and may return the new selection [a, b]. */
  edit(label, fn, opts = {}) {
    if (!this.doc) return undefined;
    this.flush();
    let to, out;
    const view = this.viewState();
    const notes = [...this.stage.querySelectorAll('.note')].map(n => [n, childrenHtml(n)]);
    this.doc.change(label, d => { out = fn(d, this.selection()); if (Array.isArray(out)) to = out; for (const [n, h] of notes) if (n.isConnected && childrenHtml(n) !== h) n.dataset.dirty = '1'; this.read(); }, { view, ...opts });
    if (to) { this.keep = !!opts.keep; this.select(to[0], to[1] || to[0], { focus: opts.focus !== false }); setTimeout(() => { this.keep = false; }); if (opts.reveal !== false) this.reveal(this.caretRect()); }
    if (this.image && !this.image.isConnected) this.pickImage(null);
    this.frame();
    emit('selection', this.info());
    return out;
  }
  /** Typing is stored in small steps, a moment after the last key. */
  typed(label = 'Typing') {
    if (this.waiting && this.waiting.label !== label) this.flush();
    this.waiting ||= { view: this.beforeView, label };
    clearTimeout(this.typeTimer);
    this.typeTimer = setTimeout(() => this.flush(), 450);
    const note = this.rootOf(getSelection().focusNode);
    if (note?.classList.contains('note')) note.dataset.dirty = '1';
    this.soon();
    emit('typing');
  }
  flush() {
    if (!this.waiting) return;
    clearTimeout(this.typeTimer);
    const { view, label } = this.waiting; this.waiting = null;
    const quiet = this.quiet; this.quiet = true;
    this.doc.change(label, () => this.read(), { view, merge: true, key: label });
    this.quiet = quiet;
  }
  changed(detail) { if (this.quiet && !detail.undo && this.styles === this.doc.styles) { this.soon(); return; } super.changed(detail); this.frame(); if (detail.undo) emit('selection', this.info()); }
  layout() { super.layout(); for (const n of this.stage.querySelectorAll('.note:not([contenteditable])')) { n.contentEditable = 'true'; n.spellcheck = true; } this.frame(); }

  // ─── Text input ────────────────────────────────────────────────────────────

  beforeInput(e) {
    const ty = e.inputType, sel = this.selection();
    if (!sel) return;
    if (!this.waiting) this.beforeView = this.viewState();
    if (ty === 'insertCompositionText' || ty === 'deleteCompositionText') return;
    if (this.composing) return;
    e.preventDefault();
    const text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    switch (ty) {
      case 'insertText': case 'insertFromYank': this.type(text); break;
      case 'insertReplacementText': { const r = e.getTargetRanges()[0]; if (r) { const a = this.near(r.startContainer, r.startOffset), b = this.near(r.endContainer, r.endOffset); this.edit('Correct spelling', () => this.replaceRange(a, b, text)); } break; }
      case 'insertParagraph': this.enter(); break;
      case 'insertLineBreak': this.insertAtom('br', {}, 'Line break'); break;
      case 'deleteContentBackward': case 'deleteContent': this.erase(-1, 'char'); break;
      case 'deleteContentForward': this.erase(1, 'char'); break;
      case 'deleteWordBackward': this.erase(-1, 'word'); break;
      case 'deleteWordForward': this.erase(1, 'word'); break;
      case 'deleteSoftLineBackward': case 'deleteHardLineBackward': this.erase(-1, 'line'); break;
      case 'deleteSoftLineForward': case 'deleteHardLineForward': this.erase(1, 'line'); break;
      case 'deleteByCut': case 'deleteByDrag': break;
      case 'formatBold': this.toggle('b'); break;
      case 'formatItalic': this.toggle('i'); break;
      case 'formatUnderline': this.toggle('u'); break;
      case 'historyUndo': emit('undo'); break;
      case 'historyRedo': emit('redo'); break;
      default:
    }
  }
  /** Formatting for text put in at a place. */
  formatAt({ p, o }) {
    let left = o, prev = null, next = null, inside = false;
    for (const c of p.childNodes) {
      const l = lenOf(c);
      if (!l) continue;
      if (left > 0 && left < l) { prev = c; inside = true; break; }
      if (left <= 0) { next = c; break; }
      left -= l; prev = c;
    }
    const src = prev && (isRun(prev) || !next) ? prev : next && isRun(next) && o === 0 ? next : prev || next;
    const rp = src ? { ...rpOf(src) } : { ...ppOf(p).rp };
    if (!src) delete rp.x;
    delete rp.del;
    if (!inside) {
      const after = next ? rpOf(next) : {};
      if (rp.l && rp.l !== after.l) { delete rp.l; if (/hyperlink/i.test(rp.cs || '')) delete rp.cs; }
      if (rp.cm && rp.cm !== after.cm) delete rp.cm;
      if (src && src.dataset?.a === 'fn') { delete rp.va; if (/reference/i.test(rp.cs || '')) delete rp.cs; }
      if (rp.ins && !this.doc.track) delete rp.ins;
    }
    if (this.pend) { Object.assign(rp, this.pend); for (const k of Object.keys(rp)) if (rp[k] === undefined) delete rp[k]; }
    if (this.doc.track) rp.ins = rp.ins?.a === this.who() ? rp.ins : { a: this.who(), d: this.now() }; else if (!inside) delete rp.ins;
    return rp;
  }
  who() { return this.author || 'Author'; }
  now() { const m = Math.floor(Date.now() / 6e4); if (m !== this.nowMin) { this.nowMin = m; this.nowText = `${new Date(m * 6e4).toISOString().slice(0, 19)}Z`; } return this.nowText; }

  /** Put text into the page (no undo step of its own). Returns the position behind it. */
  put(pos, text, rp = this.formatAt(pos)) {
    const { p, o } = pos, k = key(rp);
    let left = o;
    for (const c of p.childNodes) {
      const l = lenOf(c);
      if (isRun(c) && left >= 0 && left <= l && l && (c.getAttribute('data-r') || '') === k && c.childNodes.length === 1) { c.firstChild.insertData(left, text); return { p, o: o + text.length }; }
      left -= l;
      if (left < 0) break;
    }
    const at = splitAt(p, o);
    p.insertBefore(newRun(text, rp), at);
    if (textLen(p) === text.length) renderPara(p, this.doc); else tidy(p, this.doc);
    return { p, o: o + text.length };
  }
  type(text) {
    if (!text) return;
    let sel = this.selection();
    if (/[\n\r]/.test(text)) { this.insertPlain(text); return; }
    if (!sel.collapsed || this.image) {
      const pend = this.pend || (sel.a.p === sel.b.p || !this.image ? rpAt(sel) : null);
      this.edit('Typing', () => { const at = this.remove(sel); this.pend = this.pend || (pend && !this.doc.track ? onlyLook(pend) : null); const to = this.put(at, text); this.pend = null; return [to]; }, { merge: false, key: 'Typing' });
      return;
    }
    const pos = this.put(sel.a, text);
    this.keep = true; this.pend = null;
    this.caret(pos);
    this.typed();
    if (text === ' ') this.autoFormat(pos);
    this.reveal(this.caretRect());
  }
  caret(pos) { const [n, o] = pointOf(pos); getSelection().collapse(n, o); this.lastSel = { a: pos, b: pos, collapsed: true, root: this.rootOf(pos.p) }; clearTimeout(this.keepTimer); this.keepTimer = setTimeout(() => { this.keep = false; }, 0); }

  /** "- " starts a list, a web address becomes a link. */
  autoFormat({ p, o }) {
    const before = paraText(p).slice(0, o - 1);
    const hit = !ppOf(p).num && before.length < 4 && LISTS.find(([re]) => re.test(before));
    if (hit && !this.doc.track && !isHeading(this.doc.styles, p.dataset.s)) {
      const kind = hit[1] === 'letterAuto' ? 'letter' : hit[1];
      if (hit[1] === 'letterAuto' && before !== 'A.') return;
      this.edit('Automatic list', () => { childrenIn(p, 0, o).forEach(n => n.remove()); this.setList([p], kind); return [{ p, o: 0 }]; });
      return;
    }
    const m = before.match(URL_END);
    if (m && p.childNodes.length) {
      const from = o - 1 - m[1].length, runs = childrenOf(p, from, o - 1);
      if (runs.some(n => !isRun(n) || rpOf(n).l)) return;
      const url = /@/.test(m[1]) && !/^https?:/i.test(m[1]) ? `mailto:${m[1]}` : /^www/i.test(m[1]) ? `https://${m[1]}` : m[1];
      this.edit('Automatic link', d => { const cs = d.useStyle('Hyperlink'); for (const n of childrenIn(p, from, o - 1)) patchRun(n, { l: url, cs }); renderPara(p, d); return [{ p, o }]; });
    }
  }

  startCompose() {
    this.composing = true;
    if (!this.waiting) this.beforeView = this.viewState();
    let sel = this.selection();
    if (!sel) return;
    if (!sel.collapsed) { this.edit('Typing', () => [this.remove(sel)]); sel = this.selection(); }
    // The browser writes into the run that holds the cursor: give it one with the right look
    const rp = this.formatAt(sel.a), [n] = pointOf(sel.a);
    if (n.nodeType === 3 && isRun(n.parentNode) && (n.parentNode.getAttribute('data-r') || '') === key(rp)) return;
    const run = newRun('\u200b', rp);
    sel.a.p.insertBefore(run, splitAt(sel.a.p, sel.a.o));
    [...sel.a.p.children].filter(isFiller).forEach(x => x.remove());
    getSelection().collapse(run.firstChild, 1);
  }
  endCompose() {
    this.composing = false; this.pend = null;
    const s = getSelection(), n = s.focusNode, p = paraOf(n);
    if (!p) return;
    let pos = this.near(n, s.focusOffset);
    const pre = n.nodeType === 3 ? (n.data.slice(0, s.focusOffset).match(/\u200b/g) || []).length : 0;
    for (const r of p.children) if (isRun(r) && r.textContent.includes('\u200b')) r.textContent = r.textContent.replace(/\u200b/g, '');
    tidy(p, this.doc);
    pos = { p, o: Math.max(0, Math.min(pos.o - pre, textLen(p))) };
    this.caret(pos);
    this.typed();
  }
  /** Input the browser made itself (input methods, some phone keyboards). */
  afterInput() {
    if (this.composing) { this.soon(); return; }
    const pos = this.selection()?.a;
    if (!pos) return;
    if (tidy(pos.p, this.doc)) this.caret({ p: pos.p, o: Math.min(pos.o, textLen(pos.p)) });
    this.typed();
  }

  insertPlain(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    this.edit('Paste', (d, sel) => {
      const at = this.remove(sel), rp = this.formatAt(at);
      let pos = at;
      lines.forEach((l, i) => { if (i) pos = this.split(pos); l.split('\t').forEach((s, k) => { if (k) pos = this.putAtom(pos, newAtom('tab', {}, rp, d)); if (s) pos = this.put(pos, s, rp); }); });
      return [pos];
    });
  }

  // ─── Removing ──────────────────────────────────────────────────────────────

  /** Take away a range. Returns the position that is left. */
  remove(sel) {
    if (this.image) { const p = paraOf(this.image), pos = this.posBefore(this.image); this.dropNodes([this.image]); this.pickImage(null); renderPara(p, this.doc); return pos; }
    const { a, b } = sel;
    if (sel.collapsed || a.p === b.p && a.o === b.o) return a;
    const cells = T.selectedCells(this, sel);
    if (cells) { for (const td of cells) for (const p of this.allParas(td)) this.clearPart(p, 0, textLen(p)); return { p: cells[0].querySelector('p'), o: 0 }; }
    if (a.p === b.p) { this.clearPart(a.p, a.o, b.o); return a; }
    if (this.doc.track) { for (const [p, x, y] of this.spans({ ...sel })) this.clearPart(p, x, y); return a; }
    const all = this.allParas(sel.root), mid = all.slice(all.indexOf(a.p) + 1, all.indexOf(b.p));
    const same = cont(a.p) === cont(b.p), sections = cont(a.p).dataset.sec && cont(b.p).dataset.sec;
    this.clearPart(a.p, a.o, textLen(a.p)); this.clearPart(b.p, 0, b.o);
    const r = document.createRange(); r.setStartAfter(a.p); r.setEndBefore(b.p);
    for (const x of this.flow.querySelectorAll('table, .toc, .rawblock')) if (x.isConnected && sel.root === this.flow && !x.contains(a.p) && !x.contains(b.p) && r.comparePoint(x.parentNode, [...x.parentNode.childNodes].indexOf(x)) === 0) x.remove();
    for (const p of mid) if (p.isConnected) { if (cont(p) === cont(a.p) || cont(p) === cont(b.p)) p.remove(); else this.clearPart(p, 0, textLen(p)); }
    if (same) this.join(a.p, b.p); else if (sections) {
      const sa = cont(a.p), sb = cont(b.p);
      for (let s = sa.nextElementSibling; s && s !== sb;) { const n = s.nextElementSibling; s.remove(); s = n; }
      this.mergeSections(sa, sb); this.join(a.p, b.p);
    }
    return a;
  }
  mergeSections(sa, sb) {
    const d = this.doc, x = d.section(sa.dataset.sec), y = d.section(sb.dataset.sec);
    sb.prepend(...this.pager.blocks(sa)); sa.remove();
    d.sections = d.sections.filter(s => s !== x).map(s => (s === y ? { ...y, type: x.type, hdr: { ...x.hdr, ...y.hdr }, ftr: { ...x.ftr, ...y.ftr }, mod: true } : s));
  }
  /** Append paragraph b to a. An empty first paragraph gives way to the look of the second. */
  join(a, b) {
    if (!textLen(a) && textLen(b)) { a.dataset.s = b.dataset.s; if (b.dataset.p) a.dataset.p = b.dataset.p; else delete a.dataset.p; }
    [...a.children].filter(isFiller).forEach(f => f.remove());
    for (const c of [...b.childNodes]) if (!isFiller(c)) a.append(c);
    b.remove(); delete a.dataset.o;
    renderPara(a, this.doc); tidy(a, this.doc);
  }
  clearPart(p, x, y) { if (x >= y) return; this.dropNodes(childrenIn(p, x, y)); renderPara(p, this.doc); tidy(p, this.doc); }
  /** Remove runs, or mark them as deleted while changes are tracked. */
  dropNodes(nodes) {
    for (const n of nodes) {
      const rp = rpOf(n);
      if (n.dataset?.a === 'z' && n.dataset.k) { if (this.doc.track) continue; const r = this.doc.raw.get(n.dataset.k); if (r?.kind === 'mark') continue; }
      if (!this.doc.track || rp.ins?.a === this.who()) n.remove(); else if (!rp.del) patchRun(n, { del: { a: this.who(), d: this.now() } });
    }
  }
  posBefore(n) { let o = 0; for (let s = n.previousSibling; s; s = s.previousSibling) o += lenOf(s); return { p: paraOf(n), o }; }
  replaceRange(a, b, text) { const rp = rpAt({ a, b }); const at = this.remove({ a, b, root: this.rootOf(a.p) }); return [this.put(at, text, this.doc.track ? this.formatAt(at) : rp)]; }

  erase(dir, unit) {
    const sel = this.selection(), { a } = sel;
    if (!sel.collapsed || this.image) { this.edit('Delete', () => [this.remove(sel)]); return; }
    const p = a.p, n = textLen(p), text = paraText(p);
    if (dir < 0 ? a.o > 0 : a.o < n) {
      let o = a.o;
      if (unit === 'line') { const s = getSelection(); s.modify('extend', dir < 0 ? 'backward' : 'forward', 'lineboundary'); const f = this.near(s.focusNode, s.focusOffset); o = f?.p === p ? f.o : dir < 0 ? 0 : n; } else if (dir < 0) {
        const head = text.slice(0, a.o);
        if (unit === 'char') o = a.o - ([...chars.segment(head.slice(-40))].at(-1)?.segment.length || 1); else { const segs = [...words.segment(head)]; let k = segs.length - 1; while (k > 0 && !segs[k].isWordLike && /^\s+$/.test(segs[k].segment)) k--; o = segs[k]?.index ?? 0; }
      } else {
        const tail = text.slice(a.o);
        if (unit === 'char') o = a.o + ([...chars.segment(tail.slice(0, 40))][0]?.segment.length || 1); else { const segs = [...words.segment(tail)]; let k = 0, e = segs[0].segment.length; if (/^\s+$/.test(segs[0].segment) && segs[1]) { k = 1; e += segs[1].segment.length; } else while (k + 1 < segs.length && /^\s+$/.test(segs[k + 1].segment)) { k++; e += segs[k].segment.length; } o = a.o + e; }
      }
      const x = Math.min(a.o, o), y = Math.max(a.o, o);
      if (!this.waiting) this.beforeView = this.viewState();
      this.clearPart(p, x, y);
      this.keep = true;
      this.caret({ p, o: this.doc.track && dir > 0 ? y : x });
      this.typed('Delete');
      this.reveal(this.caretRect());
      return;
    }
    if (dir < 0) this.eraseStart(p); else this.eraseEnd(p);
  }
  /** Backspace at the start of a paragraph. */
  eraseStart(p) {
    const pp = ppOf(p), box = cont(p), prev = p.previousElementSibling || (p.parentElement.className === 'colpart' ? p.parentElement.previousElementSibling?.lastElementChild : null), at = [{ p, o: 0 }];
    if (pp.num && String(pp.num.id) !== '0') { this.edit('Remove from list', () => { this.setPp(p, { num: resolve(this.doc.styles, p.dataset.s).pp.num ? { id: '0', lv: 0 } : undefined, il: undefined, fi: undefined }); return at; }); return; }
    if (pp.pb) { this.edit('Remove page break', () => { this.setPp(p, { pb: undefined }); return at; }); return; }
    if (pp.il > 0 || pp.fi) { this.edit('Indent', () => { this.setPp(p, { il: undefined, fi: undefined }); return at; }); return; }
    if (!prev) {
      const before = box.previousElementSibling;
      if (box.dataset.sec && before?.dataset.sec) this.edit('Remove section break', () => { this.mergeSections(before, box); return at; });
      return;
    }
    if (isText(prev)) {
      if (ppOf(prev).pba) { this.edit('Remove page break', () => { this.setPp(prev, { pba: undefined }); return at; }); return; }
      if (this.doc.track) { this.select({ p: prev, o: textLen(prev) }); return; }
      const o = textLen(prev);
      this.edit('Delete', () => { this.join(prev, p); return [{ p: prev, o }]; });
    } else if (prev.localName === 'table') {
      const last = [...prev.querySelectorAll('p')].at(-1);
      if (!textLen(p) && p.nextElementSibling) this.edit('Delete', () => { p.remove(); return [{ p: last, o: textLen(last) }]; }); else this.select({ p: last, o: textLen(last) });
    } else this.edit('Delete', () => { prev.remove(); return at; });
  }
  eraseEnd(p) {
    const o = textLen(p), at = [{ p, o }], next = p.nextElementSibling, box = cont(p);
    if (ppOf(p).pba) { this.edit('Remove page break', () => { this.setPp(p, { pba: undefined }); return at; }); return; }
    if (!next) { const after = box.nextElementSibling; if (box.dataset.sec && after?.dataset.sec) this.edit('Remove section break', () => { this.mergeSections(box, after); return at; }); return; }
    if (isText(next)) {
      if (ppOf(next).pb) { this.edit('Remove page break', () => { this.setPp(next, { pb: undefined }); return at; }); return; }
      if (this.doc.track) { this.select({ p: next, o: 0 }); return; }
      this.edit('Delete', () => { if (!o) { p.remove(); return [{ p: next, o: 0 }]; } this.join(p, next); return at; });
    } else if (next.localName === 'table') { const q = next.querySelector('p'); if (!o && p.previousElementSibling) this.edit('Delete', () => { p.remove(); return [{ p: q, o: 0 }]; }); else this.select({ p: q, o: 0 }); } else this.edit('Delete', () => { next.remove(); return at; });
  }

  // ─── Paragraph breaks ──────────────────────────────────────────────────────

  /** Divide a paragraph; returns the start of the second one. */
  split({ p, o }) {
    const n = textLen(p), look = this.formatAt({ p, o }), q = p.cloneNode(false), pp = ppOf(p);
    delete q.dataset.o; delete q.dataset.pg; q.removeAttribute('data-m');
    const at = splitAt(p, o);
    for (let c = at; c;) { const x = c.nextSibling; if (!isFiller(c)) q.append(c); c = x; }
    p.after(q);
    const { pb, pba, ...rest } = pp, next = this.doc.style(p.dataset.s)?.next;
    if (o === n && o > 0 && next && next !== p.dataset.s && this.doc.styles.map[next]) { q.dataset.s = next; setData(q, 'p', pba ? { pba } : {}); } else {
      const mark = onlyLook(look);
      setData(q, 'p', { ...rest, ...(pba ? { pba } : {}), ...(!textLen(q) && key(mark) ? { rp: mark } : {}) });
    }
    if (o === 0) setData(p, 'p', { ...rest, ...(pb ? { pb } : {}) }); else setData(p, 'p', { ...rest, ...(pb ? { pb } : {}) });
    renderPara(p, this.doc); renderPara(q, this.doc);
    return { p: q, o: 0 };
  }
  enter() {
    const sel = this.selection();
    if (sel.collapsed && !this.image && !textLen(sel.a.p)) {
      const p = sel.a.p, pp = ppOf(p);
      if (pp.num && String(pp.num.id) !== '0') {
        this.edit('End list', () => { if (pp.num.lv > 0) this.setPp(p, { num: { ...pp.num, lv: pp.num.lv - 1 } }); else this.setPp(p, { num: undefined, il: undefined, fi: undefined }); if (!pp.num.lv && p.dataset.s === findStyle(this.doc.styles, 'ListParagraph')) { p.dataset.s = this.doc.styles.normal; renderPara(p, this.doc); } return [{ p, o: 0 }]; });
        return;
      }
    }
    if (sel.collapsed) { const m = paraText(sel.a.p).slice(0, sel.a.o).match(URL_END); if (m) { this.keep = true; this.autoFormat({ p: sel.a.p, o: sel.a.o + 1 }); } }
    this.edit('New paragraph', (d, s) => [this.split(this.remove(s))], { keep: false });
  }
  insertBreak(kind) {
    if (kind === 'line') { this.insertAtom('br', {}, 'Line break'); return; }
    const sel = this.selection();
    if (sel.a.p.closest('td') || sel.root !== this.flow) return;
    this.edit(kind === 'page' ? 'Page break' : 'Section break', (d, s) => {
      let at = this.remove(s);
      const start = at.o === 0 && !textLen(at.p) && isText(at.p.previousElementSibling);
      if (!start) at = this.split(at);
      if (kind === 'page') { if (textLen(at.p) || start || at.p.previousElementSibling) this.setPp(at.p, { pb: 1 }); return [at]; }
      const el = cont(at.p), old = d.section(el.dataset.sec), nu = { ...old, ...newSection(), ...pick(old), hdr: {}, ftr: {}, type: kind === 'continuous' ? 'continuous' : 'nextPage', mod: true, xml: old.xml };
      delete nu.start;
      const s2 = document.createElement('section'); s2.dataset.sec = nu.id;
      const all = this.pager.blocks(el), i = all.indexOf(at.p);
      s2.append(...all.slice(i)); el.after(s2);
      if (i === 0) el.append(newPara(d));
      const k = d.sections.indexOf(old);
      d.sections = [...d.sections.slice(0, k + 1), nu, ...d.sections.slice(k + 1)];
      return [at];
    });
  }

  // ─── Atoms ─────────────────────────────────────────────────────────────────

  putAtom({ p, o }, node) { p.insertBefore(node, splitAt(p, o)); tidy(p, this.doc); renderPara(p, this.doc); return { p, o: o + lenOf(node) }; }
  insertAtom(kind, attrs, label, rp) { let node; this.edit(label, (d, s) => { const at = this.remove(s); node = newAtom(kind, attrs, rp || this.formatAt(at), d); return [this.putAtom(at, node)]; }); return node; }
  insertTab() { this.insertAtom('tab', {}, 'Tab'); }
  insertText(text) { this.edit('Insert', (d, s) => { const at = this.remove(s); return [this.put(at, text)]; }); }
  insertField(instr, text) { this.insertAtom('fld', { 'data-f': key({ i: instr }), text }, 'Insert field'); }

  insertImages(list) {
    const { doc } = this, sel = this.selection(), box = (sel.a.p.closest('td') || cont(sel.a.p)).clientWidth / this.pager.constructor.PXR || 451;
    let node;
    this.edit('Insert picture', (d, s) => {
      let at = this.remove(s);
      for (const { m, w, h, alt } of list) { const f = Math.min(1, Math.max(box, 40) / w, 640 / h); node = newAtom('img', { 'data-i': key({ m, w: Math.round(w * f * 10) / 10, h: Math.round(h * f * 10) / 10, alt: alt || undefined }) }, {}, d); at = this.putAtom(at, node); }
      return [at];
    });
    if (node) this.pickImage(node);
    void doc;
  }
  updateImage(patch, label = 'Picture', opts = {}) {
    const img = this.image;
    if (!img) return;
    this.edit(label, d => { const i = { ...parse(img.dataset.i), ...patch }; for (const k of Object.keys(i)) if (i[k] === undefined || i[k] === null) delete i[k]; img.dataset.i = key(i); renderImage(img, d); }, opts);
    this.pickImage(img);
  }
  pickImage(img) {
    this.image = img;
    if (img) {
      this.keepImage = true;
      const root = this.rootOf(img); if (root && document.activeElement !== root) root.focus({ preventScroll: true });
      const r = document.createRange(); r.selectNode(img); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      setTimeout(() => { this.keepImage = false; }, 30);
    }
    this.frame();
    emit('selection', this.info());
  }
  /** The frame with handles around the chosen picture. */
  frame() {
    let f = this.box;
    if (!this.image?.isConnected) { f?.remove(); this.box = null; return; }
    if (!f) {
      f = this.box = document.createElement('div'); f.className = 'imgbox';
      for (const h of ['nw', 'ne', 'sw', 'se', 'e', 's']) { const i = document.createElement('i'); i.dataset.h = h; f.append(i); }
      f.append(document.createElement('b'));
      f.addEventListener('pointerdown', e => this.resizeImage(e));
      this.stage.append(f);
    }
    const r = this.image.getBoundingClientRect(), o = this.stage.getBoundingClientRect(), z = this.zoom;
    f.style.cssText = `left:${(r.left - o.left) / z}px;top:${(r.top - o.top) / z}px;width:${r.width / z}px;height:${r.height / z}px`;
    f.lastChild.hidden = true;
  }
  resizeImage(e) {
    const h = e.target.dataset?.h;
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    const { image, box, zoom } = this, d = parse(image.dataset.i), x0 = e.clientX, y0 = e.clientY, k = 72 / 96 / zoom;
    let w = d.w, hh = d.h;
    e.target.setPointerCapture(e.pointerId);
    const move = ev => {
      const dx = (ev.clientX - x0) * k * (h.includes('w') ? -1 : 1), dy = (ev.clientY - y0) * k * (h.includes('n') ? -1 : 1);
      if (h === 'e') { w = Math.max(6, d.w + dx); hh = d.h; } else if (h === 's') { hh = Math.max(6, d.h + dy); w = d.w; } else {
        const f = Math.max((d.w + dx) / d.w, (d.h + dy) / d.h, 6 / Math.min(d.w, d.h)); w = d.w * f; hh = d.h * f;
        if (ev.shiftKey) { w = Math.max(6, d.w + dx); hh = Math.max(6, d.h + dy); }
      }
      image.style.width = `${w}pt`; image.style.height = `${hh}pt`;
      this.frame();
      const u = document.documentElement.lang === 'en' && usesLetter() ? [72, 'in'] : [28.3465, 'cm'];
      box.lastChild.hidden = false; box.lastChild.textContent = `${(w / u[0]).toFixed(1)} × ${(hh / u[0]).toFixed(1)} ${u[1]}`;
    };
    const up = () => { e.target.removeEventListener('pointermove', move); e.target.removeEventListener('pointerup', up); this.updateImage({ w: Math.round(w * 10) / 10, h: Math.round(hh * 10) / 10 }, 'Resize picture'); };
    e.target.addEventListener('pointermove', move); e.target.addEventListener('pointerup', up);
  }

  // ─── Notes, comments, tracked changes ──────────────────────────────────────

  insertNote(type = 'footnote') {
    if (this.selection().root !== this.flow) return;
    const k = type === 'endnote' ? 'e' : 'f', ids = Object.keys(this.doc.notes).filter(x => x[0] === k).map(x => +x.slice(1) || 0), id = `${k}${Math.max(0, ...ids) + 1}`;
    this.edit(type === 'endnote' ? 'Endnote' : 'Footnote', (d, s) => {
      const ft = d.useStyle('FootnoteText'), cs = d.useStyle('FootnoteReference'), at = s.b;
      d.notes = { ...d.notes, [id]: { type, html: `<p data-s="${ft}"></p>` } };
      return [this.putAtom(at, newAtom('fn', { 'data-n': id }, { cs, ...(d.track ? { ins: { a: this.who(), d: this.now() } } : {}) }, d))];
    });
    this.after(true);
    this.openNote(id);
  }
  openNote(id) {
    if (this.doc.notes[id]?.type === 'endnote') { emit('endnote', id); return; }
    const n = this.stage.querySelector(`.note[data-note="${CSS.escape(id)}"]`), p = n && [...n.querySelectorAll('p')].at(-1);
    if (p) { this.select({ p, o: textLen(p) }); this.show(n); }
  }
  setNote(id, text) { this.edit('Endnote', d => { const s = d.useStyle('FootnoteText'); d.notes = { ...d.notes, [id]: { ...d.notes[id], html: text.split('\n').map(l => { const p = newPara(d, s); if (l) { p.replaceChildren(newRun(l, {})); } return toHtml(p); }).join('') } }; }); }

  addComment(text) {
    const id = String(Math.max(-1, ...Object.keys(this.doc.comments).map(Number)) + 1);
    this.edit('Add comment', (d, s) => {
      let sel = s;
      if (s.collapsed) { const t = paraText(s.a.p), w = [...words.segment(t)].find(x => x.index <= s.a.o && x.index + x.segment.length >= s.a.o && x.isWordLike); sel = w ? { ...s, a: { p: s.a.p, o: w.index }, b: { p: s.a.p, o: w.index + w.segment.length } } : { ...s, a: { p: s.a.p, o: 0 }, b: { p: s.a.p, o: textLen(s.a.p) } }; }
      let hit = 0;
      for (const [p, x, y] of this.spans(sel)) { for (const n of childrenIn(p, x, y)) if (isRun(n) || isAtom(n)) { patchRun(n, { cm: [rpOf(n).cm, id].filter(x => x !== undefined && x !== '').join(',') }); hit++; } renderPara(p, d); }
      if (!hit) this.put(sel.a, '\u00a0', { cm: id });
      d.comments = { ...d.comments, [id]: { author: this.who(), date: this.now(), text } };
    });
    return id;
  }
  editComment(id, patch, label = 'Edit comment') { this.edit(label, d => { d.comments = { ...d.comments, [id]: { ...d.comments[id], ...patch } }; }); }
  reply(id, text) { const n = String(Math.max(-1, ...Object.keys(this.doc.comments).map(Number)) + 1); this.edit('Reply', d => { d.comments = { ...d.comments, [n]: { author: this.who(), date: this.now(), text, parent: id } }; }); }
  deleteComment(id) {
    this.edit('Delete comment', d => {
      const gone = new Set([id, ...Object.keys(d.comments).filter(k => d.comments[k].parent === id)]);
      d.comments = Object.fromEntries(Object.entries(d.comments).filter(([k]) => !gone.has(k)));
      for (const n of this.flow.querySelectorAll('[data-cm]')) { const left = String(rpOf(n).cm || '').split(',').filter(x => !gone.has(x)).join(','); if (left !== rpOf(n).cm) { patchRun(n, { cm: left || undefined }); this.touch.add(paraOf(n)); } }
      for (const p of this.touch) tidy(p, d);
      this.touch.clear();
    });
  }
  touch = new Set();

  /** Tracked changes in reading order: neighbouring runs by one author count as one. */
  changes() {
    const out = [];
    let last = null;
    for (const n of this.flow.querySelectorAll('[data-r*=\'"ins"\'], [data-r*=\'"del"\']')) {
      const rp = rpOf(n), kind = rp.del ? 'del' : rp.ins ? 'ins' : null;
      if (!kind || n.closest('.toc, .ends')) continue;
      const who = rp[kind], text = isRun(n) ? n.textContent : n.localName === 'img' ? '🖼' : ' ';
      if (last && last.kind === kind && last.author === who.a && last.nodes.at(-1).nextElementSibling === n) { last.nodes.push(n); last.text += text; } else out.push(last = { kind, author: who.a, date: who.d, text, nodes: [n] });
    }
    return out;
  }
  /** Accept or reject tracked changes. */
  resolveChanges(list, accept) {
    this.edit(accept ? 'Accept change' : 'Reject change', d => {
      const ps = new Set();
      for (const c of list) for (const n of c.nodes) { if (!n.isConnected) continue; ps.add(paraOf(n)); if ((c.kind === 'ins') === accept) patchRun(n, { [c.kind]: undefined }); else n.remove(); }
      for (const p of ps) { tidy(p, d); renderPara(p, d); }
    });
  }

  // ─── Text formatting ───────────────────────────────────────────────────────

  /** All that applies to a run: defaults, paragraph style, character style and its own formatting. */
  effective(n, p = paraOf(n)) { return this.look(p, n ? rpOf(n) : { ...ppOf(p).rp }); }
  look(p, rp) {
    const k = `${p.dataset.s}|${rp.cs || ''}`;
    if (this.lookOf !== this.doc.styles) { this.lookOf = this.doc.styles; this.looks = new Map(); }
    let base = this.looks.get(k);
    if (!base) { base = { ...resolve(this.doc.styles, p.dataset.s, { defaults: true }).rp, ...(rp.cs ? resolve(this.doc.styles, rp.cs).rp : {}) }; this.looks.set(k, base); }
    return { ...base, ...rp };
  }
  /** Change text formatting: undefined removes a setting. */
  format(patch, label = 'Formatting', opts = {}) {
    const sel = this.selection();
    if (!sel) return;
    if (sel.collapsed && !this.image) {
      this.pend = { ...this.pend, ...patch };
      if (!textLen(sel.a.p)) { this.edit(label, () => { this.setPp(sel.a.p, { rp: clean({ ...ppOf(sel.a.p).rp, ...patch }) }); return [sel.a]; }, opts); this.pend = null; }
      this.focus(); this.keep = true; setTimeout(() => { this.keep = false; }, 60);
      emit('selection', this.info());
      return;
    }
    this.edit(label, (d, s) => {
      const spans = this.spans(s);
      for (const [p, x, y] of spans) {
        const n = textLen(p);
        for (const c of childrenIn(p, x, y)) if (isRun(c) || isAtom(c) && c.localName !== 'img') patchRun(c, patch);
        if (x === 0 && y === n && !('l' in patch) && !('cs' in patch)) setData(p, 'p', clean({ ...ppOf(p), rp: clean({ ...ppOf(p).rp, ...patch }) }));
        renderPara(p, d); tidy(p, d);
      }
      return [s.a, s.b];
    }, { reveal: false, ...opts });
  }
  toggle(k, on = k === 'u' ? 'single' : k === 'strike' || k === 'caps' || k === 'sc' ? 1 : k === 'super' || k === 'sub' ? k : 1) {
    const label = { b: 'Bold', i: 'Italic', u: 'Underline', strike: 'Strikethrough', super: 'Superscript', sub: 'Subscript', sc: 'Small caps', caps: 'All caps' }[k];
    const prop = k === 'super' || k === 'sub' ? 'va' : k, now = this.info().rp || {}, isOn = prop === 'va' ? now.va === k : prop === 'u' ? now.u && now.u !== 'none' : !!now[prop];
    if (!isOn) { this.format({ [prop]: on }, label); return; }
    // Switch off: a style that says "bold" needs an explicit "not bold"
    const p = this.selection().a.p, base = this.look(p, {});
    const off = prop === 'va' ? undefined : prop === 'u' ? (base.u && base.u !== 'none' ? 'none' : undefined) : base[prop] ? 0 : undefined;
    this.format({ [prop]: off }, label);
  }
  clearFormat() {
    const sel = this.selection();
    if (sel.collapsed) { const p = sel.a.p; this.edit('Clear formatting', d => { for (const c of p.children) if (isRun(c)) patchRun(c, bare()); const pp = ppOf(p); setData(p, 'p', clean({ num: pp.num, pb: pp.pb, pba: pp.pba })); renderPara(p, d); tidy(p, d); return [sel.a]; }); return; }
    this.format(bare(), 'Clear formatting');
  }
  setLink(url, text) {
    this.edit(url ? 'Link' : 'Remove link', (d, s) => {
      let { a, b } = s;
      const cur = !s.collapsed ? null : this.linkAt(a);
      if (cur) { a = cur.a; b = cur.b; }
      const cs = url ? d.useStyle('Hyperlink') : undefined;
      if (text !== undefined && a.p === b.p && paraText(a.p).slice(a.o, b.o) !== text) { const rp = rpAt({ a, b }); this.remove({ a, b, root: s.root }); this.put(a, text, clean({ ...rp, ...(this.doc.track ? { ins: { a: this.who(), d: this.now() } } : {}) })); b = { p: a.p, o: a.o + text.length }; }
      for (const [p, x, y] of this.spans({ a, b, root: s.root })) { for (const c of childrenIn(p, x, y)) if (isRun(c)) patchRun(c, { l: url || undefined, cs: url ? cs : /hyperlink/i.test(d.style(rpOf(c).cs)?.name || rpOf(c).cs || '') ? undefined : rpOf(c).cs }); renderPara(p, d); tidy(p, d); }
      return [url ? b : a, b];
    });
  }
  /** The link around a position: { a, b, url, text }. */
  linkAt({ p, o }) {
    let at = 0, hit = null;
    for (const c of p.childNodes) { const l = lenOf(c), u = isRun(c) ? rpOf(c).l : null; if (hit && u === hit.url) hit.b = at + l; else if (hit && l) break; else if (u && at <= o && at + l >= o) hit = { url: u, a: at, b: at + l }; else if (!hit && at > o) break; at += l; }
    if (!hit) return null;
    for (let c = splitlessChild(p, hit.a)?.previousSibling, x = hit.a; c && isRun(c) && rpOf(c).l === hit.url; c = c.previousSibling) { x -= lenOf(c); hit.a = x; }
    return { url: hit.url, a: { p, o: hit.a }, b: { p, o: hit.b }, text: paraText(p).slice(hit.a, hit.b) };
  }

  // ─── Paragraph formatting ──────────────────────────────────────────────────

  setPp(p, patch) { setData(p, 'p', clean({ ...ppOf(p), ...patch })); renderPara(p, this.doc); }
  formatPara(patch, label = 'Paragraph', opts = {}) { this.edit(label, (d, s) => { for (const p of this.paras(s)) this.setPp(p, typeof patch === 'function' ? patch(ppOf(p), p) : patch); return [s.a, s.b]; }, { reveal: false, ...opts }); }
  setStyle(id) {
    this.edit('Paragraph style', (d, s) => {
      const st = d.useStyle(id), head = isHeading(d.styles, st);
      for (const p of this.paras(s)) {
        const { al, pb, pba, num } = ppOf(p);
        p.dataset.s = st;
        setData(p, 'p', clean({ al: head ? undefined : al, pb, pba, num: head || st === findStyle(d.styles, 'NoSpacing') ? undefined : num }));
        const runs = [...p.children].filter(isRun), looks = new Set(runs.map(r => key(onlyLook(rpOf(r)))));
        if (looks.size === 1) for (const r of runs) patchRun(r, { font: undefined, size: undefined, color: undefined, b: undefined, i: undefined });
        renderPara(p, d); tidy(p, d);
      }
      return [s.a, s.b];
    }, { reveal: false });
  }
  setList(ps, kind) {
    const d = this.doc;
    let id = null;
    const near = ps[0].previousElementSibling, nn = isText(near) && ppOf(near).num;
    if (nn && String(nn.id) !== '0' && kindOf(d.lists, nn.id) === kind) id = nn.id;
    if (!id) [d.lists, id] = addList(d.lists, kind);
    const lp = d.useStyle('ListParagraph');
    for (const p of ps) { const o = ppOf(p); if (p.dataset.s === d.styles.normal && lp) p.dataset.s = lp; this.setPp(p, { num: { id, lv: o.num?.lv || 0 }, il: undefined, fi: undefined }); }
  }
  list(kind) {
    this.edit(isBullet(kind) ? 'Bulleted list' : 'Numbered list', (d, s) => {
      let ps = this.paras(s);
      const nums = ps.map(p => ppOf(p).num), live = nums.filter(n => n && String(n.id) !== '0');
      if (live.length === ps.length && live.every(n => kindOf(d.lists, n.id) === kind)) {
        for (const p of ps) { if (p.dataset.s === findStyle(d.styles, 'ListParagraph')) p.dataset.s = d.styles.normal; this.setPp(p, { num: undefined, il: undefined, fi: undefined }); }
        return [s.a, s.b];
      }
      if (s.collapsed && live.length) { // change the whole list
        const id = live[0].id, step = (p, k) => { const n = p[k]; return isText(n) && String(ppOf(n).num?.id) === String(id) ? n : null; };
        for (let p = step(ps[0], 'previousElementSibling'); p; p = step(p, 'previousElementSibling')) ps.unshift(p);
        for (let p = step(ps.at(-1), 'nextElementSibling'); p; p = step(p, 'nextElementSibling')) ps.push(p);
      }
      const filled = ps.filter(p => textLen(p)); if (filled.length && ps.length > 1) ps = filled;
      this.setList(ps, kind);
      return [s.a, s.b];
    }, { reveal: false });
  }
  restart(value = 1) {
    this.edit('Restart numbering', (d, s) => {
      const p = s.a.p, num = ppOf(p).num;
      if (!num) return null;
      const [lists, id] = restartList(d.lists, num.id, value, num.lv || 0);
      d.lists = lists;
      const all = this.allParas(s.root);
      for (const q of all.slice(all.indexOf(p))) { const n = ppOf(q).num; if (n && String(n.id) === String(num.id)) this.setPp(q, { num: { ...n, id } }); }
      return [s.a, s.b];
    });
  }
  continueList() {
    this.edit('Continue numbering', (d, s) => {
      const p = s.a.p, num = ppOf(p).num, all = this.allParas(s.root), i = all.indexOf(p);
      const prev = num && all.slice(0, i).reverse().map(q => ppOf(q).num).find(n => n && String(n.id) !== '0' && String(n.id) !== String(num.id) && kindOf(d.lists, n.id) === kindOf(d.lists, num.id));
      if (!prev) return null;
      for (const q of all.slice(i)) { const n = ppOf(q).num; if (n && String(n.id) === String(num.id)) this.setPp(q, { num: { ...n, id: prev.id } }); }
      return [s.a, s.b];
    });
  }
  indent(dir) {
    this.formatPara((pp, p) => {
      if (pp.num && String(pp.num.id) !== '0') { const lv = Math.max(0, Math.min(8, (pp.num.lv || 0) + dir)); return levelOf(this.doc.lists, { ...pp.num, lv }) ? { num: { ...pp.num, lv }, il: undefined, fi: undefined } : {}; }
      const il = Math.max(0, (pp.il ?? resolve(this.doc.styles, p.dataset.s, { defaults: true }).pp.il ?? 0) + dir * 36);
      return { il: il || (resolve(this.doc.styles, p.dataset.s).pp.il ? 0 : undefined) };
    }, 'Indent');
  }

  // ─── What the cursor is in ─────────────────────────────────────────────────

  info() {
    const { doc } = this;
    if (!doc) return { type: 'none' };
    const sel = this.selection();
    if (!sel) return { type: 'none' };
    const p = sel.a.p, pp = { ...resolve(doc.styles, p.dataset.s, { defaults: true, level: n => doc.level(n)?.pp }).pp, ...(ppOf(p).num ? doc.level(ppOf(p).num)?.pp : {}), ...ppOf(p) };
    if (ppOf(p).ls !== undefined || ppOf(p).lx !== undefined || ppOf(p).lm !== undefined) for (const k of ['ls', 'lx', 'lm']) if (ppOf(p)[k] === undefined) delete pp[k];
    const out = { type: this.image ? 'image' : 'text', style: p.dataset.s, pp, own: ppOf(p), root: sel.root === this.flow ? 'body' : sel.root.classList.contains('note') ? 'note' : 'hf', collapsed: sel.collapsed, table: p.closest('table'), cell: p.closest('td'), sec: p.closest('section')?.dataset.sec };
    const num = pp.num && String(pp.num.id) !== '0' ? pp.num : null;
    if (num && levelOf(doc.lists, num)) { out.list = kindOf(doc.lists, num.id); out.level = num.lv || 0; }
    if (this.image) { out.image = parse(this.image.dataset.i); return out; }
    if (sel.collapsed) {
      const rp = this.formatAt(sel.a); out.rp = this.look(p, rp);
      out.link = this.linkAt(sel.a);
    } else {
      let n = 0, rp = null;
      const spans = this.spans(sel);
      outer: for (const [q, x, y] of spans) {
        let at = 0;
        const st = q.dataset.s; if (st !== out.style) out.mixedStyle = true;
        for (const c of q.childNodes) {
          const l = lenOf(c), from = at; at += l;
          if (!l || !isRun(c) || from >= y || at <= x) continue;
          const e = this.look(q, rpOf(c));
          if (!rp) rp = { ...e }; else for (const k of ['font', 'size', 'b', 'i', 'u', 'strike', 'color', 'hl', 'va', 'sc', 'caps', 'sp']) if ((rp[k] || 0) !== (e[k] || 0)) rp[k] = k === 'font' || k === 'size' || k === 'color' ? '' : 0;
          if (rpOf(c).l) out.link ||= { url: rpOf(c).l };
          if (++n > 300) break outer;
        }
      }
      out.rp = rp || this.look(p, { ...ppOf(p).rp });
    }
    const [node] = pointOf(sel.a, 1), run = node?.parentElement; if (run?.dataset?.cm) out.comments = run.dataset.cm.split(',');
    return out;
  }

  // ─── Keyboard ──────────────────────────────────────────────────────────────

  keyDown(e) {
    if (e.isComposing || this.composing) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Tab' && !mod && !e.altKey) {
      done();
      const i = this.info(), sel = this.selection();
      if (i.cell && !e.ctrlKey) { T.nextCell(this, e.shiftKey ? -1 : 1); return; }
      if (i.list && (sel.a.o === 0 || !sel.collapsed)) { this.indent(e.shiftKey ? -1 : 1); return; }
      if (e.shiftKey) { this.indent(-1); return; }
      if (!sel.collapsed && sel.a.p !== sel.b.p) { this.indent(1); return; }
      this.insertTab();
      return;
    }
    if (k === 'Escape') { if (this.hf) { done(); this.leaveHf(); } else if (this.image) { done(); const pos = this.posBefore(this.image); this.pickImage(null); this.select({ p: pos.p, o: pos.o + 1 }); } else if (this.info().root === 'note') { done(); const n = getSelection().focusNode.parentElement.closest('.note')?.dataset.note, at = n && this.flow.querySelector(`[data-n="${CSS.escape(n)}"]`); if (at) { const pos = this.posBefore(at); this.select({ p: pos.p, o: pos.o + 1 }); this.reveal(this.caretRect()); } } return; }
    if (this.image && (k === 'Backspace' || k === 'Delete')) { done(); this.erase(-1, 'char'); return; }
    if (mod && k === 'Enter') { done(); this.insertBreak(e.shiftKey ? 'section' : 'page'); return; }
    if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'a') { done(); this.selectAll(); return; }
    if (this.image && /^Arrow/.test(k) && !mod) { done(); const pos = this.posBefore(this.image); this.pickImage(null); this.select({ p: pos.p, o: pos.o + (/Right|Down/.test(k) ? 1 : 0) }); }
    if (/^(Arrow|Page|Home|End)/.test(k)) { this.flush(); requestAnimationFrame(() => this.reveal(this.caretRect())); }
  }

  // ─── Mouse ─────────────────────────────────────────────────────────────────

  pointerDown(e) {
    if (e.target.closest('.imgbox')) return;
    if (this.hf && !this.hf.el.contains(e.target) && !e.target.closest('.hf-tag')) this.leaveHf();
    this.flush();
    const img = e.target.closest?.('img.im');
    if (img && this.rootOf(img) && e.button !== 1) { setTimeout(() => this.pickImage(img)); return; }
    if (this.image) this.pickImage(null);
  }
  click(e) {
    const fn = e.target.closest('span[data-a="fn"]');
    if (fn && !fn.closest('.note')) { this.openNote(fn.dataset.n); return; }
    const toc = e.target.closest('.toc');
    if (toc) { const l = e.target.closest('[data-l]')?.dataset.l; emit('toc', { toc, link: l }); return; }
    const l = e.target.closest('[data-l]')?.dataset.l;
    if (l && (e.ctrlKey || e.metaKey)) { e.preventDefault(); emit('followlink', l); return; }
    const cm = e.target.closest('[data-cm]')?.dataset.cm;
    if (cm) emit('comment', cm.split(',').at(-1));
    // A click below the last line of a page goes to the nearest text
    if (e.target === this.flow || e.target.dataset?.sec) { const pos = this.at(e.clientX, e.clientY); if (pos && getSelection().isCollapsed) this.select(pos); }
  }
  dblClick(e) {
    const hf = e.target.closest('.hf');
    if (hf && !hf.classList.contains('editing')) { e.preventDefault(); this.editHf(hf.dataset.kind, +hf.dataset.page); }
    if (e.target.closest('img.im')) emit('imagedialog');
  }
  /** Text position under the pointer. */
  at(x, y) {
    let n, o;
    if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); n = c?.offsetNode; o = c?.offset; } else { const r = document.caretRangeFromPoint?.(x, y); n = r?.startContainer; o = r?.startOffset; }
    if (n && this.rootOf(n) && paraOf(n)) return this.near(n, o);
    let best = null, d = Infinity;
    for (const p of this.allParas(this.hf?.el || this.flow)) { const r = p.getBoundingClientRect(), dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (dy < d) { d = dy; best = p; } }
    return best && { p: best, o: y < best.getBoundingClientRect().top ? 0 : textLen(best) };
  }

  hoverTable(e) {
    if (e.buttons || !this.doc || e.pointerType === 'touch') return;
    T.columnHandles(this, e);
  }

  // ─── Headers and footers ───────────────────────────────────────────────────

  editHf(kind, pageNo = this.currentPage()?.i || 0) {
    this.leaveHf();
    this.flush();
    // The pager does not redraw a page while one of its notes has the focus
    if (this.pager.over.contains(document.activeElement)) document.activeElement.blur();
    const { doc, pager } = this, page = pager.pages[pageNo];
    if (!page) return;
    let part = kind === 'hdr' ? page.hdr : page.ftr;
    if (!part) {
      const type = page.sec.title && page.inSec === 0 ? 'first' : doc.evenOdd && page.no % 2 === 0 ? 'even' : 'default', name = kind === 'hdr' ? 'header' : 'footer';
      let n = 1; while (doc.parts[`word/${name}${n}.xml`] || doc.origin?.files[`word/${name}${n}.xml`]) n++;
      part = `word/${name}${n}.xml`;
      doc.change(kind === 'hdr' ? 'Header' : 'Footer', d => { const s = d.useStyle(kind === 'hdr' ? 'Header' : 'Footer'); d.parts = { ...d.parts, [part]: { html: `<p data-s="${s}"></p>` } }; d.setSection(page.sec.id, { [kind]: { ...page.sec[kind], [type]: part } }); });
    }
    const el = this.pager.over.children[pageNo]?.querySelector(`.hf.${kind}`);
    if (!el) return;
    el.contentEditable = 'true'; el.classList.add('editing'); el.spellcheck = true;
    this.stage.classList.add('hfmode');
    this.hf = { el, part, kind, page: pageNo };
    const p = [...el.querySelectorAll('p')].at(-1);
    this.select({ p, o: textLen(p) });
    this.show(el);
    emit('hf', this.hf);
  }
  leaveHf(quiet) {
    if (!this.hf) return;
    if (!quiet) this.flush();
    const { el } = this.hf;
    this.hf = null; this.stage.classList.remove('hfmode');
    el.classList.remove('editing'); el.removeAttribute('contenteditable'); el.parentElement.__sig = null;
    if (getSelection().rangeCount && el.contains(getSelection().focusNode)) getSelection().removeAllRanges();
    el.blur(); this.lastSel = null;
    if (!quiet) this.layout();
    emit('hf', null);
  }

  // ─── Clipboard and dragging ────────────────────────────────────────────────

  /** The selection as stored HTML: one string per block. */
  fragment(sel = this.selection()) {
    if (this.image) { const p = newPara(this.doc); p.replaceChildren(this.image.cloneNode(true)); return [toHtml(p)]; }
    const cells = T.selectedCells(this, sel);
    if (cells) return [T.copyCells(this, cells)];
    if (sel.a.p === sel.b.p) { const c = sel.a.p.cloneNode(true); delete c.dataset.o; const n = textLen(c); childrenIn(c, sel.b.o, n).forEach(x => x.remove()); childrenIn(c, 0, sel.a.o).forEach(x => x.remove()); const h = toHtml(c); return [h]; }
    const top = p => { let n = p; while (n.parentElement && !(n.parentElement === sel.root || n.parentElement.dataset?.sec || n.parentElement.className === 'colpart' || n.parentElement.localName === 'td')) n = n.parentElement; return n; };
    const inCell = sel.a.p.closest('td') && sel.a.p.closest('td') === sel.b.p.closest('td');
    const blocks = inCell ? [...sel.a.p.closest('td').children] : sel.root === this.flow ? this.pager.sections().flatMap(s => this.pager.blocks(s)) : [...sel.root.children];
    const ta = inCell ? sel.a.p : outer(sel.a.p, blocks), tb = inCell ? sel.b.p : outer(sel.b.p, blocks); void top;
    return blocks.slice(blocks.indexOf(ta), blocks.indexOf(tb) + 1).map(b => {
      const c = b.cloneNode(true); delete c.dataset.o;
      if (b === sel.b.p) childrenIn(c, sel.b.o, textLen(c)).forEach(x => x.remove());
      if (b === sel.a.p) childrenIn(c, 0, sel.a.o).forEach(x => x.remove());
      return toHtml(c);
    });
  }
  copy(e, cut) {
    const sel = this.selection();
    if (!sel || sel.collapsed && !this.image || !this.rootOf(getSelection().focusNode)) return;
    e.preventDefault();
    this.flush();
    copyData(this, this.fragment(sel), e.clipboardData);
    if (cut) this.edit('Cut', (d, s) => [this.remove(s)]);
  }
  async paste(e) {
    e.preventDefault();
    this.flush();
    const blocks = await pasteBlocks(this, e.clipboardData);
    if (typeof blocks === 'string') this.insertPlain(blocks); else if (blocks?.length) this.insertBlocks(blocks, 'Paste');
  }
  /** Put stored blocks in at the cursor. */
  insertBlocks(blocks, label = 'Insert') {
    this.edit(label, (d, s) => {
      let at = this.remove(s);
      const f = fromHtml(blocks.join('')), list = [...f.children], track = d.track && { a: this.who(), d: this.now() };
      for (const b of list) { b.removeAttribute('data-o'); hydrate(b, d); if (track) for (const p of [b, ...b.querySelectorAll('p')].filter(isText)) for (const c of p.children) if (isRun(c) || isAtom(c)) patchRun(c, { ins: track, del: undefined }); }
      if (at.p.closest('.note, .hf')) for (const b of [...list]) if (!isText(b)) { list.splice(list.indexOf(b), 1, ...[...b.querySelectorAll('p')]); }
      if (list.length === 1 && isText(list[0])) {
        const src = list[0], n = textLen(src), hop = splitAt(at.p, at.o);
        if (!textLen(at.p) && ppOf(src).num) { at.p.dataset.s = src.dataset.s; setData(at.p, 'p', ppOf(src)); }
        for (const c of [...src.childNodes]) if (!isFiller(c)) at.p.insertBefore(c, hop);
        renderPara(at.p, d); tidy(at.p, d);
        return [{ p: at.p, o: at.o + n }];
      }
      const p = at.p, empty = !textLen(p), tail = empty ? null : this.split(at).p;
      let ref = p;
      list.forEach((b, i) => { if (i === 0 && isText(b) && !empty && at.o > 0) { for (const c of [...b.childNodes]) if (!isFiller(c)) p.append(c); renderPara(p, d); tidy(p, d); return; } ref.after(b); ref = b; });
      if (empty || at.o === 0 && !textLen(p)) p.remove();
      let last = ref;
      if (tail && isText(last) && last !== p) { const o = textLen(last); if (textLen(tail)) { [...last.children].filter(isFiller).forEach(x => x.remove()); last.append(...[...tail.childNodes].filter(c => !isFiller(c))); renderPara(last, d); tidy(last, d); } tail.remove(); return [{ p: last, o }]; }
      if (!isText(last)) { if (!isText(last.nextElementSibling)) last.after(newPara(d)); last = last.nextElementSibling; return [{ p: last, o: 0 }]; }
      return [{ p: last, o: textLen(last) }];
    });
  }
  async drop(e) {
    e.preventDefault(); e.stopPropagation();
    const pos = this.at(e.clientX, e.clientY), { drag, dragImage } = this;
    this.drag = this.dragImage = null;
    if (!pos) return;
    if (drag) {
      if (!dragImage && drag.a.p === pos.p && drag.b.p === pos.p && pos.o >= drag.a.o && pos.o <= drag.b.o) return;
      if (dragImage) {
        this.edit('Move picture', d => { const from = paraOf(dragImage), hop = splitAt(pos.p, pos.o); pos.p.insertBefore(dragImage, hop); for (const p of new Set([from, pos.p])) { renderPara(p, d); tidy(p, d); } });
        this.pickImage(dragImage);
        return;
      }
      const blocks = this.fragment(drag), copy = e.ctrlKey || e.altKey;
      const mark = document.createElement('span'); mark.dataset.a = 'z'; mark.dataset.k = 'drop';
      this.edit('Move text', d => { pos.p.insertBefore(mark, splitAt(pos.p, pos.o)); if (!copy) this.remove(drag); void d; const at = mark.isConnected ? this.posBefore(mark) : drag.a; mark.remove(); this.select(at); return [at]; });
      this.insertBlocks(blocks, 'Move text');
      return;
    }
    this.select(pos);
    if (e.dataTransfer.files.length) { emit('dropfiles', [...e.dataTransfer.files]); return; }
    const blocks = await pasteBlocks(this, e.dataTransfer);
    if (typeof blocks === 'string') this.insertPlain(blocks); else if (blocks?.length) this.insertBlocks(blocks);
  }
}

// ─── Small helpers ───────────────────────────────────────────────────────────

export function setData(n, name, o) { const k = key(o); if (k) n.dataset[name] = k; else delete n.dataset[name]; }
export const clean = o => { const out = {}; for (const [k, v] of Object.entries(o || {})) if (v !== undefined && !(typeof v === 'object' && v && !Array.isArray(v) && !Object.keys(v).length)) out[k] = v; return out; };
export function patchRun(n, patch) { const rp = clean({ ...rpOf(n), ...patch }); if (key(rp) || n.localName === 'span' && !n.dataset.a) n.setAttribute('data-r', key(rp)); else n.removeAttribute('data-r'); }
const onlyLook = rp => { const { l, cm, ins, del, x, cs, lg, ...r } = rp || {}; void [l, cm, ins, del, x, cs, lg]; return r; };
const bare = () => ({ font: undefined, size: undefined, b: undefined, i: undefined, u: undefined, strike: undefined, color: undefined, hl: undefined, shd: undefined, va: undefined, caps: undefined, sc: undefined, sp: undefined, x: undefined });
const pick = s => ({ w: s.w, h: s.h, mt: s.mt, mr: s.mr, mb: s.mb, ml: s.ml, hd: s.hd, ft: s.ft, gut: s.gut, cols: s.cols, gap: s.gap, line: s.line, title: undefined, fmt: s.fmt });
const outer = (p, blocks) => blocks.find(b => b === p || b.contains(p));
/** Formatting at the start of a selection. */
function rpAt({ a }) { let left = a.o; for (const c of a.p.childNodes) { const l = lenOf(c); if (l && left < l) return isRun(c) ? rpOf(c) : {}; left -= l; } return {}; }
function childrenOf(p, a, b) { const out = []; let at = 0; for (const c of p.childNodes) { const l = lenOf(c); if (l && at < b && at + l > a) out.push(c); at += l; } return out; }
function splitlessChild(p, o) { let at = 0; for (const c of p.childNodes) { const l = lenOf(c); if (l && at >= o) return c; at += l; } return null; }
void renderAtom; void placeOf;
