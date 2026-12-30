// ops.js
// Pure image operations: decoding (incl. HEIC), rendering a document at any
// size, and encoding to PNG, JPEG, WebP, AVIF and ICO. Metadata handling for
// JPEG (keep camera info, drop location) lives here too.

import { applyAdjustments, boxBlurRGBA } from './pixels.js';
import { drawObjects, makeMapping } from './objects.js';
import { upng, libheif } from './lib.js';
import { decodeTiffOrRaw, isRawContainer } from './raw.js';

// ─── Formats ──────────────────────────────────────────────────────────────────

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true, alpha: false },
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false, alpha: true },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true, alpha: true },
  avif: { mime: 'image/avif', ext: 'avif', label: 'AVIF', lossy: true, alpha: true },
  ico: { mime: 'image/x-icon', ext: 'ico', label: 'ICO', lossy: false, alpha: true },
};

export function formatFromMime(mime) {
  return Object.keys(FORMATS).find(k => FORMATS[k].mime === mime) || null;
}

export function sniffMime(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'image/x-icon';
  const ascii = (s, e) => String.fromCharCode(...b.slice(s, e));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (isRawContainer(b)) return 'image/x-raw';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (/avi[fs]/.test(brand)) return 'image/avif';
    if (/hei[cxsm]|hev[cx]|mif1|msf1/.test(brand)) return 'image/heic';
  }
  if (ascii(0, 5) === '<?xml' || ascii(0, 4) === '<svg') return 'image/svg+xml';
  if ((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d)) return 'image/tiff';
  return null;
}

export const isImageName = name => /\.(jpe?g|jfif|png|gif|webp|avif|heic|heif|bmp|ico|svg|tiff?|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i.test(name || '');

// ─── Canvas helpers ───────────────────────────────────────────────────────────

export function newCanvas(w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export async function canvasToBlob(canvas, type, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('Encoding failed'))), type, quality));
}

const PREVIEW_MAX = 2400;

/**
 * Decode image bytes. Returns the full bitmap (EXIF orientation applied), a smaller
 * preview bitmap for fast screen work, and the upright size.
 */
export async function decodeImage(bytes, mime, name = '') {
  let bitmap;
  const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (err) {
    if (mime === 'image/tiff' || mime === 'image/x-raw') bitmap = await decodeTiffOrRaw(bytes, name);
    else if (mime === 'image/heic' || mime === 'image/avif') bitmap = await decodeHeif(bytes);
    else if (mime === 'image/svg+xml') bitmap = await decodeViaImg(blob);
    else throw err;
  }
  const { width, height } = bitmap;
  let preview = bitmap;
  const k = PREVIEW_MAX / Math.max(width, height);
  if (k < 1) {
    preview = await createImageBitmap(bitmap, { resizeWidth: Math.round(width * k), resizeHeight: Math.round(height * k), resizeQuality: 'high' });
  }
  return { bitmap, preview, width, height };
}

async function decodeViaImg(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
    const c = newCanvas(w, h);
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return createImageBitmap(c);
  } finally { URL.revokeObjectURL(url); }
}

/** HEIC/HEIF (iPhone photos) through libheif compiled to WebAssembly. */
export async function decodeHeif(bytes) {
  const lib = await libheif();
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(bytes);
  if (!images?.length) throw new Error('No image in HEIC file');
  const image = images[0];
  const w = image.get_width(), h = image.get_height();
  const imageData = new ImageData(w, h);
  await new Promise((resolve, reject) => {
    image.display(imageData, out => (out ? resolve() : reject(new Error('HEIC decoding failed'))));
  });
  for (const im of images) im.free?.();
  decoder.decoder && lib._free?.(decoder.decoder);
  return createImageBitmap(imageData);
}

// ─── Rendering ────────────────────────────────────────────────────────────────

/**
 * Render a document.
 * @param {PhotoDoc} doc
 * @param {object} o
 *   width, height   target size in pixels (defaults to the output size)
 *   region          'crop' (default) or 'full' (the whole oriented image, for the crop tool)
 *   adjust          apply adjustments (default true)
 *   overlays        draw overlays (default true)
 *   skip            id of an overlay to leave out (while it is being edited)
 *   canvas          canvas to draw into (resized as needed)
 *   fast            use the preview bitmap when it has enough pixels
 *   background      fill colour under transparent areas
 *   raw             the untouched photo: no cutout, retouching or backdrop
 *   placeholders    mark empty photo frames (screen only)
 */
