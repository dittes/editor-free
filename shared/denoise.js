// denoise.js (shared): takes steady background noise (hiss, hum, fans, traffic) out of recorded speech.
//
//   const channels = await denoise([left, right], sampleRate, { amount: 0.6, onProgress, signal })
//
// The recording is cut into short overlapping pieces and split into frequencies. The level that each frequency
// falls back to between the words is the noise; what does not rise above it is turned down. No model, no download.
// The calculation runs in a worker: this file is both the worker and the function that starts it.

/** In-place complex FFT for one size. */
function makeFFT(n) {
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
  return (re, im, inverse) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
    const s = inverse ? 1 : -1;
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = i + k, b = a + half, c = cos[t], d = s * sin[t];
        const x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  };
}

/** The calculation itself. amount 0…1: how far the noise is turned down (6 to 30 dB). */
export function reduceNoise(chs, sr, { amount = 0.6, onProgress = () => {} } = {}) {
  const N = 2 ** Math.round(Math.log2(sr * 0.043)), H = N / 4, bins = N / 2 + 1, len = chs[0].length;
  const fft = makeFFT(N), win = Float32Array.from({ length: N }, (_, i) => Math.sin(Math.PI * (i + 0.5) / N));
  const re = new Float32Array(N), im = new Float32Array(N), power = new Float32Array(bins);
  const L = chs[0], R = chs[1] || null, frames = Math.ceil((len + N) / H);
  // Both channels go through one transform; they share the same gains, so nothing moves in the stereo picture
  const analyse = f => {
    const at = f * H - N + H;
    for (let i = 0; i < N; i++) { const p = at + i, ok = p >= 0 && p < len; re[i] = ok ? L[p] * win[i] : 0; im[i] = ok && R ? R[p] * win[i] : 0; }
    fft(re, im, false);
    let sum = 0;
    for (let k = 0; k < bins; k++) { const m = (N - k) % N; sum += power[k] = (re[k] ** 2 + im[k] ** 2 + re[m] ** 2 + im[m] ** 2) / 2; }
    return sum;
  };

  // ─── The noise: what each frequency falls back to, averaged over a few pieces ──────────────
  const RUN = 6, groups = Math.max(1, Math.min(700, Math.floor(frames / RUN))), level = new Float32Array(groups * bins);
  let used = 0;
  for (let g = 0; g < groups; g++) {
    const from = Math.floor(g * (frames - RUN) / Math.max(1, groups - 1)), row = level.subarray(used * bins, (used + 1) * bins);
    row.fill(0);
    let sum = 0;
    for (let r = 0; r < RUN; r++) { sum += analyse(Math.max(0, from + r)); for (let k = 0; k < bins; k++) row[k] += power[k] / RUN; }
    if (sum > N * N * 1e-13) used++;                          // complete silence between cuts says nothing about the noise
    if (g % 50 === 0) onProgress(0.3 * g / groups);
  }
  if (!used) return chs.map(c => c.slice());
  const noise = new Float32Array(bins), col = new Float32Array(used), q = Math.floor(used * 0.12);
  for (let k = 0; k < bins; k++) { for (let g = 0; g < used; g++) col[g] = level[g * bins + k]; noise[k] = col.slice().sort()[q] * 1.7; }
  const smooth = noise.map((v, k) => (noise[Math.max(0, k - 1)] + 2 * v + noise[Math.min(bins - 1, k + 1)]) / 4 + 1e-12);

  // ─── Turn down what does not rise above it ─────────────────────────────────────────────────
  const floor = 10 ** (-(6 + 24 * amount) / 20), over = 1 + amount;
  const out = chs.map(() => new Float32Array(len)), gain = new Float32Array(bins).fill(1), before = new Float32Array(bins).fill(1), g2 = new Float32Array(bins);
  for (let f = 0; f < frames; f++) {
    analyse(f);
    for (let k = 0; k < bins; k++) {
      const post = power[k] / (smooth[k] * over);
      // Mostly the last piece's result, so that single peaks of noise don't chirp
      const prior = 0.95 * before[k] + 0.05 * Math.max(0, post - 1), w = prior / (1 + prior);
      gain[k] = Math.max(floor, w);
      before[k] = Math.min(1e4, w * w * post);
    }
    for (let k = 0; k < bins; k++) g2[k] = (gain[Math.max(0, k - 1)] + 2 * gain[k] + gain[Math.min(bins - 1, k + 1)]) / 4;
    for (let k = 0; k < bins; k++) { const m = (N - k) % N; re[k] *= g2[k]; im[k] *= g2[k]; if (m !== k) { re[m] *= g2[k]; im[m] *= g2[k]; } }
    fft(re, im, true);
    const at = f * H - N + H, s = 1 / (N * 2);
    for (let i = Math.max(0, -at), e = Math.min(N, len - at); i < e; i++) { out[0][at + i] += re[i] * win[i] * s; if (R) out[1][at + i] += im[i] * win[i] * s; }
    if (f % 200 === 0) onProgress(0.3 + 0.7 * f / frames);
  }
  onProgress(1);
  return out;
}

export function denoise(channels, sampleRate, { amount = 0.6, onProgress = () => {}, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(import.meta.url, { type: 'module', name: 'denoise' });
    const stop = () => { w.terminate(); signal?.removeEventListener('abort', cancel); };
    const cancel = () => { stop(); reject(new DOMException('cancelled', 'AbortError')); };
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort', cancel);
    w.onmessage = ({ data }) => { if (data.channels) { stop(); resolve(data.channels); } else if (data.error) { stop(); reject(new Error(data.error)); } else onProgress(data.progress); };
    w.onerror = e => { stop(); reject(new Error(e.message || 'worker')); };
    const copy = channels.slice(0, 2).map(c => c.slice());
    w.postMessage({ channels: copy, sampleRate, amount }, copy.map(c => c.buffer));
  });
}

if (typeof WorkerGlobalScope !== 'undefined' && self.name === 'denoise') {
  self.onmessage = ({ data }) => {
    try {
      const channels = reduceNoise(data.channels, data.sampleRate, { amount: data.amount, onProgress: progress => postMessage({ progress }) });
      postMessage({ channels }, channels.map(c => c.buffer));
    } catch (err) { postMessage({ error: err?.message || String(err) }); }
  };
}
