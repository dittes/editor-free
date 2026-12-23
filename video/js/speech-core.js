// speech-core.js
// Speech recognition with OpenAI's Whisper (base, multilingual, int8 ONNX) on the
// visitor's own device. Pure functions plus one Recognizer class; it knows nothing
// about the page. The caller passes in ONNX Runtime and the model files, so the
// same code runs in the web worker (speech-worker.js) and in the tests.

export const RATE = 16000;
const WINDOW = 30;                       // seconds the model looks at in one go
const N_FFT = 400, HOP = 160, MELS = 80, FRAMES = WINDOW * RATE / HOP;
const LAYERS = 6, HEADS = 8, HEAD_DIM = 64;
const EOT = 50257, SOT = 50258, TRANSCRIBE = 50359, NO_SPEECH = 50362, NO_TIMESTAMPS = 50363, T0 = 50364;
const SPACE = 220;
const MAX_TOKENS = 220;

// ─── Audio → mel spectrogram ────────────────────────────────────────────────

const HANN = Float32Array.from({ length: N_FFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N_FFT));

/** Triangular mel filters on the Slaney scale, 0 to 8 kHz: [{from, w: Float32Array}]. */
const FILTERS = (() => {
  const step = 200 / 3, knee = 1000 / step, logStep = Math.log(6.4) / 27;
  const toMel = f => (f < 1000 ? f / step : knee + Math.log(f / 1000) / logStep);
  const toHz = m => (m < knee ? m * step : 1000 * Math.exp(logStep * (m - knee)));
  const top = toMel(RATE / 2);
  const pts = Array.from({ length: MELS + 2 }, (_, i) => toHz(top * i / (MELS + 1)));
  const bins = N_FFT / 2 + 1, hz = RATE / N_FFT;
  return Array.from({ length: MELS }, (_, m) => {
    const [a, b, c] = pts.slice(m, m + 3), w = [];
    let from = -1;
    for (let k = 0; k < bins; k++) {
      const f = k * hz, v = Math.max(0, Math.min((f - a) / (b - a), (c - f) / (c - b))) * 2 / (c - a);
      if (v > 0) { if (from < 0) from = k; w.push(v); }
    }
    return { from: Math.max(0, from), w: Float32Array.from(w) };
  });
})();

/** In-place mixed FFT of length 400 (four radix-2 steps over 25-point DFTs). */
const fft400 = (() => {
  const cos = Float64Array.from({ length: N_FFT }, (_, i) => Math.cos(2 * Math.PI * i / N_FFT));
  const sin = Float64Array.from({ length: N_FFT }, (_, i) => Math.sin(2 * Math.PI * i / N_FFT));
  const rec = (re, im, off, stride, n, oRe, oIm, o) => {
    if (n === 25) {
      for (let k = 0; k < 25; k++) {
        let a = 0, b = 0;
        for (let j = 0; j < 25; j++) {
          const w = (j * k % 25) * 16, x = re[off + j * stride], y = im[off + j * stride];
          a += x * cos[w] + y * sin[w]; b += y * cos[w] - x * sin[w];
        }
        oRe[o + k] = a; oIm[o + k] = b;
      }
      return;
    }
    const h = n / 2, tw = N_FFT / n;
    rec(re, im, off, stride * 2, h, oRe, oIm, o);
    rec(re, im, off + stride, stride * 2, h, oRe, oIm, o + h);
    for (let k = 0; k < h; k++) {
      const c = cos[k * tw], s = sin[k * tw], a = oRe[o + h + k], b = oIm[o + h + k];
      const x = a * c + b * s, y = b * c - a * s, u = oRe[o + k], v = oIm[o + k];
      oRe[o + k] = u + x; oIm[o + k] = v + y; oRe[o + h + k] = u - x; oIm[o + h + k] = v - y;
    }
  };
  return (re, im, oRe, oIm) => rec(re, im, 0, 1, N_FFT, oRe, oIm, 0);
})();

