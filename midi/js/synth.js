// synth.js
// A small polyphonic synthesizer built only from Web Audio nodes, so it runs the
// same way in a live AudioContext (playback, keyboard) and in an
// OfflineAudioContext (WAV export): what you hear is what you export.
// Each General MIDI family gets its own preset (oscillators, FM, filter and
// envelope); channel 10 plays a synthesized drum kit.

import { DRUM_CH } from './ops.js';

const mtof = p => 440 * 2 ** ((p - 69) / 12);
const noiseCache = new WeakMap();

function noiseBuffer(ctx) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    let s = 12345;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
    noiseCache.set(ctx, b);
  }
  return b;
}

// ─── Presets per General MIDI family ──────────────────────────────────────────
// osc: [type, frequency ratio, detune cents, level]; amp: attack, decay, sustain (0–1), release (s)
// filter: [type, base Hz, Q, envelope multiple, envelope decay s]; fm: [ratio, index, decay s]

const P = {
  piano: { osc: [['triangle', 1, 0, 0.8], ['sine', 2, 3, 0.25], ['sawtooth', 1, -4, 0.12]], amp: [0.004, 2.6, 0, 0.25], filter: ['lowpass', 900, 0.7, 5, 0.7], decayByPitch: true, gain: 1.0 },
  epiano: { osc: [['sine', 1, 0, 1]], fm: [1, 2.2, 0.8], amp: [0.003, 2.2, 0, 0.3], gain: 0.9, decayByPitch: true },
  harpsi: { osc: [['sawtooth', 1, 0, 0.6], ['square', 2, 0, 0.2]], amp: [0.002, 1.2, 0, 0.12], filter: ['lowpass', 2500, 1, 2, 0.4], gain: 0.7 },
  bell: { osc: [['sine', 1, 0, 1]], fm: [3.5, 3, 1.4], amp: [0.002, 2.2, 0, 0.6], gain: 0.75 },
  mallet: { osc: [['sine', 1, 0, 1], ['sine', 4, 0, 0.25]], amp: [0.002, 0.7, 0, 0.2], gain: 0.9 },
  organ: { osc: [['sine', 1, 0, 0.6], ['sine', 2, 0, 0.4], ['sine', 3, 0, 0.25], ['sine', 4, 0, 0.18], ['sine', 8, 0, 0.08]], amp: [0.01, 0.1, 1, 0.08], gain: 0.55 },
  reedOrgan: { osc: [['sawtooth', 1, 0, 0.5], ['sawtooth', 1, 6, 0.4]], amp: [0.03, 0.2, 0.9, 0.12], filter: ['lowpass', 1800, 1, 0, 0], vibrato: [5.5, 6], gain: 0.5 },
  guitar: { osc: [['sawtooth', 1, 0, 0.7], ['triangle', 1, 4, 0.3]], amp: [0.003, 1.6, 0, 0.12], filter: ['lowpass', 700, 1.5, 5, 0.25], decayByPitch: true, gain: 0.9 },
  eguitar: { osc: [['sawtooth', 1, 0, 0.6], ['square', 1, 5, 0.25]], amp: [0.003, 1.8, 0.15, 0.15], filter: ['lowpass', 1400, 2, 2, 0.4], gain: 0.75 },
  dist: { osc: [['sawtooth', 1, 0, 0.6], ['sawtooth', 1, 9, 0.5]], amp: [0.004, 1.5, 0.5, 0.15], filter: ['lowpass', 2400, 1, 0.5, 0.5], shaper: 6, gain: 0.45 },
  bass: { osc: [['triangle', 1, 0, 0.9], ['square', 1, 0, 0.25]], amp: [0.004, 1.1, 0.25, 0.1], filter: ['lowpass', 500, 1, 2.5, 0.2], gain: 1.2 },
  synthBass: { osc: [['sawtooth', 1, 0, 0.7], ['square', 0.5, 0, 0.35]], amp: [0.003, 0.5, 0.45, 0.08], filter: ['lowpass', 350, 9, 7, 0.18], gain: 0.95 },
  strings: { osc: [['sawtooth', 1, -7, 0.5], ['sawtooth', 1, 7, 0.5]], amp: [0.12, 0.3, 0.85, 0.35], filter: ['lowpass', 2600, 0.7, 0, 0], vibrato: [5, 5], gain: 0.5 },
  pizz: { osc: [['triangle', 1, 0, 0.8], ['sawtooth', 1, 0, 0.2]], amp: [0.002, 0.45, 0, 0.1], filter: ['lowpass', 1600, 1, 1, 0.2], gain: 1 },
  harp: { osc: [['triangle', 1, 0, 0.9], ['sine', 2, 0, 0.2]], amp: [0.002, 1.8, 0, 0.3], decayByPitch: true, gain: 1 },
  timpani: { osc: [['sine', 1, 0, 1], ['triangle', 1.5, 0, 0.2]], amp: [0.003, 1.4, 0, 0.3], pitchDrop: [1.12, 0.08], noise: 0.12, gain: 1.3 },
  choir: { osc: [['sawtooth', 1, -5, 0.4], ['sawtooth', 1, 6, 0.4], ['triangle', 2, 0, 0.2]], amp: [0.18, 0.4, 0.8, 0.4], filter: ['bandpass', 900, 0.9, 0, 0], vibrato: [5, 7], gain: 0.9 },
  hit: { osc: [['sawtooth', 1, 0, 0.6], ['sawtooth', 1.5, 0, 0.4], ['sawtooth', 2, 0, 0.3]], amp: [0.002, 0.5, 0, 0.2], filter: ['lowpass', 3000, 1, 1, 0.3], noise: 0.25, gain: 0.6 },
  brass: { osc: [['sawtooth', 1, 0, 0.7], ['sawtooth', 1, 5, 0.3]], amp: [0.03, 0.3, 0.8, 0.12], filter: ['lowpass', 600, 1.2, 4, 0.12], vibrato: [5, 4], gain: 0.6 },
  synthBrass: { osc: [['sawtooth', 1, -8, 0.5], ['sawtooth', 1, 8, 0.5]], amp: [0.02, 0.4, 0.7, 0.2], filter: ['lowpass', 700, 3, 5, 0.25], gain: 0.55 },
  reed: { osc: [['square', 1, 0, 0.55], ['sawtooth', 1, 3, 0.2]], amp: [0.03, 0.2, 0.85, 0.1], filter: ['lowpass', 1700, 1.5, 0.6, 0.15], vibrato: [5, 6], gain: 0.55 },
  pipe: { osc: [['sine', 1, 0, 0.8], ['triangle', 2, 0, 0.12]], amp: [0.05, 0.2, 0.9, 0.12], vibrato: [5, 8], noise: 0.04, gain: 0.9 },
  leadSquare: { osc: [['square', 1, 0, 0.6], ['square', 1, 7, 0.25]], amp: [0.005, 0.2, 0.8, 0.1], filter: ['lowpass', 3500, 1, 0, 0], gain: 0.45 },
  leadSaw: { osc: [['sawtooth', 1, -6, 0.5], ['sawtooth', 1, 6, 0.5]], amp: [0.005, 0.2, 0.8, 0.12], filter: ['lowpass', 2800, 2, 1.5, 0.3], gain: 0.45 },
  pad: { osc: [['sawtooth', 1, -10, 0.4], ['sawtooth', 1, 10, 0.4], ['triangle', 0.5, 0, 0.35]], amp: [0.45, 0.8, 0.85, 0.9], filter: ['lowpass', 1300, 0.8, 0.6, 1.5], vibrato: [0.3, 4], gain: 0.5 },
  fx: { osc: [['sine', 1, 0, 0.6], ['triangle', 2.01, 0, 0.3]], fm: [1.5, 1.2, 2], amp: [0.08, 1.2, 0.5, 1], gain: 0.6 },
  pluck: { osc: [['sawtooth', 1, 0, 0.6], ['square', 2, 0, 0.15]], amp: [0.002, 1.1, 0, 0.15], filter: ['lowpass', 1800, 3, 3, 0.15], gain: 0.85 },
  steel: { osc: [['sine', 1, 0, 1]], fm: [2.3, 2, 0.6], amp: [0.002, 1, 0, 0.3], gain: 0.85 },
  wood: { osc: [['sine', 1, 0, 1]], amp: [0.001, 0.12, 0, 0.05], gain: 1.1 },
  noiseFx: { osc: [['sine', 1, 0, 0.12]], amp: [0.05, 1, 0.5, 0.6], noise: 1.6, airy: true, filter: ['bandpass', 1500, 1, 0, 0], gain: 0.6 },
};

