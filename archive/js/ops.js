// ops.js
// What the app does with archives: open, pack, add, extract, check, split. No interface here.

import { readZip, buildZip, decodeName, bytes, METHODS } from './zip.js';
import { readTar, buildTar, isTar } from './tar.js';
import { run, pool, ArchiveError } from './codec.js';
import { ArchiveDoc, Content, makeEntry, makeLock, sameLock, uid, baseOf, dirOf, joinPath, extOf, isLink } from './doc.js';
import { isPacked } from './types.js';
import { SevenSource, prefetch, pack7z } from './seven.js';

export { METHODS };

// ─── Opening ──────────────────────────────────────────────────────────────────

const cleanPath = p => p.split('/').filter(s => s && s !== '.').join('/');
const starts = (b, sig) => sig.every((x, i) => b[i] === x);
// What 7-Zip reads: by the first bytes, or by the name for formats without a mark at the start.
const SEVEN = [[0x52, 0x61, 0x72, 0x21], [0x37, 0x7a, 0xbc, 0xaf], [0x42, 0x5a, 0x68], [0xfd, 0x37, 0x7a, 0x58], [0x28, 0xb5, 0x2f, 0xfd], [0x4d, 0x53, 0x43, 0x46], [0x1f, 0x9d], [0x78, 0x61, 0x72, 0x21], [0x4d, 0x53, 0x57, 0x49, 0x4d]];
const ORIGIN = { Rar: 'RAR', Rar5: 'RAR', Iso: 'ISO', Udf: 'ISO', Cab: 'CAB', Lzh: 'LZH', Dmg: 'DMG', Compound: 'MSI', Cpio: 'CPIO', Ar: 'DEB', Rpm: 'RPM' };
const STREAMS = { xz: 'XZ', bzip2: 'BZIP2', zstd: 'Zstandard', lzma: 'LZMA', lzma86: 'LZMA', Z: 'Z' };
// Formats 7-Zip would take apart although nobody means them as an archive.
const NOT_ARCHIVES = new Set(['ELF', 'MachO', 'Mub', 'FLV', 'SWF', 'SWFc', 'MBR', 'GPT', 'TE', 'IHex', 'COFF', 'Base64', 'Hash', 'Split', 'AVB', 'LP', 'UEFIc', 'UEFIf']);

/** One archive can be cut into several files: name.part1.rar, name.rar + name.r00, name.7z.001, name.zip + name.z01. */
function volume(name) {
  let m;
  if ((m = /^(.*)\.part(\d+)\.rar$/i.exec(name))) return { key: `${m[1]}/rar`, no: +m[2], first: +m[2] === 1 };
  if ((m = /^(.*)\.(?:rar|r(\d\d))$/i.exec(name))) return { key: `${m[1]}/r`, no: m[2] ? +m[2] + 1 : 0, first: !m[2], alone: !m[2] };
  if ((m = /^(.*)\.(?:zip|z(\d\d))$/i.exec(name))) return { key: `${m[1]}/z`, no: m[2] ? +m[2] : 0, first: !m[2], alone: !m[2] };
  if ((m = /^(.*)\.(\d{3})$/.exec(name))) return { key: `${m[1]}/n`, no: +m[2], first: +m[2] === 1 };
  return null;
}
/** Puts the parts of cut archives together: [[file], [part1, part2, …]]. */
export function groupVolumes(files) {
  const groups = new Map(), out = [];
  for (const file of files) {
    const v = volume(file.name), key = v && v.key.toLowerCase();
    if (!v) { out.push([file]); continue; }
    if (!groups.has(key)) { groups.set(key, []); out.push(groups.get(key)); }
    groups.get(key).push(Object.assign(file, { no: v.no }));
  }
  return out.map(g => g.sort((a, b) => a.no - b.no));
}

