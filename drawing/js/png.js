// png.js
// Layers as PNG without losing colour. Firefox and Safari round half-transparent pixels down when they
// write or read a PNG, so soft edges would get a little darker every time a drawing is saved and opened.
// Where that happens, this file writes and reads the pixels itself; Chrome's own PNGs are exact.

import { makeCanvas, toBlob } from './canvas.js';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

let check = null;
/** True where the browser's own PNG functions keep every pixel. Tried once. */
const exact = () => (check ||= (async () => {
  if (!window.CompressionStream || !window.DecompressionStream) return true;      // nothing better to offer
  const c = makeCanvas(256, 8), x = c.getContext('2d');
  for (let i = 0; i < 256; i++) for (let a = 0; a < 8; a++) { x.fillStyle = `rgba(${i},${255 - i},${(i * 7) % 256},${(a * 31 + 20) / 255})`; x.fillRect(i, a, 1, 1); }
  const back = makeCanvas(256, 8);
  back.getContext('2d').drawImage(await image(await toBlob(c)), 0, 0);
  const a = pixels(c).data, b = pixels(back).data;
  return a.every((v, i) => v === b[i]);
})().catch(() => true));

async function image(blob) {
  const url = URL.createObjectURL(blob);
  try { const img = new Image(); img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function chunk(type, data) {
  const u = new Uint8Array(data.length + 12), v = new DataView(u.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) u[4 + i] = type.charCodeAt(i);
  u.set(data, 8);
  v.setUint32(8 + data.length, crc32(u.subarray(4, 8 + data.length)));
  return u;
}

/** Canvas → PNG bytes. */
export async function encodePng(canvas) {
  if (await exact()) return new Uint8Array(await (await toBlob(canvas)).arrayBuffer());
  const { width: w, height: h } = canvas, { data } = pixels(canvas), row = w * 4, raw = new Uint8Array((row + 1) * h);
  for (let y = 0, o = 0, p = 0; y < h; y++) {      // each pixel as the difference to its left neighbour
    raw[o++] = 1;
    for (let i = 0; i < row; i++, p++) raw[o++] = i < 4 ? data[p] : data[p] - data[p - 4];
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 6;
  const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', head), chunk('IDAT', await through(raw, new CompressionStream('deflate'))), chunk('IEND', new Uint8Array(0))];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** PNG bytes → something drawImage() takes. */
export async function decodePng(bytes) {
  if (!(await exact())) { const c = await unpack(bytes).catch(() => null); if (c) return c; }
  return image(new Blob([bytes], { type: 'image/png' }));
}

/** Reads plain 8-bit RGBA files, the kind every painting app writes for layers; null for all others. */
async function unpack(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), idat = [];
  if (SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const w = v.getUint32(16), h = v.getUint32(20);
  if (bytes[24] !== 8 || bytes[25] !== 6 || bytes[28] !== 0) return null;
  for (let p = 8; p + 12 <= bytes.length;) {
    const n = v.getUint32(p), type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    if (type === 'IDAT') idat.push(bytes.subarray(p + 8, p + 8 + n));
    else if (type === 'iCCP' || type === 'gAMA') return null;      // colours that need converting are the browser's job
    p += n + 12;
  }
  const raw = await through(await new Blob(idat).arrayBuffer(), new DecompressionStream('deflate')), row = w * 4;
  if (raw.length < (row + 1) * h) return null;
  const out = new ImageData(w, h), d = out.data;
  for (let y = 0, s = 0, p = 0; y < h; y++) {
    const f = raw[s++];
    for (let i = 0; i < row; i++, p++) {
      const a = i < 4 ? 0 : d[p - 4], b = y ? d[p - row] : 0;
      let add = 0;
      if (f === 1) add = a;
      else if (f === 2) add = b;
      else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) { const c = i < 4 || !y ? 0 : d[p - row - 4], pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      d[p] = (raw[s++] + add) & 255;
    }
  }
  const c = makeCanvas(w, h);
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}
