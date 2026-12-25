// engine.js
// Turns the song into sound. The same scheduling feeds the speakers (Player) and the
// export (renderSong), so an export sounds like playback.

import { emit } from './store.js';
import { audioContext } from './lib.js';
import { mtof, clamp, db2lin } from './theory.js';
import { drumBuffer, nearestPad, kitById, EXTRA_PADS } from './kits.js';
import { instrumentById, noteBuffer, isReady, REC_LEVEL } from './instruments.js';
import { loadPack, loadedPack, pickNote, pickHit, soundOf, unpackAll } from './samples.js';
import { Strip, Rooms, Master, filterHz } from './effects.js';
import { processed } from './process.js';
import { LANES } from './doc.js';

const LOOKAHEAD = .18, TICK = 30;

// ─── Notes ────────────────────────────────────────────────────────────────────

const noiseBufs = new WeakMap();
function noiseBuffer(ctx) {
  if (!noiseBufs.has(ctx)) { const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0); let s = 22222; for (let i = 0; i < d.length; i++) { s = (s * 196314165 + 907633515) >>> 0; d[i] = s / 2147483648 - 1; } noiseBufs.set(ctx, b); }
  return noiseBufs.get(ctx);
}
const velGain = v => (clamp(v, 1, 127) / 100) ** 1.5;

/** The recording an instrument plays a note with: { of, zone, layered, sound }, or null if there is none or it is not loaded. */
function recording(inst, tr, p, v) {
  const of = inst.rec; if (!of) return null;
  const pitch = clamp(p + (tr.sound?.octave || 0) * 12, 0, 127), zone = pickNote(of.pack, pitch, of.hard ? of.hard(v) : v), sound = zone && soundOf(zone);
  return sound ? { of, zone, sound, layered: loadedPack(of.pack).some(z => z.p === zone.p && z !== zone) } : null;
}

/**
 * Starts one note of an instrument track. With dur the note ends by itself, without it the
 * note sounds until release(time). kill(time) stops it at once.
 */
