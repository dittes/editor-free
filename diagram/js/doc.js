// doc.js
// The document model. A DiagramDoc holds one diagram: a theme, an ordered list of nodes
// (bottom first) and connectors. Positions are in px on an endless canvas.
//   node  { id, shape, x, y, w, h, text, c (colour slot), look, group, … }
//         trees: the root has `tree`, members have `parent` (see tree.js)
//   edge  { id, a, b, route, start, end, text, … }   a and b are { id, p } or { x, y }
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.

import { normalize } from './tree.js';

let counter = 0;
export const uid = (p = 'n') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const emptyData = () => ({ theme: 'fresh', nodes: [], edges: [] });

export class DiagramDoc extends EventTarget {
  constructor(name, data) {
    super();
    this.id = uid('d');
    this.name = name;
    const d = structuredClone(data || emptyData());
    this.assets = d.assets || {};        // pictures, kept out of the undo snapshots
    this.data = { theme: d.theme || 'fresh', nodes: d.nodes || [], edges: d.edges || [] };
    this.attach();
    normalize(this.data);
    this.undoStack = [];
    this.redoStack = [];
    this.fileHandle = null;
    this.recentId = null;
    this.saved = this.snapshot();
  }

  attach() { Object.defineProperty(this.data, 'assets', { value: this.assets, enumerable: false, configurable: true }); }

  get nodes() { return this.data.nodes; }
  get edges() { return this.data.edges; }
  get(id) { return this.data.nodes.find(n => n.id === id) || this.data.edges.find(e => e.id === id) || null; }

  snapshot() { return JSON.stringify(this.data); }
  restore(snap) { this.data = JSON.parse(snap); this.attach(); }

  get dirty() { return this.saved !== (this.cached ??= this.snapshot()); }

  /** Run fn as one undoable step called `label`. */
  change(label, fn) {
    const before = this.snapshot();
    const res = fn(this.data);
    this.commitFrom(label, before);
    return res;
  }

  /** Record an edit that already happened (drags, typing), given the snapshot from before it. */
  commitFrom(label, before) {
    normalize(this.data);
    if (before !== this.snapshot()) {
      this.undoStack.push({ label, snap: before });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.emitChange({ label });
  }

  emitChange(detail = {}) { this.cached = undefined; this.dispatchEvent(new CustomEvent('change', { detail })); }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot() });
    this.restore(s.snap);
    this.emitChange({ undo: true });
    return s.label;
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }

  /** `snap` is the state that was written: edits made while the file was being saved stay unsaved. */
  markSaved(snap = this.snapshot()) {
    this.saved = snap;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  addAsset(src) {
    for (const [k, v] of Object.entries(this.assets)) if (v === src) return k;
    const id = uid('i');
    this.assets[id] = src;
    return id;
  }

  destroy() { this.undoStack = []; this.redoStack = []; }

  toJSON() {
    const used = {};
    for (const n of this.data.nodes) if (n.img && this.assets[n.img]) used[n.img] = this.assets[n.img];
    return { app: 'diagramstudio', version: 1, ...this.data, ...(Object.keys(used).length ? { assets: used } : {}) };
  }
}
