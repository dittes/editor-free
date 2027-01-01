// ops.js
// Pure operations: a VideoDoc (or files) in, a Blob out. Nothing is uploaded.
//   renderVideo   timeline → MP4 (H.264/AAC) or WebM (VP9/Opus) with WebCodecs + mp4-muxer/webm-muxer
//   renderFfmpeg  the same through single-threaded ffmpeg.wasm when WebCodecs can't encode
//   renderGif     timeline → animated GIF (ffmpeg.wasm palette)
//   mixAudio      timeline → AudioBuffer (OfflineAudioContext), then WAV or MP3
//   trimFast      stream copy of one file between two times (no re-encoding)

import { mediabunny, mp3Encoder, aacEncoder, mp4Muxer, webmMuxer, runFfmpeg } from './lib.js';
import { clipEnd } from './doc.js';
import { drawFrame, loadFonts } from './render.js';
import { decodeAudio, stillBitmap } from './media.js';

const abortErr = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });
const check = signal => { if (signal?.aborted) throw abortErr(); };
const even = n => Math.max(2, Math.round(n / 2) * 2);

// ─── Sizes and bitrates ─────────────────────────────────────────────────────

/** Output size for a target short side (e.g. 1080) keeping the project aspect. */
export function outputSize(doc, short) {
  const { width: W, height: H } = doc.settings;
  if (!short) return { width: even(W), height: even(H) };
  const s = short / Math.min(W, H);
  return { width: even(W * s), height: even(H * s) };
}

/** A sensible H.264 bitrate (bits/s) for a size, fps and quality (0.5 low … 1 high). */
export function videoBitrate(width, height, fps = 30, quality = 1, codec = 'mp4') {
  const bpp = (codec === 'webm' ? 0.07 : 0.09) * quality;     // bits per pixel per frame
  return Math.round(Math.min(60e6, Math.max(250e3, width * height * Math.min(fps, 60) * bpp * Math.pow(30 / Math.max(fps, 1), 0.25))));
}

export const AUDIO_BITRATE = 128000;

/** Estimated file size in bytes. */
export function estimateBytes(duration, vbps, abps = AUDIO_BITRATE) {
  return Math.round(duration * (vbps + abps) / 8 * 1.02);
}

/** Video bitrate that makes a file of targetBytes for this duration. */
export function bitrateForSize(targetBytes, duration, abps = AUDIO_BITRATE) {
  return Math.max(100e3, Math.floor((targetBytes * 8 * 0.94) / Math.max(0.1, duration) - abps));
}

// ─── WebCodecs support ──────────────────────────────────────────────────────

const VIDEO_CODECS = {
  mp4: [['avc1.640034', 'avc'], ['avc1.640033', 'avc'], ['avc1.4d0033', 'avc'], ['avc1.640028', 'avc'], ['avc1.42e028', 'avc'], ['avc1.42001f', 'avc']],
  webm: [['vp09.00.40.08', 'V_VP9'], ['vp09.00.31.08', 'V_VP9'], ['vp8', 'V_VP8']],
};

const BASELINE = [['avc1.42e034', 'avc'], ['avc1.420034', 'avc'], ['avc1.42e028', 'avc'], ['avc1.42001f', 'avc']];

export async function pickVideoConfig(format, width, height, fps, bitrate, baseline = false) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const [codec, muxCodec] of baseline && format === 'mp4' ? BASELINE : VIDEO_CODECS[format]) {
    const cfg = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable' };
    if (codec.startsWith('avc')) cfg.avc = { format: 'avc' };
    try {
      const { supported, config } = await VideoEncoder.isConfigSupported(cfg);
      if (supported) return { config: config || cfg, muxCodec };
    } catch { /* try next */ }
  }
  return null;
}

export async function pickAudioConfig(format, sampleRate = 48000, channels = 2, bitrate = AUDIO_BITRATE) {
  if (typeof AudioEncoder === 'undefined') return null;
  const list = format === 'mp4' ? [['mp4a.40.2', 'aac'], ['opus', 'opus']] : [['opus', 'A_OPUS']];
  for (const [codec, muxCodec] of list) {
    const cfg = { codec, sampleRate, numberOfChannels: channels, bitrate };
    try {
      const { supported } = await AudioEncoder.isConfigSupported(cfg);
      if (supported) return { config: cfg, muxCodec };
    } catch { /* try next */ }
  }
  return null;
}