export function playNote(ctx, dest, tr, { p, v = 100, when = ctx.currentTime, dur = null, song = null }) {
  const inst = instrumentById(tr.inst), rec = recording(inst, tr, p, v), snd = tr.sound || {}, pitch = clamp(p + (snd.octave || 0) * 12, 0, 127), tone = snd.tone || 0;
  const out = ctx.createGain(); out.gain.value = 0; out.connect(dest);
  const srcs = [], level = velGain(v) * (rec ? rec.sound.gain * db2lin(REC_LEVEL[inst.id] || 0) : inst.gain || 1), rel = (rec?.of.rel ?? (inst.osc ? inst.amp[3] : inst.rel)) + (snd.release || 0) * 2.5, att = (snd.attack || 0) * 1.2;
  let head = out, natural = Infinity, amp;
  const chain = node => { node.connect(head); head = node; return node; };
  const filter = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = clamp(f, 30, ctx.sampleRate * .45); b.Q.value = q; return b; };

  if (rec) {
    const { of, zone, layered, sound } = rec, rate = 2 ** ((pitch - zone.p) / 12);
    // One recording for all strengths: softer notes are made duller. The tone control works on all.
    const open = 700 * (18000 / 700) ** clamp(1 - (layered ? 0 : .45 * (1 - v / 127)) + tone * .5, 0, 1); if (open < 17000) chain(filter('lowpass', open, .5)); else if (tone > 0) chain(filter('highshelf', 3000, .7)).gain.value = tone * 9;
    for (const [type, f, db] of of.tone || []) { const b = chain(filter(type, f, .6)); if (db) b.gain.value = db; }
    const s = ctx.createBufferSource(); s.buffer = sound.buffer; s.playbackRate.value = rate; s.connect(head);
    if (sound.loop) { s.loop = true; [s.loopStart, s.loopEnd] = sound.loop; } else natural = (sound.buffer.duration - sound.start) / rate;
    s.start(when, sound.start); srcs.push(s); amp = [Math.max(.0015, (of.attack || 0) + att), 1, 1, rel];
    if (of.vibrato) { const o = ctx.createOscillator(), a = ctx.createGain(); o.frequency.value = of.vibrato[0]; a.gain.setValueAtTime(0, when + .25); a.gain.linearRampToValueAtTime(rate * of.vibrato[1] * .000578, when + .7); o.connect(a); a.connect(s.playbackRate); o.start(when); srcs.push(o); }
  } else if (inst.sampler || inst.make) {
    let buffer, rate;
    if (inst.sampler) {
      const s = tr.sample && song?.sources.get(tr.sample.sourceId); if (!s) { out.disconnect(); return null; }
      buffer = s.buffer; rate = tr.sample.pitched === false ? 1 : 2 ** ((pitch - tr.sample.root) / 12);
    } else ({ buffer, rate } = noteBuffer(inst, pitch));
    // Softer notes are duller, like on the real instrument
    const soft = inst.vel || .5, open = 700 * (18000 / 700) ** clamp(1 - soft * .62 * (1 - v / 127) + tone * .5, 0, 1);
    if (open < 17000) chain(filter('lowpass', open, .5));
    const s = ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(head); s.start(when, inst.sampler ? tr.sample.start || 0 : 0); srcs.push(s);
    natural = buffer.duration / rate; amp = [Math.max(.0008, att), 1, 1, rel];
    if (inst.sampler && tr.sample.pitched === false) dur = Math.max(dur || 0, natural);
  } else {
    const f = mtof(pitch); amp = [inst.amp[0] + att, inst.amp[1], inst.amp[2], rel];
    if (inst.formant) { const sum = ctx.createGain(), inp = ctx.createGain(); for (const [hz, q, g] of inst.formant) { const b = filter('bandpass', hz * (1 + (pitch - 60) * .004), q * .5), a = ctx.createGain(); a.gain.value = g; inp.connect(b); b.connect(a); a.connect(sum); } sum.connect(head); head = inp; }
    if (inst.filter || tone < 0) {
      const [type, hz, q, sweep, sec] = inst.filter || ['lowpass', 9000, .5, 0, 0], b = chain(filter(type, hz, q)), lo = clamp(hz * 2 ** (tone * 2.6) * Math.max(1, f / 300) * (.65 + .5 * v / 127), 60, 18000);
      b.frequency.value = lo;
      if (sweep) { b.frequency.setValueAtTime(Math.min(18000, lo * (1 + sweep)), when); b.frequency.setTargetAtTime(lo, when + .002, Math.max(.01, sec / 2)); }
      if (inst.wobble) { const o = ctx.createOscillator(), a = ctx.createGain(); o.frequency.value = song ? 2 / song.spb : inst.wobble[0]; a.gain.value = lo * inst.wobble[1]; o.connect(a); a.connect(b.frequency); srcs.push(o); }
    }
    let vib = null;
    if (inst.vibrato) { const o = ctx.createOscillator(); vib = ctx.createGain(); o.frequency.value = inst.vibrato[0]; vib.gain.setValueAtTime(0, when + .12); vib.gain.linearRampToValueAtTime(inst.vibrato[1], when + .5); o.connect(vib); srcs.push(o); }
    for (const [type, ratio, cents, g, pan] of inst.osc) {
      if (f * ratio > ctx.sampleRate * .45) continue;
      const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; o.frequency.value = f * ratio; o.detune.value = cents; a.gain.value = g; vib?.connect(o.detune); o.connect(a);
      if (pan) { const pn = ctx.createStereoPanner(); pn.pan.value = pan; a.connect(pn); pn.connect(head); } else a.connect(head);
      srcs.push(o);
    }
    if (inst.noise) { const s = ctx.createBufferSource(), a = ctx.createGain(), b = filter('bandpass', inst.noise[1], .6); s.buffer = noiseBuffer(ctx); s.loop = true; a.gain.value = inst.noise[0] * 4; s.connect(b); b.connect(a); a.connect(head); srcs.push(s); }
    for (const s of srcs) s.start(when);
    if (inst.amp[2] === 0) natural = inst.amp[1] * 1.6;
  }

  // Envelope: up in "a", down to "s" over "d", away in "r"
  const [a, d, s, r] = amp, peak = level * (rec || inst.make || inst.sampler ? 1 : .32), g = out.gain;
  const at = t => (t <= when ? 0 : t < when + a ? peak * (t - when) / a : peak * (s + (1 - s) * Math.exp(-(t - when - a) * 3 / d)));
  g.setValueAtTime(0, when); g.linearRampToValueAtTime(peak, when + a);
  if (s < 1) g.setTargetAtTime(peak * s, when + a, d / 3);
  const stop = t => { for (const x of srcs) { try { x.stop(t); } catch { /* already over */ } } };
  (rec ? srcs[0] : srcs.find(x => x instanceof OscillatorNode) || srcs[0]).onended = () => out.disconnect();
  const release = t => { t = Math.max(t, when + Math.min(a, .01)); g.cancelScheduledValues(t); g.setValueAtTime(at(t), t); g.setTargetAtTime(0, t, Math.max(.004, r / 4)); const e = Math.min(t + r * 2 + .05, when + natural + .05); stop(e); return e; };
  const kill = t => { g.cancelScheduledValues(t); g.setTargetAtTime(0, t, .006); stop(Math.max(t, when) + .05); };
  const voice = { release, kill, end: Infinity };
  if (dur != null) voice.end = release(when + Math.max(.02, dur));
  return voice;
}

