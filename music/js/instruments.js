// instruments.js
// The instruments. Most are recordings of real instruments (samples.js). The others are calculated:
// struck and plucked sounds once per few notes and then played from memory, sustained sounds
// (organs, pads, synths) as live oscillators. All work the same in playback and in the offline export.

import { mtof, rng, clamp } from './theory.js';
import { biquad, toBuffer } from './kits.js';

const SR = 44100;

// ─── Calculated notes ─────────────────────────────────────────────────────────

/** A sum of decaying partials: [frequency ratio, level, decay seconds]. Two slightly detuned copies make it stereo. */
function modal(f, len, partials, { detune = .0004, attack = .0008, strike = null, seed = 5 } = {}) {
  const n = Math.ceil(len * SR), out = [new Float32Array(n), new Float32Array(n)];
  out.forEach((x, c) => {
    for (const [ratio, amp, dec] of partials) for (const d of detune ? [-1, 1] : [0]) {
      const fr = f * ratio * (1 + d * detune * (c ? 1.35 : 1));
      if (fr > SR * .45) continue;
      const w = 2 * Math.PI * fr / SR, r = Math.exp(-4.6 / (dec * SR)), k1 = 2 * r * Math.cos(w), k2 = r * r;
      const a = amp * (detune ? .5 : 1);
      let y1 = 0, y2 = -a * Math.sin(w) / r;   // the first sample is 0, the next a·sin(w)
      for (let i = 0; i < n; i++) { const y = i ? k1 * y1 - k2 * y2 : 0; if (i) { y2 = y1; y1 = y; } else y1 = 0; x[i] += y; }
    }
    if (strike) {
      const r = rng(seed + c), m = Math.round(strike.len * SR), s = new Float32Array(m);
      for (let i = 0; i < m; i++) s[i] = (r() * 2 - 1) * Math.exp(-i * 5 / m);
      biquad(s, 'bp', strike.freq, .8);
      for (let i = 0; i < m; i++) x[i] += s[i] * strike.level;
    }
    const a = attack * SR; for (let i = 0; i < a; i++) x[i] *= i / a;
  });
  return out;
}

function piano(p, { bright = 1, detune = .00035, dark = false } = {}) {
  const f = mtof(p), B = .00012 * 2 ** ((p - 48) / 14), len = clamp(7.5 - (p - 36) * .075, 1.4, 7), base = clamp(9 - (p - 36) * .1, .9, 9);
  const parts = [];
  for (let n = 1; n <= 26 && n * f < 11000; n++) {
    const hammer = Math.abs(Math.sin(Math.PI * n * .127)) + .08, roll = Math.exp(-n * f / (dark ? 1100 : 2600 * bright));
    const a = hammer * roll / Math.pow(n, .55), dec = base / (1 + .32 * (n - 1));
    const ratio = n * Math.sqrt(1 + B * n * n);
    parts.push([ratio, a * .62, dec * .28], [ratio, a * .38, dec]);   // strings lose their first energy quickly
  }
  return modal(f, len, parts, { detune, attack: .0015, strike: { len: .03, freq: dark ? 700 : 1500, level: dark ? .1 : .22 } });
}

