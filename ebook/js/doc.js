// doc.js
// The document model. A BookDoc is one e-book: details (meta), chapters as XHTML text,
// resources (pictures, fonts, styles), the design and the table of contents.
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.
// Snapshots share the chapter texts and file bytes, so they stay small.

import { uid, emptyMeta, extOf, MIME, isImageMime, buildToc, dec } from './epub.js';
import { DEFAULT_DESIGN, bookCss, screenFaces } from './themes.js';
import { KINDS, pageContent, BOOK_TEMPLATES } from './templates.js';
import { editHtml, headingText, parseBody, normalize, resolvePath, rewriteCss, isExternal, plainText, countWords } from './xhtml.js';

const clone = o => structuredClone(o);
const safeName = s => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').toLowerCase().slice(0, 48);

export class BookDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.meta = { ...emptyMeta(), ...(data.meta || {}) };
    this.chapters = data.chapters || [];
    this.resources = data.resources || new Map();
    this.cover = data.cover || { path: '', spec: null, photo: null };
    this.toc = data.toc || { auto: true, depth: 2, items: [] };
    this.design = { ...DEFAULT_DESIGN, ...(data.design || {}) };
    this.css = data.css || '';
    this.opfDir = data.opfDir ?? 'OEBPS/';
    this.sourceVersion = data.sourceVersion || 3;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.urls = new Map();      // bytes → blob address
    this.byUrl = new Map();     // blob address → path
    this.wordCache = new Map(); // html → words
    this.savedSnap = this.snapshot();
  }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() {
    return {
      meta: clone(this.meta), chapters: this.chapters.map(c => ({ ...c })), resources: new Map(this.resources),
      cover: { ...this.cover, spec: clone(this.cover.spec) }, toc: clone(this.toc), design: { ...this.design }, css: this.css, view: this.viewState?.() || null,
    };
  }

  restore(s) {
    this.meta = clone(s.meta);
    this.chapters = s.chapters.map(c => ({ ...c }));
    this.resources = new Map(s.resources);
    this.cover = { ...s.cover, spec: clone(s.cover.spec) };
    this.toc = clone(s.toc);
    this.design = { ...s.design };
    this.css = s.css;
  }

  same(a, b) {
    if (a.css !== b.css || a.chapters.length !== b.chapters.length || a.resources.size !== b.resources.size) return false;
    if (a.cover.path !== b.cover.path || a.cover.photo !== b.cover.photo) return false;
    for (let i = 0; i < a.chapters.length; i++) {
      const x = a.chapters[i], y = b.chapters[i];
      if (x.id !== y.id || x.html !== y.html || x.title !== y.title || x.kind !== y.kind || x.inToc !== y.inToc || x.linear !== y.linear || x.path !== y.path) return false;
    }
    for (const [k, v] of a.resources) if (b.resources.get(k) !== v) return false;
    return JSON.stringify([a.meta, a.toc, a.design, a.cover.spec]) === JSON.stringify([b.meta, b.toc, b.design, b.cover.spec]);
  }

  /**
   * Run fn as one undoable step called `label`.
   * With { merge: true }, quick repeats of the same label (typing, dragging a slider) form one step.
   */
  change(label, fn, { merge = false, ...detail } = {}) {
    const before = this.snapshot();
    const res = fn(this);
    const after = this.snapshot();
    if (this.same(before, after)) return res;
    const last = this.undoStack.at(-1);
    if (merge && last && last.label === label && last.key === detail.key && !this.redoStack.length && Date.now() - last.time < 1500) last.time = Date.now();
    else {
      this.undoStack.push({ label, key: detail.key, snap: before, time: Date.now() });
      if (this.undoStack.length > 200) this.undoStack.shift();
    }
    this.redoStack = [];
    this.dirty = !this.same(after, this.savedSnap);
    this.emitChange({ label, ...detail });
    return res;
  }

  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot(), time: 0 });
    this.restore(s.snap);
    this.dirty = !this.same(this.snapshot(), this.savedSnap);
    this.emitChange({ undo: true, view: s.snap.view });
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }

  /** This state of the book, for work that takes a while: later edits do not reach it. */
  frozen(snap = this.snapshot()) { return Object.assign(Object.create(this), snap); }

  /** snap = the state that was written; edits made since then stay unsaved. */
  markSaved(snap = this.snapshot()) {
    this.savedSnap = snap;
    this.dirty = !this.same(this.snapshot(), snap);
    this.dispatchEvent(new CustomEvent('saved'));
  }

  destroy() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.undoStack = []; this.redoStack = [];
  }

  // ─── Chapters (call inside change) ─────────────────────────────────────────

  chapter(id) { return this.chapters.find(c => c.id === id) || null; }
  chapterByPath(path) { return this.chapters.find(c => c.path === path) || null; }

  freePath(folder, base, ext) {
    const dir = `${this.opfDir}${folder}/`;
    const name = safeName(base) || 'file';
    const used = p => this.resources.has(p) || this.chapters.some(c => c.path.toLowerCase() === p.toLowerCase());
    let p = `${dir}${name}.${ext}`;
    for (let i = 2; used(p); i++) p = `${dir}${name}-${i}.${ext}`;
    return p;
  }

  newChapter({ kind = 'chapter', title = '', html = '', css, bodyAttrs = [] } = {}) {
    const like = this.chapters.find(c => c.kind === 'chapter' && c.css.length) || this.chapters.find(c => c.css.length);
    return {
      id: uid(), path: this.freePath('text', kind === 'chapter' ? `chapter-${this.chapters.filter(c => c.kind === 'chapter').length + 1}` : kind, 'xhtml'),
      kind, title, html: normalize(html) ?? '', inToc: !['cover', 'toc', 'titlepage', 'copyright', 'dedication', 'epigraph'].includes(kind), linear: true,
      css: css || like?.css || [], head: '', htmlAttrs: [], bodyAttrs, lang: '', orig: null, origHtml: '',
    };
  }

  /** Add a page of a kind after the chapter `afterId` (or where that kind belongs). */
  addPage(kind, afterId = null) {
    const nth = this.chapters.filter(c => c.kind === kind).length + 1;
    const c = KINDS[kind].special ? { title: '', html: '' } : pageContent(kind, this.meta, nth);
    const ch = this.newChapter({ kind, ...c });
    let at = this.chapters.findIndex(x => x.id === afterId) + 1;
    const g = k => ['front', 'main', 'back'].indexOf(KINDS[k].group);
    if (kind === 'cover') at = 0;
    else if (!afterId || (KINDS[kind].group !== 'main' && kind !== 'other')) {
      const order = Object.keys(KINDS);
      const rank = k => g(k) * 100 + (KINDS[k].group === 'main' ? 0 : order.indexOf(k));
      at = this.chapters.length;
      while (at > 0 && rank(this.chapters[at - 1].kind) > rank(kind)) at--;
    }
    this.chapters.splice(at, 0, ch);
    return ch;
  }

  removeChapter(id) {
    const ch = this.chapter(id);
    this.chapters = this.chapters.filter(c => c.id !== id);
    if (!this.toc.auto && ch) this.toc.items = this.toc.items.filter(i => i.path !== ch.path);
  }

  /** New text of a chapter; the chapter name follows its heading while both are the same. */
  setHtml(id, html) {
    const ch = this.chapter(id);
    if (!ch || ch.html === html) return;
    const first = s => { const h = parseBody(s)?.querySelector('h1,h2,h3'); return h ? headingText(h) : ''; };
    if (/<h[1-3]/.test(ch.html) || /<h[1-3]/.test(html)) {
      const a = first(ch.html), b = first(html);
      if (a !== b && b && (a === ch.title || !ch.title)) this.setTitle(ch, b);
    }
    ch.html = html;
  }

  setTitle(ch, title) {
    if (!this.toc.auto) for (const i of this.toc.items) if (i.path === ch.path && i.label === ch.title) i.label = title;
    ch.title = title;
  }

  rename(id, title) {
    const ch = this.chapter(id);
    if (!ch || !title) return;
    ch.html = editHtml(ch.html, body => {
      const h = body.querySelector('h1,h2,h3');
      if (!h || headingText(h) !== ch.title) return false;
      h.textContent = title;
      return true;
    });
    this.setTitle(ch, title);
  }

  /** Update book details; title page and copyright page follow. */
  setMeta(patch) {
    Object.assign(this.meta, patch);
    const m = this.meta;
    const values = { 'bk-title': m.title, 'bk-subtitle': m.subtitle, 'bk-author': m.creators.filter(c => c.role === 'aut').map(c => c.name).join(', '), 'bk-publisher': m.publisher };
    for (const ch of this.chapters) {
      if (!/class="[^"]*\bbk-/.test(ch.html)) continue;
      ch.html = editHtml(ch.html, (body, d) => {
        let hit = false;
        for (const [cls, v] of Object.entries(values)) for (const n of body.querySelectorAll(`.${cls}`)) {
          if (headingText(n) === (v || '').trim()) continue;
          n.replaceChildren(v ? d.createTextNode(v) : d.createElementNS('http://www.w3.org/1999/xhtml', 'br'));
          hit = true;
        }
        return hit;
      });
    }
  }

  tocItems() { return buildToc(this); }

  /** Switch from the automatic contents to a list that can be edited by hand. */
  freezeToc() {
    if (!this.toc.auto) return;
    const texts = new Map();
    const items = buildToc(this, texts);
    for (const [id, html] of texts) this.chapter(id).html = html;
    this.toc = { ...this.toc, auto: false, items: items.map(({ label, path, frag, level }) => ({ label, path, frag, level })) };
  }

  // ─── Resources ─────────────────────────────────────────────────────────────

  addResource(folder, name, data, mime) {
    const ext = Object.keys(MIME).find(k => MIME[k] === mime) || extOf(name) || 'bin';
    // The same picture is stored only once
    for (const r of this.resources.values()) if (r.mime === mime && r.data.length === data.length && r.data.every((b, i) => b === data[i])) return r;
    const path = this.freePath(folder, name.replace(/\.[^.]*$/, ''), ext);
    const res = { path, mime, props: [], data };
    this.resources.set(path, res);
    return res;
  }
  get images() { return [...this.resources.values()].filter(r => isImageMime(r.mime)); }

  /** Chapters (and the cover) that use a resource. */
  usage(path) {
    const out = [];
    if (this.cover.path === path && !this.cover.spec) out.push('cover');
    for (const ch of this.chapters) {
      if (['cover', 'toc'].includes(ch.kind)) continue;
      for (const m of ch.html.matchAll(/\b(?:src|href|poster|data)="([^"#]+)/g)) if (!isExternal(m[1]) && resolvePath(ch.path, m[1].replace(/&amp;/g, '&')).path === path) { out.push(ch.id); break; }
    }
    for (const r of this.resources.values()) if (r.mime === 'text/css' && r.path !== path) { let hit = false; rewriteCss(dec(r.data), h => { if (!isExternal(h) && resolvePath(r.path, h).path === path) hit = true; return null; }); if (hit) out.push(r.path); }
    if ([this.design.font, this.design.headingFont].includes(`custom:${path}`)) out.push('design');
    return out;
  }

  urlFor(path) {
    const r = this.resources.get(path);
    if (!r) return '';
    if (!this.urls.has(r.data)) this.urls.set(r.data, URL.createObjectURL(new Blob([r.data], { type: r.mime })));
    const u = this.urls.get(r.data);
    this.byUrl.set(u, path);
    return u;
  }
  pathOf(url) { return this.byUrl.get(url) || ''; }

  // ─── Styles for showing a chapter on screen ────────────────────────────────

  cssText(path, seen = new Set()) {
    const r = this.resources.get(path);
    if (!r || seen.has(path)) return '';
    seen.add(path);
    let css = dec(r.data);
    let imported = '';
    css = css.replace(/@charset[^;]*;/gi, '').replace(/@import\s+(?:url\(\s*)?["']?([^"');]+)["']?\s*\)?[^;]*;/gi, (m, h) => { if (!isExternal(h)) imported += this.cssText(resolvePath(path, h.trim()).path, seen); return ''; });
    return imported + rewriteCss(css, h => (isExternal(h) ? 'about:blank' : this.urlFor(resolvePath(path, h).path) || null));
  }

  screenCss(ch) {
    const parts = [];
    if (this.design.theme === 'original' && ch) {
      for (const p of ch.css) parts.push(this.cssText(p));
      for (const m of (ch.head || '').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) parts.push(rewriteCss(m[1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'), h => (isExternal(h) ? 'about:blank' : this.urlFor(resolvePath(ch.path, h).path) || null)));
    }
    parts.push(bookCss(this.design, { faces: screenFaces(this.design, this.resources, p => this.urlFor(p)), css: this.css }));
    return parts.join('\n').replace(/<\/style/gi, '<\\/style');
  }

  // ─── Statistics ────────────────────────────────────────────────────────────

  words(ch) {
    if (!this.wordCache.has(ch.html)) {
      if (this.wordCache.size > 600) this.wordCache.clear();
      this.wordCache.set(ch.html, countWords(plainText(ch.html)));
    }
    return this.wordCache.get(ch.html);
  }
  get totalWords() { return this.chapters.reduce((s, c) => s + (['cover', 'toc'].includes(c.kind) ? 0 : this.words(c)), 0); }
}

/** A new book from a template. chapters (optional) replace the sample chapters: [{ title, html }]. */
export function createBook({ template = 'novel', meta = {}, chapters = null, resources = null, name }) {
  const tpl = BOOK_TEMPLATES.find(x => x.id === template) || BOOK_TEMPLATES[0];
  const doc = new BookDoc(name || meta.title || 'book', { meta, resources: resources || new Map() });
  doc.design.theme = tpl.theme;
  doc.cover.spec = { template: tpl.cover };
  const cover = doc.newChapter({ kind: 'cover' });
  doc.chapters.push(cover);
  const count = {};
  const push = kind => {
    count[kind] = (count[kind] || 0) + 1;
    const c = KINDS[kind].special ? { title: '', html: '' } : pageContent(kind, doc.meta, count[kind]);
    doc.chapters.push(doc.newChapter({ kind, ...c }));
  };
  if (chapters) {
    push('titlepage');
    if (chapters.length > 1) push('toc');
    for (const c of chapters) doc.chapters.push(doc.newChapter({ kind: c.kind || 'chapter', title: c.title, html: c.html }));
  } else tpl.pages.forEach(push);
  doc.savedSnap = doc.snapshot();
  return doc;
}