/** Reads a file into an ArchiveDoc. `parts`: all files of a cut archive. Throws ArchiveError: format, split, data, read, cancelled. */
export async function openArchive(file, onProgress, { parts = [file], group } = {}) {
  if (!file.size) throw new ArchiveError('format');
  const head = await bytes(file, 0, 8), part = volume(file.name);
  if (parts.length > 1 || (part && !part.first) || SEVEN.some(x => starts(head, x))) return openSeven(parts, { onProgress, group });
  if (head[0] === 0x1f && head[1] === 0x8b) return openGzip(file, onProgress);
  if (!starts(head, [0x50, 0x4b, 3, 4]) && await isTar(file)) return new ArchiveDoc(file.name, { format: 'tar', entries: tarEntries(await readTar(file, onProgress), file) });
  let zip;
  try { zip = await readZip(file, onProgress); } catch (err) {
    if (err.code !== 'format') throw err;
    return openSeven(parts, { onProgress, group }); // ISO, LZH, CPIO, DEB, self-extracting RAR and 7z …
  }
  const locks = {}, odd = zip.entries.some(e => e.method && e.method !== 8 && METHODS[e.method]) ? {} : null;
  const entries = zip.entries.map((e, index) => {
    let lock = null;
    if (e.enc) lock = locks[e.enc.type] ||= makeLock(e.enc.type);
    const known = e.flags & 0x800 ? 'utf-8' : null, raw = e.unicodeName || e.name, name = nameOf(raw, e.unicodeName ? 'utf-8' : known || 'auto', e.host);
    const dir = /\/$/.test(name) || (e.host === 0 && (e.attr & 0x10) > 0 && !e.size), path = cleanPath(name) || '_';
    // Deflate64 (Windows, above 2 GB), LZMA, Zstandard and others: 7-Zip unpacks them, the ZIP itself stays as it is.
    const seven = odd && !dir && e.method && e.method !== 8 && METHODS[e.method] && !zip.recovered && e.enc?.type !== 'other' ? { source: odd[e.enc?.type || ''] ||= new ZipSource([file], lock || undefined), index } : null;
    const content = dir ? null : new Content({ blob: file, header: e.header, csize: e.csize, size: e.size, method: e.method, crc: e.crc, enc: e.enc, lock, flags: e.flags, needed: e.needed, root: file, seven });
    return makeEntry({ path, dir, content, mtime: e.mtime, attr: e.attr, host: e.host, lock: dir ? null : lock, comment: decodeName(e.comment), rawName: known || e.unicodeName || e.name.every(b => b < 128) ? null : e.name });
  });
  const doc = new ArchiveDoc(file.name, { entries, comment: decodeName(zip.comment).replace(/\r\n?/g, '\n'), lock: locks.aes || locks.zc || null });
  doc.recovered = zip.recovered;
  return doc;
}
/** A ZIP that is listed by 7-Zip only when one of its unusual files is needed. */
export class ZipSource extends SevenSource {
  async load(indexes, opts) { if (!this.items) await this.list(opts); return super.load(indexes, opts); }
}

async function openSeven(files, { onProgress, group } = {}) {
  const source = new SevenSource(files), [file] = files, step = p => onProgress?.(p);
  let list;
  try { list = await source.list({ onProgress: step, group }); } catch (err) { if (err.code === 'format' && volume(file.name)?.first === false) err.code = 'split'; throw err; }
  const { info, items, missing } = list, type = info.Type || '';
  if (missing || (files.length === 1 && volume(file.name)?.first === false)) throw new ArchiveError('split');
  if (NOT_ARCHIVES.has(type)) throw new ArchiveError(volume(file.name) ? 'split' : 'format');
  if (type in STREAMS) return openStream(source, ORIGIN[info.types[0]] || STREAMS[type], file, step, group);
  const at = new Map(items.map(i => [i.path, i])), made = new Map();
  const content = i => {
    if (made.has(i)) return made.get(i);
    const from = i.copyOf && at.get(i.copyOf);
    let c;
    if (from && from !== i && !from.copyOf) c = content(from);
    else if (i.target) c = Content.plain(new Blob([i.target]));
    else c = new Content({ blob: null, size: i.size ?? 0, csize: i.csize ?? 0, method: i.method || type, crc: i.crc, enc: i.locked ? { type: 'seven' } : null, lock: i.locked ? source.lock : null, root: file, seven: { source, index: i.index } });
    made.set(i, c);
    return c;
  };
  const entries = items.map(i => {
    const path = cleanPath((i.path ?? file.name.replace(/\.[^.]+$/, '')).replace(/\\/g, '/')) || '_', bits = i.mode ?? (i.dir ? 0o755 : 0o644);
    return makeEntry({ path, dir: i.dir, content: i.dir ? null : content(i), mtime: i.mtime, lock: i.locked && !i.dir ? source.lock : null, attr: ((i.link ? 0o120000 : i.dir ? 0o40000 : 0o100000) | bits) * 65536 + (i.dir ? 0x10 : 0) });
  });
  const seven = type === '7z', doc = new ArchiveDoc(file.name, { format: seven ? '7z' : 'zip', entries, comment: /^Rar/.test(type) && info.Comment || '', lock: items.some(i => i.locked) ? source.lock : null });
  doc.origin = seven && files.length === 1 ? null : ORIGIN[type] || (seven ? '7z' : type.toUpperCase());
  doc.solid = info.Solid === '+'; doc.hideNames = source.hidden; doc.packedSize = files.reduce((s, f) => s + f.size, 0);
  return doc;
}

