// doc.js
// The document model. A WordDoc holds the text as stored HTML (one string per block, see model.js),
// styles, lists, notes, comments, headers and footers, sections and pictures.
// Every edit goes through doc.change(label, fn), which records a snapshot for undo. Parts are never
// modified in place, so snapshots only hold references.

import { parse } from './ox.js';
import { LANG } from './i18n.js';
import { hasBox } from './props.js';
import { defaultStyles, resolve, withStyle, findStyle } from './styles.js';
import { levelOf } from './lists.js';

let n = 0;
export const uid = p => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const FIELDS = ['body', 'styles', 'lists', 'notes', 'comments', 'parts', 'sections', 'meta', 'evenOdd', 'track'];
/** US paper and inches, when the browser's region uses them and the app runs in the same language. */
export const usesLetter = () => /^(en-US|en-CA|es-MX|fr-CA)/.test(navigator.language || '') && navigator.language.slice(0, 2) === LANG;
export const newSection = (o = {}) => { const letter = usesLetter(); return { id: uid('s'), type: 'nextPage', w: letter ? 612 : 595.3, h: letter ? 792 : 841.9, mt: 72, mr: 72, mb: 72, ml: 72, hd: 35.4, ft: 35.4, gut: 0, cols: 1, gap: 36, hdr: {}, ftr: {}, ...o }; };