export async function canWebCodecs(format, width, height, fps) {
  return !!(await pickVideoConfig(format, width, height, fps, videoBitrate(width, height, fps)));
}

// ─── Frames from the sources (export) ───────────────────────────────────────

/** Feeds decoded frames of one clip, in order, for a known list of output times. */
class ClipFeeder {
  constructor(doc, clip, src, times) { this.doc = doc; this.clip = clip; this.src = src; this.times = times; this.last = null; }
  async init(maxW, maxH) {
    const mb = await mediabunny();
    this.input = new mb.Input({ source: new mb.BlobSource(this.src.file), formats: mb.ALL_FORMATS });
    const track = await this.input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error(`Cannot decode the video in "${this.src.name}"`);
    // Decode no larger than needed (the clip's crop region drawn at most at frame size)
    const zoom = (this.clip.motion ? 0.86 : 1) / Math.max(1, this.clip.path?.size || 1);
    const cw = (this.clip.crop?.w || 1) * zoom, ch = (this.clip.crop?.h || 1) * zoom;
    const dw = await track.getDisplayWidth(), dh = await track.getDisplayHeight();
    const scale = Math.min(1, Math.max((maxW * (this.clip.transform?.w || 1)) / (dw * cw), (maxH * (this.clip.transform?.h || 1)) / (dh * ch)) * 1.05);
    const opts = { poolSize: 2 };
    if (scale < 0.95) { opts.width = even(dw * scale); opts.height = even(dh * scale); opts.fit = 'fill'; }
    this.sink = new mb.CanvasSink(track, opts);
    const srcTimes = this.times.map(tt => this.doc.sourceTime(this.clip, tt));
    this.iter = this.sink.canvasesAtTimestamps(srcTimes)[Symbol.asyncIterator]();
  }
  async next() {
    const r = await this.iter.next();
    if (!r.done && r.value) this.last = r.value.canvas;
    return this.last;
  }
  dispose() { try { this.iter?.return?.(); } catch { /* ignore */ } this.input?.dispose?.(); }
}

/** Prepare frame access for the export: returns {frameAt(i) → getFrame callback, close()}. */
async function frameProvider(doc, times, W, H) {
  const feeders = new Map();
  const images = new Map();
  const hidden = new Set(doc.tracks.filter(tr => tr.hidden).map(tr => tr.id));
  for (const c of doc.clips) {
    if (hidden.has(c.trackId)) continue;
    const src = doc.source(c.sourceId);
    if (c.kind === 'video') {
      const s = c.timelineStart, e = clipEnd(c) + doc.tailOf(c);   // a clip shows on during the transition after it
      const mine = times.filter(tt => tt >= s - 1e-6 && tt < e - 1e-6);
      if (!mine.length) continue;
      const f = new ClipFeeder(doc, c, src, mine);
      await f.init(W, H);
      f.from = s; f.to = e;
      feeders.set(c.id, f);
    } else if (c.kind === 'image' && !images.has(src.id)) {
      // As sharp as the closest crop of this picture needs
      const zoom = Math.min(...doc.clips.filter(x => x.sourceId === src.id && x.crop).map(x => Math.min(x.crop.w, x.crop.h) * (x.motion ? 0.86 : 1) / Math.max(1, x.path?.size || 1) / Math.max(0.2, x.transform.w, x.transform.h)));
      images.set(src.id, await stillBitmap(src.file, Math.max(W, H) * 1.3 / Math.min(1, Math.max(0.05, zoom))));
    }
  }
  return {
    async prepare(tt) {
      // Advance every feeder whose clip is visible at time tt
      const frames = new Map();
      for (const [id, f] of feeders) {
        if (tt >= f.from - 1e-6 && tt < f.to - 1e-6) frames.set(id, await f.next());
      }
      return (c, _st) => {
        if (c.kind === 'image') return images.get(c.sourceId) || null;
        return frames.get(c.id) || null;
      };
    },
    close() { for (const f of feeders.values()) f.dispose(); for (const b of images.values()) b.close?.(); },
  };
}

