// media.js
// The video or sound the subtitles belong to: reading it, its waveform, its speech and exporting a video with the
// subtitles drawn into the picture. Mediabunny (WebCodecs) from Video Studio does the work, piece by piece, so that
// long films don't have to fit into memory.

import { mediabunny, aacEncoder } from '../../video/js/lib.js';
import { drawBackdrop } from '../../video/js/backdrops.js';
import { drawCues } from './render.js';
import { loadFont } from './styles.js';

const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ogv|3gp|mpg|mpeg|ts|mts|avi)$/i, AUDIO = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i;
export const isMedia = f => /^(video|audio)\//.test(f.type) && !/typescript|mp2t/.test(f.type) || VIDEO.test(f.name) || AUDIO.test(f.name);
export const MEDIA_ACCEPT = 'video/*,audio/*,.mkv,.mov,.m4v,.flac,.opus';

async function input(file) {
  const mb = await mediabunny();
  return { mb, input: new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS }) };
}

/** Opens a file in the browser's own player. → { file, url, kind, duration (ms), width, height } */
export function readMedia(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), kind = /^audio\//.test(file.type) || AUDIO.test(file.name) ? 'audio' : 'video', n = document.createElement('video');
    const end = (fn, v) => { clearTimeout(timer); n.onloadedmetadata = n.onerror = null; fn(v); };
    const timer = setTimeout(() => end(reject, new Error('timeout')), 15000);
    n.preload = 'metadata'; n.muted = true;
    n.onerror = () => { URL.revokeObjectURL(url); end(reject, new Error('unsupported')); };
    n.onloadedmetadata = async () => {
      let duration = n.duration;
      // Recordings made by browsers don't say how long they are
      if (!Number.isFinite(duration)) { try { const x = await input(file); duration = await x.input.computeDuration(); x.input.dispose?.(); } catch { duration = 0; } }
      end(resolve, { file, url, kind: n.videoWidth ? 'video' : 'audio', duration: Math.round(duration * 1000), width: n.videoWidth, height: n.videoHeight, blind: kind === 'video' && !n.videoWidth });
    };
    n.src = url;
  });
}

/** The sound, one short buffer after the other: fn(buffer, seconds). */
async function eachBuffer(file, fn, signal) {
  const { mb, input: i } = await input(file);
  try {
    const track = await i.getPrimaryAudioTrack();
    if (!track) return false;
    if (!(await track.canDecode())) throw new Error('This sound format cannot be read here.');
    for await (const { buffer, timestamp } of new mb.AudioBufferSink(track).buffers()) { if (signal?.aborted) return false; fn(buffer, timestamp); }
    return true;
  } finally { i.dispose?.(); }
}

/** Loudness in 100 steps per second, filled while it is read: { data, done }. onPart is called now and then. */
export async function peaks(media, onPart, signal) {
  const data = new Float32Array(Math.ceil(media.duration / 10) + 200);
  let told = 0;
  const has = await eachBuffer(media.file, (b, at) => {
    const d = b.getChannelData(0), e = b.numberOfChannels > 1 ? b.getChannelData(1) : d, step = b.sampleRate / 100;
    for (let k = 0; k < d.length; k += 2) { const i = Math.floor(at * 100 + k / step), v = Math.max(Math.abs(d[k]), Math.abs(e[k])); if (v > data[i]) data[i] = v; }
    if (at - told > 60) { told = at; onPart?.(data); }
  }, signal);
  return has ? data : null;
}

/** The sound as speech recognition wants it: one channel, 16 kHz. */
export async function speechSamples(media, signal) {
  const rate = 16000, out = new Float32Array(Math.ceil(media.duration / 1000 * rate) + rate);
  let end = 0;
  const has = await eachBuffer(media.file, (b, at) => {
    const n = b.numberOfChannels, chans = Array.from({ length: n }, (_, i) => b.getChannelData(i)), k = b.sampleRate / rate, len = Math.floor(b.length / k), from = Math.round(at * rate);
    for (let i = 0; i < len; i++) {
      // The average of what falls into one step keeps high tones from turning into noise
      const a = Math.floor(i * k), z = Math.max(a + 1, Math.floor((i + 1) * k));
      let s = 0; for (const c of chans) for (let j = a; j < z; j++) s += c[j] || 0;
      if (from + i >= 0 && from + i < out.length) out[from + i] = s / (n * (z - a));
    }
    end = Math.max(end, from + len);
  }, signal);
  if (!has) { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); throw new Error('no sound'); }
  return out.slice(0, Math.min(out.length, end));
}

// ─── Exporting a video ────────────────────────────────────────────────────────

