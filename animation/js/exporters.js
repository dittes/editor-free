// exporters.js
// Turns the animation into files. Every exporter gets the same options and draws with render.js,
// so all formats look like the canvas.

import { mediabunny, fflate } from './lib.js';
import { encodeGif, encodeApng, encodeWebp } from '../../shared/anim/index.js';
import { renderAt, makeCanvas } from './render.js';
import { ensureFonts } from './text.js';

export const FORMATS = {
  gif: { name: 'GIF', ext: 'gif', mime: 'image/gif' },
  webp: { name: 'WebP', ext: 'webp', mime: 'image/webp' },
  apng: { name: 'APNG', ext: 'png', mime: 'image/png' },
  mp4: { name: 'MP4', ext: 'mp4', mime: 'video/mp4' },
  webm: { name: 'WebM', ext: 'webm', mime: 'video/webm' },
  zip: { name: 'PNG', ext: 'zip', mime: 'application/zip' },
  sheet: { name: 'PNG', ext: 'png', mime: 'image/png' },
};

/** Places where stickers and emoji are used, with the limits their makers publish. */
export const TARGETS = {
  whatsapp: { name: 'WhatsApp sticker', format: 'webp', w: 512, h: 512, kb: 500, maxDur: 10000, clear: true, note: '512 × 512 px, up to 500 KB and 10 seconds' },
  telegram: { name: 'Telegram sticker', format: 'webm', w: 512, h: 512, kb: 256, maxDur: 3000, fps: 30, clear: true, once: true, note: '512 px WebM, up to 256 KB and 3 seconds' },
  telegramEmoji: { name: 'Telegram emoji', format: 'webm', w: 100, h: 100, kb: 256, maxDur: 3000, fps: 30, clear: true, once: true, note: '100 × 100 px WebM, up to 256 KB and 3 seconds' },
  discord: { name: 'Discord sticker', format: 'apng', w: 320, h: 320, kb: 512, maxDur: 5000, clear: true, note: '320 × 320 px, up to 512 KB and 5 seconds' },
  discordEmoji: { name: 'Discord emoji', format: 'gif', w: 128, h: 128, kb: 256, clear: true, note: '128 × 128 px, up to 256 KB' },
  slack: { name: 'Slack emoji', format: 'gif', w: 128, h: 128, kb: 128, maxFrames: 50, clear: true, note: '128 × 128 px, up to 128 KB and 50 frames' },
};

const abort = signal => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };

/** Finished pictures one after the other, always on the same canvas. fit: centre the project in w × h. */
function painter(doc, w, h, { bg, fit = false }) {
  const c = makeCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }), { s } = doc;
  const kx = fit ? Math.min(w / s.w, h / s.h) : w / s.w, ky = fit ? kx : h / s.h;
  return t => {
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
    x.save(); x.translate((w - s.w * kx) / 2, (h - s.h * ky) / 2); x.scale(kx, ky); x.beginPath(); x.rect(0, 0, s.w, s.h); x.clip();
    renderAt(x, doc, t, { bg, k: kx });
    x.restore();
    return c;
  };
}

/**
 * o: { format, w, h, fps (null = own timing), from, to, loop, bg, fit, colors, dither, tolerance, palette, quality, repeat, bitrate }
 */
