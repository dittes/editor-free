// formats.js
// Reading and writing files: OpenRaster (.ora, the app's own format, also opened by Krita, GIMP and
// MyPaint), Photoshop (.psd) and pictures (PNG, JPEG, WebP) with the print resolution stored inside.

import { DrawDoc, BLENDS, MAX_SIDE, MAX_PIXELS, maxLayers, defaultGuides } from './doc.js';
import { makeCanvas, cropCanvas, scaleCanvas, toBlob, imageToCanvas } from './canvas.js';
import { fflate, agPsd } from './lib.js';
import { t } from './i18n.js';

const u8 = async blob => new Uint8Array(await blob.arrayBuffer());
const enc = s => new TextEncoder().encode(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export const stem = name => (name || '').replace(/\.(ora|psd|png|jpe?g|webp|gif|bmp|avif|svg)$/i, '') || t('Drawing');

export function checkSize(w, h) {
  if (!(w >= 1 && h >= 1) || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) throw new Error(t('This picture is too large ({w} × {h} px).', { w, h }));
}

// ─── OpenRaster ───────────────────────────────────────────────────────────────

/** PNG of one layer, cropped to its content and kept until the layer changes. */
async function encodeLayer(doc, layer) {
  if (layer.enc && layer.enc.version === layer.version && layer.enc.canvas === layer.canvas) return layer.enc;
  const version = layer.version, canvas = layer.canvas;
  const r = doc.contentBounds(layer) || { x: 0, y: 0, w: 1, h: 1 };
  const bytes = await u8(await toBlob(cropCanvas(canvas, r)));
  return (layer.enc = { version, canvas, bytes, x: r.x, y: r.y });
}

export async function writeOra(doc, { lapse = true } = {}) {
  const { zipSync } = await fflate();
  const layers = [...doc.layers], { w, h, bg, dpi } = doc, props = layers.map(l => l.props());
  const meta = { app: 'drawingstudio', version: 1, dpi, bg, active: layers.findIndex(l => l.id === doc.activeId), guides: doc.guides, layers: props };
  const merged = doc.render();
  const files = { mimetype: [enc('image/openraster'), { level: 0 }] };
  const put = (name, data, level = 0) => { files[name] = [data, { level }]; };
  const rows = [];
  for (let i = 0; i < layers.length; i++) {
    const e = await encodeLayer(doc, layers[i]), p = props[i], file = `data/layer${String(i).padStart(3, '0')}.png`;
    put(file, e.bytes);
    rows.unshift(`<layer name="${esc(p.name)}" src="${file}" x="${e.x}" y="${e.y}" opacity="${+p.opacity.toFixed(4)}" visibility="${p.visible ? 'visible' : 'hidden'}" composite-op="${BLENDS.find(b => b[0] === p.blend)?.[3] || 'svg:src-over'}"${p.locked ? ' edit-locked="true"' : ''}${layers[i].id === doc.activeId ? ' selected="true"' : ''}/>`);
  }
  if (bg) {
    const c = makeCanvas(w, h), x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    put('data/background.png', await u8(await toBlob(c)));
    rows.push(`<layer name="${esc(t('Background'))}" src="data/background.png" x="0" y="0" opacity="1" visibility="visible" composite-op="svg:src-over"/>`);
  }
  put('stack.xml', enc(`<?xml version="1.0" encoding="UTF-8"?>\n<image version="0.0.3" w="${w}" h="${h}" xres="${dpi}" yres="${dpi}"><stack>${rows.join('')}</stack></image>`), 6);
  put('mergedimage.png', await u8(await toBlob(merged)));
  const s = Math.min(1, 256 / Math.max(w, h));
  put('Thumbnails/thumbnail.png', await u8(await toBlob(scaleCanvas(merged, w * s, h * s))));
  if (lapse && doc.lapse.length) {
    meta.lapse = doc.lapse.length;
    for (let i = 0; i < meta.lapse; i++) put(`editorfree/timelapse/${String(i).padStart(4, '0')}.jpg`, await u8(doc.lapse[i]));
  }
  put('editorfree/drawing.json', enc(JSON.stringify(meta)), 6);
  return zipSync(files);
}

async function decode(bytes, type = 'image/png') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try { const img = new Image(); img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export async function readOra(bytes, name) {
  const { unzipSync } = await fflate();
  const files = unzipSync(bytes);
  if (!files['stack.xml']) throw new Error(t('This is not an OpenRaster file.'));
  const text = f => new TextDecoder().decode(files[f]);
  const xml = new DOMParser().parseFromString(text('stack.xml'), 'application/xml'), root = xml.querySelector('image');
  const w = +root?.getAttribute('w'), h = +root?.getAttribute('h');
  checkSize(w, h);
  let meta = null;
  try { const m = files['editorfree/drawing.json'] && JSON.parse(text('editorfree/drawing.json')); if (m?.app === 'drawingstudio') meta = m; } catch { /* drawn in another app */ }
  const doc = new DrawDoc(name, w, h, { dpi: meta?.dpi || +root.getAttribute('xres') || 72, bg: null });
  const flat = [];
  const walk = (node, op, vis) => {
    for (const n of [...node.children].reverse()) {
      const o = op * +(n.getAttribute('opacity') ?? 1), v = vis && n.getAttribute('visibility') !== 'hidden';
      if (n.tagName === 'stack') walk(n, o, v);
      else if (n.tagName === 'layer') flat.push({ n, o, v });
    }
  };
  const stack = root.querySelector(':scope > stack');
  if (stack) walk(stack, 1, true);
  let k = 0;
  for (const { n, o, v } of flat) {
    const src = n.getAttribute('src');
    if (meta?.bg && src === 'data/background.png') { doc.bg = /^#[0-9a-f]{6}$/i.test(meta.bg) ? meta.bg : '#ffffff'; continue; }
    const mode = BLENDS.find(b => b[3] === n.getAttribute('composite-op'))?.[0] || 'source-over', extra = meta?.layers?.[k++] || {};
    const layer = doc.makeLayer(n.getAttribute('name') || t('Layer {n}', { n: doc.layers.length + 1 }), { opacity: Math.max(0, Math.min(1, o || 0)), visible: v, blend: mode, locked: n.getAttribute('edit-locked') === 'true', clip: !!extra.clip, alphaLock: !!extra.alphaLock });
    if (files[src]) layer.ctx.drawImage(await decode(files[src]), +n.getAttribute('x') || 0, +n.getAttribute('y') || 0);
    doc.layers.push(layer);
    if (n.getAttribute('selected') === 'true') doc.activeId = layer.id;
  }
  if (!doc.layers.length) doc.layers.push(doc.makeLayer(t('Layer {n}', { n: 1 })));
  doc.activeId ||= doc.layers.at(-1).id;
  if (meta?.guides) doc.guides = { ...defaultGuides(w, h), ...meta.guides };
  if (meta?.lapse) for (let i = 0; i < meta.lapse; i++) { const f = files[`editorfree/timelapse/${String(i).padStart(4, '0')}.jpg`]; if (f) doc.lapse.push(new Blob([f], { type: 'image/jpeg' })); }
  return doc;
}

// ─── Photoshop ────────────────────────────────────────────────────────────────

export async function writePsdFile(doc) {
  const { writePsd } = await agPsd();
  const children = [];
  if (doc.bg) {
    const c = makeCanvas(doc.w, doc.h), x = c.getContext('2d');
    x.fillStyle = doc.bg; x.fillRect(0, 0, doc.w, doc.h);
    children.push({ name: t('Background'), canvas: c, left: 0, top: 0, opacity: 1, blendMode: 'normal' });
  }
  for (const l of doc.layers) {
    const r = doc.contentBounds(l);
    children.push({ name: l.name, left: r?.x || 0, top: r?.y || 0, ...(r ? { canvas: cropCanvas(l.canvas, r) } : {}), opacity: l.opacity, hidden: !l.visible, blendMode: BLENDS.find(b => b[0] === l.blend)?.[2] || 'normal', clipping: l.clip, transparencyProtected: l.alphaLock });
  }
  const res = { horizontalResolution: doc.dpi, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches', verticalResolution: doc.dpi, verticalResolutionUnit: 'PPI', heightUnit: 'Inches' };
  return new Uint8Array(writePsd({ width: doc.w, height: doc.h, children, canvas: doc.render(), imageResources: { resolutionInfo: res } }, { generateThumbnail: false, noBackground: true }));
}

export async function readPsdFile(bytes, name) {
  const { readPsd } = await agPsd();
  const psd = readPsd(bytes, { skipThumbnail: true, skipLinkedFilesData: true, logMissingFeatures: false });
  checkSize(psd.width, psd.height);
  const doc = new DrawDoc(name, psd.width, psd.height, { dpi: Math.round(psd.imageResources?.resolutionInfo?.horizontalResolution) || 72, bg: null });
  const room = maxLayers(doc.w, doc.h);
  let simplified = false;
  const walk = (list, op, vis) => {
    for (const n of list || []) {
      const o = op * (n.opacity ?? 1), v = vis && !n.hidden;
      if (n.children) { if ((n.opacity ?? 1) < 1 || !['pass through', 'normal'].includes(n.blendMode || 'normal') || n.mask) simplified = true; walk(n.children, o, v); continue; }
      if (n.adjustment || n.effects || n.vectorFill) simplified = true;
      if (!n.canvas && (n.adjustment || n.vectorFill)) continue;
      if (doc.layers.length >= room) { simplified = true; continue; }
      const mode = BLENDS.find(b => b[2] === (n.blendMode || 'normal'));
      if (!mode) simplified = true;
      const l = doc.makeLayer(n.name || t('Layer {n}', { n: doc.layers.length + 1 }), { opacity: o, visible: v, blend: mode?.[0] || 'source-over', clip: !!n.clipping, alphaLock: !!n.transparencyProtected });
      if (n.canvas) l.ctx.drawImage(n.canvas, n.left || 0, n.top || 0);
      if (n.mask?.canvas && !n.mask.disabled) applyMask(l, n.mask);
      doc.layers.push(l);
    }
  };
  walk(psd.children, 1, true);
  if (!doc.layers.length) { const l = doc.makeLayer(t('Layer {n}', { n: 1 })); if (psd.canvas) l.ctx.drawImage(psd.canvas, 0, 0); doc.layers.push(l); }
  doc.activeId = doc.layers.at(-1).id;
  doc.simplified = simplified;
  return doc;
}

function applyMask(layer, mask) {
  const w = layer.canvas.width, h = layer.canvas.height, c = makeCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  const base = mask.defaultColor ?? 0;
  x.fillStyle = `rgb(${base},${base},${base})`;
  x.fillRect(0, 0, w, h);
  x.drawImage(mask.canvas, mask.left || 0, mask.top || 0);
  const d = x.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = d.data[i];
  x.putImageData(d, 0, 0);
  const lx = layer.ctx;
  lx.globalCompositeOperation = 'destination-in';
  lx.drawImage(c, 0, 0);
  lx.globalCompositeOperation = 'source-over';
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

export async function pictureCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const big = Math.max(img.naturalWidth || 1024, img.naturalHeight || 1024), px = (img.naturalWidth || 1024) * (img.naturalHeight || 1024);
    const limit = Math.min(MAX_SIDE, px > MAX_PIXELS ? Math.floor(big * Math.sqrt(MAX_PIXELS / px)) : MAX_SIDE);
    return imageToCanvas(img, limit);
  } finally { URL.revokeObjectURL(url); }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = b => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Store the resolution (dots per inch) in a PNG or JPEG. */
export function withDpi(bytes, dpi) {
  if (bytes[0] === 0x89) {
    const ppm = Math.round(dpi / 0.0254), chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set(enc('pHYs'), 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, crc32(chunk.subarray(4, 17)));
    const out = new Uint8Array(bytes.length + 21);
    out.set(bytes.subarray(0, 33)); out.set(chunk, 33); out.set(bytes.subarray(33), 54);
    return out;
  }
  if (bytes[0] === 0xff && bytes[2] === 0xff && bytes[3] === 0xe0 && bytes[6] === 0x4a) {
    const out = bytes.slice(), d = Math.min(65535, Math.round(dpi));
    out[13] = 1; out[14] = d >> 8; out[15] = d & 255; out[16] = d >> 8; out[17] = d & 255;
    return out;
  }
  return bytes;
}

export const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** opts: { format, scale, quality, transparent, only } */
export async function writePicture(doc, { format = 'png', scale = 1, quality = 0.92, transparent = false, crisp = false } = {}) {
  let c = doc.render({ bg: transparent && format !== 'jpg' ? null : doc.bg || (format === 'jpg' ? '#ffffff' : null) });
  if (scale !== 1) c = scaleCanvas(c, doc.w * scale, doc.h * scale, c.width, c.height, !crisp);
  const blob = await toBlob(c, MIME[format], format === 'png' ? undefined : quality);
  if (blob.type !== MIME[format]) throw new Error(t('Your browser cannot write {format} files.', { format: format.toUpperCase() }));
  return withDpi(await u8(blob), doc.dpi * scale);
}

/** Every layer as its own PNG, full size, in a ZIP. */
export async function writeLayerZip(doc) {
  const { zipSync } = await fflate(), files = {};
  for (let i = 0; i < doc.layers.length; i++) {
    const l = doc.layers[i];
    files[`${String(i + 1).padStart(2, '0')} ${l.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 80)}.png`] = [withDpi(await u8(await toBlob(l.canvas)), doc.dpi), { level: 0 }];
  }
  return zipSync(files);
}
