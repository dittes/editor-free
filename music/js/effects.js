// effects.js
// The effects of a track, the shared reverb rooms and the finishing chain on the whole mix.
// Built from Web Audio nodes only, so playback and export go through the same graph.

import { rng, clamp, db2lin } from './theory.js';
import { toBuffer } from './kits.js';

export const FX_DEFAULTS = {
  eq: { on: false, low: 0, mid: 0, high: 0, cut: 20 },
  comp: { on: false, amount: .4 },
  drive: { on: false, amount: .3 },
  lofi: { on: false, amount: .4 },
  chorus: { on: false, amount: .4 },
  delay: { on: false, time: .75, feedback: .35, mix: .25 },
  reverb: { on: false, room: 'hall', mix: .25 },
  duck: { on: false, src: null, amount: .6 },
};
export const FX_INFO = {
  eq: { name: 'Equalizer', params: [['cut', 'Low cut', 20, 600, 1, 'Hz'], ['low', 'Bass', -15, 15, .5, 'dB'], ['mid', 'Middle', -15, 15, .5, 'dB'], ['high', 'Treble', -15, 15, .5, 'dB']] },
  comp: { name: 'Compressor', params: [['amount', 'Amount', 0, 1, .01, '%']] },
  drive: { name: 'Distortion', params: [['amount', 'Amount', 0, 1, .01, '%']] },
  lofi: { name: 'Old tape', params: [['amount', 'Amount', 0, 1, .01, '%']] },
  chorus: { name: 'Chorus effect', params: [['amount', 'Amount', 0, 1, .01, '%']] },
  delay: { name: 'Echo', params: [['time', 'Time', 0, 0, 0, 'beats'], ['feedback', 'Repeats', 0, .85, .01, '%'], ['mix', 'Amount', 0, 1, .01, '%']] },
  reverb: { name: 'Reverb', params: [['room', 'Room', 0, 0, 0, 'room'], ['mix', 'Amount', 0, 1, .01, '%']] },
  duck: { name: 'Pump with the beat', params: [['src', 'Beat from', 0, 0, 0, 'track'], ['amount', 'Amount', 0, 1, .01, '%']] },
};
export const DELAY_TIMES = [[.25, '1/16'], [1 / 3, '1/8 triplet'], [.5, '1/8'], [.75, '1/8 dotted'], [1, '1/4'], [1.5, '1/4 dotted'], [2, '1/2']];
export const ROOMS = { room: { name: 'Small room', sec: .5, dark: 5200, pre: .004 }, plate: { name: 'Plate', sec: 1.5, dark: 7500, pre: .008 }, hall: { name: 'Hall', sec: 2.6, dark: 4600, pre: .02 }, space: { name: 'Endless', sec: 5.5, dark: 3600, pre: .035 } };

/** Ready-made settings for a track. "for" says which kind of track they are offered on. */
export const FX_PRESETS = [
  { id: 'none', name: 'No effects', for: 'all', fx: {} },
  { id: 'voice', name: 'Clear voice', for: 'audio', fx: { eq: { cut: 90, low: -1.5, mid: 1, high: 3 }, comp: { amount: .5 }, reverb: { room: 'plate', mix: .12 } } },
  { id: 'warmvoice', name: 'Warm voice', for: 'audio', fx: { eq: { cut: 70, low: 2, mid: 0, high: 1.5 }, comp: { amount: .6 }, drive: { amount: .06 }, reverb: { room: 'room', mix: .15 } } },
  { id: 'bigvoice', name: 'Big hall voice', for: 'audio', fx: { eq: { cut: 110, high: 3 }, comp: { amount: .5 }, delay: { time: 1, feedback: .3, mix: .14 }, reverb: { room: 'hall', mix: .34 } } },
  { id: 'rapvoice', name: 'Rap voice', for: 'audio', fx: { eq: { cut: 100, low: -2, mid: 2, high: 4 }, comp: { amount: .8 }, delay: { time: .5, feedback: .18, mix: .08 } } },
  { id: 'phone', name: 'Telephone', for: 'audio', fx: { eq: { cut: 480, low: -12, mid: 6, high: -14 }, drive: { amount: .3 }, comp: { amount: .7 } } },
  { id: 'cleanamp', name: 'Clean guitar amp', for: 'audio', fx: { eq: { cut: 80, low: 1, mid: -2, high: 3 }, chorus: { amount: .25 }, reverb: { room: 'plate', mix: .2 } } },
  { id: 'crunchamp', name: 'Rock guitar amp', for: 'audio', fx: { eq: { cut: 90, low: 2, mid: 3, high: -3 }, drive: { amount: .75 }, reverb: { room: 'room', mix: .15 } } },
  { id: 'spacekeys', name: 'Wide and spacious', for: 'inst', fx: { chorus: { amount: .4 }, delay: { time: .75, feedback: .35, mix: .18 }, reverb: { room: 'hall', mix: .35 } } },
  { id: 'dream', name: 'Dream', for: 'inst', fx: { eq: { cut: 120, high: -4 }, chorus: { amount: .6 }, delay: { time: .75, feedback: .5, mix: .28 }, reverb: { room: 'space', mix: .45 } } },
  { id: 'dusty', name: 'Dusty record', for: 'all', fx: { lofi: { amount: .6 }, comp: { amount: .4 }, reverb: { room: 'room', mix: .1 } } },
  { id: 'punch', name: 'Punchy', for: 'all', fx: { eq: { low: 2, high: 2 }, comp: { amount: .6 } } },
  { id: 'drumroom', name: 'Drums in a room', for: 'drums', fx: { comp: { amount: .4 }, reverb: { room: 'room', mix: .22 } } },
  { id: 'crushed', name: 'Crushed drums', for: 'drums', fx: { drive: { amount: .45 }, comp: { amount: .9 } } },
];

