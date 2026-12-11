// engine.js
// One Web Audio graph builder for both playback and export, so what you hear is
// exactly what gets saved: per clip a buffer source with speed and a gain
// envelope (clip gain and fades), per track gain and pan (mute/solo), then the
// master chain: high-pass → 3-band EQ → compressor → output (normalize) gain.
// Export renders the same graph in an OfflineAudioContext.

import { db2lin, bufferStats, scaleBuffer } from './ops.js';
import { audioContext } from './lib.js';
import { emit } from './store.js';

/** Shape of a fade from 0 to 1 at x (0..1). */
export function fadeShape(curve, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (curve === 'exp') return (Math.pow(10, 3 * x) - 1) / 999;
  if (curve === 'scurve') return 0.5 - 0.5 * Math.cos(Math.PI * x);
  return x;
}

/** Gain multiplier of a clip at local time u (seconds from the clip start). */
export function clipEnvelope(c, u) {
  let g = db2lin(c.gain || 0);
  if (c.fadeInSec > 0 && u < c.fadeInSec) g *= fadeShape(c.fadeCurve, u / c.fadeInSec);
  if (c.fadeOutSec > 0 && u > c.durationSec - c.fadeOutSec) g *= fadeShape(c.fadeCurve, (c.durationSec - u) / c.fadeOutSec);
  return g;
}

function curve(c, u0, u1) {
  const n = Math.max(2, Math.min(4096, Math.ceil((u1 - u0) * 400)));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = clipEnvelope(c, u0 + (u1 - u0) * i / (n - 1));
  return out;
}

function scheduleEnvelope(param, c, a, T, sr) {
  const eps = 2 / sr;
  param.setValueAtTime(clipEnvelope(c, a), T(a));
  let u = a;
  if (c.fadeInSec > 0 && u < c.fadeInSec - eps) {
    param.setValueCurveAtTime(curve(c, u, c.fadeInSec), T(u) + 1e-7, c.fadeInSec - u);
    u = c.fadeInSec;
  }
  const outStart = c.durationSec - c.fadeOutSec;
  if (c.fadeOutSec > 0) {
    const s = Math.max(u + eps, outStart);
    if (s < c.durationSec - eps) {
      param.setValueAtTime(clipEnvelope(c, s), T(s));
      param.setValueCurveAtTime(curve(c, s, c.durationSec), T(s) + 1e-7, c.durationSec - s);
    }
  }
}

/** Master effect chain. Returns { input, output, nodes }. */
export function buildMaster(ctx, fx, outGain = 1) {
  const input = ctx.createGain();
  let last = input;
  const nodes = {};
  const add = (name, node) => { last.connect(node); last = node; nodes[name] = node; };
  if (fx.highPassHz > 0) {
    // Two cascaded 2nd-order filters: a steep 24 dB/oct rumble filter
    for (const k of ['hp1', 'hp2']) {
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = fx.highPassHz; f.Q.value = 0.7071; add(k, f);
    }
  }
  if (fx.eqLowDb) { const f = ctx.createBiquadFilter(); f.type = 'lowshelf'; f.frequency.value = 120; f.gain.value = fx.eqLowDb; add('low', f); }
  if (fx.eqMidDb) { const f = ctx.createBiquadFilter(); f.type = 'peaking'; f.frequency.value = 1000; f.Q.value = 0.8; f.gain.value = fx.eqMidDb; add('mid', f); }
  if (fx.eqHighDb) { const f = ctx.createBiquadFilter(); f.type = 'highshelf'; f.frequency.value = 6000; f.gain.value = fx.eqHighDb; add('high', f); }
  if (fx.compressor) {
    const c = ctx.createDynamicsCompressor();
    c.threshold.value = -22; c.knee.value = 12; c.ratio.value = 3; c.attack.value = 0.006; c.release.value = 0.22;
    add('comp', c);
  }
  const output = ctx.createGain();
  output.gain.value = outGain;
  last.connect(output);
  return { input, output, nodes };
}

/**
 * Build the whole mix graph for timeline seconds [from, to), starting at context time `when`.
 * Returns the started sources and the master chain.
 */
