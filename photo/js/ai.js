// ai.js
// Removing backgrounds and objects with models that run on this device. The model files
// are part of this site and are fetched only when one of the two features is first used;
// after that they come from the browser's cache, also offline.

import { el, dialog, toast, formatBytes, progress } from './ui.js';
import { t } from './i18n.js';
import { newCanvas, photoPixels, strokePath } from './ops.js';

const DIR = new URL('../vendor/', import.meta.url).href;
// Its own cache: updates of the app must not throw these large files away (see sw.js)
const CACHE = 'photomodels-1';
const FILES = {
  cutout: { url: `${DIR}models/isnet-general-use-q8.onnx`, size: 46734452 },
  erase: { url: `${DIR}models/migan-512-q8.onnx`, size: 9063425 },
  wasm: { url: `${DIR}ort/ort-wasm-simd-threaded.wasm`, size: 14848852 },
  gpu: { url: `${DIR}ort/ort-wasm-simd-threaded.asyncify.wasm`, size: 28747738 },
};

// ─── Files ────────────────────────────────────────────────────────────────────

const openCache = () => (window.caches ? caches.open(CACHE).catch(() => null) : Promise.resolve(null));

async function isCached(file) {
  try { return !!(await (await openCache())?.match(FILES[file].url)); } catch { return false; }
}

