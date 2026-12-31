// raw.js
// Reads TIFF scans, and camera RAW files through the full-size JPEG that cameras store inside them.

import { utif } from './lib.js';

const RAW = /\.(dng|cr2|cr3|nef|nrw|arw|srf|sr2|orf|rw2|raf|pef|srw|3fr|rwl)$/i;
export const isRawName = name => RAW.test(name || '');

/** RAW files that don't look like a TIFF: Fujifilm RAF and Canon CR3. */
export function isRawContainer(b) {
  const s = (a, e) => String.fromCharCode(...b.slice(a, e));
  return s(0, 8) === 'FUJIFILM' || (s(4, 8) === 'ftyp' && s(8, 11) === 'crx');
}

/** Tags of the first directory of a TIFF: {orientation, dng, cfa}. */
function firstTags(b) {
  const le = b[0] === 0x49, dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
  try {
    const at = dv.getUint32(4, le), n = dv.getUint16(at, le);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12, tag = dv.getUint16(e, le);
      if (tag === 274) out.orientation = dv.getUint16(e + 8, le);
      if (tag === 50706) out.dng = true;
    }
  } catch { /* damaged directory */ }
  return out;
}

/** The largest ordinary JPEG inside the file: {start, end, w, h, turned} or null. */
export function embeddedJpeg(b) {
  let best = null;
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
    let p = i + 2, w = 0, h = 0, turned = false;
    while (p + 9 < b.length && b[p] === 0xff) {
      const m = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
      if (m === 0xc0 || m === 0xc1 || m === 0xc2) { h = (b[p + 5] << 8) | b[p + 6]; w = (b[p + 7] << 8) | b[p + 8]; }
      if (m === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78) turned = true;      // has its own Exif block
      if (m === 0xda || m === 0xd9 || m === 0xc3 || len < 2) break;                 // c3: the lossless sensor data
      p += 2 + len;
    }
    if (w * h > (best ? best.w * best.h : 0) && b[p + 1] === 0xda) {
      let e = p + 2;
      while (e + 1 < b.length && !(b[e] === 0xff && b[e + 1] === 0xd9)) e++;
      best = { start: i, end: Math.min(b.length, e + 2), w, h, turned };
      i = e;
    }
  }
  return best;
}

const TURN = { 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1], 4: [1, 0, 0, -1], 5: [0, 1, 1, 0], 6: [0, 1, -1, 0], 7: [0, -1, -1, 0], 8: [0, -1, 1, 0] };
/** Turn a picture upright by the Exif orientation number. */
function upright(src, o) {
  const m = TURN[o];
  if (!m) return createImageBitmap(src);
  const swap = o > 4, c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = swap ? src.height : src.width; c.height = swap ? src.width : src.height;
  x.translate(c.width / 2, c.height / 2); x.transform(...m, 0, 0);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  return createImageBitmap(c);
}

/** @returns {Promise<ImageBitmap>} */
export async function decodeTiffOrRaw(bytes, name = '') {
  const tiff = !isRawContainer(bytes), tags = tiff ? firstTags(bytes) : {};
  if (!tiff || tags.dng || isRawName(name)) {
    const j = embeddedJpeg(bytes);
    if (j && Math.max(j.w, j.h) >= 640) {
      const bmp = await createImageBitmap(new Blob([bytes.subarray(j.start, j.end)], { type: 'image/jpeg' }), { imageOrientation: 'from-image' });
      return j.turned ? bmp : upright(bmp, tags.orientation);
    }
    if (!tiff) throw new Error('No picture in this RAW file');
  }
  const UTIF = await utif(), buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  // The largest page: smaller ones are previews
  const pages = UTIF.decode(buffer).filter(p => p.t256 && p.t257).sort((a, b) => b.t256[0] * b.t257[0] - a.t256[0] * a.t257[0]);
  if (!pages.length) throw new Error('No picture in this TIFF file');
  UTIF.decodeImage(buffer, pages[0], pages);
  const { width, height } = pages[0];
  if (!width || !height || width * height > 268e6) throw new Error('This TIFF file is too large');
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(pages[0]).buffer), width, height), 0, 0);
  return upright(c, pages[0].t274?.[0] || 1);
}
