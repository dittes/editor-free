// ops.js
// Everything that leaves the app: video and sound export, still frames, the storyboard for
// PDF and print, and the project handed to Video Studio.

import { mediabunny, aacEncoder, mp3Encoder } from './lib.js';
import { drawFrame, frameSize, layers, sceneOf, zoomLayer, zoomRect } from './compose.js';
import { blobTarget, openInput, lastPicture, PcmReader, RATE } from './media.js';

export const canvasBlob = (c, type = 'image/png', q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), type, q));
const check = signal => { if (signal?.aborted) throw new DOMException('cancelled', 'AbortError'); };

/** Sound sources of a recording with their volume, leaving out silent ones. */
function soundTracks(doc) {
  const v = doc.edit.volume;
  return [[doc.voiceTrack, v.voice], [doc.systemTrack, v.system]].filter(([tr, vol]) => tr && vol > 0);
}

/** The single original file, when nothing would change by exporting it. */
export function untouched(doc, format, short) {
  const kinds = Object.keys(doc.tracks);
  const tr = doc.tracks[kinds[0]];
  const v = doc.edit.volume, look = doc.look;
  if (kinds.length !== 1 || !tr.width || doc.shortened || doc.edit.zooms.length || (doc.edit.subs.show && doc.edit.subs.cues.length) || short || look.bg !== 'none' || look.aspect !== 'source') return null;
  if (tr.duration < doc.duration - 0.1) return null;   // a still screen: the last picture has to be held to the end
  if (kinds[0] === 'camera' && look.cam.mirror) return null;
  if (tr.hasAudio && (kinds[0] === 'camera' ? v.voice : v.system) !== 1) return null;
  return tr.type === `video/${format}` ? tr.blob : null;
}

/** Which export formats this browser can write: { mp4, webm }. */
export async function videoFormats(doc, short = null) {
  if (!('VideoEncoder' in window)) return { mp4: false, webm: false };
  const mb = await mediabunny();
  const { width, height } = frameSize(doc.look, doc.tracks, short);
  const o = { width, height, bitrate: 4e6 };
  return { mp4: await mb.canEncodeVideo('avc', o), webm: (await mb.canEncodeVideo('vp9', o)) || (await mb.canEncodeVideo('vp8', o)) };
}

export function videoBitrate(w, h, fps, quality) {
  return Math.round(Math.max(1.2e6, Math.min(50e6, w * h * Math.pow(fps / 30, 0.7) * 30 * (quality === 'high' ? 0.18 : quality === 'small' ? 0.04 : 0.09))));
}

/** Frames of one picture track at rising times. */
class Feeder {
  static async open(track, maxShort) {
    const f = new Feeder();
    const { mb, input } = await openInput(track.blob);
    f.input = input;
    const v = await input.getPrimaryVideoTrack();
    if (!v || !(await v.canDecode())) throw new Error('This browser cannot read the recording.');
    // Decode no larger than needed
    const s = Math.min(1, maxShort / Math.min(track.width, track.height));
    const opts = { poolSize: 2, width: Math.max(2, Math.round(track.width * s / 2) * 2), height: Math.max(2, Math.round(track.height * s / 2) * 2), fit: 'contain' };
    f.sink = new mb.CanvasSink(v, opts);
    f.first = await v.getFirstTimestamp();
    return f;
  }
  start(times) { this.iter = this.sink.canvasesAtTimestamps(times.map(t => Math.max(t, this.first)))[Symbol.asyncIterator](); this.last = null; }
  async next() {
    const r = await this.iter.next();
    if (!r.done && r.value) this.last = r.value.canvas;
    return this.last;
  }
  close() { try { this.iter?.return?.(); } catch { /* done */ } this.input.dispose?.(); }
}

const usedKinds = doc => { const s = sceneOf(doc.look, doc.tracks); return s === 'voice' ? [] : s === 'screen' || s === 'camera' ? [s] : ['screen', 'camera']; };

