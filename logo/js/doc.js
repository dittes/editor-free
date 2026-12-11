// doc.js
// The document model. A LogoDoc holds one artboard and an ordered list of
// vector objects (bottom first). Every position and size is stored as a
// fraction (0–1) of the artboard, so zoom, export size and thumbnails all use
// the same numbers. Lengths such as stroke width, font size, radius and corner
// radius are fractions of the artboard width.
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.

let counter = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const DEFAULT_ARTBOARD = { width: 1000, height: 1000, bgType: 'transparent', bgColors: ['#ffffff', '#f1f5f9'], bgAngle: 90 };

export class LogoDoc extends EventTarget {
  constructor(name, data) {
    super();
    this.id = uid('d');
    this.name = name;
    this.artboard = { ...DEFAULT_ARTBOARD, ...(data?.artboard || {}) };
    this.artboard.bgColors = [...(this.artboard.bgColors || DEFAULT_ARTBOARD.bgColors)];
    this.objects = structuredClone(data?.objects || []);
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.savedVersion = 0;
    this.version = 0;
  }

  get W() { return this.artboard.width; }
  get H() { return this.artboard.height; }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() { return JSON.stringify({ artboard: this.artboard, objects: this.objects }); }

  restore(snap) {
    const s = JSON.parse(snap);
    this.artboard = s.artboard;
    this.objects = s.objects;
  }

  /** Run fn as one undoable step called `label`. */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    const res = fn();
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record an edit that already happened (drags, typing), given the snapshot from before it. */
  commitFrom(label, before, detail = {}) {
    if (before === this.snapshot()) { this.emitChange(detail); return; }
    this.undoStack.push({ label, snap: before });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    this.dirty = this.version !== this.savedVersion;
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
    this.undoStack.push({ label: step.label, snap: this.snapshot() });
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

  // ─── Finding objects ───────────────────────────────────────────────────────

  /** { obj, list, index, parent } for an id anywhere in the tree. */
  find(id, list = this.objects, parent = null) {
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.id === id) return { obj: o, list, index: i, parent };
      if (o.children) { const r = this.find(id, o.children, o); if (r) return r; }
    }
    return null;
  }

  get(id) { return this.find(id)?.obj || null; }

  /** Every object, depth first, children after their group. */
  all(list = this.objects, out = []) {
    for (const o of list) { out.push(o); if (o.children) this.all(o.children, out); }
    return out;
  }

  /** The top-level object that contains id (itself if it is top-level). */
  topLevelOf(id) {
    for (const o of this.objects) {
      if (o.id === id) return o;
      if (o.children && this.find(id, o.children)) return o;
    }
    return null;
  }

  destroy() { this.undoStack = []; this.redoStack = []; }

  toJSON() { return { app: 'logostudio', version: 1, name: this.name, artboard: this.artboard, objects: this.objects }; }
}