/** A plucked string (Karplus-Strong): noise going round a delay line that dulls it a little each time. */
function string(p, { damp = .5, decay = 3, pick = .13, bright = .7, body = 0, sub = 0, len = 3.5, drive = 0, seed = 3 } = {}) {
  const f = mtof(p), period = SR / f, n = Math.ceil(Math.min(len, decay * 1.4) * SR);
  // Loss per round so that the note fades in "decay" seconds; the low-pass in the loop delays by "damp" samples
  const g = Math.pow(.001, 1 / (decay * f)), total = period - damp;
  let N = Math.floor(total); let fr = total - N; if (fr < .2) { fr += 1; N -= 1; }
  const C = (1 - fr) / (1 + fr), line = new Float32Array(N), r = rng(seed + p);
  let lp = 0;
  for (let i = 0; i < N; i++) { const v = r() * 2 - 1; lp += (v - lp) * bright; line[i] = lp; }
  const cut = Math.max(1, Math.round(N * pick)), ex = line.slice(); let mean = 0;
  for (let i = 0; i < N; i++) { line[i] = ex[i] - ex[(i + N - cut) % N] * .85; mean += line[i] / N; }
  for (let i = 0; i < N; i++) line[i] -= mean;
  const x = new Float32Array(n); let k = 0, last = 0, ax = 0, ay = 0;
  for (let i = 0; i < n; i++) {
    const v = line[k]; x[i] = v;
    const s = g * ((1 - damp) * v + damp * last); last = v;
    const y = C * s + ax - C * ay; ax = s; ay = y;     // all-pass for the fraction of a sample
    line[k] = y; if (++k === N) k = 0;
  }
  if (sub) for (let i = 0; i < n; i++) x[i] += Math.sin(2 * Math.PI * f * i / SR) * sub * Math.exp(-i / SR * 3 / decay) * Math.min(1, i / 200);
  if (body) { const b = biquad(x.slice(), 'bp', 210, 1.2), c = biquad(x.slice(), 'bp', 430, 1.6); for (let i = 0; i < n; i++) x[i] += (b[i] + c[i] * .7) * body; }
  if (drive) { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] / m * drive); biquad(biquad(x, 'lp', 4200), 'hp', 90); }
  return [x];
}

/** Two-operator FM: electric pianos and glassy sounds. */
function fm(p, { ratio = 1, index = 1.6, fall = .5, tine = .25, tineRatio = 14, decay = 3, len = 3.6, trem = 0 } = {}) {
  const f = mtof(p), d = decay * clamp(1.5 - (p - 48) / 60, .4, 1.6), n = Math.ceil(Math.min(len, d * 1.3) * SR), out = [new Float32Array(n), new Float32Array(n)];
  const hi = f * tineRatio < SR * .4 ? tine : 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, e = Math.exp(-t * 4.6 / d), I = index * (.25 + .75 * Math.exp(-t / fall)) * clamp(1.3 - (p - 48) / 70, .35, 1.3);
    const s = Math.sin(2 * Math.PI * f * t + I * Math.sin(2 * Math.PI * f * ratio * t)) * e + hi * Math.sin(2 * Math.PI * f * tineRatio * t) * Math.exp(-t * 14);
    const tr = trem * Math.sin(2 * Math.PI * 4.6 * t), a = Math.min(1, t / .002);
    out[0][i] = s * a * (1 + tr); out[1][i] = s * a * (1 - tr);
  }
  return out;
}

function boomBass(p, { decay = 1.8, drive = 1.6, from = 2.6 } = {}) {
  const f = mtof(p), n = Math.ceil(decay * 1.4 * SR), x = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / SR; ph += f * (1 + (from - 1) * Math.exp(-t / .018)) / SR; x[i] = Math.tanh(Math.sin(2 * Math.PI * ph) * drive) * Math.exp(-t * 4 / decay) * Math.min(1, t / .002); }
  return [x];
}

// ─── The list ─────────────────────────────────────────────────────────────────
// rec: a recorded instrument (samples.js); "hard" changes how hard it is played, "tone" its colour,
// "strum" how many seconds lie between the strings of a chord. The
// calculated sound beside it is only used when the recording cannot be loaded.
// make: a calculated note. osc: live oscillators as [shape, ratio, detune in cents, level, pan].
// amp: attack, decay, sustain, release. filter: [type, Hz, Q, sweep, sweep seconds].