/** Log-mel spectrogram (80 × 3000) of the 30 seconds of samples starting at from. */
export function melSpectrogram(samples, from = 0) {
  const total = WINDOW * RATE, half = N_FFT / 2;
  const at = i => {
    if (i < 0) i = -i; else if (i >= total) i = 2 * total - 2 - i;      // reflected edges
    return samples[from + i] || 0;
  };
  const out = new Float32Array(MELS * FRAMES);
  const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT), oRe = new Float64Array(N_FFT), oIm = new Float64Array(N_FFT);
  const power = [new Float64Array(half + 1), new Float64Array(half + 1)];
  let max = -Infinity;
  // Two real frames per complex transform
  for (let f = 0; f < FRAMES; f += 2) {
    const s = f * HOP - half;
    for (let i = 0; i < N_FFT; i++) { re[i] = at(s + i) * HANN[i]; im[i] = at(s + HOP + i) * HANN[i]; }
    fft400(re, im, oRe, oIm);
    for (let k = 0; k <= half; k++) {
      const j = (N_FFT - k) % N_FFT;
      const ar = (oRe[k] + oRe[j]) / 2, ai = (oIm[k] - oIm[j]) / 2, br = (oIm[k] + oIm[j]) / 2, bi = (oRe[j] - oRe[k]) / 2;
      power[0][k] = ar * ar + ai * ai; power[1][k] = br * br + bi * bi;
    }
    for (let p = 0; p < 2; p++) for (let m = 0; m < MELS; m++) {
      const { from: k0, w } = FILTERS[m];
      let e = 0;
      for (let k = 0; k < w.length; k++) e += w[k] * power[p][k0 + k];
      const v = Math.log10(Math.max(1e-10, e));
      out[m * FRAMES + f + p] = v;
      if (v > max) max = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], max - 8) + 4) / 4;
  return out;
}

/** Loudness (RMS) of every 20 ms of the samples. */
export function loudness(samples, step = RATE / 50) {
  const out = new Float32Array(Math.ceil(samples.length / step));
  for (let i = 0; i < out.length; i++) {
    let e = 0;
    const a = i * step, b = Math.min(samples.length, a + step);
    for (let j = a; j < b; j++) e += samples[j] * samples[j];
    out[i] = Math.sqrt(e / Math.max(1, b - a));
  }
  return out;
}

// ─── Text ───────────────────────────────────────────────────────────────────

const BYTE_OF = (() => {
  // GPT-2's printable stand-ins for raw bytes
  const map = new Map();
  let extra = 0;
  for (let b = 0; b < 256; b++) {
    const plain = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174;
    map.set(String.fromCharCode(plain ? b : 256 + extra++), b);
  }
  return map;
})();

export function decodeText(vocab, ids) {
  const bytes = [];
  for (const id of ids) for (const ch of vocab[id] || '') bytes.push(BYTE_OF.get(ch) ?? 63);
  return new TextDecoder().decode(new Uint8Array(bytes)).replace(/\uFFFD/g, '');
}

/** Length of a pattern the token list keeps repeating at its end, or 0. */
function loopLength(ids) {
  for (let n = 1; n <= 24; n++) {
    const times = n < 4 ? 6 : 3;
    if (ids.length < n * times) break;
    let same = true;
    for (let i = ids.length - n * (times - 1); same && i < ids.length; i++) same = ids[i] === ids[i - n];
    if (same) return n * (times - 1);
  }
  return 0;
}

// ─── Recognition ────────────────────────────────────────────────────────────

export class Recognizer {
  /** files: {encoder: Uint8Array, decoder: Uint8Array, tokens: {langs, suppress, vocab}} */
  static async create(ort, files) {
    const r = new Recognizer();
    r.ort = ort;
    r.tokens = files.tokens;
    r.suppress = Int32Array.from(files.tokens.suppress);
    const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    r.encoder = await ort.InferenceSession.create(files.encoder, opts);
    r.decoder = await ort.InferenceSession.create(files.decoder, opts);
    return r;
  }

  async encode(samples, from) {
    const input = new this.ort.Tensor('float32', melSpectrogram(samples, from), [1, MELS, FRAMES]);
    return (await this.encoder.run({ input_features: input })).last_hidden_state;
  }

  /** One decoder step. cache is null for the first call; returns {logits (last position), first, cache}. */
  async step(ids, audio, cache) {
    const { Tensor } = this.ort;
    const feeds = {
      input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      encoder_hidden_states: audio,
      use_cache_branch: new Tensor('bool', [!!cache], [1]),
    };
    const empty = () => new Tensor('float32', new Float32Array(0), [1, HEADS, 0, HEAD_DIM]);
    for (let l = 0; l < LAYERS; l++) for (const part of ['decoder', 'encoder']) for (const kv of ['key', 'value']) {
      feeds[`past_key_values.${l}.${part}.${kv}`] = cache ? cache[`${l}.${part}.${kv}`] : empty();
    }
    const out = await this.decoder.run(feeds);
    const next = {};
    for (let l = 0; l < LAYERS; l++) for (const kv of ['key', 'value']) {
      next[`${l}.decoder.${kv}`] = out[`present.${l}.decoder.${kv}`];
      // The audio half never changes after the first step
      next[`${l}.encoder.${kv}`] = cache ? cache[`${l}.encoder.${kv}`] : out[`present.${l}.encoder.${kv}`];
    }
    const size = out.logits.dims[2], data = out.logits.data;
    return { logits: data.slice(data.length - size), first: data.subarray(0, size), cache: next };
  }

