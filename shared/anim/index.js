// index.js (shared by the editor-free.com apps that make animations)
// Reads and writes animated GIF, APNG and WebP without any library.
//
//   const { width, height, loop, frames } = await decodeAnimation(blobOrBytes);   // frames: [{ canvas, delay }]
//   const blob = await encodeGif({ width, height, count, frame: async i => ({ canvas, delay }), … });
//
// delay is in milliseconds. loop: 0 = forever, 1 = once, n = n times. frame(i) may be asked twice for
// the same number (the first round picks the colours). onProgress(0…1) and an AbortSignal are optional.

import { readGif } from './gif.js';
import { readApng } from './png.js';
import { readWebp, muxWebp } from './webp.js';

const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const breathe = () => new Promise(r => setTimeout(r));

// ─── Reading ──────────────────────────────────────────────────────────────────

/** The kind of file from its first bytes: 'gif', 'png', 'webp' or null. */
export function sniff(b) {
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x89 && b[1] === 0x50) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'webp';
  return null;
}

/**
 * All frames as finished pictures. Returns null for a picture that does not move (except a GIF, which has one frame).
 * maxPixels limits width × height × frames; larger animations are scaled down to fit.
 */
export async function decodeAnimation(input, { maxPixels = Infinity, onProgress } = {}) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input instanceof ArrayBuffer ? input : await input.arrayBuffer());
  const kind = sniff(b), frames = [];
  const scaleFor = (w, h, n) => Math.min(1, Math.sqrt(maxPixels / (w * h * n)));
  const keep = (src, w, h, s, delay) => { const c = makeCanvas(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); frames.push({ canvas: c, delay }); };
  if (kind === 'gif') {
    const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8), full = makeCanvas(w, h), ctx = full.getContext('2d', { willReadFrequently: true });
    let s = 1;
    if (maxPixels < Infinity) s = scaleFor(w, h, readGif(b, () => {}).count);
    const info = readGif(b, (px, delay) => { ctx.putImageData(new ImageData(px, w, h), 0, 0); keep(full, w, h, s, delay); });
    return { kind, width: frames[0].canvas.width, height: frames[0].canvas.height, loop: info.loop, scale: s, frames };
  }
  const a = kind === 'png' ? readApng(b) : kind === 'webp' ? readWebp(b) : null;
  if (!a) return null;
  const s = scaleFor(a.width, a.height, a.frames.length), full = makeCanvas(a.width, a.height), x = full.getContext('2d');
  for (let i = 0; i < a.frames.length; i++) {
    const f = a.frames[i], pic = await createImageBitmap(f.blob);
    const before = f.dispose === 2 ? x.getImageData(f.x, f.y, f.w, f.h) : null;     // only APNG
    if (!f.blend) x.clearRect(f.x, f.y, f.w, f.h);
    x.drawImage(pic, f.x, f.y);
    pic.close?.();
    keep(full, a.width, a.height, s, f.delay);
    if (f.dispose === 1) x.clearRect(f.x, f.y, f.w, f.h);
    else if (before) x.putImageData(before, f.x, f.y);
    onProgress?.((i + 1) / a.frames.length);
  }
  return { kind, width: frames[0].canvas.width, height: frames[0].canvas.height, loop: a.loop, scale: s, frames };
}

// ─── Writing ──────────────────────────────────────────────────────────────────

const pixelsOf = (f, w, h, scratch) => {
  if (f.data) return new Uint8ClampedArray(f.data.data || f.data);
  scratch.ctx.clearRect(0, 0, w, h);
  scratch.ctx.drawImage(f.canvas, 0, 0, w, h);
  return scratch.ctx.getImageData(0, 0, w, h).data;
};