export function presetFor(program) {
  const p = program | 0;
  if (p <= 3) return P.piano;
  if (p <= 5) return P.epiano;
  if (p <= 7) return P.harpsi;
  if (p <= 10 || p === 14) return P.bell;
  if (p <= 15) return P.mallet;
  if (p <= 19) return P.organ;
  if (p <= 23) return P.reedOrgan;
  if (p <= 25) return P.guitar;
  if (p <= 28 || p === 31) return P.eguitar;
  if (p <= 30) return P.dist;
  if (p <= 37) return P.bass;
  if (p <= 39) return P.synthBass;
  if (p <= 44) return P.strings;
  if (p === 45) return P.pizz;
  if (p === 46) return P.harp;
  if (p === 47) return P.timpani;
  if (p <= 51) return P.strings;
  if (p <= 54) return P.choir;
  if (p === 55) return P.hit;
  if (p <= 61) return P.brass;
  if (p <= 63) return P.synthBrass;
  if (p <= 71) return P.reed;
  if (p <= 79) return P.pipe;
  if (p === 80) return P.leadSquare;
  if (p <= 87) return P.leadSaw;
  if (p <= 95) return P.pad;
  if (p <= 103) return P.fx;
  if (p === 109 || p === 111) return P.reedOrgan;
  if (p === 110) return P.strings;
  if (p <= 108) return P.pluck;
  if (p === 114) return P.steel;
  if (p === 115) return P.wood;
  if (p === 116 || p === 117 || p === 118) return P.timpani;
  if (p <= 119) return P.bell;
  return P.noiseFx;
}