/** Renders the recording as it looks on the stage. Returns a Blob. */
export async function renderVideo(doc, { format = 'mp4', short = null, fps = 30, quality = 'standard', onProgress = () => {}, signal } = {}) {
  const same = untouched(doc, format, short);
  if (same) { onProgress(1); return same; }
  const mb = format === 'mp4' ? await aacEncoder() : await mediabunny();
  const { width: W, height: H } = frameSize(doc.look, doc.tracks, short);
  const bitrate = videoBitrate(W, H, fps, quality);
  const codec = format === 'mp4' ? 'avc' : (await mb.canEncodeVideo('vp9', { width: W, height: H, bitrate })) ? 'vp9' : 'vp8';
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });

  const t = blobTarget(mb);
  const output = new mb.Output({ format: format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: false }) : new mb.WebMOutputFormat(), target: t.target });
  const video = new mb.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  const feeders = {};
  let sound = null;
  let started = false;
  try {
    for (const k of usedKinds(doc)) feeders[k] = await Feeder.open(doc.tracks[k], Math.min(W, H) * (k === 'screen' || !doc.tracks.screen ? Math.max(1, ...doc.edit.zooms.map(z => z.scale)) : 1));
    sound = await Sound.open(doc);
    let audio = null;
    if (sound.readers.length) {
      audio = new mb.AudioBufferSource({ codec: format === 'mp4' ? 'aac' : 'opus', bitrate: 160000 });
      output.addAudioTrack(audio);
    }
    await output.start();
    started = true;
    const frames = Math.max(1, Math.round(doc.length * fps));
    const times = Array.from({ length: frames }, (_, i) => doc.toSrc(i / fps));
    for (const f of Object.values(feeders)) f.start(times);
    const seconds = frames / fps;
    let done = 0;       // seconds of sound written
    for (let i = 0; i < frames; i++) {
      check(signal);
      if (audio && i / fps >= done) { await audio.add(await sound.block(Math.min(1, seconds - done))); done += 1; }
      const pics = {};
      for (const [k, f] of Object.entries(feeders)) pics[k] = await f.next();
      drawFrame(ctx, doc.look, doc.tracks, pics, W, H, doc.extras(times[i]));
      await video.add(i / fps, 1 / fps);
      if (i % 5 === 0) onProgress(i / frames);
    }
    await output.finalize();
    onProgress(1);
    return t.blob(`video/${format}`);
  } catch (err) {
    if (started) await output.cancel().catch(() => {});
    throw err;
  } finally {
    for (const f of Object.values(feeders)) f.close();
    sound?.close();
  }
}

const FADE = 240;                      // samples (5 ms) around a cut, so that it does not click

/** The sound of the finished recording, second by second, without what was cut out. */
class Sound {
  static async open(doc) {
    const s = new Sound();
    s.readers = [];
    for (const [tr, gain] of soundTracks(doc)) { const reader = await PcmReader.open(tr.blob); if (reader) s.readers.push({ reader, gain }); }
    s.parts = [];
    let at = 0;
    for (const p of doc.parts) { const from = Math.round(at * RATE); at += p.end - p.start; s.parts.push({ start: p.start, from, to: Math.round(at * RATE) }); }
    s.pos = 0;
    s.next = 0;
    return s;
  }
  async block(seconds) {
    const n = Math.max(1, Math.round(seconds * RATE));
    const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE });
    const out = [buf.getChannelData(0), buf.getChannelData(1)];
    for (let i = 0; i < n;) {
      if (this.next < this.parts.length && this.pos >= this.parts[this.next].from) {
        for (const { reader } of this.readers) reader.start(this.parts[this.next].start);
        this.next++;
      }
      const part = this.parts[this.next - 1], last = this.next === this.parts.length;
      const len = last ? n - i : Math.min(n - i, part.to - this.pos);
      if (len > 0) {
        const view = out.map(d => d.subarray(i, i + len));
        for (const { reader, gain } of this.readers) await reader.mix(view, len, gain);
        for (let k = 0; k < len; k++) {
          const p = this.pos + k, a = this.next > 1 ? (p - part.from) / FADE : 1, b = last ? 1 : (part.to - p) / FADE, g = Math.min(a, b);
          if (g < 1) for (const d of view) d[k] *= g;
        }
      }
      i += len; this.pos += len;
    }
    for (const d of out) for (let i = 0; i < n; i++) d[i] = softClip(d[i]);
    return buf;
  }
  close() { for (const { reader } of this.readers) reader.close(); }
}
/** Leaves normal levels alone and rounds off peaks that voice and computer sound add up to. */
const softClip = x => { const a = Math.abs(x); return a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2)); };

/** Only the sound, as MP3 or WAV. */
export async function renderSound(doc, { format = 'mp3', onProgress = () => {}, signal } = {}) {
  const mb = format === 'mp3' ? await mp3Encoder() : await mediabunny();
  const t = blobTarget(mb);
  const output = new mb.Output({ format: format === 'mp3' ? new mb.Mp3OutputFormat() : new mb.WavOutputFormat(), target: t.target });
  const audio = new mb.AudioBufferSource(format === 'mp3' ? { codec: 'mp3', bitrate: 192000 } : { codec: 'pcm-s16' });
  output.addAudioTrack(audio);
  let sound = null;
  try {
    sound = await Sound.open(doc);
    if (!sound.readers.length) throw new Error('This recording has no sound.');
    await output.start();
    const { length } = doc;
    for (let s = 0; s < length; s += 1) {
      check(signal);
      await audio.add(await sound.block(Math.min(1, length - s)));
      onProgress(s / length);
    }
    await output.finalize();
    return t.blob(format === 'mp3' ? 'audio/mpeg' : 'audio/wav');
  } finally { sound?.close(); }
}

