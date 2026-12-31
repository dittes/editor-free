// project.js
// A photo with everything still editable: a ZIP with photo.json, the untouched original and the pictures used in it.
// Used for .photo files and for the copy of unsaved work.

import { PhotoDoc } from './doc.js';
import { canvasToBlob, newCanvas, sniffMime, decodeImage } from './ops.js';
import { fflate } from './lib.js';

export const isProject = b => b?.length > 60 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4 && String.fromCharCode(...b.slice(30, 40)) === 'photo.json';

async function assetBytes(a) {
  if (a.bytes) return a.bytes;
  if (!a.packed) {
    const c = newCanvas(a.w, a.h);
    c.getContext('2d').drawImage(a.bitmap, 0, 0);
    a.packed = new Uint8Array(await (await canvasToBlob(c, 'image/png')).arrayBuffer());
  }
  return a.packed;
}

/** Ids of the pictures that a state refers to. */
const used = state => new Set([...JSON.stringify(state || {}).matchAll(/"(a[0-9a-z]{8,})"/g)].map(m => m[1]));

export async function writeProject(doc) {
  const { zipSync, strToU8 } = await fflate(), state = doc.snapshot();
  const ids = new Set([...used(state), ...used(doc.initial)]), assets = [], files = {};
  for (const [id, a] of [...doc.assets]) {
    if (!ids.has(id)) continue;
    const bytes = await assetBytes(a);
    assets.push({ id, mime: a.bytes ? a.mime : 'image/png' });
    files[`pictures/${id}`] = [bytes, { level: 0 }];
  }
  const json = { app: 'photostudio', version: 1, name: doc.name, source: doc.sourceName, mime: doc.mime, template: doc.template, guide: doc.guide, dpi: doc.dpi, initial: doc.initial, state, assets };
  return zipSync({ 'photo.json': [strToU8(JSON.stringify(json)), { level: 6 }], original: [doc.sourceBytes, { level: 0 }], ...files });
}

export async function readProject(bytes) {
  const { unzipSync, strFromU8 } = await fflate(), z = unzipSync(bytes), json = JSON.parse(strFromU8(z['photo.json']));
  if (json.app !== 'photostudio' || !z.original || !json.state) throw new Error('Not a Photo Studio file');
  const doc = await PhotoDoc.open(z.original, String(json.source || json.name || 'photo'));
  doc.name = String(json.name || 'photo');
  for (const a of json.assets || []) {
    const b = z[`pictures/${a.id}`];
    if (!b) continue;
    const img = await decodeImage(b, sniffMime(b));
    if (img.preview !== img.bitmap) img.preview.close?.();
    doc.assets.set(a.id, { bytes: b, mime: a.mime, bitmap: img.bitmap, w: img.width, h: img.height });
  }
  const blank = doc.snapshot(), state = { ...blank, ...json.state, adjustments: { ...blank.adjustments, ...json.state.adjustments } };
  // A reference to a missing picture would stop every drawing step
  state.patches = (state.patches || []).filter(p => doc.assets.has(p.asset));
  if (state.cutout && !doc.assets.has(state.cutout.asset)) state.cutout = null;
  state.objects = (state.objects || []).filter(o => o.type !== 'watermark' || !o.asset || doc.assets.has(o.asset));
  for (const o of state.objects) if (o.type === 'image' && o.asset && !doc.assets.has(o.asset)) o.asset = null;
  doc.restore(state);
  Object.assign(doc, { template: json.template || null, guide: json.guide || null, dpi: json.dpi || 0, initial: json.initial || null });
  if (doc.template) doc.exif = {};
  return doc;
}