/** Measured corrections in dB that make the kits equally loud. */
const KIT_LEVEL = { studio: 4, rock: 1, boom: -.7, club: .4, lofi: 3, electro: -1.5, brush: 4.3 };
/** The balance of the recorded drums inside a kit, and of the recorded kits among each other, in dB. */
const PAD_LEVEL = { 36: 16, 38: 10, 39: 7, 37: 5, 42: 6, 46: 8, 70: 6, 45: 12, 47: 12, 50: 12, 63: 9, 56: 3, 51: 7, 49: 11 }, REC_KIT_LEVEL = { studio: 0.5, rock: -0.3, lofi: -1, brush: 1.9, boom: -1, club: -1, electro: -3 };
let liveTurn = 0;
/** The recorded hit for a drum, or null for calculated drums. */
function drumHit(tr, key, v, turn) { const kit = kitById(tr.kit), id = kit.pack || (kit.extras && EXTRA_PADS.includes(key) ? 'kit-extras' : null); return id && pickHit(id, key, v, turn); }
export function playDrum(ctx, dest, tr, { p, v = 100, when = ctx.currentTime, dur = null, song = null, turn = liveTurn++ }) {
  const key = nearestPad(p), own = tr.pads?.[key], src = own && song?.sources.get(own.sourceId);
  const hit = !src && drumHit(tr, key, v, turn), rec = hit && soundOf(hit), s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = src ? src.buffer : rec ? rec.buffer : drumBuffer(tr.kit, key);
  if (own?.tune) s.playbackRate.value = 2 ** (own.tune / 12);
  g.gain.value = velGain(v) * .9 * (rec ? rec.gain : 1) * db2lin(src ? own.gain || 0 : rec ? (PAD_LEVEL[key] || 0) + (REC_KIT_LEVEL[tr.kit] || 0) : KIT_LEVEL[tr.kit] || 0); s.connect(g); g.connect(dest); s.start(when, rec ? rec.start : 0);
  s.onended = () => g.disconnect();
  if (dur) { g.gain.setValueAtTime(g.gain.value, when + dur); g.gain.setTargetAtTime(0, when + dur, .012); s.stop(when + dur + .1); }
  const kill = t => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .006); try { s.stop(Math.max(t, when) + .05); } catch { /* over */ } };
  return { release() {}, kill, end: when + (dur ? dur + .1 : s.buffer.duration) };
}
export const playFor = (ctx, dest, tr, o) => (tr.kind === 'drums' ? playDrum : playNote)(ctx, dest, tr, o);

export function click(ctx, dest, when, accent) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = accent ? 1650 : 1100;
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(accent ? .4 : .25, when + .001); g.gain.setTargetAtTime(0, when + .003, .012);
  o.connect(g); g.connect(dest); o.start(when); o.stop(when + .1); o.onended = () => g.disconnect();
}

// ─── From clips to events ─────────────────────────────────────────────────────

/** Swing delays every second sixteenth note. */
export function swingBeat(b, amount) {
  if (!amount) return b;
  const cell = Math.floor(b * 2 + 1e-9) / 2, x = (b - cell) * 2, mid = .5 + amount / 100 * .17;   // 100 % = triplet feel
  return cell + (x < .5 ? x * 2 * mid : mid + (x - .5) * 2 * (1 - mid)) / 2;
}

/** The notes of a clip as they sound, repeats included: { b: beat in the song, d: beats, p, v, n: the note }.
 *  A held note that began before the clip's edge (after a cut or trim) sounds from the edge on; drum hits don't. */
export function clipNotes(c, drums = false) {
  const out = [], reps = c.loop ? Math.ceil((c.off + c.len) / c.size) : 1;
  for (let k = 0; k < reps; k++) for (const x of c.notes) {
    if (x.b >= c.size && c.loop) continue;
    let at = x.b + k * c.size - c.off, d = x.d; if (at < -1e-6 && !drums) { d += at; at = 0; if (d < .06) continue; }
    if (at < -1e-6 || at >= c.len - 1e-6) continue;
    out.push({ b: c.start + at, d: Math.min(d, c.len - at), p: x.p, v: x.v, n: x });
  }
  return out;
}

export function audible(song, tr) { return !tr.mute && (!song.tracks.some(t => t.solo) || tr.solo); }

