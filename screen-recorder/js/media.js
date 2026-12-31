// media.js
// Reading recorded files: making them seekable, metadata, thumbnails, waveforms and sound.

import { mediabunny } from './lib.js';
import { soundTimes, decodeFrom, SLACK } from '../../shared/sound-spans.js';

/**
 * Collects a muxer's output as a Blob without holding one big buffer in memory. Muxers go back
 * to fill in the header at the end, so later writes replace the ranges they cover.
 */
export function blobTarget(mb) {
  let parts = [];   // { start, blob }, sorted, not overlapping
  const write = (start, blob) => {
    const end = start + blob.size;
    const last = parts.at(-1);
    if (!last || start >= last.start + last.blob.size) { parts.push({ start, blob }); return; }
    const next = [];
    for (const p of parts) {
      const pe = p.start + p.blob.size;
      if (pe <= start || p.start >= end) { next.push(p); continue; }
      if (p.start < start) next.push({ start: p.start, blob: p.blob.slice(0, start - p.start) });
      if (pe > end) next.push({ start: end, blob: p.blob.slice(end - p.start) });
    }
    next.push({ start, blob });
    parts = next.sort((a, b) => a.start - b.start);
  };
  const target = new mb.StreamTarget(new WritableStream({
    write(chunk) { write(chunk.position, new Blob([chunk.data])); },
  }), { chunked: true, chunkSize: 4 * 1024 * 1024 });
  return { target, blob: type => new Blob(parts.map(p => p.blob), { type }) };
}

export async function openInput(blob) {
  const mb = await mediabunny();
  return { mb, input: new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS }) };
}

/**
 * MediaRecorder writes files without a length or an index, which players cannot seek in.
 * Copies the packets (no re-encoding) into a proper file and reads its metadata.
 */
export async function finalize(blob, kind, info = {}) {
  let out = blob;
  try {
    const { mb, input } = await openInput(blob);
    const mp4 = /mp4/.test(blob.type);
    const t = blobTarget(mb);
    const output = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: false }) : new mb.WebMOutputFormat(), target: t.target });
    const conv = await mb.Conversion.init({ input, output, showWarnings: false });
    if (!conv.isValid) throw new Error('cannot copy');
    await conv.execute();
    out = t.blob(blob.type);
    input.dispose?.();
  } catch (err) { console.warn('finalize', kind, err); }
  const { input } = await openInput(out);
  const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
  const meta = { blob: out, type: out.type, duration: await input.computeDuration(), hasAudio: !!a, width: 0, height: 0, fps: 0 };
  if (v) Object.assign(meta, { width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), fps: info.fps || 30 });
  input.dispose?.();
  if (kind !== 'mic' && !v) throw new Error('no picture');
  return meta;
}

/** count small frames of a video track, evenly spread: [canvas-made data URLs]. */
export async function filmstrip(track, count, height = 96) {
  const { mb, input } = await openInput(track.blob);
  const v = await input.getPrimaryVideoTrack();
  const width = Math.max(2, Math.round(height * track.width / track.height));
  const sink = new mb.CanvasSink(v, { width, height, fit: 'contain', poolSize: 1 });
  const out = [];
  const times = Array.from({ length: count }, (_, i) => track.duration * (i + 0.5) / count);
  for await (const f of sink.canvasesAtTimestamps(times)) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    if (f) c.getContext('2d').drawImage(f.canvas, 0, 0);
    out.push(c);
  }
  input.dispose?.();
  return out;
}

/** The last picture of a track at full size, as a canvas. */
export async function lastPicture(track) {
  const { mb, input } = await openInput(track.blob);
  try {
    const v = await input.getPrimaryVideoTrack();
    const f = await new mb.CanvasSink(v, { width: track.width, height: track.height, fit: 'fill' }).getCanvas(track.duration);
    return f?.canvas || null;
  } finally { input.dispose?.(); }
}

export const RATE = 48000;
const timesOf = new WeakMap();   // file → when its pieces of sound start

/** Reads a track's sound as a gapless 48 kHz stereo stream, in order and without loading it all. */
export class PcmReader {
  static async open(blob) {
    const r = new PcmReader();
    const { mb, input } = await openInput(blob);
    r.input = input;
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) { input.dispose?.(); return null; }
    r.sink = new mb.AudioBufferSink(track);
    if (track.codec === 'opus' && window.AudioDecoder) {
      if (!timesOf.has(blob)) timesOf.set(blob, await soundTimes(mb, track));
      r.decode = from => decodeFrom(mb, track, timesOf.get(blob), from);
    } else r.decode = from => r.sink.buffers(from);
    return r;
  }
  start(seconds) {
    this.pos = Math.round(seconds * RATE);  // next output sample
    this.cursor = null;                     // where the next decoded buffer continues
    this.queue = [];                        // { at, ch: [L, R] }
    this.iter = this.decode(Math.max(0, seconds - 0.1))[Symbol.asyncIterator]();
    this.ended = false;
  }
  async fill(until) {
    while (!this.ended && (this.cursor === null || this.cursor < until)) {
      const r = await this.iter.next();
      if (r.done) { this.ended = true; break; }
      const { buffer, timestamp } = r.value;
      let ch = [buffer.getChannelData(0), buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1))];
      if (buffer.sampleRate !== RATE) {
        const f = buffer.sampleRate / RATE, n = Math.round(buffer.length / f);
        ch = ch.map(d => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * f, k = Math.floor(p); o[i] = d[k] + ((d[k + 1] ?? d[k]) - d[k]) * (p - k); } return o; });
      }
      let at = Math.round(timestamp * RATE);
      // Container timestamps are rounded to milliseconds; following them exactly would click
      if (this.cursor !== null && Math.abs(at - this.cursor) <= RATE * SLACK) at = this.cursor;
      if (this.cursor !== null) at = Math.max(at, this.cursor);
      this.queue.push({ at, ch });
      this.cursor = at + ch[0].length;
    }
  }
  /** Adds the next n samples, times gain, onto out = [L, R]. */
  async mix(out, n, gain) {
    const from = this.pos, to = from + n;
    await this.fill(to);
    for (const q of this.queue) {
      const a = Math.max(from, q.at), b = Math.min(to, q.at + q.ch[0].length);
      for (let c = 0; c < 2; c++) { const src = q.ch[c], dst = out[c]; for (let i = a; i < b; i++) dst[i - from] += src[i - q.at] * gain; }
    }
    this.queue = this.queue.filter(q => q.at + q.ch[0].length > to);
    this.pos = to;
  }
  close() { try { this.iter?.return?.(); } catch { /* done */ } this.input.dispose?.(); }
}

/** Loudest value per 1/50 s, for the waveform. */
export async function peaks(blob, duration, perSecond = 50) {
  const reader = await PcmReader.open(blob);
  if (!reader) return null;
  reader.start(0);
  const step = RATE / perSecond, data = new Float32Array(Math.ceil(duration * perSecond));
  const block = perSecond; // one second at a time
  for (let i = 0; i < data.length; i += block) {
    const L = new Float32Array(RATE), R = new Float32Array(RATE);
    await reader.mix([L, R], RATE, 1);
    for (let k = 0; k < block && i + k < data.length; k++) {
      let m = 0;
      for (let j = k * step; j < (k + 1) * step; j += 3) m = Math.max(m, Math.abs(L[j]), Math.abs(R[j]));
      data[i + k] = m;
    }
  }
  reader.close();
  return { perSecond, data };
}