async function inWorker({ kind, width, height, loop, count, frame, colors, shared, onProgress, signal, options }) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const waiting = new Map(), c = makeCanvas(width, height), scratch = { ctx: c.getContext('2d', { willReadFrequently: true }) };
  let next = 0, dead = null;
  const fail = err => { dead = err; for (const w of waiting.values()) w.reject(err); waiting.clear(); };
  worker.onmessage = e => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.error) w?.reject(new Error(e.data.error)); else w?.resolve(e.data); };
  worker.onerror = e => fail(new Error(e.message || 'worker'));
  const stop = () => fail(new DOMException('Stopped', 'AbortError'));
  signal?.addEventListener('abort', stop, { once: true });
  const send = (op, m = {}, move = []) => { if (dead) return Promise.reject(dead); const id = next++; return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); worker.postMessage({ op, id, ...m }, move); }); };
  try {
    if (signal?.aborted) stop();
    if (shared) {
      // Look at up to 24 frames to choose colours for the whole animation
      const looks = Math.min(count, 24), step = Math.max(1, Math.floor(width * height * looks / 3e6)) | 1;
      for (let k = 0; k < looks; k++) {
        const data = pixelsOf(await frame(looks === 1 ? 0 : Math.round(k * (count - 1) / (looks - 1))), width, height, scratch);
        await send('sample', { data, step }, [data.buffer]);
        onProgress?.(0.15 * (k + 1) / looks);
      }
    }
    await send('start', { kind, colors, options: { width, height, loop, ...options } });
    let last = null;
    for (let i = 0; i < count; i++) {
      const f = await frame(i), data = pixelsOf(f, width, height, scratch);
      const sent = send('frame', { data, delay: f.delay }, [data.buffer]);
      sent.catch(() => {});
      if (last) await last;                  // one frame ahead, so page and worker both stay busy
      last = sent;
      onProgress?.((shared ? 0.15 : 0) + (shared ? 0.85 : 1) * (i + 1) / count);
    }
    await last;
    return (await send('finish')).bytes;
  } finally { signal?.removeEventListener('abort', stop); worker.terminate(); }
}

/**
 * colors 2–256 · dither 'none' | 'smooth' | 'pattern' · palette 'shared' (one for all frames) | 'frame' (one each, larger files)
 * transparent keeps see-through areas; matte [r,g,b] is mixed into soft edges · tolerance 0–40 drops small changes between frames.
 */
export async function encodeGif({ width, height, loop = 0, count, frame, colors = 256, dither = 'smooth', strength = 0.9, palette = 'shared', transparent = false, matte = [255, 255, 255], tolerance = 0, onProgress, signal }) {
  const bytes = await inWorker({ kind: 'gif', width, height, loop, count, frame, colors, shared: palette === 'shared', onProgress, signal, options: { colors, dither, strength, transparent, matte, tolerance } });
  return new Blob([bytes], { type: 'image/gif' });
}

/** colors: 0 keeps every colour, 2–256 makes a smaller file with a palette (soft transparency is kept). */
export async function encodeApng({ width, height, loop = 0, count, frame, colors = 0, dither = 'none', onProgress, signal }) {
  const bytes = await inWorker({ kind: 'apng', width, height, loop, count, frame, colors, shared: !!colors, onProgress, signal, options: { dither } });
  return new Blob([bytes], { type: 'image/png' });
}

let webpWorks = null;
/** Safari can show WebP but not write it. */
export async function canEncodeWebp() {
  return (webpWorks ??= (await new Promise(r => makeCanvas(2, 2).toBlob(r, 'image/webp', 0.8)))?.type === 'image/webp');
}

/** quality 0–1 (1 is lossless in Chromium). Throws an error named 'NotSupportedError' where the browser cannot write WebP. */
export async function encodeWebp({ width, height, loop = 0, count, frame, quality = 0.8, onProgress, signal }) {
  if (!await canEncodeWebp()) throw new DOMException('This browser cannot write WebP', 'NotSupportedError');
  const c = makeCanvas(width, height), scratch = { ctx: c.getContext('2d', { willReadFrequently: true }) }, frames = [];
  let prev = null;
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const f = await frame(i), px = pixelsOf(f, width, height, scratch), cur = new Uint32Array(px.buffer);
    let r = { x: 0, y: 0, w: width, h: height };
    if (prev) {
      let x0 = width, y0 = height, x1 = -1, y1 = -1;
      for (let k = 0; k < cur.length; k++) if (cur[k] !== prev[k]) { const x = k % width, y = (k / width) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) { frames.at(-1).delay += f.delay; onProgress?.((i + 1) / count); continue; }
      x0 &= ~1; y0 &= ~1;                       // offsets are stored halved
      r = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }
    const cut = makeCanvas(r.w, r.h);
    cut.getContext('2d').putImageData(new ImageData(px, width, height), -r.x, -r.y);
    const blob = await new Promise(res => cut.toBlob(res, 'image/webp', quality));
    frames.push({ ...r, delay: f.delay, bytes: new Uint8Array(await blob.arrayBuffer()) });
    prev = cur;
    onProgress?.((i + 1) / count);
    if (i % 8 === 7) await breathe();
  }
  return new Blob([muxWebp({ width, height, loop, frames })], { type: 'image/webp' });
}
