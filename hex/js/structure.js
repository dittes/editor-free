// structure.js
// Recognises common file formats by their magic bytes and lists their parts
// (headers, chunks, boxes, sections) as a tree of byte ranges. Parsers read
// only the bytes they need, so they work on very large files.

const MAGIC = [
  ['PNG image', [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 'png'],
  ['JPEG image', [0xFF, 0xD8, 0xFF], 'jpeg'],
  ['GIF image', [0x47, 0x49, 0x46, 0x38], 'gif'],
  ['BMP image', [0x42, 0x4D], 'bmp'],
  ['PDF document', [0x25, 0x50, 0x44, 0x46, 0x2D], 'pdf'],
  ['ZIP archive', [0x50, 0x4B, 0x03, 0x04], 'zip'],
  ['ZIP archive (empty)', [0x50, 0x4B, 0x05, 0x06], 'zip'],
  ['ELF executable', [0x7F, 0x45, 0x4C, 0x46], 'elf'],
  ['Windows executable (PE)', [0x4D, 0x5A], 'pe'],
  ['RIFF container', [0x52, 0x49, 0x46, 0x46], 'riff'],
  ['Gzip archive', [0x1F, 0x8B], 'gzip'],
  ['7-Zip archive', [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C], null],
  ['RAR archive', [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07], null],
  ['SQLite database', [0x53, 0x51, 0x4C, 0x69, 0x74, 0x65, 0x20, 0x66], null],
  ['Ogg media', [0x4F, 0x67, 0x67, 0x53], null],
  ['FLAC audio', [0x66, 0x4C, 0x61, 0x43], null],
  ['MP3 audio (ID3)', [0x49, 0x44, 0x33], null],
  ['WebAssembly module', [0x00, 0x61, 0x73, 0x6D], null],
  ['Java class file', [0xCA, 0xFE, 0xBA, 0xBE], null],
  ['Mach-O executable', [0xCF, 0xFA, 0xED, 0xFE], null],
  ['TIFF image', [0x49, 0x49, 0x2A, 0x00], null],
  ['TIFF image', [0x4D, 0x4D, 0x00, 0x2A], null],
  ['Intel HEX text', [0x3A], null],
];

/** Generic part names shown translated in the sidebar. */
export const LABELS = ['Signature', 'Length', 'Type', 'Data', 'CRC', 'Image data', 'Logical screen', 'File header', 'Info header', 'Pixel data', 'Header', 'Local header', 'File name', 'Compressed data', 'Central directory', 'End of central directory', 'ELF header', 'Program headers', 'Sections', 'DOS header', 'DOS stub', 'PE header', 'Optional header', 'Section table', 'RIFF header', 'Trailer (CRC-32, size)'];

export const FORMAT_NAMES = [...new Set(MAGIC.map(m => m[0])), 'MP4 / QuickTime video', 'WAV audio', 'WebP image', 'AVI video', 'Unknown format'];

/** Identify the file. Returns { name, kind }. */
export async function identify(doc) {
  const head = await doc.read(0, 16);
  if (head.length >= 8 && String.fromCharCode(...head.subarray(4, 8)) === 'ftyp') return { name: 'MP4 / QuickTime video', kind: 'mp4' };
  for (const [name, sig, kind] of MAGIC) {
    if (head.length >= sig.length && sig.every((b, i) => head[i] === b)) {
      if (kind === 'riff' && head.length >= 12) {
        const sub = String.fromCharCode(...head.subarray(8, 12));
        return { name: { WAVE: 'WAV audio', WEBP: 'WebP image', 'AVI ': 'AVI video' }[sub] || name, kind };
      }
      if (name === 'Intel HEX text' && !/^:[0-9A-Fa-f]{8}/.test(String.fromCharCode(...head.subarray(0, 9)))) continue;
      return { name, kind };
    }
  }
  return { name: 'Unknown format', kind: null };
}

/** Parse the structure: a list of nodes { name, start, end, value?, children? } (names are English, translated by the UI). */
export async function parse(doc, kind) {
  const P = PARSERS[kind];
  if (!P) return [];
  const R = reader(doc);
  try { return await P(R, doc.size); } catch (err) { console.warn('structure', err); return []; }
}

function reader(doc) {
  return {
    bytes: (o, n) => doc.read(o, n),
    async u8(o) { return (await doc.read(o, 1))[0]; },
    async u16(o, le) { const b = await doc.read(o, 2); return new DataView(b.buffer).getUint16(0, le); },
    async u32(o, le) { const b = await doc.read(o, 4); return b.length < 4 ? 0 : new DataView(b.buffer).getUint32(0, le); },
    async u64(o, le) { const b = await doc.read(o, 8); return b.length < 8 ? 0 : Number(new DataView(b.buffer).getBigUint64(0, le)); },
    async str(o, n) { return String.fromCharCode(...await doc.read(o, n)); },
  };
}

const node = (name, start, len, value, children) => ({ name, start, end: start + len, value, children });
const hexv = n => `0x${n.toString(16).toUpperCase()}`;
const MAX_ITEMS = 4000;

const PARSERS = {
  async png(R, size) {
    const out = [node('Signature', 0, 8)];
    for (let o = 8; o + 12 <= size && out.length < MAX_ITEMS;) {
      const len = await R.u32(o, false), type = await R.str(o + 4, 4);
      const kids = [node('Length', o, 4, String(len)), node('Type', o + 4, 4, type), node('Data', o + 8, Math.min(len, size - o - 8)), node('CRC', o + 8 + len, 4)];
      if (type === 'IHDR') {
        const w = await R.u32(o + 8, false), h = await R.u32(o + 12, false);
        out.push(node(`IHDR`, o, len + 12, `${w} × ${h}`, kids));
      } else out.push(node(type, o, Math.min(len + 12, size - o), `${len} B`, kids));
      if (type === 'IEND') break;
      o += len + 12;
    }
    return out;
  },

  async jpeg(R, size) {
    const out = [node('SOI', 0, 2)];
    const names = { 0xC0: 'SOF0', 0xC1: 'SOF1', 0xC2: 'SOF2', 0xC4: 'DHT', 0xDB: 'DQT', 0xDD: 'DRI', 0xDA: 'SOS', 0xFE: 'COM', 0xD9: 'EOI' };
    let o = 2;
    while (o + 4 <= size && out.length < MAX_ITEMS) {
      if ((await R.u8(o)) !== 0xFF) break;
      const m = await R.u8(o + 1);
      if (m === 0xD9) { out.push(node('EOI', o, 2)); break; }
      if (m >= 0xD0 && m <= 0xD7) { o += 2; continue; }
      const len = await R.u16(o + 2, false);
      const name = names[m] || (m >= 0xE0 && m <= 0xEF ? `APP${m - 0xE0}` : `0xFF${m.toString(16).toUpperCase()}`);
      let value = `${len} B`;
      if (m >= 0xE0 && m <= 0xEF) value = (await R.str(o + 4, Math.min(5, len - 2))).replace(/\0.*/, '') || value;
      if (m === 0xC0 || m === 0xC2) value = `${await R.u16(o + 7, false)} × ${await R.u16(o + 5, false)}`;
      out.push(node(name, o, len + 2, value));
      o += len + 2;
      if (m === 0xDA) {
        // Entropy-coded data runs until the next marker that is not a restart or stuffed byte
        const start = o;
        const CH = 65536;
        let found = -1;
        for (let p = o; p < size && found < 0; p += CH) {
          const b = await R.bytes(p, CH + 1);
          for (let i = 0; i < b.length - 1; i++) if (b[i] === 0xFF && b[i + 1] !== 0 && !(b[i + 1] >= 0xD0 && b[i + 1] <= 0xD7)) { found = p + i; break; }
        }
        o = found < 0 ? size : found;
        out.push(node('Image data', start, o - start, `${o - start} B`));
      }
    }
    return out;
  },

  async gif(R, size) {
    const w = await R.u16(6, true), h = await R.u16(8, true);
    return [node('Header', 0, 6, await R.str(0, 6)), node('Logical screen', 6, 7, `${w} × ${h}`), node('Data', 13, size - 13)];
  },

  async bmp(R, size) {
    const off = await R.u32(10, true), w = await R.u32(18, true), h = await R.u32(22, true) | 0, bpp = await R.u16(28, true);
    return [node('File header', 0, 14, `${await R.u32(2, true)} B`), node('Info header', 14, await R.u32(14, true), `${w} × ${Math.abs(h)}, ${bpp} bit`), node('Pixel data', off, size - off)];
  },

  async pdf(R, size) {
    const out = [];
    const head = await R.str(0, 16);
    out.push(node('Header', 0, head.indexOf('\n') > 0 ? head.indexOf('\n') : 8, head.slice(0, 8)));
    const CH = 1 << 20, objs = [];
    for (let p = 0; p < Math.min(size, 64 << 20) && objs.length < MAX_ITEMS; p += CH) {
      const s = await R.str(p, Math.min(CH + 32, size - p));
      const re = /(?:^|[\r\n\s])(\d+) (\d+) obj\b/g;
      let m;
      while ((m = re.exec(s)) && objs.length < MAX_ITEMS) {
        const at = p + m.index + (m[0].length - m[0].trimStart().length);
        if (at < p + CH && !objs.some(o => o.start === at)) objs.push({ at, n: `${m[1]} ${m[2]}` });
      }
    }
    for (let i = 0; i < objs.length; i++) out.push(node(`${objs[i].n} obj`, objs[i].at, (objs[i + 1]?.at ?? Math.min(size, objs[i].at + 64)) - objs[i].at));
    const tail = await R.str(Math.max(0, size - 1024), Math.min(1024, size));
    const sx = tail.lastIndexOf('startxref');
    if (sx >= 0) out.push(node('startxref', Math.max(0, size - 1024) + sx, Math.min(size - (Math.max(0, size - 1024) + sx), 40), tail.slice(sx + 9).trim().split(/\s/)[0]));
    return out;
  },

  async zip(R, size) {
    const out = [];
    // Local file headers from the start
    for (let o = 0; o + 30 <= size && out.length < MAX_ITEMS;) {
      if ((await R.u32(o, true)) !== 0x04034B50) break;
      const flags = await R.u16(o + 6, true), comp = await R.u32(o + 18, true);
      const nl = await R.u16(o + 26, true), xl = await R.u16(o + 28, true);
      const name = new TextDecoder().decode(await R.bytes(o + 30, nl));
      if (flags & 8 && comp === 0) { out.push(node(name, o, 30 + nl + xl, '…')); break; }
      out.push(node(name, o, 30 + nl + xl + comp, `${comp} B`, [node('Local header', o, 30), node('File name', o + 30, nl), node('Compressed data', o + 30 + nl + xl, comp)]));
      o += 30 + nl + xl + comp;
    }
    // End of central directory
    const tail = await R.bytes(Math.max(0, size - 65557), Math.min(size, 65557));
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4B && tail[i + 2] === 5 && tail[i + 3] === 6) {
        const at = Math.max(0, size - 65557) + i;
        const cdSize = await R.u32(at + 12, true), cdOff = await R.u32(at + 16, true), count = await R.u16(at + 10, true);
        out.push(node('Central directory', cdOff, cdSize, `${count}`));
        out.push(node('End of central directory', at, size - at));
        break;
      }
    }
    return out;
  },

  async elf(R, size) {
    const cls = await R.u8(4), le = (await R.u8(5)) === 1, is64 = cls === 2;
    const types = { 1: 'Relocatable', 2: 'Executable', 3: 'Shared object', 4: 'Core' };
    const machines = { 3: 'x86', 0x28: 'ARM', 0x3E: 'x86-64', 0xB7: 'AArch64', 0xF3: 'RISC-V' };
    const hdr = is64 ? 64 : 52;
    const type = await R.u16(16, le), mach = await R.u16(18, le);
    const phoff = is64 ? await R.u64(32, le) : await R.u32(28, le);
    const shoff = is64 ? await R.u64(40, le) : await R.u32(32, le);
    const b = is64 ? 52 : 40;
    const phentsize = await R.u16(b + 2, le), phnum = await R.u16(b + 4, le), shentsize = await R.u16(b + 6, le), shnum = await R.u16(b + 8, le), shstrndx = await R.u16(b + 10, le);
    const out = [node('ELF header', 0, hdr, `${is64 ? '64' : '32'}-bit ${le ? 'LE' : 'BE'}, ${types[type] || type}, ${machines[mach] || hexv(mach)}`)];
    if (phnum) out.push(node('Program headers', phoff, phentsize * phnum, String(phnum)));
    if (shnum && shoff + shentsize * shnum <= size) {
      const kids = [];
      const strOff = is64 ? await R.u64(shoff + shstrndx * shentsize + 24, le) : await R.u32(shoff + shstrndx * shentsize + 16, le);
      for (let i = 0; i < Math.min(shnum, 512); i++) {
        const sh = shoff + i * shentsize;
        const nameOff = await R.u32(sh, le);
        const off = is64 ? await R.u64(sh + 24, le) : await R.u32(sh + 16, le);
        const sz = is64 ? await R.u64(sh + 32, le) : await R.u32(sh + 20, le);
        const name = (await R.str(strOff + nameOff, 40)).split('\0')[0] || `#${i}`;
        if (sz && off + sz <= size && (await R.u32(sh + 4, le)) !== 8) kids.push(node(name, off, sz, `${sz} B`));
      }
      out.push(node('Sections', shoff, shentsize * shnum, String(shnum), kids));
    }
    return out;
  },

  async pe(R, size) {
    const out = [node('DOS header', 0, 64, 'MZ')];
    const pe = await R.u32(0x3C, true);
    if (pe + 24 > size || (await R.u32(pe, true)) !== 0x4550) return out;
    const mach = await R.u16(pe + 4, true), nsec = await R.u16(pe + 6, true), optSize = await R.u16(pe + 20, true);
    const machines = { 0x14C: 'x86', 0x8664: 'x86-64', 0xAA64: 'ARM64', 0x1C0: 'ARM' };
    out.push(node('DOS stub', 64, pe - 64));
    out.push(node('PE header', pe, 24, machines[mach] || hexv(mach)));
    const magic = await R.u16(pe + 24, true);
    out.push(node('Optional header', pe + 24, optSize, magic === 0x20B ? 'PE32+' : 'PE32'));
    const st = pe + 24 + optSize, kids = [];
    for (let i = 0; i < Math.min(nsec, 96); i++) {
      const s = st + i * 40;
      const name = (await R.str(s, 8)).replace(/\0+$/, '');
      const raw = await R.u32(s + 16, true), ptr = await R.u32(s + 20, true);
      if (raw && ptr < size) kids.push(node(name || `#${i}`, ptr, Math.min(raw, size - ptr), `${raw} B`));
    }
    out.push(node('Section table', st, nsec * 40, String(nsec), kids));
    return out;
  },

  async mp4(R, size) {
    const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'moof', 'traf', 'mvex']);
    let count = 0;
    const walk = async (start, end, depth) => {
      const list = [];
      for (let o = start; o + 8 <= end && count < MAX_ITEMS; count++) {
        let len = await R.u32(o, false);
        const type = await R.str(o + 4, 4);
        let hdr = 8;
        if (len === 1) { len = await R.u64(o + 8, false); hdr = 16; }
        else if (len === 0) len = end - o;
        if (len < hdr || o + len > end) { list.push(node(type, o, end - o, '…')); break; }
        const kids = CONTAINERS.has(type) && depth < 8 ? await walk(o + hdr, o + len, depth + 1) : undefined;
        list.push(node(type, o, len, `${len} B`, kids));
        o += len;
      }
      return list;
    };
    return walk(0, size, 0);
  },

  async riff(R, size) {
    const form = await R.str(8, 4);
    const out = [node('RIFF header', 0, 12, form)];
    for (let o = 12; o + 8 <= size && out.length < MAX_ITEMS;) {
      const id = await R.str(o, 4), len = await R.u32(o + 4, true);
      let value = `${len} B`;
      if (id === 'fmt ' && form === 'WAVE') value = `${await R.u16(o + 10, true)} ch, ${await R.u32(o + 12, true)} Hz, ${await R.u16(o + 22, true)} bit`;
      out.push(node(id, o, Math.min(8 + len, size - o), value));
      o += 8 + len + (len & 1);
    }
    return out;
  },

  async gzip(R, size) {
    const flags = await R.u8(3), mtime = await R.u32(4, true);
    const out = [node('Header', 0, 10, mtime ? new Date(mtime * 1000).toISOString().slice(0, 19).replace('T', ' ') : '')];
    let o = 10;
    if (flags & 4) o += 2 + await R.u16(10, true);
    if (flags & 8) { const s = await R.str(o, 256); const z = s.indexOf('\0'); out.push(node('File name', o, z + 1, s.slice(0, z))); o += z + 1; }
    out.push(node('Compressed data', o, size - 8 - o));
    out.push(node('Trailer (CRC-32, size)', size - 8, 8, `${await R.u32(size - 4, true)} B`));
    return out;
  },
};
