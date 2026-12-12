// doc.js
// The document model. A SiteDoc is one website (or one e-mail) open in a tab:
//   pages[]  { id, filename, title, meta: { description, ogTitle, ogDescription, ogImage, favicon },
//              bodyHtml, bodyAttrs, headExtra[] }
//   css      the site stylesheet (theme tokens as CSS custom properties + rules)
//   assets[] { id, filename, mime, blob } local images and files, referenced as assets/<filename>
// plus editor state that is not part of undo: activePageId, selectedPath,
// viewMode ('visual' | 'split' | 'code') and viewport ('desktop' | 'tablet' | 'mobile').
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.

let counter = 0;
export const uid = (p = 'p') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const VIEWPORTS = { desktop: 1280, tablet: 768, mobile: 375 };

export function newPage(data = {}) {
  return {
    id: data.id || uid('pg'),
    filename: data.filename || 'index.html',
    title: data.title || '',
    meta: { description: '', ogTitle: '', ogDescription: '', ogImage: '', favicon: '', ...(data.meta || {}) },
    bodyHtml: data.bodyHtml || '',
    bodyAttrs: { ...(data.bodyAttrs || {}) },
    headExtra: [...(data.headExtra || [])],
  };
}

export class SiteDoc extends EventTarget {
  /** data: { pages, css, assets: [{filename, mime, blob}], lang, kind } */
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.kind = data.kind || 'site';     // 'site' or 'email'
    this.lang = data.lang || 'en';
    this.pages = (data.pages?.length ? data.pages : [{}]).map(newPage);
    this.css = data.css || '';
    this.blobs = new Map();               // asset id → Blob (kept for undo even after removal)
    this.urls = new Map();                // asset id → blob: URL for the preview
    this.assets = [];
    for (const a of data.assets || []) this.assets.push(this.storeAsset(a));
    this.activePageId = this.pages[0].id;
    this.selectedPath = null;
    this.viewMode = data.viewMode || 'visual';
    this.viewport = data.viewport || 'desktop';
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.fileKind = null;                 // 'html' | 'zip' – what Save writes back to
    this.recentId = null;
    this.savedVersion = 0;
    this.version = 0;
  }

  storeAsset({ id, filename, mime, blob, bytes }) {
    const a = { id: id || uid('a'), filename, mime: mime || blob?.type || 'application/octet-stream' };
    const b = blob || new Blob([bytes], { type: a.mime });
    this.blobs.set(a.id, b);
    Object.defineProperty(a, 'blob', { get: () => this.blobs.get(a.id), enumerable: false, configurable: true });
    return a;
  }

  get page() { return this.pages.find(p => p.id === this.activePageId) || this.pages[0]; }
  pageById(id) { return this.pages.find(p => p.id === id) || null; }
  pageByFilename(name) { return this.pages.find(p => p.filename === name) || null; }
  assetByName(name) { return this.assets.find(a => a.filename === name) || null; }

  /** blob: URL of an asset for the preview. */
  assetUrl(a) {
    if (!this.urls.has(a.id)) this.urls.set(a.id, URL.createObjectURL(this.blobs.get(a.id)));
    return this.urls.get(a.id);
  }

  /** { filename: blobUrl } for every asset, used to show assets/… paths in the preview. */
  assetUrlMap() {
    const m = {};
    for (const a of this.assets) m[a.filename] = this.assetUrl(a);
    return m;
  }

  /** The plain data the exporters need. */
  get site() {
    return { pages: this.pages, css: this.css, assets: this.assets, lang: this.lang, kind: this.kind };
  }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() {
    return JSON.stringify({ pages: this.pages, css: this.css, lang: this.lang, assets: this.assets.map(a => ({ id: a.id, filename: a.filename, mime: a.mime })) });
  }

  restore(snap) {
    const s = JSON.parse(snap);
    this.pages = s.pages;
    this.css = s.css;
    this.lang = s.lang;
    this.assets = s.assets.map(a => this.storeAsset({ ...a, blob: this.blobs.get(a.id) }));
    if (!this.pageById(this.activePageId)) this.activePageId = this.pages[0].id;
  }

  /**
   * Run fn as one undoable step called `label`. With { merge: true }, quick
   * repeats of the same step (typing in a field or in the code editor) become one.
   */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    const res = fn();
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record an edit that already happened, given the snapshot from before it. */
  commitFrom(label, before, detail = {}) {
    if (before === this.snapshot()) { this.emitChange({ ...detail, same: true }); return; }
    const top = this.undoStack.at(-1);
    const now = Date.now();
    if (detail.merge && top && top.label === label && top.mergeKey === detail.merge && now - top.time < 1500 && !this.redoStack.length) {
      top.time = now;
    } else {
      this.undoStack.push({ label, snap: before, time: now, mergeKey: detail.merge || null });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.version++;
    }
    this.redoStack = [];
    this.dirty = this.version !== this.savedVersion || this.savedVersion < 0;
    this.emitChange({ label, ...detail });
  }

  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get undoLabel() { return this.undoStack.at(-1)?.label; }
  get redoLabel() { return this.redoStack.at(-1)?.label; }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version--;
    this.dirty = this.version !== this.savedVersion;
    this.emitChange({ undo: true });
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot(), time: 0 });
    this.restore(step.snap);
    this.version++;
    this.dirty = this.version !== this.savedVersion;
    this.emitChange({ redo: true });
    return step.label;
  }

  markSaved() {
    this.savedVersion = this.version;
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  /** Switch page (not an undo step). */
  setActivePage(id) {
    if (!this.pageById(id) || id === this.activePageId) return;
    this.activePageId = id;
    this.selectedPath = null;
    this.dispatchEvent(new CustomEvent('page', { detail: id }));
  }

  destroy() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.undoStack = []; this.redoStack = [];
  }

  /** Where an asset is used: [{ page, count }] plus css. */
  assetUsage(filename) {
    const re = new RegExp(`assets/${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`, 'g');
    const pages = this.pages.map(p => ({ page: p, count: (p.bodyHtml.match(re) || []).length + (Object.values(p.meta).join(' ').match(re) || []).length })).filter(x => x.count);
    const css = (this.css.match(re) || []).length;
    return { pages, css, total: pages.reduce((n, x) => n + x.count, 0) + css };
  }
}
