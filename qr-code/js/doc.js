// doc.js
// The document model. A QrDoc is one QR code: what it encodes (payloadType + fields),
// how it is encoded (ecc) and how it looks (style, logo, frame).
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.

import { DEFAULTS, prefs } from './store.js';
import { t, LANG } from './i18n.js';
import { EMPTY as EMPTY_PAYMENT, homeSystem } from './payment.js';

let counter = 0;
export const uid = (p = 'q') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const PAYLOAD_TYPES = ['url', 'wifi', 'vcard', 'pay', 'whatsapp', 'email', 'sms', 'phone', 'geo', 'event', 'text'];

/** Empty fields for each payload type. */
export const EMPTY_FIELDS = {
  url: { url: '' },
  wifi: { ssid: '', password: '', encryption: 'WPA', hidden: false },
  vcard: { firstName: '', lastName: '', org: '', title: '', phone: '', email: '', url: '', address: '' },
  email: { to: '', subject: '', body: '' },
  pay: { ...EMPTY_PAYMENT, system: homeSystem(LANG) },
  whatsapp: { phone: '', message: '' },
  sms: { phone: '', message: '' },
  phone: { phone: '' },
  geo: { lat: '', lng: '', label: '' },
  event: { title: '', start: '', end: '', allDay: false, location: '', description: '' },
  text: { text: '' },
};

const clone = o => structuredClone(o);
const merge = (base, over) => {
  const out = clone(base);
  for (const [k, v] of Object.entries(over || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v;
  return out;
};

/** The starting look of new codes: the built-in defaults, or the user's saved default style. */
export function startingLook() {
  const saved = prefs('defaults') || {};
  return { ecc: saved.ecc || DEFAULTS.ecc, style: merge(DEFAULTS.style, saved.style), logo: clone(DEFAULTS.logo), frame: merge({ ...DEFAULTS.frame, labelText: t(DEFAULTS.frame.labelText) }, saved.frame) };
}

export class QrDoc extends EventTarget {
  constructor(name, data = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    const look = startingLook();
    this.payloadType = PAYLOAD_TYPES.includes(data.payloadType) ? data.payloadType : 'url';
    this.fields = { ...EMPTY_FIELDS[this.payloadType], ...(data.fields || {}) };
    this.stash = clone(data.stash || {});   // fields of the other types, so switching back keeps them
    this.ecc = ['L', 'M', 'Q', 'H'].includes(data.ecc) ? data.ecc : look.ecc;
    this.style = merge(look.style, data.style);
    this.logo = merge(look.logo, data.logo);
    this.frame = merge(look.frame, data.frame);
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.version = 0;
    this.savedSnap = this.snapshot(); // dirty = differs from the last saved content, not from an undo depth
  }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  data() { return { payloadType: this.payloadType, fields: this.fields, stash: this.stash, ecc: this.ecc, style: this.style, logo: this.logo, frame: this.frame }; }
  snapshot() { return JSON.stringify(this.data()); }

  restore(snap) {
    const s = JSON.parse(snap);
    for (const k of ['payloadType', 'fields', 'stash', 'ecc', 'style', 'logo', 'frame']) this[k] = s[k];
  }

  /**
   * Run fn as one undoable step called `label`.
   * With { merge: true }, quick repeats of the same label (typing, dragging a slider) form one step.
   */
  change(label, fn, { merge = false, ...detail } = {}) {
    const before = this.snapshot();
    const res = fn(this);
    const last = this.undoStack.at(-1);
    if (merge && last && last.label === label && !this.redoStack.length && Date.now() - last.time < 1500) {
      if (before !== this.snapshot()) { last.time = Date.now(); this.version++; this.dirty = this.snapshot() !== this.savedSnap; }
      this.emitChange({ label, ...detail });
      return res;
    }
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record an edit that already happened, given the snapshot from before it. */
  commitFrom(label, before, detail = {}) {
    if (before === this.snapshot()) { this.emitChange(detail); return; }
    this.undoStack.push({ label, snap: before, time: Date.now() });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    this.dirty = this.snapshot() !== this.savedSnap;
    this.emitChange({ label, ...detail });
  }

  /** Switch the payload type, keeping what was typed for the old one. */
  setType(type) {
    if (type === this.payloadType || !PAYLOAD_TYPES.includes(type)) return;
    this.stash[this.payloadType] = this.fields;
    this.fields = { ...EMPTY_FIELDS[type], ...(this.stash[type] || {}) };
    delete this.stash[type];
    this.payloadType = type;
  }

  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version--;
    this.dirty = this.snapshot() !== this.savedSnap;
    this.emitChange({ undo: true });
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot(), time: 0 });
    this.restore(step.snap);
    this.version++;
    this.dirty = this.snapshot() !== this.savedSnap;
    this.emitChange({ redo: true });
    return step.label;
  }

  markSaved() {
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  destroy() { this.undoStack = []; this.redoStack = []; }

  toJSON() { return { app: 'qrstudio', version: 1, name: this.name, ...this.data() }; }
}
