// formats.js
// Reading and writing files: projects (.anim, a ZIP with project.json and the pictures),
// animated GIF/APNG/WebP, still pictures and videos.

import { fflate, mediabunny } from './lib.js';
import { AnimDoc, layerBase, uid } from './doc.js';
import { makeCanvas } from './render.js';
import { decodeAnimation, sniff } from '../../shared/anim/index.js';

export const stem = n => (n || '').replace(/\.[^.\/]{1,6}$/, '') || 'animation';
export const isProject = n => /\.anim$/i.test(n);
export const isVideo = f => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(f.name);
export const isPicture = f => /^image\//.test(f.type) || /\.(png|apng|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name);

const small = matchMedia('(max-width: 760px)').matches || (navigator.deviceMemory || 8) <= 4;
export const MAX_PIXELS = small ? 60e6 : 200e6;       // all frames together
const toBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('image'))), type, q));

// ─── Projects ─────────────────────────────────────────────────────────────────

export async function writeProject(doc) {
  const { zipSync, strToU8 } = await fflate(), files = {}, index = {};
  const s = structuredClone(doc.s), used = new Set(s.layers.flatMap(l => [l.asset, ...(l.frames || []).map(f => f.asset)]).filter(Boolean));
  for (const [id, a] of doc.assets) {
    if (!used.has(id)) continue;
    const blob = (a.blob ||= await toBlob(a.canvas));       // frames never change once stored, so this happens once
    const ext = (blob.type.split('/')[1] || 'png').replace('svg+xml', 'svg').replace('jpeg', 'jpg');
    index[id] = { file: `pictures/${id}.${ext}`, type: blob.type, w: a.canvas.width, h: a.canvas.height };
    files[index[id].file] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  files['project.json'] = [strToU8(JSON.stringify({ app: 'editor-free.com Animation Studio', version: 1, name: doc.name, ...s, pictures: index }, null, 1)), { level: 6 }];
  return zipSync(files);
}

const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
export async function readProject(bytes, name) {
  const { unzipSync, strFromU8 } = await fflate();
  let files, p;
  try { files = unzipSync(bytes); p = JSON.parse(strFromU8(files['project.json'])); } catch { throw new Error('project.json'); }
  if (!Array.isArray(p.layers)) throw new Error('project.json');
  const assets = new Map();
  for (const [id, a] of Object.entries(p.pictures || {})) {
    if (!files[a.file]) continue;
    const blob = new Blob([files[a.file]], { type: a.type });
    assets.set(id, { canvas: await pictureCanvas(blob, a).catch(() => makeCanvas(a.w || 8, a.h || 8)), blob });
  }
  const dur = num(p.dur, 20, 36e5, 3000);
  const layers = p.layers.filter(l => l && /^(text|shape|image|frames)$/.test(l.type)).map(l => {
    const q = { ...layerBase({ w: p.w, h: p.h, dur }, {}), ...l, id: l.id || uid('l') };
    if (q.type === 'frames') q.frames = (q.frames || []).map(f => ({ id: f.id || uid('f'), asset: assets.has(f.asset) ? f.asset : null, delay: num(f.delay, 10, 6e5, 100) }));
    return q;
  }).filter(l => l.type !== 'frames' || l.frames.length);
  return new AnimDoc({ name, w: Math.round(num(p.w, 1, 8192, 800)), h: Math.round(num(p.h, 1, 8192, 600)), fps: num(p.fps, 1, 60, 20), dur, loop: num(p.loop, 0, 1000, 0), bg: /^#[0-9a-f]{6}$/i.test(p.bg) ? p.bg : null, layers, assets });
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

/** A still picture as a canvas, at most 4096 pixels wide or high. */
export async function pictureCanvas(blob, size = null) {
  let src, w, h;
  if (/svg/.test(blob.type) || /\.svg$/i.test(blob.name || '')) {
    const img = new Image(), url = URL.createObjectURL(/svg/.test(blob.type) ? blob : new Blob([blob], { type: 'image/svg+xml' }));
    try { img.src = url; await img.decode(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    const k = size?.w ? size.w / (img.naturalWidth || size.w) : Math.max(1, 1024 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    src = img; w = (img.naturalWidth || 512) * k; h = (img.naturalHeight || 512) * k;
  } else { src = await createImageBitmap(blob); w = src.width; h = src.height; }
  const k = Math.min(1, 4096 / Math.max(w, h)), c = makeCanvas(w * k, h * k), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  return c;
}

/** The frames of an animated picture or null: { width, height, loop, scale, frames }. */
export async function animated(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  if (!sniff(b)) return null;
  const a = await decodeAnimation(b, { maxPixels: MAX_PIXELS });
  return a && a.frames.length > 1 ? a : null;
}

export function framesLayer(s, addAsset, frames, w, h, patch = {}) {
  const list = frames.map(f => ({ id: uid('f'), asset: f.canvas ? addAsset(f.canvas) : null, delay: Math.max(10, f.delay) }));
  return layerBase({ ...s, dur: list.reduce((n, f) => n + f.delay, 0) }, { type: 'frames', w, h, frames: list, once: false, ...patch });
}

/** A project that consists of the given frames. */
export function docFromFrames(name, { width, height, loop = 0, frames }, layerName) {
  const doc = new AnimDoc({ name, w: width, h: height, loop, bg: null });
  const clear = frames.some((f, i) => i < 3 && hasClear(f.canvas));
  const l = framesLayer(doc.s, c => doc.addAsset(c), frames, width, height, { name: layerName });
  doc.s.bg = clear ? null : '#ffffff';
  doc.s.dur = l.end;
  const mean = l.end / frames.length;
  doc.s.fps = Math.max(5, Math.min(50, Math.round(1000 / mean)));
  doc.s.layers.push(l);
  doc.sel = [l.id];
  return doc;
}
function hasClear(c) { const s = makeCanvas(Math.min(c.width, 160), Math.min(c.height, 160)), x = s.getContext('2d'); x.drawImage(c, 0, 0, s.width, s.height); const d = x.getImageData(0, 0, s.width, s.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 200) return true; return false; }

// ─── Video ────────────────────────────────────────────────────────────────────

/** Opens a video for picking frames: { width, height, duration, at(seconds), frames(…), close() }. */
export async function openVideo(file) {
  const m = await mediabunny(), input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('no video track');
  if (!await track.canDecode()) throw new Error('codec');
  const width = track.displayWidth, height = track.displayHeight, first = await track.getFirstTimestamp(), end = await track.computeDuration();
  return {
    width, height, duration: Math.max(0.05, end - first),
    async frames({ from, to, fps, w, h, onProgress, signal }) {
      const sink = new m.CanvasSink(track, { width: w, height: h, fit: 'fill' }), n = Math.max(1, Math.round((to - from) * fps)), out = [];
      const times = Array.from({ length: n }, (_, i) => first + from + i / fps);
      let i = 0;
      for await (const r of sink.canvasesAtTimestamps(times)) {
        if (signal?.aborted) return null;
        i++;
        if (r) { const c = makeCanvas(w, h); c.getContext('2d').drawImage(r.canvas, 0, 0, w, h); out.push({ canvas: c, delay: 1000 / fps }); } else if (out.length) out.at(-1).delay += 1000 / fps;
        onProgress?.(i / n);
      }
      return out;
    },
    close() { input.dispose?.(); },
  };
}