  /** The most likely spoken language: 'en', 'de' … */
  async detectLanguage(audio) {
    const { logits } = await this.step([SOT], audio, null);
    let best = 'en', top = -Infinity;
    for (const [code, id] of Object.entries(this.tokens.langs)) if (logits[id] > top) { top = logits[id]; best = code; }
    return best;
  }

  /** Greedy decoding of one window with Whisper's timestamp rules: {ids, silent, score}. */
  async decodeWindow(audio, lang, cancelled) {
    let { logits, first, cache } = await this.step([SOT, this.tokens.langs[lang] ?? this.tokens.langs.en, TRANSCRIBE], audio, null);
    let sum = 0, peak = -Infinity;
    for (const v of first) if (v > peak) peak = v;
    for (const v of first) sum += Math.exp(v - peak);
    const noSpeech = Math.exp(first[NO_SPEECH] - peak) / sum;
    const ids = [];
    let score = 0, lastStamp = T0;
    while (ids.length < MAX_TOKENS) {
      if (cancelled?.()) break;
      for (const id of this.suppress) logits[id] = -Infinity;
      logits[NO_TIMESTAMPS] = -Infinity;
      for (let i = SOT; i < T0; i++) logits[i] = -Infinity;
      const n = ids.length, last = ids[n - 1] >= T0, before = n < 2 || ids[n - 2] >= T0;
      if (n === 0) {
        logits[SPACE] = logits[EOT] = -Infinity;
        logits.fill(-Infinity, 0, EOT);
        logits.fill(-Infinity, T0 + 51);                    // speech starts within the first second
      } else if (last) {
        if (before) logits.fill(-Infinity, T0); else logits.fill(-Infinity, 0, EOT);
      }
      // Time never runs backwards, and a segment is never empty
      if (n) logits.fill(-Infinity, T0, last && !before ? lastStamp : lastStamp + 1);
      let maxText = -Infinity, maxStamp = -Infinity, iText = 0, iStamp = 0;
      for (let i = 0; i < T0; i++) if (logits[i] > maxText) { maxText = logits[i]; iText = i; }
      for (let i = T0; i < logits.length; i++) if (logits[i] > maxStamp) { maxStamp = logits[i]; iStamp = i; }
      const m = Math.max(maxText, maxStamp);
      let pText = 0, pStamp = 0;
      for (let i = 0; i < T0; i++) pText += Math.exp(logits[i] - m);
      for (let i = T0; i < logits.length; i++) pStamp += Math.exp(logits[i] - m);
      const stamp = pStamp > Math.exp(maxText - m);
      const id = stamp || maxStamp > maxText ? iStamp : iText;
      score += (stamp ? maxStamp : Math.max(maxText, maxStamp)) - m - Math.log(stamp ? pStamp : pText + pStamp);
      if (id === EOT) break;
      ids.push(id);
      if (id >= T0) lastStamp = id;
      const loop = loopLength(ids);
      if (loop) { ids.length -= loop; break; }
      ({ logits, cache } = await this.step([id], audio, cache));
    }
    score /= ids.length + 1;
    return { ids, score, silent: noSpeech > 0.6 && score < -1 };
  }