export function renderDoc(doc, o = {}) {
  const { W, H } = doc.oriented;
  const region = o.region === 'full' ? { x: 0, y: 0, w: W, h: H } : doc.cropPx();
  const size = doc.outputSize;
  let w = Math.max(1, Math.round(o.width ?? (o.region === 'full' ? W : size.w)));
  let h = Math.max(1, Math.round(o.height ?? (o.region === 'full' ? H : size.h)));
  const canvas = o.canvas || newCanvas(w, h);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (o.background) { ctx.fillStyle = o.background; ctx.fillRect(0, 0, w, h); }

  // Pick the source: the preview bitmap is enough when the target is not larger than it
  const k = w / region.w;
  const usePreview = o.fast !== false && doc.preview !== doc.bitmap && k * Math.max(doc.naturalWidth, doc.naturalHeight) <= Math.max(doc.preview.width, doc.preview.height) * 1.02;
  const plain = usePreview ? doc.preview : doc.bitmap;
  const src = o.raw ? plain : composed(doc, plain);
  const sk = src.width / doc.naturalWidth;

  drawOriented(ctx, doc, src, sk, region, w, h);

  // In a template design the adjustments belong to the pictures on it (see objects.js)
  if (o.adjust !== false && doc.hasAdjustments && !doc.template) {
    const img = ctx.getImageData(0, 0, w, h);
    applyAdjustments(img, doc.adjustments, k);
    ctx.putImageData(img, 0, 0);
  }
  if (!o.raw && doc.cutout?.shadow) castShadow(ctx, w, h);
  if (!o.raw && doc.backdrop) drawBackdrop(ctx, doc, region, w, h, o.adjust !== false);
  if (o.overlays !== false && doc.objects.length) {
    const M = makeMapping(doc, region, w, h);
    drawObjects(ctx, doc, M, { skip: o.skip, noWatermark: o.region === 'full', adjust: o.adjust !== false, placeholders: o.placeholders });
  }
  return canvas;
}

/** Draw the photo, rotated and flipped, so that region fills the w × h canvas. */
function drawOriented(ctx, doc, src, sk, region, w, h) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  toOriginalPixels(ctx, doc, region, w, h);
  ctx.drawImage(src, 0, 0, src.width / sk, src.height / sk);
  ctx.restore();
}

/** Set up ctx so that drawing in original pixels lands in the right place of the w × h view of region. */
export function toOriginalPixels(ctx, doc, region, w, h) {
  const { W, H } = doc.oriented;
  ctx.scale(w / region.w, h / region.h);
  ctx.translate(-region.x, -region.y);
  ctx.translate(W / 2, H / 2);
  if (doc.straighten) { ctx.rotate(doc.straighten * Math.PI / 180); ctx.scale(doc.straightenZoom, doc.straightenZoom); }
  ctx.scale(doc.flipH ? -1 : 1, doc.flipV ? -1 : 1);
  ctx.rotate(doc.rotation * Math.PI / 180);
  ctx.translate(-doc.naturalWidth / 2, -doc.naturalHeight / 2);
}

/**
 * The photo with its retouched patches and cutout applied, at the size of src.
 * The last result per size is kept, so sliders and overlays don't redo the work.
 */
function composed(doc, src) {
  if (!doc.patches.length && !doc.cutout) return src;
  const slot = src === doc.preview ? 'preview' : 'full';
  const key = JSON.stringify([doc.patches.map(p => p.asset), doc.cutout && [doc.cutout.asset, doc.cutout.strokes]]);
  doc.composites ||= {};
  if (doc.composites[slot]?.key === key) return doc.composites[slot].canvas;
  const canvas = doc.composites[slot]?.canvas || newCanvas(src.width, src.height);
  const ctx = canvas.getContext('2d');
  const k = src.width / doc.naturalWidth;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0);
  drawPatches(ctx, doc, k);
  if (doc.cutout) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas(doc, canvas.width, canvas.height), 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  doc.composites[slot] = { key, canvas };
  return canvas;
}