export class WordDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.sections = data.sections || [newSection()];
    this.body = data.body || [{ sec: this.sections[0].id, blocks: ['<p></p>'] }];   // [{ sec, blocks: [html] }]
    this.styles = data.styles || defaultStyles();
    this.lists = data.lists || { abs: {}, nums: {} };
    this.notes = data.notes || {};         // id → { type, html }
    this.comments = data.comments || {};   // id → { author, date, text, parent, done }
    this.parts = data.parts || {};         // headers and footers: id → { html }
    this.meta = data.meta || { title: '', author: '', subject: '', keywords: '', description: '', language: '' };
    this.evenOdd = !!data.evenOdd;
    this.track = !!data.track;
    this.background = data.background || '';
    this.tabStop = data.tabStop || 36;
    this.compat = data.compat || 15;
    // Never part of undo: pictures and Word content are only ever added
    this.media = data.media || new Map();  // id → { mime, data, w, h }
    this.raw = data.raw || new Map();      // key → { xml, part, kind, … }
    this.origin = data.origin || null;     // the package a file was opened from
    this.originals = data.originals || []; // XML of the blocks as they were opened
    this.format = data.format || 'docx';
    this.undoStack = []; this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null; this.recentId = null;
    this.urls = new Map();
    this.derive();
    this.saved = this.snapshot();
  }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() { const s = {}; for (const f of FIELDS) s[f] = this[f]; s.view = this.viewState?.() || null; return s; }
  restore(s) { for (const f of FIELDS) this[f] = s[f]; this.derive(); }
  same(a, b) {
    for (const f of FIELDS) {
      if (f === 'body') {
        if (a.body === b.body) continue;
        if (a.body.length !== b.body.length) return false;
        for (let i = 0; i < a.body.length; i++) { const x = a.body[i], y = b.body[i]; if (x.sec !== y.sec || x.blocks.length !== y.blocks.length) return false; for (let k = 0; k < x.blocks.length; k++) if (x.blocks[k] !== y.blocks[k]) return false; }
      } else if (a[f] !== b[f]) return false;
    }
    return true;
  }
  change(label, fn, { merge = false, ...detail } = {}) {
    const before = this.snapshot();
    if (detail.view !== undefined) before.view = detail.view;
    const res = fn(this), after = this.snapshot();
    if (this.same(before, after)) return res;
    this.derive();
    const last = this.undoStack.at(-1);
    if (merge && last && last.label === label && last.key === detail.key && !this.redoStack.length && Date.now() - last.time < 1800 && Date.now() - last.start < 12000) last.time = Date.now();
    else {
      this.undoStack.push({ label, key: detail.key, snap: before, time: Date.now(), start: Date.now() });
      if (this.undoStack.length > 250) this.undoStack.shift();
    }
    this.redoStack = [];
    this.dirty = !this.same(after, this.saved);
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
    this.dirty = !this.same(this.snapshot(), this.saved);
    this.emitChange({ undo: true, view: s.snap.view, label: s.label });
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  markSaved() { this.saved = this.snapshot(); this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  destroy() { for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); this.undoStack = []; this.redoStack = []; }

  // ─── Looking things up ─────────────────────────────────────────────────────

  /** Facts about styles the page needs often. */
  derive() {
    if (this.derived === this.styles && this.derivedLists === this.lists) return;
    this.derived = this.styles; this.derivedLists = this.lists;
    this.headings = new Map(); this.boxStyles = new Set(); this.flagMap = new Map(); this.styleRev = (this.styleRev || 0) + 1;
    for (const s of Object.values(this.styles.map)) {
      if (s.type !== 'paragraph') continue;
      const { pp } = resolve(this.styles, s.id, { defaults: true });
      if (pp.ol != null && pp.ol < 9) this.headings.set(s.id, pp.ol + 1);
      if (hasBox(pp)) this.boxStyles.add(s.id);
      this.flagMap.set(s.id, { kn: pp.kn, kl: pp.kl, pb: pp.pb, wc: pp.wc });
    }
  }
  flags(id) { return this.flagMap.get(id) || {}; }
  level(num) { return levelOf(this.lists, num); }
  /** Lists tied to styles ("Heading 2" is level 2 of a list). */
  styleLevel(id, num) {
    if (num.id === undefined) return null;
    const abs = this.lists.abs[this.lists.nums[num.id]?.abs], k = abs?.lv.findIndex(l => l?.st === id);
    return { id: num.id, lv: k > 0 ? k : num.lv || 0 };
  }
  section(id) { return this.sections.find(s => s.id === id); }
  style(id) { return this.styles.map[id] || this.styles.map[this.styles.normal]; }
  useStyle(id) { const have = findStyle(this.styles, id); if (have) return have; this.styles = withStyle(this.styles, id); this.derive(); return findStyle(this.styles, id) || this.styles.normal; }
  setSection(id, patch) { this.sections = this.sections.map(s => (id === '*' || s.id === id ? { ...s, ...patch, mod: true } : s)); }
  rawXml(k) { return this.raw.get(k)?.xml || ''; }
  addRaw(xml, info = {}) { const k = `k${this.raw.size + 1}`; this.raw.set(k, { xml, ...info }); return k; }

  // ─── Pictures ──────────────────────────────────────────────────────────────

  addMedia(data, mime, size = {}) {
    for (const [id, m] of this.media) if (m.data.length === data.length && m.mime === mime && m.data.every((b, i) => b === data[i])) return id;
    let k = this.media.size + 1; while (this.media.has(`m${k}`)) k++;
    this.media.set(`m${k}`, { mime, data, ...size });
    return `m${k}`;
  }
  imageUrl(d) {
    const m = this.media.get(d.m);
    if (!m) return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="40" height="30" fill="#eef0f4"/><path d="M8 22l8-9 6 6 4-4 6 7z" fill="#b6bdc9"/></svg>');
    const key = d.cr ? `${d.m}|${d.cr}` : d.m;
    if (!this.urls.has(key)) this.urls.set(key, URL.createObjectURL(new Blob([m.crops?.[String(d.cr)] || m.data], { type: d.cr && m.crops?.[String(d.cr)] ? 'image/png' : m.mime })));
    return this.urls.get(key);
  }
  /** Cropped pictures are cut once and shown as their own image. */
  async prepareCrop(id, cr) {
    const m = this.media.get(id);
    if (!m || m.crops?.[String(cr)]) return;
    try {
      const img = await createImageBitmap(new Blob([m.data], { type: m.mime }));
      const [l, tp, r, b] = cr, w = Math.max(1, Math.round(img.width * (1 - l - r))), h = Math.max(1, Math.round(img.height * (1 - tp - b))), c = new OffscreenCanvas(w, h);
      c.getContext('2d').drawImage(img, -img.width * l, -img.height * tp);
      (m.crops ||= {})[String(cr)] = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    } catch (err) { console.warn('crop', err); }
  }

  // ─── Text ──────────────────────────────────────────────────────────────────

  get html() { return this.body.map(s => s.blocks.join('')).join(''); }
  counts() {
    const tpl = document.createElement('template');
    tpl.innerHTML = this.html.replace(/<span data-a="tab"[^>]*><\/span>|<br[^>]*>/g, ' ');
    const text = [...tpl.content.querySelectorAll('p')].map(p => { p.querySelectorAll('[data-r*=\'"del"\']').forEach(x => x.remove()); return p.textContent; });
    const all = text.join('\n');
    const words = (all.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’\-.,]*/gu) || []).length;
    return { words, chars: all.replace(/\n/g, '').length, noSpace: all.replace(/\s/g, '').length, paras: text.filter(x => x.trim()).length };
  }
  /** Data for a draft that survives a closed window. */
  toDraft() { const d = {}; for (const f of [...FIELDS, 'background', 'tabStop', 'compat', 'media', 'raw', 'origin', 'originals', 'format']) d[f] = this[f]; return d; }
}
void parse;