/** One packed file, such as notes.txt.xz, or a whole TAR inside, such as data.tar.bz2. */
async function openStream(source, kind, file, onProgress, group) {
  const blob = await source.get(source.items[0].index, { onProgress, group }), bare = file.name.replace(/\.(xz|bz2|bzip2|zst|zstd|lzma|z)$/i, '').replace(/\.(txz|tbz2?|tzst|tlz|taz)$/i, '.tar');
  const doc = await isTar(blob) ? new ArchiveDoc(file.name, { format: 'tgz', entries: tarEntries(await readTar(blob), null) })
    : new ArchiveDoc(file.name, { entries: [makeEntry({ path: baseOf(cleanPath(bare)) || 'file', content: Content.plain(blob), mtime: file.lastModified })] });
  doc.origin = Object.values(ORIGIN).includes(kind) ? kind : doc.format === 'tgz' ? `TAR.${{ BZIP2: 'BZ2', Zstandard: 'ZST' }[kind] || kind}` : kind;
  return doc;
}
const nameOf = (raw, encoding, host) => { const s = decodeName(raw, encoding); return s.includes('/') || ![0, 10, 11, 14].includes(host) ? s : s.replace(/\\/g, '/'); };

const tarEntries = (list, root) => list.map(e => makeEntry({
  path: cleanPath(e.path), dir: e.dir, mtime: e.mtime, content: e.dir ? null : new Content({ blob: e.blob, root }),
  attr: ((e.link !== null ? 0o120000 : e.dir ? 0o40000 : 0o100000) | e.mode) * 65536 + (e.dir ? 0x10 : 0),
})).filter(e => e.path);

async function openGzip(file, onProgress) {
  const { blob } = await run({ op: 'gunzip', blob: file }, { onProgress });
  if (await isTar(blob)) return new ArchiveDoc(file.name, { format: 'tgz', entries: tarEntries(await readTar(blob), null) });
  const h = await bytes(file, 0, 1024), v = new DataView(h.buffer);
  let name = '';
  if (h[3] & 8) { const o = 10 + (h[3] & 4 ? 2 + v.getUint16(10, true) : 0), end = h.indexOf(0, o); if (end > o) name = decodeName(h.slice(o, end)); }
  name = baseOf(cleanPath(name.replace(/\\/g, '/'))) || file.name.replace(/\.(gz|gzip)$/i, '') || 'file';
  const doc = new ArchiveDoc(file.name, { entries: [makeEntry({ path: name, content: Content.plain(blob), mtime: v.getUint32(4, true) * 1000 || file.lastModified })] });
  doc.origin = 'GZ';
  return doc;
}

/** Names that were stored without saying in which alphabet; the user can pick another one. */
export const ENCODINGS = [['auto', 'Automatic'], ['cp437', 'DOS, US (437)'], ['cp850', 'DOS, Western Europe (850)'], ['cp852', 'DOS, Central Europe (852)'], ['windows-1252', 'Windows, Western Europe (1252)'], ['windows-1250', 'Windows, Central Europe (1250)'], ['ibm866', 'DOS, Cyrillic (866)'], ['windows-1251', 'Windows, Cyrillic (1251)'], ['windows-1253', 'Windows, Greek (1253)'], ['windows-1254', 'Windows, Turkish (1254)'], ['shift_jis', 'Japanese (Shift JIS)'], ['gb18030', 'Chinese, simplified (GB18030)'], ['big5', 'Chinese, traditional (Big5)'], ['euc-kr', 'Korean (EUC-KR)']];
export const renamed = (entries, encoding) => entries.map(e => (e.rawName ? Object.freeze({ ...e, path: cleanPath(nameOf(e.rawName, encoding, e.host)) || '_' }) : e));

// ─── Packing ──────────────────────────────────────────────────────────────────

