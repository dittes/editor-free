// ops.js
// Pure audio operations: format sniffing, decoding, waveform peaks, analysis,
// the zero-dependency WAV encoder, ID3/INFO tags, MP3 encoding (lamejs in a
// worker) and small generators. Buffers and bytes in, buffers and bytes out.

import { mp3Worker, mediabunny, aacEncoder } from './lib.js';

export const db2lin = db => Math.pow(10, db / 20);
export const lin2db = x => (x > 0 ? 20 * Math.log10(x) : -Infinity);

// ─── Formats ──────────────────────────────────────────────────────────────────

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i;
const AUDIO_EXT = /\.(wav|wave|mp3|m4a|aac|ogg|oga|opus|flac|aif|aiff|caf|weba|wma)$/i;

export function isMediaFile(f) {
  return /^(audio|video)\//.test(f.type || '') || AUDIO_EXT.test(f.name) || VIDEO_EXT.test(f.name);
}
export const isVideoFile = f => /^video\//.test(f.type || '') || VIDEO_EXT.test(f.name);

/** Identify the container from the first bytes. */
export function detectFormat(bytes) {
  const b = bytes, s = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length < 12) return 'unknown';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'wav';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 4) === 'FORM' && /AIF[FC]/.test(s(8, 4))) return 'aiff';
  if (s(4, 4) === 'ftyp') return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (s(0, 3) === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return (b[1] & 0x06) === 0 ? 'aac' : 'mp3';
  return 'unknown';
}

/** The file's own sample rate where the header tells us, so nothing is resampled on open. */
export function sniffSampleRate(bytes) {
  const fmt = detectFormat(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (fmt === 'wav') {
      for (let o = 12; o + 8 <= bytes.length;) {
        const id = String.fromCharCode(...bytes.subarray(o, o + 4)), size = dv.getUint32(o + 4, true);
        if (id === 'fmt ') return dv.getUint32(o + 12, true);
        o += 8 + size + (size & 1);
      }
    }
    if (fmt === 'flac') return (dv.getUint32(18) >>> 12);
    if (fmt === 'mp3') {
      let o = 0;
      if (String.fromCharCode(...bytes.subarray(0, 3)) === 'ID3') o = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f));
      for (; o < Math.min(bytes.length - 4, 200000); o++) {
        if (bytes[o] === 0xff && (bytes[o + 1] & 0xe0) === 0xe0) {
          const ver = (bytes[o + 1] >> 3) & 3, idx = (bytes[o + 2] >> 2) & 3;
          if (idx === 3 || ver === 1) continue;
          const base = [44100, 48000, 32000][idx];
          return ver === 3 ? base : ver === 2 ? base / 2 : base / 4;
        }
      }
    }
    if (fmt === 'ogg') return 48000;
  } catch { /* fall through */ }
  return 0;
}

/** Bits per sample of a WAV or FLAC file, 0 for others. */
export function sniffBits(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (detectFormat(bytes) === 'wav') for (let o = 12; o + 8 <= bytes.length;) { if (dv.getUint32(o) === 0x666d7420) return dv.getUint16(o + 22, true); const size = dv.getUint32(o + 4, true); o += 8 + size + (size & 1); }
    if (detectFormat(bytes) === 'flac') return ((dv.getUint16(20) >> 4) & 31) + 1;
  } catch { /* fall through */ }
  return 0;
}

/** Decode any audio (or the audio track of a video) the browser understands. */
export async function decodeAudio(bytes, fallbackRate = 48000, wantRate = 0) {
  let rate = sniffSampleRate(bytes);
  if (!(rate >= 8000 && rate <= 384000)) rate = fallbackRate;
  const ctx = new OfflineAudioContext(1, 1, rate);
  const buffer = await ctx.decodeAudioData(bytes.slice(0).buffer);
  return wantRate && buffer.sampleRate !== wantRate ? toRate(buffer, wantRate) : buffer;
}

/** A copy at another sample rate, so it lines up with a project sample for sample. */
export function toRate(buffer, rate) {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, Math.ceil(buffer.duration * rate), rate);
  const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(ctx.destination); s.start();
  return ctx.startRendering();
}

// ─── Peaks for drawing ────────────────────────────────────────────────────────

export const PEAK_BLOCK = 256;
export const PEAK_BLOCK2 = 4096;

