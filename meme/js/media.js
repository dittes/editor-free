// media.js
// The pictures of a meme: photos, animated GIF, WebP and APNG files, short video clips and the
// built-in drawings. Everything ends up as something a canvas can draw at a point in time.

import { anim } from './lib.js';
import { scene, sticker } from './art.js';
import { uid } from './doc.js';
import { t } from './i18n.js';

const MAX_SIDE = 4096, MAX_ANIM_PIXELS = 90e6;
export const MAX_SECONDS = 15;
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

function svgImage(svg) {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return img.decode().then(() => img);
}

// ─── Built-in art ─────────────────────────────────────────────────────────────

const artCache = new Map();
/** The Image of a sticker or scene, once it is loaded (call loadArt first). */
export const artImage = key => artCache.get(key)?.img || null;
export function loadArt(kind, id) {
  const key = `${kind}:${id}`;
  if (!artCache.has(key)) {
    const src = kind === 'scene' ? scene(id) : sticker(id);
    if (!src) return Promise.resolve(null);
    const entry = { img: null };
    entry.p = svgImage(src).then(img => (entry.img = img));
    artCache.set(key, entry);
  }
  return artCache.get(key).p;
}

export async function artAsset(id) {
  const img = await loadArt('scene', id);
  return { id: uid('a'), kind: 'art', scene: id, bitmap: null, img, w: img.naturalWidth, h: img.naturalHeight };
}

// ─── Files ────────────────────────────────────────────────────────────────────

export const isVideo = f => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name || '');
export const isPicture = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg|apng|heic|heif)$/i.test(f.name || '');

async function stillBitmap(blob, name = '') {
  if (blob.type === 'image/svg+xml' || /\.svg$/i.test(name)) {
    const url = URL.createObjectURL(blob.type === 'image/svg+xml' ? blob : new Blob([blob], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 1000, h = img.naturalHeight || 1000, s = 1600 / Math.max(w, h);
      const c = makeCanvas(w * s, h * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  const bmp = await createImageBitmap(blob);
  const s = MAX_SIDE / Math.max(bmp.width, bmp.height);
  if (s >= 1) return bmp;
  const c = makeCanvas(bmp.width * s, bmp.height * s), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

const withTimes = a => { let at = 0; a.ends = a.frames.map(f => (at += Math.max(20, f.delay || 100))); a.dur = at; return a; };

/** Read a picture file. Moving pictures keep all their frames. */
export async function readPicture(bytes, { name = '', mime = '' } = {}) {
  const blob = new Blob([bytes], { type: mime });
  const base = { id: uid('a'), name, mime, bytes };
  let moving = null;
  const head = bytes.subarray(0, 12);
  const { sniff, decodeAnimation } = await anim();
  if (sniff(head)) {
    try { moving = await decodeAnimation(bytes, { maxPixels: MAX_ANIM_PIXELS }); }
    catch (err) { console.info('not read as an animation', err.message); }
  }
  if (moving?.frames.length > 1) return withTimes({ ...base, kind: 'anim', frames: moving.frames, w: moving.width, h: moving.height });
  const bitmap = moving ? moving.frames[0].canvas : await stillBitmap(blob, name);
  return { ...base, kind: 'image', bitmap, w: bitmap.width, h: bitmap.height };
}

// ─── Video clips ──────────────────────────────────────────────────────────────

const event = (node, ok, ms = 8000) => new Promise((res, rej) => {
  const done = f => { clearTimeout(timer); node.removeEventListener(ok, good); node.removeEventListener('error', bad); f(); };
  const good = () => done(res), bad = () => done(() => rej(new Error(t('This browser cannot play the video.'))));
  const timer = setTimeout(bad, ms);
  node.addEventListener(ok, good); node.addEventListener('error', bad);
});

export async function openVideo(blob) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = URL.createObjectURL(blob);
  try {
    await event(v, 'loadeddata');
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await event(v, 'seeked'); }   // recordings without a length
  } catch (err) { closeVideo(v); throw err; }
  return v;
}
export const closeVideo = v => { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load(); };
export async function seek(v, s) {
  if (Math.abs(v.currentTime - s) < 0.001 && v.readyState >= 2) return;
  const p = event(v, 'seeked');
  v.currentTime = s;
  await p;
}

/** Turn part of a video into frames. */
export async function readClip(bytes, { name, mime, start = 0, len = 3, fps = 12, width = 640, onProgress, signal } = {}) {
  const v = await openVideo(new Blob([bytes], { type: mime }));
  try {
    const end = Math.min(v.duration, start + Math.min(MAX_SECONDS, len));
    const n = Math.max(1, Math.round((end - start) * fps));
    let s = Math.min(1, width / v.videoWidth);
    s = Math.min(s, Math.sqrt(MAX_ANIM_PIXELS / (v.videoWidth * v.videoHeight * n)));
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      await seek(v, Math.min(start + (i + 0.5) / fps, Math.max(0, v.duration - 0.02)));
      const c = makeCanvas(v.videoWidth * s, v.videoHeight * s);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      frames.push({ canvas: c, delay: 1000 / fps });
      onProgress?.((i + 1) / n);
    }
    return withTimes({ id: uid('a'), kind: 'video', name, mime, bytes, start, len, fps, width, frames, w: frames[0].canvas.width, h: frames[0].canvas.height });
  } finally { closeVideo(v); }
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

export const isMoving = a => !!a?.frames && a.frames.length > 1;

/** What to draw for an asset at a time in ms (animations repeat). */
export function frameAt(a, ms) {
  if (!a) return null;
  if (!a.frames) return a.img || a.bitmap;
  const at = ((ms % a.dur) + a.dur) % a.dur;
  let lo = 0, hi = a.ends.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a.ends[m] > at) hi = m; else lo = m + 1; }
  return a.frames[lo].canvas;
}

/** What a saved file needs to bring an asset back, without its bytes. */
export const describe = a => ({ id: a.id, kind: a.kind, scene: a.scene, name: a.name, mime: a.mime, start: a.start, len: a.len, fps: a.fps, width: a.width });
export async function revive(d, bytes, onProgress) {
  const a = d.kind === 'art' ? await artAsset(d.scene) : d.kind === 'video' ? await readClip(bytes, { ...d, onProgress }) : await readPicture(bytes, d);
  a.id = d.id;
  return a;
}
