// ops.js
// Everything that leaves the app: video and sound export, still frames, the storyboard for
// PDF and print, and the project handed to Video Studio.

import { mediabunny, aacEncoder, mp3Encoder } from './lib.js';
import { drawFrame, frameSize, layers, sceneOf } from './compose.js';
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
  if (kinds.length !== 1 || !tr.width || doc.trimmed || short || look.bg !== 'none' || look.aspect !== 'source') return null;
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
  const feeders = {}, readers = [];
  let started = false;
  try {
    for (const k of usedKinds(doc)) feeders[k] = await Feeder.open(doc.tracks[k], Math.min(W, H));
    for (const [tr, gain] of soundTracks(doc)) { const reader = await PcmReader.open(tr.blob); if (reader) { reader.start(doc.trimStart); readers.push({ reader, gain }); } }
    let audio = null;
    if (readers.length) {
      audio = new mb.AudioBufferSource({ codec: format === 'mp4' ? 'aac' : 'opus', bitrate: 160000 });
      output.addAudioTrack(audio);
    }
    await output.start();
    started = true;
    const frames = Math.max(1, Math.round(doc.length * fps));
    const times = Array.from({ length: frames }, (_, i) => doc.trimStart + i / fps);
    for (const f of Object.values(feeders)) f.start(times);
    const seconds = frames / fps;
    let done = 0;       // seconds of sound written
    for (let i = 0; i < frames; i++) {
      check(signal);
      if (audio && i / fps >= done) { await audio.add(await mixBlock(readers, Math.min(1, seconds - done))); done += 1; }
      const pics = {};
      for (const [k, f] of Object.entries(feeders)) pics[k] = await f.next();
      drawFrame(ctx, doc.look, doc.tracks, pics, W, H, { wave: doc.wave && { ...doc.wave, time: times[i] } });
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
    for (const { reader } of readers) reader.close();
  }
}

async function mixBlock(readers, seconds) {
  const n = Math.max(1, Math.round(seconds * RATE));
  const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE });
  const out = [buf.getChannelData(0), buf.getChannelData(1)];
  for (const { reader, gain } of readers) await reader.mix(out, n, gain);
  for (const d of out) for (let i = 0; i < n; i++) d[i] = softClip(d[i]);
  return buf;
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
  const readers = [];
  try {
    for (const [tr, gain] of soundTracks(doc)) { const reader = await PcmReader.open(tr.blob); if (reader) { reader.start(doc.trimStart); readers.push({ reader, gain }); } }
    if (!readers.length) throw new Error('This recording has no sound.');
    await output.start();
    for (let s = 0; s < doc.length; s += 1) {
      check(signal);
      await audio.add(await mixBlock(readers, Math.min(1, doc.length - s)));
      onProgress(s / doc.length);
    }
    await output.finalize();
    return t.blob(format === 'mp3' ? 'audio/mpeg' : 'audio/wav');
  } finally { for (const { reader } of readers) reader.close(); }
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
    for (const k of usedKinds(doc)) { feeders[k] = await Feeder.open(doc.tracks[k], Math.min(W, H)); feeders[k].start(times); }
    for (const [i, time] of times.entries()) {
      const pics = {};
      for (const [k, f] of Object.entries(feeders)) pics[k] = await f.next();
      drawFrame(ctx, doc.look, doc.tracks, pics, W, H, { wave: doc.wave && { ...doc.wave, time } });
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
  const times = Array.from({ length: N }, (_, i) => doc.trimStart + doc.length * (i + 0.5) / N);
  await framesAt(doc, times, 540, (pic, time, i) => {
    const x = m + (i % cols) * (cw + gap), y = m + head + Math.floor(i / cols) * (ch + gap);
    g.drawImage(pic, x + (cw - iw) / 2, y, iw, ih);
    g.strokeStyle = '#d4d4d8'; g.lineWidth = 2; g.strokeRect(x + (cw - iw) / 2, y, iw, ih);
    g.fillStyle = '#3f3f46'; g.font = '24px ui-monospace, monospace';
    g.fillText(`${i + 1}  ·  ${clock(time - doc.trimStart)}`, x + (cw - iw) / 2, y + ih + 32);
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
 * and where each one goes. hold = { file, start, out } is a still that continues a picture whose file
 * ends early (a screen on which nothing moves sends no new pictures). Boxes are fractions of the frame, crops fractions of the picture.
 */
export async function videoProject(doc, labels) {
  const { width: W, height: H } = frameSize(doc.look, doc.tracks);
  const files = [], clips = [];
  const inSec = doc.trimStart, outSec = doc.trimEnd;
  const list = layers(doc.look, doc.tracks, W, H);
  if (list.length && (doc.look.bg !== 'none')) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    drawFrame(c.getContext('2d'), doc.look, doc.tracks, {}, W, H, { only: 'background' });
    files.push(new File([await canvasBlob(c)], `${labels.background}.png`, { type: 'image/png' }));
    clips.push({ file: 0, kind: 'image', in: 0, out: doc.length, box: { x: 0, y: 0, w: 1, h: 1 } });
  }
  const volume = { screen: doc.edit.volume.system, camera: doc.edit.volume.voice, mic: doc.edit.volume.voice };
  for (const { kind, name, blob } of originals(doc, labels)) {
    const i = files.push(new File([blob], name, { type: blob.type })) - 1;
    const l = list.find(x => x.kind === kind);
    const clip = { file: i, source: kind, kind: l ? 'video' : 'audio', in: inSec, out: outSec, volume: volume[kind] };
    if (l) Object.assign(clip, { box: { x: l.x / W, y: l.y / H, w: l.w / W, h: l.h / H }, crop: l.crop, flipH: !!l.mirror, radius: Math.min(0.5, l.radius / Math.min(l.w, l.h)) });
    else if (!doc.tracks[kind].hasAudio) { files.pop(); continue; }   // a hidden picture without sound
    const end = doc.tracks[kind].duration;
    if (l && end < outSec - 0.1) {
      const c = await lastPicture(doc.tracks[kind]);
      if (c) {
        clip.hold = { file: files.push(new File([await canvasBlob(c)], name.replace(/\.\w+$/, '.png'), { type: 'image/png' })) - 1, start: Math.max(0, end - inSec), out: outSec - Math.max(inSec, end) };
      }
    }
    clips.push(clip);
  }
  // Pictures from bottom to top, as the layers are drawn
  const order = c => (c.kind === 'image' ? -1 : c.kind === 'audio' ? 9 : list.findIndex(l => l.kind === c.source));
  clips.sort((a, b) => order(a) - order(b));
  return { app: 'screen-recorder', name: doc.name, settings: { width: W, height: H, fps: Math.max(30, ...Object.values(doc.tracks).map(tr => tr.fps || 0)), background: '#000000' }, files, clips };
}