/** Peak level of a voice from MIDI velocity. */
const velGain = v => Math.pow(Math.max(1, Math.min(127, v)) / 127, 1.6);

/**
 * An ADSR envelope on an AudioParam. Returns a function that schedules the
 * release at time r (when the length was not known in advance).
 */
function envelope(param, when, peak, [a, d, s, r], releaseAt) {
  const sus = peak * s;
  const valueAt = t => {
    if (t <= when) return 0;
    if (t < when + a) return peak * (t - when) / a;
    return sus + (peak - sus) * Math.exp(-(t - when - a) / (d / 3));
  };
  param.setValueAtTime(0, when);
  param.linearRampToValueAtTime(peak, when + a);
  param.setTargetAtTime(sus, when + a, Math.max(0.001, d / 3));
  const release = at => {
    at = Math.max(at, when + 0.005);
    param.cancelScheduledValues(at);
    param.setValueAtTime(Math.max(0, valueAt(at)), at);
    param.setTargetAtTime(0, at, Math.max(0.005, r / 3));
    return at + r * 1.6 + 0.03;
  };
  return releaseAt != null ? release(releaseAt) : release;
}

/**
 * Start a melodic voice. opts: { program, pitch, velocity, when, dur? }.
 * With dur the whole note is scheduled; without it the voice holds until
 * voice.release(time) (keyboard and MIDI input).
 */
