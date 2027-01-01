// doc.js
// The document model. A SubDoc is a list of subtitles (times in milliseconds) plus how they look and the limits they
// are checked against. Subtitles are never changed in place: an edit puts a new object into the list, so an undo step
// only has to remember the old list. Every edit goes through doc.change(label, fn).

import { moveStamps } from './markup.js';
import { STYLES, cleanStyle } from './styles.js';

let counter = 0;
export const uid = (p = 'c') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** What is comfortable to read. cps: letters per second, line: letters per line, gap: pause between two subtitles in ms. */
export const LIMITS = {
  video: { label: 'Online videos', cps: 21, line: 42, lines: 2, min: 800, max: 7000, gap: 80 },
  film: { label: 'Films and series', cps: 17, line: 42, lines: 2, min: 850, max: 7000, gap: 80 },
  kids: { label: 'For children', cps: 13, line: 37, lines: 2, min: 1000, max: 7000, gap: 80 },
  tall: { label: 'Reels and Shorts', cps: 25, line: 24, lines: 2, min: 400, max: 4000, gap: 0 },
};
export const ASPECTS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:3': [1440, 1080] };
const KEYS = ['cues', 'style', 'setup'];

const keep = (c, k, max = 4000) => (typeof c[k] === 'string' && c[k] ? { [k]: c[k].slice(0, max) } : {});
/** A subtitle from a file, with only the parts we know. */
export const makeCue = c => ({
  id: uid(), start: Math.max(0, Math.round(+c.start || 0)), end: Math.max(0, Math.round(+c.end || 0)), text: String(c.text ?? '').slice(0, 20000), tr: String(c.tr ?? '').slice(0, 20000),
  ...keep(c, 'set'), ...keep(c, 'cid'), ...keep(c, 'pre', 1e5), ...(c.ass && typeof c.ass === 'object' ? { ass: Object.fromEntries(Object.entries(c.ass).filter(e => typeof e[1] === 'string')) } : {}),
});

