// seven.js
// Archives that 7-Zip reads for us. The list comes first; files are unpacked when something needs them.

import { run, ArchiveError } from './codec.js';
import { askFor, makeLock } from './doc.js';

const KEEP = 512 << 20; // unpacked data that stays around for the next preview

/** Runs fn(password) and asks for the password as often as needed. */
async function withPassword(lock, needed, group, fn) {
  let retry = false, tried = null;
  for (;;) {
    if ((retry || (needed && lock.password === null)) && !(await askFor({ lock }, retry, tried, group))) throw new ArchiveError('cancelled');
    tried = lock.password;
    try { const r = await fn(lock.password); if (tried !== null) lock.verified = true; return r; } catch (e) { if (e.code !== 'password') throw e; retry = true; }
  }
}

export class SevenSource {
  /** files: the parts of one archive as Files, first part first. */
  constructor(files, lock = makeLock('aes')) { this.files = files.map(f => ({ name: f.name, blob: f })); this.lock = lock; this.cache = new Map(); this.bad = new Map(); this.turn = Promise.resolve(); this.items = null; }
  async list({ onProgress, group } = {}) {
    onProgress?.(0.1);
    const r = await withPassword(this.lock, false, group, password => run({ kind: 'seven', op: 'list', files: this.files, password }, { group }));
    this.hidden = this.lock.password !== null; // the names needed a password too
    this.items = r.items;
    return r;
  }
  /** Unpacks everything asked for in one go: in a solid archive each file needs the ones before it. */
  load(indexes, opts = {}) {
    const next = this.turn.then(async () => {
      const list = this.items.filter(i => indexes.has(i.index) && !this.cache.has(i.index) && !this.bad.has(i.index));
      if (!list.length) return;
      const wanted = list.map(({ index, path, size }) => ({ index, path, size })), all = wanted.length === this.items.filter(i => !i.dir).length;
      const r = await withPassword(this.lock, list.some(i => i.locked), opts.group, async password => {
        const r = await run({ kind: 'seven', op: 'extract', files: this.files, password, wanted, all }, opts);
        if (r.bad.some(b => b[1] === 'password')) throw new ArchiveError('password');
        return r;
      });
      for (const [i, blob] of r.blobs) this.cache.set(i, blob);
      for (const [i, code] of r.bad) this.bad.set(i, code);
    });
    this.turn = next.catch(() => {});
    return next;
  }
  async get(index, opts) {
    if (!this.cache.has(index)) await this.load(new Set([index]), opts);
    if (this.bad.has(index)) throw new ArchiveError(this.bad.get(index));
    return this.cache.get(index);
  }
  trim() { let n = 0; for (const b of this.cache.values()) n += b.size; if (n > KEEP) this.cache.clear(); }
}

/** Unpacks what a long job over many contents will need, one pass per archive. */
export async function prefetch(contents, { onProgress, group } = {}) {
  const by = new Map();
  for (const c of contents) if (c?.seven && !c.seven.source.cache.has(c.seven.index)) { const { source, index } = c.seven; if (!by.has(source)) by.set(source, new Set()); by.get(source).add(index); }
  let k = 0;
  for (const [source, set] of by) { await source.load(set, { group, onProgress: p => onProgress?.((k + p) / by.size) }); k++; }
  return by.size > 0;
}
export const pack7z = (data, opts) => run({ kind: 'seven', op: 'pack', ...data }, opts);