export function melodicVoice(ctx, dest, { program = 0, pitch = 60, velocity = 96, when = ctx.currentTime, dur = null }) {
  const pr = presetFor(program);
  const f = mtof(pitch);
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(dest);
  let node = out;
  let shaper = null;
  if (pr.shaper) {
    shaper = ctx.createWaveShaper();
    const k = pr.shaper, n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
    shaper.curve = curve;
    shaper.connect(out);
    node = shaper;
  }
  let filter = null;
  if (pr.filter) {
    const [type, base, q, envAmt, envDec] = pr.filter;
    filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    const key = type === 'lowpass' ? Math.max(1, f / 260) : 1;          // brighter for higher notes
    const lo = Math.min(18000, base * key * (0.6 + 0.6 * velocity / 127));
    if (envAmt > 0) {
      filter.frequency.setValueAtTime(Math.min(18000, lo * (1 + envAmt)), when);
      filter.frequency.setTargetAtTime(lo, when + 0.002, Math.max(0.01, envDec / 3));
    } else filter.frequency.value = lo;
    filter.connect(node);
    node = filter;
  }
  const decayMul = pr.decayByPitch ? Math.max(0.35, Math.min(1.8, 1.6 - (pitch - 48) / 60)) : 1;
  const amp = [pr.amp[0], pr.amp[1] * decayMul, pr.amp[2], pr.amp[3]];
  const peak = velGain(velocity) * pr.gain * 0.22;
  const oscs = [];
  let vib = null;
  if (pr.vibrato) {
    vib = ctx.createOscillator();
    vib.frequency.value = pr.vibrato[0];
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, when);
    vg.gain.linearRampToValueAtTime(pr.vibrato[1], when + 0.35);           // cents, fading in
    vib.connect(vg);
    vib._g = vg;
    oscs.push(vib);
  }
  for (const [type, ratio, det, level] of pr.osc) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f * ratio;
    o.detune.value = det;
    if (pr.pitchDrop) {
      o.frequency.setValueAtTime(f * ratio * pr.pitchDrop[0], when);
      o.frequency.exponentialRampToValueAtTime(f * ratio, when + pr.pitchDrop[1]);
    }
    if (vib) vib._g.connect(o.detune);
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g); g.connect(node);
    if (pr.fm) {
      const [ratioM, index, dec] = pr.fm;
      const m = ctx.createOscillator();
      m.frequency.value = f * ratioM;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * index * (0.5 + velocity / 127), when);
      mg.gain.setTargetAtTime(f * index * 0.08, when, Math.max(0.01, dec / 3));
      m.connect(mg); mg.connect(o.frequency);
      oscs.push(m);
    }
    oscs.push(o);
  }
  if (pr.noise) {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer(ctx);
    n.loop = true;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(pr.noise, when);
    if (!pr.airy) ng.gain.setTargetAtTime(0, when + 0.01, 0.04);   // a short breath, or wind and waves that stay
    n.connect(ng); ng.connect(node);
    oscs.push(n);
  }
  for (const o of oscs) o.start(when);
  const stopAll = at => { for (const o of oscs) { try { o.stop(at); } catch {} } };
  const cleanup = () => { try { out.disconnect(); } catch {} };
  oscs[oscs.length - 1].onended = cleanup;
  if (dur != null) {
    const end = envelope(out.gain, when, peak, amp, when + Math.max(0.02, dur));
    stopAll(end);
    return { end, release: () => end, kill: at => { out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(0, at, 0.01); stopAll(at + 0.06); } };
  }
  const rel = envelope(out.gain, when, peak, amp, null);
  return {
    end: Infinity,
    release: at => { const end = rel(at); stopAll(end); return end; },
    kill: at => { out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(0, at, 0.01); stopAll(at + 0.06); },
  };
}

// ─── Drum kit (channel 10) ────────────────────────────────────────────────────

function drumKind(k) {
  if (k === 35 || k === 36) return 'kick';
  if (k === 38 || k === 40) return 'snare';
  if (k === 37 || k === 31) return 'stick';
  if (k === 39 || k === 28) return 'clap';
  if (k === 42 || k === 44) return 'hatC';
  if (k === 46) return 'hatO';
  if ([41, 43, 45, 47, 48, 50].includes(k)) return 'tom';
  if ([49, 52, 55, 57].includes(k)) return 'crash';
  if (k === 51 || k === 59) return 'ride';
  if (k === 53) return 'bell';
  if ([54, 69, 70, 82, 83, 84].includes(k)) return 'shaker';
  if (k === 56) return 'cowbell';
  if (k >= 60 && k <= 66) return 'hand';
  if ([75, 76, 77, 33, 32, 34].includes(k)) return 'block';
  if (k === 80 || k === 81) return 'triangle';
  if (k === 85 || k === 73 || k === 74) return 'shaker';
  return 'tom';
}
const TOM_HZ = { 41: 82, 43: 98, 45: 110, 47: 131, 48: 147, 50: 175, 60: 400, 61: 300, 62: 330, 63: 290, 64: 220, 65: 380, 66: 260 };

