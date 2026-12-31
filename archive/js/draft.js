// draft.js
// An archive with changes as plain data and Blobs, for the copy that survives a crash (shared/drafts.js).
// Every Blob is stored once, usually the opened archive itself; the entries only point into it.
// Passwords are never written down: files that already are encrypted ask for theirs again, and a
// password that was set but not saved yet has to be set again.

import { ArchiveDoc, Content, makeEntry, makeLock } from './doc.js';
import { SevenSource } from './seven.js';
import { ZipSource } from './ops.js';

const LARGEST = 400 * 1024 * 1024;
const keys = new WeakMap();
let n = 0;
const keyOf = blob => { if (!keys.has(blob)) keys.set(blob, `b${++n}`); return keys.get(blob); };
const DOC = ['format', 'comment', 'level', 'origin', 'hideNames', 'solid', 'packedSize', 'fileSize', 'cwd', 'recovered'];
const PART = ['header', 'method', 'crc', 'enc', 'flags', 'needed', 'csize', 'size'];

/** { data, blobs }, or null when the files are too large to be stored a second time. */
export function packDraft(doc) {
  const blobs = {}, put = blob => { if (!blob) return null; const k = keyOf(blob); blobs[k] = blob; return k; };
  const table = make => { const at = new Map(), list = []; return { list, of: x => { if (!x) return -1; if (!at.has(x)) { at.set(x, list.length); const i = list.push(null) - 1; list[i] = make(x); } return at.get(x); } }; };
  const locks = table(l => ({ type: l.type }));
  const sources = table(s => ({ zip: s instanceof ZipSource, files: s.files.map(f => ({ name: f.name, blob: put(f.blob) })), lock: locks.of(s.lock), items: s.items, hidden: !!s.hidden }));
  const contents = table(c => ({ ...Object.fromEntries(PART.map(k => [k, c[k]])), blob: put(c.blob), root: put(c.root), lock: locks.of(c.enc ? c.lock : null), seven: c.seven ? { source: sources.of(c.seven.source), index: c.seven.index } : null }));
  let reset = false;                      // a new password would be needed after restoring
  const entries = doc.entries.map(e => {
    const own = e.content?.enc ? e.content.lock : null;
    if (e.lock && e.lock !== own) reset = true;
    return { ...e, content: contents.of(e.content), lock: locks.of(own) };
  });
  if (doc.lock && !doc.entries.some(e => e.content?.enc && e.content.lock === doc.lock)) reset = true;
  let size = 0;
  for (const b of Object.values(blobs)) size += b.size;
  if (size > LARGEST) return null;
  return { data: { doc: Object.fromEntries(DOC.map(k => [k, doc[k]])), lock: reset ? -1 : locks.of(doc.lock), reset, entries, contents: contents.list, sources: sources.list, locks: locks.list }, blobs };
}

export function unpackDraft({ data, blobs, name }) {
  const locks = data.locks.map(l => makeLock(l.type)), blob = k => (k ? blobs[k] : null), lock = i => (i < 0 ? null : locks[i]);
  const sources = data.sources.map(s => {
    const files = s.files.map(f => new File([blob(f.blob)], f.name)), src = s.zip ? new ZipSource(files, lock(s.lock) || undefined) : new SevenSource(files, lock(s.lock) || undefined);
    return Object.assign(src, { items: s.items, hidden: s.hidden });
  });
  const contents = data.contents.map(c => new Content({ ...c, blob: blob(c.blob), root: blob(c.root), lock: lock(c.lock), seven: c.seven && { source: sources[c.seven.source], index: c.seven.index } }));
  const doc = new ArchiveDoc(name, { format: data.doc.format, entries: data.entries.map(e => makeEntry({ ...e, content: e.content < 0 ? null : contents[e.content], lock: lock(e.lock) })), comment: data.doc.comment, lock: lock(data.lock) });
  Object.assign(doc, data.doc, { saved: -1 });
  return doc;
}