function drawPatches(ctx, doc, k) {
  for (const p of doc.patches) ctx.drawImage(doc.assets.get(p.asset).bitmap, p.x * k, p.y * k, p.w * k, p.h * k);
}

/** The photo with retouching but without cutout, on a canvas at most maxSide px long (or a detail of it). */
export function photoPixels(doc, { x = 0, y = 0, w = doc.naturalWidth, h = doc.naturalHeight, outW, outH }) {
  const c = newCanvas(outW, outH);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(c.width / w, c.height / h);
  ctx.translate(-x, -y);
  const src = c.width / w <= doc.preview.width / doc.naturalWidth ? doc.preview : doc.bitmap;
  ctx.drawImage(src, 0, 0, doc.naturalWidth, doc.naturalHeight);
  drawPatches(ctx, doc, 1);
  return c;
}

/** The cutout mask (opaque = keep) with the brush corrections, at the given size. */
function maskCanvas(doc, w, h) {
  const c = newCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(doc.assets.get(doc.cutout.asset).bitmap, 0, 0, w, h);
  const k = w / doc.naturalWidth;
  for (const s of doc.cutout.strokes) {
    ctx.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
    strokePath(ctx, s, k);
  }
  return c;
}

/** Paint a brush stroke given in original pixels. */
export function strokePath(ctx, s, k, color = '#fff') {
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = s.size * k;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  const [x0, y0] = s.points[0];
  if (s.points.length === 1) { ctx.arc(x0 * k, y0 * k, s.size * k / 2, 0, Math.PI * 2); ctx.fill(); return; }
  ctx.moveTo(x0 * k, y0 * k);
  for (const [x, y] of s.points.slice(1)) ctx.lineTo(x * k, y * k);
  ctx.stroke();
}

