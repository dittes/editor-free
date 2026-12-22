// writer.js
// The page you write on. The chapter lives in a contenteditable <iframe>; every edit is read back
// as clean XHTML and stored in the document with one undo step per action.

import { emit } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { sanitize, isInlineOnly, rename, unwrap, make, setEpubType, relativePath, headingText } from './xhtml.js';
import { pageFrame, fillPage, fromPage } from './page.js';
import { noteAside } from './importers.js';
import { matchRange } from './search.js';

const LEAF = 'p,h1,h2,h3,h4,h5,h6,pre,li,dt,dd,figcaption,td,th,caption';
const PARA_CLASSES = ['ef-verse', 'ef-lead', 'ef-noindent', 'ef-center', 'ef-right', 'ef-left', 'ef-justify'];
const ALIGN = ['ef-center', 'ef-right', 'ef-left', 'ef-justify'];

const BASE = `html { background: var(--ebs-canvas, #e3e3e8) !important; font-size: 17px; } body { background: #fff; color: #18181b; }`;
const EDITOR = `
html { overflow-y: scroll; }
body { box-sizing: border-box !important; width: auto !important; max-width: var(--ebs-w, 720px) !important; min-height: calc(100vh - 56px) !important; height: auto !important; margin: 28px auto !important; padding: 64px 76px 140px !important; float: none !important; position: relative !important; columns: auto !important; box-shadow: 0 0 0 1px rgba(0,0,0,.06), 0 2px 6px rgba(0,0,0,.10), 0 8px 24px rgba(0,0,0,.06); outline: none; caret-color: #8b5e34; overflow-wrap: break-word; }
body.ebs-narrow { margin: 0 auto !important; padding: 28px 20px 120px !important; min-height: 100vh !important; box-shadow: none; }
body > :first-child { margin-top: 0; }
img { cursor: default; }
[data-ebs-sel] { outline: 2.5px solid #8b5e34 !important; outline-offset: 2px; }
hr { cursor: default; min-height: .6em; }
.ef-pagebreak { height: 0 !important; min-height: 0; border: 0 !important; border-top: 1.5px dashed #b08968 !important; width: 100% !important; margin: 1.4em 0 !important; break-after: auto; }
.ef-pagebreak::before { content: none !important; }
.ef-box, .ef-note { position: relative; }
table td:empty::after, table th:empty::after { content: "\\00a0"; }
p:has(> br:only-child):only-of-type:last-child::before { content: attr(data-ebs-hint); color: #a1a1aa; float: left; height: 0; pointer-events: none; }
.ef-cover img { height: auto; max-height: calc(100vh - 170px); box-shadow: 0 2px 10px rgba(0,0,0,.25); }
.ef-cover-page, body.ebs-fixed { cursor: default; -webkit-user-select: none; user-select: none; }
::highlight(ebs-find) { background-color: #ffe066; color: #000; }
::highlight(ebs-current) { background-color: #ff9f1c; color: #000; }
@media (max-width: 500px) { html { font-size: 16px; } }`;

export class Writer {
  constructor(host) {
    this.host = host;
    this.doc = null; this.ch = null;
    this.image = null;
    this.zoom = 1;
    this.lastHtml = null; this.lastCaret = null;
    this.known = new WeakSet();
    this.frame = el('iframe.wr-frame', { title: t('Page'), id: 'writeFrame' });
    host.append(this.frame);
    this.ready = pageFrame(this.frame).then(fd => { this.fd = fd; this.win = this.frame.contentWindow; this.init(); });
  }

  get body() { return this.fd?.body; }
  get editable() { return !!this.ch && !['cover', 'toc'].includes(this.ch.kind); }