const modeOf = e => (e.attr >>> 16) & 0o7777;
/** Runs `fn` for every file and reports progress weighted by size. */
async function eachFile(entries, fn, { onProgress, group, unpack = true } = {}) {
  const cost = e => (e.content?.size || 0) + 2000, total = entries.reduce((s, e) => s + cost(e), 0) || 1, parts = new Map();
  let done = 0, from = 0;
  if (unpack && await prefetch(entries.map(e => e.content), { group, onProgress: p => onProgress?.(p * 0.7) })) from = 0.7;
  const report = () => onProgress?.(from + (1 - from) * (done + [...parts.values()].reduce((a, b) => a + b, 0)) / total);
  await pool(entries, async (e, i) => {
    try { await fn(e, i, p => { parts.set(i, p * cost(e) * 0.98); report(); }); } catch (err) {
      if (err instanceof ArchiveError) { err.path ||= e.path; throw err; }
      throw Object.assign(new ArchiveError('data', e.path), { cause: err });
    }
    parts.delete(i); done += cost(e); report();
  });
  for (const s of new Set(entries.map(e => e.content?.seven?.source))) s?.trim();
}

/**
 * Builds the archive file.
 * lock: undefined keeps each file as it is, null removes passwords, a lock protects everything.
 * Returns { blob, packs, starts }; packs[i] describes how files[i] was written.
 */
export async function pack(entries, { format = 'zip', level = 6, lock, recompress = false, comment = '', name = '', hideNames = false, onProgress, group } = {}) {
  // EPUB and OpenDocument need this entry first.
  const files = [...entries].sort((a, b) => (b.path === 'mimetype') - (a.path === 'mimetype')), packs = [];
  if (format !== 'zip') {
    await eachFile(files, async (e, i, progress) => {
      if (e.dir) return;
      const blob = await e.content.data({ onProgress: progress, group });
      packs[i] = { blob, link: isLink(e) ? await blob.text() : null };
    }, { onProgress: format === '7z' ? p => onProgress?.(p * 0.4) : onProgress, group });
    if (format === '7z') return { files, packs, starts: [], blob: await seal(files, packs, { level, lock, hideNames, onProgress: p => onProgress?.(0.4 + p * 0.6), group }) };
    const { blob, starts: at } = buildTar(files.map((e, i) => ({ path: e.path, dir: e.dir, mtime: e.mtime, mode: modeOf(e), ...packs[i] })));
    return { files, packs, starts: at, blob: format === 'tgz' ? new Blob([(await run({ op: 'gzip', blob, level, name: name.replace(/\.(tgz|tar\.gz)$/i, '.tar') }, { group })).blob], { type: 'application/gzip' }) : blob };
  }
  // A new file in a protected archive needs the password even if nothing else does.
  for (const e of files) {
    const target = lock === undefined ? e.lock : lock;
    if (!e.content || !target || target.password !== null || (e.content.enc && sameLock(e.content.lock, target))) continue;
    const held = files.find(x => x.content?.enc && x.content.lock === target);
    if (!held) throw new ArchiveError('password', e.path);
    await held.content.test({ group });
  }
  await eachFile(files, async (e, i, progress) => {
    const c = e.content;
    if (!c) return;
    const target = lock === undefined ? e.lock : lock, same = c.enc ? sameLock(c.lock, target) : !target;
    if (c.zipped && same && (!recompress || !c.readable)) { packs[i] = { blob: await c.raw(), method: c.method, size: c.size, crc: c.crc, enc: c.enc, lock: c.lock, flags: c.flags, needed: c.needed }; return; }
    const out = { method: level === 0 || e.path === 'mimetype' || isPacked(e.path) || !c.size ? 0 : 8, level, enc: target && { type: target.type, password: target.password } };
    const r = await c.job('convert', out, { onProgress: progress, group });
    packs[i] = { blob: r.blob, method: r.method, size: r.size, crc: r.crc, enc: target && (target.type === 'aes' ? { type: 'aes', strength: 3, ver: 2 } : { type: 'zc', check: r.crc >>> 24, desc: false }), lock: target, flags: 0, needed: 0 };
    // Unusual methods are only unpacked when the file cannot be copied as it is.
  }, { onProgress, group, unpack: recompress || lock !== undefined || files.some(e => e.content?.seven && !e.content.zipped) });
  return { files, packs, ...buildZip(files.map((e, i) => ({ path: e.path, dir: e.dir, mtime: e.mtime, attr: e.attr, host: e.host, comment: e.comment, data: packs[i] || null })), comment) };
}