/** Min/max per 256 and per 4096 samples for each channel. */
export function computePeaks(buffer) {
  const out = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    const n = Math.ceil(d.length / PEAK_BLOCK);
    const min = new Float32Array(n), max = new Float32Array(n);
    for (let b = 0, i = 0; b < n; b++) {
      let lo = 1, hi = -1;
      const end = Math.min(d.length, i + PEAK_BLOCK);
      for (; i < end; i++) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      min[b] = lo; max[b] = hi;
    }
    const k = PEAK_BLOCK2 / PEAK_BLOCK, n2 = Math.ceil(n / k);
    const min2 = new Float32Array(n2), max2 = new Float32Array(n2);
    for (let b = 0; b < n2; b++) {
      let lo = 1, hi = -1;
      for (let j = b * k, e = Math.min(n, j + k); j < e; j++) { if (min[j] < lo) lo = min[j]; if (max[j] > hi) hi = max[j]; }
      min2[b] = lo; max2[b] = hi;
    }
    out.push({ min, max, min2, max2 });
  }
  return out;
}

// ─── Analysis ─────────────────────────────────────────────────────────────────

export function bufferStats(buffer) {
  let peak = 0, sum = 0, n = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < d.length; i++) { const v = d[i], a = v < 0 ? -v : v; if (a > peak) peak = a; sum += v * v; }
    n += d.length;
  }
  return { peak, peakDb: lin2db(peak), rmsDb: lin2db(Math.sqrt(sum / Math.max(1, n))) };
}

export function scaleBuffer(buffer, k) {
  if (k === 1) return buffer;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
  return buffer;
}

/**
 * Find stretches quieter than thresholdDb that last at least minSec.
 * Returns [{s, e}] in seconds, each shrunk by keepSec at both ends so speech keeps a short pause.
 */
export function findSilences(buffer, { thresholdDb = -45, minSec = 0.6, keepSec = 0.15 } = {}) {
  const sr = buffer.sampleRate, win = Math.max(1, Math.round(sr * 0.01));
  const thr = db2lin(thresholdDb);
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const len = buffer.length, out = [];
  let start = -1;
  for (let i = 0; i < len; i += win) {
    let peak = 0;
    for (const d of chans) for (let j = i, e = Math.min(len, i + win); j < e; j++) { const a = Math.abs(d[j]); if (a > peak) peak = a; }
    const quiet = peak < thr;
    if (quiet && start < 0) start = i;
    if ((!quiet || i + win >= len) && start >= 0) {
      const end = quiet ? len : i;
      if ((end - start) / sr >= minSec) {
        const s = start / sr + (start === 0 ? 0 : keepSec), e = end / sr - (end === len ? 0 : keepSec);
        if (e - s > 0.01) out.push({ s, e });
      }
      start = -1;
    }
  }
  return out;
}

// ─── Generators ───────────────────────────────────────────────────────────────

export function makeBuffer(channels, length, sampleRate) {
  return new AudioBuffer({ numberOfChannels: channels, length: Math.max(1, length), sampleRate });
}

export function toneBuffer({ freq = 440, seconds = 2, levelDb = -12, wave = 'sine', sampleRate = 48000, channels = 2 }) {
  const n = Math.round(seconds * sampleRate), buf = makeBuffer(channels, n, sampleRate), a = db2lin(levelDb);
  const d = buf.getChannelData(0);
  const ramp = Math.min(n / 2, Math.round(sampleRate * 0.005));
  let seed = 1;
  for (let i = 0; i < n; i++) {
    const ph = (i * freq / sampleRate) % 1;
    let v;
    if (wave === 'square') v = ph < 0.5 ? 1 : -1;
    else if (wave === 'saw') v = 2 * ph - 1;
    else if (wave === 'noise') { seed = (seed * 16807) % 2147483647; v = seed / 1073741823.5 - 1; }
    else v = Math.sin(2 * Math.PI * ph);
    const env = i < ramp ? i / ramp : i > n - ramp ? (n - i) / ramp : 1;
    d[i] = v * a * (wave === 'sine' ? 1 : env);
  }
  for (let c = 1; c < channels; c++) buf.copyToChannel(d, c);
  return buf;
}

export function silenceBuffer(seconds, sampleRate, channels) {
  return makeBuffer(channels, Math.round(seconds * sampleRate), sampleRate);
}

/** A reversed copy of part of a buffer (from offset, length in seconds). */
export function reversedSlice(buffer, offsetSec, seconds) {
  const sr = buffer.sampleRate, o = Math.round(offsetSec * sr), n = Math.min(buffer.length - o, Math.round(seconds * sr));
  const out = makeBuffer(buffer.numberOfChannels, n, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const s = buffer.getChannelData(ch), d = out.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = s[o + n - 1 - i];
  }
  return out;
}

// ─── WAV ──────────────────────────────────────────────────────────────────────

const ascii = s => new TextEncoder().encode(s);

