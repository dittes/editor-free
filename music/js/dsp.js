// dsp.js
// Calculations on recorded sound: change the length without the pitch, the pitch without
// the length, tune a voice to a key and find the tempo of a piece. Pure functions on
// Float32Arrays, run in a worker by process.js.

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

/** Mono mix of the channels. */
function mono(chs) {
  if (chs.length === 1) return chs[0];
  const m = new Float32Array(chs[0].length);
  for (const x of chs) for (let i = 0; i < m.length; i++) m[i] += x[i] / chs.length;
  return m;
}

/**
 * Time stretching (WSOLA): overlapping pieces are laid out at a new spacing, each taken from
 * the spot near its position that continues the previous piece best. ratio 2 = twice as long.
 */
export function stretch(chs, ratio, sr = 44100) {
  const n = chs[0].length, outLen = Math.round(n * ratio);
  if (Math.abs(ratio - 1) < 1e-4 || n < 4096) return chs.map(x => { const y = new Float32Array(outLen); y.set(x.subarray(0, outLen)); return y; });
  const W = 2 * Math.round(sr * .022), H = W / 2, S = Math.round(sr * .011), m = mono(chs);
  const win = new Float32Array(W); for (let i = 0; i < W; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / W);
  const out = chs.map(() => new Float32Array(outLen + W));
  const score = (a, b, st) => { let c = 0, e = 1e-9; for (let i = 0; i < W; i += st) { const x = m[a + i] || 0, y = m[b + i] || 0; c += x * y; e += y * y; } return c / Math.sqrt(e); };
  let prev = 0;
  for (let k = 0; k * H < outLen; k++) {
    const want = Math.round(k * H / ratio); let pos = want;
    if (k) {
      const next = prev + H; let best = -Infinity;
      for (let d = -S; d <= S; d += 4) { const p = want + d; if (p < 0 || p >= n) continue; const s = score(next, p, 8); if (s > best) { best = s; pos = p; } }
      const mid = pos; best = -Infinity;
      for (let d = -4; d <= 4; d++) { const p = mid + d; if (p < 0) continue; const s = score(next, p, 2); if (s > best) { best = s; pos = p; } }
    }
    const o = k * H;
    chs.forEach((x, c) => { const y = out[c]; for (let i = 0; i < W; i++) { const v = x[pos + i]; if (v !== undefined) y[o + i] += v * (k === 0 && i < H ? 1 : win[i]); } });
    prev = pos;
  }
  return out.map(x => x.slice(0, outLen));
}

/** Plays samples faster (rate 2 = half as long, an octave up), with cubic interpolation. */
export function resample(chs, rate, outLen = Math.round(chs[0].length / rate)) {
  return chs.map(x => {
    let src = x;
    if (rate > 1.05) { // remove what would fold back as noise
      src = x.slice(); const a = Math.exp(-2 * Math.PI * .42 / rate); for (let pass = 0; pass < 2; pass++) { let y = 0; for (let i = 0; i < src.length; i++) { y = src[i] * (1 - a) + y * a; src[i] = y; } }
    }
    const y = new Float32Array(outLen), n = src.length;
    for (let i = 0; i < outLen; i++) {
      const t = i * rate, k = Math.floor(t), f = t - k, p0 = src[Math.max(0, k - 1)] || 0, p1 = src[k] || 0, p2 = src[k + 1] || 0, p3 = src[Math.min(n - 1, k + 2)] || 0;
      y[i] = p1 + .5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
    }
    return y;
  });
}
export function pitchShift(chs, semitones, sr) {
  const k = 2 ** (semitones / 12), n = chs[0].length;
  return resample(stretch(chs, k, sr), k, n);
}
export const reversed = chs => chs.map(x => x.slice().reverse());

// ─── Voice tuning ─────────────────────────────────────────────────────────────