export const hasSound = doc => soundTracks(doc).length > 0;

/** Finished frames at the given times, each passed to use(canvas, time, index). */
export async function framesAt(doc, times, short, use) {
  const { width: W, height: H } = frameSize(doc.look, doc.tracks, short);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const feeders = {};
  try {
    for (const k of usedKinds(doc)) { feeders[k] = await Feeder.open(doc.tracks[k], Math.min(W, H) * (k === 'screen' || !doc.tracks.screen ? Math.max(1, ...doc.edit.zooms.map(z => z.scale)) : 1)); feeders[k].start(times); }
    for (const [i, time] of times.entries()) {
      const pics = {};
      for (const [k, f] of Object.entries(feeders)) pics[k] = await f.next();
      drawFrame(ctx, doc.look, doc.tracks, pics, W, H, doc.extras(time));
      await use(canvas, time, i);
    }
  } finally { for (const f of Object.values(feeders)) f.close(); }
}

export async function stillFrame(doc, time) {
  let blob = null;
  await framesAt(doc, [time], null, async c => { blob = await canvasBlob(c); });
  return blob;
}

/** One A4 page with twelve frames and their times, for PDF and print. */
export async function storyboard(doc, clock) {
  const cols = 3, rows = 4, N = cols * rows;
  const W = 1654, H = 2339, m = 90, gap = 36, head = 150;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#18181b'; g.font = '600 40px system-ui, sans-serif';
  g.fillText(doc.name, m, m + 30, W - 2 * m);
  const size = frameSize(doc.look, doc.tracks);
  g.fillStyle = '#71717a'; g.font = '26px system-ui, sans-serif';
  g.fillText(`${clock(doc.length)} · ${size.width}×${size.height}`, m, m + 78);
  const cw = (W - 2 * m - gap * (cols - 1)) / cols;
  const ch = Math.min(cw * size.height / size.width + 46, (H - 2 * m - head - gap * (rows - 1)) / rows);
  const ih = ch - 46, iw = Math.min(cw, ih * size.width / size.height);
  const times = Array.from({ length: N }, (_, i) => doc.toSrc(doc.length * (i + 0.5) / N));
  await framesAt(doc, times, 540, (pic, time, i) => {
    const x = m + (i % cols) * (cw + gap), y = m + head + Math.floor(i / cols) * (ch + gap);
    g.drawImage(pic, x + (cw - iw) / 2, y, iw, ih);
    g.strokeStyle = '#d4d4d8'; g.lineWidth = 2; g.strokeRect(x + (cw - iw) / 2, y, iw, ih);
    g.fillStyle = '#3f3f46'; g.font = '24px ui-monospace, monospace';
    g.fillText(`${i + 1}  ·  ${clock(doc.toOut(time))}`, x + (cw - iw) / 2, y + ih + 32);
  });
  return { name: doc.name, images: [{ canvas: c, width: 595.28, height: 841.89 }] };
}

const ext = type => (/mp4/.test(type) ? (type.startsWith('audio') ? 'm4a' : 'mp4') : /ogg/.test(type) ? 'ogg' : 'webm');

/** The recorded files as they came from the browser: [{ name, blob }]. labels = { screen, camera, mic }. */
export function originals(doc, labels) {
  return Object.entries(doc.tracks).map(([k, tr]) => ({ kind: k, name: `${safeName(doc.name)} – ${labels[k]}.${ext(tr.type)}`, blob: tr.blob }));
}
export const safeName = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || 'recording';

/**
 * The recording as an editable project for Video Studio (receiveHandoff in video/js/app.js): the files,
 * where each one goes and the subtitles. hold = { file, start, out } is a still that continues a picture whose file
 * ends early (a screen on which nothing moves sends no new pictures). Boxes are fractions of the frame, crops fractions of the picture.
 */