export function drumVoice(ctx, dest, { pitch = 36, velocity = 100, when = ctx.currentTime }) {
  const kind = drumKind(pitch);
  const peak = velGain(velocity) * 0.5;
  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(dest);
  const nodes = [];
  let end = when + 0.3;
  const tone = (type, f0, f1, drop, decay, level) => {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, when);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, when + drop);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(level * peak, when + 0.002);
    g.gain.setTargetAtTime(0, when + 0.002, decay / 4);
    o.connect(g); g.connect(out);
    nodes.push(o); end = Math.max(end, when + decay * 1.3);
    return o;
  };
  const noise = (ftype, freq, q, decay, level, delay = 0) => {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx);
    n.playbackRate.value = 1;
    const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    const t = when + delay;
    g.gain.setValueAtTime(0, when);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * peak, t + 0.001);
    g.gain.setTargetAtTime(0, t + 0.001, decay / 4);
    n.connect(f); f.connect(g); g.connect(out);
    nodes.push(n); end = Math.max(end, t + decay * 1.3);
  };
  switch (kind) {
    case 'kick': tone('sine', 160, 42, 0.1, 0.42, 1.6); noise('lowpass', 2500, 0.7, 0.02, 0.3); break;
    case 'snare': tone('triangle', 220, 160, 0.05, 0.14, 0.7); noise('highpass', 1500, 0.7, 0.2, 0.9); break;
    case 'stick': tone('square', 900, 700, 0.01, 0.04, 0.5); noise('bandpass', 3000, 2, 0.03, 0.5); break;
    case 'clap': for (const d of [0, 0.012, 0.024]) noise('bandpass', 1300, 1.2, d === 0.024 ? 0.18 : 0.02, 0.9, d); break;
    case 'hatC': noise('highpass', 7500, 0.8, pitch === 44 ? 0.08 : 0.05, 0.6); break;
    case 'hatO': noise('highpass', 7000, 0.8, 0.45, 0.55); break;
    case 'tom': { const hz = TOM_HZ[pitch] || 120; tone('sine', hz * 1.5, hz, 0.12, 0.45, 1.2); noise('lowpass', 1200, 0.7, 0.03, 0.2); break; }
    case 'hand': { const hz = TOM_HZ[pitch] || 300; tone('sine', hz * 1.2, hz, 0.04, 0.22, 0.9); break; }
    case 'crash': noise('highpass', 4000, 0.6, 1.7, 0.55); noise('bandpass', 6500, 1, 0.9, 0.35); break;
    case 'ride': noise('highpass', 6500, 0.8, 0.8, 0.3); tone('sine', 3600, 3600, 0.01, 0.6, 0.08); break;
    case 'bell': tone('sine', 2600, 2600, 0.01, 0.9, 0.3); tone('sine', 3900, 3900, 0.01, 0.6, 0.15); noise('highpass', 8000, 0.8, 0.3, 0.15); break;
    case 'shaker': noise('bandpass', 8000, 1.5, 0.09, 0.6); break;
    case 'cowbell': { const f1 = ctx.createBiquadFilter(); tone('square', 540, 540, 0.01, 0.3, 0.35); tone('square', 800, 800, 0.01, 0.3, 0.35); void f1; break; }
    case 'block': tone('sine', pitch === 77 ? 1700 : 2400, pitch === 77 ? 1700 : 2400, 0.01, 0.07, 0.9); break;
    case 'triangle': tone('sine', 4200, 4200, 0.01, pitch === 81 ? 1.4 : 0.25, 0.35); tone('sine', 5900, 5900, 0.01, pitch === 81 ? 1 : 0.2, 0.2); break;
    default: tone('sine', 200, 120, 0.1, 0.3, 1);
  }
  for (const n of nodes) { n.start(when); n.stop(end + 0.05); }
  nodes[nodes.length - 1].onended = () => { try { out.disconnect(); } catch {} };
  return { end, release: () => end, kill: at => { out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(0, at, 0.01); for (const n of nodes) { try { n.stop(at + 0.06); } catch {} } } };
}