/** The sound of clip c at its speed with the pitch it was recorded in (by Audio Studio's calculation, in a worker). */
const stretchCache = new WeakMap();
async function stretched(src, buf, c, end) {
  let cache = stretchCache.get(src.file);
  if (!cache) stretchCache.set(src.file, cache = new Map());
  const rate = buf.sampleRate, a = Math.max(0, Math.round(c.inSec * rate)), b = Math.min(buf.length, Math.round((c.inSec + (end - c.timelineStart) * c.speed) * rate));
  const key = [rate, a, b, c.speed].join();
  if (!cache.has(key)) {
    if (cache.size > 6) cache.delete(cache.keys().next().value);
    const { process, channelData } = await import('../../audio/js/ops.js');
    const chs = await process('change', channelData(buf).map(d => d.slice(a, b)), rate, { ratio: 1 / c.speed, pitch: 0 });
    const out = new AudioBuffer({ length: Math.max(1, chs[0].length), numberOfChannels: chs.length, sampleRate: rate });
    chs.forEach((d, i) => out.copyToChannel(d, i));
    cache.set(key, out);
  }
  return cache.get(key);
}

// ─── Audio mix ──────────────────────────────────────────────────────────────

/** Mix all audible clips between start and end into one AudioBuffer. */
export async function mixAudio(doc, { start = 0, end = doc.duration, sampleRate = 48000, channels = 2, signal } = {}) {
  const len = Math.max(1, Math.ceil((end - start) * sampleRate));
  const ctx = new OfflineAudioContext(channels, len, sampleRate);
  const mutedTracks = new Set(doc.tracks.filter(tr => tr.muted).map(tr => tr.id));
  let any = false;
  for (const c of doc.clips) {
    if (c.kind !== 'audio' && c.kind !== 'video') continue;
    if (c.muted || mutedTracks.has(c.trackId) || !(c.volume > 0)) continue;
    const src = doc.source(c.sourceId);
    if (!src?.hasAudio) continue;
    const cs = c.timelineStart, ce = clipEnd(c) + doc.soundTail(c);
    if (ce <= start || cs >= end) continue;
    const buf = await decodeAudio(src, sampleRate);
    if (!buf) continue;
    any = true;
    const node = ctx.createBufferSource();
    const kept = c.keepPitch && (c.speed || 1) !== 1 ? await stretched(src, buf, c, ce) : null;   // the clip's own part, already at its speed
    check(signal);
    node.buffer = kept || buf;
    node.playbackRate.value = kept ? 1 : c.speed || 1;
    const gain = ctx.createGain();
    node.connect(gain).connect(ctx.destination);
    const from = Math.max(cs, start), to = Math.min(ce, end);
    const when = from - start;
    const offset = kept ? from - cs : c.inSec + (from - cs) * (c.speed || 1);
    // Volume envelope with fades, sampled 60 times a second
    const n = Math.max(2, Math.ceil((to - from) * 60) + 1);
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const tt = from + (to - from) * i / (n - 1);
      curve[i] = doc.soundLevel(c, Math.min(tt, ce - 1e-6)) * c.volume;
    }
    gain.gain.setValueCurveAtTime(curve, when, Math.max(0.001, to - from));
    node.start(when, Math.max(0, offset), (to - from) * (kept ? 1 : c.speed || 1));
    node.stop(when + (to - from));
  }
  const out = await ctx.startRendering();
  out.silent = !any;
  return out;
}

export function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, rate = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  str(36, 'data'); data.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, chans[c][i]));
    data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
  }
  return new Blob([data.buffer], { type: 'audio/wav' });
}