// The AAC encoder for browsers without their own never finishes when one channel gets more than about 160 kbit/s
const rate = track => (track?.numberOfChannels > 1 ? 192000 : 128000);
const even = n => Math.max(2, Math.round(n / 2) * 2);
/** The size for a height of 720, 1080 … of the shorter side; never larger than the original. 0 keeps it. */
export const fit = ([W, H], short) => { const k = short ? Math.min(1, short / Math.min(W, H)) : 1; return [even(W * k), even(H * k)]; };

/**
 * A video with the subtitles in the picture. Without a video the drawn background is used.
 * target: a FileSystemWritableFileStream, or null for a Blob. onProgress(0…1).
 */
export async function burn(doc, { format = 'mp4', short = 0, which = 'text', quality = 'high', target = null, fps = 30, onProgress = () => {}, signal } = {}) {
  const mb = await aacEncoder(), m = doc.media, [W, H] = fit(doc.size, short), bitrate = { high: mb.QUALITY_HIGH, medium: mb.QUALITY_MEDIUM }[quality] || mb.QUALITY_HIGH;
  await loadFont(doc.style.font);
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { alpha: false });
  const cues = doc.cues.filter(c => c.end > c.start), style = doc.style;
  // Only look at the subtitles around the current time
  let from = 0; const sorted = [...cues].sort((a, b) => a.start - b.start), longest = sorted.reduce((n, c) => Math.max(n, c.end - c.start), 0);
  const paint = ms => { while (from < sorted.length && sorted[from].start + longest < ms) from++; const near = []; for (let i = from; i < sorted.length && sorted[i].start <= ms; i++) near.push(sorted[i]); drawCues(ctx, W, H, near, style, ms, { which }); };
  const out = target ? new mb.StreamTarget(target, { chunked: true }) : new mb.BufferTarget();
  const output = new mb.Output({ format: format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: target ? false : 'in-memory' }) : new mb.WebMOutputFormat(), target: out });
  const audio = format === 'mp4' ? 'aac' : 'opus', mime = format === 'mp4' ? 'video/mp4' : 'video/webm';
  const codecs = format === 'mp4' ? ['avc', 'hevc', 'av1', 'vp9'] : ['vp9', 'vp8', 'av1'];
  const codec = await mb.getFirstEncodableVideoCodec(codecs, { width: W, height: H });
  if (!codec) throw new Error('This browser cannot write videos in this size.');
  const stop = () => { throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); };

  if (m?.kind === 'video') {
    const { input: i } = await input(m.file);
    try {
      const v = await i.getPrimaryVideoTrack();
      if (!v || !(await v.canDecode())) throw new Error('This browser cannot read the picture of this video.');
      const a = await i.getPrimaryAudioTrack(), conv = await mb.Conversion.init({
        input: i, output, showWarnings: false,
        video: { codec, bitrate, forceTranscode: true, processedWidth: W, processedHeight: H, process: s => { s.draw(ctx, 0, 0, W, H); paint(s.timestamp * 1000); return canvas; } },
        // Sound in the right format is copied as it is
        audio: a && a.codec === audio ? {} : { codec: audio, bitrate: rate(a), ...(a?.numberOfChannels > 2 ? { numberOfChannels: 2 } : {}) },
      });
      if (!conv.isValid) throw new Error('This video cannot be converted here.');
      conv.onProgress = onProgress;
      const cancel = () => conv.cancel();
      signal?.addEventListener('abort', cancel);
      try { await conv.execute(); } catch (err) { if (signal?.aborted) stop(); throw err; } finally { signal?.removeEventListener('abort', cancel); }
    } finally { i.dispose?.(); }
  } else {
    const seconds = Math.max(1, (m?.duration || doc.end + 800) / 1000), frames = Math.ceil(seconds * fps), video = new mb.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 4 });
    output.addVideoTrack(video, { frameRate: fps });
    let sound = null, feed = null;
    const src = m && await input(m.file), track = await src?.input.getPrimaryAudioTrack();
    if (track) { sound = new mb.AudioBufferSource({ codec: audio, bitrate: rate(track) }); output.addAudioTrack(sound); }
    await output.start();
    try {
      if (sound) {
        const it = new src.mb.AudioBufferSink(track).buffers();
        feed = { it, next: await it.next(), close: () => { it.return?.(); src.input.dispose?.(); } };
      }
      for (let n = 0; n < frames; n++) {
        if (signal?.aborted) stop();
        const at = n / fps;
        while (feed && !feed.next.done && feed.next.value.timestamp <= at + 0.5) { await sound.add(feed.next.value.buffer); feed.next = await feed.it.next(); }
        drawBackdrop(ctx, doc.setup.back, W, H, at); paint(at * 1000);
        await video.add(at, 1 / fps);
        if (n % 15 === 0) { onProgress(n / frames); await new Promise(r => setTimeout(r)); }
      }
      await output.finalize();
    } catch (err) { await output.cancel().catch(() => {}); throw err; } finally { feed?.close(); }
  }
  return target ? true : new Blob([out.buffer], { type: mime });
}
export { drawBackdrop };