/** A soft shadow under everything opaque that is already on the canvas. */
function castShadow(ctx, w, h) {
  const copy = newCanvas(w, h);
  copy.getContext('2d').drawImage(ctx.canvas, 0, 0);
  const u = Math.min(w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  // Only the shadow lands on the canvas; the picture casting it is drawn outside
  ctx.shadowColor = 'rgba(0,0,0,.38)';
  ctx.shadowBlur = u * 0.045;
  ctx.shadowOffsetX = w * 2;
  ctx.shadowOffsetY = u * 0.022;
  ctx.drawImage(copy, -w * 2, 0);
  ctx.restore();
}

/**
 * Fill the area behind the picture. doc.backdrop is one of
 *   {type: 'color', color}, {type: 'gradient', from, to, angle}, {type: 'image', asset},
 *   {type: 'blur', amount}  (the photo itself, out of focus)
 */
function drawBackdrop(ctx, doc, region, w, h, adjust) {
  const b = doc.backdrop;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  if (b.type === 'color') { ctx.fillStyle = b.color; ctx.fillRect(0, 0, w, h); }
  if (b.type === 'gradient') {
    const a = (b.angle ?? 135) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const l = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    const g = ctx.createLinearGradient(w / 2 - dx * l, h / 2 - dy * l, w / 2 + dx * l, h / 2 + dy * l);
    g.addColorStop(0, b.from); g.addColorStop(1, b.to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  const asset = b.type === 'image' && doc.assets.get(b.asset);
  if (asset) {
    const s = Math.max(w / asset.w, h / asset.h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(asset.bitmap, (w - asset.w * s) / 2, (h - asset.h * s) / 2, asset.w * s, asset.h * s);
  }
  if (b.type === 'blur') {
    const k = Math.min(1, 480 / Math.max(w, h));
    const c = newCanvas(w * k, h * k);
    const cx = c.getContext('2d', { willReadFrequently: true });
    drawOriented(cx, doc, doc.preview, doc.preview.width / doc.naturalWidth, region, c.width, c.height);
    const img = cx.getImageData(0, 0, c.width, c.height);
    if (adjust && doc.hasAdjustments) applyAdjustments(img, doc.adjustments, c.width / region.w);
    boxBlurRGBA(img.data, c.width, c.height, Math.max(1, Math.round((b.amount ?? 0.4) * 0.06 * Math.min(c.width, c.height))), 3);
    cx.putImageData(img, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, 0, 0, w, h);
  }
  ctx.restore();
}

// ─── Encoding ─────────────────────────────────────────────────────────────────

const supportCache = {};
/** Whether this browser can encode the format (Safari can't write WebP; few browsers write AVIF). */
export async function canEncode(fmt) {
  if (fmt === 'jpeg' || fmt === 'png' || fmt === 'ico') return true;
  if (fmt in supportCache) return supportCache[fmt];
  try {
    const c = newCanvas(2, 2);
    c.getContext('2d').fillRect(0, 0, 1, 1);
    const blob = await canvasToBlob(c, FORMATS[fmt].mime, 0.8);
    supportCache[fmt] = blob.type === FORMATS[fmt].mime;
  } catch { supportCache[fmt] = false; }
  return supportCache[fmt];
}

function hasAlpha(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/**
 * Encode a rendered canvas.
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas
 * @param {object} o  format ('jpeg'|'png'|'webp'|'avif'|'ico'), quality (0–1),
 *                    colors (PNG: 0 = lossless, 2–256 = reduce colours), background (JPEG)
 * @returns {Promise<Uint8Array>}
 */
export async function encodeCanvas(canvas, o) {
  const fmt = o.format;
  if (fmt === 'ico') return encodeIco(canvas);
  if (fmt === 'png') {
    if (o.colors) return encodePngUpng(canvas, o.colors);
    return new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer());
  }
  let src = canvas;
  if (fmt === 'jpeg') {
    // JPEG has no transparency: put transparent areas on a solid colour
    const flat = newCanvas(canvas.width, canvas.height);
    const ctx = flat.getContext('2d');
    ctx.fillStyle = o.background || '#ffffff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    src = flat;
  }
  const blob = await canvasToBlob(src, FORMATS[fmt].mime, o.quality ?? 0.92);
  if (blob.type !== FORMATS[fmt].mime) throw new Error(`${FORMATS[fmt].label} is not supported by this browser`);
  return new Uint8Array(await blob.arrayBuffer());
}

async function encodePngUpng(canvas, colors) {
  const UPNG = await upng();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const out = UPNG.encode([data.buffer.slice(0)], canvas.width, canvas.height, colors >= 256 ? 256 : colors);
  return new Uint8Array(out);
}

export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/** Windows icon with PNG-compressed entries at the standard sizes (square, centred, transparent padding). */
export async function encodeIco(canvas, sizes = ICO_SIZES) {
  const pngs = [];
  for (const s of sizes) {
    const c = newCanvas(s, s);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const k = Math.min(s / canvas.width, s / canvas.height);
    const w = canvas.width * k, h = canvas.height * k;
    ctx.drawImage(await stepDown(canvas, w, h), (s - w) / 2, (s - h) / 2, w, h);
    pngs.push(new Uint8Array(await (await canvasToBlob(c, 'image/png')).arrayBuffer()));
  }
  const header = 6 + 16 * sizes.length;
  const total = header + pngs.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); dv.setUint16(2, 1, true); dv.setUint16(4, sizes.length, true);
  let off = header;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    out[e] = s >= 256 ? 0 : s; out[e + 1] = s >= 256 ? 0 : s;
    out[e + 2] = 0; out[e + 3] = 0;
    dv.setUint16(e + 4, 1, true); dv.setUint16(e + 6, 32, true);
    dv.setUint32(e + 8, pngs[i].length, true); dv.setUint32(e + 12, off, true);
    out.set(pngs[i], off); off += pngs[i].length;
  });
  return out;
}

/** Downscale in halving steps for a sharp, alias-free small image. */
async function stepDown(canvas, w, h) {
  let cur = canvas;
  while (cur.width / 2 > w && cur.height / 2 > h) {
    const n = newCanvas(cur.width / 2, cur.height / 2);
    const ctx = n.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, n.width, n.height);
    cur = n;
  }
  return cur;
}

// ─── Export a document ────────────────────────────────────────────────────────

/**
 * Full-resolution export.
 * @param {PhotoDoc} doc
 * @param {object} o  format, quality, colors, width/height (override output size), meta ('noGps'|'all'|'none')
 * @returns {Promise<{bytes: Uint8Array, width: number, height: number, mime: string}>}
 */