export async function encodeMp3(buf, bitrate = 192000, onProgress) {
  const mb = await mp3Encoder();
  const output = new mb.Output({ format: new mb.Mp3OutputFormat(), target: new mb.BufferTarget() });
  const source = new mb.AudioBufferSource({ codec: 'mp3', bitrate });
  output.addAudioTrack(source);
  await output.start();
  // Feed in slices so the progress bar moves
  const slice = buf.sampleRate * 10;
  for (let i = 0; i < buf.length; i += slice) {
    const n = Math.min(slice, buf.length - i);
    const part = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
    for (let c = 0; c < buf.numberOfChannels; c++) part.copyToChannel(buf.getChannelData(c).subarray(i, i + n), c);
    await source.add(part);
    onProgress?.(i / buf.length);
  }
  source.close();
  await output.finalize();
  return new Blob([output.target.buffer], { type: 'audio/mpeg' });
}

/** Timeline → audio file (wav or mp3). */
export async function renderAudio(doc, { format = 'mp3', start = 0, end = doc.duration, bitrate = 192000 } = {}, onProgress = () => {}, signal) {
  onProgress(0.05);
  const buf = await mixAudio(doc, { start, end, sampleRate: 44100, signal });
  check(signal);
  onProgress(0.4);
  if (format === 'wav') { onProgress(1); return encodeWav(buf); }
  return encodeMp3(buf, bitrate, f => onProgress(0.4 + f * 0.6));
}