/** Pitch of a single voice every 5 ms in Hz, 0 where there is none (YIN). */
export function pitchTrack(x, sr) {
  const D = Math.max(1, Math.round(sr / 11025)), rate = sr / D, n = Math.floor(x.length / D), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < D; k++) s += x[i * D + k]; y[i] = s / D; }
  const hop = rate * .005, W = Math.round(rate * .026), lo = Math.floor(rate / 1000), hi = Math.ceil(rate / 65), frames = Math.floor(n / hop), out = new Float32Array(frames), d = new Float32Array(hi + 2);
  for (let f = 0; f < frames; f++) {
    const at = Math.round(f * hop - W / 2 - hi / 4); if (at < 0 || at + W + hi + 2 >= n) continue;
    let e = 0; for (let i = 0; i < W; i++) e += y[at + i] ** 2; if (e / W < 1e-5) continue;
    let sum = 0, found = 0; d[0] = 1;
    for (let L = 1; L <= hi + 1; L++) { let s = 0; for (let i = 0; i < W; i++) { const q = y[at + i] - y[at + i + L]; s += q * q; } sum += s; d[L] = s * L / (sum || 1); }
    for (let L = lo; L <= hi; L++) if (d[L] < .16) { while (L < hi && d[L + 1] < d[L]) L++; found = L; break; }
    if (!found) continue;
    const a = d[found - 1], b = d[found], c = d[found + 1], q = a - 2 * b + c;
    out[f] = rate / (found + (q > 1e-9 ? .5 * (a - c) / q : 0));
  }
  // Single frames that disagree with both neighbours are mistakes
  for (let f = 1; f < frames - 1; f++) if (out[f] && out[f - 1] && out[f + 1] && Math.abs(Math.log2(out[f] / out[f - 1])) > .4 && Math.abs(Math.log2(out[f - 1] / out[f + 1])) < .1) out[f] = out[f - 1];
  return out;
}

/** Moves a sung note to the nearest note of the key. strength 0–1; 1 gives the well-known robotic effect. */
export function tuneVoice(chs, sr, key, strength) {
  const m = mono(chs), f0 = pitchTrack(m, sr), n = m.length, scale = SCALES[key.mode], hop = sr * .005;
  const ratio = new Float32Array(f0.length).fill(1); let cur = 0, smooth = 0, note = null;
  const speed = .06 + strength ** 3 * .94;
  for (let i = 0; i < f0.length; i++) {
    if (!f0[i]) { note = null; smooth = 0; continue; }
    const p = 69 + 12 * Math.log2(f0[i] / 440);
    if (note === null || Math.abs(p - note) > .65) { let best = 99; for (let q = Math.floor(p) - 2; q <= p + 3; q++) if (scale.includes((((q - key.root) % 12) + 12) % 12) && Math.abs(q - p) < best) { best = Math.abs(q - p); note = q; } }
    const want = note - p; if (!cur) smooth = want * (strength > .6 ? 1 : .4);
    smooth += (want - smooth) * speed; ratio[i] = 2 ** (smooth * Math.min(1, .35 + strength) / 12); cur = 1;
  }
  // Pitch marks: one per vibration, on its loudest point; every 10 ms where nothing is sung
  const at = i => Math.min(f0.length - 1, Math.max(0, Math.round(i / hop))), marks = []; let t = 0;
  while (t < n) {
    const f = f0[at(t)], T = f ? sr / f : sr * .01; let p = Math.round(t);
    if (f) { const r = Math.round(T * (marks.length && marks.at(-1).v ? .2 : .5)); let best = -Infinity; for (let q = Math.max(0, p - r); q <= Math.min(n - 1, p + r); q++) if (m[q] > best) { best = m[q]; p = q; } }
    if (marks.length && p <= marks.at(-1).p) p = marks.at(-1).p + Math.max(1, Math.round(T * .8));
    marks.push({ p, T, v: !!f }); t = p + T;
  }
  // Grains of two vibrations each, laid out at the corrected spacing
  const out = chs.map(() => new Float32Array(n)), weight = new Float32Array(n); let k = 0;
  for (let u = marks[0]?.p ?? n; u < n;) {
    while (k < marks.length - 1 && Math.abs(marks[k + 1].p - u) <= Math.abs(marks[k].p - u)) k++;
    const { p, T, v } = marks[k], r = v ? ratio[at(u)] : 1, L = Math.round(T), o = Math.round(u);
    for (let i = -L; i <= L; i++) { const s = p + i, d = o + i; if (s < 0 || s >= n || d < 0 || d >= n) continue; const w = .5 + .5 * Math.cos(Math.PI * i / L); weight[d] += w; for (let c = 0; c < chs.length; c++) out[c][d] += chs[c][s] * w; }
    u += T / r;
  }
  for (const y of out) for (let i = 0; i < n; i++) if (weight[i] > .3) y[i] /= weight[i];
  return out;
}