  /**
   * Transcribe mono 16 kHz samples.
   * Returns {language, segments: [{start, end, text}]}; onProgress gets 0…1 and the text so far.
   */
  async transcribe(samples, { language = null, onProgress = () => {}, cancelled = () => false } = {}) {
    const total = samples.length / RATE;
    const loud = loudness(samples);
    const sorted = Float32Array.from(loud).sort();
    const speechLevel = sorted[Math.floor(sorted.length * 0.95)] || 0;
    const gate = Math.max(0.0008, speechLevel * 0.04);
    const isQuiet = (a, b) => {
      let n = 0;
      for (let i = Math.floor(a * 50); i < Math.min(loud.length, Math.ceil(b * 50)); i++) if (loud[i] > gate && ++n > 5) return false;
      return true;
    };
    const segments = [];
    let seek = 0, lang = language;
    while (seek < total - 0.1 && !cancelled()) {
      // Jump over silence: Whisper invents text when it hears nothing
      let i = Math.floor(seek * 50);
      while (i < loud.length && loud[i] <= gate) i++;
      if (i >= loud.length) break;
      seek = Math.max(seek, i / 50 - 0.2);
      onProgress(seek / total, segments);
      const audio = await this.encode(samples, Math.round(seek * RATE));
      if (cancelled()) break;
      lang ||= await this.detectLanguage(audio);
      const { ids, silent } = await this.decodeWindow(audio, lang, cancelled);
      if (cancelled()) break;
      const span = Math.min(WINDOW, total - seek);
      let next = span;
      if (!silent) {
        let start = 0, text = [];
        const push = end => {
          const words = decodeText(this.tokens.vocab, text).trim();
          const a = seek + start, b = Math.min(total, seek + end);
          if (words && b > a && !isQuiet(a, b)) segments.push({ start: a, end: b, text: words });
          text = [];
        };
        for (const id of ids) {
          if (id < T0) { if (id < EOT) text.push(id); continue; }
          const at = (id - T0) * 0.02;
          if (text.length) push(at);
          start = at;
        }
        const closed = ids.length > 1 && ids[ids.length - 1] >= T0 && ids[ids.length - 2] >= T0;
        if (text.length) push(span);                         // the last sentence has no end time
        // Speech that runs past the window is read again from where the last full sentence ended
        else if (closed && start > 0.5) next = start;
      }
      seek += Math.max(0.5, next);
    }
    onProgress(1, segments);
    return { language: lang || 'en', segments };
  }
}

// ─── Segments → subtitle lines ──────────────────────────────────────────────

/**
 * Cut transcript segments into subtitles that can be read in time: at most maxChars
 * long, split at sentence ends, commas or spaces. Cuts land in the nearest pause.
 */
export function toCues(segments, { maxChars = 84, samples = null, minDur = 0.7, maxDur = 6 } = {}) {
  const loud = samples && loudness(samples);
  const pauseNear = (tt, lo, hi) => {
    if (!loud) return tt;
    let best = tt, low = Infinity;
    for (let i = Math.max(0, Math.floor(Math.max(lo, tt - 0.4) * 50)); i <= Math.min(loud.length - 1, Math.min(hi, tt + 0.4) * 50); i++) {
      const v = (loud[i - 1] ?? loud[i]) + loud[i] + (loud[i + 1] ?? loud[i]) + Math.abs(i / 50 - tt) * 0.002;
      if (v < low) { low = v; best = i / 50; }
    }
    return best;
  };
  /** The moment when share (0…1) of the speech between a and b has been said; pauses do not count. */
  const spoken = (a, b, share) => {
    const from = Math.floor(a * 50), part = loud ? loud.slice(from, Math.ceil(b * 50)) : [];
    const level = [...part].sort((x, y) => x - y)[Math.floor(part.length * 0.9)] * 0.12, voiced = part.reduce((n, v) => n + (v > level), 0);
    if (!voiced) return a + (b - a) * share;
    let n = 0;
    for (let i = 0; i < part.length; i++) if (part[i] > level && ++n >= voiced * share) return (from + i) / 50;
    return b;
  };
  const cues = [];
  for (const s of segments) {
    let { start } = s, text = s.text.replace(/\s+/g, ' ').trim();
    while (text) {
      const rest = s.end - start;
      const parts = Math.max(Math.ceil(text.length / maxChars), Math.ceil(rest / maxDur));
      if (parts < 2 || rest < minDur * 2 || !/[ \u3040-\u30ff\u4e00-\u9fff]/.test(text) && text.length <= maxChars) { cues.push({ start, end: s.end, text }); break; }
      const ideal = text.length / parts;
      let cut = 0, best = -Infinity;
      for (let i = 1; i < Math.min(text.length, maxChars + 1); i++) {
        const cjk = /[\u3040-\u30ff\u4e00-\u9fff]/.test(text[i]);
        if (text[i] !== ' ' && !cjk) continue;
        const prev = text[i - 1];
        const v = (/[.!?…。！？]/.test(prev) ? 1 : /[,;:–、，]/.test(prev) ? 0.5 : 0) - Math.abs(i - ideal) / ideal;
        if (v > best) { best = v; cut = i; }
      }
      cut ||= maxChars;
      const guess = spoken(start, s.end, cut / text.length);
      const at = Math.min(s.end - minDur, Math.max(start + minDur, pauseNear(guess, start + minDur, s.end - minDur)));
      cues.push({ start, end: at, text: text.slice(0, cut).trim() });
      start = at; text = text.slice(cut).trim();
    }
  }
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i], next = cues[i + 1]?.start ?? Infinity;
    // Very short lines stay up a little longer where there is room
    if (c.end - c.start < 1) c.end = Math.max(c.end, Math.min(next, c.start + 1));
    if (c.end > next) c.end = Math.max(c.start + 0.1, next);
  }
  return cues;
}
