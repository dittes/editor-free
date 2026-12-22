// codec-worker.js
// Reads and writes one file of an archive at a time, off the main thread and in steps,
// so that files larger than the memory of the page can pass through.

import { Deflate, Inflate, Gzip, Gunzip } from '../vendor/fflate/fflate.js';
import { crc32, aesKeys, ZipCrypto, SALT } from './crypto.js';

const STEP = 1 << 20, FLUSH = 8 << 20;
const fail = code => Object.assign(new Error(code), { code });

/** Collects output; big results are handed to the browser as Blobs early, which can keep them on disk. */
class Sink {
  parts = []; chunks = []; held = 0; size = 0;
  push(c) {
    if (!c.length) return;
    this.chunks.push(c); this.held += c.length; this.size += c.length;
    if (this.held > FLUSH) { this.parts.push(new Blob(this.chunks)); this.chunks = []; this.held = 0; }
  }
  blob() { return new Blob([...this.parts, ...this.chunks]); }
}

async function each(blob, fn) {
  const total = blob.size;
  let o = 0;
  do {
    const end = Math.min(o + STEP, total);
    let buf;
    try { buf = new Uint8Array(await blob.slice(o, end).arrayBuffer()); } catch { throw fail('read'); }
    if (buf.length !== end - o) throw fail('read');
    o = end;
    fn(buf, o >= total);
    postMessage({ progress: total ? o / total : 1 });
  } while (o < total);
}

/** Sends the plain bytes of `src` to onData, checking password, size and checksum on the way. */
async function decode(src, onData) {
  let { blob } = src, cipher = null, mac = null, want = null, crc = 0, size = 0;
  const { enc } = src, password = enc && new TextEncoder().encode(enc.password ?? '');
  if (enc?.type === 'aes') {
    const n = SALT[enc.strength], head = new Uint8Array(await blob.slice(0, n + 2).arrayBuffer().catch(() => { throw fail('read'); }));
    if (blob.size < n + 12) throw fail('data');
    const k = aesKeys(password, head.slice(0, n), enc.strength);
    if (k.check[0] !== head[n] || k.check[1] !== head[n + 1]) throw fail('password');
    cipher = b => { mac.update(b); return k.cipher.apply(b); };
    mac = k.mac;
    want = new Uint8Array(await blob.slice(blob.size - 10).arrayBuffer());
    blob = blob.slice(n + 2, blob.size - 10);
  } else if (enc) {
    const z = new ZipCrypto(password), head = z.decrypt(new Uint8Array(await blob.slice(0, 12).arrayBuffer().catch(() => { throw fail('read'); })));
    if (head.length < 12) throw fail('data');
    if (enc.check !== null && head[11] !== enc.check) throw fail('password');
    cipher = b => z.decrypt(b);
    blob = blob.slice(12);
  }
  const out = (c, last) => {
    crc = crc32(c, crc); size += c.length;
    if (src.size !== null && size > src.size) throw fail('data');
    onData(c, last);
  };
  let stream = null;
  if (src.method === 8) stream = new Inflate(out); else if (src.method) throw fail('method');
  try {
    await each(blob, (b, last) => { if (cipher) cipher(b); if (stream) stream.push(b, last); else out(b, last); });
  } catch (e) { throw e.code && typeof e.code === 'string' ? e : fail(enc?.type === 'zc' ? 'password' : 'data'); }
  if (mac && mac.digest().subarray(0, 10).some((b, i) => b !== want[i])) throw fail('data');
  if (src.size !== null && size !== src.size) throw fail('data');
  // With ZipCrypto one wrong password in 256 passes the first test and only shows up here.
  if (src.crc !== null && crc !== src.crc) throw fail(enc?.type === 'zc' ? 'password' : 'crc');
  return { crc, size };
}

/** Packs plain bytes: optional deflate, then optional encryption. */
function packer(out, crc) {
  const sink = new Sink();
  let cipher = b => b, mac = null;
  if (out.enc) {
    const password = new TextEncoder().encode(out.enc.password);
    if (out.enc.type === 'aes') {
      const salt = crypto.getRandomValues(new Uint8Array(16)), k = aesKeys(password, salt, 3);
      sink.push(salt); sink.push(k.check);
      mac = k.mac;
      cipher = b => { k.cipher.apply(b); mac.update(b); return b; };
    } else {
      const z = new ZipCrypto(password), head = crypto.getRandomValues(new Uint8Array(12));
      head[11] = crc >>> 24;
      sink.push(z.encrypt(head));
      cipher = b => z.encrypt(b);
    }
  }
  const deflate = out.method === 8 ? new Deflate({ level: out.level || 6 }, c => sink.push(cipher(c))) : null;
  return {
    push(c, last) { if (deflate) deflate.push(c, last); else sink.push(cipher(out.enc ? c.slice() : c)); },
    done() { if (mac) sink.push(mac.digest().slice(0, 10)); return sink.blob(); },
  };
}

const jobs = {
  /** src: { blob, method, size, crc, enc }, out: null for plain bytes, or { method, level, enc } */
  async convert({ src, out }) {
    if (!out) {
      const sink = new Sink(), r = await decode(src, c => sink.push(c));
      return { blob: sink.blob(), ...r };
    }
    let { crc } = src;
    if (out.enc?.type === 'zc' && crc === null) ({ crc } = await decode(src, () => {}));
    let p = packer(out, crc), r = await decode(src, (c, last) => p.push(c, last)), blob = p.done(), { method } = out;
    const extra = !out.enc ? 0 : out.enc.type === 'aes' ? 28 : 12;
    if (method === 8 && blob.size - extra >= r.size) { // did not get smaller: store it
      method = 0; p = packer({ ...out, method }, crc ?? r.crc); r = await decode(src, c => p.push(c)); blob = p.done();
    }
    return { blob, method, ...r };
  },
  async test({ src }) { return decode(src, () => {}); },
  async gunzip({ blob }) {
    const sink = new Sink(), g = new Gunzip(c => sink.push(c));
    // A file can hold several gzip streams in a row. While `v` is set, fflate waits for the header of
    // the next one: that is a clean end, and anything unreadable there is only padding.
    try { await each(blob, b => { if (b.length) g.push(b, false); }); } catch (e) { if (typeof e.code === 'string') throw e; if (!g.v || !sink.size) throw fail('data'); }
    if (!g.v) throw fail('data');
    return { blob: sink.blob() };
  },
  async gzip({ blob, level, name }) {
    const sink = new Sink(), g = new Gzip({ level: level || 6, filename: name }, c => sink.push(c));
    await each(blob, (b, last) => g.push(b, last));
    return { blob: sink.blob() };
  },
};

addEventListener('message', async ({ data }) => {
  try { postMessage({ result: await jobs[data.op](data) }); } catch (e) { postMessage({ error: typeof e.code === 'string' ? e.code : 'data', message: e.message }); }
});
