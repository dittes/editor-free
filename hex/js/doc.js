// doc.js
// The document model of Hex Studio: a piece table over the original file.
// The original bytes stay in their File/Blob and are read on demand in 64 KB
// pages; every edit adds small "patch" pieces (Uint8Array) on top. Undo/redo
// keeps snapshots of the (immutable) piece list, so even huge files undo
// instantly and nothing is copied.

export const PAGE = 64 * 1024;
const CACHE_PAGES = 768;                // ≈ 48 MB of cached file pages
const MERGE_LIMIT = 64 * 1024;          // patch pieces are merged up to this size

let counter = 0;
export const uid = (p = 'h') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

// ─── Page cache for Blob sources ──────────────────────────────────────────────

const blobIds = new WeakMap();
const cache = new Map();                // `${blobId}:${page}` → Uint8Array (insertion order = LRU)
const loading = new Map();
function blobId(b) { let id = blobIds.get(b); if (!id) { id = uid('b'); blobIds.set(b, id); } return id; }

function cachedPage(blob, page) {
  const key = `${blobId(blob)}:${page}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); }
  return hit;
}

function loadPage(blob, page) {
  const key = `${blobId(blob)}:${page}`;
  if (cache.has(key)) return Promise.resolve(cachedPage(blob, page));
  if (loading.has(key)) return loading.get(key);
  const p = blob.slice(page * PAGE, Math.min(blob.size, (page + 1) * PAGE)).arrayBuffer().then(buf => {
    const bytes = new Uint8Array(buf);
    cache.set(key, bytes);
    loading.delete(key);
    while (cache.size > CACHE_PAGES) cache.delete(cache.keys().next().value);
    return bytes;
  }, err => { loading.delete(key); throw err; });
  loading.set(key, p);
  return p;
}

export class PasswordNeeded extends Error {}

// ─── HexDoc ───────────────────────────────────────────────────────────────────

export class HexDoc extends EventTarget {
  /**
   * @param {string} name
   * @param {Blob} blob  original contents (a File or an in-memory Blob)
   */
  constructor(name, blob = new Blob([])) {
    super();
    this.id = uid('d');
    this.name = name;
    this.source = blob;
    this.pieces = blob.size ? [{ src: blob, o: 0, n: blob.size }] : [];
    this._starts = null;
    this.cursor = 0;                    // cursorOffset
    this.nibble = 0;                    // 0 = high nibble, 1 = low nibble
    this.sel = null;                    // { start, end } with end exclusive
    this.anchor = 0;
    this.pane = 'hex';                  // 'hex' | 'text'
    this.mode = 'overwrite';            // 'overwrite' | 'insert'
    this.bytesPerRow = 16;
    this.encoding = 'ascii';
    this.bookmarks = [];
    this.undoStack = [];
    this.redoStack = [];
    this.savedAt = 0;                   // undoStack length at last save
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
    this.searchHits = [];               // [{start, end}]
    this.diff = null;                   // { other: HexDoc, ranges: [{start,end}] }
  }

  get size() { let n = 0; for (const p of this.pieces) n += p.n; return n; }
  get byteLength() { return this.size; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get cursorOffset() { return this.cursor; }
  get nibbleIndex() { return this.nibble; }
  get selection() { return this.sel; }

  starts() {
    if (this._starts) return this._starts;
    const s = new Array(this.pieces.length + 1);
    let n = 0;
    for (let i = 0; i < this.pieces.length; i++) { s[i] = n; n += this.pieces[i].n; }
    s[this.pieces.length] = n;
    return (this._starts = s);
  }

  /** Index of the piece containing offset (binary search). */
  pieceAt(off) {
    const s = this.starts();
    let lo = 0, hi = this.pieces.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /** Byte ranges that differ from the file as opened (patch pieces). */
  get modifiedRanges() {
    const out = [];
    const s = this.starts();
    this.pieces.forEach((p, i) => {
      if (!(p.src instanceof Uint8Array)) return;
      const last = out[out.length - 1];
      if (last && last.end === s[i]) last.end = s[i] + p.n; else out.push({ start: s[i], end: s[i] + p.n });
    });
    return out;
  }

  // ─── Reading ────────────────────────────────────────────────────────────────

  /**
   * Synchronous read from what is already in memory. Bytes whose page has not
   * been loaded yet are reported in `missing` (and come back as 0).
   */
  peek(start, len) {
    const size = this.size;
    start = Math.max(0, Math.min(start, size));
    len = Math.max(0, Math.min(len, size - start));
    const out = new Uint8Array(len);
    const mod = new Uint8Array(len);
    let missing = false;
    if (!len) return { bytes: out, mod, missing };
    const s = this.starts();
    let i = this.pieceAt(start);
    let pos = start;
    const end = start + len;
    while (pos < end && i < this.pieces.length) {
      const p = this.pieces[i];
      const inPiece = pos - s[i];
      const take = Math.min(p.n - inPiece, end - pos);
      if (p.src instanceof Uint8Array) {
        out.set(p.src.subarray(p.o + inPiece, p.o + inPiece + take), pos - start);
        mod.fill(1, pos - start, pos - start + take);
      } else {
        let fo = p.o + inPiece, left = take, dst = pos - start;
        while (left > 0) {
          const pg = Math.floor(fo / PAGE), po = fo - pg * PAGE;
          const n = Math.min(left, PAGE - po);
          const data = cachedPage(p.src, pg);
          if (data) out.set(data.subarray(po, po + n), dst); else missing = true;
          fo += n; dst += n; left -= n;
        }
      }
      pos += take; i++;
    }
    return { bytes: out, mod, missing };
  }

  /** Make sure the file pages behind a range are in memory. */
  async ensure(start, len) {
    const end = Math.min(this.size, start + len);
    if (end <= start) return;
    const s = this.starts();
    const jobs = [];
    for (let i = this.pieceAt(start); i < this.pieces.length && s[i] < end; i++) {
      const p = this.pieces[i];
      if (p.src instanceof Uint8Array) continue;
      const a = p.o + Math.max(0, start - s[i]);
      const b = p.o + Math.min(p.n, end - s[i]);
      for (let pg = Math.floor(a / PAGE); pg * PAGE < b; pg++) if (!cachedPage(p.src, pg)) jobs.push(loadPage(p.src, pg));
    }
    await Promise.all(jobs);
  }

  async read(start, len) {
    await this.ensure(start, len);
    return this.peek(start, len).bytes;
  }

  /** The current contents as a Blob: original file slices plus patches, nothing copied. */
  toBlob(start = 0, end = this.size) {
    const parts = [];
    const s = this.starts();
    if (end <= start) return new Blob([]);
    for (let i = this.pieceAt(start); i < this.pieces.length && s[i] < end; i++) {
      const p = this.pieces[i];
      const a = Math.max(0, start - s[i]), b = Math.min(p.n, end - s[i]);
      if (b <= a) continue;
      parts.push(p.src instanceof Uint8Array ? p.src.subarray(p.o + a, p.o + b) : p.src.slice(p.o + a, p.o + b));
    }
    return new Blob(parts, { type: 'application/octet-stream' });
  }

  // ─── Editing primitives (call inside doc.change) ────────────────────────────

  /** Replace `del` bytes at `off` with `bytes`. The universal edit. */
  splice(off, del, bytes = new Uint8Array(0)) {
    const size = this.size;
    off = Math.max(0, Math.min(off, size));
    del = Math.max(0, Math.min(del, size - off));
    const s = this.starts();
    const out = [];
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i], a = s[i], b = s[i] + p.n;
      if (b <= off || a >= off + del) {
        if (a >= off + del && !out.inserted) { pushIns(); }
        out.push(p);
        continue;
      }
      if (a < off) out.push({ src: p.src, o: p.o, n: off - a });
      if (!out.inserted) pushIns();
      if (b > off + del) out.push({ src: p.src, o: p.o + (off + del - a), n: b - (off + del) });
    }
    if (!out.inserted) pushIns();
    function pushIns() {
      out.inserted = true;
      if (bytes.length) out.push({ src: bytes.slice(), o: 0, n: bytes.length });
    }
    this.pieces = normalize(out);
    this._starts = null;
    const delta = bytes.length - del;
    if (delta) {
      for (const bm of this.bookmarks) {
        if (bm.start >= off + del) { bm.start += delta; bm.end += delta; }
        else if (bm.end > off) bm.end = Math.max(bm.start + 1, Math.min(bm.end + delta, this.size));
      }
      this.bookmarks = this.bookmarks.filter(b => b.start < this.size || this.size === 0);
    }
    this.searchHits = [];
  }

  /** Pieces covering [a, b), sharing the underlying data. */
  piecesBetween(a, b) {
    const out = [];
    if (b <= a) return out;
    const s = this.starts();
    for (let i = this.pieceAt(a); i < this.pieces.length && s[i] < b; i++) {
      const p = this.pieces[i];
      const x = Math.max(0, a - s[i]), y = Math.min(p.n, b - s[i]);
      if (y > x) out.push({ src: p.src, o: p.o + x, n: y - x });
    }
    return out;
  }

  /** Replace `len` bytes at each of the (sorted, non-overlapping) offsets with `bytes`, in one pass. */
  replaceMany(offsets, len, bytes) {
    const out = [];
    const patch = bytes.length ? { src: bytes.slice(), o: 0, n: bytes.length } : null;
    let pos = 0;
    for (const o of offsets) {
      if (o < pos) continue;
      for (const p of this.piecesBetween(pos, o)) out.push(p);
      if (patch) out.push(patch);
      pos = o + len;
    }
    for (const p of this.piecesBetween(pos, this.size)) out.push(p);
    this.pieces = normalize(out);
    this._starts = null;
    this.searchHits = [];
  }

  overwrite(off, bytes) {
    const size = this.size;
    this.splice(off, Math.min(bytes.length, Math.max(0, size - off)), bytes);
  }
  insert(off, bytes) { this.splice(off, 0, bytes); }
  remove(off, len) { this.splice(off, len); }

  // ─── Undo / redo ────────────────────────────────────────────────────────────

  snapshot() {
    return { pieces: this.pieces.slice(), bookmarks: structuredClone(this.bookmarks), cursor: this.cursor, sel: this.sel && { ...this.sel } };
  }

  restore(s) {
    this.pieces = s.pieces.slice();
    this._starts = null;
    this.bookmarks = structuredClone(s.bookmarks);
    this.searchHits = [];
  }

  /**
   * Run fn as one undoable step. With `merge`, consecutive steps that share the
   * same key (for example typing) become one undo entry.
   */
  change(label, fn, { merge = null } = {}) {
    const before = this.snapshot();
    const last = this.undoStack[this.undoStack.length - 1];
    const res = fn();
    const mergeable = merge && last && last.merge === merge && Date.now() - last.time < 2000 && this.undoStack.length !== this.savedAt;
    if (mergeable) { last.time = Date.now(); last.after = this.snapshot(); }
    else {
      this.undoStack.push({ label, before, after: this.snapshot(), merge, time: Date.now() });
      if (this.undoStack.length > 500) { this.undoStack.shift(); this.savedAt--; }
    }
    this.redoStack = [];
    this.touch(label);
    return res;
  }

  commitFrom(label, before) {
    this.undoStack.push({ label, before, after: this.snapshot(), time: Date.now() });
    this.redoStack = [];
    this.touch(label);
  }

  undo() {
    const e = this.undoStack.pop();
    if (!e) return null;
    e.after = this.snapshot();
    this.restore(e.before);
    this.redoStack.push(e);
    this.setCursor(e.before.cursor, e.before.sel);
    this.touch(e.label, 'undo');
    return e.label;
  }

  redo() {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.restore(e.after);
    this.undoStack.push(e);
    this.setCursor(e.after.cursor, e.after.sel);
    this.touch(e.label, 'redo');
    return e.label;
  }

  get undoLabel() { return this.undoStack[this.undoStack.length - 1]?.label; }
  get redoLabel() { return this.redoStack[this.redoStack.length - 1]?.label; }

  touch(label, reason = 'edit') {
    this.dirty = this.undoStack.length !== this.savedAt;
    this.dispatchEvent(new CustomEvent('change', { detail: { label, reason } }));
  }

  markSaved() {
    this.savedAt = this.undoStack.length;
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  /** After saving over the source file: read from the new file and start a fresh history. */
  rebase(blob) {
    this.source = blob;
    this.pieces = blob.size ? [{ src: blob, o: 0, n: blob.size }] : [];
    this._starts = null;
    this.undoStack = []; this.redoStack = []; this.savedAt = 0;
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('change', { detail: { label: 'Saved', reason: 'rebase' } }));
  }

  // ─── Cursor & selection ─────────────────────────────────────────────────────

  setCursor(off, sel = null, nibble = 0) {
    this.cursor = Math.max(0, Math.min(off, this.size));
    this.nibble = nibble;
    this.sel = sel && sel.end > sel.start ? { start: Math.max(0, sel.start), end: Math.min(sel.end, this.size) } : null;
    if (!this.sel) this.anchor = this.cursor;
  }

  /** Selected range, or the single byte under the cursor. */
  range() {
    if (this.sel) return { ...this.sel };
    return { start: this.cursor, end: Math.min(this.size, this.cursor + 1) };
  }

  destroy() { this.pieces = []; this.undoStack = []; this.redoStack = []; }
}

/** Merge neighbouring pieces from the same source, and small patch pieces. */
function normalize(list) {
  const out = [];
  for (const p of list) {
    if (!p.n) continue;
    const last = out[out.length - 1];
    if (last && last.src === p.src && last.o + last.n === p.o) { out[out.length - 1] = { src: last.src, o: last.o, n: last.n + p.n }; continue; }
    if (last && last.src instanceof Uint8Array && p.src instanceof Uint8Array && last.n + p.n <= MERGE_LIMIT) {
      const buf = new Uint8Array(last.n + p.n);
      buf.set(last.src.subarray(last.o, last.o + last.n));
      buf.set(p.src.subarray(p.o, p.o + p.n), last.n);
      out[out.length - 1] = { src: buf, o: 0, n: buf.length };
      continue;
    }
    out.push(p);
  }
  return out;
}

/** Files up to this size are copied into an in-memory Blob, so saving over the original never invalidates them. */
export const MEMORY_COPY_LIMIT = 96 * 1024 * 1024;
