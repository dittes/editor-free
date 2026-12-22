// timelapse.js
// Remembers small pictures of the drawing as it grows and plays them back as a video.

import { makeCanvas, toBlob } from './canvas.js';

const MAX_FRAMES = 360, SIDE = 1080;
const jobs = new WeakMap();

/** Take a frame soon. Frames are thinned out when a drawing gets long, so the video covers all of it. */
export function capture(doc) {
  const j = jobs.get(doc) || { skip: 0, every: 1, busy: false, timer: 0 };
  jobs.set(doc, j);
  if (++j.skip < j.every) return;
  if (j.timer) return;          // one is on its way and will show this change too
  j.timer = setTimeout(async () => {
    j.timer = 0;
    if (j.busy || !doc.layers.length) return;
    j.busy = true; j.skip = 0;
    try {
      const s = Math.min(1, SIDE / Math.max(doc.w, doc.h)), c = makeCanvas(doc.w * s, doc.h * s), x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
      x.imageSmoothingQuality = 'medium';
      x.drawImage(doc.composite, 0, 0, c.width, c.height);
      doc.lapse.push(await toBlob(c, 'image/jpeg', 0.8));
      if (doc.lapse.length >= MAX_FRAMES) { doc.lapse = doc.lapse.filter((_, i) => i % 2 === 0); j.every *= 2; }
    } catch (err) { console.info('timelapse', err); } finally { j.busy = false; }
  }, 250);
}

export const videoType = () => ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => window.MediaRecorder?.isTypeSupported?.(m)) || null;

/** Record the frames as a video of about `seconds` seconds. onProgress(0–1). */
export async function makeVideo(doc, { seconds = 15, onProgress = () => {}, signal } = {}) {
  const type = videoType();
  if (!type) throw new Error('MediaRecorder');
  const s = Math.min(1, SIDE / Math.max(doc.w, doc.h)), even = v => Math.max(2, Math.round(v / 2) * 2);
  const c = makeCanvas(even(doc.w * s), even(doc.h * s)), x = c.getContext('2d');
  const frames = doc.lapse, pics = await Promise.all(frames.map(b => createImageBitmap(b)));
  const draw = p => {   // cropped or resized canvases are centred on white
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
    const k = Math.min(c.width / p.width, c.height / p.height);
    x.drawImage(p, (c.width - p.width * k) / 2, (c.height - p.height * k) / 2, p.width * k, p.height * k);
  };
  draw(pics[0]);
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const done = new Promise((res, rej) => { rec.onstop = res; rec.onerror = e => rej(e.error || new Error('MediaRecorder')); });
  rec.start(500);
  const hold = 1200, total = seconds * 1000, t0 = performance.now();
  await new Promise(res => {
    const id = setInterval(() => {
      const e = performance.now() - t0;
      draw(pics[Math.min(pics.length - 1, Math.floor(e / total * pics.length))]);
      onProgress(Math.min(1, e / (total + hold)));
      if (e > total + hold || signal?.aborted) { clearInterval(id); res(); }
    }, 33);
  });
  rec.stop();
  await done;
  pics.forEach(p => p.close());
  if (signal?.aborted) return null;
  return { blob: new Blob(parts, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}
