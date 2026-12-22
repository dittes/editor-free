// speech-worker.js
// Runs the speech recognition in the background. The model comes from this website
// (vendor/whisper), once: afterwards it is kept in the browser's cache storage.
//
// in:  {samples: Float32Array (mono, 16 kHz), language: 'de' | null}
// out: {type: 'download', done, total} | {type: 'progress', value, text} | {type: 'done', language, segments} | {type: 'error', message}

import * as ort from '../vendor/onnxruntime/ort.wasm.min.mjs';
import { Recognizer } from './speech-core.js';
import { MODEL_FILES, MODEL_CACHE } from './speech-model.js';

const BASE = new URL('../vendor/whisper/', import.meta.url).href;

async function modelFiles() {
  const cache = await caches.open(MODEL_CACHE).catch(() => null);     // private windows may refuse
  const total = Object.values(MODEL_FILES).reduce((a, b) => a + b, 0);
  let done = 0, last = 0;
  const report = n => { done += n; if (done - last > 3e5 || done >= total) { last = done; postMessage({ type: 'download', done: Math.min(done, total), total }); } };
  const load = async (name, size) => {
    const url = BASE + name;
    const hit = await cache?.match(url);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (bytes.length === size) { report(size); return bytes; }
      await cache.delete(url);
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    const bytes = new Uint8Array(size);
    let at = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      if (at + value.length > size) throw new Error(`${name}: wrong size`);
      bytes.set(value, at); at += value.length;
      report(value.length);
    }
    if (at !== size) throw new Error(`${name}: incomplete`);
    await cache?.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {});   // no room: use it this once
    return bytes;
  };
  const out = {};
  for (const [name, size] of Object.entries(MODEL_FILES)) out[name] = await load(name, size);
  return out;
}

self.onmessage = async ({ data }) => {
  try {
    ort.env.wasm.numThreads = 1;            // more threads would need special server headers
    ort.env.wasm.wasmPaths = new URL('../vendor/onnxruntime/', import.meta.url).href;
    const f = await modelFiles();
    const a = f['decoder.onnx.0'], b = f['decoder.onnx.1'], decoder = new Uint8Array(a.length + b.length);
    decoder.set(a); decoder.set(b, a.length);
    postMessage({ type: 'progress', value: 0, text: '' });
    const rec = await Recognizer.create(ort, { encoder: f['encoder.onnx'], decoder, tokens: JSON.parse(new TextDecoder().decode(f['tokens.json'])) });
    const res = await rec.transcribe(data.samples, {
      language: data.language,
      onProgress: (value, segments) => postMessage({ type: 'progress', value, text: segments.at(-1)?.text || '' }),
    });
    postMessage({ type: 'done', ...res });
  } catch (err) { postMessage({ type: 'error', message: err?.message || String(err) }); }
};