export function buildGraph(ctx, doc, { from = 0, to = doc.duration, when = 0, dest = ctx.destination, outGain = 1 } = {}) {
  const master = buildMaster(ctx, doc.effects, outGain);
  master.output.connect(dest);
  const sources = [];
  const anySolo = doc.tracks.some(t => t.solo);
  const sr = ctx.sampleRate;
  for (const tr of doc.tracks) {
    if (tr.muted || (anySolo && !tr.solo)) continue;
    const tg = ctx.createGain();
    tg.gain.value = db2lin(tr.gain || 0);
    let head = tg;
    if (tr.pan) { const p = ctx.createStereoPanner(); p.pan.value = tr.pan; tg.connect(p); head = p; }
    head.connect(master.input);
    let used = false;
    for (const c of doc.clips) {
      if (c.trackId !== tr.id) continue;
      const src0 = doc.source(c.sourceId);
      if (!src0) continue;
      const cs = c.startSec, ce = cs + c.durationSec;
      if (ce <= from || cs >= to) continue;
      const a = Math.max(0, from - cs), b = Math.min(c.durationSec, to - cs);
      if (b - a <= 0) continue;
      const T = u => when + (cs + u - from);
      const s = ctx.createBufferSource();
      s.buffer = src0.buffer;
      s.playbackRate.value = c.speed || 1;
      const g = ctx.createGain();
      scheduleEnvelope(g.gain, c, a, T, sr);
      s.connect(g); g.connect(tg);
      s.start(T(a), c.offsetSec + a * (c.speed || 1), (b - a) * (c.speed || 1));
      sources.push(s);
      used = true;
    }
    if (!used) tg.disconnect();
  }
  return { sources, master };
}

/** Render the mix offline. Applies the output normalization when it is switched on. */
export async function renderMix(doc, { from = 0, to = doc.duration, sampleRate = doc.sampleRate, channels = doc.channels, normalize = true } = {}) {
  const len = Math.max(1, Math.round((to - from) * sampleRate));
  const ctx = new OfflineAudioContext(channels, len, sampleRate);
  buildGraph(ctx, doc, { from, to, when: 0 });
  const buf = await ctx.startRendering();
  if (normalize && doc.effects.normalizePeakDb != null) {
    const k = await normalizeGain(doc);
    scaleBuffer(buf, k);
  }
  return buf;
}

// ─── Mix analysis (cached per document version) ───────────────────────────────

const analysisCache = new WeakMap();

/** Peak and RMS of the whole mix before output normalization. */
export async function analyzeMix(doc) {
  const key = JSON.stringify([doc.tracks, doc.clips, { ...doc.effects, normalizePeakDb: null }, doc.channels]);
  const hit = analysisCache.get(doc);
  if (hit && hit.key === key) return hit.promise;
  const promise = (async () => {
    if (!doc.clips.length) return { peak: 0, peakDb: -Infinity, rmsDb: -Infinity };
    // Analyse at a modest rate for long projects so it stays quick
    const rate = doc.duration > 600 ? Math.min(doc.sampleRate, 22050) : doc.sampleRate;
    const buf = await renderMix(doc, { sampleRate: rate, normalize: false });
    return bufferStats(buf);
  })();
  analysisCache.set(doc, { key, promise });
  return promise;
}

export async function normalizeGain(doc) {
  if (doc.effects.normalizePeakDb == null) return 1;
  const { peak } = await analyzeMix(doc);
  return peak > 0 ? db2lin(doc.effects.normalizePeakDb) / peak : 1;
}

// ─── Live playback ────────────────────────────────────────────────────────────

export class Player {
  constructor() {
    this.doc = null;
    this.playing = false;
    this.position = 0;       // timeline seconds when stopped
    this.graph = null;
    this.next = null;        // the next loop iteration, already scheduled
    this.loop = null;        // { s, e } or null
    this.meter = { peaks: [0, 0], hold: [0, 0], holdT: [0, 0] };
    this.raf = 0;
  }

  get ctx() { return audioContext(); }

  setDoc(doc) { this.stop(); this.doc = doc; this.position = doc?._playhead || 0; }

  time() {
    if (!this.playing) return this.position;
    const t = this.from + (this.ctx.currentTime - this.when);
    if (this.loop && t >= this.loop.e) return this.loop.s + ((t - this.loop.s) % (this.loop.e - this.loop.s));
    return Math.max(this.from, t);
  }

