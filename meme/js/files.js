// files.js
// The .meme file (a ZIP with meme.json and the original pictures) and everything that is exported.

import { fflate, anim } from './lib.js';
import { MemeDoc, U } from './doc.js';
import { describe, revive } from './media.js';
import { prepare, renderCanvas, timing } from './render.js';
import { t } from './i18n.js';

const usedAssets = doc => new Set([...doc.panels.map(p => p.asset), ...doc.objects.map(o => o.asset)].filter(Boolean));

export async function writeMeme(doc) {
  // Everything is read before the first await, so the file matches the moment of the call
  const data = JSON.parse(doc.snapshot()), used = [...usedAssets(doc)].map(id => doc.assets.get(id)).filter(Boolean);
  const { zip, strToU8 } = await fflate();
  const files = { 'meme.json': strToU8(JSON.stringify({ app: 'memestudio', version: 1, name: doc.name, ...data, assets: used.map(describe) })) };
  for (const a of used) if (a.bytes) files[`pictures/${a.id}`] = [a.bytes, { level: 0 }];
  return new Promise((res, rej) => zip(files, (err, out) => (err ? rej(err) : res(out))));
}

export async function readMeme(bytes, name, onProgress) {
  const { unzip, strFromU8 } = await fflate();
  const files = await new Promise((res, rej) => unzip(bytes, (err, out) => (err ? rej(err) : res(out))));
  if (!files['meme.json']) throw new Error(t('This is not a Meme Studio file.'));
  const data = JSON.parse(strFromU8(files['meme.json']));
  if (data.app !== 'memestudio' || !Array.isArray(data.panels) || !Array.isArray(data.objects)) throw new Error(t('This is not a Meme Studio file.'));
  const doc = new MemeDoc(name || data.name, data);
  for (const d of data.assets || []) {
    try { doc.assets.set(d.id, await revive(d, files[`pictures/${d.id}`], onProgress)); }
    catch (err) { console.warn('picture missing', d.name, err); }
  }
  doc.savedSnap = doc.snapshot();
  return doc;
}

// ─── Exports ──────────────────────────────────────────────────────────────────

export const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', apng: 'image/png' };
export const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error(t('The picture is too large for this browser.')))), type, q));

/** One finished picture as a blob. Safari writes no WebP: the caller checks blob.type. */
export async function stillBlob(doc, format, { width = doc.out, quality = 0.92, time = 0 } = {}) {
  await prepare(doc);
  return toBlob(await renderCanvas(doc, width, { time }), MIME[format], quality);
}

/** The moments of an animation: count frames of equal length. */
export function schedule(doc, fps) {
  const { dur, fps: native } = timing(doc);
  const rate = Math.min(fps || native, 30);
  // GIF counts in hundredths of a second, so round the delay to 10 ms
  const delay = Math.max(20, Math.round(1000 / rate / 10) * 10);
  const count = Math.max(1, Math.round(dur / delay));
  return { dur, count, delay };
}

export async function movingBlob(doc, format, { width = 480, fps = 0, colors = 256, dither = 'smooth', quality = 0.8, onProgress, signal } = {}) {
  await prepare(doc);
  const { dur, count, delay } = schedule(doc, fps);
  const height = Math.round(doc.height * width / U);
  const lib = await anim();
  const frame = async i => ({ canvas: await renderCanvas(doc, width, { time: (i + 0.5) * dur / count }), delay });
  const opts = { width, height, loop: 0, count, frame, onProgress, signal };
  if (format === 'gif') return lib.encodeGif({ ...opts, colors, dither, tolerance: 4 });
  if (format === 'apng') return lib.encodeApng({ ...opts, colors: 0 });
  return lib.encodeWebp({ ...opts, quality });
}

export async function thumb(doc, width = 220) {
  await prepare(doc);
  const c = await renderCanvas(doc, Math.min(width, width * 1.4 * U / doc.height));
  return c.toDataURL('image/jpeg', 0.75);
}