  init() {
    const { fd } = this;
    const canvas = () => fd.documentElement.style.setProperty('--ebs-canvas', getComputedStyle(document.documentElement).getPropertyValue('--canvas'));
    canvas();
    new MutationObserver(canvas).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    fd.getElementById('ebs-base').textContent = BASE;
    fd.getElementById('ebs-editor').textContent = EDITOR;
    try { fd.execCommand('defaultParagraphSeparator', false, 'p'); fd.execCommand('styleWithCSS', false, false); } catch { /* older browsers */ }
    fd.addEventListener('beforeinput', e => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); emit('undo'); }
      if (e.inputType === 'historyRedo') { e.preventDefault(); emit('redo'); }
      // Safari sends this for our own execCommand too: answering that would never end
      if (!this.inCommand && /^format(Bold|Italic|Underline)$/.test(e.inputType)) { e.preventDefault(); this.inline(e.inputType.slice(6).toLowerCase()); }
    });
    fd.addEventListener('input', e => this.onInput(e));
    fd.addEventListener('keydown', e => { this.snapSel(); this.onKey(e); });
    fd.addEventListener('paste', e => { this.snapSel(); this.onPaste(e); });
    fd.addEventListener('selectionchange', () => { this.snapSel(); this.selectionSoon(); });
    fd.addEventListener('focusout', () => this.flush());
    fd.addEventListener('pointerdown', e => {
      window.dispatchEvent(new Event('ebs-pointer'));
      const img = e.target.closest?.('img');
      if (img && this.editable) { e.preventDefault(); this.selectImage(img); this.win.focus(); } else this.selectImage(null);
    });
    fd.addEventListener('click', e => {
      const a = e.target.closest?.('a[href]');
      if (a) { e.preventDefault(); if (e.ctrlKey || e.metaKey || !this.editable) emit('followlink', { href: a.getAttribute('href'), from: this.ch }); }
      else if (this.ch?.kind === 'cover') emit('coverclick');
    });
    fd.addEventListener('dblclick', e => {   // at a drop cap Safari also takes the end of the paragraph before, and Firefox leaves the big letter out
      const b = this.editable && this.blockOf(e.target), r = this.range();
      if (!b || !r || r.collapsed || !b.contains(r.endContainer)) return;
      const [n] = textEdge(b, true), before = !b.contains(r.startContainer), cut = r.startContainer === n && r.startOffset === 1 && /^[\p{L}\p{N}]{2}/u.test(n.data || '');
      if (before || cut) { const x = r.cloneRange(); x.setStart(n, 0); this.setRange(x); }
    });
    fd.addEventListener('contextmenu', e => {
      e.preventDefault();
      const r = this.frame.getBoundingClientRect();
      const img = e.target.closest?.('img');
      if (img && this.editable) this.selectImage(img);
      emit('pagemenu', { x: r.left + e.clientX, y: r.top + e.clientY });
    });
    fd.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    fd.addEventListener('drop', e => {
      const files = [...(e.dataTransfer?.files || [])];
      if (!files.length) { setTimeout(() => this.afterEdit('Move text')); return; }
      e.preventDefault();
      const r = fd.caretRangeFromPoint?.(e.clientX, e.clientY) || (p => { if (!p) return null; const x = fd.createRange(); x.setStart(p.offsetNode, p.offset); return x; })(fd.caretPositionFromPoint?.(e.clientX, e.clientY));
      if (r) this.setRange(r);
      emit('dropfiles', files);
    });
  }

  // ─── Loading ───────────────────────────────────────────────────────────────

  async show(doc, ch, { caret = null, top = true } = {}) {
    await this.ready;
    const token = (this.token = {});
    const y = this.fd.scrollingElement?.scrollTop || 0;
    this.doc = doc; this.ch = ch;
    this.image = null; this.pending = false;
    clearTimeout(this.timer);
    await fillPage(this.fd, doc, ch);
    if (token !== this.token) return;
    const { body } = this;
    body.classList.toggle('ebs-narrow', this.narrow);
    body.classList.toggle('ebs-fixed', !this.editable);
    body.contentEditable = this.editable ? 'true' : 'false';
    body.spellcheck = true;
    if (this.editable) {
      if (!body.firstElementChild) body.replaceChildren(this.para());
      for (const n of body.querySelectorAll('span[style], font')) this.known.add(n);
      for (const p of body.querySelectorAll('p')) p.setAttribute('data-ebs-hint', t('Start writing…'));
    }
    this.lastHtml = this.read();
    this.applyZoom();
    if (caret) this.setCaret(caret, !top);
    else this.lastCaret = { block: 0, off: 0 };
    this.fd.scrollingElement.scrollTop = top && !caret ? 0 : y;
    if (caret && top) this.scrollToCaret();
    this.emitSelection();
  }

  refreshCss() { if (this.ch && this.fd) this.fd.getElementById('ebs-book').textContent = this.doc.screenCss(this.ch); }
  setZoom(z) { this.zoom = z; this.applyZoom(); }
  setNarrow(v) { this.narrow = v; this.body?.classList.toggle('ebs-narrow', v); }
  applyZoom() { if (this.body) this.body.style.setProperty('zoom', this.zoom === 1 ? '' : String(this.zoom)); }

  para(text = '') { const p = this.fd.createElement('p'); if (text) p.textContent = text; else p.append(this.fd.createElement('br')); return p; }
  rel(path, frag = '') { return relativePath(this.ch.path, path, frag); }
  read() { return this.editable ? fromPage(this.body, this.doc, this.ch, p => this.rel(p)) : this.ch?.html ?? ''; }

  // ─── Storing edits ─────────────────────────────────────────────────────────

  onInput(e) {
    if (!this.editable) return;
    if (/^(delete|insertFromDrop|insertParagraph)/.test(e.inputType || '')) this.dropJunk();
    this.wrapLoose();
    if (!this.body.firstElementChild || !this.body.textContent && !this.body.querySelector('img,hr,table,p,h1,h2,h3')) { this.body.replaceChildren(this.para()); this.setCaret({ block: 0, off: 0 }); }
    this.pending = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 450);
    emit('typing');
  }

  /** Text typed over a whole page ends up outside any paragraph in Firefox. */
  wrapLoose() {
    const inline = n => (n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && /^(b|i|u|s|a|em|strong|span|sup|sub|code|br)$/.test(n.localName));
    if (![...this.body.childNodes].some(n => n.nodeType === 3 && n.data.trim())) return;
    const keep = this.saveSel();
    let p = null;
    for (const n of [...this.body.childNodes]) {
      if (!inline(n)) { if (n.nodeType === 1) p = null; continue; }
      if (!p) { p = this.fd.createElement('p'); n.before(p); }
      p.append(n);
    }
    this.restoreSel(keep);
  }

  /** Store what has been typed so far. */
  flush() {
    clearTimeout(this.timer);
    if (!this.pending || !this.ch) return;
    this.pending = false;
    this.commit('Typing', { merge: true });
  }

  afterEdit(label) {
    this.pending = false;
    clearTimeout(this.timer);
    this.dropJunk();
    this.commit(label);
    this.emitSelection();
  }

  commit(label, opts = {}) {
    if (!this.editable) return;
    this.dedupeIds();
    this.renumberNotes();
    const html = this.read();
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    const { id } = this.ch;
    this.doc.change(label, d => d.setHtml(id, html), { ...opts, key: id, source: 'writer' });
    this.ch = this.doc.chapter(id) || this.ch;
    this.lastCaret = this.getCaret();
  }

  /** Browsers add style-only <span>s when paragraphs are joined; the book should not collect them. */
  dropJunk() {
    const keep = this.saveSel();
    for (const n of [...this.body.querySelectorAll('span[style], font')]) if (!this.known.has(n) && !n.classList.length) unwrap(n);
    for (const n of this.body.querySelectorAll('strong[style],em[style],b[style],i[style],u[style],s[style],a[style],sup[style],sub[style]')) if (!this.known.has(n)) n.removeAttribute('style');
    for (const n of [...this.body.querySelectorAll('strike')]) rename(n, 's');
    for (const n of this.body.querySelectorAll('[style*="text-align: start"]')) { n.style.textAlign = ''; if (!n.getAttribute('style')) n.removeAttribute('style'); }
    for (const n of [...this.body.querySelectorAll('ul > ul, ul > ol, ol > ul, ol > ol')]) if (n.previousElementSibling?.localName === 'li') n.previousElementSibling.append(n); // a list belongs inside an entry
    this.restoreSel(keep);
  }
  dedupeIds() {
    const seen = new Set();
    for (const n of this.body.querySelectorAll('[id]')) { if (seen.has(n.id)) n.removeAttribute('id'); else seen.add(n.id); }
  }

  // ─── Selection ─────────────────────────────────────────────────────────────

  get sel() { return this.win?.getSelection(); }
  range() { const s = this.sel; if (!s?.rangeCount) return null; const r = s.getRangeAt(0); return this.body.contains(r.startContainer) ? r : null; }
  setRange(r) { const s = this.sel; s.removeAllRanges(); s.addRange(r); }
  saveSel() { const r = this.range(); return r && { a: r.startContainer, ao: r.startOffset, b: r.endContainer, bo: r.endOffset }; }
  restoreSel(k, map) {
    if (!k) return;
    const m = n => map?.get(n) || n;
    const a = m(k.a), b = m(k.b);
    if (!this.body.contains(a) || !this.body.contains(b)) return;
    const r = this.fd.createRange();
    try { r.setStart(a, Math.min(k.ao, a.nodeType === 3 ? a.length : a.childNodes.length)); r.setEnd(b, Math.min(k.bo, b.nodeType === 3 ? b.length : b.childNodes.length)); this.setRange(r); } catch { /* selection is gone */ }
  }

  /** Firefox's "Select all" selects the page itself, not its text; typing would then land outside the paragraphs. */
  snapSel() {
    const r = this.range();
    if (!r || !this.editable || this.image) return;
    const loose = n => n.nodeType === 1 && !this.blockOf(n) && n.querySelector(LEAF);
    const a = loose(r.startContainer), b = loose(r.endContainer);
    if (!a && !b) return;
    const list = this.leaves().filter(x => !x.querySelector(LEAF)), out = r.cloneRange();
    if (r.collapsed) {
      const next = list.find(n => r.comparePoint(n, 0) > 0), prev = list.findLast(n => r.comparePoint(n, 0) < 0), to = r.startOffset === 0 ? next : prev || next;
      if (!to) return;
      out.setStart(...textEdge(to, to !== prev)); out.collapse(true);
      this.setRange(out);
      return;
    }
    const inside = list.filter(n => r.intersectsNode(n));
    if (!inside.length) return;
    // pictures and rules before the first or after the last paragraph stay in the selection
    const other = [...this.body.querySelectorAll('img, svg, hr, video, audio, math')].filter(n => !n.closest(LEAF) && r.intersectsNode(n));
    const before = other.some(n => n.compareDocumentPosition(inside[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
    const after = other.some(n => n.compareDocumentPosition(inside.at(-1)) & Node.DOCUMENT_POSITION_PRECEDING);
    if (a && !before) out.setStart(...textEdge(inside[0], true));
    if (b && !after) out.setEnd(...textEdge(inside.at(-1), false));
    this.setRange(out);
  }

  leaves() { return [...this.body.querySelectorAll(LEAF)]; }
  /** Caret as { block, off }: survives re-rendering the chapter. */
  getCaret() {
    const r = this.range();
    if (!r) return this.lastCaret;
    const b = this.blockOf(r.startContainer);
    if (!b) return this.lastCaret;
    const pre = this.fd.createRange();
    pre.selectNodeContents(b); pre.setEnd(r.startContainer, r.startOffset);
    return { block: this.leaves().indexOf(b), off: pre.toString().length };
  }
  setCaret({ block, off }, quiet = false) {
    const list = this.leaves();
    const b = list[Math.max(0, Math.min(block, list.length - 1))];
    if (!b) return;
    const r = this.fd.createRange();
    const w = this.fd.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    let left = off, n, last = null;
    while ((n = w.nextNode())) { last = n; if (left <= n.length) break; left -= n.length; }
    if (n) r.setStart(n, left); else if (last) r.setStart(last, last.length); else r.setStart(b, 0);
    r.collapse(true);
    if (!quiet) this.win.focus();
    this.setRange(r);
    this.lastCaret = { block, off };
  }
  scrollToCaret() { const r = this.range(); const n = r && (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer); n?.scrollIntoView?.({ block: 'center' }); }

  focus() { this.win?.focus(); if (this.editable && !this.range()) this.setCaret(this.lastCaret || { block: 0, off: 0 }); }
  ensureCaret() { if (!this.range()) this.setCaret(this.lastCaret || { block: 0, off: 0 }); this.win.focus(); return this.range(); }

  blockOf(node) { const e = node?.nodeType === 3 ? node.parentElement : node; const b = e?.closest?.(LEAF); return b && this.body.contains(b) ? b : null; }
  blocks() {
    const r = this.range();
    if (!r) return [];
    const list = this.leaves().filter(b => !b.querySelector(LEAF) && r.intersectsNode(b));
    if (list.length > 1 && !r.collapsed) { // a selection that only touches the start of the next block does not include it
      const last = list.at(-1), x = this.fd.createRange();
      x.selectNodeContents(last);
      if (r.compareBoundaryPoints(Range.START_TO_END, x) <= 0 || (r.endOffset === 0 && last.contains(r.endContainer) && !headingBefore(last, r))) list.pop();
    }
    return list.length ? list : [this.blockOf(r.startContainer)].filter(Boolean);
    function headingBefore(b, rr) { const p = b.ownerDocument.createRange(); p.selectNodeContents(b); p.setEnd(rr.endContainer, rr.endOffset); return p.toString().length > 0; }
  }

  selectImage(img) {
    if (this.image === img) return;
    this.image?.removeAttribute('data-ebs-sel');
    this.image = img;
    if (img) { img.setAttribute('data-ebs-sel', ''); this.sel?.removeAllRanges(); }
    this.emitSelection();
  }

  selectionSoon() {
    if (!this.pending) this.lastCaret = this.getCaret();
    cancelAnimationFrame(this.selRaf);
    this.selRaf = requestAnimationFrame(() => this.emitSelection());
  }
  emitSelection() { emit('selection', this.info()); }

  info() {
    if (!this.editable) return { type: 'none' };
    if (this.image && this.body.contains(this.image)) {
      const img = this.image, fig = img.closest('figure');
      const src = img.getAttribute('data-ebs-a-src') || '';
      return { type: 'image', alt: img.getAttribute('alt') || '', decorative: img.getAttribute('role') === 'presentation', caption: fig?.querySelector('figcaption')?.textContent || '', width: parseInt((fig?.classList.contains('ef-figure') && /ef-float/.test(fig.className) ? fig : img).style.width, 10) || 0, place: fig?.classList.contains('ef-float-left') ? 'left' : fig?.classList.contains('ef-float-right') ? 'right' : 'center', src, natural: [img.naturalWidth, img.naturalHeight] };
    }
    const r = this.range();
    if (!r) return { type: 'none' };
    const e = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : (r.startContainer.childNodes[r.startOffset]?.nodeType === 1 ? r.startContainer.childNodes[r.startOffset] : r.startContainer);
    const b = this.blockOf(r.startContainer);
    const up = s => { const x = e.closest?.(s); return x && this.body.contains(x) && x !== this.body ? x : null; };
    const q = c => { try { return this.fd.queryCommandState(c); } catch { return false; } };
    const cls = b ? [...b.classList] : [];
    return {
      type: 'text', collapsed: r.collapsed, block: b?.localName || '', style: this.styleOf(b), align: ALIGN.find(c => cls.includes(c))?.slice(3) || '',
      bold: b && /^h[1-6]$/.test(b.localName) ? !!up('b,strong') : q('bold'), italic: up('blockquote') ? !!up('i,em') : q('italic'), underline: !!up('u'), strike: !!up('s,strike,del'), superscript: !!up('sup'), subscript: !!up('sub'),
      code: !!up('code'), smallcaps: !!up('.ef-smallcaps'), list: up('ul,ol')?.localName || '', quote: !!up('blockquote'), box: !!up('.ef-box'), table: !!up('table'), note: !!up('.ef-note'),
      link: up('a[href]')?.getAttribute('href') || '', text: r.toString().slice(0, 200),
    };
  }
  styleOf(b) {
    if (!b) return 'p';
    if (b.closest('blockquote')) return 'quote';
    if (b.closest('.ef-box')) return 'box';
    if (b.localName === 'p') return b.classList.contains('ef-verse') ? 'verse' : b.classList.contains('ef-lead') ? 'lead' : b.classList.contains('ef-noindent') ? 'noindent' : 'p';
    return b.localName;
  }

  // ─── Commands ──────────────────────────────────────────────────────────────

  /** Run an edit as one undo step. */
  edit(label, fn) {
    if (!this.editable) return false;
    this.flush();
    this.ensureCaret();
    if (fn() === false) return false;
    this.afterEdit(label);
    return true;
  }

  inline(kind) {
    const labels = { bold: 'Bold', italic: 'Italic', underline: 'Underline', strikethrough: 'Strikethrough', superscript: 'Superscript', subscript: 'Subscript' };
    if (this.fd.queryCommandSupported?.(kind) === false) return;
    const run = () => { this.inCommand = true; try { this.fd.execCommand('styleWithCSS', false, false); this.fd.execCommand(kind); } finally { this.inCommand = false; } };
    if (this.range()?.collapsed) { this.focus(); run(); this.emitSelection(); return; } // applies to what is typed next
    this.edit(labels[kind], run);
  }

  /** Wrap the selected text in <tag class style> or remove that wrapper. */
  wrapText(label, tag, { cls = '', style = '' } = {}) {
    this.edit(label, () => {
      const r = this.range();
      const sel = cls ? `${tag}.${cls}` : style ? 'span[style]' : tag;
      const inside = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest(sel);
      if (inside && this.body.contains(inside)) {
        const k = this.saveSel();
        if (style && style !== 'none') { inside.setAttribute('style', style); return true; }
        unwrap(inside); this.restoreSel(k);
        return true;
      }
      if (r.collapsed || style === 'none') return false;
      let first = null, last = null;
      for (const b of this.blocks()) {
        const x = this.fd.createRange();
        x.selectNodeContents(b);
        if (b.contains(r.startContainer)) x.setStart(r.startContainer, r.startOffset);
        if (b.contains(r.endContainer)) x.setEnd(r.endContainer, r.endOffset);
        if (x.collapsed) continue;
        const w = this.fd.createElement(tag);
        if (cls) w.className = cls;
        if (style) { w.setAttribute('style', style); this.known.add(w); }
        w.append(x.extractContents());
        for (const n of [...w.querySelectorAll(sel)]) unwrap(n);
        x.insertNode(w);
        for (const s of [w.previousSibling, w.nextSibling]) if (s?.nodeType === 3 && !s.length) s.remove();
        first ||= w; last = w;
      }
      if (!first) return false;
      const n = this.fd.createRange();
      n.setStart(first, 0); n.setEnd(last, last.childNodes.length);
      this.setRange(n);
      return true;
    });
  }

  /** Paragraph style: p h1–h6 pre verse lead noindent quote box */
  setStyle(style) {
    const labels = { p: 'Paragraph', h1: 'Chapter title', h2: 'Heading', h3: 'Subheading', h4: 'Small heading', pre: 'Preformatted', verse: 'Verse', lead: 'Lead paragraph', noindent: 'No indent', quote: 'Quote', box: 'Box' };
    this.edit(labels[style] || 'Paragraph style', () => {
      if (style === 'quote' || style === 'box') return this.toggleWrapper(style === 'quote' ? 'blockquote' : 'aside', style === 'box' ? 'ef-box' : '');
      const map = new Map(), keep = this.saveSel();
      const tag = /^(h\d|pre)$/.test(style) ? style : 'p';
      for (const b of this.blocks()) {
        if (/^(li|td|th|dt|dd|figcaption|caption)$/.test(b.localName)) continue;
        const wrap = b.closest('blockquote, .ef-box');
        if (wrap && this.body.contains(wrap) && (tag !== 'p' || style === 'p')) this.liftOut(b, wrap);
        const n = b.localName === tag ? b : rename(b, tag);
        if (n !== b) map.set(b, n);
        n.classList.remove('ef-verse', 'ef-lead', 'ef-noindent');
        if (style === 'verse' || style === 'lead' || style === 'noindent') n.classList.add(`ef-${style}`);
      }
      this.restoreSel(keep, map);
      return true;
    });
  }

  /** Move a block out of its wrapper, splitting the wrapper when the block sits in the middle. */
  liftOut(b, wrap) {
    let child = b;
    while (child.parentElement !== wrap) child = child.parentElement;
    const rest = wrap.cloneNode(false);
    rest.removeAttribute('id');
    while (child.nextSibling) rest.append(child.nextSibling);
    wrap.after(child);
    if (rest.textContent.trim() || rest.querySelector('img')) child.after(rest);
    if (!wrap.textContent.trim() && !wrap.querySelector('img')) wrap.remove();
  }

  toggleWrapper(tag, cls) {
    const list = this.blocks(), keep = this.saveSel();
    if (!list.length) return false;
    const sel = cls ? `.${cls}` : tag;
    const inside = list[0].closest(sel);
    if (inside && this.body.contains(inside)) { unwrap(inside); this.restoreSel(keep); return true; }
    const top = b => { let n = b; while (n.parentElement !== this.body && !/^(section|div|article|td|th)$/.test(n.parentElement.localName)) n = n.parentElement; return n; };
    const a = top(list[0]), z = top(list.at(-1));
    const w = this.fd.createElement(tag);
    if (cls) w.className = cls;
    a.before(w);
    for (let n = a; n;) { const next = n.nextSibling; w.append(n); if (n === z || a.parentElement !== w && !next) break; n = next; }
    this.restoreSel(keep);
    return true;
  }

  align(v) {
    this.edit('Alignment', () => { for (const b of this.blocks()) { b.classList.remove(...ALIGN); b.style.textAlign = ''; if (v) b.classList.add(`ef-${v}`); } });
  }

  list(tag) {
    this.edit(tag === 'ul' ? 'Bulleted list' : 'Numbered list', () => {
      const list = this.blocks(), keep = this.saveSel(), map = new Map();
      if (!list.length) return false;
      const cur = list[0].closest('ul,ol');
      if (cur && this.body.contains(cur)) {
        if (cur.localName !== tag) { map.set(cur, rename(cur, tag)); this.restoreSel(keep, map); return true; }
        for (const li of [...cur.children]) {
          const kidsBlock = [...li.children].some(c => /^(p|ul|ol|h\d|blockquote|pre)$/.test(c.localName));
          if (kidsBlock) { const loose = this.fd.createElement('p'); while (li.firstChild && !(li.firstChild.nodeType === 1 && /^(p|ul|ol|h\d|blockquote|pre)$/.test(li.firstChild.localName))) loose.append(li.firstChild); if (loose.textContent.trim()) cur.before(loose); while (li.firstChild) cur.before(li.firstChild); map.set(li, loose); } else { const p = this.fd.createElement('p'); while (li.firstChild) p.append(li.firstChild); cur.before(p); map.set(li, p); }
        }
        cur.remove();
        this.restoreSel(keep, map);
        return true;
      }
      const items = list.filter(b => /^(p|h\d|pre)$/.test(b.localName));
      if (!items.length) return false;
      const ul = this.fd.createElement(tag);
      items[0].before(ul);
      for (const b of items) { const li = this.fd.createElement('li'); while (b.firstChild) li.append(b.firstChild); ul.append(li); map.set(b, li); b.remove(); }
      this.restoreSel(keep, map);
      return true;
    });
  }

  indent(dir) {
    const r = this.range();
    const li = r && this.blockOf(r.startContainer)?.closest('li');
    if (!li) return false;
    this.edit(dir > 0 ? 'Indent' : 'Outdent', () => {
      const keep = this.saveSel(), list = li.parentElement;
      if (dir > 0) {
        const prev = li.previousElementSibling;
        if (!prev) return false;
        let sub = [...prev.children].find(c => /^(ul|ol)$/.test(c.localName));
        if (!sub) { sub = this.fd.createElement(list.localName); prev.append(sub); }
        sub.append(li);
      } else {
        const outer = list.parentElement.closest('li');
        if (!outer || !this.body.contains(outer)) return false;
        const rest = [...list.children].slice([...list.children].indexOf(li) + 1);
        if (rest.length) { const sub = this.fd.createElement(list.localName); sub.append(...rest); li.append(sub); }
        outer.after(li);
        if (!list.children.length) list.remove();
      }
      this.restoreSel(keep);
      return true;
    });
    return true;
  }

  /** Enter on an empty entry: one level out, or back to normal text. */
  leaveList(li) {
    if (li.parentElement.parentElement.closest('li')) { this.indent(-1); return; }
    this.edit('Outdent', () => {
      const list = li.parentElement, p = this.para(), rest = [...list.children].slice([...list.children].indexOf(li) + 1);
      list.after(p);
      if (rest.length) { const more = this.fd.createElement(list.localName); more.append(...rest); p.after(more); }
      li.remove();
      if (!list.children.length) list.remove();
      this.caretInto(p);
      return true;
    });
  }

  /** Insert a block after the one with the caret (an empty paragraph is replaced). */
  placeBlock(node) {
    let b = this.blockOf(this.range()?.startContainer) || this.body.lastElementChild;
    if (!b) { this.body.append(node); return; }
    let host = b;
    while (host.parentElement !== this.body && !/^(section|div|article|blockquote|aside)$/.test(host.parentElement.localName)) host = host.parentElement;
    const note = host.closest('.ef-note');
    if (note) host = note;
    const empty = host === b && b.localName === 'p' && !b.textContent.trim() && !b.querySelector('img');
    if (empty) host.replaceWith(node); else host.after(node);
    if (!node.nextElementSibling || node.nextElementSibling.matches('.ef-note')) node.after(this.para());
  }
  caretInto(node) { const r = this.fd.createRange(); r.selectNodeContents(node); r.collapse(true); this.setRange(r); }

  insertImage(path, { alt = '' } = {}) {
    let made = null;
    this.edit('Insert picture', () => {
      const img = this.fd.createElement('img');
      img.setAttribute('src', this.doc.urlFor(path));
      img.setAttribute('data-ebs-a-src', this.rel(path));
      img.alt = alt;
      const fig = this.fd.createElement('figure');
      fig.className = 'ef-figure';
      fig.append(img);
      this.placeBlock(fig);
      if (fig.nextElementSibling) this.caretInto(fig.nextElementSibling);
      made = img;
    });
    if (made) { this.selectImage(made); made.addEventListener('load', () => { made.scrollIntoView({ block: 'nearest' }); this.emitSelection(); }, { once: true }); }
  }

  /** Change the selected picture. patch: alt, decorative, caption, width, place, path */
  updateImage(patch, merge = false) {
    const img = this.image;
    if (!img) return;
    this.flush();
    let fig = img.closest('figure');
    if (('caption' in patch || 'place' in patch) && !fig) {
      fig = this.fd.createElement('figure');
      const p = img.closest('p');
      if (p && p.textContent.trim() === '' && this.body.contains(p)) p.replaceWith(fig); else (p || img).after(fig);
      fig.append(img);
    }
    fig?.classList.add('ef-figure');
    if ('alt' in patch) img.setAttribute('alt', patch.alt);
    if ('decorative' in patch) { if (patch.decorative) { img.setAttribute('role', 'presentation'); img.setAttribute('alt', ''); } else img.removeAttribute('role'); }
    if ('caption' in patch) {
      let c = fig.querySelector('figcaption');
      if (patch.caption) { if (!c) { c = this.fd.createElement('figcaption'); fig.append(c); } if (c.textContent !== patch.caption) c.textContent = patch.caption; } else c?.remove();
    }
    if ('place' in patch) {
      const w = fig.style.width || img.style.width;
      fig.classList.remove('ef-float-left', 'ef-float-right');
      if (patch.place !== 'center') { fig.classList.add(`ef-float-${patch.place}`); fig.style.width = w || '45%'; img.style.width = ''; } else { fig.style.width = ''; img.style.width = w; }
    }
    if ('width' in patch) { const n = fig && /ef-float/.test(fig.className) ? fig : img; n.style.width = patch.width && (patch.width < 100 || n === fig) ? `${patch.width}%` : ''; img.removeAttribute('width'); img.removeAttribute('height'); }
    if (patch.path) { img.setAttribute('src', this.doc.urlFor(patch.path)); img.setAttribute('data-ebs-a-src', this.rel(patch.path)); }
    this.commit('Edit picture', { merge });
    if (!merge) this.emitSelection();
  }
  removeImage() {
    const img = this.image;
    if (!img) return;
    this.flush();
    const fig = img.closest('figure');
    const target = fig || img;
    const next = target.nextElementSibling || target.previousElementSibling;
    this.image = null;
    target.remove();
    if (!this.body.firstElementChild) this.body.append(this.para());
    this.win.focus();
    this.caretInto(next && this.body.contains(next) ? next : this.body.firstElementChild);
    this.afterEdit('Delete picture');
  }

  insertBreak(page = false) {
    this.edit(page ? 'Page break' : 'Scene break', () => {
      const hr = this.fd.createElement('hr');
      if (page) hr.className = 'ef-pagebreak';
      this.placeBlock(hr);
      this.caretInto(hr.nextElementSibling);
    });
  }

  insertTable(rows, cols, header) {
    this.edit('Insert table', () => {
      const tb = this.fd.createElement('table');
      tb.className = 'ef-table';
      const row = tag => { const tr = this.fd.createElement('tr'); for (let i = 0; i < cols; i++) { const c = this.fd.createElement(tag); if (tag === 'th') c.setAttribute('scope', 'col'); c.append(this.fd.createElement('br')); tr.append(c); } return tr; };
      if (header) { const h = this.fd.createElement('thead'); h.append(row('th')); tb.append(h); }
      const b = this.fd.createElement('tbody');
      for (let i = header ? 1 : 0; i < rows; i++) b.append(row('td'));
      if (b.children.length) tb.append(b);
      this.placeBlock(tb);
      this.caretInto(tb.querySelector('th,td'));
    });
  }
  /** what: rowBelow rowAbove colRight colLeft delRow delCol delTable */
  table(what) {
    const cell = this.blockOf(this.range()?.startContainer)?.closest('td,th');
    if (!cell) return;
    const labels = { rowBelow: 'Insert row below', rowAbove: 'Insert row above', colRight: 'Insert column right', colLeft: 'Insert column left', delRow: 'Delete row', delCol: 'Delete column', delTable: 'Delete table' };
    this.edit(labels[what], () => {
      const tr = cell.parentElement, table = cell.closest('table'), i = [...tr.children].indexOf(cell);
      const blank = tag => { const c = this.fd.createElement(tag); c.append(this.fd.createElement('br')); return c; };
      const after = table.nextElementSibling || table.previousElementSibling;
      if (/^row/.test(what)) {
        const n = this.fd.createElement('tr');
        for (let k = 0; k < tr.children.length; k++) n.append(blank('td'));
        if (what === 'rowBelow') { if (tr.parentElement.localName === 'thead') { let b = table.querySelector('tbody'); if (!b) { b = this.fd.createElement('tbody'); table.append(b); } b.prepend(n); } else tr.after(n); } else if (tr.parentElement.localName === 'thead') return false; else tr.before(n);
        this.caretInto(n.children[Math.min(i, n.children.length - 1)]);
      } else if (/^col/.test(what)) {
        for (const row of table.querySelectorAll('tr')) { const ref = row.children[Math.min(i, row.children.length - 1)]; const c = blank(ref?.localName || 'td'); if (!ref) row.append(c); else if (what === 'colRight') ref.after(c); else ref.before(c); }
      } else {
        if (what === 'delRow') { const p = tr.parentElement; tr.remove(); if (!p.children.length) p.remove(); }
        if (what === 'delCol') for (const row of table.querySelectorAll('tr')) row.children[i]?.remove();
        if (what === 'delTable' || !table.querySelector('td,th')) { table.remove(); if (!this.body.firstElementChild) this.body.append(this.para()); this.caretInto(after && this.body.contains(after) ? after : this.body.firstElementChild); } else this.caretInto(table.querySelector('td,th'));
      }
      return true;
    });
  }

  setLink(href, text = '') {
    this.edit(href ? 'Link' : 'Remove link', () => {
      const r = this.range();
      const cur = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest('a[href]');
      if (cur && this.body.contains(cur)) {
        if (!href) { const k = this.saveSel(); unwrap(cur); this.restoreSel(k); return true; }
        cur.setAttribute('href', href);
        if (text && text !== cur.textContent) cur.textContent = text;
        return true;
      }
      if (!href) return false;
      const a = this.fd.createElement('a');
      a.setAttribute('href', href);
      if (r.collapsed) { a.textContent = text || href; r.insertNode(a); } else {
        const b = this.blocks()[0];
        if (!b.contains(r.endContainer)) r.setEnd(b, b.childNodes.length);
        a.append(r.extractContents());
        for (const x of [...a.querySelectorAll('a')]) unwrap(x);
        if (text && text !== a.textContent) a.textContent = text;
        r.insertNode(a);
      }
      const n = this.fd.createRange(); n.setStartAfter(a); n.collapse(true); this.setRange(n);
      return true;
    });
  }

  // Footnotes: a linked number in the text and the note at the end of the chapter
  insertNote() {
    let focus = null;
    this.edit('Footnote', () => {
      const r = this.range();
      if ((r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer).closest('.ef-note, .ef-noteref')) return false;
      r.collapse(false);
      const tmp = `n${Date.now()}`;
      const a = make(this.fd, 'a', { role: 'doc-noteref', class: 'ef-noteref', href: `#fn${tmp}`, id: `fnref${tmp}` }, '0');
      setEpubType(a, 'noteref');
      r.insertNode(a);
      const note = noteAside(this.fd, tmp, '');
      this.body.append(note);
      this.renumberNotes();
      focus = note.querySelector('p');
      return true;
    });
    if (focus) { const r = this.fd.createRange(); r.selectNodeContents(focus); r.collapse(false); this.win.focus(); this.setRange(r); focus.scrollIntoView({ block: 'center' }); }
  }
  /** Numbers follow the text; notes whose number was deleted go away too. */
  renumberNotes() {
    const refs = [...this.body.querySelectorAll('a.ef-noteref')], notes = [...this.body.querySelectorAll('aside.ef-note')];
    if (!refs.length && !notes.length) return;
    const byId = new Map(notes.map(n => [n.id, n]));
    const order = [];
    refs.forEach(a => { const n = byId.get((a.getAttribute('href') || '').slice(1)); if (n && !order.includes(n)) order.push(n); else if (!n) unwrapRef(a); });
    notes.filter(n => !order.includes(n)).forEach(n => n.remove());
    let i = 0;
    const live = refs.filter(a => a.isConnected);
    const links = live.map(a => byId.get((a.getAttribute('href') || '').slice(1)));
    order.forEach(n => {
      i++;
      const id = `fn${i}`;
      if (n.id !== id) n.id = id;
      const back = n.querySelector('a[role=doc-backlink]');
      if (back) { if (back.getAttribute('href') !== `#fnref${i}`) back.setAttribute('href', `#fnref${i}`); if (back.textContent !== `${i}.`) back.textContent = `${i}.`; }
    });
    const inPlace = [...this.body.querySelectorAll('aside.ef-note')];
    if (order.some((n, k) => inPlace[k] !== n)) { const k = this.saveSel(); this.body.append(...order); this.restoreSel(k); }
    live.forEach((a, k) => {
      const num = order.indexOf(links[k]) + 1;
      if (a.id !== `fnref${num}`) a.id = `fnref${num}`;
      if (a.getAttribute('href') !== `#fn${num}`) a.setAttribute('href', `#fn${num}`);
      if (a.textContent !== String(num)) a.textContent = String(num);
    });
    function unwrapRef(a) { a.remove(); }
  }

  insertText(s) { this.edit('Insert character', () => { this.fd.execCommand('insertText', false, s); }); }
  clearFormat() {
    this.edit('Clear formatting', () => {
      if (!this.range().collapsed) this.fd.execCommand('removeFormat');
      const keep = this.saveSel();
      for (const b of this.blocks()) {
        b.classList.remove(...PARA_CLASSES); b.removeAttribute('style');
        if (this.range()?.collapsed) for (const n of [...b.querySelectorAll('span,strong,em,b,i,u,s,code,sup,sub,mark,small')]) unwrap(n);
      }
      for (const n of [...this.body.querySelectorAll('.ef-smallcaps, code, span[style]')]) if (this.sel.containsNode(n, false)) unwrap(n);
      this.restoreSel(keep);
    });
  }

  /** Everything from the paragraph with the caret on, removed from the page and returned as html. */
  cutTail() {
    this.flush();
    const r = this.range();
    const b = r && this.blockOf(r.startContainer);
    if (!b) return null;
    const pre = this.fd.createRange();
    pre.selectNodeContents(b); pre.setEnd(r.startContainer, r.startOffset);
    const x = this.fd.createRange();
    if (/^(li|td|th)$/.test(b.localName) || !pre.toString().trim()) x.setStartBefore(b); else x.setStart(r.startContainer, r.startOffset);
    x.setEnd(this.body, this.body.childNodes.length);
    if (!this.body.contains(x.startContainer)) return null;
    if (![...this.leaves()].some(n => n !== b && b.compareDocumentPosition(n) & 2) && !pre.toString().trim()) return null; // nothing before the caret
    const box = this.fd.createElement('body');
    box.append(x.extractContents());
    const back = this.fd.createElement('body');
    // Footnotes stay with their numbers
    for (const n of [...box.querySelectorAll('aside.ef-note')]) if (this.body.querySelector(`a.ef-noteref[href="#${CSS.escape(n.id)}"]`)) back.append(n);
    this.body.append(...back.childNodes);
    for (const part of [box, this.body]) for (const e of [...part.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,ul,ol,blockquote,div,section')].reverse()) if (!e.childNodes.length || !e.children.length && !e.textContent) e.remove(); // halves left empty by the cut
    return { tail: fromPage(box, this.doc, this.ch, p => this.rel(p)), head: fromPage(this.body, this.doc, this.ch, p => this.rel(p)) };
  }

  // ─── Keyboard, clipboard ───────────────────────────────────────────────────

  onKey(e) {
    if (this.editable && !e.isComposing) {
      const mod = e.ctrlKey || e.metaKey;
      if (this.image && !mod && !e.altKey) {
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removeImage(); return; }
        if (e.key === 'Escape') { this.selectImage(null); this.focus(); return; }
        if (/^Arrow/.test(e.key) || e.key === 'Enter' || e.key.length === 1) {
          const host = this.image.closest('figure') || this.image.parentElement;
          const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
          this.selectImage(null);
          const to = (back ? host.previousElementSibling : host.nextElementSibling);
          this.caretInto(to || host);
          if (e.key.length !== 1) { e.preventDefault(); return; }
        }
      }
      if (e.key === 'Tab' && !mod && !e.altKey) {
        e.preventDefault();
        const r = this.range(), cell = r && this.blockOf(r.startContainer)?.closest('td,th');
        if (cell) {
          const cells = [...cell.closest('table').querySelectorAll('td,th')], i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
          if (cells[i]) this.caretInto(cells[i]); else if (i >= cells.length) this.table('rowBelow');
        } else this.indent(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !mod) {
        const r = this.range(), b = r && this.blockOf(r.startContainer);
        const li = b?.closest('li');
        if (li && r.collapsed && !li.textContent.trim() && !li.querySelector('img')) { e.preventDefault(); this.flush(); this.leaveList(li); return; }
        // Enter on an empty line leaves a quote, box or footnote
        const wrap = b?.closest('blockquote, .ef-box, .ef-note');
        if (b?.localName === 'p' && wrap && this.body.contains(wrap) && !b.textContent.trim()) {
          e.preventDefault();
          this.flush();
          this.liftOut(b, wrap);
          if (wrap.classList.contains('ef-note')) { const first = this.body.querySelector('.ef-note'); first?.before(b); }
          this.caretInto(b);
          this.afterEdit('Typing');
          return;
        }
        if (b?.localName === 'figcaption') { e.preventDefault(); const f = b.closest('figure'); if (!f.nextElementSibling) f.after(this.para()); this.caretInto(f.nextElementSibling); return; }
        if (b && /^h[1-6]$/.test(b.localName) && r.collapsed && headingText(b)) {
          const x = this.fd.createRange(); x.selectNodeContents(b); x.setStart(r.endContainer, r.endOffset);
          if (!x.toString().trim()) { e.preventDefault(); this.flush(); const p = this.para(); b.after(p); this.caretInto(p); this.afterEdit('Typing'); return; }
        }
      }
    }
    emit('framekey', e);
  }

  onPaste(e) {
    e.preventDefault();
    if (!this.editable) return;
    const cd = e.clipboardData;
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    const files = [...cd.files].filter(f => f.type.startsWith('image/'));
    if (files.length && !text.trim()) { emit('dropfiles', files); return; }
    this.insertHtml(html || '', text);
  }
  insertHtml(html, text) {
    this.edit('Paste', () => {
      let body = html ? sanitize(html) : null;
      if (body) for (const img of [...body.querySelectorAll('img')]) {
        const p = this.doc.pathOf(img.getAttribute('src') || '');
        if (p) img.setAttribute('data-ebs-a-src', this.rel(p)); else img.remove();
      }
      if (!body || !body.textContent.trim() && !body.querySelector('img')) {
        const paras = text.replace(/\r\n?/g, '\n').split(/\n+/).filter(s => s.trim());
        if (paras.length <= 1) { this.fd.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' ')); return true; }
        body = this.fd.implementation.createHTMLDocument('').body;
        for (const s of paras) { const p = body.ownerDocument.createElement('p'); p.textContent = s; body.append(p); }
      }
      const r = this.range();
      if (!r.collapsed) this.fd.execCommand('delete');
      if (isInlineOnly(body)) { this.pasteNodes([...body.firstElementChild.childNodes]); return true; }
      const b = this.blockOf(this.range().startContainer);
      if (!b || /^(li|td|th|figcaption|caption|dt|dd)$/.test(b.localName)) {
        const nodes = [];
        for (const c of body.children) { if (nodes.length) nodes.push(body.ownerDocument.createElement('br')); nodes.push(...(/^(ul|ol|table)$/.test(c.localName) ? [body.ownerDocument.createTextNode(c.textContent)] : c.childNodes)); }
        this.pasteNodes(nodes);
        return true;
      }
      // Whole paragraphs: split the current one and put the new ones in between
      const cur = this.range(), tail = this.fd.createRange();
      tail.selectNodeContents(b); tail.setStart(cur.startContainer, cur.startOffset);
      const rest = b.cloneNode(false);
      rest.removeAttribute('id');
      rest.append(tail.extractContents());
      const nodes = [...body.children].map(n => this.fd.importNode(n, true));
      b.after(...nodes);
      if (rest.textContent.trim() || rest.querySelector('img')) nodes.at(-1).after(rest);
      if (!b.textContent.trim() && !b.querySelector('img')) b.remove();
      const last = this.fd.createRange(); last.selectNodeContents(nodes.at(-1)); last.collapse(false); this.setRange(last);
      return true;
    });
  }
  pasteNodes(nodes) {
    const r = this.range();
    const frag = this.fd.createDocumentFragment();
    frag.append(...nodes.map(n => this.fd.importNode(n, true)));
    const last = frag.lastChild;
    r.insertNode(frag);
    for (const n of this.body.querySelectorAll('p > br:last-child')) if (n.previousSibling && n.parentElement.textContent) n.remove();
    if (last?.isConnected) { const x = this.fd.createRange(); x.setStartAfter(last); x.collapse(true); this.setRange(x); }
  }

  // ─── Search hits ───────────────────────────────────────────────────────────

  selectMatch(m) {
    const r = matchRange(this.body, m);
    if (!r) return;
    this.setRange(r);
    (r.startContainer.parentElement).scrollIntoView({ block: 'center' });
    this.lastCaret = this.getCaret();
  }
  markMatches(list, current) {
    const H = this.win?.Highlight, reg = this.win?.CSS?.highlights;
    if (!H || !reg) return;
    reg.clear();
    if (!list?.length || !this.editable) return;
    const all = list.map(m => matchRange(this.body, m)).filter(Boolean);
    reg.set('ebs-find', new H(...all));
    const c = current && matchRange(this.body, current);
    if (c) { const h = new H(c); h.priority = 1; reg.set('ebs-current', h); }
  }
}

/** First or last place for the caret inside a block. */
function textEdge(block, first) {
  const w = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  if (first) { const n = w.nextNode(); return n ? [n, 0] : [block, 0]; }
  let last = null;
  while (w.nextNode()) last = w.currentNode;
  return last ? [last, last.length] : [block, 0];
}
