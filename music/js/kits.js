// kits.js
// Drum kits. The acoustic kits are recordings (samples.js); the electronic kits, and every kit whose
// recording cannot be loaded, are calculated here: every sound is built from tones and
// filtered noise once, kept as an AudioBuffer and then simply played back.
// Keys are General MIDI drum notes, so drum tracks export to MIDI unchanged.

import { rng } from './theory.js';

const SR = 44100;
export const PADS = [
  { key: 36, name: 'Kick', type: 'kick' }, { key: 38, name: 'Snare', type: 'snare' }, { key: 39, name: 'Clap', type: 'clap' },
  { key: 37, name: 'Rim', type: 'rim' }, { key: 42, name: 'Closed hi-hat', type: 'hat' }, { key: 46, name: 'Open hi-hat', type: 'openhat' },
  { key: 70, name: 'Shaker', type: 'shaker' }, { key: 45, name: 'Low tom', type: 'tom' }, { key: 47, name: 'Mid tom', type: 'tom' },
  { key: 50, name: 'High tom', type: 'tom' }, { key: 63, name: 'Conga', type: 'conga' }, { key: 56, name: 'Cowbell', type: 'cowbell' },
  { key: 51, name: 'Ride', type: 'ride' }, { key: 49, name: 'Crash', type: 'crash' },
];
export const padFor = key => PADS.find(p => p.key === key);
/** The pad that comes closest to any General MIDI drum note (for imported files). */
export function nearestPad(k) {
  if (padFor(k)) return k;
  const map = { 35: 36, 40: 38, 44: 42, 41: 45, 43: 45, 48: 50, 57: 49, 52: 49, 55: 49, 59: 51, 53: 51, 54: 70, 69: 70, 82: 70, 28: 39, 31: 37,
    60: 63, 61: 63, 62: 63, 64: 63, 65: 63, 66: 63, 75: 37, 76: 37, 77: 37, 80: 51, 81: 51 };
  return map[k] || 70;
}

export const KITS = [
  { id: 'studio', pack: 'kit-studio', name: 'Studio kit', desc: 'Natural and warm', kick: { f: 52, from: 150, drop: .035, decay: .32, click: .5, drive: 1.2 }, snare: { f: 190, tone: .55, decay: .19, hp: 1100, lp: 9500, snap: .8 }, hat: { decay: .045, open: .38, tone: .25, hp: 7200 }, tom: .5, clap: .16, crash: 1.7 },
  { id: 'rock', pack: 'kit-rock', name: 'Rock kit', desc: 'Big room, hard hits', kick: { f: 58, from: 210, drop: .025, decay: .28, click: .95, drive: 2.2 }, snare: { f: 205, tone: .8, decay: .26, hp: 700, lp: 11000, snap: 1.1, room: .5 }, hat: { decay: .06, open: .5, tone: .45, hp: 6000 }, tom: .62, clap: .2, crash: 2.2, room: .35 },
  { id: 'boom', extras: true, name: 'Boom kit', desc: 'Deep and long, for trap and hip-hop', kick: { f: 44, from: 130, drop: .06, decay: .85, click: .25, drive: 1.8 }, snare: { f: 180, tone: .5, decay: .15, hp: 1500, lp: 12000, snap: 1 }, hat: { decay: .035, open: .3, tone: .95, hp: 8200 }, tom: .7, clap: .2, crash: 1.4, electric: true },
  { id: 'club', extras: true, name: 'Club kit', desc: 'Punchy, for house and techno', kick: { f: 48, from: 260, drop: .03, decay: .36, click: .7, drive: 2.6 }, snare: { f: 200, tone: .45, decay: .17, hp: 1000, lp: 12000, snap: 1.1 }, hat: { decay: .05, open: .26, tone: .7, hp: 7000 }, tom: .4, clap: .22, crash: 1.5, electric: true },
  { id: 'lofi', pack: 'kit-lofi', name: 'Lo-fi kit', desc: 'Dusty and soft', kick: { f: 55, from: 120, drop: .03, decay: .24, click: .2, drive: 2 }, snare: { f: 170, tone: .6, decay: .14, hp: 500, lp: 4200, snap: .6 }, hat: { decay: .04, open: .22, tone: .2, hp: 4500, lp: 8000 }, tom: .4, clap: .14, crash: 1, crush: 48 },
  { id: 'electro', extras: true, name: 'Electro kit', desc: 'Synthetic, 1980s', kick: { f: 50, from: 330, drop: .04, decay: .3, click: .35, drive: 1.6 }, snare: { f: 230, tone: .7, decay: .3, hp: 900, lp: 9000, snap: .9, gate: .2, room: .7 }, hat: { decay: .04, open: .3, tone: 1, hp: 6500 }, tom: .55, clap: .2, crash: 1.6, electric: true },
  { id: 'brush', pack: 'kit-brush', name: 'Jazz kit', desc: 'Quiet, with brushes', kick: { f: 60, from: 105, drop: .03, decay: .26, click: .12, drive: 1 }, snare: { f: 200, tone: .18, decay: .22, hp: 1400, lp: 7000, snap: .35, soft: .02 }, hat: { decay: .05, open: .4, tone: .35, hp: 6800 }, tom: .5, clap: .12, crash: 1.9 },
];
/** Drums that the electronic kits take from real recordings. */
export const EXTRA_PADS = [39, 70, 63, 56, 51, 49];
export const kitById = id => KITS.find(k => k.id === id) || KITS[0];