export const GROUPS = ['Keys', 'Guitar & strings', 'Bass', 'Synth', 'Pads & choir', 'Winds & brass', 'Bells & mallets'];
export const INSTRUMENTS = [
  { id: 'piano', name: 'Grand piano', group: 0, gm: 0, rec: { pack: 'piano' }, make: p => piano(p), rel: .22, vel: 1 },
  { id: 'softpiano', name: 'Soft piano', group: 0, gm: 0, rec: { pack: 'piano', hard: v => v * .5, tone: [['lowpass', 3200]] }, make: p => piano(p, { dark: true, detune: .0006 }), rel: .3, vel: .8, gain: 1.05 },
  { id: 'housepiano', name: 'Bright piano', group: 0, gm: 1, rec: { pack: 'piano', hard: () => 127, tone: [['highpass', 130], ['highshelf', 2600, 6]] }, make: p => piano(p, { bright: 2.4, detune: .001 }), rel: .16, vel: .7, gain: .9 },
  { id: 'epiano', name: 'Electric piano', group: 0, gm: 4, rec: { pack: 'epiano' }, make: p => fm(p, { trem: .16 }), rel: .2, vel: .9 },
  { id: 'dxpiano', name: 'Glass piano', group: 0, gm: 5, make: p => fm(p, { ratio: 1, index: 1.1, tine: .5, tineRatio: 7, fall: 1.2 }), rel: .3, vel: .7 },
  { id: 'clav', name: 'Clavinet', group: 0, gm: 7, make: p => string(p, { damp: .18, decay: 1.6, pick: .07, bright: .95, len: 1.8 }), rel: .05, gain: .85 },
  { id: 'organ', name: 'Organ', group: 0, gm: 16, osc: [['sine', .5, 0, .3], ['sine', 1, 0, .5], ['sine', 1.5, 0, .22], ['sine', 2, 0, .3], ['sine', 4, 0, .12], ['sine', 6, 0, .06]], amp: [.006, .1, 1, .06], vibrato: [6.4, 7], gain: .5 },
  { id: 'nylon', name: 'Acoustic guitar', group: 1, gm: 24, rec: { pack: 'nylon', strum: .013 }, make: p => string(p, { damp: .42, decay: 3.4, pick: .22, bright: .5, body: .5 }), rel: .14 },
  { id: 'steel', name: 'Steel guitar', group: 1, gm: 25, rec: { pack: 'steel', strum: .015 }, make: p => string(p, { damp: .22, decay: 4, pick: .12, bright: .85, body: .25 }), rel: .14 },
  { id: 'eguitar', name: 'Electric guitar', group: 1, gm: 27, rec: { pack: 'eguitar', strum: .009 }, make: p => string(p, { damp: .3, decay: 4.5, pick: .28, bright: .6 }), rel: .1 },
  { id: 'crunch', name: 'Distorted guitar', group: 1, gm: 30, rec: { pack: 'crunch', strum: .006 }, make: p => string(p, { damp: .25, decay: 7, pick: .2, bright: .75, drive: 9, len: 5 }), rel: .08, gain: .62 },
  { id: 'harp', name: 'Harp', group: 1, gm: 46, rec: { pack: 'harp', strum: .02 }, make: p => string(p, { damp: .5, decay: 3, pick: .45, bright: .45 }), rel: .5 },
  { id: 'pizz', name: 'Plucked strings', group: 1, gm: 45, rec: { pack: 'pizz' }, make: p => string(p, { damp: .5, decay: .7, pick: .3, bright: .45, body: .8 }), rel: .15 },
  { id: 'strings', name: 'String section', group: 1, gm: 48, rec: { pack: 'strings', attack: .03, rel: .32 }, osc: [['sawtooth', 1, -9, .3, -.6], ['sawtooth', 1, 8, .3, .6], ['sawtooth', 1, 2, .25, 0], ['sawtooth', 2, 5, .07, 0]], amp: [.11, .3, .9, .35], filter: ['lowpass', 2400, .5, 0, 0], vibrato: [5.2, 6], gain: .62 },
  { id: 'violin', name: 'Violin', group: 1, gm: 40, rec: { pack: 'violin', attack: .015, rel: .14 }, osc: [['sawtooth', 1, 0, .6], ['sawtooth', 1, 5, .2]], amp: [.07, .2, .9, .15], filter: ['lowpass', 3300, 1.6, 0, 0], vibrato: [5.6, 16], gain: .55 },
  { id: 'bass', name: 'Finger bass', group: 2, gm: 33, rec: { pack: 'bass' }, make: p => string(p, { damp: .5, decay: 2.6, pick: .25, bright: .3, sub: .9 }), rel: .07, gain: 1.1 },
  { id: 'pickbass', name: 'Pick bass', group: 2, gm: 34, rec: { pack: 'pickbass' }, make: p => string(p, { damp: .3, decay: 3, pick: .1, bright: .8, sub: .7 }), rel: .06, gain: 1.05 },
  { id: 'upright', name: 'Upright bass', group: 2, gm: 32, rec: { pack: 'upright' }, make: p => string(p, { damp: .5, decay: 1.3, pick: .35, bright: .3, sub: 1.1, body: .7 }), rel: .1, gain: 1.1 },
  { id: 'boom', name: 'Boom bass', group: 2, gm: 38, make: p => boomBass(p), rel: .09, gain: 1.15 },
  { id: 'synthbass', name: 'Synth bass', group: 2, gm: 38, osc: [['sawtooth', 1, 0, .6], ['square', .5, 0, .4]], amp: [.003, .4, .55, .07], filter: ['lowpass', 320, 5, 6, .16], gain: .8 },
  { id: 'subbass', name: 'Sub bass', group: 2, gm: 39, osc: [['sine', 1, 0, 1], ['triangle', 1, 0, .25]], amp: [.008, .2, .9, .08], gain: 1.1 },
  { id: 'growl', name: 'Growl bass', group: 2, gm: 39, osc: [['sawtooth', 1, -14, .5, -.3], ['sawtooth', 1, 14, .5, .3], ['sine', .5, 0, .5]], amp: [.005, .3, .85, .08], filter: ['lowpass', 520, 4, 0, 0], wobble: [3, .7], gain: .72 },
  { id: 'sawlead', name: 'Saw lead', group: 3, gm: 81, osc: [['sawtooth', 1, -7, .5, -.25], ['sawtooth', 1, 7, .5, .25]], amp: [.004, .2, .8, .12], filter: ['lowpass', 3400, 1.4, 1.2, .25], gain: .5 },
  { id: 'supersaw', name: 'Super saw', group: 3, gm: 90, osc: [['sawtooth', 1, -22, .3, -.9], ['sawtooth', 1, -13, .3, .6], ['sawtooth', 1, -5, .3, -.3], ['sawtooth', 1, 4, .3, .3], ['sawtooth', 1, 12, .3, -.6], ['sawtooth', 1, 23, .3, .9]], amp: [.008, .3, .85, .2], filter: ['lowpass', 5200, .7, .3, .3], gain: .5 },
  { id: 'squarelead', name: 'Square lead', group: 3, gm: 80, osc: [['square', 1, 0, .5], ['square', 1, 6, .2]], amp: [.004, .15, .8, .09], filter: ['lowpass', 3600, 1, 0, 0], vibrato: [5.5, 8], gain: .46 },
  { id: 'softlead', name: 'Soft lead', group: 3, gm: 82, osc: [['triangle', 1, 0, .8], ['sine', 2, 0, .15]], amp: [.015, .2, .85, .15], vibrato: [5, 10], gain: .8 },
  { id: 'pluck', name: 'Synth pluck', group: 3, gm: 84, osc: [['sawtooth', 1, -6, .4, -.4], ['sawtooth', 1, 6, .4, .4], ['square', 2, 0, .1]], amp: [.002, .55, 0, .14], filter: ['lowpass', 900, 3, 5, .16], gain: .85 },
  { id: 'chip', name: 'Game sound', group: 3, gm: 80, osc: [['square', 1, 0, .5]], amp: [.001, .08, .6, .03], gain: .42 },
  { id: 'warmpad', name: 'Warm pad', group: 4, gm: 89, osc: [['sawtooth', 1, -11, .32, -.7], ['sawtooth', 1, 11, .32, .7], ['triangle', .5, 0, .35, 0]], amp: [.4, .8, .85, .9], filter: ['lowpass', 1100, .7, .5, 1.4], gain: .62 },
  { id: 'airpad', name: 'Air pad', group: 4, gm: 88, osc: [['triangle', 1, -6, .4, -.8], ['triangle', 2, 7, .25, .8], ['sine', 3, 0, .08, 0]], amp: [.5, 1, .9, 1.4], noise: [.05, 5200], vibrato: [.4, 7], gain: .72 },
  { id: 'choir', name: 'Choir', group: 4, gm: 52, osc: [['sawtooth', 1, -8, .4, -.5], ['sawtooth', 1, 7, .4, .5], ['sawtooth', 1, 0, .3, 0]], amp: [.16, .4, .9, .4], formant: [[620, 9, 1], [1080, 10, .6], [2700, 12, .28]], vibrato: [5, 9], gain: 2.1 },
  { id: 'flute', name: 'Flute', group: 5, gm: 73, rec: { pack: 'flute', attack: .01, rel: .1 }, osc: [['sine', 1, 0, .8], ['sine', 2, 0, .22], ['sine', 3, 0, .06]], amp: [.05, .2, .9, .1], noise: [.045, 2500], vibrato: [5, 11], gain: .85 },
  { id: 'clarinet', name: 'Clarinet', group: 5, gm: 71, rec: { pack: 'clarinet', attack: .01, rel: .09, vibrato: [4.8, 5] }, osc: [['square', 1, 0, .6]], amp: [.035, .2, .9, .08], filter: ['lowpass', 1500, 1, 0, 0], vibrato: [4.8, 4], gain: .55 },
  { id: 'sax', name: 'Saxophone', group: 5, gm: 66, rec: { pack: 'sax', attack: .005, rel: .1, vibrato: [5.2, 14] }, osc: [['sawtooth', 1, 0, .5], ['square', 1, 4, .25]], amp: [.03, .2, .85, .1], filter: ['lowpass', 1500, 2.6, .8, .12], vibrato: [5.2, 11], noise: [.02, 3000], gain: .55 },
  { id: 'brass', name: 'Brass section', group: 5, gm: 61, rec: { pack: 'brass', attack: .005, rel: .11 }, osc: [['sawtooth', 1, -6, .4, -.4], ['sawtooth', 1, 6, .4, .4], ['sawtooth', 1, 0, .3, 0]], amp: [.025, .3, .8, .1], filter: ['lowpass', 700, 1.1, 3.8, .14], gain: .6 },
  { id: 'bells', name: 'Bells', group: 6, gm: 14, rec: { pack: 'bells' }, make: p => modal(mtof(p), 4, [[.5, .3, 4], [1, .7, 3.4], [1.19, .35, 2.4], [1.56, .3, 2], [2, .6, 2.2], [2.74, .3, 1.3], [4.1, .2, .7]], { detune: .0006 }), rel: .8, gain: .85 },
  { id: 'musicbox', name: 'Music box', group: 6, gm: 10, make: p => modal(mtof(p), 2.4, [[1, 1, 2], [2.98, .22, .9], [5.9, .1, .3]], { detune: .0003, strike: { len: .008, freq: 5000, level: .15 } }), rel: .7 },
  { id: 'vibes', name: 'Vibraphone', group: 6, gm: 11, rec: { pack: 'vibes' }, make: p => modal(mtof(p), 3.2, [[1, 1, 3], [4, .2, .8], [9.9, .05, .2]], { detune: .0008 }), rel: .5 },
  { id: 'marimba', name: 'Marimba', group: 6, gm: 12, rec: { pack: 'marimba' }, make: p => modal(mtof(p), 1.2, [[1, 1, .8], [3.93, .28, .22], [9.2, .1, .07]], { detune: 0, strike: { len: .01, freq: 1200, level: .25 } }), rel: .3 },
  { id: 'kalimba', name: 'Kalimba', group: 6, gm: 108, make: p => modal(mtof(p), 1.8, [[1, 1, 1.4], [5.4, .22, .18], [6.7, .1, .12]], { detune: .0005, strike: { len: .012, freq: 2600, level: .2 } }), rel: .4 },
  { id: 'sampler', name: 'Your own sound', group: -1, gm: 0, sampler: true, rel: .08 },
];
/** Measured corrections in dB that make every instrument equally loud at the same fader position. */
const LEVEL = { piano: 3.4, softpiano: 1.5, housepiano: 7.2, epiano: -.8, dxpiano: -.6, clav: 13.7, organ: 8.6, nylon: 8.4, steel: 10.3, eguitar: 8.2, crunch: 1.5, harp: 9.3, pizz: 11.7, strings: 12.4, violin: 12.3, bass: 3.9, pickbass: 6.1, upright: 5.2, boom: -.4, synthbass: 11.3, subbass: .2, growl: 8.7, sawlead: 12.5, supersaw: 11.7, squarelead: 11.4, softlead: 6.3, pluck: 14.8, chip: 15.3, warmpad: 11.3, airpad: 11, choir: 7.3, flute: 3.7, clarinet: 8.1, sax: 12.4, brass: 11.9, bells: 5, musicbox: -1.6, vibes: -.9, kalimba: 1.1, marimba: 2.9 };
for (const i of INSTRUMENTS) i.gain = (i.gain || 1) * 10 ** ((LEVEL[i.id] || 0) / 20);