export const MASTER_DEFAULTS = { vol: 0, style: 'natural', space: 1 };   // space scales every track's echo and reverb
/** Finishing for the whole song. gain is how much louder the mix is pushed into the limiter. */
export const MASTER_STYLES = {
  off: { name: 'Off', gain: 0 },
  natural: { name: 'Natural', low: .5, mid: -.5, high: 2.5, comp: [-16, 1.8], gain: 1.5 },
  warm: { name: 'Warm', low: 2.5, mid: .5, high: -1.5, comp: [-18, 2], gain: 2 },
  bright: { name: 'Bright', low: .5, mid: -1, high: 4.5, comp: [-18, 2], gain: 2 },
  loud: { name: 'Loud', low: 1.5, mid: -.5, high: 3, comp: [-22, 3.2], gain: 5 },
};

// ─── Reverb rooms ─────────────────────────────────────────────────────────────

const irCache = new Map();
/** The echo of a room: noise that fades and gets duller, different left and right. */
function impulse(id, sr) {   // at the rate of the sound device: a convolver takes no other
  const key = `${id} ${sr}`; if (irCache.has(key)) return irCache.get(key);
  const { sec, dark, pre } = ROOMS[id], len = Math.ceil((sec * 1.15 + pre) * sr), p = Math.round(pre * sr);
  const chs = [0, 1].map(c => {
    const r = rng(id.length * 91 + c * 17 + 3), x = new Float32Array(len); let lp = 0, hp = 0;
    for (let i = p; i < len; i++) {
      const t = (i - p) / sr, a = 1 - Math.exp(-2 * Math.PI * dark * Math.exp(-1.6 * t / sec) / sr);
      lp += ((r() * 2 - 1) - lp) * a; hp += (lp - hp) * .012;
      x[i] = (lp - hp) * Math.min(1, t / .012) * Math.exp(-6.9 * t / sec);
    }
    for (let k = 0; k < 9; k++) x[p + Math.round(sr * (.003 + r() * Math.min(.06, sec * .1)))] += (r() < .5 ? -1 : 1) * .35 * (1 - k / 12);
    return x;
  });
  const b = toBuffer(chs, sr); irCache.set(key, b); return b;
}

export class Rooms {
  constructor(ctx, out) { this.ctx = ctx; this.out = out; this.nodes = {}; }
  input(id) {
    if (!this.nodes[id]) { const c = this.ctx.createConvolver(); c.buffer = impulse(id, this.ctx.sampleRate); const g = this.ctx.createGain(); g.gain.value = 1.6; c.connect(g); g.connect(this.out); this.nodes[id] = c; }
    return this.nodes[id];
  }
}

// ─── Shapes ───────────────────────────────────────────────────────────────────

const curves = new Map();
function curve(kind, amount) {
  const id = `${kind}${amount.toFixed(2)}`;
  if (!curves.has(id)) {
    const n = 2048, c = new Float32Array(n), k = kind === 'drive' ? 1 + amount * amount * 38 : 1.2 + amount * 1.6, steps = 2 ** (11 - amount * 5.5);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1, y = Math.tanh(x * k) / Math.tanh(k); c[i] = kind === 'drive' ? y : Math.round(y * steps) / steps; }
    curves.set(id, c);
  }
  return curves.get(id);
}
/** Low-pass frequency for a filter position from 0 (closed) to 1 (open). */
export const filterHz = v => 120 * (20000 / 120) ** clamp(v, 0, 1);