function infoChunk(meta) {
  const fields = [['INAM', meta?.title], ['IART', meta?.artist], ['IPRD', meta?.album], ['ICRD', meta?.year], ['ICMT', meta?.comment], ['ISFT', 'Audio Studio']]
    .filter(([, v]) => v && String(v).trim());
  if (!fields.length) return null;
  const parts = [];
  for (const [id, v] of fields) {
    const text = new TextEncoder().encode(String(v).trim() + '\0');
    const pad = text.length & 1;
    const p = new Uint8Array(8 + text.length + pad);
    p.set(ascii(id), 0);
    new DataView(p.buffer).setUint32(4, text.length, true);
    p.set(text, 8);
    parts.push(p);
  }
  const body = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(12 + body);
  out.set(ascii('LIST'), 0);
  new DataView(out.buffer).setUint32(4, 4 + body, true);
  out.set(ascii('INFO'), 8);
  let o = 12;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** 32-bit float WAV: exactly the samples we have, also those beyond ±1. For projects. */
export function encodeFloatWav(channels, sampleRate) {
  const nch = channels.length, n = channels[0].length, size = n * nch * 4, out = new Uint8Array(44 + size), dv = new DataView(out.buffer);
  out.set(ascii('RIFF'), 0); dv.setUint32(4, 36 + size, true); out.set(ascii('WAVEfmt '), 8);
  dv.setUint32(16, 16, true); dv.setUint16(20, 3, true); dv.setUint16(22, nch, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * nch * 4, true); dv.setUint16(32, nch * 4, true); dv.setUint16(34, 32, true);
  out.set(ascii('data'), 36); dv.setUint32(40, size, true);
  const f = new Float32Array(out.buffer, 44);
  for (let c = 0; c < nch; c++) { const x = channels[c]; for (let i = 0, o = c; i < n; i++, o += nch) f[o] = x[i]; }
  return out;
}

/** 16-bit PCM WAV (or 24-bit) from planar Float32 channels. Values beyond ±1 are clipped. */
export function encodeWav(channels, sampleRate, { bits = 16, meta = null } = {}) {
  const nch = channels.length, n = channels[0].length, bps = bits / 8;
  const info = infoChunk(meta);
  const dataBytes = n * nch * bps;
  const total = 44 + dataBytes + (dataBytes & 1) + (info ? info.length : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set(ascii('RIFF'), 0); dv.setUint32(4, total - 8, true); out.set(ascii('WAVE'), 8);
  out.set(ascii('fmt '), 12); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, nch, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * nch * bps, true); dv.setUint16(32, nch * bps, true); dv.setUint16(34, bits, true);
  out.set(ascii('data'), 36); dv.setUint32(40, dataBytes, true);
  let o = 44;
  if (bits === 16) {
    for (let i = 0; i < n; i++) for (let c = 0; c < nch; c++) {
      let s = channels[c][i]; s = s > 1 ? 1 : s < -1 ? -1 : s;
      dv.setInt16(o, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true); o += 2;
    }
  } else {
    for (let i = 0; i < n; i++) for (let c = 0; c < nch; c++) {
      let s = channels[c][i]; s = s > 1 ? 1 : s < -1 ? -1 : s;
      const v = s < 0 ? Math.round(s * 8388608) : Math.round(s * 8388607);
      out[o] = v & 255; out[o + 1] = (v >> 8) & 255; out[o + 2] = (v >> 16) & 255; o += 3;
    }
  }
  o += dataBytes & 1;
  if (info) out.set(info, o);
  return out;
}

export const wavSize = (seconds, sampleRate, channels, bits = 16) => 44 + Math.round(seconds * sampleRate) * channels * bits / 8;

// ─── MP3 ──────────────────────────────────────────────────────────────────────

/** ID3v2.3 tag with title, artist, album, year and comment. */
export function id3Tag(meta) {
  const frames = [];
  const textFrame = (id, v) => {
    const enc = [1, 0xff, 0xfe]; // UTF-16 with BOM
    for (const ch of String(v)) { const c = ch.codePointAt(0); if (c > 0xffff) continue; enc.push(c & 255, c >> 8); }
    return frame(id, new Uint8Array(enc));
  };
  const frame = (id, body) => {
    const f = new Uint8Array(10 + body.length);
    f.set(ascii(id), 0);
    new DataView(f.buffer).setUint32(4, body.length);
    f.set(body, 10);
    return f;
  };
  if (meta?.title) frames.push(textFrame('TIT2', meta.title));
  if (meta?.artist) frames.push(textFrame('TPE1', meta.artist));
  if (meta?.album) frames.push(textFrame('TALB', meta.album));
  if (meta?.year) frames.push(textFrame('TYER', meta.year));
  if (meta?.comment) {
    const enc = [1, 0x65, 0x6e, 0x67, 0xff, 0xfe, 0, 0, 0xff, 0xfe]; // UTF-16, "eng", empty description
    for (const ch of String(meta.comment)) { const c = ch.codePointAt(0); if (c > 0xffff) continue; enc.push(c & 255, c >> 8); }
    frames.push(frame('COMM', new Uint8Array(enc)));
  }
  frames.push(textFrame('TSSE', 'Audio Studio (LAME)'));
  const size = frames.reduce((s, f) => s + f.length, 0);
  const out = new Uint8Array(10 + size);
  out.set(ascii('ID3'), 0); out[3] = 3; out[4] = 0; out[5] = 0;
  out[6] = (size >> 21) & 0x7f; out[7] = (size >> 14) & 0x7f; out[8] = (size >> 7) & 0x7f; out[9] = size & 0x7f;
  let o = 10;
  for (const f of frames) { out.set(f, o); o += f.length; }
  return out;
}

export const MP3_RATES = [48000, 44100, 32000, 24000, 22050, 16000];
export const mp3Rate = sr => (MP3_RATES.includes(sr) ? sr : sr > 44100 ? 48000 : 44100);
export const mp3Size = (seconds, kbps) => Math.round(seconds * kbps * 1000 / 8) + 400;

/** Encode planar Float32 channels to MP3 in a worker. onProgress(0..1). */
export function encodeMp3(channels, sampleRate, { kbps = 192, meta = null, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const w = mp3Worker();
    w.onmessage = e => {
      if (e.data.progress !== undefined) onProgress?.(e.data.progress);
      if (e.data.done) { w.terminate(); resolve(e.data.done); }
      if (e.data.error) { w.terminate(); reject(new Error(e.data.error)); }
    };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'MP3 encoder failed')); };
    const copies = channels.map(c => c.slice());
    w.postMessage({ channels: copies, sampleRate, kbps, id3: meta && Object.values(meta).some(v => v) ? id3Tag(meta) : null }, copies.map(c => c.buffer));
  });
}