export async function exportDoc(doc, o) {
  const size = doc.outputSize;
  const width = o.width || size.w, height = o.height || size.h;
  const canvas = renderDoc(doc, { width, height, fast: false });
  let bytes = await encodeCanvas(canvas, o);
  const meta = o.meta ?? doc.meta;
  if (o.format === 'jpeg' && meta !== 'none' && doc.mime === 'image/jpeg') {
    const app1 = cleanExifSegment(doc.sourceBytes, { keepGps: meta === 'all', width, height });
    if (app1) bytes = insertApp1(bytes, app1);
  }
  if (doc.dpi) bytes = setDpi(bytes, o.format, Math.round(doc.dpi * width / doc.cropPx().w));
  return { bytes, width, height, mime: FORMATS[o.format].mime, canvas };
}

/** Write the print resolution into a JPEG (JFIF header) or PNG (pHYs chunk), so it prints at its real size. */
export function setDpi(b, format, dpi) {
  if (format === 'jpeg' && b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a) {
    b[13] = 1; b[14] = b[16] = dpi >> 8; b[15] = b[17] = dpi & 255;
  }
  if (format === 'png') {
    const chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
    const ppm = Math.round(dpi / 0.0254);
    dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4);
    dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    let crc = -1;
    for (let i = 4; i < 17; i++) { crc ^= chunk[i]; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
    dv.setUint32(17, ~crc >>> 0);
    const out = new Uint8Array(b.length + 21);        // right after the 8-byte signature and the 25-byte IHDR
    out.set(b.subarray(0, 33)); out.set(chunk, 33); out.set(b.subarray(33), 54);
    return out;
  }
  return b;
}

/** Smallest JPEG/WebP quality whose file is at most targetBytes (binary search). */
export async function encodeToTarget(canvas, format, targetBytes, { min = 0.05, max = 0.95 } = {}) {
  let lo = min, hi = max, best = null;
  for (let i = 0; i < 9; i++) {
    const q = (lo + hi) / 2;
    const bytes = await encodeCanvas(canvas, { format, quality: q });
    if (bytes.length <= targetBytes) { best = { bytes, quality: q }; lo = q; } else hi = q;
  }
  if (!best) best = { bytes: await encodeCanvas(canvas, { format, quality: min }), quality: min };
  return best;
}

// ─── JPEG metadata ────────────────────────────────────────────────────────────

/** Find the Exif APP1 segment of a JPEG. Returns {start, end} of the segment payload (after length). */
function findExifSegment(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xda || marker === 0xd9) return null;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66 && b[i + 8] === 0 && b[i + 9] === 0) {
      return { start: i + 4, end: i + 2 + len };
    }
    i += 2 + len;
  }
  return null;
}

/** Whether the JPEG carries GPS coordinates. */
export function hasGps(bytes) {
  const seg = bytes && findExifSegment(bytes);
  if (!seg) return false;
  const t = parseTiff(bytes.slice(seg.start + 6, seg.end));
  return !!t?.gps;
}

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function parseTiff(t) {
  if (t.length < 8) return null;
  const le = t[0] === 0x49;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const ifd0 = u32(4);
  if (ifd0 + 2 > t.length) return null;
  const entries = off => {
    const n = u16(off), list = [];
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12;
      if (e + 12 > t.length) break;
      list.push({ at: e, tag: u16(e), type: u16(e + 2), count: u32(e + 4), value: u32(e + 8) });
    }
    return list;
  };
  const e0 = entries(ifd0);
  const gps = e0.find(e => e.tag === 0x8825);
  const exif = e0.find(e => e.tag === 0x8769);
  return { le, dv, u16, u32, ifd0, e0, gps: gps?.value, exifIfd: exif?.value, entries };
}

/**
 * A copy of the original Exif block made safe for the edited picture:
 * orientation reset to upright (the pixels are already upright), the size updated,
 * the embedded thumbnail (which would still show the unedited photo) removed,
 * and GPS removed unless keepGps.
 */