/** Writes a 7z. All its files share one password. */
async function seal(files, packs, { level, lock, hideNames, onProgress, group }) {
  const target = lock === undefined ? files.find(e => e.lock)?.lock || null : lock, taken = new Set();
  // 7-Zip gets real files, and a folder cannot hold the same name twice.
  const items = files.map((e, i) => {
    let { path } = e;
    if (!e.dir) { for (let n = 2; taken.has(path); n++) path = `${e.path} (${n})`; taken.add(path); }
    return { path: path.split('/').filter(s => s !== '..').join('/') || '_', dir: e.dir, mtime: e.mtime, mode: modeOf(e), blob: packs[i]?.blob, link: packs[i]?.link ?? null };
  });
  return (await pack7z({ items, level: { 0: 0, 1: 1, 6: 3, 9: 7 }[level] ?? 3, password: target?.password || null, hideNames }, { onProgress, group })).blob;
}

/** After saving, file data is read from the saved archive (or from the packed copy after a download). */
export async function adopt({ files, packs, starts: at, blob }, format, saved) {
  if (format === '7z') {
    // Read the new archive's list, so that sizes and later previews come from it.
    const lock = files.find(e => e.lock)?.lock || null, source = new SevenSource([saved || new File([blob], 'a.7z')], lock || undefined), list = await source.list().catch(() => null), at7 = new Map(list?.items.map(i => [i.path, i]));
    files.forEach((e, i) => {
      if (!e.content || !packs[i]) return;
      const item = isLink(e) ? null : at7.get(e.path), size = packs[i].blob.size;
      Object.assign(e.content, { enc: null, lock: null, crc: null, header: -1, size }, item ? { blob: null, seven: { source, index: item.index }, method: item.method || '7z', crc: item.crc, csize: item.csize ?? 0, root: saved, enc: item.locked ? { type: 'seven' } : null, lock: item.locked ? lock : null } : { blob: packs[i].blob, seven: null, method: null, csize: size, root: null });
    });
    return;
  }
  const again = {}; // unusual methods that were copied: 7-Zip finds them in the new file from now on
  files.forEach((e, i) => {
    const p = packs[i], c = e.content;
    if (!c || !p) return;
    if (format === 'zip') {
      Object.assign(c, { method: p.method, size: p.size, crc: p.crc, enc: p.enc, lock: p.enc ? p.lock : null, flags: p.flags, needed: p.needed, csize: p.blob.size, header: -1, seven: c.seven && p.method && p.method !== 8 ? { source: again[p.enc?.type || ''] ||= new ZipSource([saved || new File([blob], 'a.zip')], p.lock || undefined), index: i } : null });
      c.blob = saved ? saved.slice(at[i], at[i] + p.blob.size) : p.blob;
      if (saved) c.root = saved;
    } else if (format === 'tar' && saved && p.link === null) Object.assign(c, { method: null, enc: null, lock: null, crc: null, size: p.blob.size, csize: p.blob.size, header: -1, seven: null, blob: saved.slice(at[i], at[i] + p.blob.size), root: saved });
    else if (format === 'tgz') Object.assign(c, { method: null, enc: null, lock: null, crc: null, size: p.blob.size, csize: p.blob.size, header: -1, seven: null, blob: p.blob });
  });
}

/** Copies data out of a file that is about to be overwritten, so that undo and other tabs keep working. */
export async function detach(contents) {
  for (const c of contents) {
    if (c.seven && !c.zipped) { const blob = await c.data(); Object.assign(c, { blob, seven: null, method: null, enc: null, lock: null, crc: null, csize: blob.size, header: -1, root: null }); continue; }
    const raw = await c.raw(), parts = [];
    for (let o = 0; o < raw.size; o += 16 << 20) parts.push(new Blob([await bytes(raw, o, o + (16 << 20))]));
    Object.assign(c, { blob: new Blob(parts), header: -1, root: null });
  }
}

// ─── Adding ───────────────────────────────────────────────────────────────────

