// media.js
// Reading source files: metadata, thumbnail strips, waveforms and decoded audio.
// Mediabunny (WebCodecs) does the work; the browser's own <video>/<audio>
// elements and decodeAudioData are the fallback when it cannot.

import { mediabunny } from './lib.js';
import { soundTimes, soundSpans, spread } from '../../shared/sound-spans.js';

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|ts|mts|m2ts|3gp|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

export function kindOf(file) {
  const t = file.type || '';
  if (t.startsWith('image/') || IMAGE_EXT.test(file.name || '')) return 'image';
  if (t.startsWith('audio/') || AUDIO_EXT.test(file.name || '')) return 'audio';
  if (t.startsWith('video/') || VIDEO_EXT.test(file.name || '')) return 'video';
  return null;
}

export const isMediaFile = f => !!kindOf(f);
export const isProjectFile = f => /\.vstudio$/i.test(f.name || '');
export const isSubtitleFile = f => /\.(srt|vtt)$/i.test(f.name || '');

async function openInput(file) {
  const mb = await mediabunny();
  return { mb, input: new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS }) };
}

/** Metadata of an imported file: {kind, duration, width, height, fps, hasAudio, hasVideo, decodable, playable}. */
export async function probeFile(file) {
  const kind = kindOf(file);
  if (kind === 'image') {
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error('unsupported');
    const meta = { kind, duration: 5, width: bmp.width, height: bmp.height, fps: 0, hasAudio: false, hasVideo: true, decodable: true, playable: true };
    bmp.close();
    return meta;
  }
  let meta = null;
  try {
    const { input } = await openInput(file);
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    if (v || a) {
      const duration = await input.computeDuration();
      meta = { kind: v ? 'video' : 'audio', duration, hasVideo: !!v, hasAudio: !!a, width: 0, height: 0, fps: 0, decodable: true };
      if (v) {
        meta.width = await v.getDisplayWidth();
        meta.height = await v.getDisplayHeight();
        meta.videoCodec = await v.getCodec();
        meta.decodable = await v.canDecode();
        try { meta.fps = Math.round((await v.computePacketStats(90)).averagePacketRate * 100) / 100; } catch { meta.fps = 30; }
      }
      if (a) {
        meta.audioCodec = await a.getCodec();
        meta.audioDecodable = await a.canDecode();
        if (!meta.audioDecodable && !v) meta.decodable = false;
      }
    }
    input.dispose?.();
  } catch (err) { console.warn('probe', err); }
  // The browser's own player decides what the live preview can show
  const el = await mediaElementMeta(file, kind || meta?.kind || 'video');
  if (!meta && !el) throw new Error('unsupported');
  if (!meta) meta = { ...el, decodable: false };
  meta.playable = !!el && (meta.kind !== 'video' || el.width > 0);
  if (!meta.duration && el?.duration) meta.duration = el.duration;
  if (!meta.width && el?.width) { meta.width = el.width; meta.height = el.height; }
  if (!meta.fps && meta.kind === 'video') meta.fps = 30;
  return meta;
}

function mediaElementMeta(file, kind) {
  return new Promise(resolve => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    const url = URL.createObjectURL(file);
    const done = v => { clearTimeout(timer); el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); resolve(v); };
    const timer = setTimeout(() => done(null), 8000);
    el.preload = 'metadata';
    el.muted = true;
    el.onloadedmetadata = () => done({
      kind: kind === 'audio' || !el.videoWidth ? 'audio' : 'video', duration: Number.isFinite(el.duration) ? el.duration : 0,
      width: el.videoWidth || 0, height: el.videoHeight || 0, hasVideo: !!el.videoWidth, hasAudio: true, fps: 30,
    });
    el.onerror = () => done(null);
    el.src = url;
  });
}

/** One picture of a video at its full size, as a PNG file. */
export async function pictureAt(src, time) {
  const { mb, input } = await openInput(src.file);
  try {
    const track = await input.getPrimaryVideoTrack(), sink = new mb.CanvasSink(track, { poolSize: 1 });
    const got = await sink.getCanvas(Math.max(await track.getFirstTimestamp(), time));
    if (!got) throw new Error('No picture here.');
    const c = document.createElement('canvas');
    c.width = got.canvas.width; c.height = got.canvas.height;
    c.getContext('2d').drawImage(got.canvas, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    return new File([blob], `${src.name.replace(/\.[^.]+$/, '')}.png`, { type: 'image/png' });
  } finally { input.dispose?.(); }
}

/** A strip of small frames for the timeline and the media bin. */
export async function makeThumbs(src, { height = 72, maxCount = 40 } = {}) {
  if (src.kind === 'image') {
    const bmp = await createImageBitmap(src.file);
    const c = document.createElement('canvas');
    c.height = height; c.width = Math.max(1, Math.round(height * bmp.width / bmp.height));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return [{ t: 0, url: c.toDataURL('image/jpeg', 0.75), w: c.width, h: c.height }];
  }
  if (src.kind !== 'video') return [];
  const count = Math.max(1, Math.min(maxCount, Math.ceil(src.duration / 1.5)));
  const times = Array.from({ length: count }, (_, i) => Math.min(src.duration - 0.05, (i + 0.5) * src.duration / count));
  const width = Math.max(1, Math.round(height * src.width / Math.max(1, src.height)));
  const out = [];
  if (src.decodable) {
    try {
      const { mb, input } = await openInput(src.file);
      const track = await input.getPrimaryVideoTrack();
      const sink = new mb.CanvasSink(track, { width: width * 2, height: height * 2, fit: 'fill', poolSize: 1 });
      const c = document.createElement('canvas'); c.width = width; c.height = height;
      const ctx = c.getContext('2d');
      let i = 0;
      for await (const wc of sink.canvasesAtTimestamps(times)) {
        if (wc) { ctx.drawImage(wc.canvas, 0, 0, width, height); out.push({ t: times[i], url: c.toDataURL('image/jpeg', 0.7), w: width, h: height }); }
        i++;
      }
      input.dispose?.();
      if (out.length) return out;
    } catch (err) { console.warn('thumbs', err); }
  }
  // Fallback: seek a <video> element
  if (!src.playable) return [];
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = src.url;
  await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 5000); });
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  for (const t of times.slice(0, 16)) {
    await new Promise(r => { v.onseeked = r; v.currentTime = t; setTimeout(r, 1500); });
    ctx.drawImage(v, 0, 0, width, height);
    out.push({ t, url: c.toDataURL('image/jpeg', 0.7), w: width, h: height });
  }
  v.removeAttribute('src'); v.load();
  return out;
}