/** AAC packets made with the WebAssembly encoder (when WebCodecs has no AAC), ready for mp4-muxer. */
async function aacPackets(buf, bitrate = AUDIO_BITRATE) {
  const mb = await aacEncoder();
  const output = new mb.Output({ format: new mb.AdtsOutputFormat(), target: new mb.BufferTarget() });
  const source = new mb.AudioBufferSource({ codec: 'aac', bitrate });
  output.addAudioTrack(source);
  await output.start();
  await source.add(buf);
  source.close();
  await output.finalize();
  const input = new mb.Input({ source: new mb.BufferSource(output.target.buffer), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  const decoderConfig = await track.getDecoderConfig();
  const packets = [];
  for await (const p of new mb.EncodedPacketSink(track).packets()) packets.push({ data: p.data, ts: Math.round(p.timestamp * 1e6), dur: Math.round(p.duration * 1e6) });
  return { decoderConfig, packets };
}

// ─── Video export (WebCodecs) ───────────────────────────────────────────────

/**
 * Firefox writes the first byte of each H.264 parameter set twice (67 67 42 …), which strict
 * players reject. Returns a repaired description, or the same one if nothing is wrong.
 */
function repairAvcConfig(desc) {
  const d = ArrayBuffer.isView(desc) ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength) : new Uint8Array(desc);
  if (d.length < 10 || d[8] !== 0x67 || d[9] !== 0x67) return desc;   // 0x67 is no H.264 profile, so it can only be the doubled byte
  const out = [d[0], d[1], d[2], d[3], d[4] | 0xfc, d[5] | 0xe0];
  let p = 6;
  const copy = n => {
    for (; n > 0; n--) {
      const len = d[p] << 8 | d[p + 1], twice = len > 1 && d[p + 2] === d[p + 3] ? 1 : 0;
      out.push((len - twice) >> 8, (len - twice) & 255, ...d.subarray(p + 2 + twice, p + 2 + len));
      p += 2 + len;
    }
  };
  copy(d[5] & 31);
  out.push(d[p]);
  copy(d[p++]);
  return new Uint8Array([...out, ...d.subarray(p)]);
}

/**
 * Render the timeline to a video file.
 * opts: {format: 'mp4'|'webm', width, height, fps, bitrate, audio, start, end}
 */
export async function renderVideo(doc, opts, onProgress = () => {}, signal) {
  await loadFonts();
  try { return await encodeVideo(doc, opts, onProgress, signal); } catch (err) {
    // Firefox hands H.264 frames over out of order (B-frames), which would leave gaps in the
    // file. The Baseline profile has no such frames.
    if (err?.code !== 'reordered') throw err;
    try { return await encodeVideo(doc, { ...opts, baseline: true }, onProgress, signal); } catch (again) {
      if (again?.code === 'reordered') again.code = 'no-webcodecs';   // the caller then uses ffmpeg
      throw again;
    }
  }
}

async function encodeVideo(doc, opts, onProgress, signal) {
  const format = opts.format === 'webm' ? 'webm' : 'mp4';
  const width = even(opts.width), height = even(opts.height), fps = opts.fps || doc.settings.fps;
  const start = opts.start ?? 0, end = Math.max(start + 1 / fps, opts.end ?? doc.duration);
  const bitrate = opts.bitrate || videoBitrate(width, height, fps, 1, format);
  const vcfg = await pickVideoConfig(format, width, height, fps, bitrate, opts.baseline);
  if (!vcfg) throw Object.assign(new Error('This browser cannot encode this video format.'), { code: 'no-webcodecs' });
  let audioBuf = null, acfg = null, aac = null;
  if (opts.audio !== false) {
    audioBuf = await mixAudio(doc, { start, end, sampleRate: 48000, signal });
    if (audioBuf.silent && !doc.clips.some(c => c.kind === 'audio' || doc.source(c.sourceId)?.hasAudio)) audioBuf = null;
    if (audioBuf) acfg = await pickAudioConfig(format, 48000, 2, opts.audioBitrate || AUDIO_BITRATE);
    // MP4 should carry AAC so it plays everywhere (QuickTime, iOS); use the WASM encoder when needed
    if (audioBuf && format === 'mp4' && acfg?.muxCodec !== 'aac') {
      try { aac = await aacPackets(audioBuf, opts.audioBitrate || AUDIO_BITRATE); acfg = { muxCodec: 'aac', raw: true }; }
      catch (err) { console.warn('AAC fallback failed, using Opus', err); }
    }
    if (!acfg) audioBuf = null;
  }
  check(signal);
  const { Muxer, ArrayBufferTarget } = format === 'mp4' ? await mp4Muxer() : await webmMuxer();
  const target = new ArrayBufferTarget();
  const muxOpts = { target, video: { codec: vcfg.muxCodec, width, height, frameRate: fps } };
  if (acfg) muxOpts.audio = { codec: acfg.muxCodec, numberOfChannels: 2, sampleRate: 48000 };
  if (format === 'mp4') { muxOpts.fastStart = 'in-memory'; muxOpts.firstTimestampBehavior = 'offset'; }
  const muxer = new Muxer(muxOpts);

  let encErr = null, lastTs = -1;
  const addFrame = (chunk, meta) => {
    if (chunk.timestamp <= lastTs) encErr ||= Object.assign(new Error('Video frames arrived out of order.'), { code: 'reordered' });
    if (encErr) return;
    lastTs = chunk.timestamp;
    const cfg = meta?.decoderConfig;
    if (format === 'mp4' && cfg?.description) meta = { ...meta, decoderConfig: { ...cfg, description: repairAvcConfig(cfg.description) } };
    try { muxer.addVideoChunk(chunk, meta); } catch (e) { encErr ||= e; }   // an error thrown here would otherwise go unnoticed
  };
  const venc = new VideoEncoder({ output: addFrame, error: e => { encErr = e; } });
  venc.configure(vcfg.config);
  // Safari's engine can stamp all packets of one batch with the batch's time and length: then count them instead.
  const packet = acfg?.muxCodec === 'aac' ? 1024 / 48000 * 1e6 : 20000;
  let counted = false, audioTs = -1, packets = 0;
  const addSound = (chunk, meta) => {
    if (chunk.timestamp <= audioTs) counted = true;
    audioTs = counted ? Math.round(packets * packet) : chunk.timestamp;
    packets++;
    try { muxer.addAudioChunk(chunk, meta, audioTs); } catch (e) { encErr ||= e; }
  };
  const aenc = acfg && !acfg.raw ? new AudioEncoder({ output: addSound, error: e => { encErr = e; } }) : null;
  aenc?.configure(acfg.config);
  let aacPos = 0;

  const total = Math.max(1, Math.round((end - start) * fps));
  const times = Array.from({ length: total }, (_, i) => start + i / fps);
  const frames = await frameProvider(doc, times, width, height);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  const AUDIO_CHUNK = 4800;
  let audioPos = 0;
  const feedAudio = untilSec => {
    if (aac) {
      while (aacPos < aac.packets.length && aac.packets[aacPos].ts <= untilSec * 1e6) {
        const p = aac.packets[aacPos];
        muxer.addAudioChunkRaw(p.data, 'key', p.ts, p.dur, aacPos === 0 ? { decoderConfig: aac.decoderConfig } : undefined);
        aacPos++;
      }
      return;
    }
    if (!aenc) return;
    const until = Math.min(audioBuf.length, Math.ceil(untilSec * 48000));
    while (audioPos < until) {
      const n = Math.min(AUDIO_CHUNK, audioBuf.length - audioPos);
      const data = new Float32Array(n * 2);
      for (let c = 0; c < 2; c++) data.set(audioBuf.getChannelData(Math.min(c, audioBuf.numberOfChannels - 1)).subarray(audioPos, audioPos + n), c * n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(audioPos / 48000 * 1e6), data });
      aenc.encode(ad);
      ad.close();
      audioPos += n;
    }
  };
  try {
    const keyEvery = Math.max(1, Math.round(fps * 2));
    for (let i = 0; i < total; i++) {
      check(signal);
      if (encErr) throw encErr;
      const tt = times[i];
      const getFrame = await frames.prepare(tt);
      drawFrame(ctx, doc, tt, width, height, getFrame);
      const vf = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      venc.encode(vf, { keyFrame: i % keyEvery === 0 });
      vf.close();
      feedAudio((i + 1) / fps + 0.5);
      while (venc.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 2));
      if (i % 3 === 0) onProgress(i / total * 0.97);
    }
    feedAudio(Infinity);
    await venc.flush();
    if (aenc) await aenc.flush();
    if (encErr) throw encErr;
    muxer.finalize();
  } finally {
    frames.close();
    try { venc.close(); } catch { /* closed */ }
    try { aenc?.close(); } catch { /* closed */ }
  }
  onProgress(1);
  return new Blob([target.buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' });
}

// ─── Fallback and GIF (ffmpeg.wasm) ─────────────────────────────────────────

async function renderJpegFrames(doc, { width, height, fps, start, end, quality = 0.9 }, onProgress, signal) {
  await loadFonts();
  const total = Math.max(1, Math.round((end - start) * fps));
  const times = Array.from({ length: total }, (_, i) => start + i / fps);
  const frames = await frameProvider(doc, times, width, height);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  const files = [];
  try {
    for (let i = 0; i < total; i++) {
      check(signal);
      drawFrame(ctx, doc, times[i], width, height, await frames.prepare(times[i]));
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      files.push({ name: `f${String(i).padStart(6, '0')}.jpg`, data: new Uint8Array(await blob.arrayBuffer()) });
      if (i % 4 === 0) onProgress(i / total);
    }
  } finally { frames.close(); }
  return files;
}

/** Compatibility export: frames drawn here, encoded by ffmpeg.wasm (H.264/AAC or VP9/Opus). */
export async function renderFfmpeg(doc, opts, onProgress = () => {}, signal) {
  const format = opts.format === 'webm' ? 'webm' : 'mp4';
  const width = even(opts.width), height = even(opts.height), fps = opts.fps || doc.settings.fps;
  const start = opts.start ?? 0, end = opts.end ?? doc.duration;
  const frames = await renderJpegFrames(doc, { width, height, fps, start, end, quality: 0.93 }, f => onProgress(f * 0.55), signal);
  const inputs = [...frames];
  const args = ['-framerate', String(fps), '-i', 'f%06d.jpg'];
  if (opts.audio !== false) {
    const buf = await mixAudio(doc, { start, end, sampleRate: 48000 });
    if (!buf.silent) { inputs.push({ name: 'a.wav', data: new Uint8Array(await encodeWav(buf).arrayBuffer()) }); args.push('-i', 'a.wav'); }
  }
  const kbps = Math.round((opts.bitrate || videoBitrate(width, height, fps, 1, format)) / 1000);
  if (format === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.5)}k`, '-bufsize', `${kbps * 2}k`, '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
  // VP9 crashes in the single-thread ffmpeg.wasm core (0.12.x), so the compatibility path writes VP8.
  else args.push('-c:v', 'libvpx', '-b:v', `${kbps}k`, '-deadline', 'realtime', '-cpu-used', '8', '-auto-alt-ref', '0', '-pix_fmt', 'yuv420p');
  if (inputs.some(f => f.name === 'a.wav')) args.push('-c:a', format === 'mp4' ? 'aac' : 'libvorbis', '-b:a', '128k', '-shortest'); // stereo libopus also crashes in that core
  const out = `out.${format}`;
  args.push('-y', out);
  const bytes = await runFfmpeg(inputs, args, out, f => onProgress(0.55 + f * 0.45), signal);
  return new Blob([bytes], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' });
}

/** Animated GIF with an optimised palette. */
export async function renderGif(doc, { width, fps = 12, start = 0, end = doc.duration, loop = true } = {}, onProgress = () => {}, signal) {
  const w = even(width || 480);
  const h = even(w * doc.settings.height / doc.settings.width);
  const frames = await renderJpegFrames(doc, { width: w, height: h, fps, start, end, quality: 0.95 }, f => onProgress(f * 0.6), signal);
  const args = ['-framerate', String(fps), '-i', 'f%06d.jpg', '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', loop ? '0' : '-1', '-y', 'out.gif'];
  const bytes = await runFfmpeg(frames, args, 'out.gif', f => onProgress(0.6 + f * 0.4), signal);
  return new Blob([bytes], { type: 'image/gif' });
}

/**
 * Make a file the browser cannot decode editable: H.264/AAC MP4 via ffmpeg.wasm. At most Full HD: the
 * single-threaded converter needs more than twice as long for 4K. Only the first sound track is taken,
 * because newer iPhones add a second one (spatial sound) that ffmpeg cannot read.
 */
export async function transcodeForEditing(file, onProgress, signal) {
  const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.bin').toLowerCase();
  const name = `in${ext}`, size = "scale='if(gt(iw,ih),min(1920,trunc(iw/2)*2),-2)':'if(gt(iw,ih),-2,min(1920,trunc(ih/2)*2))'";
  const bytes = await runFfmpeg([{ name, file }],
    ['-i', `/files/${name}`, '-map', '0:v:0?', '-map', '0:a:0?', '-vf', size, '-c:v', 'libx264', '-preset', 'superfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', 'out.mp4'],
    'out.mp4', onProgress, signal);
  return new File([bytes], file.name.replace(/\.[^.]+$/, '') + '.mp4', { type: 'video/mp4' });
}

// ─── Fast trim (stream copy) ────────────────────────────────────────────────

/** Cut [start, end] out of a file without re-encoding. Cuts snap to the nearest earlier key frame. */
export async function trimFast(file, start, end, onProgress = () => {}, signal) {
  const mb = await mediabunny();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const fmt = await input.getFormat();
  const webm = /webm|matroska/i.test(fmt?.name || '') || /webm|mkv/i.test(file.name);
  const output = new mb.Output({ format: webm ? new mb.WebMOutputFormat() : new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const conv = await mb.Conversion.init({ input, output, trim: { start, end }, copy: { mode: 'preferred', shiftTolerance: Infinity, boundaryTolerance: Infinity }, showWarnings: false });
  if (!conv.isValid) throw new Error('This file cannot be cut without re-encoding.');
  conv.onProgress = p => onProgress(p);
  const abort = () => conv.cancel();
  signal?.addEventListener('abort', abort);
  try { await conv.execute(); } finally { signal?.removeEventListener('abort', abort); }
  check(signal);
  return { blob: new Blob([output.target.buffer], { type: webm ? 'video/webm' : 'video/mp4' }), ext: webm ? 'webm' : 'mp4' };
}

// ─── Subtitles ──────────────────────────────────────────────────────────────

/** Parse SRT or WebVTT into [{start, end, text}]. */
export function parseSubtitles(text) {
  const cues = [];
  const norm = String(text).replace(/\r/g, '').replace(/^﻿/, '');
  const time = s => {
    const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s);
    if (!m) return NaN;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, '0')) / 1000;
  };
  for (const block of norm.split(/\n{2,}/)) {
    const lines = block.split('\n').filter(l => l.trim() !== '');
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = time(a), end = time(b);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

const stamp = (s, sep) => {
  const ms = Math.round(Math.max(0, s) * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
};

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
}

export function toVtt(cues) {
  return 'WEBVTT\n\n' + cues.map(c => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n');
}