export function cleanExifSegment(src, { keepGps = false, width, height } = {}) {
  const seg = findExifSegment(src);
  if (!seg) return null;
  const payload = src.slice(seg.start, seg.end);          // "Exif\0\0" + TIFF
  const t = payload.subarray(6);
  const p = parseTiff(t);
  if (!p) return null;
  const { dv, le, u16, u32, entries } = p;
  const set16 = (o, v) => dv.setUint16(o, v, le), set32 = (o, v) => dv.setUint32(o, v, le);
  const zero = (o, n) => { if (o >= 0 && o + n <= t.length) t.fill(0, o, o + n); };
  const wipeIfd = off => {
    if (!off || off + 2 > t.length) return;
    for (const e of entries(off)) {
      const n = (TYPE_SIZE[e.type] || 1) * e.count;
      if (n > 4) zero(e.value, n);
    }
    zero(off + 2, u16(off) * 12);
    set16(off, 0);
  };
  for (const e of p.e0) {
    if (e.tag === 0x0112) set16(e.at + 8, 1);              // Orientation: upright
    if (e.tag === 0x8825 && !keepGps) wipeIfd(e.value);    // GPS IFD emptied and its values zeroed
  }
  if (p.exifIfd && p.exifIfd + 2 <= t.length) {
    for (const e of entries(p.exifIfd)) {
      if (e.tag === 0xa002 || e.tag === 0xa003) {           // PixelX/YDimension
        const v = e.tag === 0xa002 ? width : height;
        if (e.type === 3) set16(e.at + 8, Math.min(65535, v)); else set32(e.at + 8, v);
      }
    }
  }
  // IFD1 (thumbnail): wipe the thumbnail image and unlink it
  const next = p.ifd0 + 2 + u16(p.ifd0) * 12;
  if (next + 4 <= t.length) {
    const ifd1 = u32(next);
    if (ifd1 && ifd1 + 2 <= t.length) {
      const e1 = entries(ifd1);
      const off = e1.find(e => e.tag === 0x0201)?.value, len = e1.find(e => e.tag === 0x0202)?.value;
      if (off && len) zero(off, len);
      wipeIfd(ifd1);
    }
    set32(next, 0);
  }
  return payload;
}

/** Insert an APP1 segment right after the SOI (and any JFIF APP0) of a JPEG. */
function insertApp1(jpeg, payload) {
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + ((jpeg[4] << 8) | jpeg[5]);
  const len = payload.length + 2;
  if (len > 0xffff) return jpeg;
  const out = new Uint8Array(jpeg.length + len + 2);
  out.set(jpeg.subarray(0, at), 0);
  out.set([0xff, 0xe1, len >> 8, len & 0xff], at);
  out.set(payload, at + 4);
  out.set(jpeg.subarray(at), at + 4 + payload.length);
  return out;
}

// ─── Batch ────────────────────────────────────────────────────────────────────

/**
 * Convert one file: decode, optionally fit within maxSide, encode.
 * Metadata is always removed (the pixels are re-encoded and nothing else is copied)
 * unless keepCamera is set and the input and output are JPEG.
 */
export async function convertFile(bytes, { format, quality, maxSide, colors, keepCamera = false, name = '', adjustments = null }) {
  const mime = sniffMime(bytes);
  const img = await decodeImage(bytes, mime, name);
  let w = img.width, h = img.height;
  if (maxSide && Math.max(w, h) > maxSide) { const k = maxSide / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
  const canvas = newCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(await stepDown(img.bitmap, w, h), 0, 0, w, h);
  if (adjustments) {
    const px = ctx.getImageData(0, 0, w, h);
    applyAdjustments(px, adjustments, w / img.width);
    ctx.putImageData(px, 0, 0);
  }
  img.bitmap.close?.();
  if (img.preview !== img.bitmap) img.preview.close?.();
  let out = await encodeCanvas(canvas, { format, quality, colors });
  if (keepCamera && format === 'jpeg' && mime === 'image/jpeg') {
    const app1 = cleanExifSegment(bytes, { keepGps: false, width: w, height: h });
    if (app1) out = insertApp1(out, app1);
  }
  return { bytes: out, width: w, height: h };
}

export const stem = name => (name || 'image').replace(/\.[a-z0-9]{2,5}$/i, '');