/** Files and folders from a drop: walks folders. Returns [{ path, file } | { path, dir: true }]. */
export async function walkDrop(items) {
  const out = [], roots = items.map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  const visit = async (e, path) => {
    if (e.isFile) { out.push({ path, file: await new Promise((ok, bad) => e.file(ok, bad)) }); return; }
    out.push({ path, dir: true });
    const reader = e.createReader();
    for (;;) {
      const some = await new Promise((ok, bad) => reader.readEntries(ok, bad)); // comes in portions of 100
      if (!some.length) break;
      for (const k of some) await visit(k, joinPath(path, k.name));
    }
  };
  for (const r of roots) await visit(r, r.name);
  return out;
}
export async function walkHandle(dir, path = dir.name) {
  const out = [{ path, dir: true }];
  for await (const h of dir.values()) out.push(...(h.kind === 'directory' ? await walkHandle(h, joinPath(path, h.name)) : [{ path: joinPath(path, h.name), file: await h.getFile() }]));
  return out;
}
export const fromFileList = files => files.map(f => ({ path: f.webkitRelativePath || f.name, file: f }));

export const newEntries = (items, folder, lock) => items.map(i => makeEntry({ path: joinPath(folder, cleanPath(i.path)), dir: !!i.dir, content: i.dir ? null : Content.plain(i.file), mtime: i.file?.lastModified ?? Date.now(), lock: i.dir ? null : lock }));

/** Puts entries into the archive. onClash: 'replace', 'keep' (both) or 'skip'. Call inside change(). */
export function merge(doc, entries, onClash) {
  const files = new Map(doc.entries.filter(e => !e.dir).map(e => [e.path, e])), taken = new Set(doc.entries.map(e => e.path)), add = [], drop = new Set();
  for (const p of [...taken]) for (let d = dirOf(p); d && !taken.has(d); d = dirOf(d)) taken.add(d);
  for (let e of entries) {
    const known = files.get(e.path);
    if (e.dir) { if (taken.has(e.path)) continue; } else if (taken.has(e.path)) {
      if (onClash === 'skip') continue;
      if (onClash === 'replace' && known) drop.add(known.id); else e = Object.freeze({ ...e, path: doc.freePath(e.path, taken) });
    }
    taken.add(e.path); add.push(e);
  }
  if (drop.size) doc.entries = doc.entries.filter(e => !drop.has(e.id));
  if (add.length) doc.add(add);
  return add;
}
export function clashes(doc, entries) {
  const have = new Set(doc.entries.filter(e => !e.dir).map(e => e.path));
  return entries.filter(e => !e.dir && have.has(e.path)).length;
}