export async function videoProject(doc, labels) {
  const { width: W, height: H } = frameSize(doc.look, doc.tracks);
  const files = [], clips = [];
  const list = layers(doc.look, doc.tracks, W, H), target = zoomLayer(list);
  if (list.length && (doc.look.bg !== 'none')) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    drawFrame(c.getContext('2d'), doc.look, doc.tracks, {}, W, H, { only: 'background' });
    files.push(new File([await canvasBlob(c)], `${labels.background}.png`, { type: 'image/png' }));
    clips.push({ file: 0, kind: 'image', start: 0, in: 0, out: doc.length, box: { x: 0, y: 0, w: 1, h: 1 } });
  }
  const volume = { screen: doc.edit.volume.system, camera: doc.edit.volume.voice, mic: doc.edit.volume.voice };
  for (const { kind, name, blob } of originals(doc, labels)) {
    const l = list.find(x => x.kind === kind);
    if (!l && !doc.tracks[kind].hasAudio) continue;   // a hidden picture without sound
    const i = files.push(new File([blob], name, { type: blob.type })) - 1;
    const end = doc.tracks[kind].duration;
    let still = null;
    for (const p of pieces(doc, l && l === target)) {
      const clip = { file: i, source: kind, kind: l ? 'video' : 'audio', start: doc.toOut(p.start), in: p.start, out: p.end, volume: volume[kind] };
      if (l) {
        Object.assign(clip, { box: { x: l.x / W, y: l.y / H, w: l.w / W, h: l.h / H }, crop: l.crop, flipH: !!l.mirror, radius: Math.min(0.5, l.radius / Math.min(l.w, l.h)) });
        if (p.zoom) {   // Video Studio has no moving zoom: it shows the enlarged part from start to end
          const r = zoomRect(p.zoom), c = l.crop, x = l.mirror ? 1 - r.x - r.w : r.x;
          clip.crop = { x: c.x + x * c.w, y: c.y + r.y * c.h, w: c.w * r.w, h: c.h * r.h };
        }
        if (end < p.end - 0.1) {
          if (still === null) { const c = await lastPicture(doc.tracks[kind]); still = c ? files.push(new File([await canvasBlob(c)], name.replace(/\.\w+$/, '.png'), { type: 'image/png' })) - 1 : -1; }
          if (still >= 0) clip.hold = { file: still, start: clip.start + Math.max(0, end - p.start), out: p.end - Math.max(p.start, end) };
        }
      } else if (p.start >= end) continue;
      clips.push(clip);
    }
  }
  // Pictures from bottom to top, as the layers are drawn
  const order = c => (c.kind === 'image' ? -1 : c.kind === 'audio' ? 9 : list.findIndex(l => l.kind === c.source));
  clips.sort((a, b) => order(a) - order(b));
  return { app: 'screen-recorder', name: doc.name, settings: { width: W, height: H, fps: Math.max(30, ...Object.values(doc.tracks).map(tr => tr.fps || 0)), background: '#000000' }, files, clips, subtitles: doc.edit.subs.show ? doc.outCues : [] };
}

/** The parts of the recording, split where a zoom begins or ends if zooms are asked for: [{ start, end, zoom }]. */
function pieces(doc, zooms) {
  if (!zooms) return doc.parts;
  const out = [];
  for (const p of doc.parts) {
    const at = [p.start, ...doc.edit.zooms.flatMap(z => [z.start, z.end]).filter(x => x > p.start + 0.05 && x < p.end - 0.05).sort((a, b) => a - b), p.end];
    for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > 0.04) out.push({ start: at[i - 1], end: at[i], zoom: doc.edit.zooms.find(z => z.start < at[i] - 0.05 && z.end > at[i - 1] + 0.05) || null });
  }
  return out;
}

/** The speech for the subtitles: mono, 16 kHz, over the whole trimmed recording. */
export async function speechSamples(doc, signal) {
  const rate = 16000, k = RATE / rate, from = doc.trimStart, len = doc.trimEnd - from;
  const reader = await PcmReader.open((doc.voiceTrack || doc.systemTrack).blob);
  if (!reader) throw new Error('This recording has no sound.');
  // A low-pass filter before leaving out samples, or high tones fold down into the speech
  const T = 24, taps = Float32Array.from({ length: 2 * T + 1 }, (_, i) => { const x = (i - T) / k * 0.92; return (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (0.5 + 0.5 * Math.cos(Math.PI * (i - T) / (T + 1))); });
  const sum = taps.reduce((a, b) => a + b, 0) * 2;
  const n = Math.ceil(len * rate), out = new Float32Array(n), all = new Float32Array(n * k + 2 * T);
  try {
    reader.start(from);
    for (let i = T; i < all.length - T; i += RATE) {
      check(signal);
      const m = Math.min(RATE, all.length - T - i), b = [new Float32Array(m), new Float32Array(m)];
      await reader.mix(b, m, 1);
      for (let j = 0; j < m; j++) all[i + j] = b[0][j] + b[1][j];
    }
  } finally { reader.close(); }
  for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j <= 2 * T; j++) v += all[i * k + j] * taps[j]; out[i] = v / sum; }
  return out;
}

const stamp = (s, sep) => { const ms = Math.round(s * 1000), p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`; };
/** The subtitles as a file: srt or vtt. */
export function subtitleFile(doc, format) {
  const rows = doc.outCues.map((c, i) => `${format === 'srt' ? `${i + 1}\n` : ''}${stamp(c.start, format === 'srt' ? ',' : '.')} --> ${stamp(c.end, format === 'srt' ? ',' : '.')}\n${c.text}\n`);
  return new Blob([format === 'srt' ? rows.join('\n') : `WEBVTT\n\n${rows.join('\n')}`], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' });
}