export class SubDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.cues = (data.cues || []).map(makeCue);
    this.style = cleanStyle(data.style || STYLES[0].style);
    const s = data.setup || {};
    this.setup = {
      limits: LIMITS[s.limits] ? s.limits : 'video', aspect: ASPECTS[s.aspect] ? s.aspect : '16:9', lang: /^[a-z]{2,3}(-\w+)?$/i.test(s.lang) ? s.lang : '', trLang: /^[a-z]{2,3}(-\w+)?$/i.test(s.trLang) ? s.trLang : '',
      back: { look: String(s.back?.look || 'glow'), colors: (Array.isArray(s.back?.colors) ? s.back.colors : []).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 2) },
    };
    if (this.setup.back.colors.length < 2) this.setup.back.colors = ['#3b4a6b', '#10131c'];
    // What only the file's own format knows
    this.format = data.format || 'project';
    this.head = String(data.head || ''); this.tail = String(data.tail || '');
    this.ass = data.ass ? { ...data.ass, look: cleanStyle(data.ass.look || this.style) } : null;   // look: the style as opened
    this.fps = +data.fps || 25;
    this.encoding = data.encoding || 'utf-8';
    this.media = null;                     // { file, url, kind, duration, width, height, peaks } set by app.js, not part of undo
    this.mediaName = String(data.mediaName || '');
    this.cur = this.cues[0]?.id || null;   // the one being edited
    this.sel = new Set(this.cur ? [this.cur] : []);
    this.undoStack = []; this.redoStack = [];
    this.dirty = false; this.fileHandle = null; this.recentId = null;
    this.savedSnap = this.snapshot();
  }

  get current() { return this.cues.find(c => c.id === this.cur) || null; }
  get index() { return this.cues.findIndex(c => c.id === this.cur); }
  get selected() { return this.cues.filter(c => this.sel.has(c.id)); }
  get limits() { return LIMITS[this.setup.limits]; }
  get size() { const m = this.media; return m?.width ? [m.width, m.height] : ASPECTS[this.setup.aspect]; }
  get end() { return this.cues.reduce((m, c) => Math.max(m, c.end), 0); }
  get length() { return Math.max(this.media?.duration || 0, this.end + 3000, 5000); }
  get translated() { return this.cues.some(c => c.tr); }
  at(ms) { return this.cues.filter(c => c.start <= ms && ms < c.end); }

  select(id, { add = false, range = false } = {}) {
    if (range && this.cur) {
      const a = this.index, b = this.cues.findIndex(c => c.id === id);
      this.sel = new Set(this.cues.slice(Math.min(a, b), Math.max(a, b) + 1).map(c => c.id));
    } else if (add) { if (this.sel.has(id) && this.sel.size > 1) { this.sel.delete(id); if (this.cur === id) this.cur = [...this.sel].at(-1); } else { this.sel.add(id); this.cur = id; } }
    else { if (this.cur === id && this.sel.size <= 1) return; this.cur = id; this.sel = new Set(id ? [id] : []); }
    this.dispatchEvent(new CustomEvent('select'));
  }
  selectAll() { this.sel = new Set(this.cues.map(c => c.id)); this.cur ||= this.cues[0]?.id || null; this.dispatchEvent(new CustomEvent('select')); }

  // ─── Edits (call them inside change()) ─────────────────────────────────────

  /** Replace some fields of one subtitle. */
  set(id, patch) { this.cues = this.cues.map(c => (c.id === id ? { ...c, ...patch } : c)); }
  /** Move times with fn(ms); times inside the text go along. ids: only these. */
  retime(fn, ids = null) {
    const f = ms => Math.max(0, Math.round(fn(ms)));
    this.cues = this.cues.map(c => (ids && !ids.has(c.id) ? c : { ...c, start: f(c.start), end: f(c.end), text: moveStamps(c.text, f) }));
    this.sort();
  }
  sort() { this.cues = this.cues.map((c, i) => [c, i]).sort((a, b) => a[0].start - b[0].start || a[1] - b[1]).map(x => x[0]); }
  insert(list) {
    const fresh = list.map(makeCue);
    this.cues = [...this.cues, ...fresh];
    this.sort();
    if (fresh.length) { this.cur = fresh[0].id; this.sel = new Set(fresh.map(c => c.id)); }
    return fresh;
  }
  remove(ids) {
    const i = this.cues.findIndex(c => ids.has(c.id));
    this.cues = this.cues.filter(c => !ids.has(c.id));
    this.cur = this.cues[Math.min(Math.max(0, i), this.cues.length - 1)]?.id || null;
    this.sel = new Set(this.cur ? [this.cur] : []);
  }
  setup_(patch) { this.setup = { ...this.setup, ...patch }; }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() { return Object.fromEntries(KEYS.map(k => [k, this[k]])); }
  same(a, b) { return KEYS.every(k => a[k] === b[k]); }
  restore(snap) {
    Object.assign(this, snap);
    const ids = new Set(this.cues.map(c => c.id));
    this.sel = new Set([...this.sel].filter(x => ids.has(x)));
    if (!ids.has(this.cur)) this.cur = [...this.sel][0] || this.cues[0]?.id || null;
    if (!this.sel.size && this.cur) this.sel.add(this.cur);
  }

  /** Run fn as one undoable step. merge: quick repeats of the same label (or the same key) form one step. */
  change(label, fn, { merge = false } = {}) {
    const before = this.snapshot(), res = fn(this), last = this.undoStack.at(-1);
    if (!this.same(before, this.snapshot())) {
      if (merge && last?.key === (merge === true ? label : merge) && !this.redoStack.length && Date.now() - last.time < 2500) last.time = Date.now();
      else {
        this.undoStack.push({ label, key: merge === true ? label : merge || null, snap: before, time: Date.now() });
        if (this.undoStack.length > 300) this.undoStack.shift();
        this.redoStack = [];
      }
    }
    this.touch({ label });
    return res;
  }
  touch(detail = {}) {
    this.dirty = !this.savedSnap || !this.same(this.snapshot(), this.savedSnap);
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ ...s, snap: this.snapshot(), time: 0 });
    this.restore(s.snap);
    this.touch();
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  markSaved() { this.savedSnap = this.snapshot(); this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }

  toJSON() {
    return {
      app: 'subtitlestudio', version: 1, setup: this.setup, style: this.style, format: this.format, fps: this.fps,
      head: this.head || undefined, tail: this.tail || undefined, ass: this.ass || undefined, mediaName: this.media?.file.name || this.mediaName || undefined,
      cues: this.cues.map(({ id, tr, ...c }) => ({ ...c, tr: tr || undefined })),
    };
  }
}