// ─── Extracting ───────────────────────────────────────────────────────────────

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
/** A path that stays inside the chosen folder and is allowed on Windows, macOS and Linux. */
export function safePath(path) {
  return path.split('/').filter(s => s && s !== '.' && s !== '..').map(s => {
    s = s.replace(/[<>:"\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/[. ]+$/, '');
    return RESERVED.test(s) ? `_${s}` : s || '_';
  }).join('/') || '_';
}

/** Writes entries into a folder on disk. Paths are taken relative to `from`. */
export async function extractTo(dirHandle, entries, { from = '', onClash = 'keep', onProgress, group } = {}) {
  const dirs = new Map([['', dirHandle]]), result = { done: 0, skipped: 0, links: 0, failed: [] }, rel = e => safePath(from && e.path.startsWith(`${from}/`) ? e.path.slice(from.length + 1) : e.path);
  const folder = path => { if (!dirs.has(path)) dirs.set(path, folder(dirOf(path)).then(d => d.getDirectoryHandle(baseOf(path), { create: true }))); return dirs.get(path); };
  dirs.set('', Promise.resolve(dirHandle));
  const names = new Set();
  const free = async (d, path) => {
    const name = baseOf(path), i = name.lastIndexOf('.'), stem = i > 0 ? name.slice(0, i) : name, ext = i > 0 ? name.slice(i) : '';
    for (let n = 1; ; n++) {
      const tryName = n === 1 ? name : `${stem} (${n})${ext}`, key = joinPath(dirOf(path), tryName).toLowerCase();
      if (names.has(key)) continue;
      names.add(key);
      const there = await d.getFileHandle(tryName).then(() => true, e => e.name === 'TypeMismatchError');
      if (!there || onClash === 'replace') return tryName;
      if (onClash === 'skip') return null;
    }
  };
  await eachFile(entries.filter(e => !(e.dir && e.path === from)), async (e, i, progress) => {
    const path = rel(e);
    try {
      if (e.dir) { await folder(path); return; }
      if (isLink(e)) { result.links++; return; }
      const d = await folder(dirOf(path)), name = await free(d, path);
      if (name === null) { result.skipped++; return; }
      const data = await e.content.data({ onProgress: progress, group });
      const h = await d.getFileHandle(name, { create: true }), w = await h.createWritable();
      await w.write(data); await w.close();
      result.done++;
    } catch (err) { if (err.code === 'cancelled' || err.name === 'QuotaExceededError') throw err; result.failed.push({ path: e.path, code: err.code || err.name }); }
  }, { onProgress, group });
  return result;
}
/** How many of the files exist in the folder already. */
export async function countExisting(dirHandle, entries, from) {
  const dirs = new Map(); let n = 0;
  const folder = path => { if (!dirs.has(path)) dirs.set(path, path ? folder(dirOf(path)).then(d => d && d.getDirectoryHandle(baseOf(path)).catch(() => null)) : Promise.resolve(dirHandle)); return dirs.get(path); };
  await pool(entries.filter(e => !e.dir && !isLink(e)), async e => {
    const path = safePath(from && e.path.startsWith(`${from}/`) ? e.path.slice(from.length + 1) : e.path), d = await folder(dirOf(path));
    if (d && await d.getFileHandle(baseOf(path)).then(() => true, () => false)) n++;
  });
  return n;
}

// ─── Checks ───────────────────────────────────────────────────────────────────

export const isJunk = e => /(^|\/)(__MACOSX(\/|$)|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._[^/]*$|\.Spotlight-V100(\/|$)|\.Trashes(\/|$)|\.fseventsd(\/|$))/i.test(e.path);

/** Points worth a look: [{ id, level, text, ids, fix? }]. */
export function check(doc) {
  const out = [], files = doc.entries.filter(e => !e.dir), pick = test => doc.entries.filter(test).map(e => e.id), push = (id, level, text, ids, { fix } = {}) => { if (ids.length) out.push({ id, level, text, ids, fix }); };
  push('unsafe', 'error', 'Paths that point outside the archive. Extracting here puts these files inside the folder you choose.', pick(e => e.path.split('/').includes('..')), { fix: 'Repair the paths' });
  const seen = new Map(), twice = [];
  for (const e of files) { if (seen.has(e.path)) twice.push(e.id); else seen.set(e.path, e.id); }
  push('twice', 'warn', 'Files with the same name as another one in their folder.', twice, { fix: 'Rename them' });
  const lower = new Map(), clash = [];
  for (const p of seen.keys()) { const k = p.toLowerCase(); if (lower.has(k)) clash.push(seen.get(p)); else lower.set(k, p); }
  push('case', 'warn', 'Names that differ from others only in upper and lower case. Windows and macOS mix them up.', clash);
  push('windows', 'warn', 'Names that Windows does not allow.', pick(e => !e.path.split('/').includes('..') && baseOf(e.path) !== baseOf(safePath(e.path))), { fix: 'Adjust the names' });
  push('long', 'warn', 'Paths longer than 240 characters. Windows may refuse them.', pick(e => e.path.length > 240));
  push('junk', 'info', 'Hidden system files from macOS or Windows, such as __MACOSX and .DS_Store.', pick(isJunk), { fix: 'Remove them' });
  push('programs', 'info', 'Programs or scripts. Only run them if you trust the sender.', files.filter(e => /\.(exe|msi|scr|com|bat|cmd|ps1|vbs|js|jse|wsf|hta|lnk|dll|app|jar|command|reg)$/i.test(e.path) && !/\.(js|jar|dll)$/i.test(e.path)).map(e => e.id));
  push('method', 'warn', 'Files with a compression this app cannot unpack. They stay in the archive unchanged.', files.filter(e => !e.content.readable).map(e => e.id));
  push('links', 'info', 'Links to other files. They are kept, but not extracted.', files.filter(isLink).map(e => e.id));
  if (doc.entries.some(e => /^META-INF\/[^/]+\.(rsa|dsa|ec)$/i.test(e.path))) push('signed', 'warn', 'This file is digitally signed. Changing its content makes the signature invalid.', pick(e => /^META-INF\/[^/]+\.(rsa|dsa|ec)$/i.test(e.path)));
  const same = new Map(), copies = [];
  for (const e of files) { const c = e.content; if (c.crc === null || !c.size || (c.enc && c.crc === 0)) continue; const k = `${c.crc}:${c.size}`; if (same.has(k)) copies.push(e.id); else same.set(k, e.id); }
  push('copies', 'info', 'Files with the same content as another file.', copies);
  return out;
}
export function repairPaths(doc, id, ids) {
  const set = new Set(ids);
  if (id === 'junk') { doc.entries = doc.entries.filter(e => !set.has(e.id)); return; }
  const taken = new Set(doc.entries.filter(e => id === 'twice' || !set.has(e.id)).map(e => e.path));
  doc.entries = doc.entries.map(e => {
    if (!set.has(e.id)) return e;
    const path = doc.freePath(id === 'unsafe' ? e.path.split('/').filter(s => s !== '..').join('/') || '_' : safePath(e.path), taken);
    taken.add(path);
    return Object.freeze({ ...e, path });
  });
}

/** Unpacks every file and compares checksums. Returns { ok, bad: [{ id, path, code }], skipped }. */
export async function testAll(doc, { onProgress, group } = {}) {
  const r = { ok: 0, bad: [], skipped: 0 };
  await eachFile(doc.entries.filter(e => !e.dir), async (e, i, progress) => {
    if (!e.content.packed || !e.content.readable) { r.skipped++; return; }
    try { await e.content.test({ onProgress: progress, group }); r.ok++; } catch (err) { if (err.code === 'cancelled') throw err; r.bad.push({ id: e.id, path: e.path, code: err.code || 'data' }); }
  }, { onProgress, group });
  return r;
}

// ─── Several smaller archives ─────────────────────────────────────────────────

/** Spreads the files over ZIPs of at most `limit` bytes that open on their own. */
export async function splitZip(doc, limit, opts) {
  const { files, packs } = await pack(doc.entries, { ...opts, format: 'zip' }), bins = [];
  let bin = null, size = 0;
  files.forEach((e, i) => {
    const cost = (packs[i]?.blob.size || 0) + 150 + 6 * e.path.length;
    if (!bin || size + cost > limit - 100) { bin = []; bins.push(bin); size = 0; }
    bin.push(i); size += cost;
  });
  return bins.map(b => {
    const { blob } = buildZip(b.map(i => ({ ...files[i], data: packs[i] || null })));
    return { blob, count: b.filter(i => packs[i]).length, over: blob.size > limit };
  });
}

// ─── Lists ────────────────────────────────────────────────────────────────────

const stamp = ms => { if (!ms) return ''; const d = new Date(ms), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export function listCSV(doc, heads) {
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const q = s => { s = String(s); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\ufeff${[heads, ...doc.entries.filter(e => !e.dir).map(e => [e.path, e.content.size, e.content.packed ? e.content.csize : '', stamp(e.mtime), e.content.crc == null ? '' : e.content.crc.toString(16).padStart(8, '0')])].map(r => r.map((c, i) => (typeof c === 'number' ? c : i === 0 || r === heads ? q(c) : c)).join(',')).join('\r\n')}\r\n`;
}
/** A plain-text listing with folders indented. */
export function listText(doc, format) {
  const lines = [];
  const walk = (n, depth) => {
    for (const k of [...n.kids.values()].sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      const left = `${'  '.repeat(depth)}${k.name}${k.dir ? '/' : ''}`;
      lines.push(k.dir ? left : `${left.padEnd(58)} ${format(k.size).padStart(9)}  ${stamp(k.mtime)}`);
      if (k.dir) walk(k, depth + 1);
    }
  };
  walk(doc.root, 0);
  return lines.join('\n');
}
const ENDINGS = /\.(zip|tar\.(gz|xz|bz2|zst|lzma|z)|tgz|txz|tbz2?|tzst|tar|gz|7z|(part\d+\.)?rar|r\d\d|z\d\d|(7z|zip|rar)\.\d{3}|0\d\d|xz|bz2|zst|lzma|z|iso|cab|lzh|lha|arj|cpio|deb|rpm|dmg|wim|xar|pkg|msi|cbr|cb7)$/i;
export const archiveName = (name, format) => { const stem = `${name.replace(ENDINGS, '') || 'archive'}${format === 'zip' && /\.cb[r7]$/i.test(name) ? '.cbz' : ''}`; return `${stem}${{ zip: ZIP_LIKE.has(extOf(stem)) ? '' : '.zip', tar: '.tar', tgz: '.tar.gz', '7z': '.7z' }[format]}`; };
export const ZIP_LIKE = new Set('jar apk epub docx xlsx pptx odt ods odp cbz war ear xpi aar ipa kmz 3mf vsix whl nupkg'.split(' '));
export { uid };