// ─── Building blocks ──────────────────────────────────────────────────────────

const zeros = sec => new Float32Array(Math.ceil(sec * SR));
/** A biquad filter over an array (Audio EQ Cookbook). */
export function biquad(x, type, freq, q = .707) {
  const w = 2 * Math.PI * Math.min(freq, SR * .48) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -(1 + c); b0 = b2 = -b1 / 2; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c / a0, a2 = (1 - al) / a0;
  b0 /= a0; b1 /= a0; b2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
function noise(sec, seed) { const r = rng(seed), x = zeros(sec); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; return x; }
const decay = (x, d, attack = .0005) => { for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / attack) * Math.exp(-t * 4.6 / d); } return x; };
/** A tone gliding from one pitch to another. */
function sweep(sec, from, to, drop, dec, { shape = 'sine', attack = .001 } = {}) {
  const x = zeros(sec); let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR; ph += (to + (from - to) * Math.exp(-t / drop)) / SR;
    const s = Math.sin(2 * Math.PI * ph);
    x[i] = (shape === 'tri' ? Math.asin(s) * 2 / Math.PI : s) * Math.min(1, t / attack) * Math.exp(-t * 4.6 / dec);
  }
  return x;
}
/** Six detuned square waves: the metallic part of hi-hats and cymbals. */
function metal(sec, base = 1) {
  const x = zeros(sec);
  // Built from the overtones that can be heard; plain square waves would add false tones
  for (const f0 of [205.3, 369.6, 304.4, 522.7, 540, 800]) for (let k = 1, f = f0 * base * 1.9; k * f < 20000; k += 2) {
    const c = 2 * Math.cos(2 * Math.PI * k * f / SR), a = .17 * 4 / Math.PI / k; let y1 = -a * Math.sin(2 * Math.PI * k * f / SR), y = 0;
    for (let i = 0; i < x.length; i++) { x[i] += y; const n = c * y - y1; y1 = y; y = n; }
  }
  return x;
}
const mix = (len, ...parts) => { const out = zeros(len); for (const [x, g, at = 0] of parts) { const o = Math.round(at * SR); for (let i = 0; i < x.length && i + o < out.length; i++) out[i + o] += x[i] * g; } return out; };
const drive = (x, k) => { if (k > 1) for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) / Math.tanh(k); return x; };
function level(chs, peak) {
  let m = 0; for (const x of chs) for (const v of x) m = Math.max(m, Math.abs(v));
  for (const x of chs) { const n = x.length, f = Math.min(200, n); for (let i = 0; i < n; i++) x[i] *= peak / (m || 1); for (let i = 0; i < f; i++) x[n - 1 - i] *= i / f; }
  return chs;
}
/** A short stereo room, added to a mono sound. */
function room(x, amount, sec, seed) {
  const len = x.length / SR + sec, out = [mix(len, [x, 1]), mix(len, [x, 1])];
  out.forEach((o, c) => {
    const r = rng(seed + c * 77);
    for (let k = 0; k < 34; k++) {
      const at = .004 + sec * r() * .9, g = amount * .32 * Math.exp(-3.4 * at / sec) * (r() < .5 ? -1 : 1), d = Math.round(at * SR);
      for (let i = 0; i < x.length && i + d < o.length; i++) o[i + d] += x[i] * g;
    }
  });
  return out;
}

// ─── The sounds ───────────────────────────────────────────────────────────────