/** Every note and piece of audio in the song, in order. Audio pieces carry their finished buffer. */
export async function buildEvents(song, only = null) {
  const out = [], jobs = [];
  for (const tr of song.tracks) {
    if (only && !only.has(tr.id)) continue;
    const mine = [];
    for (const c of song.clips) {
      if (c.trackId !== tr.id || c.mute) continue;
      if (c.type === 'notes') for (const x of clipNotes(c, tr.kind === 'drums')) { const b = swingBeat(x.b, song.swing); mine.push({ b, d: Math.max(.02, swingBeat(x.b + x.d, song.swing) - b), p: x.p, v: x.v, tr }); }
      else jobs.push(processed(song, c).then(buffer => {
        if (!buffer) return;
        for (let at = 0, off = c.off; at < c.len - 1e-6;) {
          const d = c.loop ? Math.min(c.size - off, c.len - at) : c.len - at; if (d <= 1e-6) break;
          out.push({ b: c.start + at, d, tr, c, at, buffer, off }); at += d; off = 0; if (!c.loop) break;
        }
      }));
    }
    if (tr.kind === 'drums') {
      // A closed hi-hat cuts off an open one
      mine.sort((x, y) => x.b - y.b);
      // Each hit of a drum uses another recording than the one before, the same in playback and export
      const count = {}; for (const x of mine) x.turn = count[x.p] = (count[x.p] ?? -1) + 1;
      mine.forEach((x, i) => { x.d = null; if (x.p === 46) { const next = mine.slice(i + 1).find(y => [42, 44, 46].includes(y.p) && y.b > x.b + .01); if (next) x.cut = next.b - x.b; } });
    }
    const strum = tr.kind === 'inst' && instrumentById(tr.inst).rec?.strum;
    if (strum) { mine.sort((x, y) => x.b - y.b || x.p - y.p); let i = 0, at = -1; for (const x of mine) { i = x.b - at < 1e-4 ? i + 1 : 0; at = i ? at : x.b; const late = Math.min(i * strum / song.spb, x.d * .3); if (i) { x.b += late; x.d -= late; } } }
    out.push(...mine);
  }
  await Promise.all(jobs);
  return out.sort((a, b) => a.b - b.b);
}

/** Beats on which a "pump" track makes the others duck: kicks of a drum track, otherwise every note. */
function duckBeats(song, id) {
  const tr = song.trackById(id); if (!tr) return [];
  const all = song.clips.filter(c => c.trackId === id && c.type === 'notes' && !c.mute).flatMap(c => clipNotes(c, tr.kind === 'drums')).filter(x => tr.kind !== 'drums' || nearestPad(x.p) === 36);
  return [...new Set(all.map(x => swingBeat(x.b, song.swing)))].sort((a, b) => a - b);
}

export const laneValue = (pts, b, def) => {
  if (!pts.length) return def; if (b <= pts[0].b) return pts[0].v;
  for (let i = 1; i < pts.length; i++) if (b < pts[i].b) { const p = pts[i - 1], q = pts[i]; return p.v + (q.v - p.v) * (b - p.b) / (q.b - p.b); }
  return pts.at(-1).v;
};

// ─── Mixer: strips for all tracks ─────────────────────────────────────────────

export class Mixer {
  constructor(ctx, dest, meters) {
    this.ctx = ctx; this.meters = meters; this.master = new Master(ctx, dest); this.rooms = new Rooms(ctx, this.master.in); this.strips = new Map();
  }
  strip(tr) { if (!this.strips.has(tr.id)) this.strips.set(tr.id, new Strip(this.ctx, this.master.in, this.rooms, this.meters)); return this.strips.get(tr.id); }
  update(song, when) {
    this.master.update(song.master);
    for (const tr of song.tracks) this.strip(tr).update(tr, song.spb, audible(song, tr), when, song.master.space);
    for (const [id, s] of this.strips) if (!song.trackById(id)) { s.dispose(); this.strips.delete(id); }
  }
  /** Automation and pumping between two beats, starting at context time t0. */
  automate(song, from, to, t0) {
    const spb = song.spb, T = b => t0 + (b - from) * spb;
    for (const tr of song.tracks) {
      const s = this.strip(tr);
      for (const [k, param, map] of [['vol', s.auto.gain, v => v * v], ['pan', s.pan.pan, v => v], ['filter', s.filter.frequency, filterHz]]) {
        const pts = tr.auto[k]; param.cancelScheduledValues(t0);
        if (!pts.length) { if (k !== 'pan') param.setValueAtTime(map(LANES[k].def), t0); continue; }
        param.setValueAtTime(map(laneValue(pts, from, 0)), t0);
        const marks = pts.filter(p => p.b > from && p.b < to).map(p => p.b); marks.push(to);
        let last = from;
        for (const b of marks) {
          // Volume and filter follow a curve, so long ramps get points in between
          const steps = k === 'pan' ? 1 : clamp(Math.ceil((b - last) * 4), 1, 64);
          for (let i = 1; i <= steps; i++) { const x = last + (b - last) * i / steps; param.linearRampToValueAtTime(map(laneValue(pts, x - 1e-9, 0)), T(x)); }
          if (pts.some(p => p.b === b)) param.linearRampToValueAtTime(map(laneValue(pts, b, 0)), T(b) + .002);
          last = b;
        }
      }
      s.duck.gain.cancelScheduledValues(t0); s.duck.gain.setValueAtTime(1, t0); s.ducked = tr.fx.duck.on && tr.fx.duck.src;
      if (s.ducked) {
        const low = 1 - tr.fx.duck.amount * .92, beats = duckBeats(song, tr.fx.duck.src).filter(b => b >= from - 1e-6 && b < to);
        beats.forEach((b, i) => { const t = T(b), next = beats[i + 1] !== undefined ? T(beats[i + 1]) : Infinity, up = Math.min(.32, spb * .55); s.duck.gain.setTargetAtTime(low, t, .004); if (t + .035 < next) s.duck.gain.setTargetAtTime(1, t + .035, up / 2.6); });
      }
    }
  }
  dispose() { for (const s of this.strips.values()) s.dispose(); this.strips.clear(); this.master.in.disconnect(); this.master.out.disconnect(); }
}