// ─── A track's channel ────────────────────────────────────────────────────────

export class Strip {
  constructor(ctx, out, rooms, meter = false) {
    this.ctx = ctx; this.out = out; this.rooms = rooms; this.sig = null; this.fx = [];
    const g = () => ctx.createGain();
    this.in = g(); this.auto = g(); this.fader = g(); this.duck = g(); this.post = g();
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = .9; this.filter.frequency.value = 20000;
    this.pan = ctx.createStereoPanner();
    this.fader.connect(this.auto); this.auto.connect(this.duck); this.duck.connect(this.pan); this.pan.connect(this.post); this.post.connect(out);
    if (meter) { this.meter = ctx.createAnalyser(); this.meter.fftSize = 512; this.post.connect(this.meter); }
  }

  /** Brings the nodes in line with the track. Rebuilds the chain only when an effect was switched on or off. */
  update(tr, spb, audible, when, space = 1) {
    const { fx } = tr, ctx = this.ctx, now = when ?? ctx.currentTime;
    const useFilter = tr.auto.filter.length > 0;
    const sig = ['eq', 'comp', 'drive', 'lofi', 'chorus', 'delay', 'reverb'].map(k => +fx[k].on).join('') + useFilter + (fx.reverb.on ? fx.reverb.room : '');
    if (sig !== this.sig) this.build(fx, useFilter, sig);
    const set = (param, v) => (when === undefined ? param.setTargetAtTime(v, now, .012) : param.setValueAtTime(v, now));
    const n = this.n;
    set(this.fader.gain, audible ? db2lin(tr.vol) : 0);
    if (!tr.auto.pan.length) set(this.pan.pan, tr.pan);
    if (n.cut) { set(n.cut.frequency, fx.eq.cut); set(n.low.gain, fx.eq.low); set(n.mid.gain, fx.eq.mid); set(n.high.gain, fx.eq.high); }
    if (n.comp) { const a = fx.comp.amount; set(n.comp.threshold, -8 - a * 26); set(n.comp.ratio, 1.5 + a * 6.5); set(n.compGain.gain, db2lin(-a * 3.5)); }
    if (n.drive) { const a = fx.drive.amount; if (n.driveA !== a) { n.drive.curve = curve('drive', a); n.driveA = a; } set(n.driveGain.gain, 1 - a * .55); }
    if (n.lofi) { const a = fx.lofi.amount; if (n.lofiA !== a) { n.lofi.curve = curve('lofi', a); n.lofiA = a; } set(n.lofiLp.frequency, 15000 * (2600 / 15000) ** a); set(n.wowGain.gain, a * .0011); }
    if (n.wet) { const a = fx.chorus.amount; set(n.wet.gain, a * .85); set(n.dry.gain, 1 - a * .3); for (const l of n.lfo) set(l.gain, .0012 + a * .0032); }
    if (n.delay) { const d = fx.delay; for (const x of n.delay) set(x.delayTime, Math.min(3.9, d.time * spb)); set(n.fb.gain, d.feedback); set(n.delaySend.gain, d.mix * space); }
    if (n.revSend) set(n.revSend.gain, fx.reverb.mix * 1.2 * space);
    if (!fx.duck.on && !this.ducked) set(this.duck.gain, 1);
  }