export async function render(doc, o, { onProgress, signal } = {}) {
  await ensureFonts(doc);
  abort(signal);
  const list = doc.times(o.fps ?? null, o.from ?? 0, o.to ?? doc.s.dur), bg = 'bg' in o ? o.bg : doc.s.bg;
  const paint = painter(doc, o.w, o.h, { bg, fit: o.fit });
  const base = { width: o.w, height: o.h, loop: o.loop ?? doc.s.loop, count: list.length, frame: async i => ({ canvas: paint(list[i].t), delay: list[i].delay }), onProgress, signal };
  let blob;
  if (o.format === 'gif') blob = await encodeGif({ ...base, colors: o.colors ?? 256, dither: o.dither ?? 'smooth', tolerance: o.tolerance ?? 0, palette: o.palette ?? 'shared', transparent: !bg });
  else if (o.format === 'apng') blob = await encodeApng({ ...base, colors: o.colors && o.colors < 257 ? o.colors : 0, dither: o.dither === 'smooth' ? 'smooth' : 'none' });
  else if (o.format === 'webp') blob = await encodeWebp({ ...base, quality: o.quality ?? 0.8 });
  else if (o.format === 'zip') blob = await pictures(doc, list, paint, { onProgress, signal });
  else if (o.format === 'sheet') blob = await sheet(list, paint, o, { onProgress, signal });
  else blob = await video(list, paint, o, bg, { onProgress, signal });
  abort(signal);
  return { blob, frames: list.length };
}

const png = c => new Promise(r => c.toBlob(r, 'image/png'));

async function pictures(doc, list, paint, { onProgress, signal }) {
  const { zipSync, strToU8 } = await fflate(), files = {}, digits = String(list.length).length;
  for (let i = 0; i < list.length; i++) {
    abort(signal);
    files[`frame-${String(i + 1).padStart(digits, '0')}.png`] = [new Uint8Array(await (await png(paint(list[i].t))).arrayBuffer()), { level: 0 }];
    onProgress?.((i + 1) / list.length);
  }
  files['timing.csv'] = [strToU8(`frame;milliseconds\n${list.map((f, i) => `${i + 1};${Math.round(f.delay)}`).join('\n')}\n`), { level: 6 }];
  return new Blob([zipSync(files)], { type: 'application/zip' });
}

export const sheetSize = (n, w, h) => { const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * h / w)) || 1)); return { cols, rows: Math.ceil(n / cols) }; };
async function sheet(list, paint, o, { onProgress, signal }) {
  const { cols, rows } = sheetSize(list.length, o.w, o.h);
  if (cols * o.w > 16384 || rows * o.h > 16384 || cols * o.w * rows * o.h > 2e8) throw new RangeError('too large');
  const c = makeCanvas(cols * o.w, rows * o.h), x = c.getContext('2d');
  list.forEach((f, i) => { abort(signal); x.drawImage(paint(f.t), (i % cols) * o.w, Math.floor(i / cols) * o.h); onProgress?.((i + 1) / list.length); });
  return png(c);
}

const CODECS = { mp4: ['avc', 'hevc', 'av1', 'vp9'], webm: ['vp9', 'av1', 'vp8'] };
export async function videoCodec(format, w, h, alpha = false) {
  if (typeof VideoEncoder === 'undefined') return null;
  const m = await mediabunny();
  for (const c of alpha ? ['vp9', 'vp8'] : CODECS[format]) if (await m.canEncodeVideo(c, { width: w, height: h, bitrate: 2e6 })) return c;
  return null;
}

async function video(list, paint, o, bg, { onProgress, signal }) {
  const m = await mediabunny(), alpha = !bg && o.format === 'webm', w = o.w, h = o.h;
  const codec = await videoCodec(o.format, w, h, alpha);
  if (!codec) throw new DOMException('No video encoder', 'NotSupportedError');
  const target = new m.BufferTarget(), output = new m.Output({ format: o.format === 'mp4' ? new m.Mp4OutputFormat({ fastStart: 'in-memory' }) : new m.WebMOutputFormat(), target });
  const c = makeCanvas(w, h), x = c.getContext('2d', { alpha }), rounds = Math.max(1, o.repeat || 1);
  const bitrate = Math.round(o.bitrate || Math.max(150e3, w * h * Math.min(30, 1000 / list[0].delay) * (0.05 + 0.2 * (o.quality ?? 0.8))));
  const source = new m.CanvasSource(c, { codec, bitrate, keyFrameInterval: 2, latencyMode: 'quality', ...(alpha ? { alpha: 'keep' } : {}) });
  output.addVideoTrack(source, { frameRate: undefined });
  await output.start();
  let time = 0, n = 0;
  try {
    for (let r = 0; r < rounds; r++) for (const f of list) {
      abort(signal);
      x.clearRect(0, 0, w, h);
      if (!alpha) { x.fillStyle = bg || '#ffffff'; x.fillRect(0, 0, w, h); }
      x.drawImage(paint(f.t), 0, 0);
      await source.add(time, f.delay / 1000);
      time += f.delay / 1000;
      onProgress?.(++n / (rounds * list.length));
    }
    await output.finalize();
  } catch (err) { await output.cancel().catch(() => {}); throw err; }
  return new Blob([target.buffer], { type: FORMATS[o.format].mime });
}