async function fetchFile(file, onBytes) {
  const { url } = FILES[file];
  const cache = await openCache();
  const hit = await cache?.match(url).catch(() => null);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url.split('/').pop()}`);
  const chunks = [];
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes(value.length);
  }
  const blob = new Blob(chunks);
  try { await cache?.put(url, new Response(blob, { headers: { 'Content-Length': String(blob.size) } })); } catch { /* storage full: works, but loads again next time */ }
  return blob.arrayBuffer();
}

// ─── Worker ───────────────────────────────────────────────────────────────────

let engine = null;         // {worker, gpu, ready: Set of model names, calls}
let idle = 0;
let gpuBroken = false;

async function wantsGpu() {
  // Phones keep to the processor: the graphics build is a larger download and short on memory there
  if (gpuBroken || !navigator.gpu || matchMedia('(pointer: coarse)').matches) return false;
  try { return !!(await navigator.gpu.requestAdapter()); } catch { return false; }
}

function call(type, data = {}, transfer = []) {
  const e = engine;
  return new Promise((resolve, reject) => {
    const id = ++e.calls;
    e.pending.set(id, { resolve, reject });
    e.worker.postMessage({ id, type, ...data }, transfer);
  });
}

function stop() {
  clearTimeout(idle);
  if (!engine) return;
  engine.worker.terminate();
  for (const p of engine.pending.values()) p.reject(new Error('Stopped'));
  engine = null;
}

/** Ask once before the first download, then load what is missing. Returns false when declined. */
async function prepare(kind, p) {
  clearTimeout(idle);
  if (engine?.ready.has(kind)) return true;
  const gpu = engine ? engine.gpu : await wantsGpu();
  const needed = engine ? [kind] : [kind, gpu ? 'gpu' : 'wasm'];
  const missing = [];
  for (const f of needed) if (!(await isCached(f))) missing.push(f);
  const total = missing.reduce((a, f) => a + FILES[f].size, 0);
  let loaded = 0;
  const onBytes = n => { loaded += n; p.set(loaded / total * 0.9, t('Loading the AI model… {done} of {total}', { done: formatBytes(loaded), total: formatBytes(total) })); };
  const [model, wasm] = await Promise.all(needed.map(f => fetchFile(f, onBytes)));
  p.set(0, t('Starting…'));
  if (!engine) {
    const worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    engine = { worker, gpu, ready: new Set(), calls: 0, pending: new Map() };
    const mine = engine;
    worker.onmessage = ({ data }) => {
      const job = mine.pending.get(data.id);
      mine.pending.delete(data.id);
      if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.result);
    };
    worker.onerror = e => { for (const job of mine.pending.values()) job.reject(new Error(e.message || 'Worker failed')); mine.pending.clear(); };
    await call('init', { gpu, wasm }, [wasm]);
  }
  await call('model', { kind, gpu, bytes: model }, [model]);
  engine.ready.add(kind);
  return true;
}

async function agree(kind) {
  if (engine?.ready.has(kind) || await isCached(kind)) return true;
  const size = FILES[kind].size + (engine ? 0 : FILES[(await wantsGpu()) ? 'gpu' : 'wasm'].size);
  return !!(await dialog({
    title: kind === 'cutout' ? 'Remove background' : 'Remove objects', width: 460,
    body: el('div.stack',
      el('p.dlg-text', t('This uses an AI model that runs on your device. It is downloaded once ({size}) and then works offline too.', { size: formatBytes(size) })),
      el('p.dlg-hint', t('Your photo stays here: only the model is downloaded, nothing is uploaded.'))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Download and continue', value: true, primary: true }],
  }));
}

/** Run a job; if the graphics card lets us down, do it again on the processor. */
async function withModel(kind, label, job) {
  if (!(await agree(kind))) return null;
  const p = progress(label);
  try {
    for (;;) {
      try {
        await prepare(kind, p);
        p.set(0, engine.gpu ? t(label) : t('{task} This can take up to half a minute.', { task: t(label) }));
        return await job();
      } catch (err) {
        const retry = engine?.gpu;
        stop();
        if (!retry) throw err;
        console.warn('WebGPU failed, using WebAssembly', err);
        gpuBroken = true;
      }
    }
  } catch (err) {
    console.warn(err);
    toast(navigator.onLine === false
      ? t('The AI model is not on this device yet. Go online once to download it.')
      : t('That did not work: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return null;
  } finally {
    p.done();
    idle = setTimeout(stop, 120000);     // give the memory back when the feature is no longer used
  }
}

// ─── Background ───────────────────────────────────────────────────────────────

const pixels = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;

/**
 * Find the main subject. draw(w, h) returns the picture on a canvas of that size.
 * Returns a canvas whose opacity is the mask, or null when declined or failed.
 */
async function findSubject(draw, width, height) {
  return withModel('cutout', 'Removing the background…', async () => {
    const small = pixels(draw(1024, 1024)), guide = pixels(draw(width, height));
    const alpha = await call('cutout', { small, guide, width, height }, [small.buffer, guide.buffer]);
    const c = newCanvas(width, height), ctx = c.getContext('2d');
    const img = ctx.createImageData(width, height);
    for (let i = 0; i < alpha.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = alpha[i]; }
    ctx.putImageData(img, 0, 0);
    return c;
  });
}

/** Cutout mask for the open photo, stored as an asset. Returns the asset id or null. */
export async function photoMask(doc) {
  const k = Math.min(1, 2400 / Math.max(doc.naturalWidth, doc.naturalHeight));
  const w = Math.round(doc.naturalWidth * k), h = Math.round(doc.naturalHeight * k);
  const mask = await findSubject((outW, outH) => photoPixels(doc, { outW, outH }), w, h);
  return mask && doc.addAsset(null, 'mask', mask);
}

/** Cut the subject out of a picture on a design. Returns the new asset id or null. */
export async function cutAsset(doc, assetId, { trim }) {
  const a = doc.assets.get(assetId);
  const draw = (w, h) => {
    const c = newCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(a.bitmap, 0, 0, w, h);
    return c;
  };
  const mask = await findSubject(draw, a.w, a.h);
  if (!mask) return null;
  const ctx = mask.getContext('2d');
  ctx.globalCompositeOperation = 'source-in';
  ctx.drawImage(a.bitmap, 0, 0, a.w, a.h);
  let out = mask;
  if (trim) {
    const d = ctx.getImageData(0, 0, a.w, a.h).data;
    let x0 = a.w, y0 = a.h, x1 = -1, y1 = -1;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      if (d[(y * a.w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 > x0 && y1 > y0) {
      out = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
      out.getContext('2d').drawImage(mask, -x0, -y0);
    }
  }
  return doc.addAsset(null, 'image/png', out);
}

// ─── Objects ──────────────────────────────────────────────────────────────────

/**
 * Remove what the strokes cover (original pixels) and return the retouched area
 * as a patch {asset, x, y, w, h}, or null.
 */
export async function erasePatch(doc, strokes) {
  const W = doc.naturalWidth, H = doc.naturalHeight;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s.points) {
    x0 = Math.min(x0, x - s.size / 2); x1 = Math.max(x1, x + s.size / 2);
    y0 = Math.min(y0, y - s.size / 2); y1 = Math.max(y1, y + s.size / 2);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  if (x1 <= x0 || y1 <= y0) return undefined;
  // Give the model some surroundings, but no more than needed: it always works at 512 px
  const side = Math.max(256, Math.max(x1 - x0, y1 - y0) * 1.9);
  const w = Math.min(W, side), h = Math.min(H, side);
  const x = Math.max(0, Math.min(W - w, (x0 + x1 - w) / 2)), y = Math.max(0, Math.min(H - h, (y0 + y1 - h) / 2));

  const paint = grow => {
    const c = newCanvas(512, 512), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.scale(512 / w, 512 / h);
    ctx.translate(-x, -y);
    for (const s of strokes) strokePath(ctx, { ...s, size: s.size + grow * Math.max(w, h) / 512 }, 1);
    return pixels(c);
  };
  return withModel('erase', 'Removing…', async () => {
    const src = pixels(photoPixels(doc, { x, y, w, h, outW: 512, outH: 512 }));
    const hole = new Uint8Array(512 * 512), m = paint(12);
    for (let i = 0; i < hole.length; i++) hole[i] = m[i * 4 + 3] > 20 ? 1 : 0;
    const rgba = await call('erase', { pixels: src, hole });
    // The patch fades out between the painted area and the edge of the hole: only there is the
    // model's picture reliable, outside the hole it does not repeat the photo exactly
    const edge = soften(paint(5));
    for (let i = 0; i < edge.length; i++) rgba[i * 4 + 3] = edge[i];
    const c = newCanvas(512, 512);
    c.getContext('2d').putImageData(new ImageData(rgba, 512, 512), 0, 0);
    return { asset: doc.addAsset(null, 'patch', c), x, y, w, h };
  });
}

/** Opacity channel of a 512 × 512 picture, blurred by 3 px. */
function soften(rgba) {
  const n = 512, r = 3;
  let a = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3];
  for (const [step, line] of [[1, n], [n, 1]]) {
    const out = new Float32Array(n * n);
    for (let l = 0; l < n; l++) for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[l * line + Math.max(0, Math.min(n - 1, i + k)) * step];
      out[l * line + i * step] = sum / (2 * r + 1);
    }
    a = out;
  }
  return a;
}
