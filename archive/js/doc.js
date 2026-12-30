// doc.js
// An open archive. Entries never change: an edit replaces them in a new list, so a
// snapshot for undo costs nothing. File data sits in Content objects that point into the
// source file until something needs the bytes.

import { dataStart } from './zip.js';
import { run, ArchiveError } from './codec.js';

let seq = 0;
export const uid = (p = 'e') => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`;

/** A password protection. `password` stays null until the user types it. */
export const makeLock = (type, password = null) => ({ type, password });
export const sameLock = (a, b) => a === b || (!!a && !!b && a.type === b.type && a.password !== null && a.password === b.password);

/** Asks the user for the password of a content; set by the app. Returns false when cancelled. */
let askPassword = async () => false;
export const askFor = (...a) => askPassword(...a);
export const onLocked = fn => { askPassword = fn; };

export class Content {
  /** blob: the data itself, or with `header` the archive that holds it. method null means plain, not yet packed. */
  constructor({ blob, header = -1, csize = null, size = null, method = null, crc = null, enc = null, lock = null, flags = 0, needed = 0, root = null, seven = null }) {
    Object.assign(this, { blob, header, method, crc, enc, lock, flags, needed, root, seven });
    this.csize = csize ?? blob?.size ?? 0;
    this.size = size ?? (method === null && blob ? blob.size : 0);
  }
  static plain(blob) { return new Content({ blob }); }

  // seven: { source, index } when 7-Zip has to unpack it. method is a number in a ZIP, the name of the method elsewhere.
  get packed() { return this.method !== null; }
  /** Can be copied into a ZIP as it is. */
  get zipped() { return typeof this.method === 'number'; }
  get locked() { return !!this.enc && this.lock?.password == null; }
  get readable() { return this.enc?.type !== 'other' && (!!this.seven || !this.method || this.method === 8); }

  /** The bytes as they are stored in the archive. */
  async raw() {
    if (this.header < 0) return this.blob;
    const start = await dataStart(this.blob, this.header);
    if (start + this.csize > this.blob.size) throw new ArchiveError('data');
    return this.blob.slice(start, start + this.csize);
  }
  async source() {
    if (this.enc?.type === 'other') throw new ArchiveError('method');
    return { blob: await this.raw(), method: this.method, size: this.size, crc: this.crc, enc: this.enc && { ...this.enc, password: this.lock.password } };
  }
  /** Runs a codec job on this content and asks for the password as often as needed. */
  async job(op, out, opts) {
    if (this.seven) { const blob = await this.data(opts); return op === 'test' ? { size: blob.size } : run({ op, src: { blob, method: null, size: blob.size, crc: null, enc: null }, out }, opts); }
    let retry = false, tried = null;
    for (;;) {
      if (this.enc && this.enc.type !== 'other' && (retry || this.lock.password === null) && !(await askPassword(this, retry, tried, opts?.group))) throw new ArchiveError('cancelled');
      tried = this.lock?.password ?? null;
      try { const r = await run({ op, src: await this.source(), out }, opts); if (this.enc) this.lock.verified = true; return r; } catch (e) { if (e.code !== 'password' || opts?.quiet) throw e; retry = true; }
    }
  }
  /** The unpacked data as a Blob. */
  async data(opts) {
    if (this.seven) { const blob = await this.seven.source.get(this.seven.index, opts); this.size = blob.size; return blob; }
    if (this.method === null) return this.blob;
    if (this.method === 0 && !this.enc) return this.raw();
    return (await this.job('convert', null, opts)).blob;
  }
  async test(opts) { if (this.method === null) return null; return this.job('test', null, opts); }
}

const norm = p => p.split('/').filter(Boolean).join('/');
export const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
export const dirOf = p => p.slice(0, Math.max(0, p.lastIndexOf('/')));
export const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name);
export const extOf = p => { const n = baseOf(p), i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
export const isLink = e => (e.attr >>> 28) === 0xA;

export function makeEntry(props) {
  return Object.freeze({ id: uid(), dir: false, content: null, mtime: Date.now(), host: 3, comment: '', lock: null, rawName: null, ...props, attr: props.attr ?? ((props.dir ? 0o40755 : 0o100644) << 16 | (props.dir ? 0x10 : 0)) >>> 0 });
}

export class ArchiveDoc extends EventTarget {
  constructor(name, { format = 'zip', entries = [], comment = '', lock = null } = {}) {
    super();
    Object.assign(this, { id: uid('d'), name, format, entries, comment, lock });
    this.fileHandle = null; this.fileSize = 0; this.parent = null; this.level = 6;
    this.origin = null; this.hideNames = false; // origin: the format it was opened from, when saving makes another one
    this.past = []; this.future = []; this.version = 0; this.saved = 0; this.stamp = 0;
    this.cwd = '';
  }
  get dirty() { return this.stamp !== this.saved; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  get isZip() { return this.format === 'zip'; }
  get canLock() { return this.format === 'zip' || this.format === '7z'; }

  // ─── Changes ───────────────────────────────────────────────────────────────

  snap() { return { entries: this.entries, comment: this.comment, lock: this.lock, stamp: this.stamp }; }
  change(label, fn) {
    const before = this.snap(), out = fn(this);
    if (before.entries === this.entries && before.comment === this.comment && before.lock === this.lock) return out;
    this.past.push({ ...before, label });
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.stamp = ++seq;
    this.touch();
    return out;
  }
  move(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ ...this.snap(), label: s.label });
    Object.assign(this, { entries: s.entries, comment: s.comment, lock: s.lock, stamp: s.stamp });
    this.touch();
    return s.label;
  }
  undo() { return this.move(this.past, this.future); }
  redo() { return this.move(this.future, this.past); }
  touch() { this.version++; this.tree = null; this.ids = null; this.dispatchEvent(new CustomEvent('change')); }
  markSaved() { this.saved = this.stamp; this.dispatchEvent(new CustomEvent('saved')); }

  // ─── Folder tree ───────────────────────────────────────────────────────────

  /** Node: { name, path, dir, entry, kids: Map, count, size, csize, mtime } */
  get root() {
    if (this.tree) return this.tree;
    const root = { name: '', path: '', dir: true, entry: null, kids: new Map(), up: null }, dirs = new Map([['', root]]);
    const dirNode = path => {
      const known = dirs.get(path);
      if (known) return known;
      const up = dirNode(dirOf(path)), n = { name: baseOf(path), path, dir: true, entry: null, kids: new Map(), up };
      up.kids.set(`${n.name}/`, n); dirs.set(path, n);
      return n;
    };
    for (const e of this.entries) {
      if (e.dir) { const n = dirNode(e.path); n.entry ||= e; continue; }
      const up = dirNode(dirOf(e.path)), name = baseOf(e.path);
      let key = name;
      while (up.kids.has(key)) key += '\0'; // the same name twice is allowed in a ZIP
      up.kids.set(key, { name, path: e.path, dir: false, entry: e, up });
    }
    const sum = n => {
      n.count = 0; n.size = 0; n.csize = 0; n.mtime = n.entry?.mtime || 0; n.locked = false;
      for (const k of n.kids.values()) {
        if (k.dir) sum(k); else Object.assign(k, { count: 1, size: k.entry.content.size, csize: k.entry.content.csize, mtime: k.entry.mtime, locked: !!k.entry.lock });
        n.count += k.count; n.size += k.size; n.csize += k.csize; n.locked ||= k.locked;
        if (!n.entry && k.mtime > n.mtime) n.mtime = k.mtime;
      }
    };
    sum(root);
    this.dirs = dirs;
    return (this.tree = root);
  }
  folder(path) { void this.root; return this.dirs.get(path) || null; }
  byId(id) { this.ids ||= new Map(this.entries.map(e => [e.id, e])); return this.ids.get(id) || null; }
  /** Everything inside a folder, and the folder's own entry. */
  inside(path) { const p = `${path}/`; return this.entries.filter(e => e.path.startsWith(p) || (e.dir && e.path === path)); }
  has(path) { return this.entries.some(e => e.path === path || e.path.startsWith(`${path}/`)); }

  // ─── Edits (call inside change) ────────────────────────────────────────────

  /** Keeps folders that would vanish because their last file left. */
  keepFolders(paths) {
    const add = [];
    for (const p of new Set(paths)) if (p && !this.has(p) && !add.some(e => e.path === p)) add.push(makeEntry({ path: p, dir: true }));
    if (add.length) this.entries = [...this.entries, ...add];
  }
  add(entries) { this.entries = [...this.entries, ...entries]; }
  replace(entry, props) {
    const next = Object.freeze({ ...entry, ...props });
    this.entries = this.entries.map(e => (e.id === entry.id ? next : e));
    return next;
  }
  /** `folders`: paths that go as a whole. Any other folder stays, even when it is empty now. */
  remove(ids, folders = []) {
    const gone = this.entries.filter(e => ids.has(e.id)), dirs = [...folders, ...gone.filter(e => e.dir).map(e => e.path)];
    this.entries = this.entries.filter(e => !ids.has(e.id));
    this.keepFolders([...gone.map(e => dirOf(e.path)), ...dirs.map(dirOf)].filter(d => !dirs.some(p => d === p || d.startsWith(`${p}/`))));
  }
  /** Moves whole subtrees or single files: [{ id } or { dir }] with a function from old to new path. */
  repath(ids, fn) {
    const left = [];
    this.entries = this.entries.map(e => {
      if (!ids.has(e.id)) return e;
      const path = norm(fn(e.path));
      if (path === e.path) return e;
      if (!e.dir) left.push(dirOf(e.path));
      return Object.freeze({ ...e, path, rawName: null });
    });
    return left;
  }

  /** A name that is free in a folder: "photo.jpg" becomes "photo (2).jpg". */
  freePath(path, taken = null) {
    const used = p => (taken ? taken.has(p) : this.has(p));
    if (!used(path)) return path;
    const dir = dirOf(path), name = baseOf(path), i = name.lastIndexOf('.'), stem = i > 0 ? name.slice(0, i) : name, ext = i > 0 ? name.slice(i) : '';
    for (let n = 2; ; n++) { const p = joinPath(dir, `${stem} (${n})${ext}`); if (!used(p)) return p; }
  }
}