  async play(from = this.position) {
    if (!this.doc) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    this.teardown();
    const dur = this.doc.duration;
    if (!this.loop && from >= dur - 0.01) from = 0;
    if (this.loop && (from < this.loop.s || from >= this.loop.e)) from = this.loop.s;
    this.from = from;
    this.when = ctx.currentTime + 0.04;
    this.outGain = await normalizeGain(this.doc).catch(() => 1);
    this.graph = this.start(from, this.loop ? this.loop.e : dur, this.when);
    this.segEnd = this.when + ((this.loop ? this.loop.e : dur) - from);
    this.playing = true;
    emit('transport', 'play');
    this.tick();
  }

  start(from, to, when) {
    const ctx = this.ctx;
    if (!this.analyser) {
      this.bus = ctx.createGain();
      this.splitter = ctx.createChannelSplitter(2);
      this.analyser = [ctx.createAnalyser(), ctx.createAnalyser()];
      this.analyser.forEach((a, i) => { a.fftSize = 1024; this.splitter.connect(a, i); });
      this.bus.connect(ctx.destination);
      this.bus.connect(this.splitter);
      this.buf = new Float32Array(1024);
    }
    return buildGraph(ctx, this.doc, { from, to, when, dest: this.bus, outGain: this.outGain });
  }

  tick = () => {
    cancelAnimationFrame(this.raf);
    if (!this.playing) return;
    const ctx = this.ctx;
    // Gapless looping: schedule the next pass shortly before this one ends
    if (this.loop && !this.next && ctx.currentTime > this.segEnd - 0.25) {
      this.next = this.start(this.loop.s, this.loop.e, this.segEnd);
    }
    if (this.loop && this.next && ctx.currentTime >= this.segEnd) {
      this.stopGraph(this.graph);
      this.graph = this.next; this.next = null;
      this.from = this.loop.s; this.when = this.segEnd;
      this.segEnd += this.loop.e - this.loop.s;
    }
    if (!this.loop && ctx.currentTime >= this.segEnd + 0.05) {
      this.position = this.doc.duration;
      this.stop(true);
      return;
    }
    this.readMeter();
    emit('playhead', this.time());
    this.raf = requestAnimationFrame(this.tick);
  };

  readMeter() {
    const now = performance.now();
    for (let i = 0; i < 2; i++) {
      let p = 0;
      if (this.playing && this.analyser) {
        this.analyser[i].getFloatTimeDomainData(this.buf);
        for (let j = 0; j < this.buf.length; j++) { const a = Math.abs(this.buf[j]); if (a > p) p = a; }
      }
      // fast attack, smooth release, 1.5 s peak hold
      this.meter.peaks[i] = Math.max(p, this.meter.peaks[i] * 0.86);
      if (p >= this.meter.hold[i] || now - this.meter.holdT[i] > 1500) { this.meter.hold[i] = p; this.meter.holdT[i] = now; }
    }
    emit('meter', this.meter);
  }

  stopGraph(g) {
    if (!g) return;
    for (const s of g.sources) { try { s.stop(); } catch { /* not started */ } s.disconnect(); }
    try { g.master.output.disconnect(); } catch { /* ignore */ }
  }

  teardown() {
    this.stopGraph(this.graph); this.stopGraph(this.next);
    this.graph = this.next = null;
  }

  pause() {
    if (!this.playing) return;
    this.position = this.time();
    this.stop(true);
  }

  stop(keepPosition = false) {
    const was = this.playing;
    if (was && !keepPosition) this.position = this.time();
    this.teardown();
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.meter.peaks = [0, 0]; this.meter.hold = [0, 0];
    emit('meter', this.meter);
    if (this.doc) this.doc._playhead = this.position;
    if (was) { emit('transport', 'stop'); emit('playhead', this.position); }
  }

  seek(t) {
    t = Math.max(0, t);
    if (this.doc) this.doc._playhead = t;
    if (this.playing) { this.play(t); return; }
    this.position = t;
    emit('playhead', t);
  }

  /** Rebuild the running graph after an edit, from where we are now. */
  resync() {
    if (this.playing) this.play(this.time());
  }
}
