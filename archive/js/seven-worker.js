// seven-worker.js
// Runs 7-Zip (WebAssembly) for everything zip.js and tar.js cannot read: RAR, 7z, ISO, CAB, XZ and more.
// Each job gets a fresh instance. Files go in as Blobs that are read in slices and come out as Blobs,
// so only the piece being worked on sits in memory. Nothing here touches the network after loading.

import SevenZip from '../vendor/7zip/7zz.es6.js';

const WINDOW = 1 << 20, FLUSH = 8 << 20, HEAD = 64;
const fail = (code, info) => Object.assign(new Error(code), { code, info });
const reader = new FileReaderSync();
let compiled = null;

const load = () => (compiled ??= fetch(new URL('../vendor/7zip/7zz.wasm', import.meta.url)).then(r => { if (!r.ok) throw fail('worker'); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)).catch(e => { compiled = null; throw e.code ? e : fail('worker'); }));

/** Collects what 7-Zip writes. Only the first bytes may be written again, which is how a 7z header is finished. */
class Sink {
  parts = []; chunks = []; held = 0; size = 0; head = null;
  write(b, at) {
    let from = 0;
    if (at < HEAD) {
      this.head ??= new Uint8Array(HEAD);
      from = Math.min(b.length, HEAD - at);
      this.head.set(b.subarray(0, from), at);
      this.size = Math.max(this.size, at + from);
    }
    if (from === b.length) return;
    if (at + from !== this.size) throw fail('data');
    this.chunks.push(b.slice(from)); this.held += b.length - from; this.size += b.length - from;
    if (this.held > FLUSH) { this.parts.push(new Blob(this.chunks)); this.chunks = []; this.held = 0; }
  }
  blob() { return new Blob([...(this.head ? [this.head.subarray(0, Math.min(HEAD, this.size))] : []), ...this.parts, ...this.chunks]); }
}

async function start({ onRead, onWrite } = {}) {
  const wasm = await load(), out = [], err = [];
  const m = await SevenZip({
    instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then(i => done(i, wasm)); return {}; },
    print: s => out.push(s), printErr: s => err.push(s), stdin: () => null,
  });
  const { FS } = m, { open, symlink } = FS, written = [];
  FS.open = (path, flags, mode) => {
    const s = open(path, flags, mode), { node } = s;
    if (node.source) {
      let at = -1, buf = null;
      s.stream_ops = { ...s.stream_ops, read(_, heap, offset, length, pos) {
        const n = Math.min(length, node.source.size - pos);
        if (n <= 0) return 0;
        if (!buf || pos < at || pos + n > at + buf.length) {
          at = pos;
          try { buf = new Uint8Array(reader.readAsArrayBuffer(node.source.slice(pos, pos + Math.max(n, WINDOW)))); } catch { throw Object.assign(fail('read'), { fatal: true }); }
        }
        heap.set(buf.subarray(pos - at, pos - at + n), offset);
        onRead?.(n);
        return n;
      } };
    } else if (typeof path === 'string' && /^\/?(out|new)\//.test(path) && flags & 3) {
      const sink = new Sink();
      written.push({ path, sink });
      node.node_ops = { ...node.node_ops, setattr(n, a) { if (a.mtime !== undefined) n.mtime = a.mtime; } }; // sizes are set ahead, which would take memory
      s.stream_ops = { ...s.stream_ops,
        write(_, heap, offset, length, pos) { sink.write(new Uint8Array(heap.buffer, heap.byteOffset + offset, length).slice(), pos); node.usedBytes = sink.size; onWrite?.(length); return length; } };
    }
    return s;
  };
  FS.symlink = (target, path) => { const sink = new Sink(); sink.write(new TextEncoder().encode(target), 0); written.push({ path, sink }); return symlink(target, path); };
  for (const d of ['/in', '/out', '/new', '/src']) FS.mkdir(d);
  return {
    FS, out, err, written, link: symlink,
    put(path, blob, mtime, mode) {
      FS.writeFile(path, '');
      const { node } = FS.lookupPath(path);
      node.source = blob; node.usedBytes = blob.size;
      if (mode) node.mode = 0o100000 | mode;
      if (mtime) node.mtime = mtime;
    },
    call(args) {
      try { return m.callMain(args) ?? 0; } catch (e) {
        if (e.name === 'ExitStatus') return e.status;
        if (e.code && typeof e.code === 'string') throw e;
        throw fail(/memory/i.test(`${err.join()}${e.message}`) ? 'memory' : 'data');
      }
    },
  };
}

