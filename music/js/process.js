// process.js
// Finished versions of audio clips: stretched to the song's tempo, moved in pitch, tuned,
// reversed. Results are kept, so playing again costs nothing.

import { toBuffer } from './kits.js';
import { emit } from './store.js';

let worker = null, seq = 0, open = 0;
const waiting = new Map();
function ask(task, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL('./dsp-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.out); };
    worker.onerror = e => { for (const w of waiting.values()) w.reject(new Error(e.message || 'worker')); waiting.clear(); worker = null; };
  }
  const id = ++seq; if (!open++) emit('processing', true);
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); worker.postMessage({ id, ...task }, transfer); }).finally(() => { if (!--open) emit('processing', false); });
}
const channels = b => Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c).slice());

/** How much longer than the original a clip plays because it follows the song's tempo. */
export const stretchOf = (song, c) => (c.warp && c.srcBpm ? c.srcBpm / song.bpm : 1);

export function processed(song, c) {
  const s = song.sources.get(c.sourceId); if (!s) return Promise.resolve(null);
  const ratio = stretchOf(song, c), tune = c.tune || 0;
  if (Math.abs(ratio - 1) < 1e-4 && !c.pitch && !c.reverse && !tune) return Promise.resolve(s.buffer);
  const key = [ratio.toFixed(5), c.pitch, +c.reverse, tune, tune ? song.key.root + song.key.mode : ''].join('|');
  s.done ||= new Map();
  if (!s.done.has(key)) {
    const chs = channels(s.buffer), sr = s.buffer.sampleRate;
    const p = ask({ chs, sr, ratio, pitch: c.pitch, reverse: c.reverse, tune, key: { ...song.key } }, chs.map(x => x.buffer)).then(out => toBuffer(out, sr));
    p.catch(() => s.done.delete(key)); s.done.set(key, p);
    if (s.done.size > 8) s.done.delete(s.done.keys().next().value);
  }
  return s.done.get(key);
}

export function findBpm(buffer) { const chs = channels(buffer); return ask({ job: 'bpm', chs, sr: buffer.sampleRate }, chs.map(x => x.buffer)).catch(() => 0); }

// ─── Waveforms ────────────────────────────────────────────────────────────────

/** Loudest value in each stretch of 256 samples, for drawing. */
export function peaks(source) {
  if (!source.peaks) {
    const b = source.buffer, n = Math.ceil(b.length / 256), out = new Float32Array(n);
    for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]), k = i >> 8; if (v > out[k]) out[k] = v; } }
    source.peaks = out;
  }
  return source.peaks;
}