  build(fx, useFilter, sig) {
    const ctx = this.ctx, n = this.n = {}, g = v => { const x = ctx.createGain(); if (v !== undefined) x.gain.value = v; return x; };
    this.in.disconnect(); this.filter.disconnect(); for (const x of this.fx) { x.disconnect(); x.stop?.(); } this.fx = []; this.sig = sig;
    const own = x => { this.fx.push(x); return x; };
    let last = this.in; const add = x => { last.connect(x); last = x; return own(x); };
    const filter = (type, f, q = .707) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const osc = (f, target) => { const o = own(ctx.createOscillator()); o.frequency.value = f; const a = own(g(0)); o.connect(a); a.connect(target); o.start(); return a; };
    if (fx.eq.on) { n.cut = add(filter('highpass', fx.eq.cut)); n.low = add(filter('lowshelf', 160)); n.mid = add(filter('peaking', 1200, .8)); n.high = add(filter('highshelf', 5200)); }
    if (fx.comp.on) { n.comp = add(ctx.createDynamicsCompressor()); n.comp.attack.value = .008; n.comp.release.value = .18; n.comp.knee.value = 10; n.compGain = add(g()); }
    if (fx.drive.on) { n.drive = add(ctx.createWaveShaper()); n.drive.oversample = '2x'; n.driveGain = add(g()); }
    if (fx.lofi.on) { n.lofi = add(ctx.createWaveShaper()); n.lofiLp = add(filter('lowpass', 8000)); add(filter('highpass', 70)); const d = add(ctx.createDelay(.1)); d.delayTime.value = .006; n.wowGain = osc(.7, d.delayTime); }
    if (fx.chorus.on) {
      const inp = last, sum = own(g()); n.dry = own(g()); inp.connect(n.dry); n.dry.connect(sum); n.wet = own(g(0)); n.lfo = [];
      [[.55, -.8, .014], [.83, .8, .019]].forEach(([f, p, t]) => { const d = own(ctx.createDelay(.1)), pn = own(ctx.createStereoPanner()); d.delayTime.value = t; pn.pan.value = p; inp.connect(d); d.connect(pn); pn.connect(n.wet); n.lfo.push(osc(f, d.delayTime)); });
      n.wet.connect(sum); last = sum;
    }
    if (useFilter) { last.connect(this.filter); last = this.filter; }
    last.connect(this.fader);
    if (fx.delay.on) {
      // Ping-pong: the echo swaps sides with each repeat
      const [a, b] = n.delay = [own(ctx.createDelay(4)), own(ctx.createDelay(4))], tone = own(filter('lowpass', 4800)), l = own(ctx.createStereoPanner()), r = own(ctx.createStereoPanner());
      n.delaySend = own(g(0)); n.fb = own(g(0)); l.pan.value = -.65; r.pan.value = .65;
      this.duck.connect(n.delaySend); n.delaySend.connect(tone); tone.connect(a); a.connect(l); a.connect(n.fb); n.fb.connect(b); b.connect(r);
      const back = own(g(fx.delay.feedback)); n.fb2 = back; b.connect(back); back.connect(a); l.connect(this.post); r.connect(this.post);
    }
    if (fx.reverb.on) { n.revSend = own(g(0)); this.pan.connect(n.revSend); n.revSend.connect(this.rooms.input(fx.reverb.room)); }
  }

  dispose() { for (const x of [...this.fx, this.in, this.filter, this.fader, this.auto, this.duck, this.pan, this.post]) { try { x.stop?.(); } catch { /* not started */ } x.disconnect(); } }
}

// ─── The whole mix ────────────────────────────────────────────────────────────

export class Master {
  constructor(ctx, dest) {
    this.ctx = ctx; this.in = ctx.createGain(); this.out = ctx.createGain(); this.out.connect(dest); this.style = null; this.nodes = [];
  }
  update(m) {
    if (this.style !== m.style) this.build(MASTER_STYLES[m.style] || MASTER_STYLES.natural, m.style);
    this.in.gain.setTargetAtTime(db2lin(m.vol) * .8, this.ctx.currentTime, .012);
  }
  build(s, id) {
    const ctx = this.ctx; this.style = id; this.in.disconnect(); for (const x of this.nodes) x.disconnect(); this.nodes = [];
    this.in.gain.cancelScheduledValues(0); this.in.gain.value = .8;
    let last = this.in; const add = x => { last.connect(x); last = x; this.nodes.push(x); return x; };
    const eq = (type, f, gain) => { if (!gain) return; const x = add(ctx.createBiquadFilter()); x.type = type; x.frequency.value = f; x.gain.value = gain; x.Q.value = .7; };
    eq('lowshelf', 110, s.low); eq('peaking', 900, s.mid); eq('highshelf', 4500, s.high);
    if (s.comp) { const c = add(ctx.createDynamicsCompressor()); c.threshold.value = s.comp[0]; c.ratio.value = s.comp[1]; c.knee.value = 14; c.attack.value = .02; c.release.value = .22; }
    const push = add(ctx.createGain()); push.gain.value = db2lin(s.gain);
    // The limiter: the browser's compressor adds its own make-up gain, taken off again behind it
    const l = add(ctx.createDynamicsCompressor()); l.threshold.value = -4; l.knee.value = 0; l.ratio.value = 20; l.attack.value = .001; l.release.value = .09;
    const trim = add(ctx.createGain()); trim.gain.value = db2lin(-2.6);
    last.connect(this.out);
  }
}