/** Starts one event at context time t, "skip" beats into it. Returns the voice. */
function startEvent(ctx, mixer, song, ev, t, skip, maxBeats) {
  const spb = song.spb, dest = mixer.strip(ev.tr).in;
  if (!ev.buffer) {
    const dur = ev.d == null ? (ev.cut ? ev.cut * spb : null) : Math.min(ev.d - skip, maxBeats) * spb;
    return playFor(ctx, dest, ev.tr, { p: ev.p, v: ev.v, when: t, dur, song, turn: ev.turn });
  }
  const c = ev.c, len = Math.min(ev.d - skip, maxBeats) * spb, s = ctx.createBufferSource(), g = ctx.createGain(), base = db2lin(c.gain);
  s.buffer = ev.buffer; s.connect(g); g.connect(dest);
  // Fades belong to the whole clip; short ramps at the edges avoid clicks
  const total = c.len * spb, u0 = (ev.at + skip) * spb, fi = Math.max(.003, c.fadeIn), fo = Math.max(.004, c.fadeOut);
  const env = u => base * clamp(u / fi, 0, 1) * clamp((total - u) / fo, 0, 1);
  g.gain.setValueAtTime(skip > 0 ? 0 : env(u0), t);
  if (skip > 0) g.gain.linearRampToValueAtTime(env(u0 + .004), t + .004);
  for (const u of [fi, total - fo, total]) if (u > u0 + .004 && u <= u0 + len + 1e-6) g.gain.linearRampToValueAtTime(env(u), t + u - u0);
  if (u0 + len < total - fo - 1e-6) g.gain.setValueAtTime(env(u0 + len), t + len);
  s.start(t, clamp((ev.off + skip) * spb, 0, ev.buffer.duration), len + .002);
  s.onended = () => g.disconnect();
  return { end: t + len, release() {}, kill: at => { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0, at, .006); try { s.stop(Math.max(at, t) + .05); } catch { /* over */ } } };
}

const packsOf = tr => { if (tr.kind === 'drums') { const k = kitById(tr.kit); return k.pack || (k.extras ? 'kit-extras' : null); } return tr.kind === 'inst' ? instrumentById(tr.inst).rec?.pack : null; };
function zoneFor(tr, p, v, turn = 0) {
  if (tr.kind === 'drums') return tr.pads?.[nearestPad(p)] ? null : drumHit(tr, nearestPad(p), v, turn);
  const of = instrumentById(tr.inst).rec; return of ? pickNote(of.pack, clamp(p + (tr.sound?.octave || 0) * 12, 0, 127), of.hard ? of.hard(v) : v) : null;
}
/** Gets a track's sound ready for playing by hand: the notes in the middle, or every drum. */
export async function prepareTrack(tr) {
  const id = tr && packsOf(tr); if (!id || !await loadPack(id)) return;
  if (tr.kind === 'drums') await unpackAll(loadedPack(id)); else await unpackAll(Array.from({ length: 13 }, (_, i) => zoneFor(tr, 36 + i * 3 + (instrumentById(tr.inst).group === 2 ? -12 : 12), 100)));
}

/** Loads the recordings and calculates the notes a song needs, in small portions so the page stays responsive. */
export async function warmUp(events, onProgress) {
  const played = events.filter(e => e.p !== undefined); await Promise.all([...new Set(played.map(e => packsOf(e.tr)).filter(Boolean))].map(loadPack));
  await unpackAll(played.map(e => zoneFor(e.tr, e.p, e.v, e.turn)), onProgress);
  const need = new Map();
  for (const e of events) if (e.p !== undefined && e.tr.kind === 'inst' && !recording(instrumentById(e.tr.inst), e.tr, e.p, e.v)) { const inst = instrumentById(e.tr.inst), p = clamp(e.p + (e.tr.sound?.octave || 0) * 12, 0, 127); if (!isReady(inst, p)) need.set(`${inst.id}:${Math.round(p / 3)}`, [inst, p]); }
  let i = 0, t = performance.now();
  for (const [inst, p] of need.values()) { noteBuffer(inst, p); i++; if (performance.now() - t > 40) { onProgress?.(i / need.size); await new Promise(r => setTimeout(r)); t = performance.now(); } }
}

