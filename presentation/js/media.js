// media.js
// Videos on slides. The deck itself only holds an id and a preview picture, so undo
// steps and thumbnails stay small; the video files live here as Blobs, shared by all
// open decks. Also reads a video's size, length and preview picture.

import { releasePackages } from './pptx-keep.js';
import { uid } from './doc.js';

export const VIDEO_LIMIT = 500 * 1024 * 1024;
export const VIDEO_MIME = {
  mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', asf: 'video/x-ms-asf', mpg: 'video/mpeg', mpeg: 'video/mpeg', '3gp': 'video/3gpp', '3g2': 'video/3gpp2',
};
export const VIDEO_ACCEPT = `video/*,${Object.keys(VIDEO_MIME).map(e => `.${e}`).join(',')}`;

const extOf = name => (/\.([a-z0-9]+)$/i.exec(name || '')?.[1] || '').toLowerCase();
export const isVideoFile = f => /^video\//.test(f.type) || (!f.type && !!VIDEO_MIME[extOf(f.name)]);

const store = new Map(); // id → {blob, name, mime, url}

/** Keep a video and return its id. */
export function addMedia(blob, name = 'video.mp4', id = uid('m')) {
  if (store.has(id)) return id;
  const mime = VIDEO_MIME[extOf(name)] || blob.type.split(';')[0] || 'video/mp4';
  store.set(id, { blob: blob.type === mime ? blob : blob.slice(0, blob.size, mime), name, mime, url: null });
  return id;
}

export const mediaCount = () => store.size;
export const getMedia = id => store.get(id) || null;
export function mediaUrl(id) {
  const m = store.get(id);
  return m ? (m.url ||= URL.createObjectURL(m.blob)) : null;
}
export function mediaExt(m) {
  const e = extOf(m.name);
  return VIDEO_MIME[e] ? e : Object.keys(VIDEO_MIME).find(k => VIDEO_MIME[k] === m.mime) || 'mp4';
}

/** Drop videos that no open deck, undo step or clipboard mentions any more. */
export function releaseUnused(texts) {
  releasePackages(texts);
  for (const [id, m] of store) {
    if (texts.some(s => s.includes(id))) continue;
    if (m.url) URL.revokeObjectURL(m.url);
    store.delete(id);
  }
}

// ─── Reading a video ──────────────────────────────────────────────────────────

const once = (node, type, ms = 8000) => new Promise((res, rej) => {
  const timer = setTimeout(() => done(rej, new Error(`${type}: timeout`)), ms);
  const ok = () => done(res), bad = () => done(rej, new Error('video'));
  function done(fn, v) { clearTimeout(timer); node.removeEventListener(type, ok); node.removeEventListener('error', bad); fn(v); }
  node.addEventListener(type, ok); node.addEventListener('error', bad);
});

async function seek(v, time) {
  const p = once(v, 'seeked');
  v.currentTime = time;
  await p;
}

function grab(v) {
  const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(v.videoWidth * k)); c.height = Math.max(2, Math.round(v.videoHeight * k));
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c;
}

/** Many videos fade in from black; such a frame is no use as a preview picture. */
function isBlank(canvas) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
  return max < 24;
}

/** {vw, vh, dur, poster}. Throws when this browser cannot play the video. */
export async function probeVideo(id, { at = null, poster = true } = {}) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  // Safari only hands out frames of a video that is in the page
  v.style.cssText = 'position:fixed;left:0;top:0;width:64px;opacity:.01;pointer-events:none;z-index:-1';
  document.body.append(v);
  try {
    const ready = once(v, 'loadeddata', 20000);
    v.src = mediaUrl(id);
    v.load();
    await ready;
    if (!v.videoWidth) throw new Error('video');
    // Recordings made in a browser carry no length; seeking past the end reveals it
    if (!Number.isFinite(v.duration)) {
      v.currentTime = 1e8;
      for (let i = 0; i < 80 && !Number.isFinite(v.duration); i++) await new Promise(r => setTimeout(r, 50));
      if (!Number.isFinite(v.duration)) throw new Error('video');
    }
    const dur = Math.round(v.duration * 1000) / 1000;
    const out = { vw: v.videoWidth, vh: v.videoHeight, dur, poster: null };
    if (poster) {
      let c = null;
      for (const time of at !== null ? [at] : [0, Math.min(1, dur * 0.2), Math.min(5, dur * 0.4)]) {
        await seek(v, Math.max(0.001, Math.min(time, dur - 0.05)));
        c = grab(v);
        if (!isBlank(c)) break;
      }
      out.poster = c.toDataURL('image/jpeg', 0.84);
    }
    return out;
  } finally { v.removeAttribute('src'); v.load(); v.remove(); }
}

/** The frame a playing or paused video element shows now, as a data: URL. */
export const frameOf = v => grab(v).toDataURL('image/jpeg', 0.84);

/** Preview picture for a video this browser cannot read. */
export function blankPoster(w = 1280, h = 720) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#27272a'; g.fillRect(0, 0, w, h);
  const s = Math.min(w, h) * 0.12;
  g.fillStyle = '#a1a1aa';
  g.beginPath(); g.moveTo(w / 2 - s * 0.7, h / 2 - s); g.lineTo(w / 2 + s, h / 2); g.lineTo(w / 2 - s * 0.7, h / 2 + s); g.fill();
  return c.toDataURL('image/png');
}

// ─── Crop ─────────────────────────────────────────────────────────────────────

/** Where the whole video sits inside a box of W × H (it may stick out: that part is cropped). */
export function videoRect(o, W, H) {
  if (o.fit === 'fill' || !o.vw || !o.vh) return { x: 0, y: 0, w: W, h: H };
  const cover = o.fit !== 'contain';
  const k = cover ? Math.max(W / o.vw, H / o.vh) * (o.crop?.zoom || 1) : Math.min(W / o.vw, H / o.vh);
  const w = o.vw * k, h = o.vh * k;
  return { x: (W - w) * (cover ? o.crop?.x ?? 0.5 : 0.5), y: (H - h) * (cover ? o.crop?.y ?? 0.5 : 0.5), w, h };
}

/** Our crop settings from PowerPoint's cut-off shares (0–1) on each side, for a box of W × H. */
export function cropFromShares(o, { l = 0, t = 0, r = 0, b = 0 }, W, H) {
  const kx = W / (o.vw * (1 - l - r)), ky = H / (o.vh * (1 - t - b));
  if (!(kx > 0 && ky > 0) || Math.abs(kx / ky - 1) > 0.02) return { fit: 'fill', crop: null };
  const k = (kx + ky) / 2;
  const pos = (box, size, cut) => (size * k - box > 0.5 ? Math.max(0, Math.min(1, (cut * size * k) / (size * k - box))) : 0.5);
  return { fit: 'cover', crop: { x: pos(W, o.vw, l), y: pos(H, o.vh, t), zoom: Math.max(1, k / Math.max(W / o.vw, H / o.vh)) } };
}