function render(kit, key) {
  const type = padFor(key).type, H = kit.hat, seed = key * 31 + kit.id.length * 7 + 1;
  let x, peak = .8, out = null;
  if (type === 'kick') {
    const k = kit.kick, len = k.decay * 1.5;
    x = mix(len, [sweep(len, k.from, k.f, k.drop, k.decay), 1], [biquad(decay(noise(.02, seed), .012), 'lp', 5200), k.click * .8], [decay(sweep(.02, 1800, 300, .004, .012), .012), k.click * .4]);
    drive(x, k.drive); peak = .92;
  } else if (type === 'snare') {
    const s = kit.snare, len = s.decay * 1.8 + .05, at = s.soft || .0005;
    const n = biquad(biquad(decay(noise(len, seed), s.decay, at), 'hp', s.hp), 'lp', s.lp);
    x = mix(len, [sweep(.18, s.f * 1.7, s.f, .012, .12, { shape: 'tri' }), s.tone], [sweep(.12, s.f * 2.6, s.f * 1.78, .01, .07), s.tone * .4], [n, .75], [biquad(decay(noise(.012, seed + 3), .008, at), 'hp', 2500), s.snap * .6]);
    if (kit.electric) drive(x, 1.6);
    if (s.room) out = room(x, s.room, .28, seed);
    if (s.gate && out) for (const o of out) for (let i = Math.round(s.gate * SR); i < o.length; i++) o[i] *= Math.exp(-(i / SR - s.gate) * 60);
    peak = .78;
  } else if (type === 'clap') {
    const body = decay(noise(kit.clap * 2, seed), kit.clap), hit = decay(noise(.02, seed + 1), .009);
    x = biquad(mix(kit.clap * 2 + .04, [hit, .8], [hit, .7, .011], [hit, .75, .021], [body, .8, .031]), 'bp', 1350, .9);
    biquad(x, 'hp', 600); out = room(x, .5, .12, seed); peak = .72;
  } else if (type === 'rim') {
    x = mix(.09, [sweep(.09, 1900, 1650, .004, .03, { shape: 'tri' }), .8], [sweep(.05, 520, 470, .004, .025), .7], [biquad(decay(noise(.02, seed), .008), 'bp', 3500, 1), .7]); peak = .6;
  } else if (type === 'hat' || type === 'openhat') {
    const d = type === 'hat' ? H.decay * 1.6 : H.open, len = d * 1.35 + .02;
    x = mix(len, [metal(len, 1.25), H.tone * 1.3], [noise(len, seed), 1 - H.tone * .6]);
    biquad(biquad(x, 'hp', H.hp), 'hp', H.hp * .8); if (H.lp) biquad(x, 'lp', H.lp);
    decay(x, d, .0008); peak = type === 'hat' ? .42 : .4;
  } else if (type === 'shaker') {
    x = biquad(biquad(decay(noise(.13, seed), .085, .014), 'bp', 6800, .8), 'hp', 3500); peak = .36;
  } else if (type === 'tom') {
    const f = { 45: 88, 47: 122, 50: 168 }[key], d = kit.tom;
    x = mix(d * 1.4, [sweep(d * 1.4, f * (kit.electric ? 2.4 : 1.55), f, kit.electric ? .07 : .035, d), 1], [biquad(decay(noise(.05, seed), .03), 'lp', 2600), .35]);
    drive(x, 1.4); peak = .75;
  } else if (type === 'conga') {
    x = mix(.3, [sweep(.3, 380, 330, .01, .2), 1], [sweep(.08, 800, 730, .01, .05), .3], [biquad(decay(noise(.02, seed), .01), 'bp', 2200, 1), .5]); peak = .6;
  } else if (type === 'cowbell') {
    x = zeros(.36); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = ((t * 562) % 1 < .5 ? 1 : -1) + ((t * 845) % 1 < .5 ? 1 : -1); }
    biquad(decay(x, .24), 'bp', 1900, .9); peak = .45;
  } else if (type === 'ride') {
    x = mix(1.5, [biquad(decay(metal(1.5, 1.7), 1.1), 'hp', 5200), .8], [biquad(decay(noise(1.5, seed), .8), 'hp', 8000), .25], [decay(sweep(.8, 3150, 3150, 1, .6), .6), .12], [decay(sweep(.5, 5230, 5230, 1, .35), .35), .08]); peak = .38;
  } else { // crash
    const len = kit.crash * 1.2;
    out = [0, 1].map(c => biquad(decay(mix(len, [metal(len, 2.1 + c * .07), .6], [noise(len, seed + c), 1]), kit.crash, .002), 'hp', 3600)); peak = .5;
  }
  if (!out && kit.room && ['kick', 'tom', 'rim'].includes(type)) out = room(x, kit.room, .25, seed);
  out ||= [x];
  if (kit.crush) for (const o of out) { for (let i = 0; i < o.length; i++) o[i] = Math.round(o[i] * kit.crush) / kit.crush; biquad(o, 'lp', 7500); }
  return level(out, peak);
}

export function toBuffer(chs, rate = SR) {
  const b = new AudioBuffer({ length: chs[0].length, numberOfChannels: chs.length, sampleRate: rate });
  chs.forEach((x, c) => b.copyToChannel(x, c));
  return b;
}
const cache = new Map();
export function drumBuffer(kitId, key) {
  const id = `${kitId}:${key}`;
  if (!cache.has(id)) cache.set(id, toBuffer(render(kitById(kitId), key)));
  return cache.get(id);
}