/** Everything that is fixed when notes are scheduled. The rest of a track is read by the mixer while it plays. */
const playedParts = s => JSON.stringify([s.bpm, s.sig, s.swing, s.key, s.loop, s.clips, s.tracks.map(({ id, kind, inst, kit, sound, sample, pads, auto, fx }) => [id, kind, inst, kit, sound, sample, pads, auto, fx.duck])]);

// ─── Playback ─────────────────────────────────────────────────────────────────

export class Player {
  constructor() { this.song = null; this.playing = false; this.pos = 0; this.voices = new Set(); this.held = new Map(); this.waiting = new Set(); this.metronome = false; this.recording = false; this.events = null; this.run = 0; }
  get ctx() { return audioContext(); }
  ready() {
    if (!this.mixer) {
      const ctx = this.ctx; this.bus = ctx.createGain(); this.bus.connect(ctx.destination);
      this.meter = [ctx.createAnalyser(), ctx.createAnalyser()]; const sp = ctx.createChannelSplitter(2); this.bus.connect(sp);
      this.meter.forEach((m, i) => { m.fftSize = 1024; sp.connect(m, i); }); this.buf = new Float32Array(1024);
      this.mixer = new Mixer(ctx, this.bus, true); this.clicks = ctx.createGain(); this.clicks.connect(ctx.destination);
    }
    if (this.song) this.mixer.update(this.song);
    return this.mixer;
  }
  setSong(song) {
    this.stop(); this.allOff(); this.song = song; this.events = null; this.pos = song?._pos || 0;
    if (this.mixer) { this.mixer.dispose(); this.mixer = null; }
  }
  /** Something in the song changed. Mixer and effects apply at once, without an interruption; only when what
   *  is played changed are the notes scheduled again. live: while a slider is still being dragged. */
  async refresh({ live = false } = {}) {
    if (this.mixer && this.song) this.mixer.update(this.song);
    if (live) return;
    if (this.events && this.sig === playedParts(this.song)) { for (const e of this.events) e.tr = this.song.trackById(e.tr.id); return; }   // undo makes new track objects
    this.events = null; if (this.playing) await this.restart(this.beat());
  }
  get loop() { const l = this.song?.loop; return l?.on && l.e > l.s && !this.recording ? l : null; }
  beat() {
    if (!this.playing) return this.pos;
    const now = this.ctx.currentTime; let seg = this.segs[0]; for (const s of this.segs) if (s.t <= now) seg = s;
    return Math.max(seg.b, seg.b + (now - seg.t) / this.spb);
  }
  async play(from = this.pos, { lead = 0 } = {}) {
    const song = this.song; if (!song) return;
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch { /* the browser waits for a click */ } }
    const id = ++this.run; this.ready();
    if (!this.events || this.sig !== playedParts(song)) { emit('preparing', true); try { const sig = playedParts(song), ev = await buildEvents(song); await warmUp(ev); if (id === this.run) { this.events = ev; this.sig = sig; } } finally { emit('preparing', false); } if (id !== this.run) return; }
    if (this.loop && (from < this.loop.s || from >= this.loop.e)) from = this.loop.s;
    else if (!this.loop && !this.recording && from >= song.end - .01) from = 0;
    this.playing = true; this.startAt(from, lead); emit('transport');
    const frame = () => {
      if (!this.playing) return;
      const b = this.beat(); emit('playhead', b); this.readMeters();
      if (!this.loop && !this.recording && b > song.end + 2) { this.stop(); this.seek(0); return; }
      this.raf = requestAnimationFrame(frame);
    };
    cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(frame);
  }
  async restart(from) {
    const id = ++this.run;
    if (!this.events) { const sig = playedParts(this.song), ev = await buildEvents(this.song); await warmUp(ev); if (id !== this.run || !this.playing) return; this.events = ev; this.sig = sig; from = this.beat(); }
    this.silence(); this.startAt(from);
  }
  startAt(from, lead = 0) {
    const t = this.ctx.currentTime + .08 + lead;
    this.spb = this.song.spb; this.segs = [{ t, b: from }]; this.t = t; this.cursor = from; this.t0 = t;
    this.mixer.update(this.song); this.segment(from, t, true);
    clearInterval(this.timer); this.timer = setInterval(() => this.schedule(), TICK); this.schedule();
  }
  /** Begins a stretch of the song: at the start and each time the loop goes round. */
  segment(from, t, chase) {
    const to = this.loop ? this.loop.e : Math.max(this.song.end, from) + 8;
    this.mixer.automate(this.song, from, to, t);
    this.i = this.events.findIndex(e => e.b >= from - 1e-6); if (this.i < 0) this.i = this.events.length;
    if (chase) for (const e of this.events) { if (e.b >= from - 1e-6) break; if (e.d != null && e.b + e.d > from + .05) this.start(e, t, from - e.b, to - from); }
  }
  start(e, t, skip, max) {
    const v = startEvent(this.ctx, this.mixer, this.song, e, t, skip, max); if (!v) return;
    this.voices.add(v); setTimeout(() => this.voices.delete(v), Math.max(0, v.end - this.ctx.currentTime) * 1000 + 300);
  }
  schedule() {
    if (!this.playing || !this.events) return;
    const until = this.ctx.currentTime + LOOKAHEAD;
    for (let guard = 0; this.t < until && guard < 16; guard++) {
      const loop = this.loop; let b = this.cursor + (until - this.t) / this.spb, wrap = false;
      if (loop && b >= loop.e) { b = loop.e; wrap = true; }
      const T = x => this.t + (x - this.cursor) * this.spb;
      for (; this.i < this.events.length && this.events[this.i].b < b - 1e-6; this.i++) { const e = this.events[this.i]; this.start(e, T(e.b), 0, loop ? loop.e - e.b : Infinity); }
      if (this.metronome) { const u = 4 / this.song.sig[1]; for (let k = Math.ceil(this.cursor / u - 1e-6); k * u < b - 1e-6; k++) click(this.ctx, this.clicks, T(k * u), k % this.song.sig[0] === 0); }
      this.t = T(b); this.cursor = b;
      if (wrap) { this.cursor = loop.s; this.segs.push({ t: this.t, b: loop.s }); if (this.segs.length > 6) this.segs.shift(); this.segment(loop.s, this.t, true); }
    }
  }
  silence() { if (!this.mixer) return; const t = this.ctx.currentTime; for (const v of this.voices) v.kill(t); this.voices.clear(); }
  pause() { if (this.playing) { this.pos = this.beat(); this.halt(); } }
  stop() { this.run++; if (this.playing) { this.pos = this.beat(); this.halt(); } }
  halt() {
    this.playing = false; clearInterval(this.timer); cancelAnimationFrame(this.raf); this.silence();
    const t = this.ctx.currentTime; for (const s of this.mixer.strips.values()) { s.duck.gain.cancelScheduledValues(t); s.duck.gain.setTargetAtTime(1, t, .02); s.auto.gain.cancelScheduledValues(t); s.auto.gain.setTargetAtTime(1, t, .02); s.filter.frequency.cancelScheduledValues(t); s.filter.frequency.setTargetAtTime(20000, t, .02); s.pan.pan.cancelScheduledValues(t); }
    if (this.song) this.song._pos = this.pos; this.mixer.update(this.song);
    this.levels = null; emit('transport'); emit('playhead', this.pos); emit('meters', null);
  }
  seek(b) { b = Math.max(0, b); if (this.playing) this.restart(b); else { this.pos = b; if (this.song) this.song._pos = b; } emit('playhead', b); }
  readMeters() {
    const peak = a => { const n = a.fftSize; a.getFloatTimeDomainData(this.buf); let p = 0; for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(this.buf[i])); return p; };
    const tracks = {}; for (const [id, s] of this.mixer.strips) tracks[id] = peak(s.meter);
    this.levels = { master: this.meter.map(peak), tracks }; emit('meters', this.levels);
  }

  // Notes played by hand: on-screen keys, computer keyboard, MIDI keyboard
  async noteOn(id, tr, p, v = 100) {
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch { /* waits for a click */ } }
    this.ready(); this.noteOff(id); this.waiting.add(id); await this.fetchSound(tr, p, v); if (!this.waiting.delete(id)) return;   // let go before the sound was there
    const x = playFor(this.ctx, this.mixer.strip(tr).in, tr, { p, v, when: this.ctx.currentTime + .004, song: this.song }); if (x) this.held.set(id, x);
  }
  /** Waits only if the recording for this note has not been unpacked yet. */
  async fetchSound(tr, p, v) { const id = packsOf(tr); if (!id) return; if (!loadedPack(id)) await loadPack(id); const z = zoneFor(tr, p, v, liveTurn); if (z && !soundOf(z)) await unpackAll([z]); }
  noteOff(id) { this.waiting.delete(id); const v = this.held.get(id); if (v) { this.held.delete(id); v.release(this.ctx.currentTime + .005); } }
  allOff() { for (const id of [...this.held.keys()]) this.noteOff(id); }
  async blip(tr, p, v = 96, dur = .3) { this.ctx.resume().catch(() => {}); this.ready(); await this.fetchSound(tr, p, v); playFor(this.ctx, this.mixer.strip(tr).in, tr, { p, v, when: this.ctx.currentTime + .01, dur: tr.kind === 'drums' ? null : dur, song: this.song }); }
}