/** A metronome click: accented on the first beat of a bar. */
export function click(ctx, dest, when, accent) {
  const o = ctx.createOscillator();
  o.frequency.value = accent ? 1760 : 1175;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(accent ? 0.35 : 0.22, when + 0.001);
  g.gain.setTargetAtTime(0, when + 0.002, 0.012);
  o.connect(g); g.connect(dest);
  o.start(when); o.stop(when + 0.08);
  o.onended = () => { try { g.disconnect(); } catch {} };
}

// ─── Mixer ────────────────────────────────────────────────────────────────────

/** Master bus (gain → gentle limiter) plus one strip (volume, pan) per track. */
/** The last value of a controller at or before a tick (or the fallback). */
export function ccAt(tr, controller, tick, fallback) {
  let best = -1, v = fallback;
  for (const c of tr.cc || []) if (c.controller === controller && c.tick <= tick && c.tick >= best) { best = c.tick; v = c.value; }
  return v;
}

export class Mixer {
  constructor(ctx, dest = ctx.destination) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;
    this.master.connect(this.limiter);
    this.limiter.connect(dest);
    this.strips = new Map();
  }

  strip(tr) {
    let s = this.strips.get(tr.id);
    if (!s) {
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (pan) { gain.connect(pan); pan.connect(this.master); } else gain.connect(this.master);
      s = { gain, pan };
      this.strips.set(tr.id, s);
    }
    return s;
  }

  /**
   * Apply mute, solo, volume and pan of all tracks, with the controller values
   * (CC7 volume, CC11 expression, CC10 pan) in force at `tick`. Without `when`
   * the change glides in now; with it, it is set exactly at that time.
   */
  update(tracks, tick = 0, when) {
    const solo = tracks.some(t => t.solo);
    for (const tr of tracks) {
      const s = this.strip(tr);
      s.audible = !tr.muted && (!solo || tr.solo);
      s.vol = ccAt(tr, 7, tick, tr.volume);
      s.expr = ccAt(tr, 11, tick, 127);
      s.panV = ccAt(tr, 10, tick, tr.pan);
      // Anything scheduled from an earlier start point no longer applies
      if (when !== undefined) { s.gain.gain.cancelScheduledValues(Math.max(0, when)); s.pan?.pan.cancelScheduledValues(Math.max(0, when)); }
      this.apply(s, when);
    }
  }

  /** A controller change during playback or rendering, at context time `when`. */
  automate(tr, controller, value, when) {
    const s = this.strip(tr);
    if (s.audible === undefined) s.audible = !tr.muted;
    if (controller === 7) s.vol = value; else if (controller === 11) s.expr = value; else if (controller === 10) s.panV = value; else return;
    s.vol ??= tr.volume; s.expr ??= 127; s.panV ??= tr.pan;
    this.apply(s, when);
  }

  apply(s, when) {
    const g = s.audible ? (s.vol / 127) ** 2 * (s.expr / 127) ** 2 * 1.25 : 0;
    const p = Math.max(-1, Math.min(1, (s.panV - 64) / 63));
    if (when === undefined) {
      const now = this.ctx.currentTime;
      s.gain.gain.cancelScheduledValues(now);
      s.gain.gain.setTargetAtTime(g, now, 0.015);
      if (s.pan) { s.pan.pan.cancelScheduledValues(now); s.pan.pan.setTargetAtTime(p, now, 0.015); }
    } else {
      s.gain.gain.setValueAtTime(g, Math.max(0, when));
      if (s.pan) s.pan.pan.setValueAtTime(p, Math.max(0, when));
    }
  }

  input(tr) { return this.strip(tr).gain; }
}

/** Start a voice for a track (drum kit on channel 10). */
export function voiceFor(ctx, dest, tr, opts) {
  return tr.channel === DRUM_CH ? drumVoice(ctx, dest, opts) : melodicVoice(ctx, dest, { ...opts, program: tr.program });
}