/**
 * Lowers quality step by step until the file is at most `kb`. onStep(text parameters) reports each try.
 * Returns the best result; `ok` says whether it fits.
 */
export async function renderToSize(doc, o, kb, { onProgress, onStep, signal, keepSize = false, minFps = 8 } = {}) {
  const limit = kb * 1024, len = (o.to ?? doc.s.dur) - (o.from ?? 0), fps0 = o.fps || Math.min(doc.s.fps, 50), size = k => (keepSize ? {} : { w: Math.max(16, Math.round(o.w * k / 2) * 2), h: Math.max(16, Math.round(o.h * k / 2) * 2) });
  const slow = k => ({ fps: Math.max(minFps, Math.round(fps0 * k)) }), own = doc.smooth || o.fps ? { fps: fps0 } : {};
  let steps;
  if (o.format === 'gif') steps = [{ ...own }, { ...own, colors: 128, tolerance: 2 }, { ...own, colors: 64, dither: 'pattern', tolerance: 4 }, { ...slow(0.7), colors: 64, dither: 'none', tolerance: 6, ...size(0.85) }, { ...slow(0.55), colors: 48, dither: 'none', tolerance: 8, ...size(0.7) }, { ...slow(0.45), colors: 32, dither: 'none', tolerance: 12, ...size(0.55) }, { ...slow(0.35), colors: 24, dither: 'none', tolerance: 16, ...size(0.42) }, { ...slow(0.3), colors: 16, dither: 'none', tolerance: 24, ...size(0.32) }];
  else if (o.format === 'apng') steps = [{ ...own }, { ...own, colors: 256 }, { ...own, colors: 128 }, { ...slow(0.7), colors: 96 }, { ...slow(0.5), colors: 64, ...size(0.75) }, { ...slow(0.4), colors: 32, ...size(0.6) }, { ...slow(0.3), colors: 16, ...size(0.45) }];
  else if (o.format === 'webp') steps = [{ ...own, quality: 0.9 }, { ...own, quality: 0.75 }, { ...own, quality: 0.55 }, { ...slow(0.75), quality: 0.45 }, { ...slow(0.6), quality: 0.3, ...size(0.8) }, { ...slow(0.45), quality: 0.2, ...size(0.6) }, { ...slow(0.3), quality: 0.08, ...size(0.45) }];
  else { const rate = limit * 8 / (len * (o.repeat || 1) / 1000); steps = [0.85, 0.6, 0.4, 0.25, 0.14].map((k, i) => ({ fps: i > 2 ? Math.max(minFps, Math.round(fps0 * 0.6)) : fps0, bitrate: Math.min(12e6, rate * k) })); }
  let best = null;
  for (let i = 0; i < steps.length; i++) {
    onStep?.(i + 1, steps.length);
    const used = { ...o, ...steps[i] }, r = await render(doc, used, { onProgress, signal });
    if (!best || r.blob.size < best.blob.size) best = { ...r, used };
    if (r.blob.size <= limit) return { ...r, used, ok: true };
    // Far too large: skip steps that cannot be enough
    if (r.blob.size > limit * 5 && i < steps.length - 3) i++;
  }
  return { ...best, ok: false };
}