// ─── Loop preview ─────────────────────────────────────────────────────────────

/** Plays a library loop on its own, at the song's tempo. Returns a function that stops it. */
export async function previewClip(song, tr, clip) {
  const ctx = audioContext(); await ctx.resume().catch(() => {});
  const one = { ...previewSong(song), tracks: [tr], clips: [{ ...clip, trackId: tr.id, start: 0 }] };
  Object.setPrototypeOf(one, Object.getPrototypeOf(song));
  const ev = await buildEvents(one); await warmUp(ev);
  const mixer = new Mixer(ctx, ctx.destination, false); mixer.update(one, ctx.currentTime);
  const voices = [], spb = one.spb; let t = ctx.currentTime + .06, i = 0, base = t, over = false;
  const tick = () => { while (!over && ev.length && base + ev[i].b * spb < ctx.currentTime + .2) { const e = ev[i], v = startEvent(ctx, mixer, one, e, Math.max(ctx.currentTime, base + e.b * spb), 0, Infinity); if (v) voices.push(v); if (++i === ev.length) { i = 0; base += clip.len * spb; } } };
  tick(); const timer = setInterval(tick, 40);
  return () => { over = true; clearInterval(timer); for (const v of voices) v.kill(ctx.currentTime); setTimeout(() => mixer.dispose(), 200); };
}
const previewSong = s => ({ bpm: s.bpm, sig: s.sig, swing: s.swing, key: s.key, chords: s.chords, sources: s.sources, master: s.master, sections: [], loop: { on: false } });