// ─── Tempo ────────────────────────────────────────────────────────────────────

/** The tempo of a piece in beats per minute, or 0 when there is no clear beat. */
export function detectBpm(chs, sr) {
  let x = mono(chs); const max = sr * 90; if (x.length > max) { const s = Math.floor((x.length - max) / 2); x = x.subarray(s, s + max); }
  const hop = Math.round(sr / 200), n = Math.floor(x.length / hop), rate = sr / hop; if (n < rate * 3) return 0;
  const on = new Float32Array(n);
  let low = 0, mid = 0; const la = 1 - Math.exp(-2 * Math.PI * 160 / sr), ma = 1 - Math.exp(-2 * Math.PI * 2500 / sr), prev = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const e = [0, 0, 0]; for (let k = 0; k < hop; k++) { const v = x[i * hop + k]; low += (v - low) * la; mid += (v - mid) * ma; e[0] += low * low; e[1] += (mid - low) ** 2; e[2] += (v - mid) ** 2; }
    for (let b = 0; b < 3; b++) { const l = Math.log(1 + e[b] / hop * 3000); on[i] += Math.max(0, l - prev[b]); prev[b] = l; }
  }
  let avg = 0; for (const v of on) avg += v / n; const o = on.map(v => v - avg);
  const maxLag = Math.min(n >> 1, Math.ceil(rate * 60 / 60 * 8)), ac = new Float32Array(maxLag + 2);
  for (let L = 1; L <= maxLag + 1; L++) { let s = 0; for (let i = 0; i + L < n; i++) s += o[i] * o[i + L]; ac[L] = s / (n - L); }
  let e0 = 0; for (const v of o) e0 += v * v / n; if (!(e0 > 0)) return 0;
  const val = L => { const k = Math.floor(L), f = L - k; return k > maxLag ? 0 : ac[k] * (1 - f) + ac[k + 1] * f; };
  const peak = L => Math.max(val(L - 1), val(L), val(L + 1));
  let best = 0, bpm = 0;
  for (let b = 60; b < 200; b += .5) { const L = rate * 60 / b, s = (peak(L) + .8 * peak(2 * L) + .8 * peak(4 * L) + .3 * val(L / 2)) * Math.exp(-.5 * (Math.log2(b / 112) / .75) ** 2); if (s > best) { best = s; bpm = b; } }
  if (best < e0 * .18) return 0;
  // Exact value from the longest repetition that still lines up
  for (const mult of [4, 8]) {
    const L = rate * 60 / bpm * mult; if (L * 1.02 > maxLag) break;
    let at = L, top = -Infinity; for (let q = Math.floor(L * .985); q <= L * 1.015; q++) if (ac[q] > top) { top = ac[q]; at = q; }
    const a = ac[at - 1], c = ac[at + 1], q = a - 2 * top + c; if (q < 0) at += .5 * (a - c) / q;
    bpm = rate * 60 * mult / at;
  }
  const whole = Math.round(bpm); return Math.abs(whole - bpm) < .35 ? whole : Math.round(bpm * 100) / 100;
}

/** All the changes of one clip in order. */
export function run({ job, chs, sr, ratio = 1, pitch = 0, reverse = false, tune = 0, key }) {
  if (job === 'bpm') return detectBpm(chs, sr);
  if (tune) chs = tuneVoice(chs, sr, key, tune);
  if (Math.abs(pitch) > .001 && Math.abs(ratio - 1) > 1e-4) { const k = 2 ** (pitch / 12), n = Math.round(chs[0].length * ratio); chs = resample(stretch(chs, ratio * k, sr), k, n); }
  else if (Math.abs(pitch) > .001) chs = pitchShift(chs, pitch, sr);
  else if (Math.abs(ratio - 1) > 1e-4) chs = stretch(chs, ratio, sr);
  return reverse ? reversed(chs) : chs;
}