const FIELDS = new Set(['Path', 'Folder', 'Size', 'Packed Size', 'Modified', 'Attributes', 'Encrypted', 'CRC', 'Method', 'Symbolic Link', 'Hard Link', 'Copy Link', 'Comment', 'Solid']);
const when = s => { const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
function modeOf(s) {
  const m = /(?:^| )([-dl])([-r][-w][-xsS][-r][-w][-xsS][-r][-w][-xtT])$/.exec(s || '');
  if (!m) return null;
  let bits = 0;
  for (const c of m[2]) bits = bits << 1 | (c !== '-' && c !== 'S' && c !== 'T' ? 1 : 0);
  return { type: m[1], bits };
}

/** The archive's own properties and its entries, in the order 7-Zip numbers them. */
function parse(lines) {
  const cut = lines.indexOf('----------'), types = [], info = { types }, items = [];
  if (cut < 0) return null;
  let inComment = false;
  for (const l of lines.slice(0, cut)) {
    if (l === '{' && info.Comment === '') { inComment = true; info.Comment = []; } else if (inComment && l === '}') { inComment = false; info.Comment = info.Comment.join('\n'); } else if (inComment) info.Comment.push(l);
    else if (l === '--') delete info.Comment; else { const m = /^([\w ]+?) = (.*)$/.exec(l); if (m) { info[m[1]] = m[2]; if (m[1] === 'Type') types.push(m[2]); } }
  }
  if (Array.isArray(info.Comment)) info.Comment = info.Comment.join('\n');
  let e = null;
  for (const l of lines.slice(cut + 1)) {
    if (!l) { e = null; continue; }
    const m = /^([\w ]+?) = ?(.*)$/.exec(l);
    if (!m) continue;
    if (!e) { if (!FIELDS.has(m[1])) continue; items.push(e = {}); }
    if (FIELDS.has(m[1]) && !(m[1] in e)) e[m[1]] = m[2];
  }
  return { info, items: items.map((x, index) => {
    const mode = modeOf(x.Attributes), attr = x.Attributes || '';
    return {
      index, path: x.Path ?? null, dir: x.Folder === '+' || mode?.type === 'd' || /^\S*D/.test(attr.split(' ')[0]), size: x.Size ? +x.Size : null, csize: x['Packed Size'] ? +x['Packed Size'] : null,
      mtime: when(x.Modified), mode: mode?.bits ?? null, link: mode?.type === 'l' || !!x['Symbolic Link'], target: x['Symbolic Link'] || null, copyOf: x['Hard Link'] || x['Copy Link'] || null,
      locked: x.Encrypted === '+', crc: x.CRC && /^[0-9A-F]{8}$/.test(x.CRC) ? parseInt(x.CRC, 16) : null, method: x.Method || '',
    };
  }) };
}

function problem(text) {
  if (/wrong password|encrypted/i.test(text)) return 'password';
  if (/missing volume|unexpected end of archive[^]*split|Type = Split/i.test(text)) return 'split';
  if (/unsupported (method|compression)/i.test(text)) return 'method';
  if (/CRC failed/i.test(text)) return 'crc';
  if (/memory/i.test(text)) return 'memory';
  return 'data';
}
const mount = (z, files) => files.map(f => { const p = `/in/${f.name.replace(/[/\0]/g, '_')}`; z.put(p, f.blob); return p; });

const jobs = {
  /** files: [{ name, blob }], the parts of one archive, first part first. */
  async list({ files, password }) {
    const z = await start(), [first] = mount(z, files);
    z.call(['l', '-slt', '-sccUTF-8', `-p${password ?? ''}`, first]);
    const text = z.err.join('\n') + z.out.filter(l => /error|volume/i.test(l)).join('\n'), r = parse(z.out);
    if (!r) throw fail(/password/i.test(text) ? 'password' : /missing volume|unexpected end/i.test(text) ? 'split' : 'format');
    return { ...r, missing: /missing volume/i.test(text) };
  },
  /** wanted: [{ index, path, size }] in archive order. Returns { blobs: [[index, Blob]], bad: [[index, code]] }. */
  async extract({ files, password, wanted, all }) {
    const total = wanted.reduce((s, w) => s + (w.size || 0), 0) || files.reduce((s, f) => s + f.blob.size, 0) || 1;
    let done = 0;
    const z = await start({ onWrite: n => { done += n; postMessage({ progress: Math.min(1, done / total) }); } }), [first] = mount(z, files), args = ['x', '-o/out', '-aou', '-y', '-bd', '-snld', '-scsUTF-8', '-sccUTF-8', `-p${password ?? ''}`, first];
    if (!all) { z.FS.writeFile('/list', wanted.map(w => w.path).join('\n')); args.push('-spd', '-i@/list'); }
    const status = z.call(args), blobs = [], bad = [], text = z.err.join('\n');
    // By name first. What 7-Zip had to rename (unsafe or double names) comes out in archive order.
    const got = new Map(z.written.map(w => [w.path.replace(/^\/?out\//, ''), w])), found = new Map();
    for (const w of wanted) if (got.has(w.path)) { found.set(w, got.get(w.path)); got.delete(w.path); }
    const rest = [...got.values()], lost = wanted.filter(w => !found.has(w));
    if (rest.length === lost.length) lost.forEach((w, i) => found.set(w, rest[i]));
    for (const w of wanted) {
      if (!found.has(w)) { bad.push([w.index, status ? problem(text) : 'data']); continue; }
      const line = z.err.find(l => l.startsWith('ERROR') && w.path && l.endsWith(` : ${w.path}`)), blob = found.get(w).sink.blob();
      if (line) bad.push([w.index, problem(line)]); else if (w.size !== null && blob.size !== w.size) bad.push([w.index, status ? problem(text) : 'data']); else blobs.push([w.index, blob]);
    }
    if (!blobs.length && status && /password/i.test(text)) throw fail('password');
    return { blobs, bad };
  },
  /** items: [{ path, dir, mtime, mode, blob, link }] */
  async pack({ items, level, password, hideNames }) {
    const total = items.reduce((s, i) => s + (i.blob?.size || 0), 0) || 1;
    let done = 0;
    const z = await start({ onRead: n => { done += n; postMessage({ progress: Math.min(1, done / total) }); } }), { FS } = z;
    const folder = p => { const i = p.lastIndexOf('/'); if (i > 0) { const d = p.slice(0, i); if (!FS.analyzePath(d).exists) { folder(d); FS.mkdir(d); } } };
    for (const i of items) {
      const p = `/src/${i.path}`;
      folder(p);
      if (i.dir) { if (!FS.analyzePath(p).exists) FS.mkdir(p); } else if (i.link) z.link(i.link, p); else z.put(p, i.blob, i.mtime, i.mode);
    }
    for (const i of items) if (i.dir) { const { node } = FS.lookupPath(`/src/${i.path}`); if (i.mtime) node.mtime = i.mtime; if (i.mode) node.mode = 0o40000 | i.mode; }
    FS.chdir('/src');
    const status = z.call(['a', '-t7z', `-mx=${level}`, '-snl', '-y', '-bd', ...(password ? [`-p${password}`, `-mhe=${hideNames ? 'on' : 'off'}`] : []), '/new/a.7z', '.']);
    const made = z.written.find(w => w.sink.size);
    if (status || !made) throw fail(problem(z.err.join('\n')));
    return { blob: made.sink.blob() };
  },
};

addEventListener('message', async ({ data }) => {
  try { postMessage({ result: await jobs[data.op](data) }); } catch (e) { postMessage({ error: typeof e.code === 'string' ? e.code : 'data', message: e.message }); }
});