// ─── Export ───────────────────────────────────────────────────────────────────

/**
 * Calculates the song as fast as the computer can. only: a set of track ids (separate tracks);
 * dry: leave out the finishing chain. Returns an AudioBuffer.
 */
export async function renderSong(song, { from = 0, to = song.end, sampleRate = 44100, tail = 4, only = null, onProgress } = {}) {
  const events = await buildEvents(song, only); await warmUp(events);
  const seconds = Math.max(.1, (to - from) * song.spb + tail), ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const mixer = new Mixer(ctx, ctx.destination, false); mixer.master.in.gain.value = 1; mixer.update(song, 0); mixer.master.in.gain.cancelScheduledValues(0); mixer.master.in.gain.value = db2lin(song.master.vol) * .8;
  mixer.automate(song, from, Math.max(to, from) + tail / song.spb, 0);
  for (const e of events) { if (e.b >= from - 1e-6) break; if (e.d != null && e.b + e.d > from + .05) startEvent(ctx, mixer, song, e, 0, from - e.b, to - from); }
  let i = events.findIndex(e => e.b >= from - 1e-6); if (i < 0) i = events.length;
  const until = sec => { for (; i < events.length && events[i].b < to - 1e-6 && (events[i].b - from) * song.spb < sec; i++) startEvent(ctx, mixer, song, events[i], (events[i].b - from) * song.spb, 0, to - events[i].b); };
  // Notes are added a few seconds ahead; Firefox cannot pause here and gets them all at once
  const slice = 4, steps = typeof ctx.suspend === 'function'; until(steps ? slice * 1.5 : Infinity);
  if (steps) for (let t = slice; t < seconds; t += slice) ctx.suspend(t).then(() => { until(t + slice * 1.5); onProgress?.(t / seconds); ctx.resume(); });
  const buf = await ctx.startRendering(); onProgress?.(1);
  return buf;
}
/** Cuts silence off the end of an export and keeps the loudest peak below the ceiling. */
export function finish(buf, { minSec = 0, ceiling = -1 } = {}) {
  const chs = [0, 1].map(c => buf.getChannelData(c)); let end = buf.length - 1, peak = 0;
  while (end > minSec * buf.sampleRate && Math.abs(chs[0][end]) < 3e-4 && Math.abs(chs[1][end]) < 3e-4) end--;
  for (const x of chs) for (let i = 0; i <= end; i++) peak = Math.max(peak, Math.abs(x[i]));
  const k = peak > db2lin(ceiling) ? db2lin(ceiling) / peak : 1, fade = Math.min(end, Math.round(.02 * buf.sampleRate));
  const out = chs.map(x => { const y = x.slice(0, end + 1); if (k !== 1) for (let i = 0; i < y.length; i++) y[i] *= k; for (let i = 0; i < fade; i++) y[end - i] *= i / fade; return y; });
  return { channels: out, sampleRate: buf.sampleRate, peak: peak * k, scale: k };
}