/** Run a job of process-worker.js. */
export function process(job, channels, sampleRate, options = {}, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./process-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) { onProgress?.(data.progress); return; }
      w.terminate();
      if (data.error) reject(new Error(data.error)); else resolve(data.bytes || data.channels);
    };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'worker')); };
    const copies = channels.map(c => c.slice());
    w.postMessage({ job, channels: copies, sampleRate, ...options }, copies.map(c => c.buffer));
  });
}

/** M4A (AAC) or OGG (Opus) through Mediabunny. */
export async function encodeCompressed(channels, sampleRate, { format, kbps = 192, meta = {}, onProgress } = {}) {
  const mb = format === 'm4a' ? await aacEncoder() : await mediabunny();
  const target = new mb.BufferTarget();
  const out = new mb.Output({ format: format === 'm4a' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.OggOutputFormat(), target });
  const src = new mb.AudioBufferSource({ codec: format === 'm4a' ? 'aac' : 'opus', bitrate: kbps * 1000 });
  out.addAudioTrack(src);
  const tags = Object.fromEntries([['title', meta.title], ['artist', meta.artist], ['album', meta.album], ['comment', meta.comment], ['date', /^\d{4}$/.test(meta.year || '') ? new Date(Date.UTC(+meta.year, 0, 1)) : null]].filter(([, v]) => v));
  if (Object.keys(tags).length) out.setMetadataTags(tags);
  await out.start();
  const n = channels[0].length;
  for (let at = 0; at < n; at += sampleRate) {
    const len = Math.min(sampleRate, n - at), b = makeBuffer(channels.length, len, sampleRate);
    channels.forEach((c, k) => b.copyToChannel(c.subarray(at, at + len), k));
    await src.add(b);
    onProgress?.(at / n);
  }
  await out.finalize();
  onProgress?.(1);
  return new Uint8Array(target.buffer);
}
export const canEncodeOpus = async () => { try { return await (await mediabunny()).canEncodeAudio('opus'); } catch { return false; } };

/** Planar channel arrays of a buffer, mixed down to mono or up to stereo if asked. */
export function channelData(buffer, channels = buffer.numberOfChannels) {
  const src = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  if (channels === src.length) return src;
  if (channels === 1) {
    const m = new Float32Array(buffer.length);
    for (const d of src) for (let i = 0; i < m.length; i++) m[i] += d[i] / src.length;
    return [m];
  }
  return [src[0], src[0]];
}