/** The same for the recordings. */
export const REC_LEVEL = { piano: 6.8, softpiano: 6.8, housepiano: 6.1, epiano: 4.1, nylon: 8.1, steel: 9.6, eguitar: 8.2, crunch: 8.2, harp: 11.3, pizz: 12.3, strings: 7.1, violin: 9, bass: 8.1, pickbass: 7.9, upright: 8.6, flute: 11, clarinet: 10.3, sax: 7.8, brass: 8, bells: 8, vibes: 8.1, marimba: 7.7 };

export const instrumentById = id => INSTRUMENTS.find(i => i.id === id) || INSTRUMENTS[0];
/** The instrument that comes closest to a General MIDI program (for imported files). */
export function instrumentForGM(g) {
  const ranges = [[1, 'piano'], [3, 'housepiano'], [4, 'epiano'], [5, 'dxpiano'], [7, 'clav'], [8, 'musicbox'], [10, 'musicbox'], [11, 'vibes'], [13, 'marimba'], [15, 'bells'], [23, 'organ'], [24, 'nylon'], [25, 'steel'], [28, 'eguitar'], [30, 'crunch'], [31, 'eguitar'],
    [32, 'upright'], [33, 'bass'], [36, 'pickbass'], [37, 'pickbass'], [38, 'synthbass'], [39, 'subbass'], [44, 'violin'], [45, 'pizz'], [46, 'harp'], [47, 'marimba'], [51, 'strings'], [54, 'choir'], [63, 'brass'], [67, 'sax'], [71, 'clarinet'], [79, 'flute'], [80, 'squarelead'], [87, 'sawlead'], [88, 'airpad'], [91, 'warmpad'], [92, 'choir'], [103, 'airpad'], [107, 'steel'], [108, 'kalimba'], [111, 'violin'], [115, 'marimba'], [127, 'airpad']];
  return ranges.find(([max]) => g <= max)?.[1] || 'piano';
}

// ─── Buffers ──────────────────────────────────────────────────────────────────

const cache = new Map();
const ZONE = 3;            // one calculated note serves its neighbours a semitone up and down
const zoneOf = p => clamp(Math.round(p / ZONE) * ZONE, 21, 108);
/** The calculated note for a pitch, with the playback rate that tunes it. */
export function noteBuffer(inst, pitch) {
  const z = zoneOf(pitch), id = `${inst.id}:${z}`;
  if (!cache.has(id)) {
    const chs = inst.make(z);
    let m = 0; for (const x of chs) for (const v of x) m = Math.max(m, Math.abs(v));
    for (const x of chs) { const n = x.length, f = Math.min(1500, n); for (let i = 0; i < n; i++) x[i] *= .5 / (m || 1); for (let i = 0; i < f; i++) x[n - 1 - i] *= i / f; }
    cache.set(id, toBuffer(chs));
  }
  return { buffer: cache.get(id), rate: 2 ** ((pitch - z) / 12) };
}
export const isReady = (inst, pitch) => !inst.make || cache.has(`${inst.id}:${zoneOf(pitch)}`);