/** A picture as a bitmap no larger than needed: a slideshow of photos would fill the memory otherwise. */
export async function stillBitmap(file, maxSide) {
  const bmp = await createImageBitmap(file);
  const k = maxSide / Math.max(bmp.width, bmp.height);
  if (k >= 0.9) return bmp;
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return createImageBitmap(c);
}

const audioCache = new WeakMap();

/** The stretches of sound in a file made by a browser's recorder (Opus); [] for all others, which have no holes. */
async function recordedSpans(file) {
  let input = null;
  try {
    const { mb, input: i } = await openInput(file);
    input = i;
    const track = await i.getPrimaryAudioTrack();
    return track?.codec === 'opus' ? soundSpans(await soundTimes(mb, track)) : [];
  } catch { return []; } finally { input?.dispose?.(); }
}

/** The whole audio track of a source as an AudioBuffer (cached per file), or null. */
export async function decodeAudio(src, sampleRate = 48000) {
  if (!src.hasAudio) return null;
  let byRate = audioCache.get(src.file);
  if (!byRate) audioCache.set(src.file, byRate = {});
  if (byRate[sampleRate]) return byRate[sampleRate];
  const promise = (async () => {
    // Fast path: the browser decodes the whole file (MP4, WebM, MP3, WAV …)
    try {
      const ctx = new OfflineAudioContext(2, 1, sampleRate);
      const whole = await ctx.decodeAudioData(await src.file.arrayBuffer());
      return spread(whole, await recordedSpans(src.file));
    } catch { /* fall through */ }
    try {
      const { mb, input } = await openInput(src.file);
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) return null;
      const sink = new mb.AudioBufferSink(track);
      const parts = [];
      for await (const { buffer, timestamp } of sink.buffers()) parts.push({ buffer, timestamp });
      input.dispose?.();
      if (!parts.length) return null;
      const ch = Math.min(2, parts[0].buffer.numberOfChannels);
      const end = parts.reduce((m, p) => Math.max(m, p.timestamp + p.buffer.duration), 0);
      const ctx = new OfflineAudioContext(ch, Math.ceil(end * sampleRate) + 1, sampleRate);
      const out = ctx.createBuffer(ch, Math.ceil(end * sampleRate) + 1, sampleRate);
      for (const { buffer, timestamp } of parts) {
        // Resample cheaply when rates differ (linear), else copy
        const off = Math.round(Math.max(0, timestamp) * sampleRate);
        for (let c = 0; c < ch; c++) {
          const data = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
          if (buffer.sampleRate === sampleRate) out.getChannelData(c).set(data.subarray(0, Math.min(data.length, out.length - off)), off);
          else {
            const ratio = buffer.sampleRate / sampleRate, dst = out.getChannelData(c);
            const n = Math.min(Math.floor(data.length / ratio), dst.length - off);
            for (let i = 0; i < n; i++) dst[off + i] = data[Math.floor(i * ratio)];
          }
        }
      }
      return out;
    } catch (err) { console.warn('audio decode', err); return null; }
  })();
  byRate[sampleRate] = promise;
  return promise;
}

/** Peak envelope (max abs per 1/100 s) for drawing waveforms. */
export async function makePeaks(src, perSecond = 100) {
  const buf = await decodeAudio(src, 22050).catch(() => null);
  if (!buf) return null;
  const step = Math.max(1, Math.floor(buf.sampleRate / perSecond));
  const n = Math.ceil(buf.length / step);
  const peaks = new Float32Array(n);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  for (let i = 0; i < n; i++) {
    let m = 0;
    const end = Math.min(buf.length, (i + 1) * step);
    for (const d of chans) for (let j = i * step; j < end; j += 2) { const v = d[j] < 0 ? -d[j] : d[j]; if (v > m) m = v; }
    peaks[i] = m;
  }
  return { perSecond: buf.sampleRate / step, data: peaks };
}
